export interface CountryInfo {
  code: string;
  nameAr: string;
  nameEn: string;
  dialCode: string;
  dialDigits: string;
  flag: string;
  mobilePrefixes: string[];
  subscriberLength: number;
  groups: number[];
}

export type VipTier = 'royal' | 'sequential' | 'mirror' | 'custom';
export type LineTier = 'free_trial' | 'golden' | 'pending_payment';
export type HoldKind = 'none' | 'trial_grace' | 'pending_payment' | 'replaced_hold' | 'golden_bonus';

export interface ExtraLineRecord {
  normalized: string;
  formatted: string;
  countryCode: string;
  dialCode: string;
  createdAtMs: number;
  verifyHash?: string;
}

export interface GoldenAnalysis {
  isGolden: boolean;
  reasonLabel: string;
  priceUsd: number;
}

export interface VipNumberOption {
  normalized: string;
  subscriberDigits: string;
  formatted: string;
  countryCode: string;
  dialCode: string;
  tier: VipTier;
  tierLabel: string;
  isGolden?: boolean;
  goldenReason?: string;
  priceUsd?: number;
}

export type AwayGreetingMode = 'none' | 'tts' | 'recorded';

export interface AwayGreetingConfig {
  mode: AwayGreetingMode;
  text: string;
  audioDataUrl?: string;
}

export interface UserLineAccount {
  normalized: string;
  formatted: string;
  countryCode: string;
  dialCode: string;
  displayName: string;
  avatarUrl?: string;
  ownerUid?: string;
  authMode?: 'google' | 'pin';
  isGuest?: boolean;
  isCallerOnly?: boolean;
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
  banned?: boolean;
  rejectAllCalls?: boolean;
  awayGreeting?: AwayGreetingConfig;
  blockedNumbers?: string[];
  extraLines?: ExtraLineRecord[];
  createdAt: string;
}

export interface DirectoryEntry {
  normalized: string;
  formatted: string;
  countryCode: string;
  dialCode: string;
  displayName: string;
  isGolden?: boolean;
  online: boolean;
}

export interface SavedContact {
  id: string;
  normalized: string;
  formatted: string;
  name: string;
  countryCode: string;
  isFavorite: boolean;
  isBlocked?: boolean;
  updatedAt: number;
}

export type CallPhase =
  | 'idle'
  | 'dialing'
  | 'ringing_out'
  | 'incoming'
  | 'connected'
  | 'ended';

export interface ActiveCallInfo {
  callId: string;
  direction: 'outgoing' | 'incoming';
  peerNormalized: string;
  peerFormatted: string;
  peerName: string;
  peerCountryCode: string;
  calledNormalized?: string;
  calledFormatted?: string;
  isEchoTest?: boolean;
  startedAt?: number;
  endReason?: string;
  finalDurationSeconds?: number;
}

export interface CallHistoryEntry {
  id: string;
  direction: 'outgoing' | 'incoming';
  peerNormalized: string;
  peerFormatted: string;
  peerName: string;
  peerCountryCode: string;
  status: 'answered' | 'missed' | 'declined' | 'unavailable';
  durationSeconds: number;
  timestamp: number;
}

export interface ChatReplyRef {
  id: string;
  senderName: string;
  previewText: string;
}

export interface ChatMessage {
  id: string;
  peerNormalized: string;
  peerName: string;
  peerFormatted: string;
  senderNormalized: string;
  senderName: string;
  kind: 'text' | 'image' | 'audio' | 'link' | 'voicemail';
  text?: string;
  mediaDataUrl?: string;
  audioDurationSec?: number;
  linkUrl?: string;
  replyTo?: ChatReplyRef;
  reactions: Record<string, string>; // key: reactorNormalized, value: emoji
  deletedForAll?: boolean;
  deletedForSelf?: boolean;
  createdAt: number;
  isOutgoing: boolean;
}

export interface ChatThreadSummary {
  peerNormalized: string;
  peerName: string;
  peerFormatted: string;
  lastMessageText: string;
  lastTimestamp: number;
  unreadCount: number;
}

export interface AwayPromptPayload {
  peerNormalized: string;
  peerFormatted: string;
  peerName: string;
  peerCountryCode: string;
  reasonLabel: string;
  greetingMode: AwayGreetingMode;
  greetingText: string;
  greetingAudioDataUrl?: string;
}

export type PaymentMethodId = 'instapay' | 'wallet' | 'usdt' | 'bank';

export interface PaymentMethodsConfig {
  goldenPriceUsd: number;
  instapay: string;
  wallet: string;
  usdt: string;
  bank: string;
  notes?: string;
  updatedAt?: string;
}

export interface GoldenUpgradeRequest {
  id: string;
  normalized: string;
  formatted: string;
  displayName: string;
  accountType: 'google' | 'pin';
  accountId: string;
  paymentMethod: PaymentMethodId;
  paymentRef: string;
  amountUsd: number;
  status: 'pending' | 'approved' | 'rejected';
  expiresAt?: string;
  replacesNormalized?: string;
  pendingCountryCode?: string;
  pendingDialCode?: string;
  pendingPinLookupProof?: string;
  pendingPinLockProof?: string;
  pendingPinVerifyHash?: string;
  createdAt: number;
  updatedAt: number;
}

export interface AdminMemberRecord {
  id: string;
  collectionType: 'users' | 'pinAccounts';
  normalized: string;
  formatted: string;
  countryCode: string;
  displayName: string;
  isGolden: boolean;
  goldenExpiresAt?: string;
  lineTier?: LineTier;
  trialExpiresAtMs?: number;
  graceUntilMs?: number;
  pendingHoldExpiresAtMs?: number;
  purged?: boolean;
  pendingNormalized?: string;
  pendingFormatted?: string;
  banned: boolean;
  active: boolean;
  extraLines?: ExtraLineRecord[];
  createdAtMs: number;
}
