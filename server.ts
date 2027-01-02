import 'dotenv/config';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';
const ROOT_DIR = process.cwd();
const DATA_DIR = path.resolve(ROOT_DIR, '.data');
const AUTH_FILE = path.resolve(DATA_DIR, 'admin-auth.json');

interface AdminAuthRecord {
  username: string;
  salt: string;
  hash: string;
  updatedAt: string;
}

interface SessionRecord {
  username: string;
  createdAt: number;
  expiresAt: number;
}

const SESSION_TTL_MS = 8 * 60 * 60 * 1000;
const sessions = new Map<string, SessionRecord>();

const loginAttempts = new Map<string, { count: number; resetAt: number }>();
const ocrAttempts = new Map<string, { count: number; resetAt: number }>();
const publicOrderAttempts = new Map<string, { count: number; resetAt: number }>();

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

function ensureDataDir(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function getEnvPasscode(): string {
  return (process.env.ADMIN_PASSCODE || '').trim();
}

function hashPassword(password: string, saltHex?: string): { salt: string; hash: string } {
  const salt = saltHex || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash: derived };
}

function safeEqualHex(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  const bufA = Buffer.from(a, 'hex');
  const bufB = Buffer.from(b, 'hex');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function safeEqualStrings(a: string, b: string): boolean {
  const da = crypto.createHash('sha256').update(a).digest();
  const db = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(da, db);
}

function loadAuthRecord(): AdminAuthRecord | null {
  try {
    if (!fs.existsSync(AUTH_FILE)) return null;
    const raw = fs.readFileSync(AUTH_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<AdminAuthRecord>;
    if (
      typeof parsed.username === 'string' &&
      typeof parsed.salt === 'string' &&
      typeof parsed.hash === 'string'
    ) {
      return {
        username: parsed.username,
        salt: parsed.salt,
        hash: parsed.hash,
        updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
      };
    }
    return null;
  } catch {
    return null;
  }
}

function saveAuthRecord(record: AdminAuthRecord): void {
  ensureDataDir();
  const tmpFile = AUTH_FILE + '.tmp';
  fs.writeFileSync(tmpFile, JSON.stringify(record, null, 2), { mode: 0o600 });
  fs.renameSync(tmpFile, AUTH_FILE);
}

function getClientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.length > 0) {
    return fwd.split(',')[0].trim();
  }
  return req.socket.remoteAddress || 'unknown';
}

function checkRateLimit(
  bucket: Map<string, { count: number; resetAt: number }>,
  key: string,
  maxCount: number,
  windowMs: number
): boolean {
  const now = Date.now();
  const existing = bucket.get(key);
  if (!existing || now > existing.resetAt) {
    bucket.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (existing.count >= maxCount) {
    return false;
  }
  existing.count += 1;
  return true;
}

function sweepExpiredRateLimits(bucket: Map<string, { count: number; resetAt: number }>, now = Date.now()): void {
  for (const [key, entry] of bucket.entries()) {
    if (now > entry.resetAt) {
      bucket.delete(key);
    }
  }
}

interface VersionedJsonCache {
  version: number;
  etag: string;
  jsonBuf: Buffer;
  gzipBuf: Buffer;
}

function buildVersionedJsonCache(version: number, payload: unknown): VersionedJsonCache {
  const jsonBuf = Buffer.from(JSON.stringify(payload), 'utf8');
  const gzipBuf = jsonBuf.length > 1024 ? zlib.gzipSync(jsonBuf, { level: 4 }) : jsonBuf;
  return {
    version,
    etag: `"v${version}-${jsonBuf.length}"`,
    jsonBuf,
    gzipBuf,
  };
}

function sendCachedJsonResponse(req: Request, res: Response, cache: VersionedJsonCache): void {
  res.setHeader('ETag', cache.etag);
  res.setHeader('Cache-Control', 'no-cache');
  const ifNoneMatch = req.headers['if-none-match'];
  if (typeof ifNoneMatch === 'string' && ifNoneMatch === cache.etag) {
    res.status(304).end();
    return;
  }
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  const acceptEnc = String(req.headers['accept-encoding'] || '');
  if (cache.gzipBuf !== cache.jsonBuf && /\bgzip\b/i.test(acceptEnc)) {
    res.setHeader('Content-Encoding', 'gzip');
    res.setHeader('Vary', 'Accept-Encoding');
    res.send(cache.gzipBuf);
    return;
  }
  res.send(cache.jsonBuf);
}

function sendCompressedJson(req: Request, res: Response, payload: unknown, statusCode = 200): void {
  const jsonBuf = Buffer.from(JSON.stringify(payload), 'utf8');
  res.status(statusCode);
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  const acceptEnc = String(req.headers['accept-encoding'] || '');
  if (jsonBuf.length > 2048 && /\bgzip\b/i.test(acceptEnc)) {
    zlib.gzip(jsonBuf, { level: 4 }, (err, gz) => {
      if (err) {
        res.send(jsonBuf);
        return;
      }
      res.setHeader('Content-Encoding', 'gzip');
      res.setHeader('Vary', 'Accept-Encoding');
      res.send(gz);
    });
    return;
  }
  res.send(jsonBuf);
}

function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (typeof header !== 'string') return null;
  if (!header.startsWith('Bearer ')) return null;
  const token = header.slice(7).trim();
  return token.length > 10 ? token : null;
}

function getValidSession(req: Request): SessionRecord | null {
  const token = extractBearerToken(req);
  if (!token) return null;
  const session = sessions.get(token);
  if (!session) return null;
  if (Date.now() > session.expiresAt) {
    sessions.delete(token);
    return null;
  }
  return session;
}

function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  const session = getValidSession(req);
  if (!session) {
    res.status(401).json({ ok: false, error: 'Sesi Admin tidak valid atau sudah berakhir.' });
    return;
  }
  next();
}

function validateAppsScriptUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('Format URL Apps Script tidak valid.');
  }
  if (parsed.protocol !== 'https:') {
    throw new Error('URL Apps Script wajib menggunakan HTTPS.');
  }
  const host = parsed.hostname.toLowerCase();
  const isAllowedHost =
    host === 'script.google.com' || host === 'script.googleusercontent.com';
  if (!isAllowedHost) {
    throw new Error('Host tidak diizinkan. Hanya script.google.com yang didukung.');
  }
  if (host === 'script.google.com' && !parsed.pathname.endsWith('/exec')) {
    throw new Error('URL Apps Script harus berakhiran /exec.');
  }
  return parsed;
}

async function fetchAppsScriptSafe(
  targetUrl: string,
  options: { method: 'GET' | 'POST'; body?: string }
): Promise<{ status: number; text: string }> {
  let currentUrl = validateAppsScriptUrl(targetUrl).toString();
  const maxRedirects = 5;

  const timeoutMs = options.method === 'POST' ? 60000 : 45000;

  for (let i = 0; i < maxRedirects; i += 1) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const response = await fetch(currentUrl, {
        method: i === 0 ? options.method : 'GET',
        headers:
          i === 0 && options.method === 'POST'
            ? { 'Content-Type': 'text/plain;charset=utf-8' }
            : { Accept: 'application/json' },
        body: i === 0 && options.method === 'POST' ? options.body : undefined,
        redirect: 'manual',
        signal: ctrl.signal,
      });

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        if (!location) {
          return { status: response.status, text: '' };
        }
        const nextUrl = new URL(location, currentUrl);
        const nextHost = nextUrl.hostname.toLowerCase();
        if (
          nextUrl.protocol !== 'https:' ||
          (nextHost !== 'script.google.com' && nextHost !== 'script.googleusercontent.com')
        ) {
          throw new Error('Redirect menuju host yang tidak diizinkan.');
        }
        currentUrl = nextUrl.toString();
        continue;
      }

      const text = await response.text();
      return { status: response.status, text };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err || '');
      const name = err instanceof Error ? err.name : '';
      if (name === 'AbortError' || name === 'TimeoutError' || /aborted/i.test(msg)) {
        throw new Error(
          'Koneksi ke Google Apps Script terlalu lama (timeout). Pastikan jaringan stabil, tunggu beberapa detik lalu tekan Kirim Data lagi.'
        );
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  throw new Error('Terlalu banyak redirect dari Google Apps Script.');
}

const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(express.json({ limit: '20mb' }));

// Security headers
app.use((_req: Request, res: Response, next: NextFunction) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

const setupSchema = z.object({
  username: z.string().trim().min(3).max(40).regex(/^[a-zA-Z0-9._-]+$/),
  password: z.string().min(8).max(128),
});

const loginSchema = z.object({
  username: z.string().trim().min(1).max(60),
  password: z.string().min(1).max(128),
});

const changePasswordSchema = z.object({
  oldPassword: z.string().min(1).max(128),
  newPassword: z.string().min(8).max(128),
});

const ocrSchema = z.object({
  imageBase64: z.string().min(32).max(8_000_000),
  mimeType: z.enum(['image/jpeg', 'image/png', 'image/webp']).default('image/jpeg'),
  docType: z.enum(['KTP', 'KK']).default('KTP'),
  skipGeometry: z.boolean().optional(),
});

const ocrShiftSchema = z.object({
  imageBase64: z.string().min(32).max(8_000_000),
  mimeType: z.enum(['image/jpeg', 'image/png', 'image/webp']).default('image/jpeg'),
  docType: z.enum(['STRUK', 'TOKEN', 'TRANSFER']),
});

const ocrGoodsReceiptSchema = z.object({
  images: z
    .array(
      z.object({
        imageBase64: z.string().min(32).max(8_000_000),
        mimeType: z.enum(['image/jpeg', 'image/png', 'image/webp']).default('image/jpeg'),
        label: z.string().max(40).optional(),
      })
    )
    .min(1)
    .max(6),
});

const cloudPushSchema = z.object({
  url: z.string().max(500).optional(),
  syncToken: z.string().max(256).optional(),
  tenantId: z.string().max(120).optional(),
  payload: z.record(z.string(), z.unknown()),
});

const cloudPullSchema = z.object({
  url: z.string().max(500).optional(),
  syncToken: z.string().max(256).optional(),
  tenantId: z.string().max(120).optional(),
  sheet: z.string().max(80).optional(),
});

const cloudPingSchema = z.object({
  url: z.string().min(10).max(500),
  tenantId: z.string().max(120).optional(),
});

const cloudInitWorkspaceSchema = z.object({
  url: z.string().max(500).optional(),
  syncToken: z.string().max(256).optional(),
  tenantId: z.string().min(1).max(120),
  coopName: z.string().max(160).optional(),
  coopAddress: z.string().max(320).optional(),
  ownerEmail: z.string().max(180).optional(),
});

const cloudSaveConfigSchema = z.object({
  url: z.string().max(500).optional(),
  syncToken: z.string().max(256).optional(),
  tenantId: z.string().min(1).max(120),
  config: z.record(z.string(), z.unknown()),
});

const cloudMarketplaceOrdersSchema = z.object({
  url: z.string().max(500).optional(),
  syncToken: z.string().max(256).optional(),
  tenantId: z.string().max(120).optional(),
});

const cloudMarketplaceCompleteSchema = z.object({
  url: z.string().max(500).optional(),
  syncToken: z.string().max(256).optional(),
  tenantId: z.string().max(120).optional(),
  orderId: z.string().min(1).max(120),
  posRefId: z.string().min(1).max(120),
  processedBy: z.string().max(120).optional(),
  statusOrder: z.enum(['SELESAI', 'DIPROSES', 'BATAL']).default('SELESAI'),
});

function isSafeExternalHttpUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 500) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

const cloudPublishCatalogSchema = z.object({
  url: z.string().max(500).optional(),
  syncToken: z.string().max(256).optional(),
  tenantId: z.string().max(120).optional(),
  rows: z.array(z.record(z.string(), z.unknown())).min(1).max(1000),
});

const cloudTestCatalogSchema = z.object({
  url: z.string().max(500).optional(),
  tenantId: z.string().max(120).optional(),
});

const cloudSaveMartLinkSchema = z.object({
  martAppUrl: z.string().max(500).optional().default(''),
  martProfile: z
    .object({
      tenantId: z.string().max(120),
      coopName: z.string().max(160),
      coopTagline: z.string().max(240).optional().default(''),
      coopAddress: z.string().max(320).optional().default(''),
      themeColor: z.string().max(20).optional().default('#1B5E20'),
      accentColor: z.string().max(20).optional().default('#D4A017'),
    })
    .optional(),
});

const publicOrderSchema = z.object({
  tenantId: z.string().max(120).optional(),
  customerName: z.string().trim().min(1).max(120).optional(),
  nama_pembeli: z.string().trim().min(1).max(120).optional(),
  customerPhone: z.string().trim().max(40).optional(),
  no_hp: z.string().trim().max(40).optional(),
  customerAddress: z.string().trim().max(400).optional(),
  alamat: z.string().trim().max(400).optional(),
  paymentMethod: z.string().trim().max(60).optional(),
  metode_bayar: z.string().trim().max(60).optional(),
  notes: z.string().trim().max(400).optional(),
  catatan: z.string().trim().max(400).optional(),
  deliveryMode: z.string().trim().max(20).optional(),
  delivery_mode: z.string().trim().max(20).optional(),
  distanceKm: z.number().finite().nonnegative().max(500).optional(),
  distance_km: z.number().finite().nonnegative().max(500).optional(),
  deliveryFee: z.number().finite().nonnegative().max(10_000_000).optional(),
  delivery_fee: z.number().finite().nonnegative().max(10_000_000).optional(),
  ongkir: z.number().finite().nonnegative().max(10_000_000).optional(),
  items: z
    .array(
      z.object({
        productId: z.string().max(120).optional(),
        product_id: z.string().max(120).optional(),
        id: z.string().max(120).optional(),
        sku: z.string().max(80).optional(),
        name: z.string().max(160).optional(),
        nama: z.string().max(160).optional(),
        qty: z.number().finite().positive().max(10000),
        price: z.number().finite().nonnegative().optional(),
        harga: z.number().finite().nonnegative().optional(),
      })
    )
    .min(1)
    .max(100),
});

// Auth routes
app.get('/api/auth/status', (req: Request, res: Response) => {
  const usesEnvPasscode = getEnvPasscode().length > 0;
  const record = loadAuthRecord();
  const session = getValidSession(req);
  res.json({
    ok: true,
    needsSetup: !usesEnvPasscode && !record,
    usesEnvPasscode,
    authenticated: Boolean(session),
    username: session ? session.username : null,
  });
});

app.post('/api/auth/setup', (req: Request, res: Response) => {
  if (getEnvPasscode().length > 0) {
    res.status(409).json({
      ok: false,
      error: 'ADMIN_PASSCODE sudah dikonfigurasi di server.',
    });
    return;
  }
  if (loadAuthRecord()) {
    res.status(409).json({
      ok: false,
      error: 'Akun Admin sudah pernah dibuat. Silakan login.',
    });
    return;
  }
  const parsed = setupSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      ok: false,
      error: 'Username minimal 3 karakter (huruf/angka/._-) dan password minimal 8 karakter.',
    });
    return;
  }
  const { salt, hash } = hashPassword(parsed.data.password);
  const record: AdminAuthRecord = {
    username: parsed.data.username,
    salt,
    hash,
    updatedAt: new Date().toISOString(),
  };
  saveAuthRecord(record);
  const token = crypto.randomBytes(32).toString('hex');
  const now = Date.now();
  sessions.set(token, {
    username: record.username,
    createdAt: now,
    expiresAt: now + SESSION_TTL_MS,
  });
  res.status(201).json({
    ok: true,
    token,
    username: record.username,
  });
});

app.post('/api/auth/login', (req: Request, res: Response) => {
  const ip = getClientIp(req);
  if (!checkRateLimit(loginAttempts, ip, 10, 15 * 60 * 1000)) {
    res.status(429).json({
      ok: false,
      error: 'Terlalu banyak percobaan login. Coba lagi dalam 15 menit.',
    });
    return;
  }
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'Username dan password wajib diisi.' });
    return;
  }

  const envPass = getEnvPasscode();
  if (envPass.length > 0) {
    const valid =
      parsed.data.username.toLowerCase() === 'admin' &&
      safeEqualStrings(parsed.data.password, envPass);
    if (!valid) {
      res.status(401).json({ ok: false, error: 'Username atau password Admin salah.' });
      return;
    }
    loginAttempts.delete(ip);
    const token = crypto.randomBytes(32).toString('hex');
    const now = Date.now();
    sessions.set(token, { username: 'admin', createdAt: now, expiresAt: now + SESSION_TTL_MS });
    res.json({ ok: true, token, username: 'admin' });
    return;
  }

  const record = loadAuthRecord();
  if (!record) {
    res.status(412).json({
      ok: false,
      needsSetup: true,
      error: 'Akun Admin belum diatur. Buat password Admin terlebih dahulu.',
    });
    return;
  }
  const { hash } = hashPassword(parsed.data.password, record.salt);
  const userMatches = safeEqualStrings(parsed.data.username, record.username);
  const passMatches = safeEqualHex(hash, record.hash);
  if (!userMatches || !passMatches) {
    res.status(401).json({ ok: false, error: 'Username atau password Admin salah.' });
    return;
  }
  loginAttempts.delete(ip);
  const token = crypto.randomBytes(32).toString('hex');
  const now = Date.now();
  sessions.set(token, {
    username: record.username,
    createdAt: now,
    expiresAt: now + SESSION_TTL_MS,
  });
  res.json({ ok: true, token, username: record.username });
});

app.post('/api/auth/logout', (req: Request, res: Response) => {
  const token = extractBearerToken(req);
  if (token) sessions.delete(token);
  res.json({ ok: true });
});

app.post('/api/auth/change-password', requireAdmin, (req: Request, res: Response) => {
  if (getEnvPasscode().length > 0) {
    res.status(400).json({
      ok: false,
      error: 'Password dikelola melalui environment variable ADMIN_PASSCODE di server.',
    });
    return;
  }
  const parsed = changePasswordSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      ok: false,
      error: 'Password baru minimal 8 karakter.',
    });
    return;
  }
  const record = loadAuthRecord();
  if (!record) {
    res.status(404).json({ ok: false, error: 'Akun Admin tidak ditemukan.' });
    return;
  }
  const oldDerived = hashPassword(parsed.data.oldPassword, record.salt);
  if (!safeEqualHex(oldDerived.hash, record.hash)) {
    res.status(401).json({ ok: false, error: 'Password lama tidak sesuai.' });
    return;
  }
  const next = hashPassword(parsed.data.newPassword);
  saveAuthRecord({
    username: record.username,
    salt: next.salt,
    hash: next.hash,
    updatedAt: new Date().toISOString(),
  });
  res.json({ ok: true });
});

// Shared Gemini Vision JSON OCR helper with transient retry & lite fallback
const OCR_MODELS = ['gemini-helium', 'gemini-3.5-flash-lite'] as const;

function isTransientAiError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || '');
  return /\b(429|500|502|503|504)\b|high demand|overloaded|temporarily|rate limit|unavailable/i.test(msg);
}

function parseRupiahDigits(raw: unknown): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return Math.max(0, Math.round(raw));
  }
  const str = String(raw || '').trim();
  if (!str) return 0;
  // Strip currency label and spaces
  let cleaned = str.replace(/rp\.?/gi, '').replace(/\s+/g, '');
  // Drop trailing decimal cents such as ,00 or .00
  cleaned = cleaned.replace(/[.,]\d{2}$/, '');
  const digits = cleaned.replace(/\D/g, '');
  const num = Number(digits);
  return Number.isFinite(num) && num >= 0 ? Math.round(num) : 0;
}

function parseKwhText(raw: unknown): string {
  const str = String(raw || '').trim();
  if (!str) return '';
  const match = str.match(/(\d+(?:[.,]\d{1,2})?)/);
  if (!match) return '';
  const normalized = match[1].replace(',', '.');
  const num = Number(normalized);
  if (!Number.isFinite(num) || num < 0) return '';
  return `${normalized} kWh`;
}

async function runGeminiJsonOcr<T>(params: {
  systemInstruction: string;
  prompt: string;
  mimeType?: 'image/jpeg' | 'image/png' | 'image/webp';
  rawB64?: string;
  images?: Array<{ mimeType: 'image/jpeg' | 'image/png' | 'image/webp'; rawB64: string }>;
  schema: Record<string, unknown>;
  thinkingLevel?: 'minimal' | 'low';
}): Promise<{ ok: true; data: T; model: string } | { ok: false; error: string }> {
  const imageBlocks =
    params.images && params.images.length > 0
      ? params.images.map((img) => ({
          type: 'image' as const,
          mime_type: img.mimeType,
          data: img.rawB64,
        }))
      : params.rawB64
        ? [
            {
              type: 'image' as const,
              mime_type: params.mimeType ?? 'image/jpeg',
              data: params.rawB64,
            },
          ]
        : [];
  if (imageBlocks.length === 0) {
    return { ok: false, error: 'Tidak ada gambar dokumen untuk diproses.' };
  }

  let lastError = 'Gagal memproses OCR';
  for (let attempt = 0; attempt < OCR_MODELS.length; attempt++) {
    const model = OCR_MODELS[attempt];
    try {
      const level =
        model === 'gemini-3.5-flash-lite'
          ? 'minimal'
          : (params.thinkingLevel ?? 'low');
      const interaction = await ai.interactions.create({
        model,
        store: false,
        system_instruction: params.systemInstruction,
        input: [
          ...imageBlocks,
          {
            type: 'text',
            text: params.prompt,
          },
        ],
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: params.schema,
        },
        generation_config: { thinking_level: level },
      });

      const text = interaction.output_text?.trim() || '{}';
      try {
        const parsedJson = JSON.parse(text) as T;
        return { ok: true, data: parsedJson, model };
      } catch {
        return {
          ok: false,
          error: 'Respons OCR tidak berformat JSON valid. Silakan isi manual.',
        };
      }
    } catch (err) {
      lastError = err instanceof Error ? err.message : 'Gagal memproses OCR';
      if (isTransientAiError(err) && attempt < OCR_MODELS.length - 1) {
        await new Promise((r) => setTimeout(r, 900));
        continue;
      }
      break;
    }
  }
  return { ok: false, error: `Gagal memproses OCR: ${lastError}` };
}

// Server-side OCR KTP / KK via Gemini Interactions API
app.post('/api/ocr-ktp', async (req: Request, res: Response) => {
  const ip = getClientIp(req);
  if (!checkRateLimit(ocrAttempts, ip, 20, 60 * 1000)) {
    res.status(429).json({
      ok: false,
      error: 'Terlalu banyak permintaan OCR. Tunggu sebentar lalu coba lagi.',
    });
    return;
  }

  if (!process.env.GEMINI_API_KEY) {
    res.status(503).json({
      ok: false,
      error: 'Layanan OCR belum aktif karena GEMINI_API_KEY belum tersedia di server. Silakan isi manual.',
    });
    return;
  }

  const parsed = ocrSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      ok: false,
      error: 'Data gambar OCR tidak valid atau ukuran terlalu besar.',
    });
    return;
  }

  const rawB64 = parsed.data.imageBase64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
  const includeGeometry = !parsed.data.skipGeometry;
  const docLabel = parsed.data.docType === 'KK' ? 'Kartu Keluarga (KK)' : 'KTP';
  const basePrompt =
    parsed.data.docType === 'KK'
      ? 'Ekstrak data dari foto Kartu Keluarga (KK) Indonesia ini meski foto dalam posisi miring, vertikal, atau terbalik: nomor KK (16 digit angka), NIK kepala keluarga jika terlihat (16 digit angka), nama kepala keluarga, dan alamat lengkap (jalan/dusun, RT/RW, desa/kelurahan, kecamatan). Jika suatu kolom tidak terbaca jelas, kembalikan string kosong.'
      : 'Ekstrak data dari foto KTP Indonesia ini meski foto dalam posisi miring, vertikal, atau terbalik: NIK (16 digit angka), nama lengkap, dan alamat lengkap (jalan/dusun, RT/RW, desa/kelurahan, kecamatan). Jika suatu kolom tidak terbaca jelas, kembalikan string kosong.';
  const geometryPrompt = includeGeometry
    ? ` Selain itu, tentukan: (1) rotationCw (0, 90, 180, atau 270): berapa derajat SEARAH JARUM JAM gambar asli harus diputar agar teks ${docLabel} menjadi horizontal tegak normal terbaca dari kiri ke kanan (0 jika sudah tegak, 90 jika kepala kartu di kiri, 180 jika terbalik, 270 jika kepala kartu di kanan); (2) boxYmin, boxXmin, boxYmax, boxXmax (bilangan bulat 0 sampai 1000): koordinat kotak pembatas dokumen ${docLabel} pada gambar asli yang melingkupi seluruh kartu/lembar tanpa memotong teks.`
    : '';

  const result = await runGeminiJsonOcr<{
    nik?: string;
    kk?: string;
    nama?: string;
    alamat?: string;
    rotationCw?: number;
    boxYmin?: number;
    boxXmin?: number;
    boxYmax?: number;
    boxXmax?: number;
  }>({
    systemInstruction:
      'Anda adalah pembaca OCR dokumen kependudukan Indonesia yang teliti dan mampu membaca dokumen dalam orientasi apapun (tegak, miring 90/270 derajat, maupun terbalik 180 derajat). Kembalikan hanya data yang benar-benar terlihat tanpa menebak angka. Hasilkan JSON sesuai skema.',
    prompt: basePrompt + geometryPrompt,
    mimeType: parsed.data.mimeType,
    rawB64,
    thinkingLevel: 'minimal',
    schema: includeGeometry
      ? {
          type: 'object',
          properties: {
            nik: { type: 'string', description: '16 digit angka NIK tanpa spasi' },
            kk: { type: 'string', description: '16 digit angka No KK tanpa spasi' },
            nama: { type: 'string', description: 'Nama lengkap sesuai dokumen' },
            alamat: { type: 'string', description: 'Alamat lengkap singkat' },
            rotationCw: {
              type: 'integer',
              description: 'Derajat putaran searah jarum jam agar tegak normal: 0, 90, 180, atau 270',
            },
            boxYmin: { type: 'integer', description: 'Batas atas dokumen pada gambar asli (0..1000)' },
            boxXmin: { type: 'integer', description: 'Batas kiri dokumen pada gambar asli (0..1000)' },
            boxYmax: { type: 'integer', description: 'Batas bawah dokumen pada gambar asli (0..1000)' },
            boxXmax: { type: 'integer', description: 'Batas kanan dokumen pada gambar asli (0..1000)' },
          },
          required: [
            'nik',
            'kk',
            'nama',
            'alamat',
            'rotationCw',
            'boxYmin',
            'boxXmin',
            'boxYmax',
            'boxXmax',
          ],
        }
      : {
          type: 'object',
          properties: {
            nik: { type: 'string', description: '16 digit angka NIK tanpa spasi' },
            kk: { type: 'string', description: '16 digit angka No KK tanpa spasi' },
            nama: { type: 'string', description: 'Nama lengkap sesuai dokumen' },
            alamat: { type: 'string', description: 'Alamat lengkap singkat' },
          },
          required: ['nik', 'kk', 'nama', 'alamat'],
        },
  });

  if (!result.ok) {
    res.status(502).json({ ok: false, error: result.error });
    return;
  }

  const rawRot = Number(result.data.rotationCw) || 0;
  const rotationCw = (((Math.round(rawRot / 90) * 90) % 360) + 360) % 360;
  const ymin = Number(result.data.boxYmin);
  const xmin = Number(result.data.boxXmin);
  const ymax = Number(result.data.boxYmax);
  const xmax = Number(result.data.boxXmax);
  const hasValidBox =
    includeGeometry &&
    Number.isFinite(ymin) &&
    Number.isFinite(xmin) &&
    Number.isFinite(ymax) &&
    Number.isFinite(xmax) &&
    ymin >= 0 &&
    xmin >= 0 &&
    ymax <= 1000 &&
    xmax <= 1000 &&
    xmax - xmin >= 120 &&
    ymax - ymin >= 120;

  res.json({
    ok: true,
    model: result.model,
    data: {
      nik: String(result.data.nik || '').replace(/\D/g, '').slice(0, 16),
      kk: String(result.data.kk || '').replace(/\D/g, '').slice(0, 16),
      nama: String(result.data.nama || '').trim().slice(0, 120),
      alamat: String(result.data.alamat || '').trim().slice(0, 240),
      rotationCw,
      cropBox: hasValidBox
        ? {
            ymin: Math.round(ymin),
            xmin: Math.round(xmin),
            ymax: Math.round(ymax),
            xmax: Math.round(xmax),
          }
        : null,
    },
  });
});

// Server-side Admin/Manager-only full OCR for Employee KTP & KK dossier
app.post('/api/ocr-employee-doc', requireAdmin, async (req: Request, res: Response) => {
  const ip = getClientIp(req);
  if (!checkRateLimit(ocrAttempts, ip, 20, 60 * 1000)) {
    res.status(429).json({
      ok: false,
      error: 'Terlalu banyak permintaan OCR. Tunggu sebentar lalu coba lagi.',
    });
    return;
  }

  if (!process.env.GEMINI_API_KEY) {
    res.status(503).json({
      ok: false,
      error: 'Layanan OCR belum aktif karena GEMINI_API_KEY belum tersedia di server. Silakan isi manual.',
    });
    return;
  }

  const parsed = ocrSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      ok: false,
      error: 'Data gambar dokumen karyawan tidak valid atau terlalu besar.',
    });
    return;
  }

  const rawB64 = parsed.data.imageBase64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
  const isKk = parsed.data.docType === 'KK';
  const prompt = isKk
    ? 'Ekstrak seluruh informasi yang terbaca jelas dari foto Kartu Keluarga (KK) Indonesia ini meski miring, vertikal, atau terbalik: noKk (16 digit angka), namaKepalaKeluarga, alamatKtp (jalan/dusun tanpa RT/RW bila terpisah), rtRw, kelurahan, kecamatan, kotaKabupaten, kodePos, serta nik/nama/tempatLahir/tanggalLahir/jenisKelamin/agama/statusPerkawinan/pendidikan untuk baris kepala keluarga atau anggota pertama jika jelas. Kembalikan string kosong jika tidak terbaca.'
    : 'Ekstrak seluruh informasi yang terbaca jelas dari foto e-KTP Indonesia ini meski miring, vertikal, atau terbalik: nik (16 digit angka), nama lengkap, tempatLahir, tanggalLahir (format YYYY-MM-DD jika lengkap), jenisKelamin ("Laki-laki" atau "Perempuan"), golonganDarah, alamatKtp (jalan/dusun), rtRw (mis. 001/002), kelurahan, kecamatan, kotaKabupaten, agama, statusPerkawinan. Kembalikan string kosong jika tidak terbaca.';

  const result = await runGeminiJsonOcr<{
    nik?: string;
    noKk?: string;
    nama?: string;
    namaKepalaKeluarga?: string;
    tempatLahir?: string;
    tanggalLahir?: string;
    jenisKelamin?: string;
    golonganDarah?: string;
    agama?: string;
    statusPerkawinan?: string;
    pendidikan?: string;
    alamatKtp?: string;
    rtRw?: string;
    kelurahan?: string;
    kecamatan?: string;
    kotaKabupaten?: string;
    kodePos?: string;
  }>({
    systemInstruction:
      'Anda adalah pembaca OCR dokumen HR & kependudukan Indonesia yang sangat teliti. Kembalikan hanya data yang benar-benar terlihat di dokumen tanpa menebak angka atau teks. Hasilkan JSON sesuai skema.',
    prompt,
    mimeType: parsed.data.mimeType,
    rawB64,
    thinkingLevel: 'low',
    schema: {
      type: 'object',
      properties: {
        nik: { type: 'string' },
        noKk: { type: 'string' },
        nama: { type: 'string' },
        namaKepalaKeluarga: { type: 'string' },
        tempatLahir: { type: 'string' },
        tanggalLahir: { type: 'string', description: 'YYYY-MM-DD jika terbaca lengkap' },
        jenisKelamin: { type: 'string', description: 'Laki-laki, Perempuan, atau string kosong' },
        golonganDarah: { type: 'string' },
        agama: { type: 'string' },
        statusPerkawinan: { type: 'string' },
        pendidikan: { type: 'string' },
        alamatKtp: { type: 'string' },
        rtRw: { type: 'string' },
        kelurahan: { type: 'string' },
        kecamatan: { type: 'string' },
        kotaKabupaten: { type: 'string' },
        kodePos: { type: 'string' },
      },
      required: [
        'nik',
        'noKk',
        'nama',
        'namaKepalaKeluarga',
        'tempatLahir',
        'tanggalLahir',
        'jenisKelamin',
        'golonganDarah',
        'agama',
        'statusPerkawinan',
        'pendidikan',
        'alamatKtp',
        'rtRw',
        'kelurahan',
        'kecamatan',
        'kotaKabupaten',
        'kodePos',
      ],
    },
  });

  if (!result.ok) {
    res.status(502).json({ ok: false, error: result.error });
    return;
  }

  const d = result.data;
  const jkRaw = String(d.jenisKelamin || '').toLowerCase();
  const jenisKelamin = jkRaw.includes('perempuan') || jkRaw === 'p'
    ? 'Perempuan'
    : jkRaw.includes('laki') || jkRaw === 'l'
      ? 'Laki-laki'
      : '';
  const tglRaw = String(d.tanggalLahir || '').trim();
  const tanggalLahir = /^\d{4}-\d{2}-\d{2}$/.test(tglRaw) ? tglRaw : '';

  res.json({
    ok: true,
    model: result.model,
    data: {
      nik: String(d.nik || '').replace(/\D/g, '').slice(0, 16),
      noKk: String(d.noKk || '').replace(/\D/g, '').slice(0, 16),
      nama: String(d.nama || '').trim().slice(0, 120),
      namaKepalaKeluarga: String(d.namaKepalaKeluarga || '').trim().slice(0, 120),
      tempatLahir: String(d.tempatLahir || '').trim().slice(0, 80),
      tanggalLahir,
      jenisKelamin,
      golonganDarah: String(d.golonganDarah || '').trim().slice(0, 8),
      agama: String(d.agama || '').trim().slice(0, 40),
      statusPerkawinan: String(d.statusPerkawinan || '').trim().slice(0, 40),
      pendidikan: String(d.pendidikan || '').trim().slice(0, 60),
      alamatKtp: String(d.alamatKtp || '').trim().slice(0, 220),
      rtRw: String(d.rtRw || '').trim().slice(0, 20),
      kelurahan: String(d.kelurahan || '').trim().slice(0, 80),
      kecamatan: String(d.kecamatan || '').trim().slice(0, 80),
      kotaKabupaten: String(d.kotaKabupaten || '').trim().slice(0, 80),
      kodePos: String(d.kodePos || '').replace(/\D/g, '').slice(0, 10),
    },
  });
});

// Server-side OCR for Close Shift receipt (STRUK) & PLN electricity token meter (TOKEN)
app.post('/api/ocr-shift', async (req: Request, res: Response) => {
  const ip = getClientIp(req);
  if (!checkRateLimit(ocrAttempts, ip, 25, 60 * 1000)) {
    res.status(429).json({
      ok: false,
      error: 'Terlalu banyak permintaan OCR. Tunggu sebentar lalu coba lagi.',
    });
    return;
  }

  if (!process.env.GEMINI_API_KEY) {
    res.status(503).json({
      ok: false,
      error: 'Layanan OCR belum aktif karena GEMINI_API_KEY belum tersedia di server. Silakan isi manual.',
    });
    return;
  }

  const parsed = ocrShiftSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      ok: false,
      error: 'Data gambar OCR Close Shift tidak valid atau ukuran terlalu besar.',
    });
    return;
  }

  const rawB64 = parsed.data.imageBase64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');

  if (parsed.data.docType === 'STRUK') {
    const result = await runGeminiJsonOcr<{
      nilaiStruk?: string;
      totalKas?: string;
      totalQris?: string;
      totalOmset?: string;
      ringkasan?: string;
    }>({
      systemInstruction:
        'Anda adalah pembaca OCR struk tutup shift / Z-report / settlement kasir Indonesia yang sangat teliti. Abaikan overlay watermark GPS di bagian bawah foto jika ada. Baca hanya angka Rupiah yang benar-benar tercetak pada struk tanpa menebak. Hasilkan JSON sesuai skema.',
      prompt:
        'Ekstrak data dari foto struk Close Shift / rekap kasir / Z-report ini dalam digit angka Rupiah bulat saja tanpa simbol/titik/koma (contoh "1250000"), atau string kosong jika tidak tercetak: (1) nilaiStruk: total akhir / grand total / jumlah setoran pada struk, (2) totalKas: total kas / tunai / cash pada struk, (3) totalQris: total QRIS / non-tunai / pembayaran QR pada struk, (4) totalOmset: total omset / total penjualan / total sales pada struk, (5) ringkasan: teks singkat tanggal/jam atau label total yang terbaca pada struk.',
      mimeType: parsed.data.mimeType,
      rawB64,
      schema: {
        type: 'object',
        properties: {
          nilaiStruk: { type: 'string', description: 'Total nilai akhir struk close shift dalam digit angka Rupiah bulat' },
          totalKas: { type: 'string', description: 'Total kas / tunai / cash pada struk dalam angka bulat' },
          totalQris: { type: 'string', description: 'Total QRIS / non-tunai pada struk dalam angka bulat' },
          totalOmset: { type: 'string', description: 'Total omset / total penjualan pada struk dalam angka bulat' },
          ringkasan: { type: 'string', description: 'Ringkasan singkat label total atau waktu di struk' },
        },
        required: ['nilaiStruk', 'totalKas', 'totalQris', 'totalOmset', 'ringkasan'],
      },
    });

    if (!result.ok) {
      res.status(502).json({ ok: false, error: result.error });
      return;
    }

    const nilaiStruk = parseRupiahDigits(result.data.nilaiStruk);
    const totalKas = parseRupiahDigits(result.data.totalKas);
    const totalQris = parseRupiahDigits(result.data.totalQris);
    const totalOmset = parseRupiahDigits(result.data.totalOmset);

    res.json({
      ok: true,
      model: result.model,
      data: {
        nilaiStruk,
        totalKas,
        totalQris,
        totalOmset,
        tunai: totalKas,
        nonTunai: totalQris,
        ringkasan: String(result.data.ringkasan || '').trim().slice(0, 180),
      },
    });
    return;
  }

  if (parsed.data.docType === 'TOKEN') {
    const result = await runGeminiJsonOcr<{
      sisaToken?: string;
      nomorMeter?: string;
      ringkasan?: string;
    }>({
      systemInstruction:
        'Anda adalah pembaca OCR layar meteran listrik prabayar (token PLN kWh) Indonesia yang sangat teliti. PENTING: Abaikan teks watermark "GPS Map Camera" atau teks catatan "Token Listrik · Sisa ..." di bagian bawah foto. Baca HANYA angka yang tampil langsung di layar LCD meteran listrik fisik tanpa menebak. Hasilkan JSON sesuai skema.',
      prompt:
        'Ekstrak data dari layar LCD meteran listrik prabayar (token PLN) pada foto ini: (1) sisaToken: angka sisa kWh yang tampil di layar LCD meteran (contoh "42.5" atau "128.35"), (2) nomorMeter: nomor ID/serial meteran jika terlihat jelas (digit angka saja, atau string kosong), (3) ringkasan: keterangan singkat kondisi tampilan layar (misal angka dan satuan kWh). Jika tidak terbaca jelas, kembalikan string kosong.',
      mimeType: parsed.data.mimeType,
      rawB64,
      schema: {
        type: 'object',
        properties: {
          sisaToken: { type: 'string', description: 'Angka sisa token kWh di layar LCD meteran fisik, misal 42.5' },
          nomorMeter: { type: 'string', description: 'Nomor meteran listrik jika terlihat jelas' },
          ringkasan: { type: 'string', description: 'Ringkasan singkat angka yang terbaca di LCD meteran' },
        },
        required: ['sisaToken', 'nomorMeter', 'ringkasan'],
      },
    });

    if (!result.ok) {
      res.status(502).json({ ok: false, error: result.error });
      return;
    }

    res.json({
      ok: true,
      model: result.model,
      data: {
        sisaToken: parseKwhText(result.data.sisaToken),
        nomorMeter: String(result.data.nomorMeter || '').replace(/\D/g, '').slice(0, 20),
        ringkasan: String(result.data.ringkasan || '').trim().slice(0, 180),
      },
    });
    return;
  }

  // docType === 'TRANSFER' (digunakan untuk Transfer Bank maupun QRIS di POS & Close Shift)
  const transferResult = await runGeminiJsonOcr<{
    nominalTransfer?: string;
    kodeTransaksi?: string;
    bankAtauAplikasi?: string;
    waktuTransfer?: string;
    namaPengirim?: string;
    namaPenerima?: string;
    statusTransaksi?: string;
    ringkasan?: string;
  }>({
    systemInstruction:
      'Anda adalah pembaca OCR bukti transfer bank dan struk/notifikasi QRIS Indonesia (BRI/BRImo, BCA/m-BCA, Mandiri/Livin, BNI, BSI, BTN, QRIS statis/dinamis, struk EDC QRIS, Dana, OVO, GoPay, ShopeePay, LinkAja, mutasi rekening) yang sangat teliti. PENTING: Abaikan teks overlay watermark "GPS Map Camera" atau teks catatan di bagian bawah foto. Baca HANYA data dan angka yang benar-benar tercetak pada struk/bukti pembayaran tanpa menebak. Hasilkan JSON sesuai skema.',
    prompt:
      'Ekstrak data transaksi dari foto bukti Transfer Bank atau QRIS ini dalam JSON: (1) nominalTransfer: nominal pembayaran/transfer utama dalam digit angka Rupiah bulat saja tanpa simbol/titik/koma maupun sen ",00"/".00" (contoh "250000"; utamakan Total/Nominal Transaksi/Jumlah Bayar di atas biaya admin); (2) kodeTransaksi: nomor referensi, No. Ref, RRN, ID Transaksi, Approval Code, Trace No, atau Kode Pembayaran yang tertera (contoh "436119820411" atau "REF-123456"); (3) bankAtauAplikasi: nama bank atau aplikasi/e-wallet/issuer QRIS (contoh "BRImo", "BCA", "QRIS GoPay", "QRIS Dana", "EDC BRI"); (4) waktuTransfer: tanggal & jam transaksi yang tercetak di struk; (5) namaPengirim: nama pengirim / pembeli / pemilik rekening atau akun jika terlihat; (6) namaPenerima: nama penerima / merchant / toko tujuan jika terlihat; (7) statusTransaksi: status di struk (misal "Berhasil", "Sukses", "Lunas"); (8) ringkasan: keterangan singkat lainnya/berita transfer jika ada. Kembalikan string kosong "" untuk field yang tidak terlihat.',
    mimeType: parsed.data.mimeType,
    rawB64,
    thinkingLevel: 'minimal',
    schema: {
      type: 'object',
      properties: {
        nominalTransfer: {
          type: 'string',
          description: 'Nominal transaksi dalam digit angka Rupiah bulat saja tanpa sen, misal 250000',
        },
        kodeTransaksi: {
          type: 'string',
          description: 'Kode transaksi, nomor referensi, RRN, approval code, atau ID transaksi pada struk',
        },
        bankAtauAplikasi: {
          type: 'string',
          description: 'Nama bank, aplikasi e-wallet, atau issuer QRIS yang tertera',
        },
        waktuTransfer: {
          type: 'string',
          description: 'Tanggal dan jam transaksi yang tertera di struk pembayaran',
        },
        namaPengirim: {
          type: 'string',
          description: 'Nama pengirim, pembayar, atau akun sumber dana jika terlihat',
        },
        namaPenerima: {
          type: 'string',
          description: 'Nama penerima atau merchant tujuan jika terlihat',
        },
        statusTransaksi: {
          type: 'string',
          description: 'Status transaksi pada struk, misal Berhasil atau Sukses',
        },
        ringkasan: {
          type: 'string',
          description: 'Ringkasan singkat tujuan, berita acara, atau catatan transaksi',
        },
      },
      required: [
        'nominalTransfer',
        'kodeTransaksi',
        'bankAtauAplikasi',
        'waktuTransfer',
        'namaPengirim',
        'namaPenerima',
        'statusTransaksi',
        'ringkasan',
      ],
    },
  });

  if (!transferResult.ok) {
    res.status(502).json({ ok: false, error: transferResult.error });
    return;
  }

  const cleanField = (val: unknown, maxLen: number) => String(val || '').trim().slice(0, maxLen);
  res.json({
    ok: true,
    model: transferResult.model,
    data: {
      nominalTransfer: parseRupiahDigits(transferResult.data.nominalTransfer),
      kodeTransaksi: cleanField(transferResult.data.kodeTransaksi, 80),
      bankAtauAplikasi: cleanField(transferResult.data.bankAtauAplikasi, 80),
      waktuTransfer: cleanField(transferResult.data.waktuTransfer, 80),
      namaPengirim: cleanField(transferResult.data.namaPengirim, 80),
      namaPenerima: cleanField(transferResult.data.namaPenerima, 80),
      statusTransaksi: cleanField(transferResult.data.statusTransaksi, 40),
      ringkasan: cleanField(transferResult.data.ringkasan, 180),
    },
  });
});

// Server-side OCR for Goods Receipt (STB / Faktur / Surat Jalan) multi-page documents
app.post('/api/ocr-goods-receipt', async (req: Request, res: Response) => {
  const ip = getClientIp(req);
  if (!checkRateLimit(ocrAttempts, ip, 20, 60 * 1000)) {
    res.status(429).json({
      ok: false,
      error: 'Terlalu banyak permintaan scan dokumen. Tunggu sebentar lalu coba lagi.',
    });
    return;
  }

  if (!process.env.GEMINI_API_KEY) {
    res.status(503).json({
      ok: false,
      error: 'Layanan baca otomatis faktur belum aktif karena GEMINI_API_KEY belum tersedia di server. Silakan isi manual.',
    });
    return;
  }

  const parsed = ocrGoodsReceiptSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      ok: false,
      error: 'Data foto faktur/STB tidak valid atau ukuran terlalu besar (maks. 6 halaman).',
    });
    return;
  }

  const preparedImages = parsed.data.images.map((img) => ({
    mimeType: img.mimeType,
    rawB64: img.imageBase64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, ''),
  }));

  const ocrResult = await runGeminiJsonOcr<{
    docType?: string;
    docNumber?: string;
    receivedDate?: string;
    receivedTime?: string;
    supplier?: string;
    courier?: string;
    totalAmount?: number | string;
    notes?: string;
    items?: Array<{
      productName?: string;
      qty?: number | string;
      unit?: string;
      unitPrice?: number | string;
      subtotal?: number | string;
      batch?: string;
      expDate?: string;
      note?: string;
    }>;
  }>({
    systemInstruction:
      'Anda adalah pembaca OCR faktur, nota, surat jalan, dan STB (Surat Terima Barang) Indonesia yang sangat teliti (termasuk kertas karbon, hasil dot-matrix, foto miring, dan tulisan tangan). PENTING: (1) Baca hanya data yang benar-benar tercetak/tertulis di dokumen tanpa menebak. (2) Jika ada beberapa halaman foto, gabungkan seluruh baris barang tanpa menduplikasi item yang sama dari halaman beririsan. (3) JANGAN menilai atau menentukan kondisi/quality fisik barang karena itu akan diisi manual oleh petugas. Hasilkan JSON sesuai skema.',
    prompt:
      'Ekstrak data dari foto dokumen Faktur / Surat Jalan / STB berikut dalam JSON:\n' +
      '- docType: salah satu dari "STB", "Faktur", "STB & Faktur", atau "" jika tidak jelas.\n' +
      '- docNumber: nomor faktur / no. invoice / no. surat jalan / no. STB.\n' +
      '- receivedDate: tanggal dokumen format YYYY-MM-DD (kosongkan "" jika tidak lengkap/tidak terbaca).\n' +
      '- receivedTime: jam dokumen format HH:mm (kosongkan "" jika tidak tertera).\n' +
      '- supplier: nama supplier / distributor / perusahaan pengirim / toko asal (jika ada nomor telepon singkat tidak perlu disertakan).\n' +
      '- courier: nama supir / kurir / pengantar / ekspedisi jika tertulis terpisah (kosongkan "" jika tidak ada).\n' +
      '- totalAmount: total akhir / grand total tagihan pada faktur dalam digit angka Rupiah bulat tanpa simbol/titik/koma maupun sen ",00"/".00" (kosongkan "" jika tidak tercantum).\n' +
      '- notes: catatan singkat tambahan yang relevan dari dokumen (mis. No. PO, keterangan jatuh tempo, diskon/PPN global, syarat kirim) atau "" jika tidak ada.\n' +
      '- items: array daftar seluruh barang yang diterima/tertera di tabel faktur/STB (urut sesuai baris dokumen). Untuk tiap item:\n' +
      '  * productName: nama barang lengkap beserta merek/varian/ukuran/kemasan jika tertulis.\n' +
      '  * qty: jumlah/kuantitas barang berupa angka positif.\n' +
      '  * unit: satuan barang (utamakan normalisasi ke Pcs, Sak, Tabung, Pouch, Bungkus, Kg, Dus, Pack, Liter, Botol jika sesuai; selain itu tulis satuan aslinya).\n' +
      '  * unitPrice: harga satuan barang dalam digit angka Rupiah bulat tanpa simbol/titik/koma maupun sen ",00"/".00" (kosongkan "" jika tidak tertera).\n' +
      '  * subtotal: jumlah/subtotal harga baris barang (qty x harga atau setelah diskon baris) dalam digit angka Rupiah bulat tanpa simbol/titik/koma maupun sen (kosongkan "" jika tidak tertera).\n' +
      '  * batch: nomor batch/lot jika tertulis, atau "".\n' +
      '  * expDate: tanggal kedaluwarsa/expired format YYYY-MM-DD jika tertulis lengkap, atau "".\n' +
      '  * note: keterangan baris singkat jika ada (mis. isi per dus / bonus / diskon baris), JANGAN isi kondisi fisik/quality.',
    images: preparedImages,
    thinkingLevel: 'low',
    schema: {
      type: 'object',
      properties: {
        docType: { type: 'string', description: 'STB, Faktur, STB & Faktur, atau string kosong' },
        docNumber: { type: 'string', description: 'Nomor dokumen faktur, surat jalan, atau STB' },
        receivedDate: { type: 'string', description: 'Tanggal dokumen format YYYY-MM-DD atau kosong' },
        receivedTime: { type: 'string', description: 'Jam dokumen format HH:mm atau kosong' },
        supplier: { type: 'string', description: 'Nama supplier, distributor, atau pengirim' },
        courier: { type: 'string', description: 'Nama kurir, supir, pengantar, atau ekspedisi jika ada' },
        totalAmount: { type: 'string', description: 'Total akhir / grand total faktur dalam digit angka Rupiah bulat tanpa sen' },
        notes: { type: 'string', description: 'Catatan umum tambahan dari dokumen seperti no PO atau syarat kirim' },
        items: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              productName: { type: 'string', description: 'Nama barang lengkap termasuk varian/ukuran' },
              qty: { type: 'number', description: 'Kuantitas barang berupa angka positif' },
              unit: { type: 'string', description: 'Satuan barang (mis. Pcs, Dus, Sak, Kg, Liter, Pack, Botol)' },
              unitPrice: { type: 'string', description: 'Harga satuan barang dalam digit angka Rupiah bulat tanpa sen' },
              subtotal: { type: 'string', description: 'Subtotal harga baris barang dalam digit angka Rupiah bulat tanpa sen' },
              batch: { type: 'string', description: 'Nomor batch/lot jika tercantum' },
              expDate: { type: 'string', description: 'Tanggal kedaluwarsa YYYY-MM-DD jika lengkap' },
              note: { type: 'string', description: 'Keterangan baris opsional (tanpa quality fisik)' },
            },
            required: ['productName', 'qty', 'unit', 'unitPrice', 'subtotal', 'batch', 'expDate', 'note'],
          },
        },
      },
      required: ['docType', 'docNumber', 'receivedDate', 'receivedTime', 'supplier', 'courier', 'totalAmount', 'notes', 'items'],
    },
  });

  if (!ocrResult.ok) {
    res.status(502).json({ ok: false, error: ocrResult.error });
    return;
  }

  const raw = ocrResult.data;
  const cleanStr = (val: unknown, maxLen: number) => String(val ?? '').trim().slice(0, maxLen);

  const rawDocType = cleanStr(raw.docType, 40).toLowerCase();
  const docType =
    rawDocType.includes('stb') && rawDocType.includes('faktur')
      ? 'STB & Faktur'
      : rawDocType.includes('faktur') || rawDocType.includes('invoice') || rawDocType.includes('nota')
        ? 'Faktur'
        : rawDocType.includes('stb') || rawDocType.includes('surat jalan') || rawDocType.includes('terima')
          ? 'STB'
          : '';

  const rawDate = cleanStr(raw.receivedDate, 20);
  const receivedDate = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : '';
  const rawTime = cleanStr(raw.receivedTime, 10);
  const receivedTime = /^\d{2}:\d{2}$/.test(rawTime) ? rawTime : '';

  const supplierBase = cleanStr(raw.supplier, 140);
  const courier = cleanStr(raw.courier, 100);
  const supplierCombined =
    supplierBase && courier && !supplierBase.toLowerCase().includes(courier.toLowerCase())
      ? `${supplierBase} (Kurir/Supir: ${courier})`
      : supplierBase || (courier ? `Kurir/Supir: ${courier}` : '');

  const rawItems = Array.isArray(raw.items) ? raw.items : [];
  const items = rawItems
    .map((item) => {
      const productName = cleanStr(item?.productName, 160);
      const parsedQty =
        typeof item?.qty === 'number'
          ? item.qty
          : Number(String(item?.qty ?? '').replace(',', '.').replace(/[^0-9.]/g, ''));
      const qty = Number.isFinite(parsedQty) && parsedQty > 0 ? Math.max(1, Math.round(parsedQty)) : 0;
      const rawUnitPrice = parseRupiahDigits(item?.unitPrice);
      const rawSubtotal = parseRupiahDigits(item?.subtotal);
      const unitPrice =
        rawUnitPrice > 0
          ? rawUnitPrice
          : rawSubtotal > 0 && qty > 0
            ? Math.round(rawSubtotal / qty)
            : 0;
      const subtotal =
        rawSubtotal > 0
          ? rawSubtotal
          : unitPrice > 0 && qty > 0
            ? unitPrice * qty
            : 0;
      const expRaw = cleanStr(item?.expDate, 20);
      const expDate = /^\d{4}-\d{2}-\d{2}$/.test(expRaw) ? expRaw : '';
      return {
        productName,
        qty,
        unit: cleanStr(item?.unit, 32) || 'Pcs',
        unitPrice,
        subtotal,
        batch: cleanStr(item?.batch, 60),
        expDate,
        note: cleanStr(item?.note, 180),
      };
    })
    .filter((it) => it.productName.length > 0 && it.qty > 0)
    .slice(0, 60);

  const itemsSum = items.reduce((sum, it) => sum + it.subtotal, 0);
  const parsedGrandTotal = parseRupiahDigits(raw.totalAmount);
  const totalAmount = parsedGrandTotal > 0 ? parsedGrandTotal : itemsSum;

  res.json({
    ok: true,
    model: ocrResult.model,
    data: {
      docType,
      docNumber: cleanStr(raw.docNumber, 80),
      receivedDate,
      receivedTime,
      supplier: supplierCombined,
      courier,
      totalAmount,
      notes: cleanStr(raw.notes, 320),
      items,
    },
  });
});

// Admin/Manager-only AI cleaner & extractor for messy legacy Excel/CSV & images
const legacyImportCategoryEnum = z.enum([
  'auto',
  'produk',
  'pos',
  'subsidi',
  'simpin',
  'pinjaman',
  'kas',
  'karyawan',
  'absensi',
  'gudang',
  'sarpras',
  'kendaraan',
  'armada',
  'shift',
]);

const importLegacyAiSchema = z.object({
  category: legacyImportCategoryEnum.default('auto'),
  sourceType: z.enum(['excel', 'image']),
  fileName: z.string().max(160).optional(),
  sheetName: z.string().max(120).optional(),
  hint: z.string().max(300).optional(),
  headers: z.array(z.string().max(140)).max(60).optional(),
  rows: z.array(z.array(z.string().max(300)).max(60)).max(150).optional(),
  images: z
    .array(
      z.object({
        imageBase64: z.string().min(32).max(10 * 1024 * 1024),
        mimeType: z.enum(['image/jpeg', 'image/png', 'image/webp']).default('image/jpeg'),
      })
    )
    .max(5)
    .optional(),
});

const LEGACY_CATEGORY_SPEC = [
  'produk: { sku, name, category("Reguler"|"Subsidi"), buyPrice(number), sellPrice(number), stock(number), minStock(number), unit, batch, expDate(YYYY-MM-DD) }',
  'pos: { date(ISO/YYYY-MM-DD), cashier, method("Tunai"|"QRIS"|"Transfer"), itemsText, total(number), paid(number), change(number), note }',
  'subsidi: { date(ISO/YYYY-MM-DD), name, nik(16 digits max), kk(16 digits max), address, itemName, qty(number), total(number), verifiedBy }',
  'simpin: { name, nik, kk, phone, address, pokok(number), wajib(number), sukarela(number) }',
  'pinjaman: { memberName, amount(number), paidAmount(number), tenor(number months), status("Aktif"|"Lunas"), purpose, createdAt(YYYY-MM-DD) }',
  'kas: { date(ISO/YYYY-MM-DD), book("retail"|"simpin"|"subsidi"), type("Masuk"|"Keluar"), amount(number), refId, note }',
  'karyawan: { name, role, phone, nik, noKk, alamatKtp, defaultShift, bankName, noRekening, tanggalMulaiKerja(YYYY-MM-DD), active(boolean) }',
  'absensi: { employeeName, status("Masuk"|"Pulang"|"Izin / Sakit"|"Hadir"), date(YYYY-MM-DD), time(HH:mm), location, note }',
  'gudang: { date(YYYY-MM-DD), productName, type("Masuk"|"Keluar"|"Rusak"|"Opname"), qty(number), batch, note }',
  'sarpras: { kode, nama, kategori, jumlah(number), lokasi, kondisi("Baik"|"Perlu Perbaikan"|"Rusak"), tglCekTerakhir(YYYY-MM-DD), catatan }',
  'armada: { kode, nama, nopol, jenis("Mobil Box / Pick Up"|"Motor Operasional"|"Truk / Angkutan"|"Lainnya"), driverUtama, odometerKm(number), status("Siap Operasional"|"Dalam Perjalanan"|"Servis / Perawatan"|"Rusak"), masaStnk, catatan }',
  'kendaraan: { vehicleName, nopol, date(YYYY-MM-DD), type("BBM"|"Perawatan"|"Cek Kendaraan"|"Operasional"), driverName, odometerKm(number), fuelType, liters(number), cost(number), workshop, rute, note }',
  'shift: { date(YYYY-MM-DD), shiftName, closeType("full"|"handover"), cashier, modalAwal(number), tunai(number), nonTunai(number), fisik(number), totalOmsetStruk(number), sisaTokenListrik, alasan, catatanPenting }',
].join('\n');

app.post('/api/import-legacy-ai', requireAdmin, async (req: Request, res: Response) => {
  const ip = getClientIp(req);
  if (!checkRateLimit(ocrAttempts, ip, 20, 60 * 1000)) {
    res.status(429).json({
      ok: false,
      error: 'Terlalu banyak permintaan pemrosesan AI. Tunggu sebentar lalu coba lagi.',
    });
    return;
  }

  if (!process.env.GEMINI_API_KEY) {
    res.status(503).json({
      ok: false,
      error: 'Layanan AI belum aktif di server karena kunci AI belum tersedia. Anda tetap dapat memakai mode Rapikan Lokal (Tanpa AI) untuk file Excel/CSV.',
    });
    return;
  }

  const parsed = importLegacyAiSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      ok: false,
      error: 'Format data upload tidak valid atau ukuran terlalu besar (maks. 5 gambar atau 150 baris per bagian).',
    });
    return;
  }

  const { category, sourceType, fileName, sheetName, hint, headers, rows, images } = parsed.data;
  if (sourceType === 'image' && (!images || images.length === 0)) {
    res.status(400).json({ ok: false, error: 'Pilih minimal 1 gambar/foto data lama untuk dipindai.' });
    return;
  }
  if (sourceType === 'excel' && (!rows || rows.length === 0)) {
    res.status(400).json({ ok: false, error: 'Tidak ada baris data pada lembar Excel/CSV yang dipilih.' });
    return;
  }

  const systemInstruction = [
    'Anda adalah asisten data koperasi KDKMP Digital (Indonesia) yang sangat teliti dalam merapikan arsip data lama yang berantakan/rancu.',
    'Tugas Anda:',
    '1. Jika category = "auto", tentukan satu detectedCategory paling tepat dari daftar: produk, pos, subsidi, simpin, pinjaman, kas, karyawan, absensi, gudang, sarpras, kendaraan, armada, shift.',
    '2. Rapikan semua variasi format Indonesia: harga seperti "Rp 15.000,-", "15rb", "1,5jt" -> angka bulat murni; tanggal seperti "12/5/25", "12 Mei 26" -> "YYYY-MM-DD"; nomor HP/NIK/KK -> hanya digit (tanpa spasi/tanda kutip); singkatan seperti "lpg", "mnyk", "brs", "klr", "msk", "tnai", "tf" -> bentuk rapi yang jelas.',
    '3. Abaikan baris judul ganda, baris kosong, baris TOTAL/JUMLAH/SUBTOTAL akhir tabel, atau catatan kaki yang bukan data.',
    '4. Jika ada kolom yang rancu/tidak terbaca/digabung, pindahkan nilai ke field paling masuk akal dan jelaskan singkat di sourceNote serta warnings.',
    '5. Jangan mengarang angka atau nama yang tidak ada di sumber. Isi "" atau 0 jika benar-benar tidak tercantum.',
    '6. Format setiap item di records.data harus berupa string JSON objek valid sesuai field target kategori berikut:',
    LEGACY_CATEGORY_SPEC,
  ].join('\n');

  const inputBlocks: Array<
    | { type: 'image'; mime_type: 'image/jpeg' | 'image/png' | 'image/webp'; data: string }
    | { type: 'text'; text: string }
  > = [];

  if (sourceType === 'image' && images) {
    for (const img of images) {
      inputBlocks.push({
        type: 'image',
        mime_type: img.mimeType,
        data: img.imageBase64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, ''),
      });
    }
  }

  const textParts = [
    `Mode kategori: ${category === 'auto' ? 'DETEKSI OTOMATIS' : category}`,
    fileName ? `Nama file: ${fileName}` : '',
    sheetName ? `Nama sheet: ${sheetName}` : '',
    hint ? `Catatan Admin: ${hint}` : '',
  ].filter(Boolean);

  if (sourceType === 'excel') {
    const compactRows = (rows || []).map((r, idx) => `${idx + 1}: ${JSON.stringify(r)}`).join('\n');
    textParts.push(
      `Header asli: ${JSON.stringify(headers || [])}`,
      `Baris data mentah (${(rows || []).length} baris):\n${compactRows}`
    );
  } else {
    textParts.push(
      'Baca seluruh tabel/catatan dari semua gambar (bisa tulisan tangan, buku kas, foto layar Excel, nota, atau rekap cetak). Gabungkan baris tanpa menduplikasi jika foto saling beririsan.'
    );
  }

  textParts.push(
    'Kembalikan JSON dengan field: detectedCategory, summary (bahasa Indonesia singkat ramah non-teknis), warnings (array string singkat), dan records (array { confidence: "tinggi"|"sedang"|"perlu_cek", sourceNote: string, dataJson: string }).'
  );

  inputBlocks.push({ type: 'text', text: textParts.join('\n\n') });

  const responseSchema = {
    type: 'object',
    properties: {
      detectedCategory: {
        type: 'string',
        enum: [
          'produk',
          'pos',
          'subsidi',
          'simpin',
          'pinjaman',
          'kas',
          'karyawan',
          'absensi',
          'gudang',
          'sarpras',
          'kendaraan',
          'armada',
          'shift',
        ],
      },
      summary: { type: 'string' },
      warnings: { type: 'array', items: { type: 'string' } },
      records: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            confidence: { type: 'string', enum: ['tinggi', 'sedang', 'perlu_cek'] },
            sourceNote: { type: 'string' },
            dataJson: { type: 'string', description: 'JSON object string matching target category fields.' },
          },
          required: ['confidence', 'sourceNote', 'dataJson'],
        },
      },
    },
    required: ['detectedCategory', 'summary', 'warnings', 'records'],
  };

  let lastError = 'Gagal memproses data dengan AI.';
  for (let attempt = 0; attempt < OCR_MODELS.length; attempt++) {
    const model = OCR_MODELS[attempt];
    try {
      const interaction = await ai.interactions.create({
        model,
        store: false,
        system_instruction: systemInstruction,
        input: inputBlocks,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: responseSchema,
        },
        generation_config: {
          thinking_level: model === 'gemini-3.5-flash-lite' ? 'minimal' : 'low',
        },
      });

      const rawText = interaction.output_text?.trim() || '{}';
      const aiData = JSON.parse(rawText) as {
        detectedCategory?: string;
        summary?: string;
        warnings?: string[];
        records?: Array<{ confidence?: string; sourceNote?: string; dataJson?: string }>;
      };

      const validCategories = new Set([
        'produk', 'pos', 'subsidi', 'simpin', 'pinjaman', 'kas',
        'karyawan', 'absensi', 'gudang', 'sarpras', 'kendaraan', 'armada', 'shift',
      ]);
      const finalCategory =
        category !== 'auto'
          ? category
          : validCategories.has(String(aiData.detectedCategory || ''))
            ? String(aiData.detectedCategory)
            : 'produk';

      const normalizedRecords: Array<{
        confidence: 'tinggi' | 'sedang' | 'perlu_cek';
        sourceNote: string;
        data: Record<string, unknown>;
      }> = [];

      const cleanStr = (v: unknown, maxLen: number): string =>
        String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, maxLen);

      for (const rec of Array.isArray(aiData.records) ? aiData.records : []) {
        let obj: Record<string, unknown> = {};
        if (typeof rec.dataJson === 'string' && rec.dataJson.trim().startsWith('{')) {
          try {
            const parsedObj = JSON.parse(rec.dataJson);
            if (parsedObj && typeof parsedObj === 'object' && !Array.isArray(parsedObj)) {
              obj = parsedObj as Record<string, unknown>;
            }
          } catch {
            continue;
          }
        } else {
          continue;
        }
        const conf =
          rec.confidence === 'tinggi' || rec.confidence === 'sedang' || rec.confidence === 'perlu_cek'
            ? rec.confidence
            : 'sedang';
        normalizedRecords.push({
          confidence: conf,
          sourceNote: cleanStr(rec.sourceNote, 200),
          data: obj,
        });
      }

      res.json({
        ok: true,
        model,
        detectedCategory: finalCategory,
        summary: cleanStr(aiData.summary, 400) || `Berhasil merapikan ${normalizedRecords.length} baris data.`,
        warnings: (Array.isArray(aiData.warnings) ? aiData.warnings : [])
          .map((w) => cleanStr(w, 220))
          .filter(Boolean)
          .slice(0, 12),
        records: normalizedRecords,
      });
      return;
    } catch (err) {
      lastError = err instanceof Error ? err.message : 'Gagal memproses data dengan AI.';
      if (isTransientAiError(err) && attempt < OCR_MODELS.length - 1) {
        await new Promise((r) => setTimeout(r, 900));
        continue;
      }
      break;
    }
  }

  res.status(502).json({
    ok: false,
    error: `Pemrosesan AI belum berhasil: ${lastError}. Coba ulang atau gunakan mode Rapikan Lokal (Tanpa AI).`,
  });
});

// Admin/Manager-only AI extractor for e-RDKK Pupuk Bersubsidi in ANY format (Excel/CSV rows, PDF, images, DOCX/plain text)
const parseRdkkAiSchema = z.object({
  sourceType: z.enum(['table', 'document', 'image', 'text']),
  fileName: z.string().max(180).optional(),
  sheetName: z.string().max(120).optional(),
  hint: z.string().max(320).optional(),
  headers: z.array(z.string().max(160)).max(60).optional(),
  rows: z.array(z.array(z.string().max(320)).max(60)).max(150).optional(),
  rawText: z.string().max(90000).optional(),
  document: z
    .object({
      base64: z.string().min(32).max(16 * 1024 * 1024),
      mimeType: z.literal('application/pdf').default('application/pdf'),
    })
    .optional(),
  images: z
    .array(
      z.object({
        imageBase64: z.string().min(32).max(10 * 1024 * 1024),
        mimeType: z.enum(['image/jpeg', 'image/png', 'image/webp']).default('image/jpeg'),
      })
    )
    .max(5)
    .optional(),
});

app.post('/api/parse-rdkk-ai', requireAdmin, async (req: Request, res: Response) => {
  const ip = getClientIp(req);
  if (!checkRateLimit(ocrAttempts, ip, 25, 60 * 1000)) {
    res.status(429).json({
      ok: false,
      error: 'Terlalu banyak permintaan pembacaan RDKK. Tunggu sebentar lalu coba lagi.',
    });
    return;
  }

  if (!process.env.GEMINI_API_KEY) {
    res.status(503).json({
      ok: false,
      error:
        'Layanan AI belum aktif di server (GEMINI_API_KEY belum tersedia). Untuk file Excel/CSV/TSV standar, sistem tetap dapat membaca otomatis tanpa AI.',
    });
    return;
  }

  const parsed = parseRdkkAiSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      ok: false,
      error: 'Format file atau ukuran data RDKK tidak valid (maks. PDF ~12MB, 5 gambar, atau 150 baris per bagian).',
    });
    return;
  }

  const { sourceType, fileName, sheetName, hint, headers, rows, rawText, document, images } = parsed.data;
  if (sourceType === 'image' && (!images || images.length === 0)) {
    res.status(400).json({ ok: false, error: 'Pilih minimal 1 gambar/foto daftar RDKK.' });
    return;
  }
  if (sourceType === 'document' && !document?.base64) {
    res.status(400).json({ ok: false, error: 'File PDF RDKK kosong atau tidak terbaca.' });
    return;
  }
  if (sourceType === 'table' && (!rows || rows.length === 0)) {
    res.status(400).json({ ok: false, error: 'Tidak ada baris data pada tabel RDKK.' });
    return;
  }
  if (sourceType === 'text' && !(rawText || '').trim()) {
    res.status(400).json({ ok: false, error: 'Teks RDKK kosong.' });
    return;
  }

  const systemInstruction = [
    'Anda adalah sistem pembaca e-RDKK Pupuk Bersubsidi Kementan / i-Pubers Indonesia yang sangat presisi.',
    'Tugas Anda mengekstrak daftar petani penerima pupuk bersubsidi dan kuotanya dari dokumen dalam format apa pun (e-RDKK resmi, PDF cetakan dinas/BPP, foto printout kelompok tani, file Word/DOCX, teks WhatsApp, atau Excel kolom bebas).',
    'Aturan wajib:',
    '1. Ekstrak setiap petani yang valid ke dalam records: nik (ambil digit saja, ideal 16 digit), nama, noKk (digit saja jika ada, boleh ""), kelompokTani (nama Poktan, wajib isi "-" atau nama Poktan di header dokumen bila satu dokumen milik satu Poktan), gapoktan (boleh ""), desa (boleh ""), kecamatan (boleh ""), komoditas (misal Padi/Jagung/Kedelai), luasLahanHa (angka desimal hektar, misal 0.5 atau 1.25), musimTanam (misal "2026" atau "MT 1-3").',
    '2. Untuk kuota pupuk, konversi semua alokasi ke satuan KILOGRAM (kg) bulat:',
    '   - Jika tabel memecah per musim (MT1, MT2, MT3) untuk jenis pupuk yang sama (misal Urea MT1 + Urea MT2 + Urea MT3), JUMLAHKAN menjadi total kuota tahunan/periode tersebut.',
    '   - Jika satuan tertera dalam SAK (misal 2 sak Urea), kalikan 50 kg per sak untuk Urea/NPK/NPK Khusus, atau 40 kg per sak untuk Organik/Petroganik. Jika satuan TON, kalikan 1000.',
    '   - Map ke 4 kolom angka bulat (>= 0): kuotaUreaKg, kuotaNpkKg (termasuk Phonska / NPK Phonska), kuotaNpkKhususKg (NPK Formula Khusus / Kakao / Karet jika ada), kuotaOrganikKg (Organik / Petroganik / POC dikonversi bila ada).',
    '3. Abaikan baris header berulang, judul instansi, tanda tangan/mengetahui, dan baris TOTAL/JUMLAH/REKAPITULASI.',
    '4. Jika header/judul dokumen mencantumkan Nama Kelompok Tani, Gapoktan, Desa, atau Kecamatan secara umum (misal di atas tabel), salin informasi tersebut ke setiap petani yang tidak punya kolomnya sendiri.',
    '5. Jangan mengarang NIK atau angka yang tidak ada di dokumen. Jika NIK kurang jelas atau kurang dari 16 digit, tetap sertakan digit terbaca dan beri confidence "perlu_cek" + jelaskan singkat di sourceNote.',
  ].join('\n');

  const inputBlocks: Array<
    | { type: 'image'; mime_type: 'image/jpeg' | 'image/png' | 'image/webp'; data: string }
    | { type: 'document'; mime_type: 'application/pdf'; data: string }
    | { type: 'text'; text: string }
  > = [];

  if (sourceType === 'document' && document) {
    inputBlocks.push({
      type: 'document',
      mime_type: 'application/pdf',
      data: document.base64.replace(/^data:application\/pdf;base64,/, ''),
    });
  } else if (sourceType === 'image' && images) {
    for (const img of images) {
      inputBlocks.push({
        type: 'image',
        mime_type: img.mimeType,
        data: img.imageBase64.replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, ''),
      });
    }
  }

  const textParts = [
    fileName ? `Nama file sumber: ${fileName}` : '',
    sheetName ? `Nama sheet: ${sheetName}` : '',
    hint ? `Catatan/Konteks Admin: ${hint}` : '',
  ].filter(Boolean);

  if (sourceType === 'table') {
    const compactRows = (rows || []).map((r, idx) => `${idx + 1}: ${JSON.stringify(r)}`).join('\n');
    textParts.push(
      `Header tabel: ${JSON.stringify(headers || [])}`,
      `Baris data (${(rows || []).length} baris):\n${compactRows}`
    );
  } else if (sourceType === 'text') {
    textParts.push(`Isi teks/dokumen RDKK:\n${(rawText || '').slice(0, 80000)}`);
  } else {
    textParts.push(
      'Baca seluruh daftar petani penerima pupuk bersubsidi pada dokumen/gambar ini. Jangan lewatkan baris petani dan jangan masukkan baris TOTAL.'
    );
  }

  textParts.push(
    'Kembalikan JSON dengan field: summary (ringkasan singkat bahasa Indonesia), warnings (array catatan jika ada NIK tidak lengkap/kuota perlu dicek), dan records.'
  );

  inputBlocks.push({ type: 'text', text: textParts.join('\n\n') });

  const responseSchema = {
    type: 'object',
    properties: {
      summary: { type: 'string' },
      warnings: { type: 'array', items: { type: 'string' } },
      records: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            nik: { type: 'string' },
            nama: { type: 'string' },
            noKk: { type: 'string' },
            kelompokTani: { type: 'string' },
            gapoktan: { type: 'string' },
            desa: { type: 'string' },
            kecamatan: { type: 'string' },
            komoditas: { type: 'string' },
            luasLahanHa: { type: 'number' },
            musimTanam: { type: 'string' },
            kuotaUreaKg: { type: 'number' },
            kuotaNpkKg: { type: 'number' },
            kuotaNpkKhususKg: { type: 'number' },
            kuotaOrganikKg: { type: 'number' },
            confidence: { type: 'string', enum: ['tinggi', 'sedang', 'perlu_cek'] },
            sourceNote: { type: 'string' },
          },
          required: [
            'nik',
            'nama',
            'kelompokTani',
            'kuotaUreaKg',
            'kuotaNpkKg',
            'confidence',
          ],
        },
      },
    },
    required: ['summary', 'warnings', 'records'],
  };

  let lastError = 'Gagal membaca data RDKK dengan AI.';
  for (let attempt = 0; attempt < OCR_MODELS.length; attempt++) {
    const model = OCR_MODELS[attempt];
    try {
      const interaction = await ai.interactions.create({
        model,
        store: false,
        system_instruction: systemInstruction,
        input: inputBlocks,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: responseSchema,
        },
        generation_config: {
          thinking_level: model === 'gemini-3.5-flash-lite' ? 'minimal' : 'low',
        },
      });

      const outText = interaction.output_text?.trim() || '{}';
      const aiData = JSON.parse(outText) as {
        summary?: string;
        warnings?: string[];
        records?: Array<Record<string, unknown>>;
      };

      const cleanStr = (v: unknown, maxLen: number): string =>
        String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, maxLen);
      const cleanNum = (v: unknown): number => {
        const n = Number(v);
        return Number.isFinite(n) && n >= 0 ? Math.round(n) : 0;
      };
      const cleanHa = (v: unknown): number => {
        const n = Number(String(v ?? '').replace(',', '.'));
        return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : 0;
      };

      const normalizedRecords = (Array.isArray(aiData.records) ? aiData.records : [])
        .map((rec) => {
          const nikDigits = String(rec.nik ?? '').replace(/\D/g, '').slice(0, 16);
          const kkDigits = String(rec.noKk ?? '').replace(/\D/g, '').slice(0, 16);
          const nama = cleanStr(rec.nama, 120);
          if (!nama && !nikDigits) return null;
          const conf =
            rec.confidence === 'tinggi' || rec.confidence === 'sedang' || rec.confidence === 'perlu_cek'
              ? rec.confidence
              : nikDigits.length === 16
                ? 'tinggi'
                : 'perlu_cek';
          return {
            nik: nikDigits,
            nama: nama || 'Petani RDKK',
            noKk: kkDigits,
            kelompokTani: cleanStr(rec.kelompokTani, 120) || 'Umum',
            gapoktan: cleanStr(rec.gapoktan, 120),
            desa: cleanStr(rec.desa, 100),
            kecamatan: cleanStr(rec.kecamatan, 100),
            komoditas: cleanStr(rec.komoditas, 100),
            luasLahanHa: cleanHa(rec.luasLahanHa),
            musimTanam: cleanStr(rec.musimTanam, 40),
            kuotaUreaKg: cleanNum(rec.kuotaUreaKg),
            kuotaNpkKg: cleanNum(rec.kuotaNpkKg),
            kuotaNpkKhususKg: cleanNum(rec.kuotaNpkKhususKg),
            kuotaOrganikKg: cleanNum(rec.kuotaOrganikKg),
            confidence: conf,
            sourceNote: cleanStr(rec.sourceNote, 200),
          };
        })
        .filter((x): x is NonNullable<typeof x> => Boolean(x));

      res.json({
        ok: true,
        model,
        summary:
          cleanStr(aiData.summary, 400) ||
          `Berhasil mengekstrak ${normalizedRecords.length} data petani RDKK.`,
        warnings: (Array.isArray(aiData.warnings) ? aiData.warnings : [])
          .map((w) => cleanStr(w, 220))
          .filter(Boolean)
          .slice(0, 12),
        records: normalizedRecords,
      });
      return;
    } catch (err) {
      lastError = err instanceof Error ? err.message : 'Gagal membaca data RDKK dengan AI.';
      if (isTransientAiError(err) && attempt < OCR_MODELS.length - 1) {
        await new Promise((r) => setTimeout(r, 900));
        continue;
      }
      break;
    }
  }

  res.status(502).json({
    ok: false,
    error: `Pemrosesan AI RDKK belum berhasil: ${lastError}. Anda tetap dapat memeriksa format atau memakai file Excel/CSV standar.`,
  });
});

// Central single-account Google Apps Script config helper
function getCentralGasConfig(): { url: string; source: 'env' | 'admin' | 'none' } {
  const savedUrl = (liveStore.sharedGasUrl || '').trim();
  if (savedUrl) {
    try {
      return { url: validateAppsScriptUrl(savedUrl).toString(), source: 'admin' };
    } catch {
      // ignore invalid saved URL and fall back to env URL if allowed
    }
  }
  if (liveStore.sharedGasEnvDisabled) {
    return { url: '', source: 'none' };
  }
  const envUrl = (process.env.GAS_WEBAPP_URL || '').trim();
  if (envUrl) {
    try {
      return { url: validateAppsScriptUrl(envUrl).toString(), source: 'env' };
    } catch {
      return { url: '', source: 'none' };
    }
  }
  if (DEFAULT_SHARED_GAS_URL) {
    try {
      return { url: validateAppsScriptUrl(DEFAULT_SHARED_GAS_URL).toString(), source: 'env' };
    } catch {
      return { url: '', source: 'none' };
    }
  }
  return { url: '', source: 'none' };
}

function resolveCloudTarget(
  req: Request,
  rawRequestedUrl?: string,
  manualToken?: string
): { ok: true; targetUrl: string; syncToken: string } | { ok: false; status: number; error: string } {
  const central = getCentralGasConfig();
  const requested = (rawRequestedUrl || '').trim();
  const session = getValidSession(req);

  let targetUrl = '';
  if (!requested) {
    if (!central.url) {
      return {
        ok: false,
        status: 400,
        error: 'Akun pusat Google Drive & Spreadsheet belum diatur oleh Admin.',
      };
    }
    targetUrl = central.url;
  } else {
    try {
      targetUrl = validateAppsScriptUrl(requested).toString();
    } catch (err) {
      return {
        ok: false,
        status: 400,
        error: err instanceof Error ? err.message : 'URL Apps Script tidak valid.',
      };
    }
    const matchesCentral = Boolean(central.url) && targetUrl === central.url;
    if (!matchesCentral && !session) {
      return {
        ok: false,
        status: 403,
        error: 'Hanya Admin yang dapat menggunakan URL Google Apps Script selain akun pusat koperasi.',
      };
    }
  }

  const isCentralTarget = Boolean(central.url) && targetUrl === central.url;
  // Never leak server GAS_SYNC_TOKEN to any non-central arbitrary URL
  const envSyncToken = isCentralTarget ? (process.env.GAS_SYNC_TOKEN || '').trim() : '';
  const syncToken = (envSyncToken || (manualToken || '').trim()).trim();

  return { ok: true, targetUrl, syncToken };
}

app.get('/api/cloud/status', (_req: Request, res: Response) => {
  const central = getCentralGasConfig();
  res.json({
    ok: true,
    configured: Boolean(central.url),
    source: central.source,
    sharedGasUrl: central.url,
    hasServerToken: Boolean((process.env.GAS_SYNC_TOKEN || '').trim()),
  });
});

// Server-side Google Apps Script proxy (eliminates blind mode: 'no-cors')
app.post('/api/cloud/push', async (req: Request, res: Response) => {
  const parsed = cloudPushSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'Payload Cloud Sync tidak valid.' });
    return;
  }

  const resolved = resolveCloudTarget(req, parsed.data.url, parsed.data.syncToken);
  if (!resolved.ok) {
    res.status(resolved.status).json({ ok: false, error: resolved.error });
    return;
  }

  const payloadTenantId =
    parsed.data.tenantId ||
    (typeof parsed.data.payload.tenantId === 'string' ? parsed.data.payload.tenantId : '');
  const outbound = {
    ...parsed.data.payload,
    ...(payloadTenantId ? { tenantId: payloadTenantId } : {}),
    ...(resolved.syncToken ? { syncToken: resolved.syncToken } : {}),
  };

  try {
    const result = await fetchAppsScriptSafe(resolved.targetUrl, {
      method: 'POST',
      body: JSON.stringify(outbound),
    });
    if (result.status < 200 || result.status >= 300) {
      res.status(502).json({
        ok: false,
        error: `Google Apps Script mengembalikan HTTP ${result.status}.`,
      });
      return;
    }
    let json: {
      ok?: boolean;
      error?: string;
      errorCode?: string;
      expectedTenantId?: string;
      [k: string]: unknown;
    } = {};
    try {
      json = JSON.parse(result.text);
    } catch {
      res.status(502).json({
        ok: false,
        error: 'Respons Apps Script bukan JSON valid. Pastikan URL /exec sudah di-deploy sebagai Web App versi terbaru.',
      });
      return;
    }
    if (!json.ok) {
      const status = json.errorCode === 'TENANT_MISMATCH' ? 409 : 502;
      res.status(status).json({
        ok: false,
        errorCode: json.errorCode,
        expectedTenantId: json.expectedTenantId,
        error: typeof json.error === 'string' ? json.error : 'Apps Script menolak penyimpanan data.',
      });
      return;
    }
    res.json({ ok: true, result: json });
  } catch (err) {
    res.status(502).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Gagal menghubungi Google Apps Script.',
    });
  }
});

app.post('/api/cloud/pull', async (req: Request, res: Response) => {
  const parsed = cloudPullSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'Permintaan tarik data tidak valid.' });
    return;
  }

  const resolved = resolveCloudTarget(req, parsed.data.url, parsed.data.syncToken);
  if (!resolved.ok) {
    res.status(resolved.status).json({ ok: false, error: resolved.error });
    return;
  }

  try {
    const u = validateAppsScriptUrl(resolved.targetUrl);
    u.searchParams.set('action', 'pull');
    u.searchParams.set('t', String(Date.now()));
    if (parsed.data.tenantId) u.searchParams.set('tenantId', parsed.data.tenantId.trim());
    if (parsed.data.sheet) u.searchParams.set('sheet', parsed.data.sheet.trim());
    if (resolved.syncToken) u.searchParams.set('token', resolved.syncToken);

    const result = await fetchAppsScriptSafe(u.toString(), { method: 'GET' });
    if (result.status < 200 || result.status >= 300) {
      res.status(502).json({
        ok: false,
        error: `Google Apps Script mengembalikan HTTP ${result.status}.`,
      });
      return;
    }
    let json: {
      ok?: boolean;
      error?: string;
      errorCode?: string;
      expectedTenantId?: string;
      tenantId?: string;
      data?: Record<string, unknown>;
      rows?: Array<Record<string, unknown>>;
      pulledAt?: string;
    } = {};
    try {
      json = JSON.parse(result.text);
    } catch {
      res.status(502).json({
        ok: false,
        error: 'Respons Apps Script bukan JSON valid. Pastikan akses Web App & token sudah benar.',
      });
      return;
    }
    if (!json.ok) {
      const status = json.errorCode === 'TENANT_MISMATCH' ? 409 : 403;
      res.status(status).json({
        ok: false,
        errorCode: json.errorCode,
        expectedTenantId: json.expectedTenantId,
        error: typeof json.error === 'string' ? json.error : 'Gagal menarik data dari Apps Script.',
      });
      return;
    }
    res.json({
      ok: true,
      pulledAt: json.pulledAt,
      tenantId: json.tenantId,
      data: json.data || {},
      rows: json.rows,
    });
  } catch (err) {
    res.status(502).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Gagal menghubungi Google Apps Script.',
    });
  }
});

// Public ping proxy (used by Activation Wizard to verify & lock tenant)
app.post('/api/cloud/ping', async (req: Request, res: Response) => {
  const parsed = cloudPingSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'URL Web App Google Apps Script tidak valid.' });
    return;
  }
  let targetUrl = '';
  try {
    targetUrl = validateAppsScriptUrl(parsed.data.url).toString();
  } catch (err) {
    res.status(400).json({
      ok: false,
      error: err instanceof Error ? err.message : 'URL Apps Script tidak valid.',
    });
    return;
  }
  try {
    const u = validateAppsScriptUrl(targetUrl);
    u.searchParams.set('action', 'ping');
    u.searchParams.set('t', String(Date.now()));
    const result = await fetchAppsScriptSafe(u.toString(), { method: 'GET' });
    if (result.status < 200 || result.status >= 300) {
      res.status(502).json({
        ok: false,
        error: `Google Apps Script mengembalikan HTTP ${result.status}.`,
      });
      return;
    }
    let json: {
      ok?: boolean;
      error?: string;
      service?: string;
      version?: string;
      tenantId?: string;
      coopName?: string;
      spreadsheetId?: string;
      driveFolderId?: string;
      hasApiToken?: boolean;
      time?: string;
    } = {};
    try {
      json = JSON.parse(result.text);
    } catch {
      res.status(502).json({
        ok: false,
        error: 'Respons Apps Script bukan JSON valid. Pastikan deploy Web App "Siapa saja".',
      });
      return;
    }
    if (!json.ok) {
      res.status(502).json({
        ok: false,
        error: typeof json.error === 'string' ? json.error : 'Ping Apps Script gagal.',
      });
      return;
    }
    const requestedTenant = (parsed.data.tenantId || '').trim();
    const remoteTenant = (json.tenantId || '').trim();
    if (requestedTenant && remoteTenant && requestedTenant !== remoteTenant) {
      res.status(409).json({
        ok: false,
        errorCode: 'TENANT_MISMATCH',
        expectedTenantId: remoteTenant,
        error: `Spreadsheet ini sudah terkunci untuk tenant "${remoteTenant}", bukan "${requestedTenant}".`,
        remote: json,
      });
      return;
    }
    res.json({ ok: true, remote: json });
  } catch (err) {
    res.status(502).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Gagal melakukan ping ke Google Apps Script.',
    });
  }
});

// Admin-only workspace bootstrap (creates Drive Bukti_GPS, Nota_OCR, Laporan_PDF + _config/Katalog_Publik/Order_Marketplace)
app.post('/api/cloud/init-workspace', requireAdmin, async (req: Request, res: Response) => {
  const parsed = cloudInitWorkspaceSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'Parameter inisialisasi workspace tidak valid.' });
    return;
  }
  const resolved = resolveCloudTarget(req, parsed.data.url, parsed.data.syncToken);
  if (!resolved.ok) {
    res.status(resolved.status).json({ ok: false, error: resolved.error });
    return;
  }
  try {
    const result = await fetchAppsScriptSafe(resolved.targetUrl, {
      method: 'POST',
      body: JSON.stringify({
        action: 'initWorkspace',
        tenantId: parsed.data.tenantId.trim(),
        coopName: (parsed.data.coopName || '').trim(),
        coopAddress: (parsed.data.coopAddress || '').trim(),
        ownerEmail: (parsed.data.ownerEmail || '').trim(),
        ...(resolved.syncToken ? { syncToken: resolved.syncToken } : {}),
      }),
    });
    if (result.status < 200 || result.status >= 300) {
      res.status(502).json({
        ok: false,
        error: `Google Apps Script mengembalikan HTTP ${result.status}.`,
      });
      return;
    }
    let json: {
      ok?: boolean;
      error?: string;
      errorCode?: string;
      expectedTenantId?: string;
      [k: string]: unknown;
    } = {};
    try {
      json = JSON.parse(result.text);
    } catch {
      res.status(502).json({ ok: false, error: 'Respons initWorkspace bukan JSON valid.' });
      return;
    }
    if (!json.ok) {
      res.status(json.errorCode === 'TENANT_MISMATCH' ? 409 : 403).json({
        ok: false,
        errorCode: json.errorCode,
        expectedTenantId: json.expectedTenantId,
        error: typeof json.error === 'string' ? json.error : 'Gagal menginisialisasi workspace Drive.',
      });
      return;
    }
    res.json({ ok: true, workspace: json });
  } catch (err) {
    res.status(502).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Gagal menghubungi Google Apps Script.',
    });
  }
});

// Admin-only saveConfig proxy (writes tenant profile to _config tab)
app.post('/api/cloud/save-config', requireAdmin, async (req: Request, res: Response) => {
  const parsed = cloudSaveConfigSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'Parameter konfigurasi tidak valid.' });
    return;
  }
  const resolved = resolveCloudTarget(req, parsed.data.url, parsed.data.syncToken);
  if (!resolved.ok) {
    res.status(resolved.status).json({ ok: false, error: resolved.error });
    return;
  }
  try {
    const result = await fetchAppsScriptSafe(resolved.targetUrl, {
      method: 'POST',
      body: JSON.stringify({
        action: 'saveConfig',
        tenantId: parsed.data.tenantId.trim(),
        config: parsed.data.config,
        ...(resolved.syncToken ? { syncToken: resolved.syncToken } : {}),
      }),
    });
    if (result.status < 200 || result.status >= 300) {
      res.status(502).json({
        ok: false,
        error: `Google Apps Script mengembalikan HTTP ${result.status}.`,
      });
      return;
    }
    let json: {
      ok?: boolean;
      error?: string;
      errorCode?: string;
      expectedTenantId?: string;
      [k: string]: unknown;
    } = {};
    try {
      json = JSON.parse(result.text);
    } catch {
      res.status(502).json({ ok: false, error: 'Respons saveConfig bukan JSON valid.' });
      return;
    }
    if (!json.ok) {
      res.status(json.errorCode === 'TENANT_MISMATCH' ? 409 : 403).json({
        ok: false,
        errorCode: json.errorCode,
        expectedTenantId: json.expectedTenantId,
        error: typeof json.error === 'string' ? json.error : 'Gagal menyimpan konfigurasi tenant.',
      });
      return;
    }
    res.json({ ok: true, result: json });
  } catch (err) {
    res.status(502).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Gagal menghubungi Google Apps Script.',
    });
  }
});

let gasOrderRetryInFlight = false;

async function flushPendingGasOrders(targetUrl: string, syncToken?: string): Promise<number> {
  if (gasOrderRetryInFlight || !targetUrl) return 0;
  const orders = Array.isArray(liveStore.marketplaceOrders) ? liveStore.marketplaceOrders : [];
  const pending = orders.filter((r) => Boolean(r._gasPending) && String(r.status_order || 'BARU').toUpperCase() === 'BARU');
  if (pending.length === 0) return 0;
  gasOrderRetryInFlight = true;
  let flushed = 0;
  try {
    const activeTenant = (liveStore.martProfile?.tenantId || '').trim();
    for (const row of pending.slice(0, 5)) {
      const orderId = String(row.order_id ?? row.orderId ?? '').trim();
      if (!orderId) continue;
      let parsedItems: unknown[] = [];
      try {
        const raw = row.items_json;
        parsedItems = typeof raw === 'string' ? JSON.parse(raw) : Array.isArray(raw) ? raw : [];
      } catch {
        parsedItems = [];
      }
      try {
        const r = await fetchAppsScriptSafe(targetUrl, {
          method: 'POST',
          body: JSON.stringify({
            action: 'createOrder',
            tenantId: activeTenant || String(row.tenant_id || ''),
            order_id: orderId,
            customerName: String(row.nama_pembeli || 'Pembeli KDKMP Mart'),
            customerPhone: String(row.no_hp || ''),
            customerAddress: String(row.alamat || ''),
            paymentMethod: String(row.metode_bayar || 'COD'),
            notes: String(row.catatan || ''),
            items: parsedItems,
            total: Number(row.total) || 0,
            ...(syncToken ? { syncToken } : {}),
          }),
        });
        if (r.status >= 200 && r.status < 300) {
          const j = JSON.parse(r.text) as { ok?: boolean };
          if (j.ok) {
            row._gasPending = false;
            flushed += 1;
          }
        }
      } catch {
        // Keep _gasPending=true to retry on next refresh
      }
    }
    if (flushed > 0) {
      saveLiveStore(liveStore);
    }
  } finally {
    gasOrderRetryInFlight = false;
  }
  return flushed;
}

const ORDER_STATUS_RANK: Record<string, number> = {
  BARU: 0,
  DIPROSES: 1,
  SELESAI: 2,
  BATAL: 2,
};

function mergeMarketplaceOrderRows(
  bridgeOrders: Array<Record<string, unknown>>,
  gasRows: Array<Record<string, unknown>>
): Array<Record<string, unknown>> {
  const byId = new Map<string, Record<string, unknown>>();
  for (const r of bridgeOrders) {
    const id = String(r.order_id ?? r.orderId ?? r.id ?? '').trim();
    if (!id) continue;
    const { _gasPending: _omit, ...clean } = r;
    byId.set(id, clean);
  }
  for (const r of gasRows) {
    const id = String(r.order_id ?? r.orderId ?? r.id ?? '').trim();
    if (!id) continue;
    const prev = byId.get(id);
    if (prev) {
      const prevStatus = String(prev.status_order ?? prev.statusOrder ?? 'BARU').toUpperCase();
      const nextStatus = String(r.status_order ?? r.statusOrder ?? 'BARU').toUpperCase();
      const prevRank = ORDER_STATUS_RANK[prevStatus] ?? 0;
      const nextRank = ORDER_STATUS_RANK[nextStatus] ?? 0;
      if (prevRank > nextRank) {
        byId.set(id, { ...r, ...prev });
        continue;
      }
      byId.set(id, {
        ...prev,
        ...r,
        metode_bayar: r.metode_bayar || prev.metode_bayar || 'COD',
        items_json: r.items_json || prev.items_json || '[]',
      });
      continue;
    }
    byId.set(id, r);
  }
  return Array.from(byId.values());
}

// Pull public marketplace orders from Order_Marketplace tab (with Server Bridge fallback & merge)
app.post('/api/cloud/marketplace-orders', async (req: Request, res: Response) => {
  const parsed = cloudMarketplaceOrdersSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'Permintaan daftar pesanan tidak valid.' });
    return;
  }
  const bridgeOrders = Array.isArray(liveStore.marketplaceOrders) ? liveStore.marketplaceOrders : [];
  const requested = (parsed.data.url || '').trim();
  const central = getCentralGasConfig();
  if (!requested && !central.url) {
    res.json({
      ok: true,
      source: 'bridge',
      pulledAt: new Date().toISOString(),
      rows: mergeMarketplaceOrderRows(bridgeOrders, []),
    });
    return;
  }

  const resolved = resolveCloudTarget(req, parsed.data.url, parsed.data.syncToken);
  if (!resolved.ok) {
    res.status(resolved.status).json({ ok: false, error: resolved.error });
    return;
  }

  // Opportunistically retry any bridge orders that previously failed forwarding to Sheets
  void flushPendingGasOrders(resolved.targetUrl, resolved.syncToken);

  try {
    const u = validateAppsScriptUrl(resolved.targetUrl);
    u.searchParams.set('action', 'pull');
    u.searchParams.set('sheet', 'Order_Marketplace');
    u.searchParams.set('t', String(Date.now()));
    if (parsed.data.tenantId) u.searchParams.set('tenantId', parsed.data.tenantId.trim());
    if (resolved.syncToken) u.searchParams.set('token', resolved.syncToken);

    const result = await fetchAppsScriptSafe(u.toString(), { method: 'GET' });
    if (result.status < 200 || result.status >= 300) {
      res.json({
        ok: true,
        source: 'bridge-fallback',
        gasWarning: `Google Apps Script mengembalikan HTTP ${result.status}. Menampilkan pesanan dari Server Bridge.`,
        pulledAt: new Date().toISOString(),
        rows: mergeMarketplaceOrderRows(bridgeOrders, []),
      });
      return;
    }
    let json: {
      ok?: boolean;
      error?: string;
      errorCode?: string;
      expectedTenantId?: string;
      rows?: Array<Record<string, unknown>>;
      data?: Record<string, unknown>;
      pulledAt?: string;
    } = {};
    try {
      json = JSON.parse(result.text);
    } catch {
      res.json({
        ok: true,
        source: 'bridge-fallback',
        gasWarning: 'Respons Order_Marketplace bukan JSON valid. Menampilkan pesanan dari Server Bridge.',
        pulledAt: new Date().toISOString(),
        rows: mergeMarketplaceOrderRows(bridgeOrders, []),
      });
      return;
    }
    if (!json.ok) {
      if (json.errorCode === 'TENANT_MISMATCH') {
        res.status(409).json({
          ok: false,
          errorCode: json.errorCode,
          expectedTenantId: json.expectedTenantId,
          error: typeof json.error === 'string' ? json.error : 'TENANT_MISMATCH pada Order_Marketplace.',
        });
        return;
      }
      res.json({
        ok: true,
        source: 'bridge-fallback',
        gasWarning: typeof json.error === 'string' ? json.error : 'Gagal membaca Order_Marketplace.',
        pulledAt: new Date().toISOString(),
        rows: mergeMarketplaceOrderRows(bridgeOrders, []),
      });
      return;
    }
    const rawRows = Array.isArray(json.rows)
      ? json.rows
      : Array.isArray((json.data as Record<string, unknown> | undefined)?.Order_Marketplace)
        ? ((json.data as Record<string, unknown>).Order_Marketplace as Array<Record<string, unknown>>)
        : [];
    res.json({
      ok: true,
      source: 'merged',
      pulledAt: json.pulledAt || new Date().toISOString(),
      rows: mergeMarketplaceOrderRows(bridgeOrders, rawRows),
    });
  } catch (err) {
    res.json({
      ok: true,
      source: 'bridge-fallback',
      gasWarning: err instanceof Error ? err.message : 'Gagal menghubungi Google Apps Script.',
      pulledAt: new Date().toISOString(),
      rows: mergeMarketplaceOrderRows(bridgeOrders, []),
    });
  }
});

// Mark a marketplace order as SELESAI (or DIPROSES/BATAL) with pos_ref_id via upsertBatch + local bridge store + SSE broadcast
app.post('/api/cloud/marketplace-complete', async (req: Request, res: Response) => {
  const parsed = cloudMarketplaceCompleteSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'Parameter update pesanan tidak valid.' });
    return;
  }

  const orderId = parsed.data.orderId.trim();
  const processedAt = new Date().toISOString();
  const processedBy = (parsed.data.processedBy || 'Kasir').trim();
  const posRefId = parsed.data.posRefId.trim();
  const statusOrder = parsed.data.statusOrder;

  // Always update local bridge store (or insert a completion record if order originated in GAS)
  const existingOrders = Array.isArray(liveStore.marketplaceOrders) ? liveStore.marketplaceOrders : [];
  let found = false;
  const updatedOrders = existingOrders.map((row) => {
    const rowId = String(row.order_id ?? row.orderId ?? row.id ?? '').trim();
    if (rowId !== orderId) return row;
    found = true;
    return {
      ...row,
      status_order: statusOrder,
      pos_ref_id: posRefId,
      processed_by: processedBy,
      processed_at: processedAt,
      _gasPending: false,
    };
  });
  liveStore.marketplaceOrders = found
    ? updatedOrders
    : [
        {
          order_id: orderId,
          status_order: statusOrder,
          pos_ref_id: posRefId,
          processed_by: processedBy,
          processed_at: processedAt,
        },
        ...existingOrders,
      ].slice(0, 300);
  saveLiveStore(liveStore);

  // Immediately broadcast status change to all open cashier/gudang/admin tabs
  broadcastSseEvent('marketplace-order-updated', {
    orderId,
    statusOrder,
    posRefId,
    processedBy,
    processedAt,
  });

  const requested = (parsed.data.url || '').trim();
  const central = getCentralGasConfig();
  if (!requested && !central.url) {
    res.json({ ok: true, bridgeOnly: true });
    return;
  }

  const resolved = resolveCloudTarget(req, parsed.data.url, parsed.data.syncToken);
  if (!resolved.ok) {
    res.status(resolved.status).json({ ok: false, error: resolved.error });
    return;
  }
  try {
    const result = await fetchAppsScriptSafe(resolved.targetUrl, {
      method: 'POST',
      body: JSON.stringify({
        action: 'upsertBatch',
        sheet: 'Order_Marketplace',
        keyField: 'order_id',
        tenantId: (parsed.data.tenantId || '').trim(),
        rows: [
          {
            order_id: orderId,
            status_order: statusOrder,
            pos_ref_id: posRefId,
            processed_by: processedBy,
            processed_at: processedAt,
          },
        ],
        ...(resolved.syncToken ? { syncToken: resolved.syncToken } : {}),
      }),
    });
    if (result.status < 200 || result.status >= 300) {
      res.status(502).json({
        ok: false,
        error: `Google Apps Script mengembalikan HTTP ${result.status}.`,
      });
      return;
    }
    let json: {
      ok?: boolean;
      error?: string;
      errorCode?: string;
      expectedTenantId?: string;
      [k: string]: unknown;
    } = {};
    try {
      json = JSON.parse(result.text);
    } catch {
      res.status(502).json({ ok: false, error: 'Respons update pesanan bukan JSON valid.' });
      return;
    }
    if (!json.ok) {
      res.status(json.errorCode === 'TENANT_MISMATCH' ? 409 : 403).json({
        ok: false,
        errorCode: json.errorCode,
        expectedTenantId: json.expectedTenantId,
        error: typeof json.error === 'string' ? json.error : 'Gagal memperbarui status pesanan di Sheets.',
      });
      return;
    }
    res.json({ ok: true, result: json });
  } catch (err) {
    res.status(502).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Gagal menghubungi Google Apps Script.',
    });
  }
});

// Admin-only: Publish / sync internal Gudang products to Katalog_Publik tab in Google Sheets
app.post('/api/cloud/publish-catalog', requireAdmin, async (req: Request, res: Response) => {
  const parsed = cloudPublishCatalogSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'Daftar produk katalog tidak valid.' });
    return;
  }
  const resolved = resolveCloudTarget(req, parsed.data.url, parsed.data.syncToken);
  if (!resolved.ok) {
    res.status(resolved.status).json({ ok: false, error: resolved.error });
    return;
  }
  try {
    const result = await fetchAppsScriptSafe(resolved.targetUrl, {
      method: 'POST',
      body: JSON.stringify({
        action: 'upsertBatch',
        sheet: 'Katalog_Publik',
        keyField: 'id',
        tenantId: (parsed.data.tenantId || '').trim(),
        rows: parsed.data.rows,
        ...(resolved.syncToken ? { syncToken: resolved.syncToken } : {}),
      }),
    });
    if (result.status < 200 || result.status >= 300) {
      res.status(502).json({ ok: false, error: `Google Apps Script mengembalikan HTTP ${result.status}.` });
      return;
    }
    let json: {
      ok?: boolean;
      error?: string;
      errorCode?: string;
      expectedTenantId?: string;
      [k: string]: unknown;
    } = {};
    try {
      json = JSON.parse(result.text);
    } catch {
      res.status(502).json({ ok: false, error: 'Respons Katalog_Publik bukan JSON valid.' });
      return;
    }
    if (!json.ok) {
      res.status(json.errorCode === 'TENANT_MISMATCH' ? 409 : 403).json({
        ok: false,
        errorCode: json.errorCode,
        expectedTenantId: json.expectedTenantId,
        error: typeof json.error === 'string' ? json.error : 'Gagal menerbitkan katalog ke Sheets.',
      });
      return;
    }
    broadcastPublicCatalogUpdate('publish-catalog');
    res.json({ ok: true, count: parsed.data.rows.length, result: json });
  } catch (err) {
    res.status(502).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Gagal menghubungi Google Apps Script.',
    });
  }
});

// Test public getCatalog endpoint on GAS safely via server proxy
app.post('/api/cloud/test-catalog', async (req: Request, res: Response) => {
  const parsed = cloudTestCatalogSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'Parameter tes katalog tidak valid.' });
    return;
  }
  const resolved = resolveCloudTarget(req, parsed.data.url, undefined);
  if (!resolved.ok) {
    res.status(resolved.status).json({ ok: false, error: resolved.error });
    return;
  }
  try {
    const u = validateAppsScriptUrl(resolved.targetUrl);
    u.searchParams.set('action', 'getCatalog');
    u.searchParams.set('t', String(Date.now()));
    if (parsed.data.tenantId) u.searchParams.set('tenantId', parsed.data.tenantId.trim());
    const result = await fetchAppsScriptSafe(u.toString(), { method: 'GET' });
    if (result.status < 200 || result.status >= 300) {
      res.status(502).json({ ok: false, error: `Google Apps Script mengembalikan HTTP ${result.status}.` });
      return;
    }
    let json: Record<string, unknown> = {};
    try {
      json = JSON.parse(result.text) as Record<string, unknown>;
    } catch {
      res.status(502).json({ ok: false, error: 'Respons getCatalog bukan JSON valid.' });
      return;
    }
    if (!json.ok) {
      res.status(json.errorCode === 'TENANT_MISMATCH' ? 409 : 502).json({
        ok: false,
        errorCode: json.errorCode,
        error: typeof json.error === 'string' ? json.error : 'Endpoint getCatalog gagal.',
      });
      return;
    }
    res.json({ ok: true, catalog: json });
  } catch (err) {
    res.status(502).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Gagal menghubungi endpoint getCatalog.',
    });
  }
});

// Admin-only: Persist linked KDKMP Mart app URL & non-sensitive storefront branding
app.post('/api/cloud/save-mart-link', requireAdmin, (req: Request, res: Response) => {
  const parsed = cloudSaveMartLinkSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'Parameter tautan KDKMP Mart tidak valid.' });
    return;
  }
  const cleanUrl = (parsed.data.martAppUrl || '').trim();
  if (cleanUrl && !isSafeExternalHttpUrl(cleanUrl)) {
    res.status(400).json({ ok: false, error: 'URL KDKMP Mart harus diawali https:// atau http://' });
    return;
  }
  liveStore.martAppUrl = cleanUrl;
  if (parsed.data.martProfile) {
    liveStore.martProfile = {
      tenantId: parsed.data.martProfile.tenantId.trim() || 'demo',
      coopName: parsed.data.martProfile.coopName.trim() || 'KDKMP Digital',
      coopTagline: (parsed.data.martProfile.coopTagline || '').trim(),
      coopAddress: (parsed.data.martProfile.coopAddress || '').trim(),
      themeColor: (parsed.data.martProfile.themeColor || '#1B5E20').trim(),
      accentColor: (parsed.data.martProfile.accentColor || '#D4A017').trim(),
    };
  }
  liveStore.updatedAt = new Date().toISOString();
  publicLiveStateCache = null;
  saveLiveStore(liveStore);
  broadcastPublicCatalogUpdate('mart-link-updated');
  broadcastSseEvent('presence', {
    onlineUsers: getOnlineUsersList(),
    martAppUrl: liveStore.martAppUrl || '',
  });
  res.json({
    ok: true,
    martAppUrl: liveStore.martAppUrl || '',
    martProfile: liveStore.martProfile || null,
  });
});

// Serve unified Google Apps Script gatekeeper template directly (no secrets inside)
app.get(
  ['/api/code-gs', '/code.gs', '/apps-script/Code.gs'],
  (req: Request, res: Response, next: NextFunction) => {
    // Allow Vite dev server module imports (e.g. `import ... from '../../apps-script/Code.gs?raw'`)
    if (
      req.path === '/apps-script/Code.gs' &&
      ('import' in req.query ||
        'raw' in req.query ||
        't' in req.query ||
        req.headers['sec-fetch-dest'] === 'script')
    ) {
      next();
      return;
    }
    const codePath = path.resolve(ROOT_DIR, 'apps-script', 'Code.gs');
    try {
      const content = fs.readFileSync(codePath, 'utf-8');
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache');
      if (req.query.download === '1') {
        res.setHeader('Content-Disposition', 'attachment; filename="Code.gs"');
      }
      res.send(content);
    } catch {
      res.status(404).type('text/plain').send('File apps-script/Code.gs tidak ditemukan.');
    }
  }
);

// Scoped Public CORS Middleware (strictly ONLY for /api/public/* storefront bridge)
app.use('/api/public', (req: Request, res: Response, next: NextFunction) => {
  const origin = req.headers.origin;
  if (
    typeof origin === 'string' &&
    (/^https:\/\/[a-zA-Z0-9._-]+(?::\d+)?$/.test(origin) ||
      /^http:\/\/(localhost|127\.0\.0\.1)(?::\d+)?$/.test(origin))
  ) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  } else {
    res.setHeader('Access-Control-Allow-Origin', '*');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
});

// Public Storefront Bridge 1: Non-sensitive cooperative branding & metadata
app.get('/api/public/info', (_req: Request, res: Response) => {
  const central = getCentralGasConfig();
  const profile = liveStore.martProfile;
  res.json({
    ok: true,
    bridgeVersion: '1.1',
    tenantId: profile?.tenantId || 'demo',
    coopName: profile?.coopName || 'KDKMP Digital',
    coopTagline: profile?.coopTagline || 'Koperasi Desa/Kelurahan Merah Putih',
    coopAddress: profile?.coopAddress || '',
    themeColor: profile?.themeColor || '#1B5E20',
    accentColor: profile?.accentColor || '#D4A017',
    martAppUrl: liveStore.martAppUrl || '',
    gasConfigured: Boolean(central.url),
    realtimeStream: true,
    supportsDeliveryFee: true,
    time: new Date().toISOString(),
  });
});

let publicCatalogCache: {
  tenantId: string;
  cache: VersionedJsonCache;
} | null = null;

// Public read-only SSE clients for KDKMP Mart real-time stock notifications (never sends private data)
const publicStreamClients = new Set<Response>();
let publicCatalogBroadcastTimer: NodeJS.Timeout | null = null;
let pendingPublicCatalogReason = 'stock-updated';

function broadcastPublicCatalogUpdate(reason = 'stock-updated'): void {
  publicCatalogCache = null;
  pendingPublicCatalogReason = reason;
  if (publicStreamClients.size === 0) return;
  if (publicCatalogBroadcastTimer) return;
  publicCatalogBroadcastTimer = setTimeout(() => {
    publicCatalogBroadcastTimer = null;
    if (publicStreamClients.size === 0) return;
    const frame = `event: catalog-updated\ndata: ${JSON.stringify({
      version: liveStore.version,
      updatedAt: liveStore.updatedAt || new Date().toISOString(),
      reason: pendingPublicCatalogReason,
    })}\n\n`;
    for (const clientRes of Array.from(publicStreamClients)) {
      if (clientRes.writableEnded || clientRes.destroyed || clientRes.writableLength > 500_000) {
        publicStreamClients.delete(clientRes);
        continue;
      }
      try {
        clientRes.write(frame);
      } catch {
        publicStreamClients.delete(clientRes);
      }
    }
  }, 250);
}

// Public Storefront Bridge 2: Public product catalog (NEVER exposes buyPrice, NIK, KK, or tokens)
app.get('/api/public/catalog', async (req: Request, res: Response) => {
  const activeTenantId = liveStore.martProfile?.tenantId || 'demo';
  const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
  if (
    !forceRefresh &&
    publicCatalogCache &&
    publicCatalogCache.cache.version === liveStore.version &&
    publicCatalogCache.tenantId === activeTenantId
  ) {
    sendCachedJsonResponse(req, res, publicCatalogCache.cache);
    return;
  }

  const products = Array.isArray(liveStore.state.products) ? liveStore.state.products : [];
  const publicItems = products
    .filter((p) => p.publishToMart !== false)
    .map((p) => ({
      id: String(p.id || ''),
      sku: String(p.sku || ''),
      name: String(p.name || '-'),
      category: String(p.category || 'Reguler'),
      price: Math.max(0, Number(p.sellPrice ?? 0) || 0),
      stock: Math.max(0, Number(p.stock ?? 0) || 0),
      unit: String(p.unit || 'Pcs'),
      description: String(p.martDescription || ''),
      photoUrl: String(p.martPhotoUrl || ''),
      status: 'TAMPIL',
    }));

  if (publicItems.length > 0) {
    const built = buildVersionedJsonCache(liveStore.version, {
      ok: true,
      source: 'bridge',
      tenantId: activeTenantId,
      items: publicItems,
      time: liveStore.updatedAt || new Date().toISOString(),
    });
    publicCatalogCache = { tenantId: activeTenantId, cache: built };
    sendCachedJsonResponse(req, res, built);
    return;
  }

  const central = getCentralGasConfig();
  if (central.url) {
    try {
      const u = validateAppsScriptUrl(central.url);
      u.searchParams.set('action', 'getCatalog');
      const result = await fetchAppsScriptSafe(u.toString(), { method: 'GET' });
      if (result.status >= 200 && result.status < 300) {
        const parsed = JSON.parse(result.text) as { ok?: boolean; items?: unknown[]; tenantId?: string };
        if (parsed.ok && Array.isArray(parsed.items)) {
          res.json({
            ok: true,
            source: 'gas',
            tenantId: parsed.tenantId || activeTenantId,
            items: parsed.items,
            time: new Date().toISOString(),
          });
          return;
        }
      }
    } catch {
      // fall through to empty list
    }
  }

  res.json({
    ok: true,
    source: 'bridge',
    tenantId: activeTenantId,
    items: [],
    time: new Date().toISOString(),
  });
});

// Public Storefront Bridge 2b: Read-only SSE stream notifying KDKMP Mart when ready stock changes
app.get('/api/public/stream', (req: Request, res: Response) => {
  if (publicStreamClients.size >= 150) {
    res.status(503).json({ ok: false, error: 'Koneksi realtime katalog sedang penuh.' });
    return;
  }
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  publicStreamClients.add(res);
  res.write(
    `event: catalog-ready\ndata: ${JSON.stringify({
      ok: true,
      version: liveStore.version,
      updatedAt: liveStore.updatedAt || new Date().toISOString(),
    })}\n\n`
  );

  const heartbeat = setInterval(() => {
    if (res.writableEnded || res.destroyed) {
      clearInterval(heartbeat);
      publicStreamClients.delete(res);
      return;
    }
    try {
      res.write(': ping\n\n');
    } catch {
      clearInterval(heartbeat);
      publicStreamClients.delete(res);
    }
  }, 25000);

  req.on('close', () => {
    clearInterval(heartbeat);
    publicStreamClients.delete(res);
  });
});

// Public Storefront Bridge 3: Receive customer checkout order from KDKMP Mart (append-only, rate-limited)
app.post('/api/public/order', async (req: Request, res: Response) => {
  if (!checkRateLimit(publicOrderAttempts, getClientIp(req), 120, 10 * 60 * 1000)) {
    res.status(429).json({ ok: false, error: 'Terlalu banyak pengiriman pesanan. Coba beberapa menit lagi.' });
    return;
  }
  const parsed = publicOrderSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'Data pesanan KDKMP Mart tidak lengkap atau tidak valid.' });
    return;
  }

  const requestedTenant = (parsed.data.tenantId || '').trim();
  const activeTenant = (liveStore.martProfile?.tenantId || '').trim();
  if (
    requestedTenant &&
    activeTenant &&
    activeTenant !== 'demo' &&
    requestedTenant !== 'demo' &&
    requestedTenant !== activeTenant
  ) {
    res.status(409).json({
      ok: false,
      errorCode: 'TENANT_MISMATCH',
      expectedTenantId: activeTenant,
      error: `Storefront KDKMP Mart (${requestedTenant}) tidak cocok dengan tenant koperasi aktif (${activeTenant}).`,
    });
    return;
  }

  const d = parsed.data;
  const products = Array.isArray(liveStore.state.products) ? liveStore.state.products : [];
  const normalizedItems = d.items.map((it) => {
    const prodId = String(it.productId ?? it.product_id ?? it.id ?? '').trim();
    const sku = String(it.sku ?? '').trim();
    const rawName = String(it.name ?? it.nama ?? 'Produk').trim();
    const matched =
      (prodId && products.find((p) => String(p.id) === prodId)) ||
      (sku && products.find((p) => String(p.sku || '').trim().toUpperCase() === sku.toUpperCase())) ||
      products.find((p) => String(p.name || '').trim().toLowerCase() === rawName.toLowerCase());
    const unitPrice = matched
      ? Math.max(0, Number(matched.sellPrice ?? 0) || 0)
      : Math.max(0, Number(it.price ?? it.harga ?? 0) || 0);
    const qty = Math.max(1, Math.round(it.qty));
    return {
      productId: matched ? String(matched.id) : prodId || undefined,
      sku: matched ? String(matched.sku || '') : sku || undefined,
      name: matched ? String(matched.name || rawName) : rawName,
      qty,
      price: unitPrice,
      subtotal: qty * unitPrice,
    };
  });

  const itemsSubtotal = normalizedItems.reduce((sum, it) => sum + it.subtotal, 0);
  const rawMode = String(d.deliveryMode ?? d.delivery_mode ?? '').trim().toUpperCase();
  const deliveryMode: 'DELIVERY' | 'PICKUP' | undefined =
    rawMode === 'DELIVERY' || rawMode === 'DELIVERY_ORDER' || rawMode === 'ANTAR'
      ? 'DELIVERY'
      : rawMode === 'PICKUP' || rawMode === 'AMBIL'
        ? 'PICKUP'
        : undefined;
  const rawDistance = d.distanceKm ?? d.distance_km;
  const distanceKm =
    typeof rawDistance === 'number' && Number.isFinite(rawDistance) && rawDistance > 0
      ? Math.round(rawDistance * 10) / 10
      : undefined;
  const rawFee = d.deliveryFee ?? d.delivery_fee ?? d.ongkir;
  const deliveryFee =
    deliveryMode === 'PICKUP'
      ? 0
      : typeof rawFee === 'number' && Number.isFinite(rawFee) && rawFee > 0
        ? Math.round(rawFee)
        : 0;
  const resolvedMode: 'DELIVERY' | 'PICKUP' | undefined =
    deliveryMode || (deliveryFee > 0 ? 'DELIVERY' : undefined);
  const total = itemsSubtotal + deliveryFee;

  const nowIso = new Date().toISOString();
  const orderId = `MKT-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
  const customerName = String(d.customerName ?? d.nama_pembeli ?? 'Pembeli KDKMP Mart').trim();
  const customerPhone = String(d.customerPhone ?? d.no_hp ?? '').trim();
  const customerAddress = String(d.customerAddress ?? d.alamat ?? '').trim();
  const paymentMethod = String(d.paymentMethod ?? d.metode_bayar ?? 'COD').trim();
  const rawNotes = String(d.notes ?? d.catatan ?? '').trim();
  // Compact tag keeps Google Sheets Order_Marketplace 100% backward-compatible with zero new columns
  let deliveryTag = '';
  if (resolvedMode === 'DELIVERY') {
    const tagParts = ['DELIVERY'];
    if (distanceKm !== undefined) tagParts.push(`${distanceKm} km`);
    if (deliveryFee > 0) tagParts.push(`Transport Rp${deliveryFee.toLocaleString('id-ID')}`);
    deliveryTag = `[${tagParts.join(' · ')}]`;
  } else if (resolvedMode === 'PICKUP') {
    deliveryTag = '[PICKUP]';
  }
  const notes = [deliveryTag, rawNotes].filter(Boolean).join(' ').slice(0, 450);

  const orderRow: Record<string, unknown> = {
    order_id: orderId,
    tanggal: nowIso,
    nama_pembeli: customerName,
    no_hp: customerPhone,
    alamat: customerAddress,
    metode_bayar: paymentMethod,
    catatan: notes,
    items_json: JSON.stringify(normalizedItems),
    items_subtotal: itemsSubtotal,
    ...(resolvedMode ? { delivery_mode: resolvedMode } : {}),
    ...(distanceKm !== undefined ? { distance_km: distanceKm } : {}),
    ...(deliveryFee > 0 ? { delivery_fee: deliveryFee } : {}),
    total,
    status_order: 'BARU',
    pos_ref_id: '',
    processed_by: '',
    processed_at: '',
    tenant_id: activeTenant || requestedTenant || '',
    ...(Boolean(getCentralGasConfig().url) ? { _gasPending: true } : {}),
  };

  liveStore.marketplaceOrders = [
    orderRow,
    ...(Array.isArray(liveStore.marketplaceOrders) ? liveStore.marketplaceOrders : []),
  ].slice(0, 300);
  saveLiveStore(liveStore);

  const { _gasPending: _omitPending, ...publicOrderRow } = orderRow;
  broadcastSseEvent('marketplace-order', { order: publicOrderRow });

  // Non-blocking best-effort forward to shared Google Sheets Order_Marketplace (auto-retried via _gasPending on failure)
  const central = getCentralGasConfig();
  const hasGasForward = Boolean(central.url);
  if (central.url) {
    const gasTargetUrl = central.url;
    const envToken = (process.env.GAS_SYNC_TOKEN || '').trim();
    void fetchAppsScriptSafe(gasTargetUrl, {
      method: 'POST',
      body: JSON.stringify({
        action: 'createOrder',
        tenantId: activeTenant || requestedTenant || '',
        order_id: orderId,
        customerName,
        customerPhone,
        customerAddress,
        paymentMethod,
        notes,
        items: normalizedItems,
        total,
        ...(envToken ? { syncToken: envToken } : {}),
      }),
    })
      .then((gasRes) => {
        if (gasRes.status >= 200 && gasRes.status < 300) {
          try {
            const parsedGas = JSON.parse(gasRes.text) as { ok?: boolean };
            if (parsedGas.ok) {
              orderRow._gasPending = false;
              saveLiveStore(liveStore);
            }
          } catch {
            // keep _gasPending=true so next refresh retries
          }
        }
      })
      .catch(() => {
        // Non-fatal: order is preserved in liveStore.marketplaceOrders with _gasPending=true
      });
  }

  res.status(201).json({
    ok: true,
    order_id: orderId,
    status_order: 'BARU',
    items_subtotal: itemsSubtotal,
    ...(resolvedMode ? { delivery_mode: resolvedMode } : {}),
    ...(distanceKm !== undefined ? { distance_km: distanceKm } : {}),
    delivery_fee: deliveryFee,
    total,
    gasSynced: false,
    gasQueued: hasGasForward,
    time: nowIso,
  });
});

// Real-time multi-user live state store & SSE streaming
const LIVE_STATE_FILE = path.resolve(DATA_DIR, 'live-state.json');

interface LiveClientConnection {
  clientId: string;
  res: Response;
  userName: string;
  position: string;
  shift: string;
  connectedAt: string;
  lastSeenAt: string;
}

interface LiveShiftSettings {
  googleFormUrl: string;
  tokenListrikFormUrl?: string;
  transferApnFormUrl?: string;
  gudangSoFormUrl?: string;
  gudangPoFormUrl?: string;
  waManagerName?: string;
  waCcTags?: string;
  waBranchLabel?: string;
  waBranchSlug?: string;
}

function sanitizeShiftFormUrl(val: unknown): string {
  if (typeof val !== 'string') return '';
  const trimmed = val.trim().slice(0, 500);
  if (!trimmed) return '';
  try {
    const u = new URL(trimmed);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : '';
  } catch {
    return '';
  }
}

const DEFAULT_PLAIN_WA_CC_TEXT = ['cc', 'Ketua Pengurus', 'Manager Koperasi'].join('\n');

function sanitizeShiftTextSetting(val: unknown, maxLen = 240): string {
  if (typeof val !== 'string') return '';
  return val.replace(/\r\n/g, '\n').trim().slice(0, maxLen);
}

function normalizeShiftSettings(raw: unknown): LiveShiftSettings {
  const s = (raw && typeof raw === 'object' ? raw : {}) as Partial<LiveShiftSettings>;
  return {
    googleFormUrl: sanitizeShiftFormUrl(s.googleFormUrl),
    tokenListrikFormUrl: sanitizeShiftFormUrl(s.tokenListrikFormUrl),
    transferApnFormUrl: sanitizeShiftFormUrl(s.transferApnFormUrl),
    gudangSoFormUrl: sanitizeShiftFormUrl(s.gudangSoFormUrl),
    gudangPoFormUrl: sanitizeShiftFormUrl(s.gudangPoFormUrl),
    waManagerName: sanitizeShiftTextSetting(s.waManagerName, 120),
    waCcTags: sanitizeShiftTextSetting(s.waCcTags, 1000),
    waBranchLabel: sanitizeShiftTextSetting(s.waBranchLabel, 120),
    waBranchSlug: sanitizeShiftTextSetting(s.waBranchSlug, 120),
  };
}

interface LiveAppSnapshot {
  cashBooks: { retail: number; simpin: number; subsidi: number };
  products: Array<Record<string, unknown>>;
  members: Array<Record<string, unknown>>;
  loans: Array<Record<string, unknown>>;
  transactions: Array<Record<string, unknown>>;
  subsidyRecords: Array<Record<string, unknown>>;
  rdkkRecipients: Array<Record<string, unknown>>;
  employees: Array<Record<string, unknown>>;
  attendance: Array<Record<string, unknown>>;
  stockLogs: Array<Record<string, unknown>>;
  goodsReceipts: Array<Record<string, unknown>>;
  sarpras: Array<Record<string, unknown>>;
  vehicles: Array<Record<string, unknown>>;
  vehicleLogs: Array<Record<string, unknown>>;
  activeShift: Record<string, unknown> | null;
  shiftSettings: LiveShiftSettings;
  shifts: Array<Record<string, unknown>>;
  loginLogs: Array<Record<string, unknown>>;
  cashLogs: Array<Record<string, unknown>>;
  auditLogs: Array<Record<string, unknown>>;
  reportArchives: Array<Record<string, unknown>>;
  adminRequests: Array<Record<string, unknown>>;
}

interface LiveStoreData {
  version: number;
  updatedAt: string;
  initialized: boolean;
  sharedGasUrl: string;
  sharedGasEnvDisabled?: boolean;
  martAppUrl?: string;
  martProfile?: {
    tenantId: string;
    coopName: string;
    coopTagline: string;
    coopAddress: string;
    themeColor: string;
    accentColor: string;
  };
  marketplaceOrders?: Array<Record<string, unknown>>;
  waCcPlainTextV1?: boolean;
  cleanLaunchV1?: boolean;
  cleanLaunchV2?: boolean;
  deletedSarprasIds: string[];
  deletedVehicleIds: string[];
  deletedEmployeeIds: string[];
  deletedArchiveIds: string[];
  deletedRequestIds: string[];
  deletedRdkkIds: string[];
  state: LiveAppSnapshot;
}

function createEmptyLiveSnapshot(): LiveAppSnapshot {
  return {
    cashBooks: { retail: 1250000, simpin: 3400000, subsidi: 450000 },
    products: [],
    members: [],
    loans: [],
    transactions: [],
    subsidyRecords: [],
    rdkkRecipients: [],
    employees: [],
    attendance: [],
    stockLogs: [],
    goodsReceipts: [],
    sarpras: [],
    vehicles: [],
    vehicleLogs: [],
    activeShift: null,
    shiftSettings: {
      googleFormUrl: '',
      tokenListrikFormUrl: '',
      transferApnFormUrl: '',
      gudangSoFormUrl: '',
      gudangPoFormUrl: '',
      waManagerName: '',
      waCcTags: DEFAULT_PLAIN_WA_CC_TEXT,
      waBranchLabel: '',
      waBranchSlug: '',
    },
    shifts: [],
    loginLogs: [],
    cashLogs: [],
    auditLogs: [],
    reportArchives: [],
    adminRequests: [],
  };
}

const DEFAULT_SHARED_GAS_URL = '';

function loadLiveStore(): LiveStoreData {
  const fallback: LiveStoreData = {
    version: 0,
    updatedAt: new Date().toISOString(),
    initialized: false,
    sharedGasUrl: DEFAULT_SHARED_GAS_URL,
    martAppUrl: '',
    marketplaceOrders: [],
    waCcPlainTextV1: true,
    cleanLaunchV1: true,
    cleanLaunchV2: true,
    deletedSarprasIds: [],
    deletedVehicleIds: [],
    deletedEmployeeIds: [],
    deletedArchiveIds: [],
    deletedRequestIds: [],
    deletedRdkkIds: [],
    state: createEmptyLiveSnapshot(),
  };
  try {
    if (!fs.existsSync(LIVE_STATE_FILE)) return fallback;
    const raw = fs.readFileSync(LIVE_STATE_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<LiveStoreData>;
    const st = (parsed.state || {}) as Partial<LiveAppSnapshot>;
    const cb = (st.cashBooks || {}) as Partial<LiveAppSnapshot['cashBooks']>;
    const normalizedSettings = normalizeShiftSettings(st.shiftSettings);
    const needsWaCcPlainMigration = parsed.waCcPlainTextV1 !== true;
    const needsCleanLaunchMigration = parsed.cleanLaunchV2 !== true;
    const loaded: LiveStoreData = {
      version:
        (typeof parsed.version === 'number' ? parsed.version : 0) +
        (needsCleanLaunchMigration ? 1 : 0),
      updatedAt: needsCleanLaunchMigration
        ? new Date().toISOString()
        : typeof parsed.updatedAt === 'string'
          ? parsed.updatedAt
          : fallback.updatedAt,
      initialized: Boolean(parsed.initialized),
      sharedGasUrl: typeof parsed.sharedGasUrl === 'string' ? parsed.sharedGasUrl : '',
      sharedGasEnvDisabled: Boolean(parsed.sharedGasEnvDisabled),
      martAppUrl: typeof parsed.martAppUrl === 'string' && isSafeExternalHttpUrl(parsed.martAppUrl) ? parsed.martAppUrl.trim() : '',
      martProfile:
        parsed.martProfile && typeof parsed.martProfile === 'object'
          ? {
              tenantId: String(parsed.martProfile.tenantId || 'demo'),
              coopName: String(parsed.martProfile.coopName || 'KDKMP Digital'),
              coopTagline: String(parsed.martProfile.coopTagline || ''),
              coopAddress: String(parsed.martProfile.coopAddress || ''),
              themeColor: String(parsed.martProfile.themeColor || '#1B5E20'),
              accentColor: String(parsed.martProfile.accentColor || '#D4A017'),
            }
          : undefined,
      marketplaceOrders: Array.isArray(parsed.marketplaceOrders)
        ? parsed.marketplaceOrders.slice(0, 300)
        : [],
      waCcPlainTextV1: true,
      cleanLaunchV1: true,
      cleanLaunchV2: true,
      deletedSarprasIds: needsCleanLaunchMigration
        ? []
        : Array.isArray(parsed.deletedSarprasIds)
          ? parsed.deletedSarprasIds.map(String).slice(-200)
          : [],
      deletedVehicleIds: needsCleanLaunchMigration
        ? []
        : Array.isArray(parsed.deletedVehicleIds)
          ? parsed.deletedVehicleIds.map(String).slice(-200)
          : [],
      deletedEmployeeIds: Array.isArray(parsed.deletedEmployeeIds)
        ? parsed.deletedEmployeeIds.map(String).slice(-200)
        : [],
      deletedArchiveIds: needsCleanLaunchMigration
        ? []
        : Array.isArray(parsed.deletedArchiveIds)
          ? parsed.deletedArchiveIds.map(String).slice(-200)
          : [],
      deletedRequestIds: needsCleanLaunchMigration
        ? []
        : Array.isArray(parsed.deletedRequestIds)
          ? parsed.deletedRequestIds.map(String).slice(-200)
          : [],
      deletedRdkkIds: Array.isArray(parsed.deletedRdkkIds)
        ? parsed.deletedRdkkIds.map(String).slice(-500)
        : [],
      state: {
        cashBooks: {
          retail: Number.isFinite(Number(cb.retail)) ? Number(cb.retail) : 1250000,
          simpin: Number.isFinite(Number(cb.simpin)) ? Number(cb.simpin) : 3400000,
          subsidi: Number.isFinite(Number(cb.subsidi)) ? Number(cb.subsidi) : 450000,
        },
        products: Array.isArray(st.products) ? st.products : [],
        members: Array.isArray(st.members) ? st.members : [],
        loans: needsCleanLaunchMigration ? [] : Array.isArray(st.loans) ? st.loans : [],
        transactions: needsCleanLaunchMigration
          ? []
          : Array.isArray(st.transactions)
            ? st.transactions
            : [],
        subsidyRecords: needsCleanLaunchMigration
          ? []
          : Array.isArray(st.subsidyRecords)
            ? st.subsidyRecords
            : [],
        rdkkRecipients: Array.isArray(st.rdkkRecipients) ? st.rdkkRecipients : [],
        employees: Array.isArray(st.employees) ? st.employees : [],
        attendance: needsCleanLaunchMigration
          ? []
          : Array.isArray(st.attendance)
            ? st.attendance
            : [],
        stockLogs: needsCleanLaunchMigration ? [] : Array.isArray(st.stockLogs) ? st.stockLogs : [],
        goodsReceipts: needsCleanLaunchMigration
          ? []
          : Array.isArray(st.goodsReceipts)
            ? st.goodsReceipts
            : [],
        sarpras: Array.isArray(st.sarpras) ? st.sarpras : [],
        vehicles: Array.isArray(st.vehicles) ? st.vehicles : [],
        vehicleLogs: needsCleanLaunchMigration
          ? []
          : Array.isArray(st.vehicleLogs)
            ? st.vehicleLogs
            : [],
        activeShift: needsCleanLaunchMigration
          ? null
          : st.activeShift && typeof st.activeShift === 'object'
            ? st.activeShift
            : null,
        shiftSettings: needsWaCcPlainMigration
          ? { ...normalizedSettings, waCcTags: DEFAULT_PLAIN_WA_CC_TEXT }
          : normalizedSettings,
        shifts: needsCleanLaunchMigration ? [] : Array.isArray(st.shifts) ? st.shifts : [],
        loginLogs: needsCleanLaunchMigration ? [] : Array.isArray(st.loginLogs) ? st.loginLogs : [],
        cashLogs: needsCleanLaunchMigration ? [] : Array.isArray(st.cashLogs) ? st.cashLogs : [],
        auditLogs: needsCleanLaunchMigration ? [] : Array.isArray(st.auditLogs) ? st.auditLogs : [],
        reportArchives: needsCleanLaunchMigration
          ? []
          : Array.isArray(st.reportArchives)
            ? st.reportArchives
            : [],
        adminRequests: needsCleanLaunchMigration
          ? []
          : Array.isArray(st.adminRequests)
            ? st.adminRequests
            : [],
      },
    };
    if (needsCleanLaunchMigration) {
      try {
        ensureDataDir();
        const sessionsFile = path.resolve(DATA_DIR, 'active-sessions.json');
        fs.writeFileSync(
          sessionsFile,
          JSON.stringify({ sessions: {}, revokedLoginIds: [] }, null, 2)
        );
        const exportsFile = path.resolve(DATA_DIR, 'report-auto-exports.json');
        if (fs.existsSync(exportsFile)) {
          const expRaw = JSON.parse(fs.readFileSync(exportsFile, 'utf8')) as {
            autoExportEnabled?: { mingguan?: boolean; bulanan?: boolean; tahunan?: boolean };
          };
          fs.writeFileSync(
            exportsFile,
            JSON.stringify(
              {
                autoExportEnabled: {
                  mingguan: expRaw.autoExportEnabled?.mingguan !== false,
                  bulanan: expRaw.autoExportEnabled?.bulanan !== false,
                  tahunan: expRaw.autoExportEnabled?.tahunan !== false,
                },
                exportedPeriods: {},
              },
              null,
              2
            )
          );
        }
      } catch (err) {
        console.error('Failed to clean auxiliary launch files:', err);
      }
    }
    if (needsWaCcPlainMigration || needsCleanLaunchMigration) {
      saveLiveStoreImmediate(loaded);
    }
    return loaded;
  } catch {
    return fallback;
  }
}

let liveStoreDirty = false;
let liveStoreSaveTimer: NodeJS.Timeout | null = null;
let liveStoreWriteQueue: Promise<void> = Promise.resolve();
let liveStoreLatestRef: LiveStoreData | null = null;

function saveLiveStoreImmediate(data: LiveStoreData): void {
  liveStoreLatestRef = data;
  liveStoreDirty = false;
  if (liveStoreSaveTimer) {
    clearTimeout(liveStoreSaveTimer);
    liveStoreSaveTimer = null;
  }
  try {
    ensureDataDir();
    const tmpFile = LIVE_STATE_FILE + '.tmp';
    fs.writeFileSync(tmpFile, JSON.stringify(data));
    fs.renameSync(tmpFile, LIVE_STATE_FILE);
  } catch (err) {
    console.error('Failed to persist live-state.json:', err);
  }
}

function saveLiveStore(data: LiveStoreData, immediate = false): void {
  liveStoreLatestRef = data;
  if (immediate) {
    saveLiveStoreImmediate(data);
    return;
  }
  liveStoreDirty = true;
  if (liveStoreSaveTimer) return;
  liveStoreSaveTimer = setTimeout(() => {
    liveStoreSaveTimer = null;
    if (!liveStoreDirty || !liveStoreLatestRef) return;
    liveStoreDirty = false;
    const serialized = JSON.stringify(liveStoreLatestRef);
    liveStoreWriteQueue = liveStoreWriteQueue
      .then(async () => {
        ensureDataDir();
        const tmpFile = LIVE_STATE_FILE + '.async.tmp';
        await fs.promises.writeFile(tmpFile, serialized, 'utf8');
        await fs.promises.rename(tmpFile, LIVE_STATE_FILE);
      })
      .catch((err) => {
        console.error('Failed to persist live-state.json asynchronously:', err);
      });
  }, 150);
  liveStoreSaveTimer.unref?.();
}

const LIVE_SERVER_BOOT_ID = crypto.randomUUID();
let liveStore: LiveStoreData = loadLiveStore();
const liveClients = new Map<string, LiveClientConnection>();

// Single-device active account session locks persisted to disk
const ACTIVE_SESSIONS_FILE = path.resolve(DATA_DIR, 'active-sessions.json');

interface ActiveAccountSessionRecord {
  accountKey: string;
  userName: string;
  position: string;
  shift: string;
  loginId: string;
  deviceId: string;
  sessionToken: string;
  deviceLabel: string;
  loggedInAt: string;
  lastSeenAt: string;
}

interface ActiveSessionsStoreData {
  sessions: Record<string, ActiveAccountSessionRecord>;
  revokedLoginIds: string[];
}

function normalizeAccountKey(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ').slice(0, 80);
}

function makeDeviceTag(deviceId: string): string {
  return crypto.createHash('sha256').update(deviceId).digest('hex').slice(0, 6).toUpperCase();
}

function loadActiveSessionsStore(): ActiveSessionsStoreData {
  try {
    if (!fs.existsSync(ACTIVE_SESSIONS_FILE)) {
      return { sessions: {}, revokedLoginIds: [] };
    }
    const raw = fs.readFileSync(ACTIVE_SESSIONS_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<ActiveSessionsStoreData>;
    const cleanSessions: Record<string, ActiveAccountSessionRecord> = {};
    if (parsed.sessions && typeof parsed.sessions === 'object') {
      for (const [k, v] of Object.entries(parsed.sessions)) {
        if (
          v &&
          typeof v === 'object' &&
          typeof v.userName === 'string' &&
          typeof v.deviceId === 'string' &&
          typeof v.sessionToken === 'string' &&
          typeof v.loginId === 'string'
        ) {
          const normKey = normalizeAccountKey(v.accountKey || k || v.userName);
          if (normKey) {
            cleanSessions[normKey] = {
              accountKey: normKey,
              userName: v.userName.slice(0, 80),
              position: typeof v.position === 'string' ? v.position.slice(0, 80) : 'Kasir',
              shift: typeof v.shift === 'string' ? v.shift.slice(0, 60) : '-',
              loginId: v.loginId.slice(0, 100),
              deviceId: v.deviceId.slice(0, 120),
              sessionToken: v.sessionToken.slice(0, 128),
              deviceLabel: typeof v.deviceLabel === 'string' ? v.deviceLabel.slice(0, 80) : 'Perangkat Web',
              loggedInAt: typeof v.loggedInAt === 'string' ? v.loggedInAt : new Date().toISOString(),
              lastSeenAt: typeof v.lastSeenAt === 'string' ? v.lastSeenAt : new Date().toISOString(),
            };
          }
        }
      }
    }
    const revoked = Array.isArray(parsed.revokedLoginIds)
      ? parsed.revokedLoginIds.map(String).slice(-500)
      : [];
    return { sessions: cleanSessions, revokedLoginIds: revoked };
  } catch {
    return { sessions: {}, revokedLoginIds: [] };
  }
}

let activeSessionsDirty = false;
let activeSessionsSaveTimer: NodeJS.Timeout | null = null;
let activeSessionsWriteQueue: Promise<void> = Promise.resolve();
let activeSessionsLatestRef: ActiveSessionsStoreData | null = null;

function saveActiveSessionsStoreImmediate(data: ActiveSessionsStoreData): void {
  activeSessionsLatestRef = data;
  activeSessionsDirty = false;
  if (activeSessionsSaveTimer) {
    clearTimeout(activeSessionsSaveTimer);
    activeSessionsSaveTimer = null;
  }
  try {
    ensureDataDir();
    const tmpFile = ACTIVE_SESSIONS_FILE + '.tmp';
    fs.writeFileSync(tmpFile, JSON.stringify(data, null, 2), { mode: 0o600 });
    fs.renameSync(tmpFile, ACTIVE_SESSIONS_FILE);
  } catch (err) {
    console.error('Failed to persist active-sessions.json:', err);
  }
}

function saveActiveSessionsStore(data: ActiveSessionsStoreData, delayMs = 250): void {
  activeSessionsLatestRef = data;
  activeSessionsDirty = true;
  if (activeSessionsSaveTimer) return;
  activeSessionsSaveTimer = setTimeout(() => {
    activeSessionsSaveTimer = null;
    if (!activeSessionsDirty || !activeSessionsLatestRef) return;
    activeSessionsDirty = false;
    const serialized = JSON.stringify(activeSessionsLatestRef, null, 2);
    activeSessionsWriteQueue = activeSessionsWriteQueue
      .then(async () => {
        ensureDataDir();
        const tmpFile = ACTIVE_SESSIONS_FILE + '.async.tmp';
        await fs.promises.writeFile(tmpFile, serialized, { mode: 0o600 });
        await fs.promises.rename(tmpFile, ACTIVE_SESSIONS_FILE);
      })
      .catch((err) => {
        console.error('Failed to persist active-sessions.json asynchronously:', err);
      });
  }, delayMs);
  activeSessionsSaveTimer.unref?.();
}

const activeSessionsStore: ActiveSessionsStoreData = loadActiveSessionsStore();

function markLoginRevoked(loginId: string): void {
  if (!loginId) return;
  if (!activeSessionsStore.revokedLoginIds.includes(loginId)) {
    activeSessionsStore.revokedLoginIds.push(loginId);
    if (activeSessionsStore.revokedLoginIds.length > 500) {
      activeSessionsStore.revokedLoginIds = activeSessionsStore.revokedLoginIds.slice(-500);
    }
  }
}

function toPublicAccountSession(rec: ActiveAccountSessionRecord) {
  const onlineKeys = new Set<string>();
  for (const [cid, c] of liveClients.entries()) {
    if (c.res.writableEnded || c.res.destroyed) {
      liveClients.delete(cid);
      continue;
    }
    if (c.userName && c.userName !== 'Portal Login') {
      onlineKeys.add(normalizeAccountKey(c.userName));
    }
  }
  return {
    accountKey: rec.accountKey,
    userName: rec.userName,
    position: rec.position,
    shift: rec.shift,
    loginId: rec.loginId,
    deviceLabel: rec.deviceLabel,
    deviceTag: makeDeviceTag(rec.deviceId),
    loggedInAt: rec.loggedInAt,
    lastSeenAt: rec.lastSeenAt,
    isOnline: onlineKeys.has(rec.accountKey),
  };
}

const IDLE_SESSION_EXPIRY_MS = 12 * 60 * 60 * 1000;

function pruneExpiredActiveSessions(broadcastIfChanged = false): number {
  const nowMs = Date.now();
  let removed = 0;
  for (const [key, rec] of Object.entries(activeSessionsStore.sessions)) {
    const lastMs = new Date(rec.lastSeenAt || rec.loggedInAt || '').getTime();
    if (Number.isFinite(lastMs) && nowMs - lastMs > IDLE_SESSION_EXPIRY_MS) {
      delete activeSessionsStore.sessions[key];
      markLoginRevoked(rec.loginId);
      removed += 1;
    }
  }
  if (removed > 0) {
    saveActiveSessionsStore(activeSessionsStore);
    if (broadcastIfChanged) {
      broadcastSseEvent('sessions', { activeSessions: getPublicActiveSessionsList() });
    }
  }
  return removed;
}

setInterval(() => {
  pruneExpiredActiveSessions(true);
}, 15 * 60 * 1000).unref?.();

function getPublicActiveSessionsList() {
  pruneExpiredActiveSessions(false);
  const onlineKeys = new Set<string>();
  for (const [cid, c] of liveClients.entries()) {
    if (c.res.writableEnded || c.res.destroyed) {
      liveClients.delete(cid);
      continue;
    }
    if (c.userName && c.userName !== 'Portal Login') {
      onlineKeys.add(normalizeAccountKey(c.userName));
    }
  }
  return Object.values(activeSessionsStore.sessions)
    .map((rec) => ({
      accountKey: rec.accountKey,
      userName: rec.userName,
      position: rec.position,
      shift: rec.shift,
      loginId: rec.loginId,
      deviceLabel: rec.deviceLabel,
      deviceTag: makeDeviceTag(rec.deviceId),
      loggedInAt: rec.loggedInAt,
      lastSeenAt: rec.lastSeenAt,
      isOnline: onlineKeys.has(rec.accountKey),
    }))
    .sort((a, b) => new Date(b.loggedInAt).getTime() - new Date(a.loggedInAt).getTime());
}

function getOnlineUsersList() {
  const byIdentity = new Map<
    string,
    { clientId: string; userName: string; position: string; shift: string; connectedAt: string; lastSeenAt: string }
  >();
  for (const [cid, c] of liveClients.entries()) {
    if (c.res.writableEnded || c.res.destroyed) {
      liveClients.delete(cid);
      continue;
    }
    const entry = {
      clientId: c.clientId,
      userName: c.userName || 'Pengguna',
      position: c.position || 'Tamu / Portal Login',
      shift: c.shift || '-',
      connectedAt: c.connectedAt,
      lastSeenAt: c.lastSeenAt,
    };
    const key =
      c.userName && c.userName !== 'Portal Login'
        ? `${c.userName.toLowerCase()}::${c.position.toLowerCase()}`
        : c.clientId;
    byIdentity.set(key, entry);
  }
  return Array.from(byIdentity.values());
}

function sendSseEvent(res: Response, eventName: string, payload: unknown): void {
  try {
    res.write(`event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`);
  } catch {
    // ignore broken socket
  }
}

// Single-serialization O(1) JSON broadcast with backpressure zombie pruning
function broadcastSseEvent(eventName: string, payload: unknown): void {
  if (liveClients.size === 0) return;
  const frame = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const [cid, client] of liveClients.entries()) {
    if (
      client.res.writableEnded ||
      client.res.destroyed ||
      client.res.writableLength > 2_000_000
    ) {
      liveClients.delete(cid);
      try {
        if (!client.res.destroyed) client.res.destroy();
      } catch {
        // ignore
      }
      continue;
    }
    try {
      client.res.write(frame);
    } catch {
      liveClients.delete(cid);
    }
  }
}

let presenceBroadcastTimer: NodeJS.Timeout | null = null;
let includeSessionsInPresence = false;
let livePresenceSeq = 0;

function schedulePresenceBroadcast(includeSessions = false): void {
  livePresenceSeq += 1;
  if (includeSessions) includeSessionsInPresence = true;
  if (presenceBroadcastTimer) return;
  presenceBroadcastTimer = setTimeout(() => {
    presenceBroadcastTimer = null;
    const withSessions = includeSessionsInPresence;
    includeSessionsInPresence = false;
    broadcastSseEvent('presence', {
      onlineUsers: getOnlineUsersList(),
      ...(withSessions ? { activeSessions: getPublicActiveSessionsList() } : {}),
    });
  }, 300);
  presenceBroadcastTimer.unref?.();
}

function fastRecordEqual(a: Record<string, unknown>, b: Record<string, unknown>): boolean {
  if (a === b) return true;
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) return false;
  for (let i = 0; i < keysA.length; i += 1) {
    const k = keysA[i];
    if (!Object.prototype.hasOwnProperty.call(b, k)) return false;
    const va = a[k];
    const vb = b[k];
    if (va === vb) continue;
    if (
      va === null ||
      vb === null ||
      typeof va !== 'object' ||
      typeof vb !== 'object'
    ) {
      return false;
    }
    if (Array.isArray(va) && Array.isArray(vb)) {
      if (va.length !== vb.length) return false;
      if (JSON.stringify(va) !== JSON.stringify(vb)) return false;
      continue;
    }
    if (JSON.stringify(va) !== JSON.stringify(vb)) return false;
  }
  return true;
}

const PHOTO_KEYS = [
  'photo',
  'foto',
  'ktpPhoto',
  'kkPhoto',
  'selfiePhoto',
  'closeSelfiePhoto',
  'strukPhoto',
  'tokenListrikPhoto',
  'cctvPhoto',
  'buktiTransferPhoto',
] as const;

const DRIVE_URL_KEYS = [
  'driveUrl',
  'ktpDriveUrl',
  'kkDriveUrl',
  'selfieDriveUrl',
  'closeSelfieDriveUrl',
  'strukDriveUrl',
  'tokenDriveUrl',
  'cctvDriveUrl',
  'transferDriveUrl',
] as const;

function mergeRecordItem(
  existing: Record<string, unknown> | undefined,
  incoming: Record<string, unknown>
): Record<string, unknown> {
  if (!existing) return { ...incoming };
  const merged: Record<string, unknown> = { ...existing, ...incoming };
  for (const pk of PHOTO_KEYS) {
    const incVal = incoming[pk];
    const exVal = existing[pk];
    if ((!incVal || incVal === '') && typeof exVal === 'string' && exVal.length > 0) {
      merged[pk] = exVal;
    }
  }
  for (const dk of DRIVE_URL_KEYS) {
    const incVal = incoming[dk];
    const exVal = existing[dk];
    if ((!incVal || incVal === '') && typeof exVal === 'string' && exVal.length > 0) {
      merged[dk] = exVal;
    }
  }
  if (existing.syncStatus === 'synced' || incoming.syncStatus === 'synced') {
    merged.syncStatus = 'synced';
  }
  return merged;
}

function getRecordTimeMs(item: Record<string, unknown>): number {
  const raw =
    item.date || item.timestampISO || item.waktuDibuat || item.createdAt || item.periodEnd || '';
  if (typeof raw !== 'string' || !raw) return 0;
  const ms = new Date(raw).getTime();
  return Number.isFinite(ms) ? ms : 0;
}

function mergeArrayById(
  existing: Array<Record<string, unknown>>,
  incoming: Array<Record<string, unknown>> | undefined,
  options: {
    sortNewest?: boolean;
    maxItems?: number;
    tombstones?: Set<string>;
    maxPhotosToKeep?: number;
  } = {}
): {
  merged: Array<Record<string, unknown>>;
  newlyAdded: Array<Record<string, unknown>>;
  changedItems: Array<Record<string, unknown>>;
} {
  const map = new Map<string, Record<string, unknown>>();
  const existingKeys = new Set<string>();
  for (const item of existing) {
    const id = String(item.id || item.kode || '');
    if (!id || options.tombstones?.has(id)) continue;
    map.set(id, item);
    existingKeys.add(id);
  }
  const newlyAdded: Array<Record<string, unknown>> = [];
  const changedItems: Array<Record<string, unknown>> = [];
  for (const inc of incoming || []) {
    if (!inc || typeof inc !== 'object') continue;
    const id = String(inc.id || inc.kode || '');
    if (!id || options.tombstones?.has(id)) continue;
    const prev = map.get(id);
    const nextItem = mergeRecordItem(prev, inc);
    map.set(id, nextItem);
    if (!existingKeys.has(id)) {
      newlyAdded.push(nextItem);
      changedItems.push(nextItem);
    } else if (prev && !fastRecordEqual(prev, nextItem)) {
      changedItems.push(nextItem);
    }
  }
  let result = Array.from(map.values());
  if (options.sortNewest) {
    result.sort((a, b) => getRecordTimeMs(b) - getRecordTimeMs(a));
  }
  if (options.maxItems && result.length > options.maxItems) {
    result = result.slice(0, options.maxItems);
  }
  if (options.maxPhotosToKeep !== undefined) {
    const keepCount = options.maxPhotosToKeep;
    result = result.map((item, idx) => {
      if (idx < keepCount) return item;
      let stripped: Record<string, unknown> | null = null;
      for (const pk of PHOTO_KEYS) {
        const val = item[pk];
        if (typeof val === 'string' && val.startsWith('data:image')) {
          if (!stripped) stripped = { ...item };
          stripped[pk] = '';
        }
      }
      return stripped || item;
    });
  }
  return { merged: result, newlyAdded, changedItems };
}

const livePublishSchema = z.object({
  clientId: z.string().trim().min(2).max(100),
  action: z.string().trim().min(1).max(60),
  summary: z.string().max(300).optional(),
  actor: z
    .object({
      name: z.string().max(80).optional(),
      position: z.string().max(80).optional(),
      shift: z.string().max(60).optional(),
    })
    .optional(),
  sharedGasUrl: z.string().max(500).optional(),
  flags: z
    .object({
      reset: z.boolean().optional(),
      bootstrapIfEmpty: z.boolean().optional(),
      clearActiveShift: z.boolean().optional(),
      closedOpenShiftId: z.string().max(100).optional(),
      changedProductIds: z.array(z.string().max(100)).optional(),
      changedMemberIds: z.array(z.string().max(100)).optional(),
      deletedSarprasId: z.string().max(100).optional(),
      deletedVehicleId: z.string().max(100).optional(),
      deletedEmployeeId: z.string().max(100).optional(),
      deletedArchiveId: z.string().max(100).optional(),
      deletedRequestId: z.string().max(100).optional(),
      deletedRdkkId: z.string().max(100).optional(),
    })
    .optional(),
  state: z.record(z.string(), z.unknown()),
});

app.get('/api/live/ping', (_req: Request, res: Response) => {
  res.json({
    ok: true,
    serverBootId: LIVE_SERVER_BOOT_ID,
    version: liveStore.version,
    updatedAt: liveStore.updatedAt,
    initialized: liveStore.initialized,
    onlineUsers: getOnlineUsersList(),
    activeSessions: getPublicActiveSessionsList(),
  });
});

const EMPLOYEE_PII_FIELDS = [
  'nik',
  'noKk',
  'namaKepalaKeluarga',
  'ktpPhoto',
  'kkPhoto',
  'ktpDriveUrl',
  'kkDriveUrl',
  'faceDriveUrl',
  'ocrUpdatedAt',
  'tempatLahir',
  'tanggalLahir',
  'jenisKelamin',
  'agama',
  'statusPerkawinan',
  'golonganDarah',
  'pendidikan',
  'jurusan',
  'alamatKtp',
  'rtRw',
  'kelurahan',
  'kecamatan',
  'kotaKabupaten',
  'kodePos',
  'phone',
  'email',
  'emergencyName',
  'emergencyRelation',
  'emergencyPhone',
  'homeAddress',
  'homeLat',
  'homeLng',
  'homeSharelocUrl',
  'tanggalMulaiKerja',
  'bankName',
  'noRekening',
  'npwp',
  'bpjsKesehatan',
  'bpjsKetenagakerjaan',
  'bpjs',
  'catatanHr',
] as const;

function sanitizeStateForViewer(state: LiveAppSnapshot, isAdmin: boolean): LiveAppSnapshot {
  if (isAdmin) return state;
  return {
    ...state,
    employees: (state.employees || []).map((emp) => {
      const copy: Record<string, unknown> = { ...emp };
      for (const field of EMPLOYEE_PII_FIELDS) {
        delete copy[field];
      }
      return copy;
    }),
  };
}

let publicLiveStateCache: {
  presenceSeq: number;
  hasServerGasToken: boolean;
  sharedGasUrl: string;
  sharedGasSource: string;
  martAppUrl: string;
  cache: VersionedJsonCache;
} | null = null;

app.get('/api/live/state', (req: Request, res: Response) => {
  const central = getCentralGasConfig();
  const isAdminSession = Boolean(getValidSession(req));
  const hasToken = Boolean((process.env.GAS_SYNC_TOKEN || '').trim());
  const martUrl = liveStore.martAppUrl || '';

  if (
    !isAdminSession &&
    publicLiveStateCache &&
    publicLiveStateCache.cache.version === liveStore.version &&
    publicLiveStateCache.presenceSeq === livePresenceSeq &&
    publicLiveStateCache.sharedGasUrl === central.url &&
    publicLiveStateCache.sharedGasSource === central.source &&
    publicLiveStateCache.hasServerGasToken === hasToken &&
    publicLiveStateCache.martAppUrl === martUrl
  ) {
    sendCachedJsonResponse(req, res, publicLiveStateCache.cache);
    return;
  }

  const payload = {
    ok: true,
    serverBootId: LIVE_SERVER_BOOT_ID,
    version: liveStore.version,
    updatedAt: liveStore.updatedAt,
    initialized: liveStore.initialized,
    sharedGasUrl: central.url,
    sharedGasSource: central.source,
    hasServerGasToken: hasToken,
    martAppUrl: martUrl,
    deletedSarprasIds: liveStore.deletedSarprasIds,
    deletedVehicleIds: liveStore.deletedVehicleIds,
    deletedEmployeeIds: liveStore.deletedEmployeeIds,
    deletedArchiveIds: liveStore.deletedArchiveIds,
    deletedRequestIds: liveStore.deletedRequestIds,
    deletedRdkkIds: liveStore.deletedRdkkIds,
    state: sanitizeStateForViewer(liveStore.state, isAdminSession),
    onlineUsers: getOnlineUsersList(),
    activeSessions: getPublicActiveSessionsList(),
  };

  if (!isAdminSession) {
    const built = buildVersionedJsonCache(liveStore.version, payload);
    publicLiveStateCache = {
      presenceSeq: livePresenceSeq,
      hasServerGasToken: hasToken,
      sharedGasUrl: central.url,
      sharedGasSource: central.source,
      martAppUrl: martUrl,
      cache: built,
    };
    sendCachedJsonResponse(req, res, built);
    return;
  }
  sendCompressedJson(req, res, payload);
});

const MAX_SSE_CLIENTS = 1500;

app.get('/api/live/stream', (req: Request, res: Response) => {
  if (liveClients.size >= MAX_SSE_CLIENTS) {
    for (const [cid, c] of liveClients.entries()) {
      if (c.res.writableEnded || c.res.destroyed || c.res.writableLength > 500_000) {
        liveClients.delete(cid);
      }
    }
    if (liveClients.size >= MAX_SSE_CLIENTS) {
      res.status(503).json({ ok: false, error: 'Kapasitas koneksi real-time penuh, coba sesaat lagi.' });
      return;
    }
  }

  const clientId =
    typeof req.query.clientId === 'string' && req.query.clientId.trim()
      ? req.query.clientId.trim().slice(0, 100)
      : crypto.randomUUID();
  const userName =
    typeof req.query.userName === 'string' ? req.query.userName.trim().slice(0, 80) : 'Portal Login';
  const position =
    typeof req.query.position === 'string' ? req.query.position.trim().slice(0, 80) : '-';
  const shift = typeof req.query.shift === 'string' ? req.query.shift.trim().slice(0, 60) : '-';

  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  if (typeof res.flushHeaders === 'function') {
    res.flushHeaders();
  }

  const prevClient = liveClients.get(clientId);
  if (prevClient && prevClient.res !== res && !prevClient.res.destroyed) {
    try {
      prevClient.res.end();
    } catch {
      // ignore
    }
  }

  const nowIso = new Date().toISOString();
  liveClients.set(clientId, {
    clientId,
    res,
    userName: userName || 'Portal Login',
    position: position || '-',
    shift: shift || '-',
    connectedAt: nowIso,
    lastSeenAt: nowIso,
  });

  const central = getCentralGasConfig();
  sendSseEvent(res, 'init', {
    serverBootId: LIVE_SERVER_BOOT_ID,
    version: liveStore.version,
    updatedAt: liveStore.updatedAt,
    initialized: liveStore.initialized,
    sharedGasUrl: central.url,
    sharedGasSource: central.source,
    hasServerGasToken: Boolean((process.env.GAS_SYNC_TOKEN || '').trim()),
    martAppUrl: liveStore.martAppUrl || '',
    deletedSarprasIds: liveStore.deletedSarprasIds,
    deletedVehicleIds: liveStore.deletedVehicleIds,
    deletedEmployeeIds: liveStore.deletedEmployeeIds,
    deletedArchiveIds: liveStore.deletedArchiveIds,
    deletedRequestIds: liveStore.deletedRequestIds,
    deletedRdkkIds: liveStore.deletedRdkkIds,
    state: sanitizeStateForViewer(liveStore.state, Boolean(getValidSession(req))),
    onlineUsers: getOnlineUsersList(),
    activeSessions: getPublicActiveSessionsList(),
  });

  schedulePresenceBroadcast(false);

  const heartbeat = setInterval(() => {
    if (res.writableEnded || res.destroyed || res.writableLength > 2_000_000) {
      clearInterval(heartbeat);
      liveClients.delete(clientId);
      return;
    }
    const existing = liveClients.get(clientId);
    if (existing) existing.lastSeenAt = new Date().toISOString();
    res.write(': ping\n\n');
  }, 20000);
  heartbeat.unref?.();

  req.on('close', () => {
    clearInterval(heartbeat);
    const current = liveClients.get(clientId);
    if (current && current.res === res) {
      liveClients.delete(clientId);
      schedulePresenceBroadcast(false);
    }
  });
});

const faceVerifyAttempts = new Map<string, { count: number; resetAt: number }>();

const faceVerifySchema = z.object({
  employeeId: z.string().min(1).max(80),
  employeeName: z.string().max(120).optional(),
  selfieBase64: z.string().min(100).max(4_500_000),
  referencePhotoBase64: z.string().max(4_500_000).optional(),
});

function parseImageDataUrl(dataUrl: string): { mimeType: 'image/jpeg' | 'image/png' | 'image/webp'; data: string } | null {
  const m = dataUrl.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!m) return null;
  return { mimeType: m[1] as 'image/jpeg' | 'image/png' | 'image/webp', data: m[2] };
}

app.post('/api/auth/verify-face', async (req: Request, res: Response) => {
  const ip = getClientIp(req);
  const now = Date.now();
  const bucket = faceVerifyAttempts.get(ip);
  if (bucket && bucket.resetAt > now && bucket.count >= 25) {
    res.status(429).json({
      ok: false,
      error: 'Terlalu banyak percobaan scan wajah. Tunggu beberapa menit lalu coba lagi.',
    });
    return;
  }
  if (!bucket || bucket.resetAt <= now) {
    faceVerifyAttempts.set(ip, { count: 1, resetAt: now + 5 * 60 * 1000 });
  } else {
    bucket.count += 1;
  }

  if (!process.env.GEMINI_API_KEY) {
    res.status(503).json({
      ok: false,
      error: 'Layanan verifikasi scan wajah belum aktif karena GEMINI_API_KEY belum tersedia di server.',
    });
    return;
  }

  const parsed = faceVerifySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      ok: false,
      error: 'Data foto scan wajah tidak valid atau ukuran terlalu besar.',
    });
    return;
  }

  const serverEmp = liveStore.state.employees.find(
    (e) => String(e.id) === parsed.data.employeeId
  );
  const serverPhoto = serverEmp && typeof serverEmp.photo === 'string' ? serverEmp.photo.trim() : '';
  const refDataUrl = serverPhoto || (parsed.data.referencePhotoBase64 || '').trim();

  if (!refDataUrl) {
    res.status(400).json({
      ok: false,
      noReferencePhoto: true,
      error: 'Foto referensi karyawan belum terdaftar. Hubungi Admin untuk menambahkan foto.',
    });
    return;
  }

  const refImg = parseImageDataUrl(refDataUrl);
  const selfieImg = parseImageDataUrl(parsed.data.selfieBase64.trim());
  if (!refImg || !selfieImg) {
    res.status(400).json({
      ok: false,
      error: 'Format foto harus JPG, PNG, atau WebP yang valid.',
    });
    return;
  }

  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      store: false,
      system_instruction:
        'Anda adalah sistem verifikasi identitas wajah untuk portal login absensi koperasi. Bandingkan dua foto berikut: Foto 1 adalah foto referensi resmi karyawan yang didaftarkan Admin, dan Foto 2 adalah foto selfie langsung saat login (abaikan watermark GPS, peta mini, dan teks waktu di bagian bawah Foto 2). Periksa apakah ada satu wajah manusia yang jelas di Foto 2 dan apakah itu adalah orang yang SAMA dengan Foto 1. Toleransi pencahayaan berbeda, sudut ringan, kacamata, atau perubahan ekspresi wajar, namun TOLAK jika struktur wajah (mata, hidung, bentuk rahang, bibir, proporsi wajah) jelas milik orang berbeda, atau wajah tertutup/kabur/gelap/tidak terlihat jelas. Kembalikan JSON sesuai skema.',
      input: [
        { type: 'text', text: `Foto 1 (Foto referensi resmi karyawan${parsed.data.employeeName ? `: ${parsed.data.employeeName}` : ''}):` },
        { type: 'image', mime_type: refImg.mimeType, data: refImg.data },
        { type: 'text', text: 'Foto 2 (Selfie langsung saat scan wajah login):' },
        { type: 'image', mime_type: selfieImg.mimeType, data: selfieImg.data },
        { type: 'text', text: 'Evaluasi kecocokan wajah Foto 2 terhadap Foto 1 dan kembalikan hasil JSON.' },
      ],
      generation_config: { thinking_level: 'low' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            faceDetected: {
              type: 'boolean',
              description: 'True jika ada wajah manusia jelas terlihat di Foto 2',
            },
            isMatch: {
              type: 'boolean',
              description: 'True jika wajah di Foto 2 adalah orang yang sama dengan Foto 1',
            },
            confidence: {
              type: 'integer',
              description: 'Skor keyakinan kecocokan 0 sampai 100',
            },
            reason: {
              type: 'string',
              description: 'Penjelasan singkat hasil perbandingan wajah dalam Bahasa Indonesia',
            },
          },
          required: ['faceDetected', 'isMatch', 'confidence', 'reason'],
        },
      },
    });

    const rawText = (interaction.output_text || '').trim();
    if (!rawText) {
      res.status(502).json({
        ok: false,
        error: 'Server verifikasi wajah tidak mengembalikan hasil. Silakan ulangi scan.',
      });
      return;
    }

    const result = JSON.parse(rawText) as {
      faceDetected?: boolean;
      isMatch?: boolean;
      confidence?: number;
      reason?: string;
    };
    const faceDetected = Boolean(result.faceDetected);
    const isMatch = Boolean(result.isMatch);
    const confidence = Math.max(0, Math.min(100, Math.round(Number(result.confidence) || 0)));
    const verified = faceDetected && isMatch && confidence >= 65;
    const reason =
      typeof result.reason === 'string' && result.reason.trim()
        ? result.reason.trim()
        : verified
          ? 'Wajah cocok dengan foto karyawan terdaftar.'
          : !faceDetected
            ? 'Wajah tidak terdeteksi jelas di foto selfie.'
            : 'Wajah tidak sesuai dengan foto karyawan terdaftar.';

    res.json({
      ok: true,
      verified,
      faceDetected,
      isMatch,
      confidence,
      reason,
    });
  } catch (err) {
    console.error('verify-face error:', err);
    const msg = err instanceof Error ? err.message : '';
    const isRate = msg.includes('429') || msg.toLowerCase().includes('quota') || msg.toLowerCase().includes('exhausted');
    res.status(isRate ? 429 : 502).json({
      ok: false,
      error: isRate
        ? 'Kuota layanan verifikasi wajah sedang penuh. Coba beberapa saat lagi.'
        : 'Gagal menghubungi layanan verifikasi wajah. Silakan coba ulang.',
    });
  }
});

app.post('/api/live/presence', (req: Request, res: Response) => {
  const clientId = typeof req.body?.clientId === 'string' ? req.body.clientId.trim().slice(0, 100) : '';
  if (!clientId) {
    res.status(400).json({ ok: false, error: 'clientId wajib diisi.' });
    return;
  }
  const existing = liveClients.get(clientId);
  if (existing) {
    const nextUserName =
      typeof req.body?.userName === 'string' && req.body.userName.trim()
        ? req.body.userName.trim().slice(0, 80)
        : 'Portal Login';
    const nextPosition =
      typeof req.body?.position === 'string' && req.body.position.trim()
        ? req.body.position.trim().slice(0, 80)
        : '-';
    const nextShift =
      typeof req.body?.shift === 'string' && req.body.shift.trim()
        ? req.body.shift.trim().slice(0, 60)
        : '-';
    const identityChanged =
      existing.userName !== nextUserName ||
      existing.position !== nextPosition ||
      existing.shift !== nextShift;
    existing.userName = nextUserName;
    existing.position = nextPosition;
    existing.shift = nextShift;
    existing.lastSeenAt = new Date().toISOString();
    if (identityChanged) {
      schedulePresenceBroadcast(true);
    }
  }
  res.json({
    ok: true,
    onlineUsers: getOnlineUsersList(),
    activeSessions: getPublicActiveSessionsList(),
  });
});

const sessionClaimSchema = z.object({
  name: z.string().trim().min(1).max(80),
  position: z.string().trim().max(80).default('Kasir'),
  shift: z.string().trim().max(60).default('Shift Pagi'),
  loginId: z.string().trim().min(2).max(100),
  deviceId: z.string().trim().min(8).max(120),
  deviceLabel: z.string().trim().max(80).default('Perangkat Web'),
  sessionToken: z.string().max(128).optional(),
  takeover: z.boolean().optional(),
  verifyOnly: z.boolean().optional(),
});

const sessionReleaseSchema = z.object({
  name: z.string().trim().min(1).max(80),
  deviceId: z.string().trim().min(8).max(120),
  sessionToken: z.string().max(128).optional(),
  loginId: z.string().max(100).optional(),
});

const adminForceLogoutSchema = z.object({
  accountKey: z.string().trim().min(1).max(80),
  reason: z.string().trim().max(240).optional(),
});

const adminForceCloseShiftSchema = z.object({
  shiftId: z.string().trim().max(100).optional(),
  accountKey: z.string().trim().max(80).optional(),
  reason: z.string().trim().max(240).optional(),
  fisik: z.number().finite().min(0).optional(),
});

// Single-device login lock: claim or verify ownership of an account session
app.post('/api/session/claim', (req: Request, res: Response) => {
  const parsed = sessionClaimSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'Data sesi perangkat tidak valid.' });
    return;
  }

  const { name, position, shift, loginId, deviceId, deviceLabel, sessionToken, takeover, verifyOnly } =
    parsed.data;
  const accountKey = normalizeAccountKey(name);
  if (!accountKey) {
    res.status(400).json({ ok: false, error: 'Nama akun tidak valid.' });
    return;
  }

  const nowIso = new Date().toISOString();
  pruneExpiredActiveSessions(false);
  const existing = activeSessionsStore.sessions[accountKey];
  const adminSession = getValidSession(req);
  const isRevoked = activeSessionsStore.revokedLoginIds.includes(loginId);

  if (verifyOnly && isRevoked) {
    res.status(410).json({
      ok: false,
      code: 'SESSION_REVOKED',
      error: 'Akun Anda telah dikeluarkan oleh Admin. Silakan login kembali jika diperlukan.',
    });
    return;
  }

  if (existing) {
    const sameDevice = existing.deviceId === deviceId;
    const sameToken = Boolean(sessionToken) && safeEqualStrings(existing.sessionToken, sessionToken || '');

    if (sameDevice || sameToken) {
      if (verifyOnly && existing.loginId !== loginId) {
        res.status(410).json({
          ok: false,
          code: 'SESSION_REVOKED',
          error: 'Sesi tab lama sudah berakhir atau digantikan login baru. Silakan login kembali jika diperlukan.',
        });
        return;
      }
      const metadataChanged =
        existing.userName !== name ||
        existing.position !== position ||
        existing.shift !== shift ||
        existing.loginId !== loginId ||
        existing.deviceId !== deviceId;
      existing.userName = name;
      existing.position = position;
      existing.shift = shift;
      existing.loginId = loginId;
      existing.deviceId = deviceId;
      existing.deviceLabel = deviceLabel || existing.deviceLabel;
      existing.lastSeenAt = nowIso;
      if (!verifyOnly && !sameToken) {
        existing.sessionToken = crypto.randomBytes(24).toString('hex');
      }
      // Fast-path: idle verifyOnly heartbeats update memory and coalesced disk save without storming SSE broadcasts
      if (!verifyOnly || metadataChanged) {
        livePresenceSeq += 1;
        saveActiveSessionsStore(activeSessionsStore);
        const list = getPublicActiveSessionsList();
        broadcastSseEvent('sessions', { activeSessions: list });
        res.json({
          ok: true,
          sessionToken: existing.sessionToken,
          session: toPublicAccountSession(existing),
          activeSessions: list,
        });
      } else {
        saveActiveSessionsStore(activeSessionsStore, 10000);
        res.json({
          ok: true,
          sessionToken: existing.sessionToken,
          session: toPublicAccountSession(existing),
        });
      }
      return;
    }

    // Account is locked to a DIFFERENT device
    const canAdminTakeover = Boolean(adminSession) && Boolean(takeover);
    if (!canAdminTakeover) {
      const loginTimeText = (() => {
        try {
          return new Date(existing.loggedInAt).toLocaleString('id-ID', {
            timeZone: 'Asia/Jakarta',
            day: '2-digit',
            month: 'short',
            hour: '2-digit',
            minute: '2-digit',
          }) + ' WIB';
        } catch {
          return existing.loggedInAt;
        }
      })();
      res.status(409).json({
        ok: false,
        code: 'ALREADY_LOGGED_IN',
        error: `Akun ${existing.userName} sedang aktif di perangkat lain (${existing.deviceLabel} · ${makeDeviceTag(existing.deviceId)}) sejak ${loginTimeText}. Satu akun hanya bisa login di 1 perangkat. Hubungi Admin untuk mengeluarkan perangkat tersebut terlebih dahulu.`,
        activeSession: toPublicAccountSession(existing),
      });
      return;
    }

    // Admin priority takeover: revoke the previous device and push live force-logout
    markLoginRevoked(existing.loginId);
    broadcastSseEvent('force-logout', {
      accountKey,
      loginId: existing.loginId,
      deviceTag: makeDeviceTag(existing.deviceId),
      userName: existing.userName,
      byAdmin: adminSession?.username || 'Admin',
      reason: 'Sesi diambil alih oleh Admin dari perangkat lain.',
    });
  }

  // Free slot: claim for this device
  const newToken = crypto.randomBytes(24).toString('hex');
  const created: ActiveAccountSessionRecord = {
    accountKey,
    userName: name,
    position,
    shift,
    loginId,
    deviceId,
    sessionToken: newToken,
    deviceLabel: deviceLabel || 'Perangkat Web',
    loggedInAt: nowIso,
    lastSeenAt: nowIso,
  };
  activeSessionsStore.sessions[accountKey] = created;
  saveActiveSessionsStore(activeSessionsStore);
  const list = getPublicActiveSessionsList();
  broadcastSseEvent('sessions', { activeSessions: list });
  res.json({
    ok: true,
    sessionToken: newToken,
    session: toPublicAccountSession(created),
    activeSessions: list,
  });
});

app.post('/api/session/release', (req: Request, res: Response) => {
  const parsed = sessionReleaseSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'Payload keluar sesi tidak valid.' });
    return;
  }
  const { name, deviceId, sessionToken, loginId } = parsed.data;
  const accountKey = normalizeAccountKey(name);
  const existing = activeSessionsStore.sessions[accountKey];
  if (!existing) {
    res.json({ ok: true, activeSessions: getPublicActiveSessionsList() });
    return;
  }
  const hasAdmin = Boolean(getValidSession(req));
  const isOwner =
    existing.deviceId === deviceId ||
    (Boolean(sessionToken) && safeEqualStrings(existing.sessionToken, sessionToken || '')) ||
    hasAdmin;
  if (!isOwner) {
    res.status(403).json({ ok: false, error: 'Tidak berhak melepas sesi perangkat lain.' });
    return;
  }
  if (hasAdmin || !loginId || existing.loginId === loginId) {
    delete activeSessionsStore.sessions[accountKey];
    saveActiveSessionsStore(activeSessionsStore);
  }
  const list = getPublicActiveSessionsList();
  broadcastSseEvent('sessions', { activeSessions: list });
  res.json({ ok: true, activeSessions: list });
});

const requestLogoutSchema = z.object({
  name: z.string().trim().min(2).max(120),
  position: z.string().trim().max(80).optional(),
  deviceLabel: z.string().trim().max(120).optional(),
  reason: z.string().trim().max(300).optional(),
});

const unlockRequestRateLimitMap = new Map<string, { count: number; resetAt: number }>();

// Rate-limited endpoint allowing a locked-out employee to ask Admin/Manager to release their old session
app.post('/api/session/request-logout', (req: Request, res: Response) => {
  const clientIp = getClientIp(req);
  if (!checkRateLimit(unlockRequestRateLimitMap, `req-logout:${clientIp}`, 10, 15 * 60 * 1000)) {
    res.status(429).json({
      ok: false,
      error: 'Terlalu banyak permintaan dalam waktu singkat. Tunggu beberapa menit.',
    });
    return;
  }
  const parsed = requestLogoutSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'Nama akun tidak valid.' });
    return;
  }
  const accountKey = normalizeAccountKey(parsed.data.name);
  const existingSess = activeSessionsStore.sessions[accountKey];
  const targetName = existingSess?.userName || parsed.data.name;
  const nowIso = new Date().toISOString();

  // Deduplicate if there is already a pending unlock request for the same employee
  const alreadyPending = (liveStore.state.adminRequests || []).find(
    (r) =>
      r.status === 'Menunggu Admin' &&
      r.actionKind === 'keluarkan_akun' &&
      normalizeAccountKey(String(r.targetEmployeeName || '')) === accountKey
  );
  if (alreadyPending) {
    res.json({
      ok: true,
      message: 'Permintaan sebelumnya masih menunggu tindakan Admin/Manager.',
    });
    return;
  }

  const reqItem: Record<string, unknown> = {
    id: `REQ-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
    createdAt: nowIso,
    requesterName: targetName,
    requesterPosition: parsed.data.position || existingSess?.position || 'Karyawan',
    requestType: 'akun',
    actionKind: 'keluarkan_akun',
    targetEmployeeName: targetName,
    targetRole: existingSess?.position || parsed.data.position || 'Karyawan',
    reason:
      parsed.data.reason ||
      `Meminta Admin mengeluarkan akun dari perangkat lama${
        existingSess ? ` (${existingSess.deviceLabel} · ${makeDeviceTag(existingSess.deviceId)})` : ''
      } agar bisa login dari ${parsed.data.deviceLabel || 'perangkat baru'}.`,
    status: 'Menunggu Admin',
    syncStatus: 'pending',
  };

  const auditEntry: Record<string, unknown> = {
    id: `AUD-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
    date: nowIso,
    role: 'kasir',
    action: 'Permintaan Keluarkan Akun',
    refId: String(reqItem.id),
    detail: `${targetName} meminta Admin/Manager mengeluarkan sesi perangkat lama.`,
    userName: targetName,
    userPosition: String(reqItem.requesterPosition),
    syncStatus: 'pending',
  };

  liveStore.state.adminRequests = [reqItem, ...(liveStore.state.adminRequests || [])].slice(0, 500);
  liveStore.state.auditLogs = [auditEntry, ...(liveStore.state.auditLogs || [])].slice(0, 3000);
  liveStore.version += 1;
  liveStore.updatedAt = nowIso;
  liveStore.initialized = true;
  saveLiveStore(liveStore);

  broadcastSseEvent('update', {
    serverBootId: LIVE_SERVER_BOOT_ID,
    version: liveStore.version,
    updatedAt: liveStore.updatedAt,
    action: 'admin-request',
    summary: `${targetName} meminta keluarkan akun dari perangkat lama`,
    actor: { name: targetName, position: String(reqItem.requesterPosition), shift: '-' },
    delta: {
      adminRequests: [reqItem],
      auditLogs: [auditEntry],
    },
    activeSessions: getPublicActiveSessionsList(),
  });

  res.json({
    ok: true,
    message: 'Permintaan terkirim ke Admin/Manager. Silakan tunggu beberapa saat lalu coba login kembali.',
  });
});

app.post('/api/admin/sessions/force-logout', requireAdmin, (req: Request, res: Response) => {
  const parsed = adminForceLogoutSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'accountKey tidak valid.' });
    return;
  }
  const adminSession = getValidSession(req);
  const accountKey = normalizeAccountKey(parsed.data.accountKey);
  const existing = activeSessionsStore.sessions[accountKey];
  if (!existing) {
    res.status(404).json({ ok: false, error: 'Akun tersebut sedang tidak memiliki sesi aktif.' });
    return;
  }
  const reason = parsed.data.reason || 'Dikeluarkan oleh Admin.';
  delete activeSessionsStore.sessions[accountKey];
  markLoginRevoked(existing.loginId);
  saveActiveSessionsStore(activeSessionsStore);

  const nowIso = new Date().toISOString();
  const auditEntry: Record<string, unknown> = {
    id: `AUD-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
    date: nowIso,
    role: 'admin',
    action: 'Force Logout Akun (Admin)',
    refId: existing.loginId,
    detail: `Admin ${adminSession?.username || 'admin'} mengeluarkan akun ${existing.userName} (${existing.position}) dari ${existing.deviceLabel} · ${reason}`,
    shiftLabel: existing.shift,
    userName: adminSession?.username || 'Admin',
    userPosition: 'Manager',
    syncStatus: 'pending',
  };
  liveStore.state.auditLogs = [auditEntry, ...(liveStore.state.auditLogs || [])].slice(0, 3000);
  liveStore.version += 1;
  liveStore.updatedAt = nowIso;
  liveStore.initialized = true;
  saveLiveStore(liveStore);

  const list = getPublicActiveSessionsList();
  broadcastSseEvent('force-logout', {
    accountKey: existing.accountKey,
    loginId: existing.loginId,
    deviceTag: makeDeviceTag(existing.deviceId),
    userName: existing.userName,
    byAdmin: adminSession?.username || 'Admin',
    reason,
  });
  broadcastSseEvent('sessions', { activeSessions: list });
  broadcastSseEvent('update', {
    serverBootId: LIVE_SERVER_BOOT_ID,
    version: liveStore.version,
    updatedAt: liveStore.updatedAt,
    action: 'admin-force-logout',
    summary: `Admin mengeluarkan akun ${existing.userName}`,
    actor: { name: adminSession?.username || 'Admin', position: 'Manager', shift: '-' },
    delta: { auditLogs: [auditEntry] },
    activeSessions: list,
  });

  res.json({ ok: true, released: existing.userName, activeSessions: list });
});

app.post('/api/admin/sessions/force-close-shift', requireAdmin, (req: Request, res: Response) => {
  const parsed = adminForceCloseShiftSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'Payload tutup shift paksa tidak valid.' });
    return;
  }
  const adminSession = getValidSession(req);
  const currentShift = liveStore.state.activeShift;
  if (!currentShift || typeof currentShift !== 'object') {
    res.status(404).json({ ok: false, error: 'Tidak ada shift aktif saat ini.' });
    return;
  }

  const nowIso = new Date().toISOString();
  const openedAt = typeof currentShift.openedAt === 'string' ? currentShift.openedAt : nowIso;
  const openedBy = typeof currentShift.openedBy === 'string' ? currentShift.openedBy : 'Kasir';
  const openShiftId = typeof currentShift.id === 'string' ? currentShift.id : '';
  const modalAwal = Number.isFinite(Number(currentShift.modalAwal)) ? Number(currentShift.modalAwal) : 0;

  const startMs = new Date(openedAt).getTime();
  const txInWindow = (liveStore.state.transactions || []).filter((t) => {
    const tMs = new Date(String(t.date || t.timestampISO || '')).getTime();
    return Number.isFinite(startMs) && Number.isFinite(tMs) && tMs >= startMs;
  });
  let tunai = 0;
  let nonTunai = 0;
  for (const t of txInWindow) {
    const total = Number(t.total) || 0;
    const method = String(t.method || '').toLowerCase();
    if (method === 'tunai') tunai += total;
    else nonTunai += total;
  }
  const expectedCash = modalAwal + tunai;
  const fisik =
    typeof parsed.data.fisik === 'number' && Number.isFinite(parsed.data.fisik)
      ? Math.max(0, Math.round(parsed.data.fisik))
      : expectedCash;
  const diff = fisik - expectedCash;
  const reason = parsed.data.reason || 'Shift ditutup paksa oleh Admin (prioritas manajemen).';
  const shiftRecordId = `SHF-ADM-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

  const shiftRecord: Record<string, unknown> = {
    id: shiftRecordId,
    date: nowIso,
    periodStart: openedAt,
    periodEnd: nowIso,
    role: 'admin',
    cashier: `${openedBy} (Ditutup Admin: ${adminSession?.username || 'admin'})`,
    openShiftId,
    modalAwal,
    txCount: txInWindow.length,
    tunai,
    nonTunai,
    fisik,
    diff,
    alasan: `[Admin Force Close] ${reason}`,
    catatanPenting: `Ditutup paksa oleh Admin ${adminSession?.username || 'admin'}`,
    syncStatus: 'pending',
  };

  const auditEntry: Record<string, unknown> = {
    id: `AUD-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
    date: nowIso,
    role: 'admin',
    action: 'Tutup Shift Paksa (Admin)',
    refId: shiftRecordId,
    detail: `Admin ${adminSession?.username || 'admin'} menutup paksa shift ${openShiftId || '-'} milik ${openedBy} · ${reason}`,
    shiftId: openShiftId,
    userName: adminSession?.username || 'Admin',
    userPosition: 'Manager',
    syncStatus: 'pending',
  };

  liveStore.state.activeShift = null;
  liveStore.state.shifts = [shiftRecord, ...(liveStore.state.shifts || [])].slice(0, 600);
  liveStore.state.auditLogs = [auditEntry, ...(liveStore.state.auditLogs || [])].slice(0, 3000);
  liveStore.version += 1;
  liveStore.updatedAt = nowIso;
  liveStore.initialized = true;
  saveLiveStore(liveStore);

  // Release & revoke the account holding the closed shift (and optional explicit accountKey)
  const targetKeys = new Set<string>();
  targetKeys.add(normalizeAccountKey(openedBy));
  if (parsed.data.accountKey) {
    targetKeys.add(normalizeAccountKey(parsed.data.accountKey));
  }
  const revokedAccounts: Array<{ accountKey: string; loginId: string; deviceTag: string; userName: string }> = [];
  for (const key of targetKeys) {
    const sess = activeSessionsStore.sessions[key];
    if (sess) {
      delete activeSessionsStore.sessions[key];
      markLoginRevoked(sess.loginId);
      revokedAccounts.push({
        accountKey: sess.accountKey,
        loginId: sess.loginId,
        deviceTag: makeDeviceTag(sess.deviceId),
        userName: sess.userName,
      });
    }
  }
  if (revokedAccounts.length > 0) {
    saveActiveSessionsStore(activeSessionsStore);
  }

  const list = getPublicActiveSessionsList();
  broadcastSseEvent('force-close-shift', {
    shiftId: openShiftId,
    openedBy,
    accountKey: normalizeAccountKey(openedBy),
    revokedAccounts,
    byAdmin: adminSession?.username || 'Admin',
    reason,
    shiftRecord,
  });
  for (const rev of revokedAccounts) {
    broadcastSseEvent('force-logout', {
      accountKey: rev.accountKey,
      loginId: rev.loginId,
      deviceTag: rev.deviceTag,
      userName: rev.userName,
      byAdmin: adminSession?.username || 'Admin',
      reason: `Shift ditutup paksa oleh Admin: ${reason}`,
    });
  }
  broadcastSseEvent('sessions', { activeSessions: list });
  broadcastSseEvent('update', {
    serverBootId: LIVE_SERVER_BOOT_ID,
    version: liveStore.version,
    updatedAt: liveStore.updatedAt,
    action: 'admin-force-close-shift',
    summary: `Admin menutup paksa shift milik ${openedBy}`,
    actor: { name: adminSession?.username || 'Admin', position: 'Manager', shift: '-' },
    delta: {
      activeShift: null,
      shifts: [shiftRecord],
      auditLogs: [auditEntry],
    },
    activeSessions: list,
  });

  res.json({
    ok: true,
    shiftRecord,
    revokedCount: revokedAccounts.length,
    activeSessions: list,
  });
});

app.post('/api/live/publish', (req: Request, res: Response) => {
  const parsed = livePublishSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'Payload live sync tidak valid.' });
    return;
  }

  const { clientId, action, summary, actor, sharedGasUrl, flags, state: rawIncoming } = parsed.data;
  const inc = rawIncoming as Partial<LiveAppSnapshot>;

  if (flags?.reset) {
    if (!getValidSession(req)) {
      res.status(401).json({ ok: false, error: 'Reset data bersama memerlukan sesi Admin.' });
      return;
    }
    const fresh = createEmptyLiveSnapshot();
    const cb = (inc.cashBooks || fresh.cashBooks) as Partial<LiveAppSnapshot['cashBooks']>;
    liveStore = {
      version: liveStore.version + 1,
      updatedAt: new Date().toISOString(),
      initialized: true,
      sharedGasUrl: liveStore.sharedGasUrl,
      sharedGasEnvDisabled: liveStore.sharedGasEnvDisabled,
      waCcPlainTextV1: true,
      cleanLaunchV1: true,
      cleanLaunchV2: true,
      deletedSarprasIds: [],
      deletedVehicleIds: [],
      deletedEmployeeIds: [],
      deletedArchiveIds: [],
      deletedRequestIds: [],
      deletedRdkkIds: [],
      state: {
        cashBooks: {
          retail: Number.isFinite(Number(cb.retail)) ? Number(cb.retail) : fresh.cashBooks.retail,
          simpin: Number.isFinite(Number(cb.simpin)) ? Number(cb.simpin) : fresh.cashBooks.simpin,
          subsidi: Number.isFinite(Number(cb.subsidi)) ? Number(cb.subsidi) : fresh.cashBooks.subsidi,
        },
        products: Array.isArray(inc.products) ? inc.products : [],
        members: Array.isArray(inc.members) ? inc.members : [],
        loans: Array.isArray(inc.loans) ? inc.loans : [],
        transactions: Array.isArray(inc.transactions) ? inc.transactions : [],
        subsidyRecords: Array.isArray(inc.subsidyRecords) ? inc.subsidyRecords : [],
        rdkkRecipients: Array.isArray(inc.rdkkRecipients) ? inc.rdkkRecipients : [],
        employees: Array.isArray(inc.employees) ? inc.employees : [],
        attendance: Array.isArray(inc.attendance) ? inc.attendance : [],
        stockLogs: Array.isArray(inc.stockLogs) ? inc.stockLogs : [],
        goodsReceipts: Array.isArray(inc.goodsReceipts) ? inc.goodsReceipts : [],
        sarpras: Array.isArray(inc.sarpras) ? inc.sarpras : [],
        vehicles: Array.isArray(inc.vehicles) ? inc.vehicles : [],
        vehicleLogs: Array.isArray(inc.vehicleLogs) ? inc.vehicleLogs : [],
        activeShift: null,
        shiftSettings: liveStore.state.shiftSettings,
        shifts: [],
        loginLogs: [],
        cashLogs: Array.isArray(inc.cashLogs) ? inc.cashLogs : [],
        auditLogs: Array.isArray(inc.auditLogs) ? inc.auditLogs : [],
        reportArchives: [],
        adminRequests: [],
      },
    };
    saveLiveStore(liveStore);
    broadcastPublicCatalogUpdate('reset');
    broadcastSseEvent('update', {
      serverBootId: LIVE_SERVER_BOOT_ID,
      version: liveStore.version,
      updatedAt: liveStore.updatedAt,
      sourceClientId: clientId,
      action,
      summary: summary || 'Data direset oleh Admin',
      actor,
      reset: true,
      state: sanitizeStateForViewer(liveStore.state, false),
    });
    res.json({ ok: true, serverBootId: LIVE_SERVER_BOOT_ID, version: liveStore.version });
    return;
  }

  const hasAdminSession = Boolean(getValidSession(req));

  if (flags?.deletedArchiveId && !hasAdminSession) {
    res.status(401).json({ ok: false, error: 'Menghapus arsip memerlukan sesi Admin.' });
    return;
  }

  if (
    (action === 'settings' ||
      action === 'employee-schedule' ||
      action === 'admin-request-review' ||
      action === 'price-update' ||
      action === 'rdkk-update' ||
      flags?.deletedEmployeeId ||
      flags?.deletedRequestId ||
      flags?.deletedRdkkId) &&
    !hasAdminSession
  ) {
    res.status(401).json({
      ok: false,
      error: 'Aksi ini memerlukan sesi Admin / Manager terverifikasi.',
    });
    return;
  }

  if (sharedGasUrl !== undefined && hasAdminSession) {
    if (sharedGasUrl === '') {
      liveStore.sharedGasUrl = '';
      liveStore.sharedGasEnvDisabled = true;
    } else {
      try {
        liveStore.sharedGasUrl = validateAppsScriptUrl(sharedGasUrl).toString();
        liveStore.sharedGasEnvDisabled = false;
      } catch (err) {
        res.status(400).json({
          ok: false,
          error: err instanceof Error ? err.message : 'URL Apps Script tidak valid.',
        });
        return;
      }
    }
  }

  if (flags?.deletedSarprasId) {
    liveStore.deletedSarprasIds = Array.from(
      new Set([...liveStore.deletedSarprasIds, flags.deletedSarprasId])
    ).slice(-200);
  }
  if (flags?.deletedVehicleId) {
    liveStore.deletedVehicleIds = Array.from(
      new Set([...liveStore.deletedVehicleIds, flags.deletedVehicleId])
    ).slice(-200);
  }
  if (flags?.deletedEmployeeId) {
    liveStore.deletedEmployeeIds = Array.from(
      new Set([...liveStore.deletedEmployeeIds, flags.deletedEmployeeId])
    ).slice(-200);
  }
  if (flags?.deletedArchiveId) {
    liveStore.deletedArchiveIds = Array.from(
      new Set([...liveStore.deletedArchiveIds, flags.deletedArchiveId])
    ).slice(-200);
  }
  if (flags?.deletedRequestId) {
    liveStore.deletedRequestIds = Array.from(
      new Set([...liveStore.deletedRequestIds, flags.deletedRequestId])
    ).slice(-200);
  }
  if (flags?.deletedRdkkId && hasAdminSession) {
    liveStore.deletedRdkkIds = Array.from(
      new Set([...(liveStore.deletedRdkkIds || []), flags.deletedRdkkId])
    ).slice(-500);
  }

  const sarprasTombstones = new Set(liveStore.deletedSarprasIds);
  const vehicleTombstones = new Set(liveStore.deletedVehicleIds);
  const employeeTombstones = new Set(liveStore.deletedEmployeeIds);
  const archiveTombstones = new Set(liveStore.deletedArchiveIds);
  const requestTombstones = new Set(liveStore.deletedRequestIds);
  const rdkkTombstones = new Set(liveStore.deletedRdkkIds || []);

  if (!liveStore.initialized) {
    const cb = (inc.cashBooks || {}) as Partial<LiveAppSnapshot['cashBooks']>;
    liveStore.state = {
      cashBooks: {
        retail: Number.isFinite(Number(cb.retail)) ? Number(cb.retail) : 1250000,
        simpin: Number.isFinite(Number(cb.simpin)) ? Number(cb.simpin) : 3400000,
        subsidi: Number.isFinite(Number(cb.subsidi)) ? Number(cb.subsidi) : 450000,
      },
      products: Array.isArray(inc.products) ? inc.products : [],
      members: Array.isArray(inc.members) ? inc.members : [],
      loans: Array.isArray(inc.loans) ? inc.loans : [],
      transactions: Array.isArray(inc.transactions) ? inc.transactions : [],
      subsidyRecords: Array.isArray(inc.subsidyRecords) ? inc.subsidyRecords : [],
      rdkkRecipients: Array.isArray(inc.rdkkRecipients) && hasAdminSession ? inc.rdkkRecipients : [],
      employees: Array.isArray(inc.employees) ? inc.employees : [],
      attendance: Array.isArray(inc.attendance) ? inc.attendance : [],
      stockLogs: Array.isArray(inc.stockLogs) ? inc.stockLogs : [],
      goodsReceipts: Array.isArray(inc.goodsReceipts) ? inc.goodsReceipts : [],
      sarpras: Array.isArray(inc.sarpras) ? inc.sarpras : [],
      vehicles: Array.isArray(inc.vehicles) ? inc.vehicles : [],
      vehicleLogs: Array.isArray(inc.vehicleLogs) ? inc.vehicleLogs : [],
      activeShift: inc.activeShift && typeof inc.activeShift === 'object' ? inc.activeShift : null,
      shiftSettings: normalizeShiftSettings(inc.shiftSettings),
      shifts: Array.isArray(inc.shifts) ? inc.shifts : [],
      loginLogs: Array.isArray(inc.loginLogs) ? inc.loginLogs : [],
      cashLogs: Array.isArray(inc.cashLogs) ? inc.cashLogs : [],
      auditLogs: Array.isArray(inc.auditLogs) ? inc.auditLogs : [],
      reportArchives: Array.isArray(inc.reportArchives) ? inc.reportArchives : [],
      adminRequests: Array.isArray(inc.adminRequests) ? inc.adminRequests : [],
    };
    liveStore.initialized = true;
    liveStore.version += 1;
    liveStore.updatedAt = new Date().toISOString();
    saveLiveStore(liveStore);
    broadcastPublicCatalogUpdate('init');

    const centralInit = getCentralGasConfig();
    broadcastSseEvent('update', {
      serverBootId: LIVE_SERVER_BOOT_ID,
      version: liveStore.version,
      updatedAt: liveStore.updatedAt,
      sourceClientId: clientId,
      action,
      summary: summary || 'Inisialisasi sinkron live',
      actor,
      sharedGasUrl: centralInit.url,
      sharedGasSource: centralInit.source,
      hasServerGasToken: Boolean((process.env.GAS_SYNC_TOKEN || '').trim()),
      deletedSarprasIds: liveStore.deletedSarprasIds,
      deletedVehicleIds: liveStore.deletedVehicleIds,
      deletedEmployeeIds: liveStore.deletedEmployeeIds,
      deletedArchiveIds: liveStore.deletedArchiveIds,
      deletedRequestIds: liveStore.deletedRequestIds,
      deletedRdkkIds: liveStore.deletedRdkkIds,
      delta: sanitizeStateForViewer(liveStore.state, false),
    });
    res.json({ ok: true, serverBootId: LIVE_SERVER_BOOT_ID, version: liveStore.version, updatedAt: liveStore.updatedAt });
    return;
  }

  // Merge incremental changes idempotently
  const trxMerge = mergeArrayById(liveStore.state.transactions, inc.transactions, {
    sortNewest: true,
    maxItems: 3000,
  });
  const subMerge = mergeArrayById(liveStore.state.subsidyRecords, inc.subsidyRecords, {
    sortNewest: true,
    maxItems: 2000,
    maxPhotosToKeep: 30,
  });
  const attMerge = mergeArrayById(liveStore.state.attendance, inc.attendance, {
    sortNewest: true,
    maxItems: 1500,
    maxPhotosToKeep: 40,
  });
  const stkMerge = mergeArrayById(liveStore.state.stockLogs, inc.stockLogs, {
    sortNewest: true,
    maxItems: 2000,
  });
  const grcMerge = mergeArrayById(liveStore.state.goodsReceipts, inc.goodsReceipts, {
    sortNewest: true,
    maxItems: 600,
  });
  const srpMerge = mergeArrayById(liveStore.state.sarpras, inc.sarpras, {
    tombstones: sarprasTombstones,
    maxItems: 500,
    maxPhotosToKeep: 50,
  });
  const vehMerge = mergeArrayById(liveStore.state.vehicles, inc.vehicles, {
    tombstones: vehicleTombstones,
    maxItems: 200,
    maxPhotosToKeep: 30,
  });
  const vlgMerge = mergeArrayById(liveStore.state.vehicleLogs, inc.vehicleLogs, {
    sortNewest: true,
    maxItems: 2000,
    maxPhotosToKeep: 40,
  });
  const shfMerge = mergeArrayById(liveStore.state.shifts, inc.shifts, {
    sortNewest: true,
    maxItems: 600,
    maxPhotosToKeep: 25,
  });
  const lgnMerge = mergeArrayById(liveStore.state.loginLogs, inc.loginLogs, {
    sortNewest: true,
    maxItems: 1500,
    maxPhotosToKeep: 40,
  });
  const cshMerge = mergeArrayById(liveStore.state.cashLogs, inc.cashLogs, {
    sortNewest: true,
    maxItems: 2000,
  });
  const audMerge = mergeArrayById(liveStore.state.auditLogs, inc.auditLogs, {
    sortNewest: true,
    maxItems: 3000,
  });
  const arsMerge = mergeArrayById(liveStore.state.reportArchives, inc.reportArchives, {
    sortNewest: true,
    tombstones: archiveTombstones,
    maxItems: 200,
  });

  liveStore.state.transactions = trxMerge.merged;
  liveStore.state.subsidyRecords = subMerge.merged;
  liveStore.state.attendance = attMerge.merged;
  liveStore.state.stockLogs = stkMerge.merged;
  liveStore.state.goodsReceipts = grcMerge.merged;
  liveStore.state.sarpras = srpMerge.merged;
  liveStore.state.vehicles = vehMerge.merged;
  liveStore.state.vehicleLogs = vlgMerge.merged;
  liveStore.state.shifts = shfMerge.merged;
  liveStore.state.loginLogs = lgnMerge.merged;
  liveStore.state.cashLogs = cshMerge.merged;
  liveStore.state.auditLogs = audMerge.merged;
  liveStore.state.reportArchives = arsMerge.merged;

  // Apply cashBooks deltas strictly from newly unseen CashLogs
  if (action !== 'cloud-pull') {
    for (const c of cshMerge.newlyAdded) {
      const book = c.book;
      const amt = Math.max(0, Number(c.amount) || 0);
      if ((book === 'retail' || book === 'simpin' || book === 'subsidi') && amt > 0) {
        const cur = Number(liveStore.state.cashBooks[book]) || 0;
        liveStore.state.cashBooks[book] =
          c.type === 'Masuk' ? cur + amt : Math.max(0, cur - amt);
      }
    }
  }

  // Merge products carefully so concurrent POS/subsidi/warehouse stock updates never drop deltas
  const prodMap = new Map<string, Record<string, unknown>>();
  for (const p of liveStore.state.products) {
    if (p.id) prodMap.set(String(p.id), { ...p });
  }
  const touchedProductIds = new Set<string>();
  for (const p of inc.products || []) {
    if (!p || !p.id) continue;
    const pid = String(p.id);
    if (!prodMap.has(pid)) {
      prodMap.set(pid, { ...p });
      touchedProductIds.add(pid);
    }
  }
  for (const trx of trxMerge.newlyAdded) {
    const items = Array.isArray(trx.items) ? (trx.items as Array<Record<string, unknown>>) : [];
    for (const it of items) {
      const pid = String(it.id || '');
      const p = prodMap.get(pid);
      if (p) {
        p.stock = Math.max(0, (Number(p.stock) || 0) - Math.max(0, Number(it.qty) || 0));
        touchedProductIds.add(pid);
      }
    }
  }
  for (const sub of subMerge.newlyAdded) {
    const pid = String(sub.itemId || '');
    const p = prodMap.get(pid);
    if (p) {
      p.stock = Math.max(0, (Number(p.stock) || 0) - Math.max(0, Number(sub.qty) || 0));
      touchedProductIds.add(pid);
    }
  }
  for (const stk of stkMerge.newlyAdded) {
    const pid = String(stk.productId || '');
    const p = prodMap.get(pid);
    if (!p) continue;
    if (stk.type === 'Opname') {
      const incProd = (inc.products || []).find((x) => String(x.id) === pid);
      if (incProd) {
        p.stock = Math.max(0, Number(incProd.stock) || 0);
      }
    } else {
      const delta = Number(stk.qty) || 0;
      p.stock = Math.max(0, (Number(p.stock) || 0) + delta);
    }
    if (stk.batch) p.batch = String(stk.batch);
    touchedProductIds.add(pid);
  }
  if (flags?.changedProductIds?.length) {
    const changedSet = new Set(flags.changedProductIds);
    for (const p of inc.products || []) {
      const pid = String(p.id || '');
      if (pid && changedSet.has(pid)) {
        const existing = prodMap.get(pid) || {};
        let nextProd: Record<string, unknown>;
        if (action === 'price-update') {
          nextProd = { ...existing, syncStatus: p.syncStatus || existing.syncStatus || 'pending' };
          if (hasAdminSession) {
            if (p.buyPrice !== undefined && Number.isFinite(Number(p.buyPrice))) {
              nextProd.buyPrice = Math.max(0, Math.round(Number(p.buyPrice)));
            }
            if (p.sellPrice !== undefined && Number.isFinite(Number(p.sellPrice))) {
              nextProd.sellPrice = Math.max(0, Math.round(Number(p.sellPrice)));
            }
          }
        } else {
          nextProd = { ...existing, ...p };
          // Preserve delta-merged stock for non-Opname stock updates so concurrent POS sales are never clobbered
          const hasExistingStock = existing.stock !== undefined;
          const isOpnameForProduct = stkMerge.newlyAdded.some(
            (s) => String(s.productId || '') === pid && s.type === 'Opname'
          );
          if (action === 'stock' && hasExistingStock && !isOpnameForProduct) {
            nextProd.stock = existing.stock;
          }
          if (!hasAdminSession) {
            if (existing.buyPrice !== undefined) nextProd.buyPrice = existing.buyPrice;
            if (existing.sellPrice !== undefined) nextProd.sellPrice = existing.sellPrice;
          } else {
            if (p.buyPrice !== undefined && Number.isFinite(Number(p.buyPrice))) {
              nextProd.buyPrice = Math.max(0, Math.round(Number(p.buyPrice)));
            }
            if (p.sellPrice !== undefined && Number.isFinite(Number(p.sellPrice))) {
              nextProd.sellPrice = Math.max(0, Math.round(Number(p.sellPrice)));
            }
          }
        }
        prodMap.set(pid, nextProd);
        touchedProductIds.add(pid);
      }
    }
  }
  liveStore.state.products = Array.from(prodMap.values());

  // Merge employees & schedules (only authenticated Admin session can mutate existing employees or add new ones)
  const sanitizedIncomingEmployees = hasAdminSession ? inc.employees : undefined;
  const empMerge = mergeArrayById(liveStore.state.employees, sanitizedIncomingEmployees, {
    tombstones: employeeTombstones,
    maxItems: 200,
  });
  liveStore.state.employees = empMerge.merged;

  // Merge master e-RDKK pupuk recipients (only authenticated Admin session can add/edit/remove master RDKK rows)
  const sanitizedIncomingRdkk = hasAdminSession ? inc.rdkkRecipients : undefined;
  const rdkkMerge = mergeArrayById(liveStore.state.rdkkRecipients || [], sanitizedIncomingRdkk, {
    tombstones: rdkkTombstones,
    maxItems: 5000,
  });
  liveStore.state.rdkkRecipients = rdkkMerge.merged;

  // Merge adminRequests: non-admin can only submit 'Menunggu Admin' requests; only Admin can review/approve/reject
  const existingReqMap = new Map<string, Record<string, unknown>>();
  for (const r of liveStore.state.adminRequests || []) {
    if (r.id) existingReqMap.set(String(r.id), r);
  }
  const sanitizedRequests = Array.isArray(inc.adminRequests)
    ? inc.adminRequests.map((reqItem) => {
        if (!reqItem || typeof reqItem !== 'object') return reqItem;
        if (hasAdminSession) return reqItem;
        const rid = String(reqItem.id || '');
        const existingReq = rid ? existingReqMap.get(rid) : undefined;
        if (existingReq) return existingReq;
        return {
          ...reqItem,
          status: 'Menunggu Admin',
          reviewedBy: undefined,
          reviewedAt: undefined,
          adminNote: undefined,
        };
      })
    : undefined;
  const reqMerge = mergeArrayById(liveStore.state.adminRequests || [], sanitizedRequests, {
    sortNewest: true,
    tombstones: requestTombstones,
    maxItems: 500,
  });
  liveStore.state.adminRequests = reqMerge.merged;

  // Merge members
  const memberMap = new Map<string, Record<string, unknown>>();
  for (const m of liveStore.state.members) {
    if (m.id) memberMap.set(String(m.id), m);
  }
  const changedMemberSet = new Set(flags?.changedMemberIds || []);
  const changedMembers: Record<string, unknown>[] = [];
  for (const m of inc.members || []) {
    const mid = String(m.id || '');
    if (!mid) continue;
    if (!memberMap.has(mid) || changedMemberSet.has(mid)) {
      memberMap.set(mid, m);
      changedMembers.push(m);
    }
  }
  liveStore.state.members = Array.from(memberMap.values());

  // Merge loans (keep higher paidAmount & Lunas status)
  const loanMap = new Map<string, Record<string, unknown>>();
  for (const l of liveStore.state.loans) {
    if (l.id) loanMap.set(String(l.id), l);
  }
  const changedLoans: Record<string, unknown>[] = [];
  for (const l of inc.loans || []) {
    const lid = String(l.id || '');
    if (!lid) continue;
    const prev = loanMap.get(lid);
    if (!prev) {
      loanMap.set(lid, l);
      changedLoans.push(l);
    } else {
      const paid = Math.max(Number(prev.paidAmount) || 0, Number(l.paidAmount) || 0);
      const isLunas = prev.status === 'Lunas' || l.status === 'Lunas' || paid >= (Number(l.amount) || 0);
      const mergedLoan = {
        ...prev,
        ...l,
        paidAmount: paid,
        status: isLunas ? 'Lunas' : 'Aktif',
        syncStatus: prev.syncStatus === 'synced' || l.syncStatus === 'synced' ? 'synced' : 'pending',
      };
      loanMap.set(lid, mergedLoan);
      changedLoans.push(mergedLoan);
    }
  }
  liveStore.state.loans = Array.from(loanMap.values());

  // Merge activeShift
  if (flags?.clearActiveShift) {
    const curId = liveStore.state.activeShift ? String(liveStore.state.activeShift.id || '') : '';
    if (!flags.closedOpenShiftId || !curId || curId === flags.closedOpenShiftId) {
      liveStore.state.activeShift = null;
    }
  } else if (inc.activeShift && typeof inc.activeShift === 'object') {
    const incSh = inc.activeShift;
    const curSh = liveStore.state.activeShift;
    if (!curSh) {
      liveStore.state.activeShift = incSh;
    } else if (String(curSh.id || '') === String(incSh.id || '')) {
      liveStore.state.activeShift = mergeRecordItem(curSh, incSh);
    } else if (hasAdminSession) {
      // Only authenticated Admin can replace a different still-open shift directly
      const curMs = new Date(String(curSh.openedAt || '')).getTime() || 0;
      const incMs = new Date(String(incSh.openedAt || '')).getTime() || 0;
      if (incMs >= curMs) {
        liveStore.state.activeShift = incSh;
      }
    }
  }

  // Merge shiftSettings (Admin only validated above for action === 'settings')
  if (action === 'settings' && inc.shiftSettings && typeof inc.shiftSettings === 'object') {
    const incomingSettings = inc.shiftSettings as Partial<LiveShiftSettings>;
    const current = normalizeShiftSettings(liveStore.state.shiftSettings);
    liveStore.state.shiftSettings = {
      googleFormUrl:
        incomingSettings.googleFormUrl !== undefined
          ? sanitizeShiftFormUrl(incomingSettings.googleFormUrl)
          : current.googleFormUrl,
      tokenListrikFormUrl:
        incomingSettings.tokenListrikFormUrl !== undefined
          ? sanitizeShiftFormUrl(incomingSettings.tokenListrikFormUrl)
          : current.tokenListrikFormUrl,
      transferApnFormUrl:
        incomingSettings.transferApnFormUrl !== undefined
          ? sanitizeShiftFormUrl(incomingSettings.transferApnFormUrl)
          : current.transferApnFormUrl,
      gudangSoFormUrl:
        incomingSettings.gudangSoFormUrl !== undefined
          ? sanitizeShiftFormUrl(incomingSettings.gudangSoFormUrl)
          : current.gudangSoFormUrl,
      gudangPoFormUrl:
        incomingSettings.gudangPoFormUrl !== undefined
          ? sanitizeShiftFormUrl(incomingSettings.gudangPoFormUrl)
          : current.gudangPoFormUrl,
      waManagerName:
        incomingSettings.waManagerName !== undefined
          ? sanitizeShiftTextSetting(incomingSettings.waManagerName, 120)
          : current.waManagerName || '',
      waCcTags:
        incomingSettings.waCcTags !== undefined
          ? sanitizeShiftTextSetting(incomingSettings.waCcTags, 1000)
          : current.waCcTags || '',
      waBranchLabel:
        incomingSettings.waBranchLabel !== undefined
          ? sanitizeShiftTextSetting(incomingSettings.waBranchLabel, 120)
          : current.waBranchLabel || '',
      waBranchSlug:
        incomingSettings.waBranchSlug !== undefined
          ? sanitizeShiftTextSetting(incomingSettings.waBranchSlug, 120)
          : current.waBranchSlug || '',
    };
  }

  liveStore.version += 1;
  liveStore.updatedAt = new Date().toISOString();
  saveLiveStore(liveStore);

  const changedProducts = Array.from(touchedProductIds)
    .map((pid) => prodMap.get(pid))
    .filter((p): p is Record<string, unknown> => Boolean(p));

  const delta: Partial<LiveAppSnapshot> = {
    ...(cshMerge.newlyAdded.length || action === 'cloud-pull' || inc.cashBooks
      ? { cashBooks: liveStore.state.cashBooks }
      : {}),
    ...(changedProducts.length ? { products: changedProducts } : {}),
    ...(flags?.clearActiveShift || inc.activeShift ? { activeShift: liveStore.state.activeShift } : {}),
    ...(action === 'settings' ? { shiftSettings: liveStore.state.shiftSettings } : {}),
    ...(changedMembers.length ? { members: changedMembers } : {}),
    ...(empMerge.changedItems.length
      ? {
          employees: empMerge.changedItems.map((emp) => {
            const copy: Record<string, unknown> = { ...emp };
            for (const field of EMPLOYEE_PII_FIELDS) {
              delete copy[field];
            }
            return copy;
          }),
        }
      : {}),
    ...(changedLoans.length ? { loans: changedLoans } : {}),
    ...(trxMerge.changedItems.length ? { transactions: trxMerge.changedItems } : {}),
    ...(subMerge.changedItems.length ? { subsidyRecords: subMerge.changedItems } : {}),
    ...(rdkkMerge.changedItems.length ? { rdkkRecipients: rdkkMerge.changedItems } : {}),
    ...(attMerge.changedItems.length ? { attendance: attMerge.changedItems } : {}),
    ...(stkMerge.changedItems.length ? { stockLogs: stkMerge.changedItems } : {}),
    ...(grcMerge.changedItems.length ? { goodsReceipts: grcMerge.changedItems } : {}),
    ...(srpMerge.changedItems.length ? { sarpras: srpMerge.changedItems } : {}),
    ...(vehMerge.changedItems.length ? { vehicles: vehMerge.changedItems } : {}),
    ...(vlgMerge.changedItems.length ? { vehicleLogs: vlgMerge.changedItems } : {}),
    ...(shfMerge.changedItems.length ? { shifts: shfMerge.changedItems } : {}),
    ...(lgnMerge.changedItems.length ? { loginLogs: lgnMerge.changedItems } : {}),
    ...(cshMerge.changedItems.length ? { cashLogs: cshMerge.changedItems } : {}),
    ...(audMerge.changedItems.length ? { auditLogs: audMerge.changedItems } : {}),
    ...(arsMerge.changedItems.length ? { reportArchives: arsMerge.changedItems } : {}),
    ...(reqMerge.changedItems.length ? { adminRequests: reqMerge.changedItems } : {}),
  };

  const centralAfter = getCentralGasConfig();
  if (changedProducts.length > 0 || action === 'cloud-pull') {
    broadcastPublicCatalogUpdate(action || 'stock-updated');
  }
  broadcastSseEvent('update', {
    serverBootId: LIVE_SERVER_BOOT_ID,
    version: liveStore.version,
    updatedAt: liveStore.updatedAt,
    sourceClientId: clientId,
    action,
    summary: summary || '',
    actor,
    sharedGasUrl: centralAfter.url,
    sharedGasSource: centralAfter.source,
    hasServerGasToken: Boolean((process.env.GAS_SYNC_TOKEN || '').trim()),
    deletedSarprasIds: liveStore.deletedSarprasIds,
    deletedVehicleIds: liveStore.deletedVehicleIds,
    deletedEmployeeIds: liveStore.deletedEmployeeIds,
    deletedArchiveIds: liveStore.deletedArchiveIds,
    deletedRequestIds: liveStore.deletedRequestIds,
    deletedRdkkIds: liveStore.deletedRdkkIds,
    delta,
  });

  res.json({
    ok: true,
    serverBootId: LIVE_SERVER_BOOT_ID,
    version: liveStore.version,
    updatedAt: liveStore.updatedAt,
  });
});

const telegramSendAttempts = new Map<string, { count: number; resetAt: number }>();

const telegramImageSchema = z.object({
  dataUrl: z.string().max(7_000_000),
  fileName: z.string().max(120).optional(),
});

const telegramSendSchema = z.object({
  reportKind: z.enum(['attendance', 'close-shift', 'goods-receipt']),
  caption: z.string().min(1).max(4000),
  imageBase64: z.string().max(7_000_000).optional(),
  fileName: z.string().max(120).optional(),
  images: z.array(telegramImageSchema).max(4).optional(),
});

function parseBase64Image(
  dataUrl: string,
  fallbackName: string
): { buffer: Buffer; mimeType: string; fileName: string } | null {
  const m = dataUrl.match(/^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/i);
  if (!m) return null;
  const mimeType = m[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : m[1].toLowerCase();
  const buffer = Buffer.from(m[2].replace(/\s+/g, ''), 'base64');
  if (buffer.length === 0 || buffer.length > 5 * 1024 * 1024) return null;
  const safeName = fallbackName.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 80) || 'laporan.jpg';
  return { buffer, mimeType, fileName: safeName };
}

const TELEGRAM_MIGRATIONS_FILE = path.resolve(DATA_DIR, 'telegram-migrated-chats.json');

function loadTelegramMigratedChats(): Record<string, string> {
  try {
    if (!fs.existsSync(TELEGRAM_MIGRATIONS_FILE)) return {};
    const parsed = JSON.parse(fs.readFileSync(TELEGRAM_MIGRATIONS_FILE, 'utf8'));
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof k === 'string' && typeof v === 'string' && v.trim()) {
        out[k] = v.trim();
      }
    }
    return out;
  } catch {
    return {};
  }
}

function saveTelegramMigratedChats(map: Record<string, string>): void {
  try {
    ensureDataDir();
    const tmp = `${TELEGRAM_MIGRATIONS_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(map, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, TELEGRAM_MIGRATIONS_FILE);
  } catch {
    // Non-fatal: in-memory map still handles subsequent sends during this run.
  }
}

const telegramMigratedChats = loadTelegramMigratedChats();

async function dispatchTelegramPayload(params: {
  telegramBase: string;
  chatId: string;
  parsedImages: Array<{ buffer: Buffer; mimeType: string; fileName: string }>;
  finalCaption: string;
}): Promise<{
  respOk: boolean;
  status: number;
  tgJson: {
    ok?: boolean;
    description?: string;
    parameters?: { migrate_to_chat_id?: number };
  } | null;
}> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    let resp: globalThis.Response;
    if (params.parsedImages.length === 0) {
      resp = await fetch(`${params.telegramBase}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: params.chatId,
          text: params.finalCaption.slice(0, 4096),
        }),
        signal: controller.signal,
      });
    } else if (params.parsedImages.length === 1) {
      const form = new FormData();
      const img = params.parsedImages[0];
      form.append('chat_id', params.chatId);
      form.append('caption', params.finalCaption.slice(0, 1024));
      form.append(
        'photo',
        new Blob([new Uint8Array(img.buffer)], { type: img.mimeType }),
        img.fileName
      );
      resp = await fetch(`${params.telegramBase}/sendPhoto`, {
        method: 'POST',
        body: form,
        signal: controller.signal,
      });
    } else {
      const form = new FormData();
      form.append('chat_id', params.chatId);
      const mediaManifest = params.parsedImages.map((img, idx) => {
        const field = `photo_${idx}`;
        form.append(
          field,
          new Blob([new Uint8Array(img.buffer)], { type: img.mimeType }),
          img.fileName
        );
        return {
          type: 'photo',
          media: `attach://${field}`,
          ...(idx === 0 ? { caption: params.finalCaption.slice(0, 1024) } : {}),
        };
      });
      form.append('media', JSON.stringify(mediaManifest));
      resp = await fetch(`${params.telegramBase}/sendMediaGroup`, {
        method: 'POST',
        body: form,
        signal: controller.signal,
      });
    }

    const tgJson = (await resp.json().catch(() => null)) as {
      ok?: boolean;
      description?: string;
      parameters?: { migrate_to_chat_id?: number };
    } | null;
    return { respOk: resp.ok, status: resp.status, tgJson };
  } finally {
    clearTimeout(timer);
  }
}

app.get('/api/telegram/status', (_req: Request, res: Response) => {
  const botToken = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
  const hasAbsenGroup = Boolean((process.env.TELEGRAM_CHAT_ID_ABSEN || '').trim());
  const hasCloseShiftGroup = Boolean((process.env.TELEGRAM_CHAT_ID_CLOSE_SHIFT || '').trim());
  const hasGoodsReceiptGroup = Boolean((process.env.TELEGRAM_CHAT_ID_TERIMA_BARANG || '').trim());
  const defaultCcTags = (process.env.TELEGRAM_WA_CC_TAGS || '').trim();
  res.json({
    ok: true,
    configured: botToken.length > 10,
    hasAbsenGroup,
    hasCloseShiftGroup,
    hasGoodsReceiptGroup,
    defaultCcTags,
  });
});

app.post('/api/telegram/send', async (req: Request, res: Response) => {
  const ip = getClientIp(req);
  if (!checkRateLimit(telegramSendAttempts, ip, 20, 60 * 1000)) {
    res.status(429).json({
      ok: false,
      error: 'Terlalu banyak pengiriman Telegram. Tunggu sebentar lalu coba lagi.',
    });
    return;
  }

  const botToken = (process.env.TELEGRAM_BOT_TOKEN || '').trim();
  if (botToken.length <= 10) {
    res.status(503).json({
      ok: false,
      error: 'TELEGRAM_BOT_TOKEN belum dikonfigurasi di server.',
    });
    return;
  }

  const parsed = telegramSendSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'Format payload laporan Telegram tidak valid.' });
    return;
  }

  const configuredChatId = (
    parsed.data.reportKind === 'close-shift'
      ? process.env.TELEGRAM_CHAT_ID_CLOSE_SHIFT || ''
      : parsed.data.reportKind === 'goods-receipt'
        ? process.env.TELEGRAM_CHAT_ID_TERIMA_BARANG || ''
        : process.env.TELEGRAM_CHAT_ID_ABSEN || ''
  ).trim();
  if (!configuredChatId) {
    res.status(400).json({
      ok: false,
      error:
        parsed.data.reportKind === 'close-shift'
          ? 'TELEGRAM_CHAT_ID_CLOSE_SHIFT belum diatur di server.'
          : parsed.data.reportKind === 'goods-receipt'
            ? 'TELEGRAM_CHAT_ID_TERIMA_BARANG belum diatur di server.'
            : 'TELEGRAM_CHAT_ID_ABSEN belum diatur di server.',
    });
    return;
  }

  let activeChatId = telegramMigratedChats[configuredChatId] || configuredChatId;

  const rawImages: Array<{ dataUrl: string; fileName?: string }> =
    parsed.data.images && parsed.data.images.length > 0
      ? parsed.data.images
      : parsed.data.imageBase64
        ? [{ dataUrl: parsed.data.imageBase64, fileName: parsed.data.fileName }]
        : [];

  const parsedImages = rawImages
    .map((item, idx) =>
      parseBase64Image(item.dataUrl, item.fileName || `laporan_${idx + 1}.jpg`)
    )
    .filter((v): v is { buffer: Buffer; mimeType: string; fileName: string } => Boolean(v));

  const envDefaultCc = (process.env.TELEGRAM_WA_CC_TAGS || '').replace(/\r\n/g, '\n').trim();
  const baseCaption = parsed.data.caption.replace(/\r\n/g, '\n').trim();
  const hasCcBlock = /(^|\n)\s*cc(\s*\n|\s+|$)/i.test(baseCaption);
  const finalCaption = !hasCcBlock && envDefaultCc ? `${baseCaption}\n\n${envDefaultCc}` : baseCaption;

  const telegramBase = `https://api.telegram.org/bot${botToken}`;

  try {
    let result = await dispatchTelegramPayload({
      telegramBase,
      chatId: activeChatId,
      parsedImages,
      finalCaption,
    });

    const migratedIdNum = result.tgJson?.parameters?.migrate_to_chat_id;
    let migratedToChatId: string | undefined;
    if (!result.tgJson?.ok && typeof migratedIdNum === 'number' && Number.isFinite(migratedIdNum)) {
      const nextChatId = String(migratedIdNum);
      if (nextChatId && nextChatId !== activeChatId) {
        telegramMigratedChats[configuredChatId] = nextChatId;
        saveTelegramMigratedChats(telegramMigratedChats);
        activeChatId = nextChatId;
        migratedToChatId = nextChatId;
        result = await dispatchTelegramPayload({
          telegramBase,
          chatId: activeChatId,
          parsedImages,
          finalCaption,
        });
      }
    }

    if (!result.respOk || !result.tgJson?.ok) {
      const safeDesc = result.tgJson?.description
        ? String(result.tgJson.description).slice(0, 180)
        : `HTTP ${result.status}`;
      res.status(502).json({
        ok: false,
        error: `Telegram menolak pengiriman: ${safeDesc}`,
      });
      return;
    }

    res.json({
      ok: true,
      photoCount: parsedImages.length,
      ...(migratedToChatId ? { migratedToChatId } : {}),
    });
  } catch (err) {
    const isAbort =
      err instanceof Error &&
      (err.name === 'AbortError' || err.name === 'TimeoutError' || /aborted|timeout/i.test(err.message));
    res.status(isAbort ? 504 : 502).json({
      ok: false,
      error: isAbort
        ? 'Pengiriman ke Telegram melewati batas waktu (timeout). Silakan coba kirim ulang.'
        : 'Tidak dapat terhubung ke server Telegram Bot API.',
    });
  }
});

const REPORT_EXPORT_FILE = path.resolve(DATA_DIR, 'report-auto-exports.json');

interface ReportExportRecordServer {
  period: 'mingguan' | 'bulanan' | 'tahunan';
  label: string;
  mode: 'manual' | 'auto';
  exportedAt: string;
  by: string;
  hasAi: boolean;
  formats: string[];
}

interface ReportExportStore {
  autoExportEnabled: {
    mingguan: boolean;
    bulanan: boolean;
    tahunan: boolean;
  };
  exportedPeriods: Record<string, ReportExportRecordServer>;
}

const DEFAULT_REPORT_EXPORT_STORE: ReportExportStore = {
  autoExportEnabled: {
    mingguan: true,
    bulanan: true,
    tahunan: true,
  },
  exportedPeriods: {},
};

function loadReportExportStore(): ReportExportStore {
  try {
    if (!fs.existsSync(REPORT_EXPORT_FILE)) {
      return {
        autoExportEnabled: { ...DEFAULT_REPORT_EXPORT_STORE.autoExportEnabled },
        exportedPeriods: {},
      };
    }
    const raw = fs.readFileSync(REPORT_EXPORT_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<ReportExportStore>;
    const enabled = parsed.autoExportEnabled;
    return {
      autoExportEnabled: {
        mingguan: typeof enabled?.mingguan === 'boolean' ? enabled.mingguan : true,
        bulanan: typeof enabled?.bulanan === 'boolean' ? enabled.bulanan : true,
        tahunan: typeof enabled?.tahunan === 'boolean' ? enabled.tahunan : true,
      },
      exportedPeriods:
        parsed.exportedPeriods && typeof parsed.exportedPeriods === 'object'
          ? parsed.exportedPeriods
          : {},
    };
  } catch {
    return {
      autoExportEnabled: { ...DEFAULT_REPORT_EXPORT_STORE.autoExportEnabled },
      exportedPeriods: {},
    };
  }
}

function saveReportExportStore(store: ReportExportStore): void {
  ensureDataDir();
  const tmpFile = REPORT_EXPORT_FILE + '.tmp';
  fs.writeFileSync(tmpFile, JSON.stringify(store, null, 2), { mode: 0o600 });
  fs.renameSync(tmpFile, REPORT_EXPORT_FILE);
}

const reportExportStore = loadReportExportStore();
const reportAiAttempts = new Map<string, { count: number; resetAt: number }>();

const reportAutoSettingsSchema = z.object({
  period: z.enum(['mingguan', 'bulanan', 'tahunan']),
  enabled: z.boolean(),
});

const reportMarkExportedSchema = z.object({
  period: z.enum(['mingguan', 'bulanan', 'tahunan']),
  label: z.string().trim().min(1).max(60),
  mode: z.enum(['manual', 'auto']),
  hasAi: z.boolean().optional(),
  formats: z.array(z.enum(['pdf', 'excel', 'archive'])).max(5).optional(),
});

const reportAiRequestSchema = z.object({
  period: z.enum(['mingguan', 'bulanan', 'tahunan']),
  label: z.string().trim().min(1).max(60),
  displayRange: z.string().trim().min(1).max(120),
  metrics: z.record(z.string(), z.unknown()),
});

const reportAiResponseSchema = {
  type: 'object',
  properties: {
    ringkasanEksekutif: { type: 'string' },
    skorKesehatan: { type: 'number' },
    labelKesehatan: { type: 'string' },
    temuanUtama: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          judul: { type: 'string' },
          kategori: { type: 'string' },
          tingkat: { type: 'string', enum: ['Baik', 'Perlu Perhatian', 'Kritis'] },
          detail: { type: 'string' },
        },
        required: ['judul', 'kategori', 'tingkat', 'detail'],
      },
    },
    analisisPerBidang: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          bidang: { type: 'string' },
          status: { type: 'string', enum: ['Baik', 'Waspada', 'Kritis'] },
          ringkasan: { type: 'string' },
          poinKunci: {
            type: 'array',
            items: { type: 'string' },
          },
        },
        required: ['bidang', 'status', 'ringkasan', 'poinKunci'],
      },
    },
    solusiRekomendasi: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          prioritas: { type: 'string', enum: ['Tinggi', 'Sedang', 'Rendah'] },
          masalah: { type: 'string' },
          solusi: { type: 'string' },
          targetWaktu: { type: 'string' },
          dampak: { type: 'string' },
        },
        required: ['prioritas', 'masalah', 'solusi', 'targetWaktu', 'dampak'],
      },
    },
    rencanaTindakLanjut: {
      type: 'array',
      items: { type: 'string' },
    },
  },
  required: [
    'ringkasanEksekutif',
    'skorKesehatan',
    'labelKesehatan',
    'temuanUtama',
    'analisisPerBidang',
    'solusiRekomendasi',
    'rencanaTindakLanjut',
  ],
};

app.get('/api/reports/export-status', requireAdmin, (_req: Request, res: Response) => {
  res.json({
    ok: true,
    autoExportEnabled: reportExportStore.autoExportEnabled,
    exportedPeriods: reportExportStore.exportedPeriods,
  });
});

app.post('/api/reports/auto-settings', requireAdmin, (req: Request, res: Response) => {
  const parsed = reportAutoSettingsSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'Pengaturan auto-export tidak valid.' });
    return;
  }
  reportExportStore.autoExportEnabled[parsed.data.period] = parsed.data.enabled;
  saveReportExportStore(reportExportStore);
  res.json({
    ok: true,
    autoExportEnabled: reportExportStore.autoExportEnabled,
    exportedPeriods: reportExportStore.exportedPeriods,
  });
});

app.post('/api/reports/mark-exported', requireAdmin, (req: Request, res: Response) => {
  const parsed = reportMarkExportedSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'Data pencatatan ekspor laporan tidak valid.' });
    return;
  }
  const adminSession = getValidSession(req);
  const key = `${parsed.data.period}:${parsed.data.label}`;
  const prev = reportExportStore.exportedPeriods[key];
  const mergedFormats = Array.from(
    new Set([...(prev?.formats || []), ...(parsed.data.formats || [])])
  );
  // Preserve manual mode if already manually exported for this period
  const finalMode =
    prev?.mode === 'manual' && parsed.data.mode === 'auto' ? 'manual' : parsed.data.mode;
  const record: ReportExportRecordServer = {
    period: parsed.data.period,
    label: parsed.data.label,
    mode: finalMode,
    exportedAt: new Date().toISOString(),
    by: adminSession?.username || 'admin',
    hasAi: Boolean(parsed.data.hasAi || prev?.hasAi),
    formats: mergedFormats,
  };
  reportExportStore.exportedPeriods[key] = record;
  saveReportExportStore(reportExportStore);
  res.json({
    ok: true,
    key,
    record,
    autoExportEnabled: reportExportStore.autoExportEnabled,
    exportedPeriods: reportExportStore.exportedPeriods,
  });
});

app.post('/api/reports/ai-analysis', requireAdmin, async (req: Request, res: Response) => {
  const ip = getClientIp(req);
  if (!checkRateLimit(reportAiAttempts, ip, 12, 60 * 1000)) {
    res.status(429).json({
      ok: false,
      error: 'Terlalu banyak permintaan analisis AI. Tunggu sebentar lalu coba lagi.',
    });
    return;
  }

  if (!process.env.GEMINI_API_KEY) {
    res.status(503).json({
      ok: false,
      error:
        'GEMINI_API_KEY belum dikonfigurasi pada Settings > Secrets server. Analisis AI belum dapat dijalankan.',
    });
    return;
  }

  const parsed = reportAiRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'Payload metrik laporan tidak valid.' });
    return;
  }

  const metricsJson = JSON.stringify(parsed.data.metrics);
  if (metricsJson.length > 48000) {
    res.status(413).json({ ok: false, error: 'Ukuran ringkasan data terlalu besar untuk dianalisis.' });
    return;
  }

  const systemInstruction = [
    'Anda adalah konsultan manajemen senior koperasi ritel & simpan pinjam di Indonesia (KDKMP Digital).',
    'Analisis data operasional periode yang diberikan secara objektif, konkret, rapi, dan berbasis angka nyata dari data (jangan mengarang angka yang tidak ada).',
    'Cakup bidang: Penjualan POS, Keuangan/Kas & Simpan Pinjam, Subsidi, Absensi & SDM, Stok Gudang, Sarpras/Aset, Kendaraan/Armada & BBM, serta Tutup Shift/Audit jika tersedia.',
    'Berikan solusi yang praktis, terukur, realistis untuk operasional koperasi desa, lengkap dengan prioritas (Tinggi/Sedang/Rendah), target waktu, dan dampak.',
    'Jika data pada suatu bidang masih kosong/nol, sebutkan secara jujur sebagai catatan kelengkapan pencatatan data dan berikan solusi SOP pencatatannya.',
    'Gunakan Bahasa Indonesia profesional, singkat, padat, dan mudah dipahami pengurus maupun pengawas.',
    'Nilai skorKesehatan harus angka 0 sampai 100.',
  ].join(' ');

  const prompt = [
    `Periode Laporan: ${parsed.data.period.toUpperCase()} (${parsed.data.label})`,
    `Rentang Tanggal: ${parsed.data.displayRange}`,
    'Berikut adalah ringkasan metrik operasional (sudah teragregasi dan tanpa data sensitif NIK/KK atau foto):',
    metricsJson,
    '',
    'Buat analisis menyeluruh beserta 4-6 temuan utama, analisis per bidang utama (minimal 5 bidang: Penjualan & POS, Keuangan & Simpan Pinjam, Absensi & SDM, Sarpras & Aset, Kendaraan & Armada, serta Stok & Subsidi jika relevan), 4-7 solusi rekomendasi berprioritas, dan 4-6 langkah rencana tindak lanjut konkret.',
  ].join('\n');

  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      store: false,
      system_instruction: systemInstruction,
      input: prompt,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: reportAiResponseSchema,
      },
    });

    const rawText = interaction.output_text?.trim() || '';
    if (!rawText) {
      res.status(502).json({
        ok: false,
        error: 'Model AI tidak mengembalikan teks analisis. Silakan coba lagi.',
      });
      return;
    }

    let analysisData: Record<string, unknown>;
    try {
      analysisData = JSON.parse(rawText) as Record<string, unknown>;
    } catch {
      res.status(502).json({
        ok: false,
        error: 'Respons analisis AI tidak berformat JSON valid. Silakan coba lagi.',
      });
      return;
    }

    const rawScore = Number(analysisData.skorKesehatan);
    const skorKesehatan = Number.isFinite(rawScore)
      ? Math.max(0, Math.min(100, Math.round(rawScore)))
      : 0;

    const generatedAt = new Date().toISOString();
    res.json({
      ok: true,
      analysis: {
        ringkasanEksekutif: String(analysisData.ringkasanEksekutif || '').trim(),
        skorKesehatan,
        labelKesehatan: String(
          analysisData.labelKesehatan ||
            (skorKesehatan >= 80 ? 'Sehat' : skorKesehatan >= 60 ? 'Cukup Baik' : 'Perlu Tindakan')
        ).trim(),
        temuanUtama: Array.isArray(analysisData.temuanUtama) ? analysisData.temuanUtama : [],
        analisisPerBidang: Array.isArray(analysisData.analisisPerBidang)
          ? analysisData.analisisPerBidang
          : [],
        solusiRekomendasi: Array.isArray(analysisData.solusiRekomendasi)
          ? analysisData.solusiRekomendasi
          : [],
        rencanaTindakLanjut: Array.isArray(analysisData.rencanaTindakLanjut)
          ? analysisData.rencanaTindakLanjut.map((s) => String(s))
          : [],
        generatedAt,
        model: 'gemini-helium',
      },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Gagal menghubungi layanan AI.';
    res.status(502).json({
      ok: false,
      error: `Analisis AI gagal: ${message}`,
    });
  }
});

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({
    ok: true,
    serverBootId: LIVE_SERVER_BOOT_ID,
    liveClients: liveClients.size,
    liveVersion: liveStore.version,
  });
});

async function startServer(): Promise<void> {
  if (!isProduction) {
    // Vite 8 still injects /@vite/client with a ws://localhost:24678 connection
    // in middlewareMode even when hmr/ws are false. Serve a tiny WebSocket-free
    // shim implementing Vite's client exports so styles still inject cleanly.
    const noWsViteClient = `
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    style.remove();
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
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
export class ErrorOverlay extends HTMLElement {}
`.trim();

    const selfUnregisterSw = `
self.addEventListener('install', () => {
  self.skipWaiting();
});
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    try {
      const keys = await caches.keys();
      await Promise.all(keys.map((k) => caches.delete(k)));
    } catch {}
    try {
      await self.registration.unregister();
    } catch {}
    try {
      const clientsList = await self.clients.matchAll({ type: 'window' });
      for (const client of clientsList) {
        client.navigate(client.url);
      }
    } catch {}
  })());
});
`.trim();

    app.get(['/dev-sw.js', '/sw.js'], (_req: Request, res: Response) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.send(selfUnregisterSw);
    });

    app.get('/@vite/client', (_req: Request, res: Response) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache');
      res.send(noWsViteClient);
    });

    app.use((req: Request, res: Response, next: NextFunction) => {
      if (
        req.method === 'GET' &&
        !req.path.startsWith('/api/') &&
        !req.path.startsWith('/@') &&
        !req.path.startsWith('/src/') &&
        !req.path.startsWith('/node_modules/') &&
        !req.path.includes('.')
      ) {
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      }
      next();
    });

    const { createServer } = await import('vite');
    const vite = await createServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(ROOT_DIR, 'dist');
    const distGzipCache = new Map<string, { mtimeMs: number; gz: Buffer; contentType: string; cacheControl: string }>();
    const isNoStoreAsset = (relPath: string): boolean => {
      const base = path.basename(relPath).toLowerCase();
      return (
        base === 'index.html' ||
        base === 'sw.js' ||
        base === 'manifest.webmanifest' ||
        /^workbox-[^/]+\.js$/i.test(base)
      );
    };

    app.use((req: Request, res: Response, next: NextFunction) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        next();
        return;
      }
      const reqPath = req.path === '/' ? '/index.html' : req.path;
      const ext = path.extname(reqPath).toLowerCase();
      if (ext !== '.js' && ext !== '.mjs' && ext !== '.css' && ext !== '.html') {
        next();
        return;
      }
      const acceptEnc = String(req.headers['accept-encoding'] || '');
      if (!/\bgzip\b/i.test(acceptEnc)) {
        next();
        return;
      }
      const rel = reqPath.replace(/^\/+/, '');
      const fullPath = path.resolve(distDir, rel);
      if (fullPath !== distDir && !fullPath.startsWith(distDir + path.sep)) {
        next();
        return;
      }
      try {
        const stat = fs.statSync(fullPath);
        if (!stat.isFile()) {
          next();
          return;
        }
        let cached = distGzipCache.get(fullPath);
        if (!cached || cached.mtimeMs !== stat.mtimeMs) {
          const raw = fs.readFileSync(fullPath);
          const contentType =
            ext === '.css'
              ? 'text/css; charset=utf-8'
              : ext === '.html'
                ? 'text/html; charset=utf-8'
                : 'application/javascript; charset=utf-8';
          const cacheControl = isNoStoreAsset(reqPath)
            ? 'no-store, no-cache, must-revalidate'
            : reqPath.startsWith('/assets/')
              ? 'public, max-age=31536000, immutable'
              : 'public, max-age=3600';
          cached = {
            mtimeMs: stat.mtimeMs,
            gz: zlib.gzipSync(raw, { level: 6 }),
            contentType,
            cacheControl,
          };
          distGzipCache.set(fullPath, cached);
        }
        res.setHeader('Content-Type', cached.contentType);
        res.setHeader('Cache-Control', cached.cacheControl);
        res.setHeader('Content-Encoding', 'gzip');
        res.setHeader('Vary', 'Accept-Encoding');
        if (req.method === 'HEAD') {
          res.status(200).end();
          return;
        }
        res.status(200).send(cached.gz);
        return;
      } catch {
        next();
      }
    });

    app.use(
      express.static(distDir, {
        setHeaders: (res, filePath) => {
          if (isNoStoreAsset(filePath)) {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
          } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          }
        },
      })
    );

    app.use((req: Request, res: Response) => {
      if (
        req.path.startsWith('/assets/') ||
        /\.(?:js|mjs|css|map|png|jpe?g|gif|webp|svg|ico|woff2?|json)$/i.test(req.path)
      ) {
        res.status(404).end();
        return;
      }
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  // Periodic maintenance: sweep expired rate-limit buckets & dead SSE sockets
  setInterval(() => {
    const now = Date.now();
    sweepExpiredRateLimits(loginAttempts, now);
    sweepExpiredRateLimits(ocrAttempts, now);
    sweepExpiredRateLimits(publicOrderAttempts, now);
    sweepExpiredRateLimits(faceVerifyAttempts, now);
    sweepExpiredRateLimits(unlockRequestRateLimitMap, now);
    sweepExpiredRateLimits(telegramSendAttempts, now);
    sweepExpiredRateLimits(reportAiAttempts, now);
    for (const [cid, c] of liveClients.entries()) {
      if (c.res.writableEnded || c.res.destroyed) {
        liveClients.delete(cid);
      }
    }
  }, 5 * 60 * 1000).unref?.();

  const flushStoresOnShutdown = () => {
    if (liveStoreDirty && liveStoreLatestRef) {
      saveLiveStoreImmediate(liveStoreLatestRef);
    }
    if (activeSessionsDirty && activeSessionsLatestRef) {
      saveActiveSessionsStoreImmediate(activeSessionsLatestRef);
    }
  };
  process.once('SIGTERM', () => {
    flushStoresOnShutdown();
    process.exit(0);
  });
  process.once('SIGINT', () => {
    flushStoresOnShutdown();
    process.exit(0);
  });

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`KDKMP server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
