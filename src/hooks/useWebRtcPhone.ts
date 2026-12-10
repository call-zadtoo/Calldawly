import type { User } from 'firebase/auth';
import { onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  enableNetwork,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ECHO_TEST_FORMATTED,
  ECHO_TEST_NUMBER,
  EXPIRED_GRACE_MS,
  GOLDEN_ANNUAL_PRICE_USD,
  PENDING_HOLD_MS,
  TRIAL_DURATION_MS,
  analyzeRoyalGoldenNumber,
  detectCountryFromDigits,
  formatInternationalNumber,
  getCountryByCode,
  normalizePhoneDigits,
  normalizeSubscriberForCountry,
} from '../data/countries.ts';
import {
  OperationType,
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  isFirestoreUnavailableError,
} from '../firebase.ts';
import type {
  ActiveCallInfo,
  AwayGreetingConfig,
  AwayGreetingMode,
  AwayPromptPayload,
  CallHistoryEntry,
  CallPhase,
  ChatMessage,
  ChatReplyRef,
  DirectoryEntry,
  ExtraLineRecord,
  LineTier,
  PaymentMethodId,
  PaymentMethodsConfig,
  SavedContact,
  UserLineAccount,
} from '../types.ts';
import {
  DEFAULT_AWAY_TEXT,
  DEFAULT_PAYMENT_CONFIG,
  boostOpusSdp,
  playDataUrlAudio,
  speakArabicAwayGreeting,
} from '../utils/mediaHelpers.ts';
import { soundEngine } from '../utils/soundEngine.ts';
import {
  derivePinCredentials,
  generatePinAccountId,
  isValidFourDigitPin,
} from '../utils/pinCrypto.ts';

const ICE_SERVERS: RTCIceServer[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' },
];

const LOCAL_CONTACTS_KEY = 'raneen_saved_contacts_v1';
const LOCAL_PIN_SESSION_KEY = 'raneen_pin_session_v1';
const LOCAL_PREFERRED_AUTH_KEY = 'zadtoo_preferred_auth_v1';
const LOCAL_CHAT_PREFIX = 'zadtoo_chat_msgs_v1_';
const OUTGOING_RING_TIMEOUT_MS = 22000;

function readPreferredAuthMode(): 'pin' | 'google' | null {
  if (typeof window === 'undefined') return null;
  try {
    const val = window.localStorage.getItem(LOCAL_PREFERRED_AUTH_KEY);
    return val === 'pin' || val === 'google' ? val : null;
  } catch {
    return null;
  }
}

function writePreferredAuthMode(mode: 'pin' | 'google' | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (!mode) {
      window.localStorage.removeItem(LOCAL_PREFERRED_AUTH_KEY);
    } else {
      window.localStorage.setItem(LOCAL_PREFERRED_AUTH_KEY, mode);
    }
  } catch {
    // ignore storage quota errors
  }
}

function buildNormalizedPinCandidates(rawInput: string, countryCode?: string): string[] {
  const digits = normalizePhoneDigits(rawInput);
  if (!digits) return [];
  const results = new Set<string>();
  const no00 = digits.replace(/^00+/, '');

  if (digits.length >= 7 && digits.length <= 16) results.add(digits);
  if (no00.length >= 7 && no00.length <= 16) results.add(no00);

  if (countryCode) {
    const country = getCountryByCode(countryCode);
    if (country) {
      if (no00.startsWith(country.dialDigits)) {
        const sub = no00.slice(country.dialDigits.length);
        const strippedSub = normalizeSubscriberForCountry(sub);
        if (strippedSub.length >= 6) {
          results.add(country.dialDigits + strippedSub);
        }
      } else {
        const strippedSub = normalizeSubscriberForCountry(no00);
        if (strippedSub.length >= 6) {
          const combined = country.dialDigits + strippedSub;
          if (combined.length >= 7 && combined.length <= 16) {
            results.add(combined);
          }
        }
      }
    }
  }

  const detected = detectCountryFromDigits(no00);
  if (detected && no00.startsWith(detected.dialDigits)) {
    const sub = no00.slice(detected.dialDigits.length);
    const strippedSub = normalizeSubscriberForCountry(sub);
    if (strippedSub.length >= 6) {
      results.add(detected.dialDigits + strippedSub);
    }
  }

  return Array.from(results).slice(0, 5);
}

export type WsConnectionStatus = 'disconnected' | 'connecting' | 'connected';

interface PinSessionRecord {
  accountId: string;
  normalized: string;
  lockProof: string;
}

interface IncomingOfferPayload {
  callId: string;
  from: string;
  fromFormatted: string;
  fromName: string;
  fromCountryCode: string;
  sdp: RTCSessionDescriptionInit;
}

function readLocalContacts(): SavedContact[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(LOCAL_CONTACTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as SavedContact[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocalContacts(items: SavedContact[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LOCAL_CONTACTS_KEY, JSON.stringify(items));
  } catch {
    // ignore storage quota errors
  }
}

function readLocalPinSession(): PinSessionRecord | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(LOCAL_PIN_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PinSessionRecord;
    if (
      parsed &&
      typeof parsed.accountId === 'string' &&
      /^pin_[a-f0-9]{32}$/.test(parsed.accountId) &&
      typeof parsed.normalized === 'string' &&
      typeof parsed.lockProof === 'string' &&
      /^[a-f0-9]{64}$/.test(parsed.lockProof)
    ) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

function writeLocalPinSession(session: PinSessionRecord | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (!session) {
      window.localStorage.removeItem(LOCAL_PIN_SESSION_KEY);
    } else {
      window.localStorage.setItem(LOCAL_PIN_SESSION_KEY, JSON.stringify(session));
    }
  } catch {
    // ignore storage quota errors
  }
}

function readLocalChatMessages(ownerKey: string): ChatMessage[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(`${LOCAL_CHAT_PREFIX}${ownerKey}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as ChatMessage[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocalChatMessages(ownerKey: string, items: ChatMessage[]): void {
  if (typeof window === 'undefined') return;
  try {
    // Keep most recent 120 messages cleanly inside localStorage budget
    const capped = items.slice(-120);
    window.localStorage.setItem(`${LOCAL_CHAT_PREFIX}${ownerKey}`, JSON.stringify(capped));
  } catch {
    // If media overflows localStorage quota, retry keeping only compact text or newest 40
    try {
      const compact = items.slice(-40).map((m) =>
        m.mediaDataUrl && m.mediaDataUrl.length > 60000
          ? { ...m, mediaDataUrl: undefined }
          : m
      );
      window.localStorage.setItem(`${LOCAL_CHAT_PREFIX}${ownerKey}`, JSON.stringify(compact));
    } catch {
      // ignore storage quota errors
    }
  }
}

function extractCallDigitsFromUrl(): string {
  if (typeof window === 'undefined') return '';
  const params = new URLSearchParams(window.location.search);
  const queryTarget = params.get('call') || params.get('number') || '';
  if (queryTarget) {
    return normalizePhoneDigits(queryTarget);
  }
  const hash = window.location.hash || '';
  const hashMatch = hash.match(/call=([0-9+\s-]+)/i);
  if (hashMatch?.[1]) {
    return normalizePhoneDigits(hashMatch[1]);
  }
  const pathMatch = window.location.pathname.match(/^\/(?:call\/)?([0-9]{7,16})\/?$/i);
  if (pathMatch?.[1]) {
    return normalizePhoneDigits(pathMatch[1]);
  }
  return '';
}

function parseAwayConfig(data: {
  awayGreetingMode?: string;
  awayGreetingText?: string;
  awayGreetingAudio?: string;
}): AwayGreetingConfig {
  const mode: AwayGreetingMode =
    data.awayGreetingMode === 'tts' || data.awayGreetingMode === 'recorded'
      ? data.awayGreetingMode
      : 'none';
  return {
    mode,
    text: (data.awayGreetingText || '').trim(),
    audioDataUrl: data.awayGreetingAudio || undefined,
  };
}

export function isAccountPendingPayment(acc: UserLineAccount | null): boolean {
  return Boolean(acc && !acc.isGuest && !acc.isGolden && acc.lineTier === 'pending_payment');
}

export function isAccountTrialExpired(acc: UserLineAccount | null): boolean {
  return Boolean(
    acc &&
      !acc.isGuest &&
      !acc.isGolden &&
      acc.lineTier !== 'pending_payment' &&
      acc.trialExpiresAtMs &&
      acc.trialExpiresAtMs > 0 &&
      Date.now() > acc.trialExpiresAtMs
  );
}

export function parseGoldenExpiryMs(goldenExpiresAt?: string): number {
  if (!goldenExpiresAt) return 0;
  const raw = goldenExpiresAt.trim();
  if (!raw) return 0;
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    const ms = Date.parse(`${raw}T23:59:59.999Z`);
    return Number.isNaN(ms) ? 0 : ms;
  }
  const ms = Date.parse(raw);
  return Number.isNaN(ms) ? 0 : ms;
}

export function isGoldenMembershipActive(acc: UserLineAccount | null): boolean {
  if (!acc || acc.isGuest || !acc.isGolden) return false;
  const expiryMs = parseGoldenExpiryMs(acc.goldenExpiresAt);
  if (!expiryMs) return true;
  return Date.now() <= expiryMs;
}

function parseExtraLinesField(raw: unknown): ExtraLineRecord[] {
  if (!Array.isArray(raw)) return [];
  const out: ExtraLineRecord[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Partial<ExtraLineRecord>;
    const normalized = normalizePhoneDigits(String(rec.normalized || ''));
    if (normalized.length < 7 || normalized.length > 16) continue;
    const detected = detectCountryFromDigits(normalized);
    out.push({
      normalized,
      formatted: String(rec.formatted || formatInternationalNumber(normalized)),
      countryCode: String(rec.countryCode || detected?.code || 'PS'),
      dialCode: String(rec.dialCode || detected?.dialCode || '+970'),
      createdAtMs: Number(rec.createdAtMs || Date.now()),
    });
    if (out.length >= 3) break;
  }
  return out;
}

export interface ClaimLineOutcome {
  requiresPayment: boolean;
  normalized: string;
  formatted: string;
  reasonLabel: string;
  replacesNormalized?: string;
  pendingCountryCode?: string;
  pendingDialCode?: string;
  pendingPinLookupProof?: string;
  pendingPinLockProof?: string;
  pendingPinVerifyHash?: string;
}

export function useWebRtcPhone(isGuestTab: boolean) {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [account, setAccount] = useState<UserLineAccount | null>(null);
  const [hasPriorFreeTrial, setHasPriorFreeTrial] = useState(false);
  const [wsTicket, setWsTicket] = useState<string | null>(null);
  const [wsReconnectNonce, setWsReconnectNonce] = useState(0);
  const [isCallerMode, setIsCallerMode] = useState(false);
  const [loadingAccount, setLoadingAccount] = useState(true);
  const [wsStatus, setWsStatus] = useState<WsConnectionStatus>('disconnected');
  const [onlineCount, setOnlineCount] = useState(0);
  const [directory] = useState<DirectoryEntry[]>([]);
  const [contacts, setContacts] = useState<SavedContact[]>(() => readLocalContacts());
  const [callPhase, setCallPhase] = useState<CallPhase>('idle');
  const [activeCall, setActiveCall] = useState<ActiveCallInfo | null>(null);
  const [callSeconds, setCallSeconds] = useState(0);
  const [isMuted, setIsMuted] = useState(false);
  const [isSpeakerOn, setIsSpeakerOn] = useState(true);
  const [audioLevel, setAudioLevel] = useState(0);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [history, setHistory] = useState<CallHistoryEntry[]>([]);

  // WhatsApp-style 1-on-1 chat & voicemail states
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>(() =>
    readLocalChatMessages('caller')
  );
  const [activeChatPeer, setActiveChatPeer] = useState<string | null>(null);
  const [unreadByPeer, setUnreadByPeer] = useState<Record<string, number>>({});
  const [typingPeers, setTypingPeers] = useState<Record<string, boolean>>({});
  const [awayPrompt, setAwayPrompt] = useState<AwayPromptPayload | null>(null);
  const [paymentConfig, setPaymentConfig] = useState<PaymentMethodsConfig>(DEFAULT_PAYMENT_CONFIG);

  const initialCallParam = extractCallDigitsFromUrl();
  const [dialInput, setDialInput] = useState<string>(initialCallParam);
  const [openedFromCallLink] = useState<boolean>(Boolean(initialCallParam));

  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const incomingOfferRef = useRef<IncomingOfferPayload | null>(null);
  const echoAudioCtxRef = useRef<AudioContext | null>(null);
  const analyserIntervalRef = useRef<number | null>(null);
  const ringTimeoutRef = useRef<number | null>(null);
  const endedClearTimerRef = useRef<number | null>(null);
  const awayAudioStopRef = useRef<(() => void) | null>(null);
  const typingTimersRef = useRef<Record<string, number>>({});

  const callPhaseRef = useRef<CallPhase>('idle');
  const activeCallRef = useRef<ActiveCallInfo | null>(null);
  const callSecondsRef = useRef<number>(0);
  const firebaseUserRef = useRef<User | null>(null);
  const accountRef = useRef<UserLineAccount | null>(null);
  const hasPriorFreeTrialRef = useRef<boolean>(false);
  const activeChatPeerRef = useRef<string | null>(null);
  const pinSessionRef = useRef<PinSessionRecord | null>(readLocalPinSession());

  useEffect(() => {
    callPhaseRef.current = callPhase;
  }, [callPhase]);

  useEffect(() => {
    activeCallRef.current = activeCall;
  }, [activeCall]);

  useEffect(() => {
    callSecondsRef.current = callSeconds;
  }, [callSeconds]);

  useEffect(() => {
    firebaseUserRef.current = firebaseUser;
  }, [firebaseUser]);

  useEffect(() => {
    accountRef.current = account;
  }, [account]);

  useEffect(() => {
    hasPriorFreeTrialRef.current = hasPriorFreeTrial;
  }, [hasPriorFreeTrial]);

  useEffect(() => {
    activeChatPeerRef.current = activeChatPeer;
  }, [activeChatPeer]);

  const ownerChatKey = useMemo(() => {
    if (account && !account.isGuest) return account.normalized;
    return 'caller';
  }, [account]);

  useEffect(() => {
    setChatMessages(readLocalChatMessages(ownerChatKey));
  }, [ownerChatKey]);

  const totalUnreadCount = useMemo(
    () => Object.values(unreadByPeer).reduce((acc, n) => acc + n, 0),
    [unreadByPeer]
  );

  const loadPaymentConfig = useCallback(async () => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    try {
      const snap = await getDoc(doc(db, 'appConfig', 'payments'));
      if (snap.exists()) {
        const d = snap.data() as Partial<PaymentMethodsConfig>;
        setPaymentConfig({
          goldenPriceUsd:
            typeof d.goldenPriceUsd === 'number' && d.goldenPriceUsd > 0
              ? d.goldenPriceUsd
              : GOLDEN_ANNUAL_PRICE_USD,
          instapay: d.instapay || DEFAULT_PAYMENT_CONFIG.instapay,
          wallet: d.wallet || DEFAULT_PAYMENT_CONFIG.wallet,
          usdt: d.usdt || DEFAULT_PAYMENT_CONFIG.usdt,
          bank: d.bank || DEFAULT_PAYMENT_CONFIG.bank,
          notes: d.notes || DEFAULT_PAYMENT_CONFIG.notes,
        });
      }
    } catch {
      // ignore if offline or uninitialized
    }
  }, []);

  useEffect(() => {
    if (!authReady) return;
    void loadPaymentConfig();
  }, [authReady, loadPaymentConfig]);

  const triggerAwayGreetingPlayback = useCallback((payload: AwayPromptPayload) => {
    if (awayAudioStopRef.current) {
      awayAudioStopRef.current();
      awayAudioStopRef.current = null;
    }
    setAwayPrompt(payload);
    if (payload.greetingMode === 'recorded' && payload.greetingAudioDataUrl) {
      awayAudioStopRef.current = playDataUrlAudio(payload.greetingAudioDataUrl);
    } else if (payload.greetingMode === 'tts' && payload.greetingText) {
      awayAudioStopRef.current = speakArabicAwayGreeting(payload.greetingText);
    }
  }, []);

  const dismissAwayPrompt = useCallback(() => {
    if (awayAudioStopRef.current) {
      awayAudioStopRef.current();
      awayAudioStopRef.current = null;
    }
    setAwayPrompt(null);
  }, []);

  const mintWsTicketForUser = useCallback(
    async (user: User, line: UserLineAccount): Promise<string | null> => {
      try {
        const idToken = await user.getIdToken();
        const res = await fetch('/api/ws-ticket', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
            'X-Requested-With': 'XMLHttpRequest',
          },
          body: JSON.stringify({
            normalized: line.normalized,
            formatted: line.formatted,
            countryCode: line.countryCode,
            dialCode: line.dialCode,
            displayName: line.displayName,
          }),
        });
        if (!res.ok) return null;
        const data = (await res.json()) as { wsTicket?: string };
        return data.wsTicket || null;
      } catch {
        return null;
      }
    },
    []
  );

  const mintWsSessionForPin = useCallback(
    async (
      session: PinSessionRecord
    ): Promise<{ wsTicket: string; account?: UserLineAccount } | null> => {
      try {
        const res = await fetch('/api/pin-ws-ticket', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
          },
          body: JSON.stringify(session),
        });
        if (!res.ok) return null;
        const data = (await res.json()) as { wsTicket?: string; account?: UserLineAccount };
        if (!data.wsTicket) return null;
        return { wsTicket: data.wsTicket, account: data.account };
      } catch {
        return null;
      }
    },
    []
  );

  const mintWsTicketForPin = useCallback(
    async (session: PinSessionRecord): Promise<string | null> => {
      const res = await mintWsSessionForPin(session);
      return res?.wsTicket || null;
    },
    [mintWsSessionForPin]
  );

  const mintCallerOnlyTicket = useCallback(async (): Promise<string | null> => {
    try {
      const res = await fetch('/api/ws-caller-ticket', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
        },
        body: JSON.stringify({
          callerName: 'متصل عبر الرابط',
        }),
      });
      if (!res.ok) return null;
      const data = (await res.json()) as { wsTicket?: string };
      return data.wsTicket || null;
    } catch {
      return null;
    }
  }, []);

  const refreshCurrentWsTicket = useCallback(async (): Promise<string | null> => {
    const currentAcc = accountRef.current;
    if (currentAcc && !currentAcc.isGuest) {
      if (currentAcc.authMode === 'pin' && pinSessionRef.current) {
        return mintWsTicketForPin(pinSessionRef.current);
      }
      if (firebaseUserRef.current) {
        return mintWsTicketForUser(firebaseUserRef.current, currentAcc);
      }
      return null;
    }
    if (!currentAcc && !isGuestTab) {
      return mintCallerOnlyTicket();
    }
    return null;
  }, [isGuestTab, mintCallerOnlyTicket, mintWsTicketForPin, mintWsTicketForUser]);

  const getFirestoreAccountTarget = useCallback((): {
    rootCollection: 'users' | 'pinAccounts';
    docId: string;
  } | null => {
    const currentAcc = accountRef.current;
    if (!currentAcc || currentAcc.isGuest || isGuestTab) return null;
    if (currentAcc.authMode === 'pin' && currentAcc.ownerUid) {
      return { rootCollection: 'pinAccounts', docId: currentAcc.ownerUid };
    }
    const user = firebaseUserRef.current;
    if (user) {
      return { rootCollection: 'users', docId: user.uid };
    }
    return null;
  }, [isGuestTab]);

  const loadCallHistoryFromFirestore = useCallback(
    async (rootCollection: 'users' | 'pinAccounts', docId: string) => {
      const historyPath = `${rootCollection}/${docId}/callHistory`;
      try {
        const q = query(
          collection(db, rootCollection, docId, 'callHistory'),
          where('ownerUid', '==', docId),
          limit(30)
        );
        const snap = await getDocs(q);
        const entries: CallHistoryEntry[] = snap.docs
          .map((d) => {
            const data = d.data() as {
              direction: 'outgoing' | 'incoming';
              peerNormalized: string;
              peerFormatted: string;
              peerName: string;
              peerCountryCode: string;
              status: CallHistoryEntry['status'];
              durationSeconds: number;
              createdAt?: { toMillis?: () => number };
            };
            return {
              id: d.id,
              direction: data.direction,
              peerNormalized: data.peerNormalized,
              peerFormatted: data.peerFormatted,
              peerName: data.peerName,
              peerCountryCode: data.peerCountryCode || '',
              status: data.status,
              durationSeconds: data.durationSeconds || 0,
              timestamp: data.createdAt?.toMillis ? data.createdAt.toMillis() : Date.now(),
            };
          })
          .sort((a, b) => b.timestamp - a.timestamp)
          .slice(0, 20);
        setHistory(entries);
      } catch (err) {
        if (isFirestoreUnavailableError(err)) return;
        handleFirestoreError(err, OperationType.LIST, historyPath);
      }
    },
    []
  );

  const loadContactsFromFirestore = useCallback(
    async (rootCollection: 'users' | 'pinAccounts', docId: string) => {
      const contactsPath = `${rootCollection}/${docId}/contacts`;
      try {
        const q = query(
          collection(db, rootCollection, docId, 'contacts'),
          where('ownerUid', '==', docId),
          limit(50)
        );
        const snap = await getDocs(q);
        const items: SavedContact[] = snap.docs
          .map((d) => {
            const data = d.data() as {
              normalized: string;
              formatted: string;
              name: string;
              countryCode: string;
              isFavorite: boolean;
              isBlocked?: boolean;
              updatedAt?: { toMillis?: () => number };
            };
            return {
              id: d.id,
              normalized: data.normalized,
              formatted: data.formatted,
              name: data.name,
              countryCode: data.countryCode || '',
              isFavorite: Boolean(data.isFavorite),
              isBlocked: Boolean(data.isBlocked),
              updatedAt: data.updatedAt?.toMillis ? data.updatedAt.toMillis() : Date.now(),
            };
          })
          .sort((a, b) => b.updatedAt - a.updatedAt);
        setContacts(items);
      } catch (err) {
        if (isFirestoreUnavailableError(err)) return;
        handleFirestoreError(err, OperationType.LIST, contactsPath);
      }
    },
    []
  );

  const loadMessagesFromFirestore = useCallback(
    async (rootCollection: 'users' | 'pinAccounts', docId: string, lineNormalized: string) => {
      const messagesPath = `${rootCollection}/${docId}/messages`;
      try {
        const q = query(
          collection(db, rootCollection, docId, 'messages'),
          where('ownerUid', '==', docId),
          limit(100)
        );
        const snap = await getDocs(q);
        const loaded: ChatMessage[] = snap.docs
          .map((d) => {
            const m = d.data() as {
              peerNormalized: string;
              peerName: string;
              peerFormatted: string;
              senderNormalized: string;
              senderName: string;
              kind: ChatMessage['kind'];
              text?: string;
              mediaDataUrl?: string;
              audioDurationSec?: number;
              linkUrl?: string;
              replyId?: string;
              replySenderName?: string;
              replyPreview?: string;
              reactionsMap?: Record<string, string>;
              deletedForAll?: boolean;
              deletedForSelf?: boolean;
              isOutgoing: boolean;
              createdAtMs: number;
            };
            const replyTo: ChatReplyRef | undefined = m.replyId
              ? {
                  id: m.replyId,
                  senderName: m.replySenderName || 'رسالة',
                  previewText: m.replyPreview || '',
                }
              : undefined;
            return {
              id: d.id,
              peerNormalized: m.peerNormalized,
              peerName: m.peerName,
              peerFormatted: m.peerFormatted,
              senderNormalized: m.senderNormalized,
              senderName: m.senderName,
              kind: m.kind,
              text: m.text,
              mediaDataUrl: m.mediaDataUrl,
              audioDurationSec: m.audioDurationSec,
              linkUrl: m.linkUrl,
              replyTo,
              reactions: m.reactionsMap || {},
              deletedForAll: Boolean(m.deletedForAll),
              deletedForSelf: Boolean(m.deletedForSelf),
              createdAt: m.createdAtMs || Date.now(),
              isOutgoing: Boolean(m.isOutgoing),
            };
          })
          .sort((a, b) => a.createdAt - b.createdAt);

        setChatMessages((prev) => {
          const map = new Map<string, ChatMessage>();
          for (const localItem of prev) {
            map.set(localItem.id, localItem);
          }
          for (const remoteItem of loaded) {
            map.set(remoteItem.id, remoteItem);
          }
          const merged = Array.from(map.values()).sort((a, b) => a.createdAt - b.createdAt);
          writeLocalChatMessages(lineNormalized, merged);
          return merged;
        });
      } catch (err) {
        if (isFirestoreUnavailableError(err)) return;
        handleFirestoreError(err, OperationType.LIST, messagesPath);
      }
    },
    []
  );

  const persistChatMessageToFirestore = useCallback(
    async (msg: ChatMessage) => {
      const target = getFirestoreAccountTarget();
      if (!target) return;
      const safeId = msg.id.replace(/[^a-zA-Z0-9_-]/g, '');
      if (!safeId) return;

      const payload: Record<string, unknown> = {
        ownerUid: target.docId,
        peerNormalized: msg.peerNormalized.slice(0, 32),
        peerName: (msg.peerName || 'مستخدم').slice(0, 48),
        peerFormatted: (msg.peerFormatted || msg.peerNormalized).slice(0, 32),
        senderNormalized: msg.senderNormalized.slice(0, 32),
        senderName: (msg.senderName || 'مستخدم').slice(0, 48),
        kind: msg.kind,
        reactionsMap: msg.reactions || {},
        deletedForAll: Boolean(msg.deletedForAll),
        deletedForSelf: Boolean(msg.deletedForSelf),
        isOutgoing: Boolean(msg.isOutgoing),
        createdAtMs: Math.floor(msg.createdAt || Date.now()),
      };
      if (msg.text !== undefined) payload.text = msg.text.slice(0, 1000);
      if (msg.mediaDataUrl !== undefined && msg.mediaDataUrl.length <= 240000) {
        payload.mediaDataUrl = msg.mediaDataUrl;
      }
      if (msg.audioDurationSec !== undefined) payload.audioDurationSec = msg.audioDurationSec;
      if (msg.linkUrl !== undefined) payload.linkUrl = msg.linkUrl.slice(0, 300);
      if (msg.replyTo) {
        payload.replyId = msg.replyTo.id.slice(0, 64);
        payload.replySenderName = msg.replyTo.senderName.slice(0, 48);
        payload.replyPreview = msg.replyTo.previewText.slice(0, 120);
      }

      try {
        await setDoc(doc(db, target.rootCollection, target.docId, 'messages', safeId), payload);
      } catch {
        // fallback to local persistence if offline or oversized
      }
    },
    [getFirestoreAccountTarget]
  );

  const saveContact = useCallback(
    async (params: {
      normalized: string;
      name: string;
      isFavorite?: boolean;
    }) => {
      const clean = normalizePhoneDigits(params.normalized);
      if (clean.length < 6) {
        throw new Error('أدخل رقماً دولياً صالحاً للحفظ.');
      }
      const detected = detectCountryFromDigits(clean);
      const formatted = formatInternationalNumber(clean);
      const cleanName = params.name.trim().slice(0, 40) || detected?.nameAr || formatted;
      const contactId = `c_${clean}`;

      const target = getFirestoreAccountTarget();
      const existing = contacts.find((c) => c.normalized === clean);
      const nextFav =
        params.isFavorite !== undefined ? params.isFavorite : existing?.isFavorite ?? false;

      if (target) {
        const docPath = `${target.rootCollection}/${target.docId}/contacts/${contactId}`;
        try {
          if (existing) {
            await updateDoc(doc(db, target.rootCollection, target.docId, 'contacts', contactId), {
              name: cleanName,
              isFavorite: nextFav,
              updatedAt: serverTimestamp(),
            });
          } else {
            await setDoc(doc(db, target.rootCollection, target.docId, 'contacts', contactId), {
              ownerUid: target.docId,
              normalized: clean,
              formatted,
              name: cleanName,
              countryCode: detected?.code || '',
              isFavorite: nextFav,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
        } catch (err) {
          if (!isFirestoreUnavailableError(err)) {
            handleFirestoreError(err, OperationType.WRITE, docPath);
          }
        }
      }

      const newContact: SavedContact = {
        id: contactId,
        normalized: clean,
        formatted,
        name: cleanName,
        countryCode: detected?.code || '',
        isFavorite: nextFav,
        updatedAt: Date.now(),
      };

      setContacts((prev) => {
        const filtered = prev.filter((c) => c.normalized !== clean);
        const updated = [newContact, ...filtered];
        writeLocalContacts(updated);
        return updated;
      });
    },
    [contacts, getFirestoreAccountTarget]
  );

  const toggleFavoriteContact = useCallback(
    async (contact: SavedContact) => {
      const nextFav = !contact.isFavorite;
      const target = getFirestoreAccountTarget();

      if (target) {
        const docPath = `${target.rootCollection}/${target.docId}/contacts/${contact.id}`;
        try {
          await updateDoc(doc(db, target.rootCollection, target.docId, 'contacts', contact.id), {
            name: contact.name,
            isFavorite: nextFav,
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          if (!isFirestoreUnavailableError(err)) {
            handleFirestoreError(err, OperationType.UPDATE, docPath);
          }
        }
      }

      setContacts((prev) => {
        const updated = prev.map((c) =>
          c.id === contact.id ? { ...c, isFavorite: nextFav, updatedAt: Date.now() } : c
        );
        writeLocalContacts(updated);
        return updated;
      });
    },
    [getFirestoreAccountTarget]
  );

  const deleteContact = useCallback(
    async (contactId: string) => {
      const target = getFirestoreAccountTarget();

      if (target) {
        const docPath = `${target.rootCollection}/${target.docId}/contacts/${contactId}`;
        try {
          await deleteDoc(doc(db, target.rootCollection, target.docId, 'contacts', contactId));
        } catch (err) {
          if (!isFirestoreUnavailableError(err)) {
            handleFirestoreError(err, OperationType.DELETE, docPath);
          }
        }
      }

      setContacts((prev) => {
        const updated = prev.filter((c) => c.id !== contactId);
        writeLocalContacts(updated);
        return updated;
      });
    },
    [getFirestoreAccountTarget]
  );

  const recordHistory = useCallback(
    (
      call: ActiveCallInfo,
      status: CallHistoryEntry['status'],
      durationSeconds: number
    ) => {
      const entryId = `${call.callId}-${Date.now()}`.replace(/[^a-zA-Z0-9_-]/g, '');
      const localEntry: CallHistoryEntry = {
        id: entryId,
        direction: call.direction,
        peerNormalized: call.peerNormalized,
        peerFormatted: call.peerFormatted,
        peerName: call.peerName,
        peerCountryCode: call.peerCountryCode,
        status,
        durationSeconds,
        timestamp: Date.now(),
      };
      setHistory((prev) => [localEntry, ...prev.slice(0, 19)]);

      const target = getFirestoreAccountTarget();
      if (target) {
        const recordPath = `${target.rootCollection}/${target.docId}/callHistory/${entryId}`;
        void setDoc(doc(db, target.rootCollection, target.docId, 'callHistory', entryId), {
          ownerUid: target.docId,
          direction: call.direction,
          peerNormalized: call.peerNormalized.slice(0, 16),
          peerFormatted: call.peerFormatted.slice(0, 32),
          peerName: (call.peerName || 'خط دولي').slice(0, 48),
          peerCountryCode: (call.peerCountryCode || '').slice(0, 8),
          status,
          durationSeconds: Math.max(0, Math.min(86400, Math.floor(durationSeconds))),
          createdAt: serverTimestamp(),
        }).catch((err) => {
          if (isFirestoreUnavailableError(err)) return;
          handleFirestoreError(err, OperationType.CREATE, recordPath);
        });
      }
    },
    [getFirestoreAccountTarget]
  );

  const stopMediaAndPc = useCallback(() => {
    soundEngine.stopAllRings();

    if (ringTimeoutRef.current !== null) {
      window.clearTimeout(ringTimeoutRef.current);
      ringTimeoutRef.current = null;
    }

    if (analyserIntervalRef.current !== null) {
      window.clearInterval(analyserIntervalRef.current);
      analyserIntervalRef.current = null;
    }
    setAudioLevel(0);

    if (echoAudioCtxRef.current) {
      void echoAudioCtxRef.current.close().catch(() => {});
      echoAudioCtxRef.current = null;
    }

    if (pcRef.current) {
      pcRef.current.onicecandidate = null;
      pcRef.current.ontrack = null;
      pcRef.current.onconnectionstatechange = null;
      pcRef.current.close();
      pcRef.current = null;
    }

    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }

    if (remoteAudioRef.current) {
      remoteAudioRef.current.srcObject = null;
    }

    pendingIceRef.current = [];
    incomingOfferRef.current = null;
    setIsMuted(false);
  }, []);

  const startMicAnalyser = useCallback((stream: MediaStream) => {
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 64;
      source.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);

      analyserIntervalRef.current = window.setInterval(() => {
        analyser.getByteFrequencyData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) sum += data[i];
        const avg = sum / data.length;
        setAudioLevel(Math.min(100, Math.round((avg / 128) * 100)));
      }, 90);

      const origStop = stream.getTracks()[0];
      if (origStop) {
        origStop.addEventListener('ended', () => {
          void ctx.close().catch(() => {});
        });
      }
    } catch {
      // ignore audio meter errors
    }
  }, []);

  const dismissCallEnded = useCallback(() => {
    if (endedClearTimerRef.current !== null) {
      window.clearTimeout(endedClearTimerRef.current);
      endedClearTimerRef.current = null;
    }
    if (callPhaseRef.current === 'ended') {
      setCallPhase('idle');
      setActiveCall(null);
      setCallSeconds(0);
    }
  }, []);

  const finishCallUi = useCallback(
    (reasonText: string, status: CallHistoryEntry['status']) => {
      const current = activeCallRef.current;
      const secs = callSecondsRef.current;
      stopMediaAndPc();
      soundEngine.playHangupTone();

      if (current) {
        recordHistory(current, status, secs);
        setActiveCall({
          ...current,
          endReason: reasonText,
          finalDurationSeconds: secs,
        });
      }
      setCallPhase('ended');
      if (endedClearTimerRef.current !== null) {
        window.clearTimeout(endedClearTimerRef.current);
      }
      endedClearTimerRef.current = window.setTimeout(() => {
        if (callPhaseRef.current === 'ended') {
          setCallPhase('idle');
          setActiveCall(null);
          setCallSeconds(0);
        }
      }, secs > 0 ? 4800 : 2500);
    },
    [recordHistory, stopMediaAndPc]
  );

  // Pre-mint instant caller-only signaling ticket immediately when opened via a public call link
  useEffect(() => {
    if (isGuestTab || !openedFromCallLink || readLocalPinSession()) return;
    let cancelled = false;
    void mintCallerOnlyTicket().then((callerTicket) => {
      if (!cancelled && callerTicket && !accountRef.current) {
        setWsTicket((prev) => prev || callerTicket);
        setIsCallerMode(true);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isGuestTab, mintCallerOnlyTicket, openedFromCallLink]);

  // Firebase Auth & PIN Session Bootstrap
  useEffect(() => {
    if (isGuestTab) {
      setAuthReady(true);
      setLoadingAccount(false);
      return;
    }

    let pendingOfflineRetry = false;
    let disposed = false;

    const restoreSavedPinSession = async (): Promise<boolean> => {
      const savedPin = readLocalPinSession();
      if (!savedPin) return false;
      pinSessionRef.current = savedPin;
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        pendingOfflineRetry = true;
        return false;
      }
      try {
        const snap = await getDoc(doc(db, 'pinAccounts', savedPin.accountId));
        if (!snap.exists()) {
          writeLocalPinSession(null);
          pinSessionRef.current = null;
          return false;
        }
        const data = snap.data() as {
          accountId: string;
          normalized: string;
          formatted: string;
          countryCode: string;
          dialCode: string;
          displayName: string;
          avatarUrl?: string;
          active: boolean;
          banned?: boolean;
          isGolden?: boolean;
          goldenExpiresAt?: string;
          lineTier?: LineTier;
          trialExpiresAtMs?: number;
          graceUntilMs?: number;
          pendingHoldExpiresAtMs?: number;
          hasUsedFreeTrial?: boolean;
          purged?: boolean;
          pendingNormalized?: string;
          pendingFormatted?: string;
          pendingCountryCode?: string;
          pendingDialCode?: string;
          pendingHoldUntilMs?: number;
          rejectAllCalls?: boolean;
          awayGreetingMode?: string;
          awayGreetingText?: string;
          awayGreetingAudio?: string;
          blockedNumbers?: string[];
          extraLines?: ExtraLineRecord[];
          createdAt?: { toDate?: () => Date };
        };
        if (data.banned) {
          writeLocalPinSession(null);
          pinSessionRef.current = null;
          setErrorBanner('تم حجب هذا الحساب من قبل إدارة التطبيق.');
          return false;
        }
        const parsedExtras = parseExtraLinesField(data.extraLines);
        const matchesPrimaryOrBonus =
          data.normalized === savedPin.normalized ||
          parsedExtras.some((e) => e.normalized === savedPin.normalized);
        if (!data.active || data.purged || !matchesPrimaryOrBonus) {
          writeLocalPinSession(null);
          pinSessionRef.current = null;
          return false;
        }

        const now = Date.now();
        const isPendingAccountExpired =
          !data.isGolden &&
          data.lineTier === 'pending_payment' &&
          Number(data.pendingHoldExpiresAtMs || 0) > 0 &&
          now > Number(data.pendingHoldExpiresAtMs || 0);
        const isGraceAccountExpired =
          !data.isGolden &&
          Number(data.graceUntilMs || 0) > 0 &&
          now > Number(data.graceUntilMs || 0);

        if (isPendingAccountExpired || isGraceAccountExpired) {
          try {
            const purgeBatch = writeBatch(db);
            purgeBatch.update(doc(db, 'lineLocks', savedPin.normalized), {
              active: false,
              proofEcho: savedPin.lockProof,
              holdKind: 'none',
              holdUntilMs: 0,
              updatedAt: serverTimestamp(),
            });
            purgeBatch.update(doc(db, 'lineDirectory', savedPin.normalized), {
              active: false,
              holdKind: 'none',
              holdUntilMs: 0,
              updatedAt: serverTimestamp(),
            });
            purgeBatch.update(doc(db, 'pinAccounts', savedPin.accountId), {
              active: false,
              purged: true,
              updatedAt: serverTimestamp(),
            });
            await purgeBatch.commit();
          } catch {
            // ignore cleanup batch failure; lineLocks holdUntilMs already makes it reclaimable
          }
          writeLocalPinSession(null);
          pinSessionRef.current = null;
          setErrorBanner(
            isPendingAccountExpired
              ? 'انتهت مهلة الـ 3 أيام لتأكيد العضوية الذهبية وسقط الرقم، وأصبح متاحاً للجميع.'
              : 'انتهت مهلة الـ 30 يوماً بعد التجربة المجانية وتم شطب الرقم من الحساب.'
          );
          return false;
        }

        let validPendingNormalized = data.pendingNormalized || '';
        let validPendingFormatted = data.pendingFormatted || '';
        let validPendingCountry = data.pendingCountryCode || '';
        let validPendingDial = data.pendingDialCode || '';
        let validPendingUntil = Number(data.pendingHoldUntilMs || 0);
        if (validPendingNormalized && validPendingUntil > 0 && now > validPendingUntil) {
          validPendingNormalized = '';
          validPendingFormatted = '';
          validPendingCountry = '';
          validPendingDial = '';
          validPendingUntil = 0;
          void updateDoc(doc(db, 'pinAccounts', savedPin.accountId), {
            pendingNormalized: '',
            pendingFormatted: '',
            pendingCountryCode: '',
            pendingDialCode: '',
            pendingHoldUntilMs: 0,
            updatedAt: serverTimestamp(),
          }).catch(() => {});
        }

        const loadedPinAccount: UserLineAccount = {
          normalized: data.normalized,
          formatted: data.formatted,
          countryCode: data.countryCode,
          dialCode: data.dialCode,
          displayName: data.displayName,
          avatarUrl: data.avatarUrl || undefined,
          ownerUid: data.accountId,
          authMode: 'pin',
          isGolden: Boolean(data.isGolden),
          goldenExpiresAt: data.goldenExpiresAt,
          lineTier: data.lineTier || (data.isGolden ? 'golden' : 'free_trial'),
          trialExpiresAtMs: Number(data.trialExpiresAtMs || 0) || undefined,
          graceUntilMs: Number(data.graceUntilMs || 0) || undefined,
          pendingHoldExpiresAtMs: Number(data.pendingHoldExpiresAtMs || 0) || undefined,
          hasUsedFreeTrial: Boolean(data.hasUsedFreeTrial),
          purged: Boolean(data.purged),
          pendingNormalized: validPendingNormalized || undefined,
          pendingFormatted: validPendingFormatted || undefined,
          pendingCountryCode: validPendingCountry || undefined,
          pendingDialCode: validPendingDial || undefined,
          pendingHoldUntilMs: validPendingUntil || undefined,
          banned: Boolean(data.banned),
          rejectAllCalls: Boolean(data.rejectAllCalls),
          awayGreeting: parseAwayConfig(data),
          blockedNumbers: Array.isArray(data.blockedNumbers) ? data.blockedNumbers : [],
          extraLines: parsedExtras,
          createdAt: data.createdAt?.toDate
            ? data.createdAt.toDate().toISOString()
            : new Date().toISOString(),
        };

        const lockedFromCalls =
          isAccountPendingPayment(loadedPinAccount) || isAccountTrialExpired(loadedPinAccount);
        let ticket: string | null = null;
        if (!lockedFromCalls) {
          ticket = await mintWsTicketForPin(savedPin);
          if (!ticket) {
            // Re-check via pin-ws-ticket response; do not log out if account exists
            ticket = null;
          }
        }

        setAccount(loadedPinAccount);
        setHasPriorFreeTrial(Boolean(data.hasUsedFreeTrial || !data.isGolden));
        setWsTicket(ticket);
        setIsCallerMode(false);
        await Promise.allSettled([
          loadCallHistoryFromFirestore('pinAccounts', savedPin.accountId),
          loadContactsFromFirestore('pinAccounts', savedPin.accountId),
          loadMessagesFromFirestore('pinAccounts', savedPin.accountId, data.normalized),
        ]);
        return true;
      } catch (err) {
        // Fallback to server-side PIN verification when direct browser Firestore connection is unavailable
        const serverRes = await mintWsSessionForPin(savedPin);
        if (serverRes?.wsTicket && serverRes.account) {
          setAccount(serverRes.account);
          setWsTicket(serverRes.wsTicket);
          setIsCallerMode(false);
          return true;
        }
        if (isFirestoreUnavailableError(err)) {
          pendingOfflineRetry = true;
        }
        return false;
      }
    };

    const loadUserOrFallback = async (user: User | null) => {
      if (disposed) return;

      const preferPin = readPreferredAuthMode() === 'pin' && Boolean(readLocalPinSession());
      if (!user || preferPin) {
        setLoadingAccount(true);
        const restoredPin = await restoreSavedPinSession();
        if (restoredPin) {
          if (!disposed) setLoadingAccount(false);
          return;
        }
        if (!user) {
          if (!disposed) {
            setAccount(null);
            setHasPriorFreeTrial(false);
            setHistory([]);
            setContacts(readLocalContacts());
            const callerTicket = await mintCallerOnlyTicket();
            if (!disposed) {
              setWsTicket(callerTicket);
              setIsCallerMode(Boolean(callerTicket));
            }
            setLoadingAccount(false);
          }
          return;
        }
      }

      setLoadingAccount(true);
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        pendingOfflineRetry = true;
        const callerTicket = await mintCallerOnlyTicket();
        if (!disposed) {
          setWsTicket((prev) => prev || callerTicket);
          setIsCallerMode(Boolean(callerTicket));
          setLoadingAccount(false);
        }
        return;
      }

      const userDocPath = `users/${user.uid}`;
      try {
        const snap = await getDoc(doc(db, 'users', user.uid));
        if (disposed) return;
        if (snap.exists()) {
          const data = snap.data() as {
            normalized: string;
            formatted: string;
            countryCode: string;
            dialCode: string;
            displayName: string;
            avatarUrl?: string;
            ownerUid: string;
            banned?: boolean;
            isGolden?: boolean;
            goldenExpiresAt?: string;
            lineTier?: LineTier;
            trialExpiresAtMs?: number;
            graceUntilMs?: number;
            pendingHoldExpiresAtMs?: number;
            hasUsedFreeTrial?: boolean;
            purged?: boolean;
            pendingNormalized?: string;
            pendingFormatted?: string;
            pendingCountryCode?: string;
            pendingDialCode?: string;
            pendingHoldUntilMs?: number;
            rejectAllCalls?: boolean;
            awayGreetingMode?: string;
            awayGreetingText?: string;
            awayGreetingAudio?: string;
            blockedNumbers?: string[];
            extraLines?: ExtraLineRecord[];
            createdAt?: { toDate?: () => Date };
          };
          if (data.banned) {
            setErrorBanner('تم حجب هذا الحساب من قبل إدارة التطبيق.');
            setAccount(null);
            setWsTicket(null);
            setLoadingAccount(false);
            return;
          }

          const usedPriorTrial = Boolean(data.hasUsedFreeTrial ?? true);
          setHasPriorFreeTrial(usedPriorTrial);
          const now = Date.now();

          if (data.purged) {
            setAccount(null);
            setHistory([]);
            const callerTicket = await mintCallerOnlyTicket();
            setWsTicket(callerTicket);
            setIsCallerMode(Boolean(callerTicket));
            setLoadingAccount(false);
            return;
          }

          const isPendingAccountExpired =
            !data.isGolden &&
            data.lineTier === 'pending_payment' &&
            Number(data.pendingHoldExpiresAtMs || 0) > 0 &&
            now > Number(data.pendingHoldExpiresAtMs || 0);
          const isGraceAccountExpired =
            !data.isGolden &&
            Number(data.graceUntilMs || 0) > 0 &&
            now > Number(data.graceUntilMs || 0);

          if (isPendingAccountExpired || isGraceAccountExpired) {
            try {
              const purgeBatch = writeBatch(db);
              purgeBatch.delete(doc(db, 'lineLocks', data.normalized));
              purgeBatch.delete(doc(db, 'lineDirectory', data.normalized));
              purgeBatch.delete(doc(db, 'linePublicMeta', data.normalized));
              purgeBatch.update(doc(db, 'users', user.uid), {
                purged: true,
                pendingNormalized: '',
                pendingFormatted: '',
                pendingCountryCode: '',
                pendingDialCode: '',
                pendingHoldUntilMs: 0,
                updatedAt: serverTimestamp(),
              });
              await purgeBatch.commit();
            } catch {
              // ignore cleanup errors if lock already absent
            }
            setAccount(null);
            setHistory([]);
            const callerTicket = await mintCallerOnlyTicket();
            setWsTicket(callerTicket);
            setIsCallerMode(Boolean(callerTicket));
            setErrorBanner(
              isPendingAccountExpired
                ? 'انتهت مهلة الـ 3 أيام لتأكيد العضوية الذهبية وسقط الرقم، وأصبح متاحاً للجميع.'
                : 'انتهت مهلة الـ 30 يوماً بعد التجربة المجانية وتم شطب الرقم من الحساب.'
            );
            setLoadingAccount(false);
            return;
          }

          let validPendingNormalized = data.pendingNormalized || '';
          let validPendingFormatted = data.pendingFormatted || '';
          let validPendingCountry = data.pendingCountryCode || '';
          let validPendingDial = data.pendingDialCode || '';
          let validPendingUntil = Number(data.pendingHoldUntilMs || 0);
          if (validPendingNormalized && validPendingUntil > 0 && now > validPendingUntil) {
            validPendingNormalized = '';
            validPendingFormatted = '';
            validPendingCountry = '';
            validPendingDial = '';
            validPendingUntil = 0;
            void updateDoc(doc(db, 'users', user.uid), {
              pendingNormalized: '',
              pendingFormatted: '',
              pendingCountryCode: '',
              pendingDialCode: '',
              pendingHoldUntilMs: 0,
              updatedAt: serverTimestamp(),
            }).catch(() => {});
          }

          const loadedAccount: UserLineAccount = {
            normalized: data.normalized,
            formatted: data.formatted,
            countryCode: data.countryCode,
            dialCode: data.dialCode,
            displayName: data.displayName,
            avatarUrl: data.avatarUrl || undefined,
            ownerUid: data.ownerUid,
            authMode: 'google',
            isGolden: Boolean(data.isGolden),
            goldenExpiresAt: data.goldenExpiresAt,
            lineTier: data.lineTier || (data.isGolden ? 'golden' : 'free_trial'),
            trialExpiresAtMs: Number(data.trialExpiresAtMs || 0) || undefined,
            graceUntilMs: Number(data.graceUntilMs || 0) || undefined,
            pendingHoldExpiresAtMs: Number(data.pendingHoldExpiresAtMs || 0) || undefined,
            hasUsedFreeTrial: usedPriorTrial,
            purged: Boolean(data.purged),
            pendingNormalized: validPendingNormalized || undefined,
            pendingFormatted: validPendingFormatted || undefined,
            pendingCountryCode: validPendingCountry || undefined,
            pendingDialCode: validPendingDial || undefined,
            pendingHoldUntilMs: validPendingUntil || undefined,
            banned: Boolean(data.banned),
            rejectAllCalls: Boolean(data.rejectAllCalls),
            awayGreeting: parseAwayConfig(data),
            blockedNumbers: Array.isArray(data.blockedNumbers) ? data.blockedNumbers : [],
            extraLines: parseExtraLinesField(data.extraLines),
            createdAt: data.createdAt?.toDate
              ? data.createdAt.toDate().toISOString()
              : new Date().toISOString(),
          };
          setAccount(loadedAccount);
          const lockedFromCalls =
            isAccountPendingPayment(loadedAccount) || isAccountTrialExpired(loadedAccount);
          const ticket = lockedFromCalls ? null : await mintWsTicketForUser(user, loadedAccount);
          setWsTicket(ticket);
          setIsCallerMode(false);
          setErrorBanner(null);
          pendingOfflineRetry = false;
          await Promise.all([
            loadCallHistoryFromFirestore('users', user.uid),
            loadContactsFromFirestore('users', user.uid),
            loadMessagesFromFirestore('users', user.uid, data.normalized),
          ]);
        } else {
          setHasPriorFreeTrial(false);
          const restoredPin = await restoreSavedPinSession();
          if (!restoredPin && !disposed) {
            setAccount(null);
            setHistory([]);
            const callerTicket = await mintCallerOnlyTicket();
            setWsTicket(callerTicket);
            setIsCallerMode(Boolean(callerTicket));
          }
        }
      } catch (err) {
        if (isFirestoreUnavailableError(err)) {
          pendingOfflineRetry = true;
          const restoredPin = await restoreSavedPinSession();
          if (!restoredPin && !disposed) {
            const callerTicket = await mintCallerOnlyTicket();
            setWsTicket(callerTicket);
            setIsCallerMode(Boolean(callerTicket));
          }
          if (!disposed) {
            setErrorBanner('تعذر الوصول لقاعدة البيانات مؤقتاً، سيتم استعادة رقمك تلقائياً عند استقرار الإنترنت.');
          }
          return;
        }
        handleFirestoreError(err, OperationType.GET, userDocPath);
      } finally {
        if (!disposed) setLoadingAccount(false);
      }
    };

    const handleNetworkBackOnline = () => {
      if (disposed) return;
      void enableNetwork(db).catch(() => {});
      if (pendingOfflineRetry) {
        pendingOfflineRetry = false;
        setErrorBanner(null);
        void loadUserOrFallback(firebaseUserRef.current);
      }
    };

    window.addEventListener('online', handleNetworkBackOnline);

    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      firebaseUserRef.current = user;
      setAuthReady(true);
      void loadUserOrFallback(user);
    });

    return () => {
      disposed = true;
      window.removeEventListener('online', handleNetworkBackOnline);
      unsubscribe();
    };
  }, [
    isGuestTab,
    loadCallHistoryFromFirestore,
    loadContactsFromFirestore,
    loadMessagesFromFirestore,
    mintCallerOnlyTicket,
    mintWsSessionForPin,
    mintWsTicketForPin,
    mintWsTicketForUser,
  ]);

  // Call duration timer
  useEffect(() => {
    if (callPhase !== 'connected') {
      if (callPhase === 'idle' || callPhase === 'ringing_out' || callPhase === 'incoming') {
        setCallSeconds(0);
      }
      return;
    }
    const id = window.setInterval(() => {
      setCallSeconds((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [callPhase]);

  // Speaker volume sync
  useEffect(() => {
    if (remoteAudioRef.current) {
      remoteAudioRef.current.volume = isSpeakerOn ? 1 : 0.35;
    }
  }, [isSpeakerOn]);

  const sendPrefsSyncOverWs = useCallback((acc: UserLineAccount | null) => {
    if (!acc || wsRef.current?.readyState !== WebSocket.OPEN) return;
    wsRef.current.send(
      JSON.stringify({
        type: 'prefs:sync',
        displayName: acc.displayName,
        rejectAllCalls: Boolean(acc.rejectAllCalls),
        awayGreeting: acc.awayGreeting || { mode: 'none', text: '' },
        blockedNumbers: acc.blockedNumbers || [],
      })
    );
  }, []);

  useEffect(() => {
    sendPrefsSyncOverWs(account);
  }, [account, sendPrefsSyncOverWs]);

  // Connect WebSocket signaling whenever wsTicket or wsReconnectNonce changes
  useEffect(() => {
    if (!wsTicket) {
      setWsStatus('disconnected');
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
      return;
    }

    let closedIntentionally = false;
    let reconnectTimer: number | null = null;
    let pingTimer: number | null = null;
    let failedBeforeOpenCount = 0;

    const connect = () => {
      if (closedIntentionally) return;
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      if (pingTimer !== null) {
        window.clearInterval(pingTimer);
        pingTimer = null;
      }

      setWsStatus('connecting');
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const url = `${protocol}//${window.location.host}/ws?ticket=${encodeURIComponent(wsTicket)}`;
      const ws = new WebSocket(url);
      wsRef.current = ws;
      let openedForThisSocket = false;

      ws.onopen = () => {
        openedForThisSocket = true;
        failedBeforeOpenCount = 0;
        setWsStatus('connected');
        sendPrefsSyncOverWs(accountRef.current);
        pingTimer = window.setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'ping' }));
          }
        }, 20000);
      };

      ws.onmessage = async (event) => {
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(String(event.data)) as Record<string, unknown>;
        } catch {
          return;
        }

        const type = typeof msg.type === 'string' ? msg.type : '';

        if (type === 'connected' || type === 'presence:count') {
          if (typeof msg.onlineCount === 'number') {
            setOnlineCount(msg.onlineCount);
          }
          return;
        }

        if (type === 'chat:receive') {
          const incomingMsg = msg.message as ChatMessage | undefined;
          if (!incomingMsg || !incomingMsg.id || !incomingMsg.peerNormalized) return;

          // Double-check local block list
          const blocked = accountRef.current?.blockedNumbers || [];
          if (blocked.includes(incomingMsg.senderNormalized)) {
            return;
          }

          setChatMessages((prev) => {
            if (prev.some((m) => m.id === incomingMsg.id)) return prev;
            const next = [...prev, { ...incomingMsg, isOutgoing: false }].sort(
              (a, b) => a.createdAt - b.createdAt
            );
            const key =
              accountRef.current && !accountRef.current.isGuest
                ? accountRef.current.normalized
                : 'caller';
            writeLocalChatMessages(key, next);
            return next;
          });

          void persistChatMessageToFirestore({ ...incomingMsg, isOutgoing: false });

          if (activeChatPeerRef.current !== incomingMsg.peerNormalized) {
            setUnreadByPeer((prev) => ({
              ...prev,
              [incomingMsg.peerNormalized]: (prev[incomingMsg.peerNormalized] || 0) + 1,
            }));
          }
          soundEngine.playConnectChime();

          const calledFormatted = String(msg.calledFormatted || '');
          if (
            typeof Notification !== 'undefined' &&
            Notification.permission === 'granted' &&
            document.hidden
          ) {
            try {
              const preview =
                incomingMsg.kind === 'text'
                  ? incomingMsg.text || 'رسالة جديدة'
                  : incomingMsg.kind === 'voicemail'
                    ? 'رسالة صوتية جديدة'
                    : 'رسالة جديدة';
              const targetSuffix = calledFormatted ? ` (على: ${calledFormatted})` : '';
              new Notification(`رسالة جديدة من ${incomingMsg.senderName}${targetSuffix}`, {
                body: preview.slice(0, 100),
                icon: '/pwa-192x192.png',
              });
            } catch {
              // ignore notification error
            }
          }
          return;
        }

        if (type === 'chat:react') {
          const messageId = String(msg.messageId || '');
          const reactor = String(msg.reactorNormalized || '');
          const emoji = String(msg.emoji || '');
          if (!messageId || !reactor) return;
          setChatMessages((prev) => {
            let changedMsg: ChatMessage | null = null;
            const next = prev.map((m) => {
              if (m.id !== messageId) return m;
              const updatedReactions = { ...m.reactions };
              if (!emoji) {
                delete updatedReactions[reactor];
              } else {
                updatedReactions[reactor] = emoji;
              }
              changedMsg = { ...m, reactions: updatedReactions };
              return changedMsg;
            });
            const key =
              accountRef.current && !accountRef.current.isGuest
                ? accountRef.current.normalized
                : 'caller';
            writeLocalChatMessages(key, next);
            if (changedMsg) void persistChatMessageToFirestore(changedMsg);
            return next;
          });
          return;
        }

        if (type === 'chat:delete') {
          const messageId = String(msg.messageId || '');
          if (!messageId) return;
          setChatMessages((prev) => {
            let changedMsg: ChatMessage | null = null;
            const next = prev.map((m) => {
              if (m.id !== messageId) return m;
              changedMsg = {
                ...m,
                deletedForAll: true,
                text: undefined,
                mediaDataUrl: undefined,
                linkUrl: undefined,
              };
              return changedMsg;
            });
            const key =
              accountRef.current && !accountRef.current.isGuest
                ? accountRef.current.normalized
                : 'caller';
            writeLocalChatMessages(key, next);
            if (changedMsg) void persistChatMessageToFirestore(changedMsg);
            return next;
          });
          return;
        }

        if (type === 'chat:typing') {
          const from = String(msg.from || '');
          const typing = Boolean(msg.typing);
          if (!from) return;
          setTypingPeers((prev) => ({ ...prev, [from]: typing }));
          if (typingTimersRef.current[from]) {
            window.clearTimeout(typingTimersRef.current[from]);
          }
          if (typing) {
            typingTimersRef.current[from] = window.setTimeout(() => {
              setTypingPeers((prev) => ({ ...prev, [from]: false }));
            }, 3500);
          }
          return;
        }

        if (type === 'chat:error') {
          const message = String(msg.message || 'تعذر إرسال الرسالة.');
          setErrorBanner(message);
          return;
        }

        if (type === 'call:incoming') {
          const callId = String(msg.callId || '');
          const from = String(msg.from || '');
          const fromFormatted = String(msg.fromFormatted || formatInternationalNumber(from));
          const fromName = String(msg.fromName || 'متصل دولي');
          const fromCountryCode = String(msg.fromCountryCode || '');
          const toNumberRaw = normalizePhoneDigits(String(msg.toNumber || ''));
          const toFormattedRaw = String(
            msg.toFormatted || (toNumberRaw ? formatInternationalNumber(toNumberRaw) : '')
          );
          const sdp = msg.sdp as RTCSessionDescriptionInit;

          const blocked = accountRef.current?.blockedNumbers || [];
          const rejectAll = Boolean(accountRef.current?.rejectAllCalls);
          if (rejectAll || blocked.includes(from)) {
            ws.send(
              JSON.stringify({
                type: 'call:reject',
                to: from,
                callId,
                reason: rejectAll ? 'dnd' : 'blocked',
              })
            );
            return;
          }

          if (callPhaseRef.current !== 'idle' && callPhaseRef.current !== 'ended') {
            ws.send(
              JSON.stringify({
                type: 'call:reject',
                to: from,
                callId,
                reason: 'busy',
              })
            );
            return;
          }

          incomingOfferRef.current = {
            callId,
            from,
            fromFormatted,
            fromName,
            fromCountryCode,
            sdp,
          };
          pendingIceRef.current = [];
          setActiveCall({
            callId,
            direction: 'incoming',
            peerNormalized: from,
            peerFormatted: fromFormatted,
            peerName: fromName,
            peerCountryCode: fromCountryCode,
            calledNormalized: toNumberRaw || undefined,
            calledFormatted: toFormattedRaw || undefined,
          });
          setCallPhase('incoming');
          soundEngine.startIncomingRing();

          if (
            typeof Notification !== 'undefined' &&
            Notification.permission === 'granted' &&
            document.hidden
          ) {
            try {
              const targetSuffix = toFormattedRaw ? ` · على: ${toFormattedRaw}` : '';
              new Notification('مكالمة دولية واردة — زاد (ZADTOO)', {
                body: `${fromName} (${fromFormatted})${targetSuffix}`,
                icon: '/pwa-192x192.png',
              });
            } catch {
              // ignore notification error
            }
          }
          return;
        }

        if (type === 'call:answered') {
          const callId = String(msg.callId || '');
          if (activeCallRef.current?.callId !== callId || !pcRef.current) return;
          if (ringTimeoutRef.current !== null) {
            window.clearTimeout(ringTimeoutRef.current);
            ringTimeoutRef.current = null;
          }
          soundEngine.stopAllRings();
          soundEngine.playConnectChime();
          const sdp = msg.sdp as RTCSessionDescriptionInit;
          await pcRef.current.setRemoteDescription(new RTCSessionDescription(sdp));
          for (const candidate of pendingIceRef.current) {
            await pcRef.current.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => {});
          }
          pendingIceRef.current = [];
          setCallPhase('connected');
          setActiveCall((prev) => (prev ? { ...prev, startedAt: Date.now() } : prev));
          return;
        }

        if (type === 'call:ice') {
          const callId = String(msg.callId || '');
          if (activeCallRef.current?.callId !== callId) return;
          const candidate = msg.candidate as RTCIceCandidateInit | undefined;
          if (!candidate) return;
          if (pcRef.current && pcRef.current.remoteDescription) {
            await pcRef.current.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => {});
          } else {
            pendingIceRef.current.push(candidate);
          }
          return;
        }

        if (type === 'call:away') {
          const callId = String(msg.callId || '');
          if (activeCallRef.current?.callId !== callId) return;
          const peerNormalized = String(msg.to || activeCallRef.current.peerNormalized);
          const peerFormatted = String(msg.peerFormatted || activeCallRef.current.peerFormatted);
          const peerName = String(msg.peerName || activeCallRef.current.peerName);
          const reasonLabel = String(msg.reasonLabel || 'المستلم غير متاح حالياً');
          const modeRaw = msg.greetingMode;
          const greetingMode: AwayGreetingMode =
            modeRaw === 'tts' || modeRaw === 'recorded' ? modeRaw : 'none';
          const greetingText = String(msg.greetingText || '');
          const greetingAudioDataUrl =
            typeof msg.greetingAudioDataUrl === 'string' ? msg.greetingAudioDataUrl : undefined;

          finishCallUi(reasonLabel, 'unavailable');
          triggerAwayGreetingPlayback({
            peerNormalized,
            peerFormatted,
            peerName,
            peerCountryCode: detectCountryFromDigits(peerNormalized)?.code || '',
            reasonLabel,
            greetingMode,
            greetingText,
            greetingAudioDataUrl,
          });
          return;
        }

        if (type === 'call:rejected') {
          const callId = String(msg.callId || '');
          if (activeCallRef.current?.callId !== callId) return;
          const currentCall = activeCallRef.current;
          const rawReason = String(msg.reason || 'declined');
          const reason =
            rawReason === 'busy'
              ? 'الخط مشغول بمكالمة أخرى'
              : rawReason === 'dnd'
                ? 'المستلم مفعّل عدم الإزعاج'
                : 'تم إلغاء المكالمة / عدم الرد';

          const greetingObj = msg.awayGreeting as AwayGreetingConfig | undefined;
          finishCallUi(reason, 'declined');
          if (rawReason !== 'blocked') {
            triggerAwayGreetingPlayback({
              peerNormalized: currentCall.peerNormalized,
              peerFormatted: String(msg.peerFormatted || currentCall.peerFormatted),
              peerName: String(msg.peerName || currentCall.peerName),
              peerCountryCode: String(msg.peerCountryCode || currentCall.peerCountryCode || ''),
              reasonLabel: reason,
              greetingMode:
                greetingObj?.mode === 'recorded' || greetingObj?.mode === 'tts'
                  ? greetingObj.mode
                  : 'tts',
              greetingText: greetingObj?.text || DEFAULT_AWAY_TEXT,
              greetingAudioDataUrl: greetingObj?.audioDataUrl,
            });
          }
          return;
        }

        if (type === 'call:ended') {
          const callId = String(msg.callId || '');
          if (activeCallRef.current?.callId !== callId) return;
          const wasConnected = callPhaseRef.current === 'connected';
          finishCallUi(
            wasConnected ? 'انتهت المكالمة' : 'مكالمة فائتة',
            wasConnected ? 'answered' : 'missed'
          );
          return;
        }

        if (type === 'call:error') {
          const callId = String(msg.callId || '');
          if (activeCallRef.current?.callId !== callId) return;
          const currentCall = activeCallRef.current;
          const code = String(msg.code || '');
          const message = String(msg.message || 'هذا الشخص غير متاح حالياً');
          const canLeaveVoicemail = Boolean(msg.canLeaveVoicemail);
          finishCallUi(message, 'unavailable');
          if (canLeaveVoicemail) {
            triggerAwayGreetingPlayback({
              peerNormalized: currentCall.peerNormalized,
              peerFormatted: String(msg.peerFormatted || currentCall.peerFormatted),
              peerName: String(msg.peerName || currentCall.peerName),
              peerCountryCode: currentCall.peerCountryCode || '',
              reasonLabel: message,
              greetingMode: 'none',
              greetingText: 'الخط غير متاح حالياً، يمكنك ترك رسالة صوتية ليسمعها فور اتصاله.',
            });
          } else if (code !== 'UNREGISTERED') {
            setErrorBanner(message);
          }
          return;
        }

        if (type === 'call:dtmf') {
          const digit = String(msg.digit || '');
          if (digit) soundEngine.playDtmf(digit);
        }
      };

      ws.onclose = (ev) => {
        if (pingTimer !== null) {
          window.clearInterval(pingTimer);
          pingTimer = null;
        }
        if (closedIntentionally) return;

        setWsStatus('disconnected');

        if (ev.code === 4002) {
          setErrorBanner('تم فتح نفس الرقم في نافذة أو تطبيق آخر. اضغط «إعادة الاتصال» لاستخدام الخط هنا.');
          return;
        }

        if (ev.code === 4003) {
          setErrorBanner('تم تعليق هذا الخط من قبل إدارة التطبيق.');
          return;
        }

        if (ev.code === 4001) {
          return;
        }

        if (!openedForThisSocket) {
          failedBeforeOpenCount += 1;
        } else {
          failedBeforeOpenCount = 0;
        }

        const delayMs =
          failedBeforeOpenCount > 0
            ? Math.min(8000, 1500 * failedBeforeOpenCount)
            : 1500;

        reconnectTimer = window.setTimeout(() => {
          void (async () => {
            if (closedIntentionally) return;
            if (!openedForThisSocket) {
              const freshTicket = await refreshCurrentWsTicket();
              if (closedIntentionally) return;
              if (freshTicket && freshTicket !== wsTicket) {
                setWsTicket(freshTicket);
                return;
              }
            }
            connect();
          })();
        }, delayMs);
      };
    };

    const handleWakeOrOnline = () => {
      if (closedIntentionally || document.hidden) return;
      const state = wsRef.current?.readyState;
      if (state !== WebSocket.OPEN && state !== WebSocket.CONNECTING) {
        connect();
      }
    };

    connect();
    window.addEventListener('online', handleWakeOrOnline);
    document.addEventListener('visibilitychange', handleWakeOrOnline);

    return () => {
      closedIntentionally = true;
      window.removeEventListener('online', handleWakeOrOnline);
      document.removeEventListener('visibilitychange', handleWakeOrOnline);
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      if (pingTimer !== null) window.clearInterval(pingTimer);
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [
    finishCallUi,
    persistChatMessageToFirestore,
    refreshCurrentWsTicket,
    sendPrefsSyncOverWs,
    triggerAwayGreetingPlayback,
    wsReconnectNonce,
    wsTicket,
  ]);

  const reconnectNetwork = useCallback(async () => {
    setErrorBanner(null);
    setWsStatus('connecting');
    const freshTicket = await refreshCurrentWsTicket();
    if (freshTicket && freshTicket !== wsTicket) {
      setWsTicket(freshTicket);
    } else {
      setWsReconnectNonce((n) => n + 1);
    }
  }, [refreshCurrentWsTicket, wsTicket]);

  const signInWithGoogle = useCallback(async () => {
    setErrorBanner(null);
    try {
      await signInWithPopup(auth, googleProvider);
      writePreferredAuthMode('google');
    } catch {
      setErrorBanner('لم يكتمل تسجيل الدخول بحساب Google. تأكد من السماح بالنوافذ المنبثقة.');
    }
  }, []);

  const signOutAccount = useCallback(async () => {
    stopMediaAndPc();
    setCallPhase('idle');
    setActiveCall(null);
    setWsTicket(null);
    setAccount(null);
    setHistory([]);
    setIsCallerMode(false);
    pinSessionRef.current = null;
    writeLocalPinSession(null);
    writePreferredAuthMode(null);
    if (!isGuestTab && firebaseUserRef.current) {
      await signOut(auth);
    } else if (!isGuestTab) {
      const callerTicket = await mintCallerOnlyTicket();
      setWsTicket(callerTicket);
      setIsCallerMode(Boolean(callerTicket));
    }
  }, [isGuestTab, mintCallerOnlyTicket, stopMediaAndPc]);

  const checkNumberAvailability = useCallback(async (normalized: string): Promise<boolean> => {
    if (normalized === ECHO_TEST_NUMBER) return false;
    if (
      accountRef.current?.normalized === normalized ||
      accountRef.current?.extraLines?.some((e) => e.normalized === normalized)
    ) {
      return true;
    }
    if (typeof navigator !== 'undefined' && !navigator.onLine) return true;
    try {
      const dirSnap = await getDoc(doc(db, 'lineDirectory', normalized));
      if (dirSnap.exists()) {
        const d = dirSnap.data() as { active?: boolean; holdUntilMs?: number };
        if (d.active !== true) return true;
        if (d.holdUntilMs && d.holdUntilMs > 0 && Date.now() > d.holdUntilMs) {
          return true;
        }
        return false;
      }
      const user = firebaseUserRef.current;
      if (user) {
        try {
          const lockSnap = await getDoc(doc(db, 'lineLocks', normalized));
          if (!lockSnap.exists()) return true;
          const ld = lockSnap.data() as { ownerUid?: string; active?: boolean; holdUntilMs?: number };
          if (ld.ownerUid === user.uid || ld.active === false) return true;
          if (ld.holdUntilMs && ld.holdUntilMs > 0 && Date.now() > ld.holdUntilMs) return true;
          return false;
        } catch {
          return false;
        }
      }
      return true;
    } catch (err) {
      if (isFirestoreUnavailableError(err)) return true;
      handleFirestoreError(err, OperationType.GET, `lineDirectory/${normalized}`);
    }
  }, []);

  const claimPermanentLine = useCallback(
    async (params: {
      normalized: string;
      formatted: string;
      countryCode: string;
      dialCode: string;
      displayName: string;
    }): Promise<ClaimLineOutcome> => {
      const user = firebaseUserRef.current;
      if (!user) {
        throw new Error('يرجى تسجيل الدخول بحساب Google أولاً أو استخدام رمز الـ 4 أرقام.');
      }

      const currentAccount = accountRef.current;
      if (currentAccount?.isGolden && !currentAccount.purged) {
        throw new Error('أصحاب العضوية الذهبية لا يمكنهم تغيير أو حذف أرقامهم المحجوزة.');
      }
      if (currentAccount && currentAccount.normalized === params.normalized && !currentAccount.purged) {
        throw new Error('هذا هو رقمك الحالي بالفعل.');
      }

      const now = Date.now();
      const hasActiveAccountLine = Boolean(
        currentAccount && !currentAccount.purged && currentAccount.authMode === 'google'
      );

      if (
        hasActiveAccountLine &&
        currentAccount?.pendingNormalized &&
        currentAccount.pendingNormalized !== params.normalized &&
        currentAccount.pendingHoldUntilMs &&
        now <= currentAccount.pendingHoldUntilMs
      ) {
        throw new Error(
          `لديك رقم معلق بانتظار الدفع (${currentAccount.pendingFormatted}). أتمم الدفع لتفعيله أو انتظر انتهاء مهلة الـ 3 أيام.`
        );
      }

      let isReclaim = false;
      try {
        const dirSnap = await getDoc(doc(db, 'lineDirectory', params.normalized));
        if (dirSnap.exists()) {
          const d = dirSnap.data() as { active?: boolean; holdUntilMs?: number };
          const stillHeld = d.active === true && !(d.holdUntilMs && d.holdUntilMs > 0 && now > d.holdUntilMs);
          if (stillHeld && currentAccount?.normalized !== params.normalized) {
            throw new Error('هذا الرقم محجوز لمستخدم آخر. اختر رقماً آخر.');
          }
          isReclaim = true;
        }
      } catch (err) {
        if (err instanceof Error && err.message.includes('محجوز لمستخدم آخر')) {
          throw err;
        }
        if (isFirestoreUnavailableError(err)) {
          throw new Error('تعذر الاتصال بقاعدة البيانات حالياً. تأكد من اتصال الإنترنت وحاول مجدداً.');
        }
        handleFirestoreError(err, OperationType.GET, `lineDirectory/${params.normalized}`);
      }

      const analysis = analyzeRoyalGoldenNumber(params.normalized);
      const isAlreadyPriorGoogleUser = hasActiveAccountLine || hasPriorFreeTrialRef.current;
      const requiresPayment = analysis.isGolden || isAlreadyPriorGoogleUser;
      const cleanName = (params.displayName.trim() || user.displayName || 'مستخدم ZADTOO').slice(0, 32);

      const batch = writeBatch(db);

      // Case 1: User already has an existing line -> hold NEW number for 3 days until $10 payment confirmed
      if (hasActiveAccountLine && currentAccount) {
        const holdUntilMs = now + PENDING_HOLD_MS;
        if (isReclaim) {
          batch.update(doc(db, 'lineLocks', params.normalized), {
            ownerUid: user.uid,
            ownerType: 'google',
            active: true,
            lockProof: '',
            proofEcho: '',
            holdKind: 'pending_payment',
            holdUntilMs,
            updatedAt: serverTimestamp(),
          });
        } else {
          batch.set(doc(db, 'lineLocks', params.normalized), {
            ownerUid: user.uid,
            ownerType: 'google',
            active: true,
            lockProof: '',
            proofEcho: '',
            holdKind: 'pending_payment',
            holdUntilMs,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        batch.set(doc(db, 'lineDirectory', params.normalized), {
          active: true,
          ownerType: 'google',
          holdKind: 'pending_payment',
          holdUntilMs,
          updatedAt: serverTimestamp(),
        });

        batch.set(doc(db, 'linePublicMeta', params.normalized), {
          displayName: cleanName,
          isGolden: false,
          banned: false,
          rejectAllCalls: false,
          awayGreetingMode: 'none',
          awayGreetingText: '',
          awayGreetingAudio: '',
          updatedAt: serverTimestamp(),
        });

        batch.update(doc(db, 'users', user.uid), {
          pendingNormalized: params.normalized,
          pendingFormatted: params.formatted,
          pendingCountryCode: params.countryCode,
          pendingDialCode: params.dialCode,
          pendingHoldUntilMs: holdUntilMs,
          updatedAt: serverTimestamp(),
        });

        try {
          await batch.commit();
        } catch (err) {
          const msg = err instanceof Error ? err.message : '';
          if (msg.includes('permission-denied') || msg.includes('PERMISSION_DENIED')) {
            throw new Error('هذا الرقم محجوز لمستخدم آخر. اختر رقماً آخر.');
          }
          if (isFirestoreUnavailableError(err)) {
            throw new Error('تعذر حفظ الرقم بسبب انقطاع الإنترنت. حاول مجدداً بعد استقرار الاتصال.');
          }
          handleFirestoreError(err, OperationType.WRITE, `users/${user.uid}`);
        }

        setAccount({
          ...currentAccount,
          pendingNormalized: params.normalized,
          pendingFormatted: params.formatted,
          pendingCountryCode: params.countryCode,
          pendingDialCode: params.dialCode,
          pendingHoldUntilMs: holdUntilMs,
        });

        return {
          requiresPayment: true,
          normalized: params.normalized,
          formatted: params.formatted,
          reasonLabel: analysis.isGolden
            ? analysis.reasonLabel
            : 'تفعيل رقم جديد ($10/سنة — مع تعليق الرقم القديم 30 يوماً)',
          replacesNormalized: currentAccount.normalized,
          pendingCountryCode: params.countryCode,
          pendingDialCode: params.dialCode,
        };
      }

      // Case 2: No active current line (first-time Google user OR previously purged Google user)
      const holdKind = requiresPayment ? 'pending_payment' : 'trial_grace';
      const trialExpiresAtMs = requiresPayment ? 0 : now + TRIAL_DURATION_MS;
      const graceUntilMs = requiresPayment ? 0 : now + TRIAL_DURATION_MS + EXPIRED_GRACE_MS;
      const pendingHoldExpiresAtMs = requiresPayment ? now + PENDING_HOLD_MS : 0;
      const holdUntilMs = requiresPayment ? pendingHoldExpiresAtMs : graceUntilMs;
      const lineTier: LineTier = requiresPayment ? 'pending_payment' : 'free_trial';

      if (isReclaim) {
        batch.update(doc(db, 'lineLocks', params.normalized), {
          ownerUid: user.uid,
          ownerType: 'google',
          active: true,
          lockProof: '',
          proofEcho: '',
          holdKind,
          holdUntilMs,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(doc(db, 'lineLocks', params.normalized), {
          ownerUid: user.uid,
          ownerType: 'google',
          active: true,
          lockProof: '',
          proofEcho: '',
          holdKind,
          holdUntilMs,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      batch.set(doc(db, 'lineDirectory', params.normalized), {
        active: true,
        ownerType: 'google',
        holdKind,
        holdUntilMs,
        updatedAt: serverTimestamp(),
      });

      batch.set(doc(db, 'linePublicMeta', params.normalized), {
        displayName: cleanName,
        isGolden: false,
        banned: false,
        rejectAllCalls: false,
        awayGreetingMode: 'none',
        awayGreetingText: '',
        awayGreetingAudio: '',
        updatedAt: serverTimestamp(),
      });

      if (hasPriorFreeTrialRef.current) {
        // Previously purged Google account -> strictly pending_payment (rules enforce incoming.lineTier == 'pending_payment')
        batch.update(doc(db, 'users', user.uid), {
          normalized: params.normalized,
          formatted: params.formatted,
          countryCode: params.countryCode,
          dialCode: params.dialCode,
          displayName: cleanName,
          lineTier: 'pending_payment',
          pendingHoldExpiresAtMs,
          purged: false,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(doc(db, 'users', user.uid), {
          ownerUid: user.uid,
          normalized: params.normalized,
          formatted: params.formatted,
          countryCode: params.countryCode,
          dialCode: params.dialCode,
          displayName: cleanName,
          isGolden: false,
          lineTier,
          trialExpiresAtMs,
          graceUntilMs,
          pendingHoldExpiresAtMs,
          hasUsedFreeTrial: true,
          purged: false,
          banned: false,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      try {
        await batch.commit();
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        if (msg.includes('permission-denied') || msg.includes('PERMISSION_DENIED')) {
          throw new Error('هذا الرقم محجوز لمستخدم آخر. اختر رقماً آخر.');
        }
        if (isFirestoreUnavailableError(err)) {
          throw new Error('تعذر حفظ الرقم بسبب انقطاع الإنترنت. حاول مجدداً بعد استقرار الاتصال.');
        }
        handleFirestoreError(err, OperationType.WRITE, `users/${user.uid}`);
      }

      pinSessionRef.current = null;
      writeLocalPinSession(null);
      writePreferredAuthMode('google');
      setHasPriorFreeTrial(true);

      const updatedAccount: UserLineAccount = {
        normalized: params.normalized,
        formatted: params.formatted,
        countryCode: params.countryCode,
        dialCode: params.dialCode,
        displayName: cleanName,
        ownerUid: user.uid,
        authMode: 'google',
        isGolden: false,
        lineTier,
        trialExpiresAtMs: trialExpiresAtMs || undefined,
        graceUntilMs: graceUntilMs || undefined,
        pendingHoldExpiresAtMs: pendingHoldExpiresAtMs || undefined,
        hasUsedFreeTrial: true,
        purged: false,
        createdAt: new Date().toISOString(),
      };

      setAccount(updatedAccount);
      if (requiresPayment) {
        setWsTicket(null);
      } else {
        const ticket = await mintWsTicketForUser(user, updatedAccount);
        setWsTicket(ticket);
      }
      setIsCallerMode(false);
      setErrorBanner(null);

      return {
        requiresPayment,
        normalized: params.normalized,
        formatted: params.formatted,
        reasonLabel: analysis.isGolden
          ? analysis.reasonLabel
          : hasPriorFreeTrialRef.current
            ? 'تفعيل رقم ($10/سنة — الحساب استنفد التجربة المجانية)'
            : 'تجربة مجانية لمدة 7 أيام',
      };
    },
    [mintWsTicketForUser]
  );

  const claimPermanentLineWithPin = useCallback(
    async (params: {
      normalized: string;
      formatted: string;
      countryCode: string;
      dialCode: string;
      displayName: string;
      pin4: string;
    }): Promise<ClaimLineOutcome> => {
      if (!isValidFourDigitPin(params.pin4)) {
        throw new Error('أدخل 4 أرقام سرية صحيحة لتثبيت ملكية الرقم.');
      }

      const cleanName = (params.displayName.trim() || 'مستخدم ZADTOO').slice(0, 32);
      const currentAccount = accountRef.current;
      if (currentAccount?.isGolden && !currentAccount.purged) {
        throw new Error('أصحاب العضوية الذهبية لا يمكنهم تغيير أو حذف أرقامهم المحجوزة.');
      }
      const existingPinSession = pinSessionRef.current;
      const hasActivePinAccount = Boolean(
        currentAccount && !currentAccount.purged && currentAccount.authMode === 'pin' && existingPinSession
      );

      if (hasActivePinAccount && currentAccount?.normalized === params.normalized) {
        throw new Error('أنت تستخدم هذا الرقم بالفعل. اختر رقماً جديداً للتبديل إليه.');
      }

      const now = Date.now();
      if (
        hasActivePinAccount &&
        currentAccount?.pendingNormalized &&
        currentAccount.pendingNormalized !== params.normalized &&
        currentAccount.pendingHoldUntilMs &&
        now <= currentAccount.pendingHoldUntilMs
      ) {
        throw new Error(
          `لديك رقم معلق بانتظار الدفع (${currentAccount.pendingFormatted}). أتمم الدفع لتفعيله أو انتظر انتهاء مهلة الـ 3 أيام.`
        );
      }

      let isReclaim = false;
      try {
        const dirSnap = await getDoc(doc(db, 'lineDirectory', params.normalized));
        if (dirSnap.exists()) {
          const d = dirSnap.data() as { active?: boolean; holdUntilMs?: number };
          const stillHeld = d.active === true && !(d.holdUntilMs && d.holdUntilMs > 0 && now > d.holdUntilMs);
          if (stillHeld) {
            throw new Error('هذا الرقم محجوز لمستخدم آخر. اختر رقماً آخر.');
          }
          isReclaim = true;
        }
      } catch (err) {
        if (err instanceof Error && err.message.includes('محجوز لمستخدم آخر')) {
          throw err;
        }
        if (isFirestoreUnavailableError(err)) {
          throw new Error('تعذر الاتصال بقاعدة البيانات حالياً. تأكد من اتصال الإنترنت وحاول مجدداً.');
        }
        handleFirestoreError(err, OperationType.GET, `lineDirectory/${params.normalized}`);
      }

      const analysis = analyzeRoyalGoldenNumber(params.normalized);
      const newCreds = await derivePinCredentials(params.normalized, params.pin4);

      // Case 1: User already has a PIN account line -> lock NEW number for 3 days until $10 confirmed
      if (hasActivePinAccount && currentAccount && existingPinSession) {
        const oldCreds = await derivePinCredentials(existingPinSession.normalized, params.pin4);
        if (oldCreds.lockProof !== existingPinSession.lockProof) {
          throw new Error('الرمز السري (4 أرقام) لا يطابق الرمز المسجل لهذا الخط.');
        }

        const holdUntilMs = now + PENDING_HOLD_MS;
        const batch = writeBatch(db);

        if (isReclaim) {
          batch.update(doc(db, 'lineLocks', params.normalized), {
            ownerUid: existingPinSession.accountId,
            ownerType: 'pin',
            active: true,
            lockProof: newCreds.lockProof,
            proofEcho: '',
            holdKind: 'pending_payment',
            holdUntilMs,
            updatedAt: serverTimestamp(),
          });
        } else {
          batch.set(doc(db, 'lineLocks', params.normalized), {
            ownerUid: existingPinSession.accountId,
            ownerType: 'pin',
            active: true,
            lockProof: newCreds.lockProof,
            proofEcho: '',
            holdKind: 'pending_payment',
            holdUntilMs,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        batch.set(doc(db, 'lineDirectory', params.normalized), {
          active: true,
          ownerType: 'pin',
          holdKind: 'pending_payment',
          holdUntilMs,
          updatedAt: serverTimestamp(),
        });

        batch.set(doc(db, 'linePublicMeta', params.normalized), {
          displayName: cleanName,
          isGolden: false,
          banned: false,
          rejectAllCalls: false,
          awayGreetingMode: 'none',
          awayGreetingText: '',
          awayGreetingAudio: '',
          updatedAt: serverTimestamp(),
        });

        batch.update(doc(db, 'pinAccounts', existingPinSession.accountId), {
          pendingNormalized: params.normalized,
          pendingFormatted: params.formatted,
          pendingCountryCode: params.countryCode,
          pendingDialCode: params.dialCode,
          pendingHoldUntilMs: holdUntilMs,
          updatedAt: serverTimestamp(),
        });

        try {
          await batch.commit();
        } catch (err) {
          const msg = err instanceof Error ? err.message : '';
          if (msg.includes('permission-denied') || msg.includes('PERMISSION_DENIED')) {
            throw new Error('تعذر تثبيت هذا الرقم مبدئياً؛ قد يكون محجوزاً لمستخدم آخر.');
          }
          if (isFirestoreUnavailableError(err)) {
            throw new Error('تعذر تثبيت الرقم بسبب عدم توفر الإنترنت حالياً. حاول مجدداً.');
          }
          handleFirestoreError(err, OperationType.WRITE, `pinAccounts/${existingPinSession.accountId}`);
        }

        setAccount({
          ...currentAccount,
          pendingNormalized: params.normalized,
          pendingFormatted: params.formatted,
          pendingCountryCode: params.countryCode,
          pendingDialCode: params.dialCode,
          pendingHoldUntilMs: holdUntilMs,
        });

        return {
          requiresPayment: true,
          normalized: params.normalized,
          formatted: params.formatted,
          reasonLabel: analysis.isGolden
            ? analysis.reasonLabel
            : 'تفعيل رقم جديد ($10/سنة — مع تعليق الرقم القديم 30 يوماً)',
          replacesNormalized: currentAccount.normalized,
          pendingCountryCode: params.countryCode,
          pendingDialCode: params.dialCode,
          pendingPinLookupProof: newCreds.lookupProof,
          pendingPinLockProof: newCreds.lockProof,
          pendingPinVerifyHash: newCreds.verifyHash,
        };
      }

      // Case 2: New PIN account (either 7-day free trial OR 3-day pending payment if royal / prior used trial)
      const requiresPayment = analysis.isGolden || hasPriorFreeTrialRef.current;
      const accountId = generatePinAccountId();

      let pinLookupExists = false;
      try {
        const lookupSnap = await getDoc(doc(db, 'pinLookup', newCreds.lookupProof));
        pinLookupExists = lookupSnap.exists();
      } catch {
        pinLookupExists = false;
      }

      const holdKind = requiresPayment ? 'pending_payment' : 'trial_grace';
      const trialExpiresAtMs = requiresPayment ? 0 : now + TRIAL_DURATION_MS;
      const graceUntilMs = requiresPayment ? 0 : now + TRIAL_DURATION_MS + EXPIRED_GRACE_MS;
      const pendingHoldExpiresAtMs = requiresPayment ? now + PENDING_HOLD_MS : 0;
      const holdUntilMs = requiresPayment ? pendingHoldExpiresAtMs : graceUntilMs;
      const lineTier: LineTier = requiresPayment ? 'pending_payment' : 'free_trial';

      const batch = writeBatch(db);

      if (isReclaim) {
        batch.update(doc(db, 'lineLocks', params.normalized), {
          ownerUid: accountId,
          ownerType: 'pin',
          active: true,
          lockProof: newCreds.lockProof,
          proofEcho: '',
          holdKind,
          holdUntilMs,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(doc(db, 'lineLocks', params.normalized), {
          ownerUid: accountId,
          ownerType: 'pin',
          active: true,
          lockProof: newCreds.lockProof,
          proofEcho: '',
          holdKind,
          holdUntilMs,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      batch.set(doc(db, 'lineDirectory', params.normalized), {
        active: true,
        ownerType: 'pin',
        holdKind,
        holdUntilMs,
        updatedAt: serverTimestamp(),
      });

      batch.set(doc(db, 'linePublicMeta', params.normalized), {
        displayName: cleanName,
        isGolden: false,
        banned: false,
        rejectAllCalls: false,
        awayGreetingMode: 'none',
        awayGreetingText: '',
        awayGreetingAudio: '',
        updatedAt: serverTimestamp(),
      });

      if (pinLookupExists) {
        batch.update(doc(db, 'pinLookup', newCreds.lookupProof), {
          accountId,
          active: true,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(doc(db, 'pinLookup', newCreds.lookupProof), {
          accountId,
          normalized: params.normalized,
          active: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      batch.set(doc(db, 'pinAccounts', accountId), {
        accountId,
        normalized: params.normalized,
        formatted: params.formatted,
        countryCode: params.countryCode,
        dialCode: params.dialCode,
        displayName: cleanName,
        verifyHash: newCreds.verifyHash,
        active: true,
        isGolden: false,
        lineTier,
        trialExpiresAtMs,
        graceUntilMs,
        pendingHoldExpiresAtMs,
        hasUsedFreeTrial: true,
        purged: false,
        banned: false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      try {
        await batch.commit();
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        if (msg.includes('permission-denied') || msg.includes('PERMISSION_DENIED')) {
          throw new Error('تعذر تثبيت هذا الرقم؛ قد يكون محجوزاً لمستخدم آخر.');
        }
        if (isFirestoreUnavailableError(err)) {
          throw new Error('تعذر تثبيت الرقم بسبب عدم توفر الإنترنت حالياً. حاول مجدداً.');
        }
        handleFirestoreError(err, OperationType.WRITE, `pinAccounts/${accountId}`);
      }

      const nextSession: PinSessionRecord = {
        accountId,
        normalized: params.normalized,
        lockProof: newCreds.lockProof,
      };
      pinSessionRef.current = nextSession;
      writeLocalPinSession(nextSession);
      writePreferredAuthMode('pin');
      setHasPriorFreeTrial(true);

      const updatedAccount: UserLineAccount = {
        normalized: params.normalized,
        formatted: params.formatted,
        countryCode: params.countryCode,
        dialCode: params.dialCode,
        displayName: cleanName,
        ownerUid: accountId,
        authMode: 'pin',
        isGolden: false,
        lineTier,
        trialExpiresAtMs: trialExpiresAtMs || undefined,
        graceUntilMs: graceUntilMs || undefined,
        pendingHoldExpiresAtMs: pendingHoldExpiresAtMs || undefined,
        hasUsedFreeTrial: true,
        purged: false,
        createdAt: new Date().toISOString(),
      };

      setAccount(updatedAccount);
      if (requiresPayment) {
        setWsTicket(null);
      } else {
        const ticket = await mintWsTicketForPin(nextSession);
        setWsTicket(ticket);
      }
      setIsCallerMode(false);
      setErrorBanner(null);

      const localContacts = readLocalContacts();
      if (localContacts.length > 0) {
        await Promise.all(
          localContacts.slice(0, 20).map((c) =>
            setDoc(doc(db, 'pinAccounts', accountId, 'contacts', c.id), {
              ownerUid: accountId,
              normalized: c.normalized,
              formatted: c.formatted,
              name: c.name,
              countryCode: c.countryCode || '',
              isFavorite: Boolean(c.isFavorite),
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            }).catch(() => {})
          )
        );
      }

      return {
        requiresPayment,
        normalized: params.normalized,
        formatted: params.formatted,
        reasonLabel: analysis.isGolden
          ? analysis.reasonLabel
          : hasPriorFreeTrialRef.current
            ? 'تفعيل رقم ($10/سنة — الحساب استنفد التجربة المجانية)'
            : 'تجربة مجانية لمدة 7 أيام',
      };
    },
    [mintWsTicketForPin]
  );

  const claimGoldenBonusLine = useCallback(
    async (params: {
      normalized: string;
      formatted: string;
      countryCode: string;
      dialCode: string;
      pin4?: string;
    }): Promise<ExtraLineRecord> => {
      const current = accountRef.current;
      if (!current || current.isGuest || current.purged) {
        throw new Error('يرجى تسجيل الدخول بحساب فعّال أولاً.');
      }
      if (!isGoldenMembershipActive(current)) {
        throw new Error('هذه الميزة متاحة لأصحاب العضوية الذهبية الفعّالة فقط. قم بتجديد العضوية الذهبية أولاً.');
      }
      if (params.normalized === ECHO_TEST_NUMBER) {
        throw new Error('لا يمكن حجز رقم اختبار الصوت.');
      }
      if (
        current.normalized === params.normalized ||
        (current.extraLines || []).some((e) => e.normalized === params.normalized)
      ) {
        throw new Error('هذا الرقم محجوز بالفعل ضمن أرقام حسابك.');
      }
      if ((current.extraLines?.length || 0) >= 3) {
        throw new Error('وصلت للحد الأقصى (3 أرقام إضافية مجانية للعضوية الذهبية).');
      }

      const target = getFirestoreAccountTarget();
      if (!target) {
        throw new Error('تعذر تحديد الحساب الحالي لحفظ الرقم الإضافي.');
      }

      const now = Date.now();
      const parsedExp = parseGoldenExpiryMs(current.goldenExpiresAt);
      const holdUntilMs = parsedExp > now ? parsedExp : now + 365 * 24 * 60 * 60 * 1000;

      let isReclaim = false;
      try {
        const dirSnap = await getDoc(doc(db, 'lineDirectory', params.normalized));
        if (dirSnap.exists()) {
          const d = dirSnap.data() as { active?: boolean; holdUntilMs?: number };
          const stillHeld = d.active === true && !(d.holdUntilMs && d.holdUntilMs > 0 && now > d.holdUntilMs);
          if (stillHeld) {
            throw new Error('هذا الرقم محجوز لمستخدم آخر. اختر رقماً آخر.');
          }
          isReclaim = true;
        }
      } catch (err) {
        if (err instanceof Error && err.message.includes('محجوز لمستخدم آخر')) {
          throw err;
        }
        if (isFirestoreUnavailableError(err)) {
          throw new Error('تعذر الاتصال بقاعدة البيانات حالياً. تأكد من اتصال الإنترنت وحاول مجدداً.');
        }
        handleFirestoreError(err, OperationType.GET, `lineDirectory/${params.normalized}`);
      }

      const parentSnap = await getDoc(doc(db, target.rootCollection, target.docId));
      if (!parentSnap.exists()) {
        throw new Error('تعذر قراءة بيانات الحساب الحالي.');
      }
      const rawExtraFromDb = Array.isArray(parentSnap.data()?.extraLines)
        ? (parentSnap.data()!.extraLines as ExtraLineRecord[])
        : [];
      if (rawExtraFromDb.length >= 3) {
        throw new Error('وصلت للحد الأقصى (3 أرقام إضافية مجانية للعضوية الذهبية).');
      }
      if (rawExtraFromDb.some((e) => e.normalized === params.normalized)) {
        throw new Error('هذا الرقم محجوز بالفعل في حسابك.');
      }

      const createdAtMs = Math.floor(now);
      const batch = writeBatch(db);

      if (target.rootCollection === 'pinAccounts') {
        const existingPinSession = pinSessionRef.current;
        if (!existingPinSession) {
          throw new Error('انتهت جلسة الرمز السري. أعد الدخول برقمك.');
        }
        if (!params.pin4 || !isValidFourDigitPin(params.pin4)) {
          throw new Error('أدخل 4 أرقام سرية صحيحة لتثبيت الرقم الإضافي.');
        }
        const sessionCheck = await derivePinCredentials(existingPinSession.normalized, params.pin4);
        if (sessionCheck.lockProof !== existingPinSession.lockProof) {
          throw new Error('الأرقام السرية الأربعة غير صحيحة.');
        }

        const newCreds = await derivePinCredentials(params.normalized, params.pin4);
        let lookupExists = false;
        try {
          const lookupSnap = await getDoc(doc(db, 'pinLookup', newCreds.lookupProof));
          lookupExists = lookupSnap.exists();
        } catch {
          lookupExists = false;
        }

        if (isReclaim) {
          batch.update(doc(db, 'lineLocks', params.normalized), {
            ownerUid: target.docId,
            ownerType: 'pin',
            active: true,
            lockProof: newCreds.lockProof,
            proofEcho: '',
            holdKind: 'golden_bonus',
            holdUntilMs,
            updatedAt: serverTimestamp(),
          });
        } else {
          batch.set(doc(db, 'lineLocks', params.normalized), {
            ownerUid: target.docId,
            ownerType: 'pin',
            active: true,
            lockProof: newCreds.lockProof,
            proofEcho: '',
            holdKind: 'golden_bonus',
            holdUntilMs,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        batch.set(doc(db, 'lineDirectory', params.normalized), {
          active: true,
          ownerType: 'pin',
          holdKind: 'golden_bonus',
          holdUntilMs,
          updatedAt: serverTimestamp(),
        });

        batch.set(doc(db, 'linePublicMeta', params.normalized), {
          displayName: current.displayName,
          isGolden: true,
          goldenExpiresAt: current.goldenExpiresAt || '',
          banned: Boolean(current.banned),
          rejectAllCalls: Boolean(current.rejectAllCalls),
          awayGreetingMode: current.awayGreeting?.mode || 'none',
          awayGreetingText: (current.awayGreeting?.text || '').slice(0, 240),
          awayGreetingAudio: current.awayGreeting?.audioDataUrl || '',
          updatedAt: serverTimestamp(),
        });

        if (lookupExists) {
          batch.update(doc(db, 'pinLookup', newCreds.lookupProof), {
            accountId: target.docId,
            active: true,
            updatedAt: serverTimestamp(),
          });
        } else {
          batch.set(doc(db, 'pinLookup', newCreds.lookupProof), {
            accountId: target.docId,
            normalized: params.normalized,
            active: true,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        const newBonusForDb: ExtraLineRecord = {
          normalized: params.normalized,
          formatted: params.formatted,
          countryCode: params.countryCode,
          dialCode: params.dialCode,
          createdAtMs,
          verifyHash: newCreds.verifyHash,
        };

        batch.update(doc(db, 'pinAccounts', target.docId), {
          extraLines: [...rawExtraFromDb, newBonusForDb],
          updatedAt: serverTimestamp(),
        });
      } else {
        const user = firebaseUserRef.current;
        if (!user) {
          throw new Error('يرجى تسجيل الدخول بحساب Google أولاً.');
        }

        if (isReclaim) {
          batch.update(doc(db, 'lineLocks', params.normalized), {
            ownerUid: user.uid,
            ownerType: 'google',
            active: true,
            lockProof: '',
            proofEcho: '',
            holdKind: 'golden_bonus',
            holdUntilMs,
            updatedAt: serverTimestamp(),
          });
        } else {
          batch.set(doc(db, 'lineLocks', params.normalized), {
            ownerUid: user.uid,
            ownerType: 'google',
            active: true,
            lockProof: '',
            proofEcho: '',
            holdKind: 'golden_bonus',
            holdUntilMs,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }

        batch.set(doc(db, 'lineDirectory', params.normalized), {
          active: true,
          ownerType: 'google',
          holdKind: 'golden_bonus',
          holdUntilMs,
          updatedAt: serverTimestamp(),
        });

        batch.set(doc(db, 'linePublicMeta', params.normalized), {
          displayName: current.displayName,
          isGolden: true,
          goldenExpiresAt: current.goldenExpiresAt || '',
          banned: Boolean(current.banned),
          rejectAllCalls: Boolean(current.rejectAllCalls),
          awayGreetingMode: current.awayGreeting?.mode || 'none',
          awayGreetingText: (current.awayGreeting?.text || '').slice(0, 240),
          awayGreetingAudio: current.awayGreeting?.audioDataUrl || '',
          updatedAt: serverTimestamp(),
        });

        const newBonusForDb: ExtraLineRecord = {
          normalized: params.normalized,
          formatted: params.formatted,
          countryCode: params.countryCode,
          dialCode: params.dialCode,
          createdAtMs,
        };

        batch.update(doc(db, 'users', user.uid), {
          extraLines: [...rawExtraFromDb, newBonusForDb],
          updatedAt: serverTimestamp(),
        });
      }

      try {
        await batch.commit();
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        if (msg.includes('permission-denied') || msg.includes('PERMISSION_DENIED')) {
          throw new Error('تعذر تثبيت هذا الرقم؛ قد يكون محجوزاً لمستخدم آخر أو استُنفد حد الأرقام المجانية.');
        }
        if (isFirestoreUnavailableError(err)) {
          throw new Error('تعذر حفظ الرقم بسبب انقطاع الإنترنت. حاول مجدداً بعد استقرار الاتصال.');
        }
        handleFirestoreError(err, OperationType.WRITE, `${target.rootCollection}/${target.docId}`);
      }

      const cleanBonus: ExtraLineRecord = {
        normalized: params.normalized,
        formatted: params.formatted,
        countryCode: params.countryCode,
        dialCode: params.dialCode,
        createdAtMs,
      };
      const nextExtraLines = [...(current.extraLines || []), cleanBonus];
      const updatedAccount: UserLineAccount = {
        ...current,
        extraLines: nextExtraLines,
      };
      setAccount(updatedAccount);
      accountRef.current = updatedAccount;

      if (updatedAccount.authMode === 'pin' && pinSessionRef.current) {
        const ticket = await mintWsTicketForPin(pinSessionRef.current);
        if (ticket) setWsTicket(ticket);
      } else if (firebaseUserRef.current) {
        const ticket = await mintWsTicketForUser(firebaseUserRef.current, updatedAccount);
        if (ticket) setWsTicket(ticket);
      }

      return cleanBonus;
    },
    [getFirestoreAccountTarget, mintWsTicketForPin, mintWsTicketForUser]
  );

  const restoreLineWithPin = useCallback(
    async (params: { normalized: string; pin4: string; countryCode?: string }) => {
      const candidates = buildNormalizedPinCandidates(params.normalized, params.countryCode);
      if (candidates.length === 0) {
        throw new Error('أدخل رقم الموبايل المحجوز كاملاً.');
      }
      if (!isValidFourDigitPin(params.pin4)) {
        throw new Error('أدخل كلمة السر المكونة من 4 أرقام.');
      }

      const derivedList = await Promise.all(
        candidates.map(async (cand) => ({
          normalized: cand,
          ...(await derivePinCredentials(cand, params.pin4)),
        }))
      );

      // Primary fast & published-browser-resilient server verification path
      try {
        const res = await fetch('/api/pin-login', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
          },
          body: JSON.stringify({
            candidates: derivedList.map((d) => ({
              normalized: d.normalized,
              lookupProof: d.lookupProof,
              lockProof: d.lockProof,
            })),
          }),
        });

        const payload = (await res.json()) as {
          wsTicket?: string;
          session?: PinSessionRecord;
          account?: UserLineAccount;
          error?: string;
        };

        if (res.ok && payload.session && payload.account) {
          pinSessionRef.current = payload.session;
          writeLocalPinSession(payload.session);
          writePreferredAuthMode('pin');
          setAccount(payload.account);
          setHasPriorFreeTrial(Boolean(payload.account.hasUsedFreeTrial || !payload.account.isGolden));
          setWsTicket(payload.wsTicket || null);
          setIsCallerMode(false);
          setErrorBanner(null);

          void Promise.allSettled([
            loadCallHistoryFromFirestore('pinAccounts', payload.session.accountId),
            loadContactsFromFirestore('pinAccounts', payload.session.accountId),
            loadMessagesFromFirestore(
              'pinAccounts',
              payload.session.accountId,
              payload.account.normalized
            ),
          ]);
          return;
        }

        if (res.status === 403 || res.status === 429) {
          // Check if the number is registered via Google instead of 4-digit PIN to guide the user
          if (res.status === 403) {
            for (const cand of candidates) {
              try {
                const dirSnap = await getDoc(doc(db, 'lineDirectory', cand));
                if (dirSnap.exists() && dirSnap.data()?.active === true && dirSnap.data()?.ownerType === 'google') {
                  throw new Error('هذا الرقم مرتبط بحساب Google، يرجى الضغط على الدخول عبر Google في الخانة الموازية.');
                }
              } catch (dirErr) {
                if (dirErr instanceof Error && dirErr.message.includes('Google')) {
                  throw dirErr;
                }
              }
            }
          }
          throw new Error(payload.error || 'الرقم أو كلمة السر (4 أرقام) غير صحيحة.');
        }
      } catch (serverErr) {
        if (
          serverErr instanceof Error &&
          (serverErr.message.includes('غير صحيحة') ||
            serverErr.message.includes('حجب') ||
            serverErr.message.includes('Google') ||
            serverErr.message.includes('محاولات كثيرة'))
        ) {
          throw serverErr;
        }
        // Otherwise fall back to direct client Firestore verification
      }

      for (const creds of derivedList) {
        let lookupSnap;
        try {
          lookupSnap = await getDoc(doc(db, 'pinLookup', creds.lookupProof));
        } catch (err) {
          if (isFirestoreUnavailableError(err)) {
            throw new Error('تعذر الاتصال بقاعدة البيانات حالياً. تأكد من اتصال الإنترنت وحاول مجدداً.');
          }
          handleFirestoreError(err, OperationType.GET, `pinLookup/${creds.lookupProof}`);
        }
        if (!lookupSnap.exists() || lookupSnap.data()?.active !== true) {
          continue;
        }

        const accountId = String(lookupSnap.data()?.accountId || '');
        if (!/^pin_[a-f0-9]{32}$/.test(accountId)) {
          continue;
        }

        const accSnap = await getDoc(doc(db, 'pinAccounts', accountId));
        if (!accSnap.exists() || accSnap.data()?.active !== true) {
          throw new Error('هذا الرقم غير نشط حالياً.');
        }

        const data = accSnap.data() as {
          accountId: string;
          normalized: string;
          formatted: string;
          countryCode: string;
          dialCode: string;
          displayName: string;
          avatarUrl?: string;
          banned?: boolean;
          isGolden?: boolean;
          goldenExpiresAt?: string;
          lineTier?: LineTier;
          trialExpiresAtMs?: number;
          graceUntilMs?: number;
          pendingHoldExpiresAtMs?: number;
          hasUsedFreeTrial?: boolean;
          purged?: boolean;
          pendingNormalized?: string;
          pendingFormatted?: string;
          pendingCountryCode?: string;
          pendingDialCode?: string;
          pendingHoldUntilMs?: number;
          rejectAllCalls?: boolean;
          awayGreetingMode?: string;
          awayGreetingText?: string;
          awayGreetingAudio?: string;
          blockedNumbers?: string[];
          extraLines?: ExtraLineRecord[];
          createdAt?: { toDate?: () => Date };
        };

        if (data.banned) {
          throw new Error('تم حجب هذا الحساب من قبل إدارة التطبيق.');
        }

        const nowMs = Date.now();
        const isExpiredPending =
          !data.isGolden &&
          data.lineTier === 'pending_payment' &&
          Boolean(data.pendingHoldExpiresAtMs && nowMs > data.pendingHoldExpiresAtMs);
        const isExpiredGrace =
          !data.isGolden &&
          data.lineTier !== 'pending_payment' &&
          Boolean(data.graceUntilMs && nowMs > data.graceUntilMs);

        if (data.purged || isExpiredPending || isExpiredGrace) {
          throw new Error('انتهت مهلة هذا الرقم أو مهلة الدفع المبدئية (3 أيام) وتم تحريره.');
        }

        const isAccountLocked =
          !data.isGolden &&
          (data.lineTier === 'pending_payment' ||
            Boolean(data.trialExpiresAtMs && nowMs > data.trialExpiresAtMs));

        const validPendingSwitch =
          data.pendingNormalized && data.pendingHoldUntilMs && nowMs <= data.pendingHoldUntilMs;

        const nextSession: PinSessionRecord = {
          accountId,
          normalized: creds.normalized,
          lockProof: creds.lockProof,
        };
        const ticket = isAccountLocked ? null : await mintWsTicketForPin(nextSession);
        if (!isAccountLocked && !ticket) {
          throw new Error('فشل التحقق من الجلسة مع الخادم. حاول مجدداً.');
        }

        pinSessionRef.current = nextSession;
        writeLocalPinSession(nextSession);
        writePreferredAuthMode('pin');

        const restoredAccount: UserLineAccount = {
          normalized: data.normalized,
          formatted: data.formatted,
          countryCode: data.countryCode,
          dialCode: data.dialCode,
          displayName: data.displayName,
          avatarUrl: data.avatarUrl || undefined,
          ownerUid: accountId,
          authMode: 'pin',
          isGolden: Boolean(data.isGolden),
          goldenExpiresAt: data.goldenExpiresAt,
          lineTier: data.lineTier || (data.isGolden ? 'golden' : 'free_trial'),
          trialExpiresAtMs: data.trialExpiresAtMs,
          graceUntilMs: data.graceUntilMs,
          pendingHoldExpiresAtMs: data.pendingHoldExpiresAtMs,
          hasUsedFreeTrial: Boolean(data.hasUsedFreeTrial),
          purged: Boolean(data.purged),
          pendingNormalized: validPendingSwitch ? data.pendingNormalized : undefined,
          pendingFormatted: validPendingSwitch ? data.pendingFormatted : undefined,
          pendingCountryCode: validPendingSwitch ? data.pendingCountryCode : undefined,
          pendingDialCode: validPendingSwitch ? data.pendingDialCode : undefined,
          pendingHoldUntilMs: validPendingSwitch ? data.pendingHoldUntilMs : undefined,
          rejectAllCalls: Boolean(data.rejectAllCalls),
          awayGreeting: parseAwayConfig(data),
          blockedNumbers: Array.isArray(data.blockedNumbers) ? data.blockedNumbers : [],
          extraLines: parseExtraLinesField(data.extraLines),
          createdAt: data.createdAt?.toDate
            ? data.createdAt.toDate().toISOString()
            : new Date().toISOString(),
        };

        setAccount(restoredAccount);
        setHasPriorFreeTrial(Boolean(data.hasUsedFreeTrial || !data.isGolden));
        setWsTicket(ticket);
        setIsCallerMode(false);
        setErrorBanner(null);

        await Promise.allSettled([
          loadCallHistoryFromFirestore('pinAccounts', accountId),
          loadContactsFromFirestore('pinAccounts', accountId),
          loadMessagesFromFirestore('pinAccounts', accountId, data.normalized),
        ]);
        return;
      }

      throw new Error('الرقم أو الأرقام السرية الأربعة غير صحيحة.');
    },
    [
      loadCallHistoryFromFirestore,
      loadContactsFromFirestore,
      loadMessagesFromFirestore,
      mintWsTicketForPin,
    ]
  );

  const updateAccountProfile = useCallback(
    async (params: { displayName: string; avatarUrl?: string }) => {
      const current = accountRef.current;
      if (!current || current.isGuest) {
        throw new Error('احجز رقماً دائماً أولاً لحفظ الاسم والصورة.');
      }

      const cleanName = params.displayName.trim().slice(0, 32);
      if (!cleanName) {
        throw new Error('يرجى كتابة الاسم الظاهر للمتصلين.');
      }

      const cleanAvatar =
        params.avatarUrl !== undefined ? params.avatarUrl : current.avatarUrl || '';
      if (
        cleanAvatar &&
        !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(cleanAvatar)
      ) {
        throw new Error('صيغة الصورة غير صالحة.');
      }

      const target = getFirestoreAccountTarget();
      if (!target) {
        throw new Error('تعذر تحديد الحساب الحالي.');
      }

      const docPath = `${target.rootCollection}/${target.docId}`;
      try {
        await updateDoc(doc(db, target.rootCollection, target.docId), {
          displayName: cleanName,
          avatarUrl: cleanAvatar,
          updatedAt: serverTimestamp(),
        });
        const allLinesToMeta = [current.normalized, ...(current.extraLines || []).map((e) => e.normalized)];
        await Promise.all(
          allLinesToMeta.map((lineNum) =>
            setDoc(doc(db, 'linePublicMeta', lineNum), {
              displayName: cleanName,
              isGolden: Boolean(current.isGolden),
              goldenExpiresAt: current.goldenExpiresAt || '',
              banned: Boolean(current.banned),
              rejectAllCalls: Boolean(current.rejectAllCalls),
              awayGreetingMode: current.awayGreeting?.mode || 'none',
              awayGreetingText: current.awayGreeting?.text || '',
              awayGreetingAudio: current.awayGreeting?.audioDataUrl || '',
              updatedAt: serverTimestamp(),
            }).catch(() => {})
          )
        );
      } catch (err) {
        if (isFirestoreUnavailableError(err)) {
          throw new Error('تعذر تحديث الاسم والصورة لعدم توفر اتصال بقاعدة البيانات حالياً.');
        }
        handleFirestoreError(err, OperationType.UPDATE, docPath);
      }

      const updatedAccount: UserLineAccount = {
        ...current,
        displayName: cleanName,
        avatarUrl: cleanAvatar || undefined,
      };
      setAccount(updatedAccount);

      if (updatedAccount.authMode === 'pin' && pinSessionRef.current) {
        const ticket = await mintWsTicketForPin(pinSessionRef.current);
        if (ticket) setWsTicket(ticket);
      } else if (firebaseUserRef.current) {
        const ticket = await mintWsTicketForUser(firebaseUserRef.current, updatedAccount);
        if (ticket) setWsTicket(ticket);
      }
    },
    [getFirestoreAccountTarget, mintWsTicketForPin, mintWsTicketForUser]
  );

  const updatePrivacyAndGreeting = useCallback(
    async (params: {
      rejectAllCalls?: boolean;
      awayGreeting?: AwayGreetingConfig;
      blockedNumbers?: string[];
    }) => {
      const current = accountRef.current;
      if (!current || current.isGuest) {
        throw new Error('يرجى تثبيت رقمك الدائم أولاً لحفظ إعدادات الخصوصية والرد الآلي.');
      }

      const nextRejectAll =
        params.rejectAllCalls !== undefined ? params.rejectAllCalls : Boolean(current.rejectAllCalls);
      const nextAway =
        params.awayGreeting !== undefined
          ? params.awayGreeting
          : current.awayGreeting || { mode: 'none', text: '' };
      const nextBlocked =
        params.blockedNumbers !== undefined ? params.blockedNumbers : current.blockedNumbers || [];

      const target = getFirestoreAccountTarget();
      if (target) {
        const docPath = `${target.rootCollection}/${target.docId}`;
        try {
          await updateDoc(doc(db, target.rootCollection, target.docId), {
            rejectAllCalls: nextRejectAll,
            awayGreetingMode: nextAway.mode,
            awayGreetingText: (nextAway.text || '').slice(0, 240),
            awayGreetingAudio: nextAway.audioDataUrl || '',
            blockedNumbers: nextBlocked.slice(0, 200),
            updatedAt: serverTimestamp(),
          });
          const allLinesToMeta = [current.normalized, ...(current.extraLines || []).map((e) => e.normalized)];
          await Promise.all(
            allLinesToMeta.map((lineNum) =>
              setDoc(doc(db, 'linePublicMeta', lineNum), {
                displayName: current.displayName,
                isGolden: Boolean(current.isGolden),
                goldenExpiresAt: current.goldenExpiresAt || '',
                banned: Boolean(current.banned),
                rejectAllCalls: nextRejectAll,
                awayGreetingMode: nextAway.mode,
                awayGreetingText: (nextAway.text || '').slice(0, 240),
                awayGreetingAudio: nextAway.audioDataUrl || '',
                updatedAt: serverTimestamp(),
              }).catch(() => {})
            )
          );
        } catch (err) {
          if (isFirestoreUnavailableError(err)) {
            throw new Error('تعذر حفظ الإعدادات لعدم توفر اتصال بالإنترنت حالياً.');
          }
          handleFirestoreError(err, OperationType.UPDATE, docPath);
        }
      }

      const updated: UserLineAccount = {
        ...current,
        rejectAllCalls: nextRejectAll,
        awayGreeting: nextAway,
        blockedNumbers: nextBlocked,
      };
      setAccount(updated);
      sendPrefsSyncOverWs(updated);
    },
    [getFirestoreAccountTarget, sendPrefsSyncOverWs]
  );

  const toggleBlockNumber = useCallback(
    async (rawNumber: string): Promise<boolean> => {
      const clean = rawNumber.startsWith('caller-')
        ? rawNumber
        : normalizePhoneDigits(rawNumber);
      if (!clean) return false;
      const current = accountRef.current;
      if (!current || current.isGuest) {
        throw new Error('احجز رقماً دائماً أولاً لإدارة قائمة الحظر.');
      }
      const prevList = current.blockedNumbers || [];
      const willBlock = !prevList.includes(clean);
      const nextList = willBlock
        ? [clean, ...prevList.filter((n) => n !== clean)]
        : prevList.filter((n) => n !== clean);

      await updatePrivacyAndGreeting({ blockedNumbers: nextList });
      return willBlock;
    },
    [updatePrivacyAndGreeting]
  );

  const submitGoldenUpgradeRequest = useCallback(
    async (params: {
      normalized: string;
      formatted: string;
      displayName: string;
      paymentMethod: PaymentMethodId;
      paymentRef: string;
      amountUsd: number;
      replacesNormalized?: string;
      pendingCountryCode?: string;
      pendingDialCode?: string;
      pendingPinLookupProof?: string;
      pendingPinLockProof?: string;
      pendingPinVerifyHash?: string;
    }): Promise<string> => {
      const current = accountRef.current;
      const cleanRef = params.paymentRef.trim().slice(0, 160);
      if (cleanRef.length < 2) {
        throw new Error('أدخل مرجع التحويل أو اسم المرسل لتأكيد طلب العضوية الذهبية.');
      }
      const reqId = `greq_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const accountType: 'google' | 'pin' =
        current?.authMode === 'pin' ? 'pin' : firebaseUserRef.current ? 'google' : 'pin';
      const accountId =
        current?.ownerUid || firebaseUserRef.current?.uid || `guest_${params.normalized}`;

      const payload: Record<string, unknown> = {
        normalized: params.normalized,
        formatted: params.formatted,
        displayName: (params.displayName || 'مستخدم ZADTOO').slice(0, 32),
        accountType,
        accountId,
        paymentMethod: params.paymentMethod,
        paymentRef: cleanRef,
        amountUsd: params.amountUsd || paymentConfig.goldenPriceUsd || GOLDEN_ANNUAL_PRICE_USD,
        status: 'pending',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (params.replacesNormalized) payload.replacesNormalized = params.replacesNormalized;
      if (params.pendingCountryCode) payload.pendingCountryCode = params.pendingCountryCode;
      if (params.pendingDialCode) payload.pendingDialCode = params.pendingDialCode;
      if (params.pendingPinLookupProof) payload.pendingPinLookupProof = params.pendingPinLookupProof;
      if (params.pendingPinLockProof) payload.pendingPinLockProof = params.pendingPinLockProof;
      if (params.pendingPinVerifyHash) payload.pendingPinVerifyHash = params.pendingPinVerifyHash;

      try {
        await setDoc(doc(db, 'goldenRequests', reqId), payload);
      } catch (err) {
        if (isFirestoreUnavailableError(err)) {
          throw new Error('تعذر إرسال طلب الدفع بسبب انقطاع الإنترنت. حاول مجدداً.');
        }
        handleFirestoreError(err, OperationType.CREATE, `goldenRequests/${reqId}`);
      }
      return reqId;
    },
    [paymentConfig.goldenPriceUsd]
  );

  const setOrRotatePin = useCallback(
    async (params: { newPin4: string; currentPin4?: string }) => {
      const current = accountRef.current;
      if (!current || current.isGuest) {
        throw new Error('يجب حجز رقم دائم أولاً قبل تعيين الأرقام السرية.');
      }
      if (!isValidFourDigitPin(params.newPin4)) {
        throw new Error('أدخل 4 أرقام سرية صحيحة.');
      }

      const newCreds = await derivePinCredentials(current.normalized, params.newPin4);

      if (current.authMode === 'pin') {
        const existingPinSession = pinSessionRef.current;
        if (!existingPinSession) {
          throw new Error('انتهت جلسة الرمز السري. أعد الدخول برقمك.');
        }
        if (existingPinSession.normalized !== current.normalized) {
          throw new Error('لتغيير الأرقام السرية الأربعة، يرجى تسجيل الدخول برقمك الرئيسي أولاً.');
        }
        if (!params.currentPin4 || !isValidFourDigitPin(params.currentPin4)) {
          throw new Error('أدخل الأرقام الأربعة الحالية أولاً للتحقق.');
        }
        if (params.currentPin4 === params.newPin4) {
          throw new Error('الأرقام السرية الجديدة مطابقة للحالية.');
        }

        const oldCreds = await derivePinCredentials(current.normalized, params.currentPin4);
        if (oldCreds.lockProof !== existingPinSession.lockProof) {
          throw new Error('الأرقام السرية الحالية غير صحيحة.');
        }

        let newLookupExists = false;
        try {
          const snap = await getDoc(doc(db, 'pinLookup', newCreds.lookupProof));
          newLookupExists = snap.exists();
        } catch {
          newLookupExists = false;
        }

        const batch = writeBatch(db);
        batch.update(doc(db, 'lineLocks', current.normalized), {
          lockProof: newCreds.lockProof,
          proofEcho: oldCreds.lockProof,
          updatedAt: serverTimestamp(),
        });
        batch.update(doc(db, 'pinLookup', oldCreds.lookupProof), {
          active: false,
          updatedAt: serverTimestamp(),
        });
        if (newLookupExists) {
          batch.update(doc(db, 'pinLookup', newCreds.lookupProof), {
            accountId: existingPinSession.accountId,
            active: true,
            updatedAt: serverTimestamp(),
          });
        } else {
          batch.set(doc(db, 'pinLookup', newCreds.lookupProof), {
            accountId: existingPinSession.accountId,
            normalized: current.normalized,
            active: true,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        batch.update(doc(db, 'pinAccounts', existingPinSession.accountId), {
          verifyHash: newCreds.verifyHash,
          updatedAt: serverTimestamp(),
        });

        try {
          await batch.commit();
        } catch (err) {
          if (isFirestoreUnavailableError(err)) {
            throw new Error('تعذر تحديث الأرقام السرية حالياً بسبب انقطاع الإنترنت.');
          }
          handleFirestoreError(err, OperationType.WRITE, `pinAccounts/${existingPinSession.accountId}`);
        }

        const nextSession: PinSessionRecord = {
          accountId: existingPinSession.accountId,
          normalized: current.normalized,
          lockProof: newCreds.lockProof,
        };
        pinSessionRef.current = nextSession;
        writeLocalPinSession(nextSession);

        const ticket = await mintWsTicketForPin(nextSession);
        if (ticket) setWsTicket(ticket);
        return;
      }

      const user = firebaseUserRef.current;
      if (!user) {
        throw new Error('يرجى تسجيل الدخول بحساب Google أولاً لربط الرمز السري.');
      }

      const accountId = generatePinAccountId();
      let newLookupExists = false;
      try {
        const snap = await getDoc(doc(db, 'pinLookup', newCreds.lookupProof));
        newLookupExists = snap.exists();
      } catch {
        newLookupExists = false;
      }

      const batch = writeBatch(db);
      batch.update(doc(db, 'lineLocks', current.normalized), {
        ownerUid: accountId,
        ownerType: 'pin',
        active: true,
        lockProof: newCreds.lockProof,
        proofEcho: '',
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'lineDirectory', current.normalized), {
        active: true,
        ownerType: 'pin',
        updatedAt: serverTimestamp(),
      });
      if (newLookupExists) {
        batch.update(doc(db, 'pinLookup', newCreds.lookupProof), {
          accountId,
          active: true,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(doc(db, 'pinLookup', newCreds.lookupProof), {
          accountId,
          normalized: current.normalized,
          active: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      const pinDocPayload: Record<string, unknown> = {
        accountId,
        normalized: current.normalized,
        formatted: current.formatted,
        countryCode: current.countryCode,
        dialCode: current.dialCode,
        displayName: current.displayName,
        verifyHash: newCreds.verifyHash,
        active: true,
        isGolden: Boolean(current.isGolden),
        banned: Boolean(current.banned),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (current.avatarUrl) {
        pinDocPayload.avatarUrl = current.avatarUrl;
      }
      batch.set(doc(db, 'pinAccounts', accountId), pinDocPayload);
      batch.delete(doc(db, 'users', user.uid));

      try {
        await batch.commit();
      } catch (err) {
        if (isFirestoreUnavailableError(err)) {
          throw new Error('تعذر ربط الأرقام السرية حالياً بسبب انقطاع الإنترنت.');
        }
        handleFirestoreError(err, OperationType.WRITE, `pinAccounts/${accountId}`);
      }

      const nextSession: PinSessionRecord = {
        accountId,
        normalized: current.normalized,
        lockProof: newCreds.lockProof,
      };
      pinSessionRef.current = nextSession;
      writeLocalPinSession(nextSession);

      const updatedAccount: UserLineAccount = {
        ...current,
        ownerUid: accountId,
        authMode: 'pin',
      };
      setAccount(updatedAccount);

      const currentContacts = [...contacts];
      if (currentContacts.length > 0) {
        await Promise.all(
          currentContacts.slice(0, 30).map((c) =>
            setDoc(doc(db, 'pinAccounts', accountId, 'contacts', c.id), {
              ownerUid: accountId,
              normalized: c.normalized,
              formatted: c.formatted,
              name: c.name,
              countryCode: c.countryCode || '',
              isFavorite: Boolean(c.isFavorite),
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            }).catch(() => {})
          )
        );
      }

      const ticket = await mintWsTicketForPin(nextSession);
      if (ticket) setWsTicket(ticket);
    },
    [contacts, mintWsTicketForPin]
  );

  const activateGuestTestLine = useCallback(
    (newAccount: UserLineAccount, ticket: string) => {
      setAccount({ ...newAccount, isGuest: true });
      setWsTicket(ticket);
      setIsCallerMode(false);
      setErrorBanner(null);
    },
    []
  );

  const createPeerConnection = useCallback(
    (peerNormalized: string, callId: string) => {
      const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
      pc.onicecandidate = (ev) => {
        if (ev.candidate && wsRef.current?.readyState === WebSocket.OPEN) {
          wsRef.current.send(
            JSON.stringify({
              type: 'call:ice',
              to: peerNormalized,
              callId,
              candidate: ev.candidate.toJSON(),
            })
          );
        }
      };
      pc.ontrack = (ev) => {
        const [stream] = ev.streams;
        if (remoteAudioRef.current && stream) {
          remoteAudioRef.current.srcObject = stream;
          remoteAudioRef.current.volume = isSpeakerOn ? 1 : 0.35;
          void remoteAudioRef.current.play().catch(() => {});
        }
      };
      pc.onconnectionstatechange = () => {
        if (
          pc.connectionState === 'failed' ||
          pc.connectionState === 'disconnected'
        ) {
          if (callPhaseRef.current === 'connected') {
            finishCallUi('انقطع الاتصال بالشبكة', 'answered');
          }
        }
      };
      pcRef.current = pc;
      return pc;
    },
    [finishCallUi, isSpeakerOn]
  );

  const requestMicrophone = useCallback(async (): Promise<MediaStream | null> => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setErrorBanner('المتصفح الحالي لا يدعم الوصول للميكروفون.');
      return null;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          sampleRate: 48000,
          channelCount: 1,
        },
        video: false,
      });
      localStreamRef.current = stream;
      startMicAnalyser(stream);
      return stream;
    } catch {
      setErrorBanner('يرجى السماح بالوصول للميكروفون من إعدادات المتصفح لإجراء المكالمة.');
      return null;
    }
  }, [startMicAnalyser]);

  const startEchoTestCall = useCallback(async () => {
    setErrorBanner(null);
    const stream = await requestMicrophone();
    if (!stream) return;

    const callId = `echo-${Date.now()}`;
    setActiveCall({
      callId,
      direction: 'outgoing',
      peerNormalized: ECHO_TEST_NUMBER,
      peerFormatted: ECHO_TEST_FORMATTED,
      peerName: 'مركز اختبار الصوت الدولي',
      peerCountryCode: 'ECHO',
      isEchoTest: true,
    });
    setCallPhase('ringing_out');
    soundEngine.startRingback();

    window.setTimeout(() => {
      if (activeCallRef.current?.callId !== callId) return;
      soundEngine.stopAllRings();
      soundEngine.playConnectChime();
      setCallPhase('connected');

      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const ctx = new AudioCtx();
        echoAudioCtxRef.current = ctx;
        const source = ctx.createMediaStreamSource(stream);
        const delay = ctx.createDelay(1.0);
        delay.delayTime.value = 0.45;
        const gain = ctx.createGain();
        gain.gain.value = 0.72;
        source.connect(delay);
        delay.connect(gain);
        gain.connect(ctx.destination);
      } catch {
        // ignore echo playback error
      }
    }, 1100);
  }, [requestMicrophone]);

  const waitForSocketOpen = useCallback((timeoutMs = 4500): Promise<boolean> => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      return Promise.resolve(true);
    }
    return new Promise((resolve) => {
      const started = Date.now();
      const timer = window.setInterval(() => {
        if (wsRef.current?.readyState === WebSocket.OPEN) {
          window.clearInterval(timer);
          resolve(true);
        } else if (Date.now() - started >= timeoutMs) {
          window.clearInterval(timer);
          resolve(false);
        }
      }, 120);
    });
  }, []);

  const fetchPeerAwayGreetingForPrompt = useCallback(
    async (peerNormalized: string, peerFormatted: string, peerName: string, reasonLabel: string) => {
      let greetingMode: AwayGreetingMode = 'tts';
      let greetingText = DEFAULT_AWAY_TEXT;
      let greetingAudioDataUrl: string | undefined;
      let isRegistered = false;

      try {
        const [metaSnap, dirSnap] = await Promise.all([
          getDoc(doc(db, 'linePublicMeta', peerNormalized)),
          getDoc(doc(db, 'lineDirectory', peerNormalized)),
        ]);
        const dirActive = dirSnap.exists() ? dirSnap.data()?.active === true : false;
        const dirInactive = dirSnap.exists() && dirSnap.data()?.active !== true;
        isRegistered = dirActive || (!dirInactive && metaSnap.exists());

        if (metaSnap.exists()) {
          const d = metaSnap.data() as {
            displayName?: string;
            awayGreetingMode?: string;
            awayGreetingText?: string;
            awayGreetingAudio?: string;
          };
          if (d.displayName) peerName = d.displayName;
          if (d.awayGreetingMode === 'recorded' && d.awayGreetingAudio) {
            greetingMode = 'recorded';
            greetingAudioDataUrl = d.awayGreetingAudio;
            greetingText = d.awayGreetingText || '';
          } else if (d.awayGreetingMode === 'tts' && d.awayGreetingText) {
            greetingMode = 'tts';
            greetingText = d.awayGreetingText;
          }
        }
      } catch {
        // if offline/unreachable, do not assume unregistered line accepts voicemail
        isRegistered = false;
      }

      if (!isRegistered) {
        return;
      }

      triggerAwayGreetingPlayback({
        peerNormalized,
        peerFormatted,
        peerName,
        peerCountryCode: detectCountryFromDigits(peerNormalized)?.code || '',
        reasonLabel,
        greetingMode,
        greetingText,
        greetingAudioDataUrl,
      });
    },
    [triggerAwayGreetingPlayback]
  );

  const startOutgoingCall = useCallback(
    async (rawTarget: string) => {
      setErrorBanner(null);
      dismissAwayPrompt();

      const clean = normalizePhoneDigits(rawTarget);
      if (!clean) {
        setErrorBanner('أدخل رقم الهاتف الدولي أولاً.');
        return;
      }
      if (clean === ECHO_TEST_NUMBER) {
        await startEchoTestCall();
        return;
      }
      if (isAccountPendingPayment(account)) {
        setErrorBanner(
          'هذا الرقم محجوز مبدئياً لمدة 3 أيام بانتظار تأكيد العضوية الذهبية ($10) ولا يمكن استخدامه قبل التفعيل.'
        );
        return;
      }
      if (isAccountTrialExpired(account)) {
        setErrorBanner(
          'انتهت مدة الاستخدام المجاني (7 أيام). الوصول إلى الرقم مغلق؛ قم بترقيته ($10/سنة) لتفعيله.'
        );
        return;
      }
      if (
        account &&
        (clean === account.normalized ||
          account.extraLines?.some((e) => e.normalized === clean))
      ) {
        setErrorBanner('لا يمكنك الاتصال برقمك نفسه.');
        return;
      }
      if (account?.blockedNumbers?.includes(clean)) {
        setErrorBanner('لقد قمت بحظر هذا الرقم. قم بإلغاء الحظر أولاً للاتصال.');
        return;
      }

      // Ensure caller-only WebSocket is connected automatically even if user hasn't reserved a number
      if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
        if (!wsTicket) {
          const fallbackTicket = await mintCallerOnlyTicket();
          if (fallbackTicket) {
            setWsTicket(fallbackTicket);
            setIsCallerMode(true);
          }
        }
        const opened = await waitForSocketOpen(4500);
        if (!opened || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
          setErrorBanner('تعذر الاتصال بالشبكة حالياً، تأكد من اتصال الإنترنت وحاول مجدداً.');
          return;
        }
      }

      const stream = await requestMicrophone();
      if (!stream) return;

      const callId = `call-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const detected = detectCountryFromDigits(clean);
      const formatted = formatInternationalNumber(clean);
      const savedMatch = contacts.find((c) => c.normalized === clean);
      const peerName = savedMatch?.name || detected?.nameAr || 'خط دولي';

      pendingIceRef.current = [];
      setActiveCall({
        callId,
        direction: 'outgoing',
        peerNormalized: clean,
        peerFormatted: formatted,
        peerName,
        peerCountryCode: detected?.code || '',
      });
      setCallPhase('ringing_out');
      soundEngine.startRingback();

      const pc = createPeerConnection(clean, callId);
      stream.getTracks().forEach((track) => pc.addTrack(track, stream));

      const rawOffer = await pc.createOffer();
      const boostedOffer: RTCSessionDescriptionInit = {
        type: rawOffer.type,
        sdp: boostOpusSdp(rawOffer.sdp || ''),
      };
      await pc.setLocalDescription(boostedOffer);

      wsRef.current.send(
        JSON.stringify({
          type: 'call:offer',
          to: clean,
          callId,
          sdp: boostedOffer,
        })
      );

      // If no answer within 22s, automatically stop ringing and offer Away Greeting + Voicemail
      if (ringTimeoutRef.current !== null) {
        window.clearTimeout(ringTimeoutRef.current);
      }
      ringTimeoutRef.current = window.setTimeout(() => {
        if (callPhaseRef.current === 'ringing_out' && activeCallRef.current?.callId === callId) {
          if (wsRef.current?.readyState === WebSocket.OPEN) {
            wsRef.current.send(
              JSON.stringify({
                type: 'call:hangup',
                to: clean,
                callId,
              })
            );
          }
          finishCallUi('لم يتم الرد على المكالمة', 'missed');
          void fetchPeerAwayGreetingForPrompt(
            clean,
            formatted,
            peerName,
            'لم يتم الرد على المكالمة'
          );
        }
      }, OUTGOING_RING_TIMEOUT_MS);
    },
    [
      account,
      contacts,
      createPeerConnection,
      dismissAwayPrompt,
      fetchPeerAwayGreetingForPrompt,
      finishCallUi,
      mintCallerOnlyTicket,
      requestMicrophone,
      startEchoTestCall,
      waitForSocketOpen,
      wsTicket,
    ]
  );

  const acceptIncomingCall = useCallback(async () => {
    const offerPayload = incomingOfferRef.current;
    if (!offerPayload || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
      return;
    }

    soundEngine.stopAllRings();
    const stream = await requestMicrophone();
    if (!stream) {
      wsRef.current.send(
        JSON.stringify({
          type: 'call:reject',
          to: offerPayload.from,
          callId: offerPayload.callId,
          reason: 'declined',
        })
      );
      stopMediaAndPc();
      setCallPhase('idle');
      setActiveCall(null);
      return;
    }

    const pc = createPeerConnection(offerPayload.from, offerPayload.callId);
    stream.getTracks().forEach((track) => pc.addTrack(track, stream));

    await pc.setRemoteDescription(new RTCSessionDescription(offerPayload.sdp));
    for (const candidate of pendingIceRef.current) {
      await pc.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => {});
    }
    pendingIceRef.current = [];

    const rawAnswer = await pc.createAnswer();
    const boostedAnswer: RTCSessionDescriptionInit = {
      type: rawAnswer.type,
      sdp: boostOpusSdp(rawAnswer.sdp || ''),
    };
    await pc.setLocalDescription(boostedAnswer);

    wsRef.current.send(
      JSON.stringify({
        type: 'call:answer',
        to: offerPayload.from,
        callId: offerPayload.callId,
        sdp: boostedAnswer,
      })
    );

    soundEngine.playConnectChime();
    setCallPhase('connected');
    setActiveCall((prev) => (prev ? { ...prev, startedAt: Date.now() } : prev));
  }, [createPeerConnection, requestMicrophone, stopMediaAndPc]);

  const rejectIncomingCall = useCallback(() => {
    const offerPayload = incomingOfferRef.current;
    if (offerPayload && wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({
          type: 'call:reject',
          to: offerPayload.from,
          callId: offerPayload.callId,
          reason: 'declined',
        })
      );
    }
    finishCallUi('تم رفض المكالمة', 'declined');
  }, [finishCallUi]);

  const hangupCall = useCallback(() => {
    const current = activeCallRef.current;
    const wasRingingOut =
      callPhaseRef.current === 'ringing_out' && current && !current.isEchoTest;

    if (
      current &&
      !current.isEchoTest &&
      wsRef.current?.readyState === WebSocket.OPEN
    ) {
      wsRef.current.send(
        JSON.stringify({
          type: 'call:hangup',
          to: current.peerNormalized,
          callId: current.callId,
        })
      );
    }
    const wasConnected = callPhaseRef.current === 'connected';
    finishCallUi(
      wasConnected ? 'تم إنهاء المكالمة' : 'تم إلغاء الاتصال',
      wasConnected ? 'answered' : 'missed'
    );

    if (wasRingingOut && current) {
      void fetchPeerAwayGreetingForPrompt(
        current.peerNormalized,
        current.peerFormatted,
        current.peerName,
        'تم إلغاء الاتصال — يمكنك ترك رسالة صوتية'
      );
    }
  }, [fetchPeerAwayGreetingForPrompt, finishCallUi]);

  const toggleMute = useCallback(() => {
    setIsMuted((prev) => {
      const next = !prev;
      if (localStreamRef.current) {
        localStreamRef.current.getAudioTracks().forEach((t) => {
          t.enabled = !next;
        });
      }
      return next;
    });
  }, []);

  const toggleSpeaker = useCallback(() => {
    setIsSpeakerOn((prev) => !prev);
  }, []);

  const sendInCallDtmf = useCallback((digit: string) => {
    soundEngine.playDtmf(digit);
    const current = activeCallRef.current;
    if (
      current &&
      !current.isEchoTest &&
      callPhaseRef.current === 'connected' &&
      wsRef.current?.readyState === WebSocket.OPEN
    ) {
      wsRef.current.send(
        JSON.stringify({
          type: 'call:dtmf',
          to: current.peerNormalized,
          callId: current.callId,
          digit,
        })
      );
    }
  }, []);

  // ========== 1-on-1 Chat & Voicemail Actions ==========
  const markThreadAsRead = useCallback((peerNormalized: string) => {
    setUnreadByPeer((prev) => {
      if (!prev[peerNormalized]) return prev;
      const next = { ...prev };
      delete next[peerNormalized];
      return next;
    });
  }, []);

  const sendChatMessage = useCallback(
    async (params: {
      to: string;
      peerName?: string;
      kind: ChatMessage['kind'];
      text?: string;
      mediaDataUrl?: string;
      audioDurationSec?: number;
      linkUrl?: string;
      replyTo?: ChatReplyRef;
    }): Promise<ChatMessage> => {
      const cleanTo = params.to.startsWith('caller-')
        ? params.to
        : normalizePhoneDigits(params.to);
      if (!cleanTo || cleanTo.length < 6) {
        throw new Error('أدخل رقماً دولياً صحيحاً للإرسال.');
      }

      const myAcc = accountRef.current;
      if (isAccountPendingPayment(myAcc)) {
        throw new Error(
          'الرقم محجوز مبدئياً لمدة 3 أيام بانتظار الدفع وتأكيد العضوية الذهبية ($10).'
        );
      }
      if (isAccountTrialExpired(myAcc)) {
        throw new Error(
          'انتهت مدة الـ 7 أيام المجانية؛ قم بترقية الرقم ($10/سنة) لإعادة تفعيل المراسلات.'
        );
      }
      if (
        myAcc &&
        (cleanTo === myAcc.normalized ||
          myAcc.extraLines?.some((e) => e.normalized === cleanTo))
      ) {
        throw new Error('لا يمكنك مراسلة رقمك نفسه.');
      }
      if (myAcc?.blockedNumbers?.includes(cleanTo)) {
        throw new Error('هذا الرقم محظور في قائمتك. ألغِ الحظر أولاً لإرسال الرسائل.');
      }

      if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
        if (!wsTicket) {
          const t = await mintCallerOnlyTicket();
          if (t) {
            setWsTicket(t);
            setIsCallerMode(true);
          }
        }
        const ok = await waitForSocketOpen(4000);
        if (!ok || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
          throw new Error('تعذر الاتصال بالشبكة لإرسال الرسالة. تأكد من الإنترنت.');
        }
      }

      const senderNormalized = myAcc?.normalized || `caller_${Date.now().toString(36)}`;
      const senderName = myAcc?.displayName || 'مستخدم زاد';
      const detected = detectCountryFromDigits(cleanTo);
      const saved = contacts.find((c) => c.normalized === cleanTo);
      const peerFormatted = formatInternationalNumber(cleanTo);
      const peerName = params.peerName || saved?.name || detected?.nameAr || peerFormatted;

      const messageId = `msg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const createdAt = Date.now();

      const localMessage: ChatMessage = {
        id: messageId,
        peerNormalized: cleanTo,
        peerName,
        peerFormatted,
        senderNormalized,
        senderName,
        kind: params.kind,
        text: params.text,
        mediaDataUrl: params.mediaDataUrl,
        audioDurationSec: params.audioDurationSec,
        linkUrl: params.linkUrl,
        replyTo: params.replyTo,
        reactions: {},
        createdAt,
        isOutgoing: true,
      };

      setChatMessages((prev) => {
        const next = [...prev, localMessage];
        writeLocalChatMessages(ownerChatKey, next);
        return next;
      });
      void persistChatMessageToFirestore(localMessage);

      wsRef.current.send(
        JSON.stringify({
          type: params.kind === 'voicemail' ? 'voicemail:send' : 'chat:send',
          to: cleanTo,
          messageId,
          kind: params.kind,
          text: params.text,
          mediaDataUrl: params.mediaDataUrl,
          audioDurationSec: params.audioDurationSec,
          linkUrl: params.linkUrl,
          replyTo: params.replyTo,
          createdAt,
        })
      );

      return localMessage;
    },
    [contacts, mintCallerOnlyTicket, ownerChatKey, persistChatMessageToFirestore, waitForSocketOpen, wsTicket]
  );

  const sendVoicemailToPeer = useCallback(
    async (params: {
      to: string;
      peerName?: string;
      mediaDataUrl: string;
      audioDurationSec: number;
    }) => {
      return sendChatMessage({
        to: params.to,
        peerName: params.peerName,
        kind: 'voicemail',
        text: 'رسالة صوتية مسجلة',
        mediaDataUrl: params.mediaDataUrl,
        audioDurationSec: params.audioDurationSec,
      });
    },
    [sendChatMessage]
  );

  const reactToMessage = useCallback(
    (peerNormalized: string, messageId: string, emoji: string) => {
      const reactor = accountRef.current?.normalized || 'caller';
      let nextEmoji = emoji;

      setChatMessages((prev) => {
        let changedMsg: ChatMessage | null = null;
        const next = prev.map((m) => {
          if (m.id !== messageId) return m;
          const updatedReactions = { ...m.reactions };
          if (updatedReactions[reactor] === emoji) {
            delete updatedReactions[reactor];
            nextEmoji = '';
          } else {
            updatedReactions[reactor] = emoji;
          }
          changedMsg = { ...m, reactions: updatedReactions };
          return changedMsg;
        });
        writeLocalChatMessages(ownerChatKey, next);
        if (changedMsg) void persistChatMessageToFirestore(changedMsg);
        return next;
      });

      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(
          JSON.stringify({
            type: 'chat:react',
            to: peerNormalized,
            messageId,
            emoji: nextEmoji,
          })
        );
      }
    },
    [ownerChatKey, persistChatMessageToFirestore]
  );

  const deleteMessageForMe = useCallback(
    (messageId: string) => {
      setChatMessages((prev) => {
        let changedMsg: ChatMessage | null = null;
        const next = prev.map((m) => {
          if (m.id !== messageId) return m;
          changedMsg = { ...m, deletedForSelf: true };
          return changedMsg;
        });
        writeLocalChatMessages(ownerChatKey, next);
        if (changedMsg) void persistChatMessageToFirestore(changedMsg);
        return next;
      });
    },
    [ownerChatKey, persistChatMessageToFirestore]
  );

  const deleteMessageForEveryone = useCallback(
    (peerNormalized: string, messageId: string) => {
      setChatMessages((prev) => {
        let changedMsg: ChatMessage | null = null;
        const next = prev.map((m) => {
          if (m.id !== messageId) return m;
          changedMsg = {
            ...m,
            deletedForAll: true,
            text: undefined,
            mediaDataUrl: undefined,
            linkUrl: undefined,
          };
          return changedMsg;
        });
        writeLocalChatMessages(ownerChatKey, next);
        if (changedMsg) void persistChatMessageToFirestore(changedMsg);
        return next;
      });

      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(
          JSON.stringify({
            type: 'chat:delete',
            to: peerNormalized,
            messageId,
          })
        );
      }
    },
    [ownerChatKey, persistChatMessageToFirestore]
  );

  const sendTypingIndicator = useCallback((peerNormalized: string, typing: boolean) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(
        JSON.stringify({
          type: 'chat:typing',
          to: peerNormalized,
          typing,
        })
      );
    }
  }, []);

  return {
    firebaseUser,
    authReady,
    account,
    hasPriorLineAccount: Boolean((account && !account.isGuest) || hasPriorFreeTrial),
    wsTicket,
    isCallerMode,
    openedFromCallLink,
    loadingAccount,
    wsStatus,
    onlineCount,
    directory,
    contacts,
    callPhase,
    activeCall,
    callSeconds,
    isMuted,
    isSpeakerOn,
    audioLevel,
    errorBanner,
    setErrorBanner,
    history,
    dialInput,
    setDialInput,
    remoteAudioRef,
    chatMessages,
    activeChatPeer,
    setActiveChatPeer,
    unreadByPeer,
    totalUnreadCount,
    typingPeers,
    awayPrompt,
    dismissAwayPrompt,
    paymentConfig,
    refreshPaymentConfig: loadPaymentConfig,
    signInWithGoogle,
    signOutAccount,
    claimPermanentLine,
    claimPermanentLineWithPin,
    claimGoldenBonusLine,
    isGoldenActive: isGoldenMembershipActive(account),
    restoreLineWithPin,
    updateAccountProfile,
    updatePrivacyAndGreeting,
    toggleBlockNumber,
    submitGoldenUpgradeRequest,
    setOrRotatePin,
    activateGuestTestLine,
    checkNumberAvailability,
    saveContact,
    toggleFavoriteContact,
    deleteContact,
    startOutgoingCall,
    startEchoTestCall,
    acceptIncomingCall,
    rejectIncomingCall,
    hangupCall,
    dismissCallEnded,
    toggleMute,
    toggleSpeaker,
    sendInCallDtmf,
    reconnectNetwork,
    sendChatMessage,
    sendVoicemailToPeer,
    reactToMessage,
    deleteMessageForMe,
    deleteMessageForEveryone,
    sendTypingIndicator,
    markThreadAsRead,
  };
}
