import {
  BatteryMedium,
  BookmarkPlus,
  Check,
  Clock,
  Copy,
  Crown,
  Delete,
  Grid,
  Hash,
  Link2,
  MessageCircle,
  Mic,
  MicOff,
  Phone,
  PhoneIncoming,
  PhoneMissed,
  PhoneOff,
  PhoneOutgoing,
  Plus,
  QrCode,
  Share2,
  Signal,
  Star,
  Trash2,
  User,
  Voicemail,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  COUNTRIES,
  ECHO_TEST_NUMBER,
  detectCountryFromDigits,
  formatInternationalNumber,
  getCountryByCode,
  normalizePhoneDigits,
} from '../data/countries.ts';
import {
  isAccountPendingPayment,
  isAccountTrialExpired,
  isGoldenMembershipActive,
  type WsConnectionStatus,
} from '../hooks/useWebRtcPhone.ts';
import type {
  ActiveCallInfo,
  AwayPromptPayload,
  CallHistoryEntry,
  CallPhase,
  ChatMessage,
  ChatReplyRef,
  SavedContact,
  UserLineAccount,
} from '../types.ts';
import { buildPublicCallLink } from '../utils/callLink.ts';
import { playDataUrlAudio, speakArabicAwayGreeting } from '../utils/mediaHelpers.ts';
import { soundEngine } from '../utils/soundEngine.ts';
import { ChatMessengerView } from './ChatMessengerView.tsx';
import { QrCodeCard } from './QrCodeCard.tsx';
import { VoiceRecorderControl } from './VoiceRecorderControl.tsx';

interface MobilePhoneDeviceProps {
  account: UserLineAccount | null;
  openedFromCallLink: boolean;
  wsStatus: WsConnectionStatus;
  callPhase: CallPhase;
  activeCall: ActiveCallInfo | null;
  callSeconds: number;
  isMuted: boolean;
  isSpeakerOn: boolean;
  audioLevel: number;
  dialInput: string;
  onDialInputChange: (val: string) => void;
  contacts: SavedContact[];
  history: CallHistoryEntry[];
  chatMessages: ChatMessage[];
  activeChatPeer: string | null;
  unreadByPeer: Record<string, number>;
  totalUnreadCount: number;
  typingPeers: Record<string, boolean>;
  awayPrompt: AwayPromptPayload | null;
  onDismissAwayPrompt: () => void;
  onSelectChatPeer: (peer: string | null) => void;
  onMarkThreadRead: (peer: string) => void;
  onSendChatMessage: (params: {
    to: string;
    peerName?: string;
    kind: ChatMessage['kind'];
    text?: string;
    mediaDataUrl?: string;
    audioDurationSec?: number;
    linkUrl?: string;
    replyTo?: ChatReplyRef;
  }) => Promise<ChatMessage>;
  onSendVoicemail: (params: {
    to: string;
    peerName?: string;
    mediaDataUrl: string;
    audioDurationSec: number;
  }) => Promise<ChatMessage>;
  onReactToMessage: (peerNormalized: string, messageId: string, emoji: string) => void;
  onDeleteForMe: (messageId: string) => void;
  onDeleteForEveryone: (peerNormalized: string, messageId: string) => void;
  onTyping: (peerNormalized: string, typing: boolean) => void;
  onToggleBlockNumber: (normalized: string) => Promise<boolean>;
  onStartCall: (target: string) => void;
  onAcceptCall: () => void;
  onRejectCall: () => void;
  onHangupCall: () => void;
  onDismissCallEnded: () => void;
  onToggleMute: () => void;
  onToggleSpeaker: () => void;
  onSendDtmf: (digit: string) => void;
  onOpenReserveNumber: () => void;
  onOpenAddGoldenBonus?: () => void;
  onSaveContact: (params: {
    normalized: string;
    name: string;
    isFavorite?: boolean;
  }) => Promise<void>;
  onToggleFavorite: (contact: SavedContact) => Promise<void>;
  onDeleteContact: (contactId: string) => Promise<void>;
}

const KEYPAD_KEYS: Array<{ digit: string; letters: string }> = [
  { digit: '1', letters: '' },
  { digit: '2', letters: 'ABC' },
  { digit: '3', letters: 'DEF' },
  { digit: '4', letters: 'GHI' },
  { digit: '5', letters: 'JKL' },
  { digit: '6', letters: 'MNO' },
  { digit: '7', letters: 'PQRS' },
  { digit: '8', letters: 'TUV' },
  { digit: '9', letters: 'WXYZ' },
  { digit: '*', letters: '' },
  { digit: '0', letters: '+' },
  { digit: '#', letters: '' },
];

function formatDuration(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function MobilePhoneDevice({
  account,
  openedFromCallLink,
  wsStatus,
  callPhase,
  activeCall,
  callSeconds,
  isMuted,
  isSpeakerOn,
  audioLevel,
  dialInput,
  onDialInputChange,
  contacts,
  history,
  chatMessages,
  activeChatPeer,
  unreadByPeer,
  totalUnreadCount,
  typingPeers,
  awayPrompt,
  onDismissAwayPrompt,
  onSelectChatPeer,
  onMarkThreadRead,
  onSendChatMessage,
  onSendVoicemail,
  onReactToMessage,
  onDeleteForMe,
  onDeleteForEveryone,
  onTyping,
  onToggleBlockNumber,
  onStartCall,
  onAcceptCall,
  onRejectCall,
  onHangupCall,
  onDismissCallEnded,
  onToggleMute,
  onToggleSpeaker,
  onSendDtmf,
  onOpenReserveNumber,
  onOpenAddGoldenBonus,
  onSaveContact,
  onToggleFavorite,
  onDeleteContact,
}: MobilePhoneDeviceProps) {
  const [phoneTab, setPhoneTab] = useState<
    'keypad' | 'messages' | 'favorites' | 'share' | 'recents'
  >('keypad');
  const [showInCallKeypad, setShowInCallKeypad] = useState(true);
  const [inCallDtmfBuffer, setInCallDtmfBuffer] = useState('');
  const [ringSilenced, setRingSilenced] = useState(false);
  const [copiedField, setCopiedField] = useState<'number' | 'link' | null>(null);
  const [voicemailSentNotice, setVoicemailSentNotice] = useState(false);

  // Inline save-contact sheet inside the mobile phone
  const [saveSheetOpen, setSaveSheetOpen] = useState(false);
  const [saveName, setSaveName] = useState('');
  const [saveNumber, setSaveNumber] = useState('');
  const [saveAsFavorite, setSaveAsFavorite] = useState(true);
  const [savingContact, setSavingContact] = useState(false);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);

  const [clockText, setClockText] = useState(() =>
    new Date().toLocaleTimeString('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })
  );

  useEffect(() => {
    const id = window.setInterval(() => {
      setClockText(
        new Date().toLocaleTimeString('en-GB', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        })
      );
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    if (callPhase === 'idle') {
      setInCallDtmfBuffer('');
      setRingSilenced(false);
      soundEngine.setRingMuted(false);
    }
  }, [callPhase]);

  useEffect(() => {
    setVoicemailSentNotice(false);
  }, [awayPrompt?.peerNormalized]);

  const detectedCountry = detectCountryFromDigits(dialInput);
  const formattedDialDisplay = dialInput
    ? formatInternationalNumber(dialInput)
    : '';

  const matchingSavedContact = contacts.find(
    (c) => c.normalized === normalizePhoneDigits(dialInput)
  );

  const handleDialKey = (key: string) => {
    soundEngine.playDtmf(key);
    if (key === '*' || key === '#') return;
    if (dialInput.length >= 15) return;
    onDialInputChange(dialInput + key);
  };

  const handleBackspace = () => {
    if (!dialInput) return;
    onDialInputChange(dialInput.slice(0, -1));
  };

  const handlePrefixSelect = (dialDigits: string) => {
    soundEngine.playDtmf(dialDigits[0] || '1');
    onDialInputChange(dialDigits);
  };

  const openSaveDialog = (prefillNumber: string, prefillName = '') => {
    setSaveNumber(normalizePhoneDigits(prefillNumber));
    setSaveName(prefillName);
    setSaveAsFavorite(true);
    setSaveSheetOpen(true);
  };

  const openChatWithPeer = (peerNormalized: string) => {
    const clean = normalizePhoneDigits(peerNormalized);
    if (!clean || clean === ECHO_TEST_NUMBER) return;
    onSelectChatPeer(clean);
    setPhoneTab('messages');
  };

  const handleConfirmSaveContact = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!saveNumber || saveNumber.length < 6) return;
    setSavingContact(true);
    try {
      await onSaveContact({
        normalized: saveNumber,
        name: saveName,
        isFavorite: saveAsFavorite,
      });
      setSaveSheetOpen(false);
      setSaveNotice('تم حفظ الرقم في جهات الاتصال');
      window.setTimeout(() => setSaveNotice(null), 2000);
    } catch {
      // ignore error
    } finally {
      setSavingContact(false);
    }
  };

  const myPublicLink = account ? buildPublicCallLink(account.normalized) : '';
  const isGoldenActive = isGoldenMembershipActive(account);
  const bonusLines = account?.extraLines || [];

  const handleCopyShareField = async (kind: 'number' | 'link') => {
    if (!account) return;
    const text = kind === 'number' ? account.formatted : myPublicLink;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(kind);
      window.setTimeout(() => setCopiedField(null), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleNativeShareLink = async () => {
    if (!account) return;
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: `اتصل بي عبر زاد (ZADTOO) — ${account.displayName}`,
          text: `تواصل معي مجاناً على رقمي الدولي (${account.formatted}):`,
          url: myPublicLink,
        });
        return;
      } catch {
        // user cancelled or unsupported -> fall back to copy
      }
    }
    await handleCopyShareField('link');
  };

  const sortedContacts = [...contacts].sort((a, b) => {
    if (a.isFavorite !== b.isFavorite) return a.isFavorite ? -1 : 1;
    return b.updatedAt - a.updatedAt;
  });

  const peerCountry = activeCall
    ? getCountryByCode(activeCall.peerCountryCode)
    : undefined;

  return (
    <div className="w-full h-full flex flex-col items-center justify-center">
      {/* Realistic Smartphone Outer Chassis */}
      <div className="relative w-full max-w-[375px] h-full max-h-[650px] lg:h-[675px] lg:max-h-[675px] rounded-[36px] sm:rounded-[44px] bg-slate-900 p-[7px] sm:p-[10px] shadow-[0_24px_60px_-15px_rgba(15,23,42,0.35)] border border-slate-700/80 select-none flex flex-col">
        {/* Side Hardware Buttons */}
        <div
          aria-hidden="true"
          className="hidden sm:block absolute -right-[4px] top-28 w-[3px] h-14 rounded-r bg-slate-700"
        />
        <div
          aria-hidden="true"
          className="hidden sm:block absolute -left-[4px] top-24 w-[3px] h-10 rounded-l bg-slate-700"
        />
        <div
          aria-hidden="true"
          className="hidden sm:block absolute -left-[4px] top-36 w-[3px] h-10 rounded-l bg-slate-700"
        />

        {/* Inner Mobile Screen */}
        <div className="relative rounded-[30px] sm:rounded-[36px] overflow-hidden bg-slate-950 text-white flex-1 min-h-0 flex flex-col justify-between border border-slate-800">
          {/* Top Status Bar & Dynamic Speaker Cutout */}
          <div className="px-5 pt-2 pb-1.5 flex items-center justify-between text-[11px] font-medium text-slate-300 z-20 shrink-0">
            <span dir="ltr" className="font-mono-num tabular-nums">
              {clockText}
            </span>

            {/* Phone Speaker / Camera Island */}
            <div className="h-6 w-28 rounded-full bg-black border border-slate-800/90 flex items-center justify-center gap-2 px-3">
              <span className="w-8 h-1 rounded-full bg-slate-800" />
              <span className="w-2 h-2 rounded-full bg-slate-800 border border-slate-700" />
            </div>

            <div className="flex items-center gap-1.5">
              <Signal
                className={`w-3.5 h-3.5 ${
                  wsStatus === 'connected' ? 'text-emerald-400' : 'text-slate-500'
                }`}
              />
              <BatteryMedium className="w-4 h-4 text-slate-300" />
            </div>
          </div>

          {/* Active User Line Bar + Reserve Number Icon Button */}
          <div className="px-4 py-1.5 bg-slate-900/90 border-y border-slate-800/80 flex items-center justify-between gap-2 text-[11px] shrink-0">
            <div className="flex items-center gap-1.5 min-w-0">
              {account ? (
                <>
                  {account.avatarUrl && (
                    <img
                      src={account.avatarUrl}
                      alt={account.displayName}
                      className="w-5 h-5 rounded-full object-cover border border-emerald-500/40 shrink-0"
                    />
                  )}
                  {account.isGolden && (
                    <Crown className="w-3.5 h-3.5 text-amber-400 shrink-0" aria-label="عضوية ذهبية" />
                  )}
                  <span className="text-slate-400 shrink-0">رقمي:</span>
                  <span
                    dir="ltr"
                    className={`font-mono-num font-semibold truncate ${
                      isAccountPendingPayment(account) || isAccountTrialExpired(account)
                        ? 'text-rose-400'
                        : account.isGolden
                          ? 'text-amber-300'
                          : 'text-emerald-400'
                    }`}
                  >
                    {account.formatted}
                  </span>
                  {account.isGolden && bonusLines.length > 0 && (
                    <span
                      title={`${bonusLines.length} أرقام إضافية للعضوية الذهبية`}
                      className="px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-400/40 text-amber-300 text-[9px] font-bold shrink-0"
                    >
                      +{bonusLines.length}
                    </span>
                  )}
                  {(isAccountPendingPayment(account) || isAccountTrialExpired(account)) && (
                    <span className="px-1.5 py-0.5 rounded bg-rose-500/20 border border-rose-500/40 text-rose-300 text-[9px] font-bold shrink-0">
                      {isAccountPendingPayment(account) ? 'بانتظار الدفع' : 'مغلق'}
                    </span>
                  )}
                </>
              ) : (
                <span className="text-emerald-300 truncate">
                  {wsStatus === 'connected'
                    ? 'جاهز للاتصال الآن بدون تسجيل'
                    : 'جاري تجهيز الاتصال...'}
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={onOpenReserveNumber}
              title={account ? 'إدارة رقمك المحجوز' : 'حجز رقم دولي دائم'}
              className="h-7 px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-white text-[11px] font-semibold inline-flex items-center gap-1 shrink-0 transition-colors"
            >
              <Hash className="w-3 h-3 text-emerald-400" />
              <span>{account ? 'رقمي' : 'حجز رقم'}</span>
            </button>
          </div>

          {/* ================= IMMEDIATE AWAY GREETING & VOICEMAIL OVERLAY ================= */}
          {awayPrompt && callPhase === 'idle' && (
            <div className="absolute inset-0 z-30 bg-slate-950/95 backdrop-blur-xs flex items-center justify-center p-4">
              <div className="w-full rounded-2xl bg-slate-900 border border-slate-700 p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <div className="w-9 h-9 rounded-full bg-amber-500/15 border border-amber-500/40 flex items-center justify-center shrink-0">
                      <Voicemail className="w-4 h-4 text-amber-400" />
                    </div>
                    <div className="min-w-0">
                      <h4 className="text-xs font-bold text-white truncate">
                        {awayPrompt.peerName}
                      </h4>
                      <p dir="ltr" className="text-[11px] font-mono-num text-slate-400 text-left">
                        {awayPrompt.peerFormatted}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={onDismissAwayPrompt}
                    className="p-1 rounded-lg hover:bg-slate-800 text-slate-400"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 space-y-2">
                  <div className="flex items-center justify-between text-[10px]">
                    <span className="text-amber-400 font-semibold">{awayPrompt.reasonLabel}</span>
                    <button
                      type="button"
                      onClick={() => {
                        if (
                          awayPrompt.greetingMode === 'recorded' &&
                          awayPrompt.greetingAudioDataUrl
                        ) {
                          playDataUrlAudio(awayPrompt.greetingAudioDataUrl);
                        } else if (awayPrompt.greetingText) {
                          speakArabicAwayGreeting(awayPrompt.greetingText);
                        }
                      }}
                      className="inline-flex items-center gap-1 text-emerald-400 hover:text-emerald-300 font-semibold"
                    >
                      <Volume2 className="w-3 h-3" />
                      <span>إعادة سماع الرسالة</span>
                    </button>
                  </div>

                  {awayPrompt.greetingText && (
                    <p className="text-xs text-slate-200 leading-relaxed">
                      «{awayPrompt.greetingText}»
                    </p>
                  )}

                  {awayPrompt.greetingMode === 'recorded' && awayPrompt.greetingAudioDataUrl && (
                    <audio
                      controls
                      src={awayPrompt.greetingAudioDataUrl}
                      className="w-full h-8"
                    />
                  )}
                </div>

                {voicemailSentNotice ? (
                  <div className="p-3 rounded-xl bg-emerald-950/60 border border-emerald-700/60 text-center space-y-2">
                    <p className="text-xs font-bold text-emerald-300">
                      تم إرسال رسالتك الصوتية إلى المحادثة بنجاح
                    </p>
                    <div className="flex items-center justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          const target = awayPrompt.peerNormalized;
                          onDismissAwayPrompt();
                          openChatWithPeer(target);
                        }}
                        className="h-8 px-3 rounded-lg bg-emerald-600 text-white text-[11px] font-semibold"
                      >
                        فتح المحادثة
                      </button>
                      <button
                        type="button"
                        onClick={onDismissAwayPrompt}
                        className="h-8 px-3 rounded-lg bg-slate-800 text-slate-300 text-[11px] font-semibold"
                      >
                        إغلاق
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <p className="text-[11px] font-semibold text-slate-300">
                      سجّل رسالة صوتية (فويس) ليسمعها فور عودته:
                    </p>
                    <VoiceRecorderControl
                      dark
                      sendLabel="إرسال الفويس"
                      onSend={async (audioDataUrl, durationSec) => {
                        await onSendVoicemail({
                          to: awayPrompt.peerNormalized,
                          peerName: awayPrompt.peerName,
                          mediaDataUrl: audioDataUrl,
                          audioDurationSec: durationSec,
                        });
                        setVoicemailSentNotice(true);
                      }}
                    />
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ================= INLINE SAVE CONTACT SHEET ================= */}
          {saveSheetOpen && (
            <div className="absolute inset-0 z-30 bg-slate-950/92 backdrop-blur-xs flex items-center justify-center p-5">
              <form
                onSubmit={handleConfirmSaveContact}
                className="w-full rounded-2xl bg-slate-900 border border-slate-700 p-4 space-y-3.5"
              >
                <div className="flex items-center justify-between">
                  <h4 className="text-sm font-bold text-white">حفظ الرقم في الهاتف</h4>
                  <button
                    type="button"
                    onClick={() => setSaveSheetOpen(false)}
                    className="p-1 rounded-lg hover:bg-slate-800 text-slate-400"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">
                    الرقم الدولي
                  </label>
                  <input
                    type="tel"
                    dir="ltr"
                    value={saveNumber}
                    onChange={(e) => setSaveNumber(normalizePhoneDigits(e.target.value))}
                    placeholder="970599151222"
                    className="w-full h-10 px-3 rounded-xl bg-slate-950 border border-slate-700 text-white font-mono-num text-sm focus:outline-none focus:border-emerald-500 text-left"
                  />
                </div>

                <div>
                  <label className="block text-[11px] text-slate-400 mb-1">
                    الاسم
                  </label>
                  <input
                    type="text"
                    maxLength={40}
                    value={saveName}
                    onChange={(e) => setSaveName(e.target.value)}
                    placeholder="مثال: مكتب القدس"
                    className="w-full h-10 px-3 rounded-xl bg-slate-950 border border-slate-700 text-white text-sm focus:outline-none focus:border-emerald-500"
                  />
                </div>

                <button
                  type="button"
                  onClick={() => setSaveAsFavorite((v) => !v)}
                  className={`w-full h-10 px-3 rounded-xl border text-xs font-semibold flex items-center justify-between transition-colors ${
                    saveAsFavorite
                      ? 'border-amber-500/60 bg-amber-500/15 text-amber-300'
                      : 'border-slate-700 bg-slate-950 text-slate-300'
                  }`}
                >
                  <span>إضافة إلى المفضلة</span>
                  <Star
                    className={`w-4 h-4 ${
                      saveAsFavorite ? 'fill-amber-400 text-amber-400' : 'text-slate-500'
                    }`}
                  />
                </button>

                <button
                  type="submit"
                  disabled={savingContact || saveNumber.length < 6}
                  className="w-full h-11 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-bold transition-colors"
                >
                  {savingContact ? 'جاري الحفظ...' : 'حفظ الرقم'}
                </button>
              </form>
            </div>
          )}

          {/* ================= SCREEN 1: INCOMING CALL ================= */}
          {callPhase === 'incoming' && activeCall && (
            <div className="flex-1 min-h-0 flex flex-col justify-between px-4 sm:px-5 py-3 overflow-y-auto bg-gradient-to-b from-slate-900 via-slate-950 to-slate-950">
              <div className="text-center space-y-1 pt-1 shrink-0">
                <div className="relative w-16 h-16 mx-auto flex items-center justify-center">
                  <span className="absolute inset-0 rounded-full border-2 border-emerald-500/40 animate-ring-ripple" />
                  <span className="absolute inset-0 rounded-full border-2 border-emerald-400/30 animate-ring-ripple-delay" />
                  <div className="w-14 h-14 rounded-full bg-emerald-600/20 border border-emerald-500/40 flex items-center justify-center text-2xl">
                    {peerCountry ? peerCountry.flag : <PhoneIncoming className="w-6 h-6 text-emerald-400" />}
                  </div>
                </div>

                <p className="text-[11px] font-semibold text-emerald-400">
                  مكالمة دولية واردة...
                </p>
                <h3 className="text-base sm:text-lg font-bold text-white leading-tight">
                  {activeCall.peerName}
                </h3>
                <p
                  dir="ltr"
                  className="font-mono-num text-base sm:text-lg font-bold text-white tracking-tight"
                >
                  {activeCall.peerFormatted}
                </p>
                {peerCountry && (
                  <p className="text-[11px] text-slate-400">
                    {peerCountry.nameAr} · {peerCountry.dialCode}
                  </p>
                )}
                {activeCall.calledFormatted && (
                  <div className="pt-1">
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-amber-500/15 border border-amber-400/35 text-amber-300 text-[10px] font-semibold">
                      <span>الرقم المطلوب:</span>
                      <span dir="ltr" className="font-mono-num font-bold">
                        {activeCall.calledFormatted}
                      </span>
                    </span>
                  </div>
                )}
              </div>

              {/* Compact Mobile Numeric Preview on Incoming Call */}
              <div className="my-2 bg-slate-900/90 border border-slate-800 rounded-2xl p-2.5 shrink-0">
                <div className="flex items-center justify-between text-[11px] text-slate-400 mb-1.5">
                  <span>لوحة الموبايل</span>
                  <button
                    type="button"
                    onClick={() => {
                      const next = !ringSilenced;
                      setRingSilenced(next);
                      soundEngine.setRingMuted(next);
                    }}
                    className="inline-flex items-center gap-1 text-slate-300 hover:text-white"
                  >
                    {ringSilenced ? (
                      <>
                        <VolumeX className="w-3.5 h-3.5 text-amber-400" />
                        <span>صامت</span>
                      </>
                    ) : (
                      <>
                        <Volume2 className="w-3.5 h-3.5" />
                        <span>كتم الرنين</span>
                      </>
                    )}
                  </button>
                </div>
                <div dir="ltr" className="grid grid-cols-3 gap-1.5 opacity-60">
                  {KEYPAD_KEYS.map((k) => (
                    <div
                      key={k.digit}
                      className="h-7 rounded-lg bg-slate-800/80 flex items-center justify-center font-mono-num text-xs font-semibold text-slate-200"
                    >
                      {k.digit}
                    </div>
                  ))}
                </div>
              </div>

              {/* Accept / Decline Mobile Buttons */}
              <div className="flex items-center justify-around pt-1.5 pb-1.5 shrink-0">
                <button
                  type="button"
                  onClick={onRejectCall}
                  className="flex flex-col items-center gap-1.5 group touch-manipulation"
                >
                  <span className="w-14 h-14 rounded-full bg-rose-600 group-hover:bg-rose-500 active:scale-95 transition-all flex items-center justify-center shadow-lg shadow-rose-950/50">
                    <PhoneOff className="w-6 h-6 text-white" />
                  </span>
                  <span className="text-xs font-semibold text-rose-300">رفض</span>
                </button>

                <button
                  type="button"
                  onClick={onAcceptCall}
                  className="flex flex-col items-center gap-1.5 group touch-manipulation"
                >
                  <span className="w-14 h-14 rounded-full bg-emerald-600 group-hover:bg-emerald-500 active:scale-95 transition-all flex items-center justify-center shadow-lg shadow-emerald-950/50">
                    <Phone className="w-6 h-6 text-white" />
                  </span>
                  <span className="text-xs font-semibold text-emerald-300">قبول والرد</span>
                </button>
              </div>
            </div>
          )}

          {/* ================= SCREEN 2: OUTGOING / ACTIVE / ENDED CALL ================= */}
          {(callPhase === 'ringing_out' ||
            callPhase === 'connected' ||
            callPhase === 'ended') &&
            activeCall && (
              <div className="flex-1 min-h-0 flex flex-col justify-between px-4 sm:px-5 py-3.5 overflow-y-auto bg-gradient-to-b from-slate-900 to-slate-950">
                <div className="text-center space-y-1.5 pt-1 shrink-0">
                  <div className="flex items-center justify-center gap-2 text-xs text-slate-400">
                    {activeCall.isEchoTest ? (
                      <span>اختبار جودة الصوت والميكروفون</span>
                    ) : peerCountry ? (
                      <>
                        <span>{peerCountry.flag}</span>
                        <span>{peerCountry.nameAr}</span>
                      </>
                    ) : (
                      <span>مكالمة دولية عبر الإنترنت</span>
                    )}
                  </div>

                  <h3 className="text-lg font-bold text-white">
                    {activeCall.peerName}
                  </h3>

                  <p
                    dir="ltr"
                    className="font-mono-num text-xl sm:text-2xl font-bold text-white tracking-tight"
                  >
                    {activeCall.peerFormatted}
                  </p>

                  {activeCall.direction === 'incoming' && activeCall.calledFormatted && (
                    <div>
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/15 border border-amber-400/30 text-amber-300 text-[10px] font-semibold">
                        <span>على الرقم:</span>
                        <span dir="ltr" className="font-mono-num font-bold">
                          {activeCall.calledFormatted}
                        </span>
                      </span>
                    </div>
                  )}

                  {callPhase === 'connected' ? (
                    <div className="pt-1 space-y-1">
                      <span
                        dir="ltr"
                        className="inline-block px-3 py-1 rounded-lg bg-emerald-500/15 border border-emerald-500/30 font-mono-num text-lg font-bold text-emerald-400 tabular-nums"
                      >
                        {formatDuration(callSeconds)}
                      </span>
                      <p className="text-[10px] text-emerald-300/80">
                        صوت عالي الوضوح HD
                      </p>
                    </div>
                  ) : callPhase === 'ended' ? (
                    <div className="pt-3 space-y-3">
                      <p className="text-sm font-bold text-rose-400">
                        {activeCall.endReason || 'انتهت المكالمة'}
                      </p>
                      {(activeCall.finalDurationSeconds ?? callSeconds) > 0 && (
                        <div className="mx-auto max-w-[230px] p-3 rounded-2xl bg-slate-900 border border-slate-800 space-y-1">
                          <span className="text-[11px] text-slate-400 block">
                            إجمالي مدة المكالمة
                          </span>
                          <span
                            dir="ltr"
                            className="font-mono-num text-2xl font-extrabold text-emerald-400 tabular-nums block"
                          >
                            {formatDuration(activeCall.finalDurationSeconds ?? callSeconds)}
                          </span>
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={onDismissCallEnded}
                        className="h-9 px-5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white"
                      >
                        تم
                      </button>
                    </div>
                  ) : (
                    <p className="text-xs font-semibold pt-0.5 text-amber-300">
                      جاري الرنين...
                    </p>
                  )}

                  {callPhase === 'connected' && (
                    <div className="flex items-center justify-center gap-1 h-5 pt-1">
                      {[0.35, 0.65, 1, 0.85, 0.55, 0.9, 0.45].map((mult, idx) => {
                        const heightPx = Math.max(
                          4,
                          Math.min(18, Math.round((audioLevel / 100) * 18 * mult) + 4)
                        );
                        return (
                          <span
                            key={idx}
                            style={{ height: `${isMuted ? 4 : heightPx}px` }}
                            className={`w-1 rounded-full transition-all duration-100 ${
                              isMuted ? 'bg-slate-700' : 'bg-emerald-400'
                            }`}
                          />
                        );
                      })}
                    </div>
                  )}
                </div>

                {showInCallKeypad && callPhase !== 'ended' && (
                  <div className="my-1.5 shrink-0">
                    {inCallDtmfBuffer && (
                      <div
                        dir="ltr"
                        className="text-center font-mono-num text-sm text-emerald-300 mb-1 tracking-widest truncate"
                      >
                        {inCallDtmfBuffer}
                      </div>
                    )}
                    <div dir="ltr" className="grid grid-cols-3 gap-1.5 sm:gap-2 max-w-[250px] mx-auto">
                      {KEYPAD_KEYS.map((item) => (
                        <button
                          key={item.digit}
                          type="button"
                          onClick={() => {
                            onSendDtmf(item.digit);
                            setInCallDtmfBuffer((prev) => (prev + item.digit).slice(-16));
                          }}
                          className="keypad-btn h-10 sm:h-11 rounded-xl bg-slate-800/90 hover:bg-slate-700/90 border border-slate-700/70 flex flex-col items-center justify-center"
                        >
                          <span className="font-mono-num text-lg font-semibold text-white leading-none">
                            {item.digit}
                          </span>
                          {item.letters && (
                            <span className="text-[8px] text-slate-400 tracking-wider mt-0.5">
                              {item.letters}
                            </span>
                          )}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="space-y-3 pb-1 shrink-0">
                  <div className="grid grid-cols-3 gap-2.5 max-w-[260px] mx-auto">
                    <button
                      type="button"
                      onClick={onToggleMute}
                      disabled={callPhase === 'ended'}
                      className={`h-12 rounded-2xl flex flex-col items-center justify-center gap-1 transition-colors ${
                        isMuted
                          ? 'bg-white text-slate-900'
                          : 'bg-slate-800/80 text-slate-200 hover:bg-slate-800'
                      }`}
                    >
                      {isMuted ? (
                        <MicOff className="w-4 h-4" />
                      ) : (
                        <Mic className="w-4 h-4" />
                      )}
                      <span className="text-[10px] font-medium">
                        {isMuted ? 'إلغاء الكتم' : 'كتم الصوت'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setShowInCallKeypad((v) => !v)}
                      disabled={callPhase === 'ended'}
                      className={`h-12 rounded-2xl flex flex-col items-center justify-center gap-1 transition-colors ${
                        showInCallKeypad
                          ? 'bg-white text-slate-900'
                          : 'bg-slate-800/80 text-slate-200 hover:bg-slate-800'
                      }`}
                    >
                      <Grid className="w-4 h-4" />
                      <span className="text-[10px] font-medium">الأرقام</span>
                    </button>

                    <button
                      type="button"
                      onClick={onToggleSpeaker}
                      disabled={callPhase === 'ended'}
                      className={`h-12 rounded-2xl flex flex-col items-center justify-center gap-1 transition-colors ${
                        isSpeakerOn
                          ? 'bg-white text-slate-900'
                          : 'bg-slate-800/80 text-slate-200 hover:bg-slate-800'
                      }`}
                    >
                      <Volume2 className="w-4 h-4" />
                      <span className="text-[10px] font-medium">السماعة</span>
                    </button>
                  </div>

                  {callPhase !== 'ended' && (
                    <div className="flex justify-center">
                      <button
                        type="button"
                        onClick={onHangupCall}
                        aria-label="إنهاء المكالمة"
                        className="w-14 h-14 rounded-full bg-rose-600 hover:bg-rose-500 active:scale-95 transition-all flex items-center justify-center shadow-lg shadow-rose-950/60 touch-manipulation"
                      >
                        <PhoneOff className="w-6 h-6 text-white" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}

          {/* ================= SCREEN 3: IDLE DIALER / MESSAGES / FAVORITES / SHARE / RECENTS ================= */}
          {callPhase === 'idle' && (
            <div className="flex-1 min-h-0 flex flex-col justify-between">
              {phoneTab === 'keypad' && (
                <div className="flex-1 min-h-0 flex flex-col justify-between px-3.5 sm:px-5 pt-1.5 pb-2 overflow-y-auto">
                  <div className="shrink-0">
                    {/* Quick Country Prefix Strip */}
                    <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
                      {COUNTRIES.slice(0, 8).map((c) => {
                        const isPrefixActive = dialInput.startsWith(c.dialDigits);
                        return (
                          <button
                            key={c.code}
                            type="button"
                            onClick={() => handlePrefixSelect(c.dialDigits)}
                            className={`px-2 py-1 rounded-lg text-[11px] font-medium shrink-0 inline-flex items-center gap-1 transition-colors ${
                              isPrefixActive
                                ? 'bg-emerald-600 text-white'
                                : 'bg-slate-900 text-slate-300 hover:bg-slate-800 border border-slate-800'
                            }`}
                          >
                            <span>{c.flag}</span>
                            <span dir="ltr" className="font-mono-num">
                              {c.dialCode}
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    {/* Number LCD Display + Save & Message Quick Triggers */}
                    <div className="mt-0.5 mb-1 px-1 min-h-[50px] sm:min-h-[60px] flex flex-col items-center justify-center text-center">
                      {saveNotice && (
                        <div className="text-[11px] text-emerald-400 font-medium mb-0.5 flex items-center gap-1">
                          <Check className="w-3 h-3" />
                          <span>{saveNotice}</span>
                        </div>
                      )}

                      <div className="flex items-center justify-center gap-2 w-full">
                        <input
                          type="tel"
                          dir="ltr"
                          value={formattedDialDisplay}
                          onChange={(e) =>
                            onDialInputChange(normalizePhoneDigits(e.target.value))
                          }
                          placeholder="+970 599 151 222"
                          className="w-full bg-transparent text-center font-mono-num text-xl sm:text-2xl font-bold text-white placeholder:text-slate-600 focus:outline-none"
                        />
                      </div>

                      <div className="mt-0.5 flex items-center justify-center gap-2 text-[11px] text-slate-400 min-h-[20px]">
                        {dialInput === ECHO_TEST_NUMBER ? (
                          <span className="text-emerald-400">
                            مركز اختبار الصوت الدولي
                          </span>
                        ) : matchingSavedContact ? (
                          <span className="text-amber-300 font-medium inline-flex items-center gap-1">
                            {matchingSavedContact.isFavorite && (
                              <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                            )}
                            <span>{matchingSavedContact.name}</span>
                          </span>
                        ) : detectedCountry ? (
                          <span>
                            {detectedCountry.flag} {detectedCountry.nameAr} ·{' '}
                            <span dir="ltr" className="font-mono-num">
                              {detectedCountry.dialCode}
                            </span>
                          </span>
                        ) : dialInput ? (
                          <span>رقم دولي</span>
                        ) : (
                          <span>أدخل الرقم الدولي للاتصال</span>
                        )}

                        {dialInput.length >= 6 && dialInput !== ECHO_TEST_NUMBER && (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                openSaveDialog(
                                  dialInput,
                                  matchingSavedContact?.name || detectedCountry?.nameAr || ''
                                )
                              }
                              title="حفظ الرقم في المفضلة"
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-900 hover:bg-slate-800 border border-slate-800 text-[10px] text-emerald-400 font-semibold"
                            >
                              <BookmarkPlus className="w-3 h-3" />
                              <span>{matchingSavedContact ? 'تعديل' : 'حفظ'}</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => openChatWithPeer(dialInput)}
                              title="إرسال رسالة"
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-900 hover:bg-slate-800 border border-slate-800 text-[10px] text-sky-400 font-semibold"
                            >
                              <MessageCircle className="w-3 h-3" />
                              <span>رسالة</span>
                            </button>
                          </>
                        )}
                      </div>

                      {openedFromCallLink && dialInput && (
                        <p className="text-[10px] text-emerald-400/95 mt-0.5">
                          {account
                            ? 'الرقم جاهز من الرابط — اضغط زر الاتصال الأخضر مباشرة'
                            : 'اتصال مباشر مجاني بدون تسجيل — اضغط زر الاتصال الأخضر'}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Mobile 12-Key Dialpad */}
                  <div dir="ltr" className="grid grid-cols-3 gap-1.5 sm:gap-2 max-w-[270px] mx-auto w-full shrink-0">
                    {KEYPAD_KEYS.map((item) => (
                      <button
                        key={item.digit}
                        type="button"
                        onClick={() => handleDialKey(item.digit)}
                        className="keypad-btn h-[42px] sm:h-[48px] rounded-2xl bg-slate-900 hover:bg-slate-800 border border-slate-800/90 flex flex-col items-center justify-center touch-manipulation"
                      >
                        <span className="font-mono-num text-lg sm:text-xl font-semibold text-white leading-none">
                          {item.digit}
                        </span>
                        {item.letters && (
                          <span className="text-[8px] sm:text-[9px] text-slate-400 tracking-widest mt-0.5">
                            {item.letters}
                          </span>
                        )}
                      </button>
                    ))}
                  </div>

                  {/* Call & Backspace Action Row */}
                  <div className="mt-1.5 pb-0.5 grid grid-cols-3 items-center max-w-[270px] mx-auto w-full shrink-0">
                    <div className="flex justify-center">
                      <button
                        type="button"
                        onClick={() => onStartCall(ECHO_TEST_NUMBER)}
                        className="h-10 px-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-[10px] font-medium text-slate-300 whitespace-nowrap"
                      >
                        اختبار صوت
                      </button>
                    </div>

                    <div className="flex justify-center">
                      <button
                        type="button"
                        onClick={() => onStartCall(dialInput)}
                        aria-label="إجراء مكالمة"
                        className="w-14 h-14 sm:w-15 sm:h-15 rounded-full bg-emerald-600 hover:bg-emerald-500 active:scale-95 transition-all flex items-center justify-center shadow-lg shadow-emerald-950/60 touch-manipulation"
                      >
                        <Phone className="w-6 h-6 text-white" />
                      </button>
                    </div>

                    <div className="flex justify-center">
                      <button
                        type="button"
                        onClick={handleBackspace}
                        disabled={!dialInput}
                        aria-label="مسح رقم"
                        className="w-11 h-11 rounded-full hover:bg-slate-900 disabled:opacity-30 flex items-center justify-center text-slate-300 transition-colors touch-manipulation"
                      >
                        <Delete className="w-5 h-5" />
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* WhatsApp-Style Messages Tab inside Phone */}
              {phoneTab === 'messages' && (
                <ChatMessengerView
                  myNormalized={account?.normalized}
                  blockedNumbers={account?.blockedNumbers || []}
                  contacts={contacts}
                  messages={chatMessages}
                  activePeer={activeChatPeer}
                  unreadByPeer={unreadByPeer}
                  typingPeers={typingPeers}
                  onSelectPeer={onSelectChatPeer}
                  onMarkThreadRead={onMarkThreadRead}
                  onSendChatMessage={onSendChatMessage}
                  onReactToMessage={onReactToMessage}
                  onDeleteForMe={onDeleteForMe}
                  onDeleteForEveryone={onDeleteForEveryone}
                  onTyping={onTyping}
                  onToggleBlockNumber={onToggleBlockNumber}
                  onCallPeer={(target) => {
                    onDialInputChange(target);
                    onStartCall(target);
                  }}
                />
              )}

              {/* Favorites & Saved Numbers Tab inside Phone */}
              {phoneTab === 'favorites' && (
                <div className="flex-1 overflow-y-auto px-4 py-4 space-y-2.5">
                  <div className="flex items-center justify-between px-1 mb-1">
                    <h4 className="text-xs font-semibold text-slate-400">
                      الأرقام المحفوظة والمفضلة
                    </h4>
                    <button
                      type="button"
                      onClick={() => openSaveDialog(dialInput, '')}
                      className="h-7 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold inline-flex items-center gap-1"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>إضافة</span>
                    </button>
                  </div>

                  {sortedContacts.length === 0 ? (
                    <div className="text-center py-12 px-4 text-xs text-slate-500 leading-relaxed">
                      لم تحفظ أي أرقام بعد. اكتب رقماً في لوحة المفاتيح واضغط «حفظ» أو أضفه من هنا.
                    </div>
                  ) : (
                    sortedContacts.map((item) => {
                      const c = getCountryByCode(item.countryCode);
                      return (
                        <div
                          key={item.id}
                          className="p-3 rounded-2xl bg-slate-900 border border-slate-800 flex items-center justify-between gap-2"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              onDialInputChange(item.normalized);
                              onStartCall(item.normalized);
                            }}
                            className="flex-1 min-w-0 text-right"
                          >
                            <div className="text-sm font-semibold text-white truncate flex items-center gap-1.5">
                              {c && <span>{c.flag}</span>}
                              <span className="truncate">{item.name}</span>
                            </div>
                            <div dir="ltr" className="font-mono-num text-xs text-slate-400 text-left">
                              {item.formatted}
                            </div>
                          </button>

                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => openChatWithPeer(item.normalized)}
                              aria-label="مراسلة"
                              className="w-8 h-8 rounded-full bg-slate-800 hover:bg-slate-700 text-sky-400 flex items-center justify-center"
                            >
                              <MessageCircle className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void onToggleFavorite(item)}
                              aria-label="تبديل المفضلة"
                              className="w-8 h-8 rounded-lg hover:bg-slate-800 flex items-center justify-center"
                            >
                              <Star
                                className={`w-4 h-4 ${
                                  item.isFavorite
                                    ? 'fill-amber-400 text-amber-400'
                                    : 'text-slate-500'
                                }`}
                              />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                onDialInputChange(item.normalized);
                                onStartCall(item.normalized);
                              }}
                              aria-label="اتصال"
                              className="w-8 h-8 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white flex items-center justify-center"
                            >
                              <Phone className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => void onDeleteContact(item.id)}
                              aria-label="حذف"
                              className="w-8 h-8 rounded-lg hover:bg-slate-800 text-slate-500 hover:text-rose-400 flex items-center justify-center"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              )}

              {/* My Link & QR Share Tab inside Phone */}
              {phoneTab === 'share' && (
                <div className="flex-1 overflow-y-auto px-4 py-3.5 space-y-3">
                  {account ? (
                    <>
                      <div className="p-3 rounded-2xl bg-slate-900 border border-slate-800 flex items-center gap-3">
                        <div className="w-12 h-12 rounded-full bg-slate-800 border border-slate-700 overflow-hidden flex items-center justify-center shrink-0">
                          {account.avatarUrl ? (
                            <img
                              src={account.avatarUrl}
                              alt={account.displayName}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <User className="w-6 h-6 text-slate-400" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-bold text-white truncate flex items-center gap-1">
                            <span className="truncate">{account.displayName}</span>
                            {account.isGolden && (
                              <Crown className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                            )}
                          </div>
                          <div
                            dir="ltr"
                            className="font-mono-num text-xs font-semibold text-emerald-400 text-left truncate mt-0.5"
                          >
                            {account.formatted}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleCopyShareField('number')}
                          title="نسخ رقمي"
                          className="h-8 px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] font-semibold text-white inline-flex items-center gap-1 shrink-0"
                        >
                          {copiedField === 'number' ? (
                            <>
                              <Check className="w-3.5 h-3.5 text-emerald-400" />
                              <span className="text-emerald-300">تم</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3.5 h-3.5 text-slate-300" />
                              <span>نسخ</span>
                            </>
                          )}
                        </button>
                      </div>

                      <div className="p-3.5 rounded-2xl bg-slate-900 border border-slate-800 flex flex-col items-center text-center space-y-2.5">
                        <QrCodeCard value={myPublicLink} size={136} className="shadow-md" />

                        <div className="w-full">
                          <p className="text-[11px] text-slate-400 mb-1">
                            امسح الكود أو أرسل الرابط للاتصال بك مباشرة
                          </p>
                          <div
                            dir="ltr"
                            className="px-2.5 py-1.5 rounded-lg bg-slate-950 border border-slate-800 font-mono-num text-[10px] text-emerald-300 truncate select-all"
                          >
                            {myPublicLink}
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-2 w-full">
                          <button
                            type="button"
                            onClick={() => void handleCopyShareField('link')}
                            className="h-9 px-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-white text-[11px] font-semibold inline-flex items-center justify-center gap-1.5"
                          >
                            {copiedField === 'link' ? (
                              <>
                                <Check className="w-3.5 h-3.5 text-emerald-400" />
                                <span className="text-emerald-300">تم النسخ</span>
                              </>
                            ) : (
                              <>
                                <Link2 className="w-3.5 h-3.5 text-emerald-400" />
                                <span>نسخ الرابط</span>
                              </>
                            )}
                          </button>

                          <button
                            type="button"
                            onClick={() => void handleNativeShareLink()}
                            className="h-9 px-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold inline-flex items-center justify-center gap-1.5"
                          >
                            <Share2 className="w-3.5 h-3.5" />
                            <span>مشاركة الرابط</span>
                          </button>
                        </div>
                      </div>

                      {account.isGolden && (
                        <div className="p-3 rounded-2xl bg-slate-900 border border-amber-500/35 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-bold text-amber-300 inline-flex items-center gap-1">
                              <Crown className="w-3.5 h-3.5 text-amber-400" />
                              <span>أرقام الذهبية الإضافية ({bonusLines.length}/3)</span>
                            </span>
                            {isGoldenActive && bonusLines.length < 3 && onOpenAddGoldenBonus && (
                              <button
                                type="button"
                                onClick={onOpenAddGoldenBonus}
                                className="h-7 px-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-[10px] font-extrabold inline-flex items-center gap-1"
                              >
                                <Plus className="w-3 h-3" />
                                <span>حجز رقم مجاني</span>
                              </button>
                            )}
                          </div>

                          {bonusLines.length === 0 ? (
                            <p className="text-[10px] text-slate-400 leading-relaxed">
                              يمكنك حجز حتى 3 أرقام مجانية إضافية تنتهي وتتجدد مع عضويتك الذهبية بدون تغيير أو حذف.
                            </p>
                          ) : (
                            <div className="space-y-1.5">
                              {bonusLines.map((ex) => (
                                <div
                                  key={ex.normalized}
                                  className="px-2.5 py-1.5 rounded-xl bg-slate-950 border border-slate-800 flex items-center justify-between gap-2"
                                >
                                  <span dir="ltr" className="font-mono-num text-[11px] font-bold text-amber-200 truncate">
                                    {ex.formatted}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      void navigator.clipboard.writeText(ex.formatted).catch(() => {});
                                    }}
                                    className="h-6 px-2 rounded bg-slate-800 hover:bg-slate-700 text-[10px] text-slate-200 font-semibold shrink-0"
                                  >
                                    نسخ
                                  </button>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}

                      <button
                        type="button"
                        onClick={onOpenReserveNumber}
                        className="w-full h-9 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-800 text-[11px] font-semibold text-slate-300 hover:text-white transition-colors"
                      >
                        تعديل الصورة والاسم أو الأرقام الـ 4 السرية
                      </button>
                    </>
                  ) : (
                    <div className="my-4 p-5 rounded-2xl bg-slate-900 border border-slate-800 text-center space-y-3">
                      <div className="w-12 h-12 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center mx-auto">
                        <QrCode className="w-6 h-6 text-emerald-400" />
                      </div>
                      <h4 className="text-sm font-bold text-white">
                        أنشئ رابطك ورمز QR الخاص بك
                      </h4>
                      <p className="text-xs text-slate-400 leading-relaxed">
                        يمكنك الاتصال بأي رابط فوراً بدون رقم. وإذا أردت رابطاً ورمز QR ليستقبلك أصدقاؤك، احجز رقمك بـ 4 أرقام سرية.
                      </p>
                      <button
                        type="button"
                        onClick={onOpenReserveNumber}
                        className="w-full h-10 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition-colors"
                      >
                        احجز رقمك واحصل على QR الآن
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Recents Tab inside Phone */}
              {phoneTab === 'recents' && (
                <div className="flex-1 overflow-y-auto px-4 py-4 space-y-2">
                  <h4 className="text-xs font-semibold text-slate-400 px-1 mb-2">
                    أحدث المكالمات
                  </h4>
                  {history.length === 0 ? (
                    <div className="text-center py-12 text-xs text-slate-500">
                      لا توجد مكالمات مسجلة بعد.
                    </div>
                  ) : (
                    history.map((item) => (
                      <div
                        key={item.id}
                        className="p-3 rounded-2xl bg-slate-900 border border-slate-800 flex items-center justify-between gap-2"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            onDialInputChange(item.peerNormalized);
                            setPhoneTab('keypad');
                          }}
                          className="flex items-center gap-2.5 min-w-0 flex-1 text-right"
                        >
                          {item.status === 'missed' || item.status === 'declined' ? (
                            <PhoneMissed className="w-4 h-4 text-rose-400 shrink-0" />
                          ) : item.direction === 'incoming' ? (
                            <PhoneIncoming className="w-4 h-4 text-emerald-400 shrink-0" />
                          ) : (
                            <PhoneOutgoing className="w-4 h-4 text-sky-400 shrink-0" />
                          )}
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-white truncate">
                              {item.peerName}
                            </div>
                            <div dir="ltr" className="font-mono-num text-[11px] text-slate-400 text-left">
                              {item.peerFormatted}
                            </div>
                          </div>
                        </button>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {item.peerNormalized !== ECHO_TEST_NUMBER && (
                            <>
                              <button
                                type="button"
                                onClick={() => openChatWithPeer(item.peerNormalized)}
                                aria-label="مراسلة"
                                className="w-7 h-7 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-sky-400 flex items-center justify-center"
                              >
                                <MessageCircle className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => openSaveDialog(item.peerNormalized, item.peerName)}
                                aria-label="حفظ الرقم"
                                className="w-7 h-7 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-emerald-400 flex items-center justify-center"
                              >
                                <BookmarkPlus className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                          <span className="font-mono-num text-[11px] text-slate-400">
                            {item.durationSeconds > 0
                              ? formatDuration(item.durationSeconds)
                              : '—'}
                          </span>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}

              {/* Bottom Mobile Navigation Tabs (5 Tabs including رسائل) */}
              <div className="grid grid-cols-5 border-t border-slate-800 bg-slate-950/95 px-1 py-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setPhoneTab('keypad')}
                  className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 rounded-xl transition-colors ${
                    phoneTab === 'keypad'
                      ? 'text-emerald-400'
                      : 'text-slate-500 hover:text-slate-300'
                  }`}
                >
                  <Grid className="w-4 h-4" />
                  <span className="text-[10px] font-semibold">المفاتيح</span>
                </button>

                <button
                  type="button"
                  onClick={() => setPhoneTab('messages')}
                  className={`relative min-h-[44px] flex flex-col items-center justify-center gap-0.5 rounded-xl transition-colors ${
                    phoneTab === 'messages'
                      ? 'text-emerald-400'
                      : 'text-slate-500 hover:text-slate-300'
                  }`}
                >
                  <div className="relative">
                    <MessageCircle className="w-4 h-4" />
                    {totalUnreadCount > 0 && (
                      <span className="absolute -top-1.5 -left-2 min-w-[15px] h-[15px] px-1 rounded-full bg-rose-500 text-white text-[9px] font-bold flex items-center justify-center">
                        {totalUnreadCount}
                      </span>
                    )}
                  </div>
                  <span className="text-[10px] font-semibold">رسائل</span>
                </button>

                <button
                  type="button"
                  onClick={() => setPhoneTab('favorites')}
                  className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 rounded-xl transition-colors ${
                    phoneTab === 'favorites'
                      ? 'text-emerald-400'
                      : 'text-slate-500 hover:text-slate-300'
                  }`}
                >
                  <Star className="w-4 h-4" />
                  <span className="text-[10px] font-semibold">
                    المفضلة
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setPhoneTab('share')}
                  className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 rounded-xl transition-colors ${
                    phoneTab === 'share'
                      ? 'text-emerald-400'
                      : 'text-slate-500 hover:text-slate-300'
                  }`}
                >
                  <QrCode className="w-4 h-4" />
                  <span className="text-[10px] font-semibold">
                    رابطي
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setPhoneTab('recents')}
                  className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 rounded-xl transition-colors ${
                    phoneTab === 'recents'
                      ? 'text-emerald-400'
                      : 'text-slate-500 hover:text-slate-300'
                  }`}
                >
                  <Clock className="w-4 h-4" />
                  <span className="text-[10px] font-semibold">السجل</span>
                </button>
              </div>
            </div>
          )}

          {/* Bottom Home Gesture Indicator */}
          <div className="py-1.5 flex justify-center bg-slate-950 shrink-0">
            <div className="w-28 h-1 rounded-full bg-slate-700" />
          </div>
        </div>
      </div>
    </div>
  );
}
