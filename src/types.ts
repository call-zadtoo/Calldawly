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

export interface VipNumberOption {
  normalized: string;
  subscriberDigits: string;
  formatted: string;
  countryCode: string;
  dialCode: string;
  tier: VipTier;
  tierLabel: string;
}

export interface UserLineAccount {
  normalized: string;
  formatted: string;
  countryCode: string;
  dialCode: string;
  displayName: string;
  hasPin: boolean;
  createdAt: string;
}

export interface DirectoryEntry {
  normalized: string;
  formatted: string;
  countryCode: string;
  dialCode: string;
  displayName: string;
  online: boolean;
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
  isEchoTest?: boolean;
  startedAt?: number;
  endReason?: string;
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
