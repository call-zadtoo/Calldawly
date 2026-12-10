import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import type { IncomingMessage } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import dotenv from 'dotenv';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import { WebSocket, WebSocketServer } from 'ws';
import {
  COUNTRIES,
  ECHO_TEST_NUMBER,
  formatInternationalNumber,
  generateSplitNumbersForCountry,
  generateVipNumbersForCountry,
  getCountryByCode,
  normalizePhoneDigits,
} from './src/data/countries.ts';
import type { AwayGreetingConfig, LineTier } from './src/types.ts';

dotenv.config();

const ADMIN_EMAIL = 'thrayanabil2026@gmail.com';

interface FirebaseConfigFile {
  projectId: string;
  firestoreDatabaseId: string;
}

interface TicketSessionMeta {
  normalized: string;
  extraNormalized?: string[];
  formatted: string;
  countryCode: string;
  dialCode: string;
  displayName: string;
  uid: string;
  isCallerOnly?: boolean;
  isGolden?: boolean;
  exp: number;
}

interface OnlineClient {
  ws: WebSocket;
  normalized: string;
  extraNormalized: string[];
  formatted: string;
  countryCode: string;
  dialCode: string;
  displayName: string;
  isCallerOnly?: boolean;
  isGolden?: boolean;
  rejectAllCalls: boolean;
  awayGreeting: AwayGreetingConfig;
  blockedNumbers: Set<string>;
  inCallWith: string | null;
  callId: string | null;
  activeAliasForCall: string | null;
}

interface QueuedRelayEvent {
  id: string;
  payload: string;
  createdAt: number;
}

const firebaseConfigPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
const firebaseConfig = JSON.parse(
  fs.readFileSync(firebaseConfigPath, 'utf-8')
) as FirebaseConfigFile;

function resolveSigningSecret(): string {
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16) {
    return process.env.SESSION_SECRET;
  }
  const secretFile = path.join(
    os.tmpdir(),
    `zadtoo-ws-secret-${firebaseConfig.projectId || 'local'}.key`
  );
  try {
    if (fs.existsSync(secretFile)) {
      const existing = fs.readFileSync(secretFile, 'utf-8').trim();
      if (/^[a-f0-9]{64}$/.test(existing)) {
        return existing;
      }
    }
    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(secretFile, generated, { encoding: 'utf-8', mode: 0o600 });
    return generated;
  } catch {
    return crypto.randomBytes(32).toString('hex');
  }
}

const PORT = Number(process.env.PORT) || 3000;
const SIGNING_SECRET = resolveSigningSecret();

let cachedCerts: Record<string, string> = {};
let certsExpiresAt = 0;

async function getFirebasePublicCerts(): Promise<Record<string, string>> {
  if (Date.now() < certsExpiresAt && Object.keys(cachedCerts).length > 0) {
    return cachedCerts;
  }
  const resp = await fetch(
    'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com'
  );
  if (!resp.ok) {
    throw new Error('Failed to fetch Firebase public certificates');
  }
  const cacheControl = resp.headers.get('cache-control') || '';
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/);
  const maxAgeSec = maxAgeMatch ? Number(maxAgeMatch[1]) : 3600;
  cachedCerts = (await resp.json()) as Record<string, string>;
  certsExpiresAt = Date.now() + maxAgeSec * 1000;
  return cachedCerts;
}

function base64UrlDecode(input: string): Buffer {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const pad = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4));
  return Buffer.from(normalized + pad, 'base64');
}

async function verifyFirebaseIdToken(
  idToken: string
): Promise<{ uid: string; email?: string; emailVerified?: boolean }> {
  const parts = idToken.split('.');
  if (parts.length !== 3) {
    throw new Error('Invalid token format');
  }
  const [headerB64, payloadB64, sigB64] = parts;
  const header = JSON.parse(base64UrlDecode(headerB64).toString('utf-8')) as {
    alg?: string;
    kid?: string;
  };
  const payload = JSON.parse(base64UrlDecode(payloadB64).toString('utf-8')) as {
    aud?: string;
    iss?: string;
    sub?: string;
    email?: string;
    email_verified?: boolean;
    exp?: number;
    iat?: number;
  };

  if (header.alg !== 'RS256' || !header.kid) {
    throw new Error('Unsupported token algorithm');
  }

  const certs = await getFirebasePublicCerts();
  const cert = certs[header.kid];
  if (!cert) {
    throw new Error('Unknown signing key');
  }

  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const signature = base64UrlDecode(sigB64);
  if (!verifier.verify(cert, signature)) {
    throw new Error('Invalid token signature');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const expectedIssuer = `https://securetoken.google.com/${firebaseConfig.projectId}`;
  if (
    payload.aud !== firebaseConfig.projectId ||
    payload.iss !== expectedIssuer ||
    typeof payload.sub !== 'string' ||
    !payload.sub ||
    typeof payload.exp !== 'number' ||
    payload.exp <= nowSec
  ) {
    throw new Error('Token claims validation failed');
  }

  return {
    uid: payload.sub,
    email: typeof payload.email === 'string' ? payload.email : undefined,
    emailVerified: Boolean(payload.email_verified),
  };
}

async function verifyLineOwnershipInFirestore(
  idToken: string,
  uid: string,
  normalized: string
): Promise<boolean> {
  const dbId = encodeURIComponent(firebaseConfig.firestoreDatabaseId);
  const projId = encodeURIComponent(firebaseConfig.projectId);
  const docId = encodeURIComponent(normalized);
  const url = `https://firestore.googleapis.com/v1/projects/${projId}/databases/${dbId}/documents/lineLocks/${docId}`;

  const resp = await fetch(url, {
    headers: {
      Authorization: `Bearer ${idToken}`,
    },
  });
  if (!resp.ok) {
    return false;
  }
  const data = (await resp.json()) as {
    fields?: { ownerUid?: { stringValue?: string } };
  };
  return data.fields?.ownerUid?.stringValue === uid;
}

interface LinePublicMetaRecord {
  displayName: string;
  isGolden: boolean;
  banned: boolean;
  rejectAllCalls: boolean;
  awayGreeting: AwayGreetingConfig;
}

async function fetchLinePublicMeta(normalized: string): Promise<LinePublicMetaRecord | null> {
  if (!/^[0-9]{7,16}$/.test(normalized)) return null;
  const dbId = encodeURIComponent(firebaseConfig.firestoreDatabaseId);
  const projId = encodeURIComponent(firebaseConfig.projectId);
  const docId = encodeURIComponent(normalized);
  const url = `https://firestore.googleapis.com/v1/projects/${projId}/databases/${dbId}/documents/linePublicMeta/${docId}`;
  try {
    const resp = await fetch(url);
    if (!resp.ok) return null;
    const data = (await resp.json()) as {
      fields?: {
        displayName?: { stringValue?: string };
        isGolden?: { booleanValue?: boolean };
        banned?: { booleanValue?: boolean };
        rejectAllCalls?: { booleanValue?: boolean };
        awayGreetingMode?: { stringValue?: string };
        awayGreetingText?: { stringValue?: string };
        awayGreetingAudio?: { stringValue?: string };
      };
    };
    const f = data.fields;
    if (!f) return null;
    const rawMode = f.awayGreetingMode?.stringValue;
    const mode: AwayGreetingConfig['mode'] =
      rawMode === 'tts' || rawMode === 'recorded' ? rawMode : 'none';
    return {
      displayName: (f.displayName?.stringValue || formatInternationalNumber(normalized)).slice(0, 32),
      isGolden: Boolean(f.isGolden?.booleanValue),
      banned: Boolean(f.banned?.booleanValue),
      rejectAllCalls: Boolean(f.rejectAllCalls?.booleanValue),
      awayGreeting: {
        mode,
        text: (f.awayGreetingText?.stringValue || '').slice(0, 240),
        audioDataUrl: f.awayGreetingAudio?.stringValue || undefined,
      },
    };
  } catch {
    return null;
  }
}

async function fetchLineDirectoryStatus(
  normalized: string
): Promise<'active' | 'inactive' | 'missing'> {
  if (!/^[0-9]{7,16}$/.test(normalized)) return 'missing';
  const dbId = encodeURIComponent(firebaseConfig.firestoreDatabaseId);
  const projId = encodeURIComponent(firebaseConfig.projectId);
  const docId = encodeURIComponent(normalized);
  const url = `https://firestore.googleapis.com/v1/projects/${projId}/databases/${dbId}/documents/lineDirectory/${docId}`;
  try {
    const resp = await fetch(url);
    if (!resp.ok) return 'missing';
    const data = (await resp.json()) as {
      fields?: {
        active?: { booleanValue?: boolean };
        holdUntilMs?: { integerValue?: string };
      };
    };
    if (!data.fields) return 'missing';
    const holdUntil = Number(data.fields.holdUntilMs?.integerValue || '0');
    if (holdUntil > 0 && Date.now() > holdUntil) return 'inactive';
    return data.fields.active?.booleanValue === true ? 'active' : 'inactive';
  } catch {
    return 'missing';
  }
}

interface ServerExtraLineRecord {
  normalized: string;
  formatted: string;
  countryCode: string;
  dialCode: string;
  createdAtMs: number;
  verifyHash?: string;
}

function isGoldenStillActive(isGolden?: boolean, goldenExpiresAt?: string): boolean {
  if (!isGolden) return false;
  const trimmed = (goldenExpiresAt || '').trim();
  if (!trimmed) return true;
  const expiryMs = /^\d{4}-\d{2}-\d{2}$/.test(trimmed)
    ? Date.parse(`${trimmed}T23:59:59.999Z`)
    : Date.parse(trimmed);
  return !Number.isFinite(expiryMs) || Date.now() <= expiryMs;
}

interface FirestoreExtraLineArrayField {
  arrayValue?: {
    values?: Array<{
      mapValue?: {
        fields?: {
          normalized?: { stringValue?: string };
          formatted?: { stringValue?: string };
          countryCode?: { stringValue?: string };
          dialCode?: { stringValue?: string };
          createdAtMs?: { integerValue?: string };
          verifyHash?: { stringValue?: string };
        };
      };
    }>;
  };
}

function parseExtraLinesFromFirestore(
  field?: FirestoreExtraLineArrayField
): ServerExtraLineRecord[] {
  const values = field?.arrayValue?.values || [];
  const result: ServerExtraLineRecord[] = [];
  for (const item of values) {
    const mf = item.mapValue?.fields;
    const norm = normalizePhoneDigits(mf?.normalized?.stringValue || '');
    if (!norm || result.some((r) => r.normalized === norm)) continue;
    const vh = mf?.verifyHash?.stringValue;
    result.push({
      normalized: norm,
      formatted: (mf?.formatted?.stringValue || formatInternationalNumber(norm)).slice(0, 32),
      countryCode: (mf?.countryCode?.stringValue || 'PS').slice(0, 6),
      dialCode: (mf?.dialCode?.stringValue || '+970').slice(0, 6),
      createdAtMs: Number(mf?.createdAtMs?.integerValue || '0'),
      verifyHash: vh && /^[a-f0-9]{64}$/.test(vh) ? vh : undefined,
    });
  }
  return result.slice(0, 3);
}

interface GoogleUserLifecycle {
  isGolden: boolean;
  goldenExpiresAt?: string;
  lineTier?: LineTier;
  trialExpiresAtMs: number;
  graceUntilMs: number;
  pendingHoldExpiresAtMs: number;
  purged: boolean;
  banned: boolean;
  extraLines: ServerExtraLineRecord[];
}

async function fetchGoogleUserLifecycle(
  idToken: string,
  uid: string
): Promise<GoogleUserLifecycle | null> {
  const dbId = encodeURIComponent(firebaseConfig.firestoreDatabaseId);
  const projId = encodeURIComponent(firebaseConfig.projectId);
  const docId = encodeURIComponent(uid);
  const url = `https://firestore.googleapis.com/v1/projects/${projId}/databases/${dbId}/documents/users/${docId}`;
  try {
    const resp = await fetch(url, {
      headers: { Authorization: `Bearer ${idToken}` },
    });
    if (!resp.ok) return null;
    const data = (await resp.json()) as {
      fields?: {
        isGolden?: { booleanValue?: boolean };
        goldenExpiresAt?: { stringValue?: string };
        lineTier?: { stringValue?: string };
        trialExpiresAtMs?: { integerValue?: string };
        graceUntilMs?: { integerValue?: string };
        pendingHoldExpiresAtMs?: { integerValue?: string };
        purged?: { booleanValue?: boolean };
        banned?: { booleanValue?: boolean };
        extraLines?: FirestoreExtraLineArrayField;
      };
    };
    const f = data.fields;
    if (!f) return null;
    const tierRaw = f.lineTier?.stringValue;
    const lineTier: LineTier | undefined =
      tierRaw === 'free_trial' || tierRaw === 'golden' || tierRaw === 'pending_payment'
        ? tierRaw
        : undefined;
    return {
      isGolden: Boolean(f.isGolden?.booleanValue),
      goldenExpiresAt: f.goldenExpiresAt?.stringValue || undefined,
      lineTier,
      trialExpiresAtMs: Number(f.trialExpiresAtMs?.integerValue || '0'),
      graceUntilMs: Number(f.graceUntilMs?.integerValue || '0'),
      pendingHoldExpiresAtMs: Number(f.pendingHoldExpiresAtMs?.integerValue || '0'),
      purged: Boolean(f.purged?.booleanValue),
      banned: Boolean(f.banned?.booleanValue),
      extraLines: parseExtraLinesFromFirestore(f.extraLines),
    };
  } catch {
    return null;
  }
}

const pinTicketRateMap = new Map<string, { count: number; resetAt: number }>();

function checkPinTicketRateLimit(ip: string): boolean {
  const now = Date.now();
  const entry = pinTicketRateMap.get(ip);
  if (!entry || now > entry.resetAt) {
    pinTicketRateMap.set(ip, { count: 1, resetAt: now + 10 * 60 * 1000 });
    return true;
  }
  if (entry.count >= 25) {
    return false;
  }
  entry.count += 1;
  return true;
}

async function verifyPinAccountInFirestore(
  accountId: string,
  enteredNormalized: string,
  lockProof: string
): Promise<{
  accountId: string;
  normalized: string;
  formatted: string;
  countryCode: string;
  dialCode: string;
  displayName: string;
  avatarUrl?: string;
  isGolden: boolean;
  goldenExpiresAt?: string;
  lineTier?: LineTier;
  trialExpiresAtMs: number;
  graceUntilMs: number;
  pendingHoldExpiresAtMs: number;
  hasUsedFreeTrial: boolean;
  purged: boolean;
  pendingNormalized?: string;
  pendingFormatted?: string;
  pendingCountryCode?: string;
  pendingDialCode?: string;
  pendingHoldUntilMs: number;
  banned: boolean;
  rejectAllCalls: boolean;
  awayGreeting: AwayGreetingConfig;
  blockedNumbers: string[];
  extraLines: ServerExtraLineRecord[];
  createdAt?: string;
} | null> {
  if (!/^pin_[a-f0-9]{32}$/.test(accountId) || !/^[a-f0-9]{64}$/.test(lockProof)) {
    return null;
  }
  const dbId = encodeURIComponent(firebaseConfig.firestoreDatabaseId);
  const projId = encodeURIComponent(firebaseConfig.projectId);
  const docId = encodeURIComponent(accountId);
  const url = `https://firestore.googleapis.com/v1/projects/${projId}/databases/${dbId}/documents/pinAccounts/${docId}`;

  const resp = await fetch(url);
  if (!resp.ok) {
    return null;
  }
  const data = (await resp.json()) as {
    fields?: {
      active?: { booleanValue?: boolean };
      banned?: { booleanValue?: boolean };
      isGolden?: { booleanValue?: boolean };
      goldenExpiresAt?: { stringValue?: string };
      lineTier?: { stringValue?: string };
      trialExpiresAtMs?: { integerValue?: string };
      graceUntilMs?: { integerValue?: string };
      pendingHoldExpiresAtMs?: { integerValue?: string };
      hasUsedFreeTrial?: { booleanValue?: boolean };
      purged?: { booleanValue?: boolean };
      pendingNormalized?: { stringValue?: string };
      pendingFormatted?: { stringValue?: string };
      pendingCountryCode?: { stringValue?: string };
      pendingDialCode?: { stringValue?: string };
      pendingHoldUntilMs?: { integerValue?: string };
      normalized?: { stringValue?: string };
      verifyHash?: { stringValue?: string };
      formatted?: { stringValue?: string };
      countryCode?: { stringValue?: string };
      dialCode?: { stringValue?: string };
      displayName?: { stringValue?: string };
      avatarUrl?: { stringValue?: string };
      rejectAllCalls?: { booleanValue?: boolean };
      awayGreetingMode?: { stringValue?: string };
      awayGreetingText?: { stringValue?: string };
      awayGreetingAudio?: { stringValue?: string };
      blockedNumbers?: { arrayValue?: { values?: { stringValue?: string }[] } };
      extraLines?: FirestoreExtraLineArrayField;
      createdAt?: { timestampValue?: string };
    };
  };

  const fields = data.fields;
  if (!fields || fields.active?.booleanValue !== true) {
    return null;
  }

  const primaryNormalized = normalizePhoneDigits(fields.normalized?.stringValue || '');
  const extraLines = parseExtraLinesFromFirestore(fields.extraLines);

  let targetVerifyHash = '';
  if (primaryNormalized && primaryNormalized === enteredNormalized) {
    targetVerifyHash = fields.verifyHash?.stringValue || '';
  } else {
    const matchedBonus = extraLines.find((e) => e.normalized === enteredNormalized);
    if (!matchedBonus) {
      return null;
    }
    targetVerifyHash = matchedBonus.verifyHash || '';
  }

  if (!/^[a-f0-9]{64}$/.test(targetVerifyHash)) {
    return null;
  }

  const computedVerifyHash = crypto
    .createHash('sha256')
    .update(`raneen-verify-v1:${lockProof}`)
    .digest('hex');

  const a = Buffer.from(targetVerifyHash, 'utf8');
  const b = Buffer.from(computedVerifyHash, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }

  const rawAwayMode = fields.awayGreetingMode?.stringValue;
  const awayMode: AwayGreetingConfig['mode'] =
    rawAwayMode === 'tts' || rawAwayMode === 'recorded' ? rawAwayMode : 'none';
  const blockedNumbers = (fields.blockedNumbers?.arrayValue?.values || [])
    .map((v) => v.stringValue || '')
    .filter(Boolean);

  const tierRaw = fields.lineTier?.stringValue;
  const lineTier: LineTier | undefined =
    tierRaw === 'free_trial' || tierRaw === 'golden' || tierRaw === 'pending_payment'
      ? tierRaw
      : undefined;
  const pendingHoldUntilMs = Number(fields.pendingHoldUntilMs?.integerValue || '0');
  const pendingStillValid = Boolean(
    fields.pendingNormalized?.stringValue &&
      (!pendingHoldUntilMs || Date.now() <= pendingHoldUntilMs)
  );

  return {
    accountId,
    normalized: primaryNormalized,
    formatted: (fields.formatted?.stringValue || `+${primaryNormalized}`).slice(0, 32),
    countryCode: (fields.countryCode?.stringValue || 'PS').slice(0, 6),
    dialCode: (fields.dialCode?.stringValue || '+970').slice(0, 6),
    displayName: (fields.displayName?.stringValue || 'مستخدم ZADTOO').slice(0, 32),
    avatarUrl: fields.avatarUrl?.stringValue || undefined,
    isGolden: Boolean(fields.isGolden?.booleanValue),
    goldenExpiresAt: fields.goldenExpiresAt?.stringValue || undefined,
    lineTier,
    trialExpiresAtMs: Number(fields.trialExpiresAtMs?.integerValue || '0'),
    graceUntilMs: Number(fields.graceUntilMs?.integerValue || '0'),
    pendingHoldExpiresAtMs: Number(fields.pendingHoldExpiresAtMs?.integerValue || '0'),
    hasUsedFreeTrial: Boolean(fields.hasUsedFreeTrial?.booleanValue),
    purged: Boolean(fields.purged?.booleanValue),
    pendingNormalized: pendingStillValid ? fields.pendingNormalized?.stringValue : undefined,
    pendingFormatted: pendingStillValid ? fields.pendingFormatted?.stringValue : undefined,
    pendingCountryCode: pendingStillValid ? fields.pendingCountryCode?.stringValue : undefined,
    pendingDialCode: pendingStillValid ? fields.pendingDialCode?.stringValue : undefined,
    pendingHoldUntilMs: pendingStillValid ? pendingHoldUntilMs : 0,
    banned: Boolean(fields.banned?.booleanValue),
    rejectAllCalls: Boolean(fields.rejectAllCalls?.booleanValue),
    awayGreeting: {
      mode: awayMode,
      text: (fields.awayGreetingText?.stringValue || '').slice(0, 240),
      audioDataUrl: fields.awayGreetingAudio?.stringValue || undefined,
    },
    blockedNumbers,
    extraLines,
    createdAt: fields.createdAt?.timestampValue || new Date().toISOString(),
  };
}

async function lookupPinLookupDoc(
  lookupProof: string
): Promise<{ accountId: string; normalized: string; active: boolean } | null> {
  if (!/^[a-f0-9]{64}$/.test(lookupProof)) return null;
  const dbId = encodeURIComponent(firebaseConfig.firestoreDatabaseId);
  const projId = encodeURIComponent(firebaseConfig.projectId);
  const docId = encodeURIComponent(lookupProof);
  const url = `https://firestore.googleapis.com/v1/projects/${projId}/databases/${dbId}/documents/pinLookup/${docId}`;
  try {
    const resp = await fetch(url);
    if (!resp.ok) return null;
    const data = (await resp.json()) as {
      fields?: {
        accountId?: { stringValue?: string };
        normalized?: { stringValue?: string };
        active?: { booleanValue?: boolean };
      };
    };
    const f = data.fields;
    if (!f || f.active?.booleanValue !== true || !f.accountId?.stringValue || !f.normalized?.stringValue) {
      return null;
    }
    return {
      accountId: f.accountId.stringValue,
      normalized: f.normalized.stringValue,
      active: true,
    };
  } catch {
    return null;
  }
}

function createSignedWsTicket(meta: Omit<TicketSessionMeta, 'exp'>): string {
  const full: TicketSessionMeta = {
    ...meta,
    exp: Date.now() + 24 * 60 * 60 * 1000,
  };
  const payloadB64 = Buffer.from(JSON.stringify(full), 'utf-8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', SIGNING_SECRET)
    .update(payloadB64)
    .digest('base64url');
  return `${payloadB64}.${sig}`;
}

function verifySignedWsTicket(ticket: string): TicketSessionMeta | null {
  const parts = ticket.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sig] = parts;
  if (!payloadB64 || !sig) return null;
  const expected = crypto
    .createHmac('sha256', SIGNING_SECRET)
    .update(payloadB64)
    .digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

  try {
    const parsed = JSON.parse(
      Buffer.from(payloadB64, 'base64url').toString('utf-8')
    ) as TicketSessionMeta;
    if (!parsed.normalized || !parsed.exp || Date.now() > parsed.exp) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function verifyCsrf(req: Request, res: Response, next: NextFunction): void {
  const xrw = req.get('x-requested-with');
  if (xrw === 'XMLHttpRequest') {
    next();
    return;
  }
  const origin = req.get('origin');
  const host = req.get('x-forwarded-host') || req.get('host');
  if (origin && host) {
    try {
      const originHost = new URL(origin).host;
      if (originHost === host) {
        next();
        return;
      }
    } catch {
      // fall through
    }
  }
  res.status(403).json({ error: 'طلب غير مصرح به.' });
}

function sanitizeHttpUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim().slice(0, 300);
  if (!trimmed) return undefined;
  try {
    const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return undefined;
    }
    return parsed.toString();
  } catch {
    return undefined;
  }
}

function sanitizeMediaDataUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string' || !raw) return undefined;
  if (raw.length > 260000) return undefined;
  if (
    /^data:image\/(jpeg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(raw) ||
    /^data:audio\/[a-zA-Z0-9.+-]+(;codecs=[a-zA-Z0-9.,_-]+)?;base64,[A-Za-z0-9+/=]+$/.test(raw)
  ) {
    return raw;
  }
  return undefined;
}

const onlineClients = new Map<string, OnlineClient>();
const lineAliases = new Map<string, string>();
const pendingRelayInbox = new Map<string, QueuedRelayEvent[]>();

function resolveOnlineClient(target: string): OnlineClient | undefined {
  const direct = onlineClients.get(target);
  if (direct) return direct;
  const primary = lineAliases.get(target);
  return primary ? onlineClients.get(primary) : undefined;
}

function registerClientAliases(client: OnlineClient): void {
  lineAliases.set(client.normalized, client.normalized);
  for (const extra of client.extraNormalized) {
    lineAliases.set(extra, client.normalized);
  }
}

function unregisterClientAliases(client: OnlineClient): void {
  if (lineAliases.get(client.normalized) === client.normalized) {
    lineAliases.delete(client.normalized);
  }
  for (const extra of client.extraNormalized) {
    if (lineAliases.get(extra) === client.normalized) {
      lineAliases.delete(extra);
    }
  }
}

function queueForOfflinePeer(peerNormalized: string, id: string, payloadObj: Record<string, unknown>): void {
  const list = pendingRelayInbox.get(peerNormalized) || [];
  if (list.some((item) => item.id === id)) return;
  const trimmed = list.slice(-79);
  trimmed.push({
    id,
    payload: JSON.stringify(payloadObj),
    createdAt: Date.now(),
  });
  pendingRelayInbox.set(peerNormalized, trimmed);
}

function getRegisteredOnlineCount(): number {
  let count = 0;
  for (const client of onlineClients.values()) {
    if (!client.isCallerOnly) count += 1;
  }
  return count;
}

// Privacy-preserving count broadcast ONLY — never exposes member phone numbers or profiles!
function broadcastOnlineCount(): void {
  const payload = JSON.stringify({
    type: 'presence:count',
    onlineCount: getRegisteredOnlineCount(),
  });
  for (const client of onlineClients.values()) {
    if (client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(payload);
    }
  }
}

function sanitizeAwayConfig(raw: unknown): AwayGreetingConfig {
  if (!raw || typeof raw !== 'object') {
    return { mode: 'none', text: '' };
  }
  const obj = raw as { mode?: unknown; text?: unknown; audioDataUrl?: unknown };
  const mode: AwayGreetingConfig['mode'] =
    obj.mode === 'tts' || obj.mode === 'recorded' ? obj.mode : 'none';
  const text = typeof obj.text === 'string' ? obj.text.trim().slice(0, 240) : '';
  const audioDataUrl = sanitizeMediaDataUrl(obj.audioDataUrl);
  return { mode, text, audioDataUrl };
}

async function startServer(): Promise<void> {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '512kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, onlineCount: getRegisteredOnlineCount() });
  });

  app.get('/api/numbers/available', async (req, res) => {
    const countryParam = typeof req.query.country === 'string' ? req.query.country : 'PS';
    const country = getCountryByCode(countryParam) || COUNTRIES[0];
    const taken = new Set([...onlineClients.keys(), ...lineAliases.keys()]);
    taken.add(ECHO_TEST_NUMBER);
    const { standardNumbers, royalNumbers } = generateSplitNumbersForCountry(country, taken, 9);

    const [stdStatuses, royalStatuses] = await Promise.all([
      Promise.all(standardNumbers.map((item) => fetchLineDirectoryStatus(item.normalized))),
      Promise.all(royalNumbers.map((item) => fetchLineDirectoryStatus(item.normalized))),
    ]);

    const availStandard = standardNumbers.filter((_, idx) => stdStatuses[idx] !== 'active');
    const availRoyal = royalNumbers.filter((_, idx) => royalStatuses[idx] !== 'active');

    res.json({
      country,
      standardNumbers: availStandard,
      royalNumbers: availRoyal,
      numbers: [...availStandard, ...availRoyal],
    });
  });

  // Verify whether current signed-in user has administrative privileges without exposing admin email in client bundle
  app.get('/api/admin/session', async (req, res) => {
    const authHeader = req.get('authorization') || '';
    const bearerMatch = authHeader.match(/^Bearer\s+(.+)$/i);
    if (!bearerMatch) {
      res.json({ isAdmin: false });
      return;
    }
    try {
      const tokenInfo = await verifyFirebaseIdToken(bearerMatch[1]);
      const isAdmin = Boolean(
        tokenInfo.email &&
          tokenInfo.email.toLowerCase() === ADMIN_EMAIL.toLowerCase() &&
          tokenInfo.emailVerified
      );
      res.json({ isAdmin });
    } catch {
      res.json({ isAdmin: false });
    }
  });

  // Admin kick / ban disconnect endpoint (strictly verified via Google/Firebase Admin token)
  app.post('/api/admin/disconnect-line', verifyCsrf, async (req, res) => {
    const authHeader = req.get('authorization') || '';
    const bearerMatch = authHeader.match(/^Bearer\s+(.+)$/i);
    if (!bearerMatch) {
      res.status(401).json({ error: 'مطلوب تسجيل الدخول بحساب الإدارة.' });
      return;
    }
    try {
      const tokenInfo = await verifyFirebaseIdToken(bearerMatch[1]);
      if (tokenInfo.email?.toLowerCase() !== ADMIN_EMAIL.toLowerCase() || !tokenInfo.emailVerified) {
        res.status(403).json({ error: 'غير مصرح.' });
        return;
      }
      const target = normalizePhoneDigits(
        typeof (req.body as { normalized?: unknown }).normalized === 'string'
          ? (req.body as { normalized: string }).normalized
          : ''
      );
      if (target) {
        const active = resolveOnlineClient(target);
        if (active) {
          if (active.ws.readyState === WebSocket.OPEN) {
            active.ws.close(4003, 'Line suspended by administrator');
          }
          unregisterClientAliases(active);
          onlineClients.delete(active.normalized);
          pendingRelayInbox.delete(active.normalized);
          for (const extra of active.extraNormalized) {
            pendingRelayInbox.delete(extra);
          }
        }
        pendingRelayInbox.delete(target);
      }
      res.json({ ok: true });
    } catch {
      res.status(401).json({ error: 'انتهت صلاحية الجلسة.' });
    }
  });

  // Mint WebSocket signaling ticket for verified Firebase user
  app.post('/api/ws-ticket', verifyCsrf, async (req, res) => {
    const authHeader = req.get('authorization') || '';
    const bearerMatch = authHeader.match(/^Bearer\s+(.+)$/i);
    if (!bearerMatch) {
      res.status(401).json({ error: 'يجب تسجيل الدخول بحساب Google أولاً.' });
      return;
    }

    const body = req.body as {
      normalized?: unknown;
      formatted?: unknown;
      countryCode?: unknown;
      dialCode?: unknown;
      displayName?: unknown;
    };

    const normalized = normalizePhoneDigits(
      typeof body.normalized === 'string' ? body.normalized : ''
    );
    const formatted =
      typeof body.formatted === 'string' ? body.formatted.slice(0, 32) : `+${normalized}`;
    const countryCode =
      typeof body.countryCode === 'string' ? body.countryCode.slice(0, 6) : 'PS';
    const dialCode =
      typeof body.dialCode === 'string' ? body.dialCode.slice(0, 6) : '+970';
    const displayName =
      typeof body.displayName === 'string' && body.displayName.trim()
        ? body.displayName.trim().slice(0, 32)
        : 'مستخدم ZADTOO';

    if (!normalized || normalized.length < 7 || normalized.length > 16) {
      res.status(400).json({ error: 'رقم الخط غير صالح.' });
      return;
    }

    try {
      const idToken = bearerMatch[1];
      const { uid } = await verifyFirebaseIdToken(idToken);
      const ownsLine = await verifyLineOwnershipInFirestore(idToken, uid, normalized);
      if (!ownsLine) {
        res.status(403).json({ error: 'هذا الرقم غير مسجل باسم حسابك.' });
        return;
      }

      const [meta, lifecycle] = await Promise.all([
        fetchLinePublicMeta(normalized),
        fetchGoogleUserLifecycle(idToken, uid),
      ]);
      if (meta?.banned || lifecycle?.banned) {
        res.status(403).json({ error: 'تم حجب هذا الحساب من قبل إدارة التطبيق.' });
        return;
      }

      const isGolden = isGoldenStillActive(
        Boolean(meta?.isGolden || lifecycle?.isGolden),
        lifecycle?.goldenExpiresAt
      );
      const now = Date.now();
      if (lifecycle) {
        if (lifecycle.purged) {
          res.status(403).json({ error: 'انتهت صلاحية هذا الرقم ولم يعد مفعلاً.' });
          return;
        }
        if (!isGolden && lifecycle.lineTier === 'pending_payment') {
          res.status(403).json({ error: 'الرقم محجوز مبدئياً لمدة 3 أيام بانتظار تأكيد العضوية الذهبية.' });
          return;
        }
        if (!isGolden && lifecycle.trialExpiresAtMs > 0 && now > lifecycle.trialExpiresAtMs) {
          res.status(403).json({ error: 'انتهت مدة الاستخدام المجاني (7 أيام). قم بترقية الرقم لتفعيله.' });
          return;
        }
      }

      const extraNormalized = isGolden
        ? (lifecycle?.extraLines || []).map((e) => e.normalized).filter((n) => n && n !== normalized)
        : [];

      const wsTicket = createSignedWsTicket({
        normalized,
        extraNormalized,
        formatted,
        countryCode,
        dialCode,
        displayName,
        uid,
        isGolden,
      });

      res.json({ wsTicket });
    } catch {
      res.status(401).json({ error: 'انتهت صلاحية الجلسة، أعد المحاولة.' });
    }
  });

  // Mint WebSocket signaling ticket for 4-digit PIN owned account
  app.post('/api/pin-ws-ticket', verifyCsrf, async (req, res) => {
    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    if (!checkPinTicketRateLimit(clientIp)) {
      res.status(429).json({ error: 'محاولات كثيرة، يرجى الانتظار بضع دقائق ثم المحاولة.' });
      return;
    }

    const body = req.body as {
      accountId?: unknown;
      normalized?: unknown;
      lockProof?: unknown;
    };

    const accountId = typeof body.accountId === 'string' ? body.accountId.trim() : '';
    const normalized = normalizePhoneDigits(
      typeof body.normalized === 'string' ? body.normalized : ''
    );
    const lockProof = typeof body.lockProof === 'string' ? body.lockProof.trim().toLowerCase() : '';

    if (!accountId || !normalized || !lockProof) {
      res.status(400).json({ error: 'بيانات التحقق غير مكتملة.' });
      return;
    }

    try {
      const verified = await verifyPinAccountInFirestore(accountId, normalized, lockProof);
      if (!verified) {
        res.status(403).json({ error: 'الرقم أو الرمز السري غير صحيح.' });
        return;
      }
      if (verified.banned) {
        res.status(403).json({ error: 'تم حجب هذا الحساب من قبل إدارة التطبيق.' });
        return;
      }
      if (verified.purged) {
        res.status(403).json({ error: 'تم شطب هذا الرقم لانتهاء المهلة المحددة.' });
        return;
      }
      const now = Date.now();
      const isGoldenActive = isGoldenStillActive(verified.isGolden, verified.goldenExpiresAt);
      const isPendingPayment = !isGoldenActive && verified.lineTier === 'pending_payment';
      const isTrialExpired =
        !isGoldenActive &&
        verified.trialExpiresAtMs > 0 &&
        now > verified.trialExpiresAtMs;
      if (isPendingPayment || isTrialExpired) {
        res.status(403).json({
          error: isPendingPayment
            ? 'الرقم محجوز مبدئياً لمدة 3 أيام بانتظار تأكيد الدفع.'
            : 'انتهت مدة الـ 7 أيام المجانية؛ قم بترقية الرقم لتفعيله.',
        });
        return;
      }

      const extraNormalized = isGoldenActive
        ? verified.extraLines.map((e) => e.normalized).filter((n) => n && n !== verified.normalized)
        : [];

      const wsTicket = createSignedWsTicket({
        normalized: verified.normalized,
        extraNormalized,
        formatted: verified.formatted,
        countryCode: verified.countryCode,
        dialCode: verified.dialCode,
        displayName: verified.displayName,
        uid: accountId,
        isGolden: isGoldenActive,
      });

      const cleanExtraLines = verified.extraLines.map(({ verifyHash: _vh, ...rest }) => rest);

      res.json({
        wsTicket,
        account: {
          normalized: verified.normalized,
          formatted: verified.formatted,
          countryCode: verified.countryCode,
          dialCode: verified.dialCode,
          displayName: verified.displayName,
          avatarUrl: verified.avatarUrl,
          ownerUid: accountId,
          authMode: 'pin',
          isGolden: verified.isGolden,
          goldenExpiresAt: verified.goldenExpiresAt,
          lineTier: verified.lineTier,
          trialExpiresAtMs: verified.trialExpiresAtMs,
          graceUntilMs: verified.graceUntilMs,
          pendingHoldExpiresAtMs: verified.pendingHoldExpiresAtMs,
          hasUsedFreeTrial: verified.hasUsedFreeTrial,
          purged: verified.purged,
          pendingNormalized: verified.pendingNormalized,
          pendingFormatted: verified.pendingFormatted,
          pendingCountryCode: verified.pendingCountryCode,
          pendingDialCode: verified.pendingDialCode,
          pendingHoldUntilMs: verified.pendingHoldUntilMs,
          rejectAllCalls: verified.rejectAllCalls,
          awayGreeting: verified.awayGreeting,
          blockedNumbers: verified.blockedNumbers,
          extraLines: cleanExtraLines,
          createdAt: verified.createdAt,
        },
      });
    } catch {
      res.status(500).json({ error: 'تعذر التحقق من ملكية الرقم حالياً.' });
    }
  });

  // Server-assisted login for mobile number + 4-digit PIN (reliable across all published browsers)
  app.post('/api/pin-login', verifyCsrf, async (req, res) => {
    const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
    if (!checkPinTicketRateLimit(clientIp)) {
      res.status(429).json({ error: 'محاولات كثيرة، يرجى الانتظار بضع دقائق ثم المحاولة.' });
      return;
    }

    const body = req.body as {
      candidates?: Array<{
        normalized?: unknown;
        lookupProof?: unknown;
        lockProof?: unknown;
      }>;
    };
    const candidates = Array.isArray(body.candidates) ? body.candidates.slice(0, 5) : [];
    if (candidates.length === 0) {
      res.status(400).json({ error: 'أدخل رقم الموبايل والأرقام السرية الأربعة.' });
      return;
    }

    try {
      for (const c of candidates) {
        const normalized = normalizePhoneDigits(
          typeof c.normalized === 'string' ? c.normalized : ''
        );
        const lookupProof =
          typeof c.lookupProof === 'string' ? c.lookupProof.trim().toLowerCase() : '';
        const lockProof =
          typeof c.lockProof === 'string' ? c.lockProof.trim().toLowerCase() : '';
        if (!normalized || !/^[a-f0-9]{64}$/.test(lookupProof) || !/^[a-f0-9]{64}$/.test(lockProof)) {
          continue;
        }

        const lookup = await lookupPinLookupDoc(lookupProof);
        if (!lookup || lookup.normalized !== normalized) {
          continue;
        }

        const verified = await verifyPinAccountInFirestore(lookup.accountId, normalized, lockProof);
        if (!verified) {
          continue;
        }
        if (verified.banned) {
          res.status(403).json({ error: 'تم حجب هذا الحساب من قبل إدارة التطبيق.' });
          return;
        }
        const now = Date.now();
        if (verified.purged) {
          res.status(403).json({ error: 'تم شطب هذا الرقم لانتهاء مهلة الـ 30 يوماً ولم يعد مرتبطاً بالحساب.' });
          return;
        }
        const isGoldenActive = isGoldenStillActive(verified.isGolden, verified.goldenExpiresAt);
        const isPendingPayment = !isGoldenActive && verified.lineTier === 'pending_payment';
        const isPendingExpired =
          isPendingPayment &&
          verified.pendingHoldExpiresAtMs > 0 &&
          now > verified.pendingHoldExpiresAtMs;
        if (isPendingExpired) {
          res.status(403).json({
            error: 'انتهت مهلة الـ 3 أيام لتأكيد العضوية الذهبية وسقط الرقم، وأصبح متاحاً للجميع.',
          });
          return;
        }
        const isGraceExpired =
          !isGoldenActive &&
          verified.graceUntilMs > 0 &&
          now > verified.graceUntilMs;
        if (isGraceExpired) {
          res.status(403).json({
            error: 'انتهت مهلة الـ 30 يوماً بعد التجربة المجانية وتم شطب الرقم من الحساب.',
          });
          return;
        }

        const isTrialExpired =
          !isGoldenActive &&
          verified.trialExpiresAtMs > 0 &&
          now > verified.trialExpiresAtMs;
        const canActivateWs = !isPendingPayment && !isTrialExpired;

        const extraNormalized = isGoldenActive
          ? verified.extraLines.map((e) => e.normalized).filter((n) => n && n !== verified.normalized)
          : [];

        const wsTicket = canActivateWs
          ? createSignedWsTicket({
              normalized: verified.normalized,
              extraNormalized,
              formatted: verified.formatted,
              countryCode: verified.countryCode,
              dialCode: verified.dialCode,
              displayName: verified.displayName,
              uid: verified.accountId,
              isGolden: isGoldenActive,
            })
          : null;

        const cleanExtraLines = verified.extraLines.map(({ verifyHash: _vh, ...rest }) => rest);

        res.json({
          wsTicket,
          session: {
            accountId: verified.accountId,
            normalized,
            lockProof,
          },
          account: {
            normalized: verified.normalized,
            formatted: verified.formatted,
            countryCode: verified.countryCode,
            dialCode: verified.dialCode,
            displayName: verified.displayName,
            avatarUrl: verified.avatarUrl,
            ownerUid: verified.accountId,
            authMode: 'pin',
            isGolden: verified.isGolden,
            goldenExpiresAt: verified.goldenExpiresAt,
            lineTier: verified.lineTier,
            trialExpiresAtMs: verified.trialExpiresAtMs,
            graceUntilMs: verified.graceUntilMs,
            pendingHoldExpiresAtMs: verified.pendingHoldExpiresAtMs,
            hasUsedFreeTrial: verified.hasUsedFreeTrial,
            purged: verified.purged,
            pendingNormalized: verified.pendingNormalized,
            pendingFormatted: verified.pendingFormatted,
            pendingCountryCode: verified.pendingCountryCode,
            pendingDialCode: verified.pendingDialCode,
            pendingHoldUntilMs: verified.pendingHoldUntilMs,
            rejectAllCalls: verified.rejectAllCalls,
            awayGreeting: verified.awayGreeting,
            blockedNumbers: verified.blockedNumbers,
            extraLines: cleanExtraLines,
            createdAt: verified.createdAt,
          },
        });
        return;
      }

      res.status(403).json({ error: 'الرقم أو الأرقام السرية الأربعة غير صحيحة.' });
    } catch {
      res.status(500).json({ error: 'تعذر التحقق من الحساب حالياً. حاول مجدداً.' });
    }
  });

  // Ephemeral guest test line ticket strictly for solo testing in a second tab (?mode=new-line)
  app.post('/api/ws-guest-ticket', verifyCsrf, (req, res) => {
    const body = req.body as {
      countryCode?: unknown;
      displayName?: unknown;
    };
    const country =
      getCountryByCode(typeof body.countryCode === 'string' ? body.countryCode : 'PS') ||
      COUNTRIES[0];
    const taken = new Set([...onlineClients.keys(), ...lineAliases.keys()]);
    taken.add(ECHO_TEST_NUMBER);
    const [vip] = generateVipNumbersForCountry(country, taken, 1);
    if (!vip) {
      res.status(500).json({ error: 'تعذر توليد خط تجريبي مؤقت.' });
      return;
    }

    const displayName =
      typeof body.displayName === 'string' && body.displayName.trim()
        ? body.displayName.trim().slice(0, 32)
        : 'خط تجربة مؤقت';

    const wsTicket = createSignedWsTicket({
      normalized: vip.normalized,
      formatted: vip.formatted,
      countryCode: country.code,
      dialCode: country.dialCode,
      displayName,
      uid: `guest-${crypto.randomUUID()}`,
    });

    res.json({
      wsTicket,
      account: {
        normalized: vip.normalized,
        formatted: vip.formatted,
        countryCode: country.code,
        dialCode: country.dialCode,
        displayName,
        createdAt: new Date().toISOString(),
      },
    });
  });

  // Instant caller-only signaling ticket (no account or virtual number required)
  app.post('/api/ws-caller-ticket', verifyCsrf, (req, res) => {
    const body = req.body as { callerName?: unknown };
    const callerName =
      typeof body.callerName === 'string' && body.callerName.trim()
        ? body.callerName.trim().slice(0, 32)
        : 'متصل عبر الرابط';
    const callerId = `caller-${crypto.randomInt(100000, 999999)}-${crypto.randomBytes(2).toString('hex')}`;

    const wsTicket = createSignedWsTicket({
      normalized: callerId,
      formatted: 'متصل عبر الرابط',
      countryCode: '',
      dialCode: '',
      displayName: callerName,
      uid: callerId,
      isCallerOnly: true,
    });

    res.json({
      wsTicket,
      callerId,
    });
  });

  // Privacy-safe endpoint: returns ONLY aggregate count (zero phone numbers exposed)
  app.get('/api/directory', (_req, res) => {
    res.json({ onlineCount: getRegisteredOnlineCount(), directory: [] });
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true, maxPayload: 512 * 1024 });

  server.on('upgrade', (request: IncomingMessage, socket, head) => {
    const reqUrl = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`);
    if (reqUrl.pathname !== '/ws') {
      return;
    }

    const ticket = reqUrl.searchParams.get('ticket') || '';
    const session = verifySignedWsTicket(ticket);
    if (!session) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }

    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit('connection', ws, session);
    });
  });

  wss.on('connection', (ws: WebSocket, session: TicketSessionMeta) => {
    const { normalized } = session;
    const extraNormalized = Array.isArray(session.extraNormalized)
      ? session.extraNormalized.filter((n) => typeof n === 'string' && n && n !== normalized)
      : [];
    const previous = onlineClients.get(normalized);
    if (previous) {
      if (previous.inCallWith) {
        const peer = resolveOnlineClient(previous.inCallWith);
        if (peer && peer.ws.readyState === WebSocket.OPEN) {
          peer.ws.send(
            JSON.stringify({
              type: 'call:ended',
              from: previous.activeAliasForCall || normalized,
              callId: previous.callId,
              reason: 'reconnected',
            })
          );
          peer.inCallWith = null;
          peer.callId = null;
          peer.activeAliasForCall = null;
        }
      }
      unregisterClientAliases(previous);
      previous.ws.close(4002, 'Connected from another session');
    }

    const client: OnlineClient = {
      ws,
      normalized: session.normalized,
      extraNormalized,
      formatted: session.formatted,
      countryCode: session.countryCode,
      dialCode: session.dialCode,
      displayName: session.displayName,
      isCallerOnly: Boolean(session.isCallerOnly),
      isGolden: Boolean(session.isGolden),
      rejectAllCalls: false,
      awayGreeting: { mode: 'none', text: '' },
      blockedNumbers: new Set<string>(),
      inCallWith: null,
      callId: null,
      activeAliasForCall: null,
    };
    onlineClients.set(normalized, client);
    registerClientAliases(client);

    ws.send(
      JSON.stringify({
        type: 'connected',
        normalized,
        onlineCount: getRegisteredOnlineCount(),
      })
    );

    // Flush any queued private messages or voicemails addressed to primary OR any Golden bonus line
    for (const inboxKey of [normalized, ...extraNormalized]) {
      const queued = pendingRelayInbox.get(inboxKey);
      if (queued && queued.length > 0) {
        for (const item of queued) {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(item.payload);
          }
        }
        pendingRelayInbox.delete(inboxKey);
      }
    }

    if (!client.isCallerOnly) {
      broadcastOnlineCount();
    }

    ws.on('message', async (raw) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(raw.toString()) as Record<string, unknown>;
      } catch {
        return;
      }

      const type = typeof msg.type === 'string' ? msg.type : '';
      if (type === 'ping') {
        ws.send(JSON.stringify({ type: 'pong' }));
        return;
      }

      if (type === 'prefs:sync') {
        client.rejectAllCalls = Boolean(msg.rejectAllCalls);
        client.awayGreeting = sanitizeAwayConfig(msg.awayGreeting);
        if (typeof msg.displayName === 'string' && msg.displayName.trim()) {
          client.displayName = msg.displayName.trim().slice(0, 32);
        }
        if (Array.isArray(msg.blockedNumbers)) {
          client.blockedNumbers = new Set(
            msg.blockedNumbers
              .filter((x): x is string => typeof x === 'string')
              .map((x) => (x.startsWith('caller-') ? x.slice(0, 32) : normalizePhoneDigits(x)))
              .filter(Boolean)
              .slice(0, 200)
          );
        }
        return;
      }

      const rawTo = typeof msg.to === 'string' ? msg.to.trim() : '';
      const to = rawTo.startsWith('caller-')
        ? rawTo.replace(/[^a-zA-Z0-9-]/g, '').slice(0, 32)
        : normalizePhoneDigits(rawTo);
      if (!to) return;

      const targetClient = resolveOnlineClient(to);
      const isSelfTarget = to === normalized || client.extraNormalized.includes(to);

      // ========== 1-on-1 WHATSAPP-STYLE PRIVATE CHAT & VOICEMAILS ==========
      if (type === 'chat:send' || type === 'voicemail:send') {
        if (isSelfTarget) return;
        const messageId =
          typeof msg.messageId === 'string'
            ? msg.messageId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64)
            : `msg-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;

        // Enforce receiver's block list
        if (targetClient && targetClient.blockedNumbers.has(normalized)) {
          ws.send(
            JSON.stringify({
              type: 'chat:error',
              to,
              messageId,
              message: 'تعذر إرسال الرسالة؛ تم حظر المراسلات من هذا الطرف.',
            })
          );
          return;
        }

        const kindRaw = typeof msg.kind === 'string' ? msg.kind : 'text';
        const kind =
          type === 'voicemail:send'
            ? 'voicemail'
            : kindRaw === 'image' || kindRaw === 'audio' || kindRaw === 'link' || kindRaw === 'voicemail'
              ? kindRaw
              : 'text';

        const cleanText = typeof msg.text === 'string' ? msg.text.trim().slice(0, 1000) : undefined;
        const cleanMedia = sanitizeMediaDataUrl(msg.mediaDataUrl);
        const cleanLink = sanitizeHttpUrl(msg.linkUrl);
        const audioDurationSec =
          typeof msg.audioDurationSec === 'number' && Number.isFinite(msg.audioDurationSec)
            ? Math.max(0, Math.min(600, Math.round(msg.audioDurationSec)))
            : undefined;

        let replyTo: { id: string; senderName: string; previewText: string } | undefined;
        if (msg.replyTo && typeof msg.replyTo === 'object') {
          const r = msg.replyTo as { id?: unknown; senderName?: unknown; previewText?: unknown };
          if (typeof r.id === 'string' && r.id.trim()) {
            replyTo = {
              id: r.id.trim().slice(0, 64),
              senderName: typeof r.senderName === 'string' ? r.senderName.trim().slice(0, 48) : 'رسالة',
              previewText: typeof r.previewText === 'string' ? r.previewText.trim().slice(0, 120) : '',
            };
          }
        }

        if (!cleanText && !cleanMedia && !cleanLink) return;

        const outboundPayload = {
          type: 'chat:receive',
          calledNormalized: to,
          calledFormatted: formatInternationalNumber(to),
          message: {
            id: messageId,
            peerNormalized: client.normalized,
            peerName: client.displayName,
            peerFormatted: client.formatted,
            senderNormalized: client.normalized,
            senderName: client.displayName,
            kind,
            text: cleanText,
            mediaDataUrl: cleanMedia,
            audioDurationSec,
            linkUrl: cleanLink,
            replyTo,
            reactions: {},
            createdAt: typeof msg.createdAt === 'number' ? msg.createdAt : Date.now(),
            isOutgoing: false,
          },
        };

        if (targetClient && targetClient.ws.readyState === WebSocket.OPEN) {
          targetClient.ws.send(JSON.stringify(outboundPayload));
        } else {
          queueForOfflinePeer(to, messageId, outboundPayload);
        }

        ws.send(
          JSON.stringify({
            type: 'chat:ack',
            to,
            messageId,
          })
        );
        return;
      }

      if (type === 'chat:react') {
        const messageId =
          typeof msg.messageId === 'string'
            ? msg.messageId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64)
            : '';
        const emoji = typeof msg.emoji === 'string' ? msg.emoji.slice(0, 12) : '';
        if (!messageId) return;
        const payload = {
          type: 'chat:react',
          peerNormalized: normalized,
          reactorNormalized: normalized,
          messageId,
          emoji,
        };
        if (targetClient && targetClient.ws.readyState === WebSocket.OPEN) {
          targetClient.ws.send(JSON.stringify(payload));
        } else {
          queueForOfflinePeer(to, `react-${messageId}-${normalized}`, payload);
        }
        return;
      }

      if (type === 'chat:delete') {
        const messageId =
          typeof msg.messageId === 'string'
            ? msg.messageId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64)
            : '';
        if (!messageId) return;
        const payload = {
          type: 'chat:delete',
          peerNormalized: normalized,
          messageId,
          scope: 'all',
        };
        if (targetClient && targetClient.ws.readyState === WebSocket.OPEN) {
          targetClient.ws.send(JSON.stringify(payload));
        } else {
          queueForOfflinePeer(to, `del-${messageId}`, payload);
        }
        return;
      }

      if (type === 'chat:typing') {
        if (
          targetClient &&
          targetClient.ws.readyState === WebSocket.OPEN &&
          !targetClient.blockedNumbers.has(normalized)
        ) {
          targetClient.ws.send(
            JSON.stringify({
              type: 'chat:typing',
              from: normalized,
              typing: Boolean(msg.typing),
            })
          );
        }
        return;
      }

      // ========== WEBRTC CALL SIGNALING & AWAY VOICE GREETING ==========
      const callId = typeof msg.callId === 'string' ? msg.callId : '';
      if (!callId) return;

      if (type === 'call:offer') {
        if (isSelfTarget || to.startsWith('caller-')) {
          ws.send(
            JSON.stringify({
              type: 'call:error',
              code: 'SELF_CALL',
              message: 'لا يمكنك الاتصال بهذا المعرف.',
              callId,
            })
          );
          return;
        }

        // Check block list on online target
        if (targetClient && targetClient.blockedNumbers.has(normalized)) {
          ws.send(
            JSON.stringify({
              type: 'call:error',
              code: 'BLOCKED',
              message: 'هذا الرقم لا يستقبل اتصالات من رقمك حالياً.',
              callId,
            })
          );
          return;
        }

        const sendAwayOrError = async (
          reasonCode: string,
          reasonLabel: string,
          knownMeta?: { displayName: string; greeting: AwayGreetingConfig }
        ) => {
          let metaDisplayName = knownMeta?.displayName || formatInternationalNumber(to);
          let greeting = knownMeta?.greeting;

          if (!knownMeta) {
            const [remoteMeta, dirStatus] = await Promise.all([
              fetchLinePublicMeta(to),
              fetchLineDirectoryStatus(to),
            ]);
            const isRegistered =
              dirStatus === 'active' || (dirStatus === 'missing' && Boolean(remoteMeta));

            if (!isRegistered) {
              ws.send(
                JSON.stringify({
                  type: 'call:error',
                  code: 'UNREGISTERED',
                  message: 'هذا الشخص غير متاح حالياً',
                  callId,
                  canLeaveVoicemail: false,
                  to,
                  peerFormatted: formatInternationalNumber(to),
                  peerName: formatInternationalNumber(to),
                })
              );
              return;
            }

            if (remoteMeta) {
              metaDisplayName = remoteMeta.displayName || metaDisplayName;
              greeting = remoteMeta.awayGreeting;
            }
          }

          if (greeting && greeting.mode !== 'none' && (greeting.text || greeting.audioDataUrl)) {
            ws.send(
              JSON.stringify({
                type: 'call:away',
                callId,
                to,
                peerFormatted: formatInternationalNumber(to),
                peerName: metaDisplayName,
                peerCountryCode: getCountryByCode('')?.code || '',
                reasonCode,
                reasonLabel,
                greetingMode: greeting.mode,
                greetingText: greeting.text,
                greetingAudioDataUrl: greeting.audioDataUrl,
              })
            );
          } else {
            ws.send(
              JSON.stringify({
                type: 'call:error',
                code: reasonCode,
                message: reasonLabel,
                callId,
                canLeaveVoicemail: true,
                to,
                peerFormatted: formatInternationalNumber(to),
                peerName: metaDisplayName,
              })
            );
          }
        };

        if (!targetClient || targetClient.ws.readyState !== WebSocket.OPEN) {
          await sendAwayOrError('OFFLINE', 'الطرف الآخر غير متصل حالياً.');
          return;
        }

        if (targetClient.rejectAllCalls) {
          await sendAwayOrError('DND', 'المستخدم لا يستقبل المكالمات من الجميع حالياً.', {
            displayName: targetClient.displayName,
            greeting: targetClient.awayGreeting,
          });
          return;
        }

        if (targetClient.inCallWith) {
          await sendAwayOrError('BUSY', 'الخط مشغول بمكالمة أخرى حالياً.', {
            displayName: targetClient.displayName,
            greeting: targetClient.awayGreeting,
          });
          return;
        }

        client.inCallWith = to;
        client.callId = callId;
        client.activeAliasForCall = null;
        targetClient.inCallWith = normalized;
        targetClient.callId = callId;
        targetClient.activeAliasForCall = to;

        targetClient.ws.send(
          JSON.stringify({
            type: 'call:incoming',
            from: client.normalized,
            fromFormatted: client.formatted,
            fromName: client.displayName,
            fromCountryCode: client.countryCode,
            toNumber: to,
            toFormatted: formatInternationalNumber(to),
            callId,
            sdp: msg.sdp,
          })
        );
        return;
      }

      if (!targetClient || targetClient.ws.readyState !== WebSocket.OPEN) {
        return;
      }

      const responseFrom =
        client.callId === callId && client.activeAliasForCall
          ? client.activeAliasForCall
          : normalized;

      if (type === 'call:answer') {
        if (targetClient.callId !== callId) return;
        targetClient.ws.send(
          JSON.stringify({
            type: 'call:answered',
            from: responseFrom,
            callId,
            sdp: msg.sdp,
          })
        );
      } else if (type === 'call:ice') {
        targetClient.ws.send(
          JSON.stringify({
            type: 'call:ice',
            from: responseFrom,
            callId,
            candidate: msg.candidate,
          })
        );
      } else if (type === 'call:reject') {
        if (client.callId === callId) {
          client.inCallWith = null;
          client.callId = null;
          client.activeAliasForCall = null;
        }
        if (targetClient.callId === callId) {
          targetClient.inCallWith = null;
          targetClient.callId = null;
          targetClient.activeAliasForCall = null;
        }
        const reason = typeof msg.reason === 'string' ? msg.reason : 'declined';
        targetClient.ws.send(
          JSON.stringify({
            type: 'call:rejected',
            from: responseFrom,
            callId,
            reason,
            peerFormatted:
              responseFrom !== normalized
                ? formatInternationalNumber(responseFrom)
                : client.formatted,
            peerName: client.displayName,
            peerCountryCode: client.countryCode,
            awayGreeting: client.awayGreeting,
          })
        );
      } else if (type === 'call:hangup') {
        if (client.callId === callId) {
          client.inCallWith = null;
          client.callId = null;
          client.activeAliasForCall = null;
        }
        if (targetClient.callId === callId) {
          targetClient.inCallWith = null;
          targetClient.callId = null;
          targetClient.activeAliasForCall = null;
        }
        targetClient.ws.send(
          JSON.stringify({
            type: 'call:ended',
            from: responseFrom,
            callId,
            reason: 'hangup',
          })
        );
      } else if (type === 'call:dtmf') {
        const digit = typeof msg.digit === 'string' ? msg.digit.slice(0, 1) : '';
        if (digit && targetClient.callId === callId) {
          targetClient.ws.send(
            JSON.stringify({
              type: 'call:dtmf',
              from: responseFrom,
              callId,
              digit,
            })
          );
        }
      }
    });

    ws.on('close', () => {
      const current = onlineClients.get(normalized);
      if (current && current.ws === ws) {
        if (current.inCallWith) {
          const peer = resolveOnlineClient(current.inCallWith);
          if (peer && peer.callId === current.callId) {
            peer.inCallWith = null;
            peer.callId = null;
            peer.activeAliasForCall = null;
            if (peer.ws.readyState === WebSocket.OPEN) {
              peer.ws.send(
                JSON.stringify({
                  type: 'call:ended',
                  from: current.activeAliasForCall || normalized,
                  callId: current.callId,
                  reason: 'peer_disconnected',
                })
              );
            }
          }
        }
        unregisterClientAliases(current);
        onlineClients.delete(normalized);
        broadcastOnlineCount();
      }
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    process.env.DISABLE_HMR = 'true';
    const viteClientShim = `
const sheetsMap = new Map();
const linkSheetsMap = new Map();
if (typeof document !== 'undefined') {
  document.querySelectorAll('style[data-vite-dev-id]').forEach((el) => {
    sheetsMap.set(el.getAttribute('data-vite-dev-id'), el);
  });
  document.querySelectorAll('link[rel="stylesheet"][data-vite-dev-id]').forEach((el) => {
    linkSheetsMap.set(el.getAttribute('data-vite-dev-id'), el);
  });
}
let lastInsertedStyle;
export class ErrorOverlay extends HTMLElement {}
export function updateStyle(id, content) {
  if (linkSheetsMap.has(id)) return;
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    if (!lastInsertedStyle) {
      document.head.appendChild(style);
      setTimeout(() => { lastInsertedStyle = undefined; }, 0);
    } else {
      lastInsertedStyle.insertAdjacentElement('afterend', style);
    }
    lastInsertedStyle = style;
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
  sheetsMap.set(id, style);
}
export function removeStyle(id) {
  if (linkSheetsMap.has(id)) {
    document.querySelectorAll('link[rel="stylesheet"][data-vite-dev-id="' + CSS.escape(id) + '"]').forEach((el) => el.remove());
    linkSheetsMap.delete(id);
  }
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    invalidate() {},
    decline() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url, queryToInject) {
  if (url[0] !== '.' && url[0] !== '/') return url;
  const pathname = url.replace(/[?#].*$/, '');
  const { search, hash } = new URL(url, 'http://vite.dev');
  return pathname + '?' + queryToInject + (search ? '&' + search.slice(1) : '') + (hash || '');
}
`;

    app.get('/@vite/client', (_req, res) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache');
      res.send(viteClientShim);
    });

    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      plugins: [
        {
          name: 'zad-disable-hmr',
          config() {
            return {
              server: {
                hmr: false,
                ws: false,
                watch: null,
              },
            };
          },
        },
      ],
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
        watch: null,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(
      express.static(distPath, {
        setHeaders: (res, filePath) => {
          if (
            filePath.endsWith('.html') ||
            filePath.endsWith('sw.js') ||
            filePath.endsWith('registerSW.js') ||
            filePath.endsWith('manifest.webmanifest')
          ) {
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
          }
        },
      })
    );
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Zad (ZADTOO) WebRTC server listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
