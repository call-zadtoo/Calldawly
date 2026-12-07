import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import type { IncomingMessage } from 'node:http';
import path from 'node:path';
import dotenv from 'dotenv';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import { WebSocket, WebSocketServer } from 'ws';
import {
  COUNTRIES,
  ECHO_TEST_NUMBER,
  formatSubscriberDigits,
  generateVipNumbersForCountry,
  getCountryByCode,
  normalizePhoneDigits,
} from './src/data/countries.ts';
import type { DirectoryEntry, UserLineAccount } from './src/types.ts';

dotenv.config();

interface StoredNumberRecord {
  normalized: string;
  formatted: string;
  countryCode: string;
  dialCode: string;
  displayName: string;
  ownerTokenHash: string;
  pinHash?: string;
  createdAt: string;
}

interface OnlineClient {
  ws: WebSocket;
  normalized: string;
  inCallWith: string | null;
  callId: string | null;
}

const PORT = Number(process.env.PORT) || 3000;
const COOKIE_NAME = 'raneen_line_token';
const DATA_DIR = path.resolve(process.cwd(), 'data');
const DATA_FILE = path.join(DATA_DIR, 'numbers.json');
const SIGNING_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function loadRegistry(): Map<string, StoredNumberRecord> {
  ensureDataDir();
  const map = new Map<string, StoredNumberRecord>();
  if (!fs.existsSync(DATA_FILE)) {
    return map;
  }
  try {
    const raw = fs.readFileSync(DATA_FILE, 'utf-8');
    const parsed = JSON.parse(raw) as StoredNumberRecord[];
    if (Array.isArray(parsed)) {
      for (const item of parsed) {
        if (item && typeof item.normalized === 'string') {
          map.set(item.normalized, item);
        }
      }
    }
  } catch (err) {
    console.error('Failed to load numbers registry:', err);
  }
  return map;
}

function saveRegistry(registry: Map<string, StoredNumberRecord>): void {
  ensureDataDir();
  const tmpFile = `${DATA_FILE}.tmp`;
  const data = JSON.stringify(Array.from(registry.values()), null, 2);
  fs.writeFileSync(tmpFile, data, 'utf-8');
  fs.renameSync(tmpFile, DATA_FILE);
}

const registry = loadRegistry();
const onlineClients = new Map<string, OnlineClient>();

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function hashPin(pin: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(pin, salt, 32).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPin(pin: string, stored: string): boolean {
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [salt, hexHash] = parts;
  if (!salt || !hexHash) return false;
  const derived = crypto.scryptSync(pin, salt, 32);
  const expected = Buffer.from(hexHash, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function createWsTicket(normalized: string): string {
  const exp = Date.now() + 24 * 60 * 60 * 1000;
  const payload = `${normalized}.${exp}`;
  const sig = crypto.createHmac('sha256', SIGNING_SECRET).update(payload).digest('hex');
  return `${payload}.${sig}`;
}

function verifyWsTicket(ticket: string): string | null {
  const parts = ticket.split('.');
  if (parts.length !== 3) return null;
  const [normalized, expStr, sig] = parts;
  if (!normalized || !expStr || !sig) return null;
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || Date.now() > exp) return null;
  const payload = `${normalized}.${expStr}`;
  const expectedSig = crypto.createHmac('sha256', SIGNING_SECRET).update(payload).digest('hex');
  const a = Buffer.from(sig, 'hex');
  const b = Buffer.from(expectedSig, 'hex');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  if (!registry.has(normalized)) return null;
  return normalized;
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        out[key] = decodeURIComponent(val);
      } catch {
        out[key] = val;
      }
    }
  }
  return out;
}

function isHttpsRequest(req: Request): boolean {
  const proto = req.headers['x-forwarded-proto'];
  if (typeof proto === 'string' && proto.split(',')[0].trim() === 'https') {
    return true;
  }
  return req.secure;
}

function setSessionCookie(req: Request, res: Response, token: string): void {
  const encoded = encodeURIComponent(token);
  if (isHttpsRequest(req)) {
    res.setHeader(
      'Set-Cookie',
      `${COOKIE_NAME}=${encoded}; Path=/; Max-Age=31536000; HttpOnly; Secure; SameSite=None; Partitioned`
    );
  } else {
    res.setHeader(
      'Set-Cookie',
      `${COOKIE_NAME}=${encoded}; Path=/; Max-Age=31536000; HttpOnly; SameSite=Lax`
    );
  }
}

function clearSessionCookie(req: Request, res: Response): void {
  if (isHttpsRequest(req)) {
    res.setHeader(
      'Set-Cookie',
      `${COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=None; Partitioned`
    );
  } else {
    res.setHeader(
      'Set-Cookie',
      `${COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax`
    );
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

function toPublicAccount(record: StoredNumberRecord): UserLineAccount {
  return {
    normalized: record.normalized,
    formatted: record.formatted,
    countryCode: record.countryCode,
    dialCode: record.dialCode,
    displayName: record.displayName,
    hasPin: Boolean(record.pinHash),
    createdAt: record.createdAt,
  };
}

function getPublicDirectory(): DirectoryEntry[] {
  const list: DirectoryEntry[] = [];
  for (const [normalized] of onlineClients.entries()) {
    const rec = registry.get(normalized);
    if (!rec) continue;
    list.push({
      normalized: rec.normalized,
      formatted: rec.formatted,
      countryCode: rec.countryCode,
      dialCode: rec.dialCode,
      displayName: rec.displayName,
      online: true,
    });
  }
  return list;
}

function broadcastDirectoryUpdate(): void {
  const payload = JSON.stringify({
    type: 'directory:update',
    directory: getPublicDirectory(),
  });
  for (const client of onlineClients.values()) {
    if (client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(payload);
    }
  }
}

function findRecordByCookie(req: Request): StoredNumberRecord | null {
  const cookies = parseCookies(req.headers.cookie);
  const token = cookies[COOKIE_NAME];
  if (!token) return null;
  const targetHash = hashToken(token);
  for (const rec of registry.values()) {
    if (rec.ownerTokenHash === targetHash) {
      return rec;
    }
  }
  return null;
}

async function startServer(): Promise<void> {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '64kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, onlineCount: onlineClients.size });
  });

  app.get('/api/numbers/available', (req, res) => {
    const countryParam = typeof req.query.country === 'string' ? req.query.country : 'SA';
    const country = getCountryByCode(countryParam) || COUNTRIES[0];
    const taken = new Set(registry.keys());
    taken.add(ECHO_TEST_NUMBER);
    const numbers = generateVipNumbersForCountry(country, taken, 9);
    res.json({ country, numbers });
  });

  app.get('/api/numbers/check', (req, res) => {
    const countryParam = typeof req.query.country === 'string' ? req.query.country : 'SA';
    const subscriberParam = typeof req.query.subscriber === 'string' ? req.query.subscriber : '';
    const country = getCountryByCode(countryParam);
    if (!country) {
      res.status(400).json({ available: false, error: 'الدولة غير مدعومة.' });
      return;
    }
    const cleanSub = normalizePhoneDigits(subscriberParam);
    if (cleanSub.length < 6 || cleanSub.length > 11) {
      res.json({ available: false, error: 'يجب أن يتكون الرقم من 6 إلى 11 رقماً.' });
      return;
    }
    const normalized = country.dialDigits + cleanSub;
    if (normalized === ECHO_TEST_NUMBER || registry.has(normalized)) {
      res.json({ available: false, error: 'هذا الرقم محجوز بالفعل، اختر رقماً آخر.' });
      return;
    }
    res.json({
      available: true,
      normalized,
      formatted: `${country.dialCode} ${formatSubscriberDigits(cleanSub, country.groups)}`,
    });
  });

  app.get('/api/numbers/me', (req, res) => {
    if (req.query.skipCookie === '1') {
      res.json({ account: null, wsTicket: null });
      return;
    }
    const record = findRecordByCookie(req);
    if (!record) {
      res.json({ account: null, wsTicket: null });
      return;
    }
    res.json({
      account: toPublicAccount(record),
      wsTicket: createWsTicket(record.normalized),
    });
  });

  app.post('/api/numbers/claim', verifyCsrf, (req, res) => {
    const body = req.body as {
      countryCode?: unknown;
      subscriberDigits?: unknown;
      displayName?: unknown;
      pin?: unknown;
      persistCookie?: unknown;
    };

    const countryCode = typeof body.countryCode === 'string' ? body.countryCode : '';
    const country = getCountryByCode(countryCode);
    if (!country) {
      res.status(400).json({ error: 'يرجى اختيار دولة صالحة.' });
      return;
    }

    const rawSub = typeof body.subscriberDigits === 'string' ? body.subscriberDigits : '';
    const cleanSub = normalizePhoneDigits(rawSub);
    if (cleanSub.length < 6 || cleanSub.length > 11) {
      res.status(400).json({ error: 'طول الرقم غير صالح.' });
      return;
    }

    const normalized = country.dialDigits + cleanSub;
    if (normalized === ECHO_TEST_NUMBER || registry.has(normalized)) {
      res.status(409).json({ error: 'هذا الرقم محجوز مسبقاً. اختر رقماً مميزاً آخر.' });
      return;
    }

    const rawName = typeof body.displayName === 'string' ? body.displayName.trim() : '';
    const displayName = rawName.slice(0, 32) || 'مستخدم رنين';

    let pinHash: string | undefined;
    if (typeof body.pin === 'string' && body.pin.trim() !== '') {
      const cleanPin = body.pin.trim();
      if (!/^\d{4,6}$/.test(cleanPin)) {
        res.status(400).json({ error: 'رمز الاسترداد يجب أن يكون من 4 إلى 6 أرقام.' });
        return;
      }
      pinHash = hashPin(cleanPin);
    }

    const ownerToken = crypto.randomBytes(32).toString('hex');
    const record: StoredNumberRecord = {
      normalized,
      formatted: `${country.dialCode} ${formatSubscriberDigits(cleanSub, country.groups)}`,
      countryCode: country.code,
      dialCode: country.dialCode,
      displayName,
      ownerTokenHash: hashToken(ownerToken),
      pinHash,
      createdAt: new Date().toISOString(),
    };

    registry.set(normalized, record);
    saveRegistry(registry);

    if (body.persistCookie !== false) {
      setSessionCookie(req, res, ownerToken);
    }

    res.status(201).json({
      account: toPublicAccount(record),
      wsTicket: createWsTicket(record.normalized),
    });
  });

  app.post('/api/numbers/restore', verifyCsrf, (req, res) => {
    const body = req.body as { number?: unknown; pin?: unknown };
    const cleanNumber = normalizePhoneDigits(typeof body.number === 'string' ? body.number : '');
    const cleanPin = typeof body.pin === 'string' ? body.pin.trim() : '';

    if (!cleanNumber || !/^\d{4,6}$/.test(cleanPin)) {
      res.status(400).json({ error: 'أدخل الرقم الدولي ورمز الاسترداد الصحيح.' });
      return;
    }

    const record = registry.get(cleanNumber);
    if (!record || !record.pinHash || !verifyPin(cleanPin, record.pinHash)) {
      res.status(401).json({ error: 'الرقم غير موجود أو رمز الاسترداد غير صحيح.' });
      return;
    }

    const ownerToken = crypto.randomBytes(32).toString('hex');
    record.ownerTokenHash = hashToken(ownerToken);
    saveRegistry(registry);
    setSessionCookie(req, res, ownerToken);

    res.json({
      account: toPublicAccount(record),
      wsTicket: createWsTicket(record.normalized),
    });
  });

  app.delete('/api/numbers/me', verifyCsrf, (req, res) => {
    let targetRecord: StoredNumberRecord | null = null;
    const ticketHeader = req.get('x-line-ticket');
    if (ticketHeader) {
      const verifiedNormalized = verifyWsTicket(ticketHeader);
      if (verifiedNormalized) {
        targetRecord = registry.get(verifiedNormalized) || null;
      }
    }
    if (!targetRecord) {
      targetRecord = findRecordByCookie(req);
    }

    if (!targetRecord) {
      res.status(401).json({ error: 'لا يوجد خط مسجل حالياً.' });
      return;
    }

    const active = onlineClients.get(targetRecord.normalized);
    if (active) {
      if (active.inCallWith) {
        const peer = onlineClients.get(active.inCallWith);
        if (peer && peer.ws.readyState === WebSocket.OPEN) {
          peer.ws.send(
            JSON.stringify({
              type: 'call:ended',
              from: targetRecord.normalized,
              callId: active.callId,
              reason: 'line_released',
            })
          );
          peer.inCallWith = null;
          peer.callId = null;
        }
      }
      active.ws.close(4003, 'Line released');
      onlineClients.delete(targetRecord.normalized);
    }

    registry.delete(targetRecord.normalized);
    saveRegistry(registry);

    const cookieRecord = findRecordByCookie(req);
    if (!cookieRecord || cookieRecord.normalized === targetRecord.normalized) {
      clearSessionCookie(req, res);
    }

    broadcastDirectoryUpdate();
    res.json({ ok: true });
  });

  app.get('/api/directory', (_req, res) => {
    res.json({ directory: getPublicDirectory() });
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (request: IncomingMessage, socket, head) => {
    const reqUrl = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`);
    if (reqUrl.pathname !== '/ws') {
      return;
    }

    const ticket = reqUrl.searchParams.get('ticket') || '';
    const normalized = verifyWsTicket(ticket);
    if (!normalized) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }

    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit('connection', ws, normalized);
    });
  });

  wss.on('connection', (ws: WebSocket, normalized: string) => {
    const previous = onlineClients.get(normalized);
    if (previous) {
      if (previous.inCallWith) {
        const peer = onlineClients.get(previous.inCallWith);
        if (peer && peer.ws.readyState === WebSocket.OPEN) {
          peer.ws.send(
            JSON.stringify({
              type: 'call:ended',
              from: normalized,
              callId: previous.callId,
              reason: 'reconnected',
            })
          );
          peer.inCallWith = null;
          peer.callId = null;
        }
      }
      previous.ws.close(4002, 'Connected from another session');
    }

    const client: OnlineClient = {
      ws,
      normalized,
      inCallWith: null,
      callId: null,
    };
    onlineClients.set(normalized, client);

    ws.send(
      JSON.stringify({
        type: 'connected',
        normalized,
        directory: getPublicDirectory(),
      })
    );
    broadcastDirectoryUpdate();

    ws.on('message', (raw) => {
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

      const to = normalizePhoneDigits(typeof msg.to === 'string' ? msg.to : '');
      const callId = typeof msg.callId === 'string' ? msg.callId : '';
      if (!to || !callId) return;

      const senderRecord = registry.get(normalized);
      if (!senderRecord) return;

      const targetClient = onlineClients.get(to);

      if (type === 'call:offer') {
        if (to === normalized) {
          ws.send(
            JSON.stringify({
              type: 'call:error',
              code: 'SELF_CALL',
              message: 'لا يمكنك الاتصال بنفس الرقم.',
              callId,
            })
          );
          return;
        }
        if (!registry.has(to)) {
          ws.send(
            JSON.stringify({
              type: 'call:error',
              code: 'NOT_FOUND',
              message: 'هذا الرقم غير مسجل على الشبكة.',
              callId,
            })
          );
          return;
        }
        if (!targetClient || targetClient.ws.readyState !== WebSocket.OPEN) {
          ws.send(
            JSON.stringify({
              type: 'call:error',
              code: 'OFFLINE',
              message: 'الطرف الآخر غير متصل بالموقع حالياً.',
              callId,
            })
          );
          return;
        }
        if (targetClient.inCallWith) {
          ws.send(
            JSON.stringify({
              type: 'call:error',
              code: 'BUSY',
              message: 'الخط مشغول بمكالمة أخرى حالياً.',
              callId,
            })
          );
          return;
        }

        client.inCallWith = to;
        client.callId = callId;
        targetClient.inCallWith = normalized;
        targetClient.callId = callId;

        targetClient.ws.send(
          JSON.stringify({
            type: 'call:incoming',
            from: senderRecord.normalized,
            fromFormatted: senderRecord.formatted,
            fromName: senderRecord.displayName,
            fromCountryCode: senderRecord.countryCode,
            callId,
            sdp: msg.sdp,
          })
        );
        return;
      }

      if (!targetClient || targetClient.ws.readyState !== WebSocket.OPEN) {
        return;
      }

      if (type === 'call:answer') {
        if (targetClient.callId !== callId) return;
        targetClient.ws.send(
          JSON.stringify({
            type: 'call:answered',
            from: normalized,
            callId,
            sdp: msg.sdp,
          })
        );
      } else if (type === 'call:ice') {
        targetClient.ws.send(
          JSON.stringify({
            type: 'call:ice',
            from: normalized,
            callId,
            candidate: msg.candidate,
          })
        );
      } else if (type === 'call:reject') {
        if (client.callId === callId) {
          client.inCallWith = null;
          client.callId = null;
        }
        if (targetClient.callId === callId) {
          targetClient.inCallWith = null;
          targetClient.callId = null;
        }
        targetClient.ws.send(
          JSON.stringify({
            type: 'call:rejected',
            from: normalized,
            callId,
            reason: typeof msg.reason === 'string' ? msg.reason : 'declined',
          })
        );
      } else if (type === 'call:hangup') {
        if (client.callId === callId) {
          client.inCallWith = null;
          client.callId = null;
        }
        if (targetClient.callId === callId) {
          targetClient.inCallWith = null;
          targetClient.callId = null;
        }
        targetClient.ws.send(
          JSON.stringify({
            type: 'call:ended',
            from: normalized,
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
              from: normalized,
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
          const peer = onlineClients.get(current.inCallWith);
          if (peer && peer.callId === current.callId) {
            peer.inCallWith = null;
            peer.callId = null;
            if (peer.ws.readyState === WebSocket.OPEN) {
              peer.ws.send(
                JSON.stringify({
                  type: 'call:ended',
                  from: normalized,
                  callId: current.callId,
                  reason: 'peer_disconnected',
                })
              );
            }
          }
        }
        onlineClients.delete(normalized);
        broadcastDirectoryUpdate();
      }
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Raneen WebRTC server listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
