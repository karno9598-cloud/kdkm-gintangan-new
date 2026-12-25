import 'dotenv/config';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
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

  for (let i = 0; i < maxRedirects; i += 1) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 25000);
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

const cloudPushSchema = z.object({
  url: z.string().max(500).optional(),
  syncToken: z.string().max(256).optional(),
  payload: z.record(z.string(), z.unknown()),
});

const cloudPullSchema = z.object({
  url: z.string().max(500).optional(),
  syncToken: z.string().max(256).optional(),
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
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
  rawB64: string;
  schema: Record<string, unknown>;
  thinkingLevel?: 'minimal' | 'low';
}): Promise<{ ok: true; data: T; model: string } | { ok: false; error: string }> {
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
          {
            type: 'image',
            mime_type: params.mimeType,
            data: params.rawB64,
          },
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

  // docType === 'TRANSFER'
  const transferResult = await runGeminiJsonOcr<{
    nominalTransfer?: string;
    bankAtauAplikasi?: string;
    waktuTransfer?: string;
    ringkasan?: string;
  }>({
    systemInstruction:
      'Anda adalah pembaca OCR bukti transfer bank dan dompet digital Indonesia (BRI/BRImo, BCA/m-BCA, Mandiri/Livin, BNI, BSI, BTN, QRIS, Dana, OVO, GoPay, ShopeePay, EDC, mutasi rekening) yang sangat teliti. PENTING: Abaikan teks overlay watermark "GPS Map Camera" atau teks catatan di bagian bawah foto. Baca HANYA angka nominal transfer yang benar-benar tercetak pada bukti transfer tanpa menebak. Hasilkan JSON sesuai skema.',
    prompt:
      'Ekstrak data dari foto bukti transfer ini dalam JSON: (1) nominalTransfer: nominal uang yang ditransfer dalam digit angka Rupiah bulat saja tanpa simbol/titik/koma maupun angka sen ",00"/".00" (contoh "250000"). Jika ada rincian biaya admin terpisah, utamakan Nominal Transfer / Jumlah Kirim / Nominal Transaksi utama; (2) bankAtauAplikasi: nama bank atau aplikasi (contoh "BRImo", "BCA", "QRIS", "Dana"); (3) waktuTransfer: tanggal & jam transfer jika terlihat; (4) ringkasan: keterangan singkat penerima/status transaksi. Kembalikan string kosong jika tidak terbaca jelas.',
    mimeType: parsed.data.mimeType,
    rawB64,
    thinkingLevel: 'minimal',
    schema: {
      type: 'object',
      properties: {
        nominalTransfer: {
          type: 'string',
          description: 'Nominal transfer dalam digit angka Rupiah bulat saja tanpa sen, misal 250000',
        },
        bankAtauAplikasi: {
          type: 'string',
          description: 'Nama bank atau aplikasi pembayaran yang tertera',
        },
        waktuTransfer: {
          type: 'string',
          description: 'Tanggal dan jam transaksi transfer jika terlihat',
        },
        ringkasan: {
          type: 'string',
          description: 'Ringkasan singkat tujuan/status bukti transfer',
        },
      },
      required: ['nominalTransfer', 'bankAtauAplikasi', 'waktuTransfer', 'ringkasan'],
    },
  });

  if (!transferResult.ok) {
    res.status(502).json({ ok: false, error: transferResult.error });
    return;
  }

  res.json({
    ok: true,
    model: transferResult.model,
    data: {
      nominalTransfer: parseRupiahDigits(transferResult.data.nominalTransfer),
      bankAtauAplikasi: String(transferResult.data.bankAtauAplikasi || '').trim().slice(0, 80),
      waktuTransfer: String(transferResult.data.waktuTransfer || '').trim().slice(0, 80),
      ringkasan: String(transferResult.data.ringkasan || '').trim().slice(0, 180),
    },
  });
});

// Central single-account Google Apps Script config helper
function getCentralGasConfig(): { url: string; source: 'env' | 'admin' | 'none' } {
  const envUrl = (process.env.GAS_WEBAPP_URL || '').trim();
  if (envUrl) {
    try {
      return { url: validateAppsScriptUrl(envUrl).toString(), source: 'env' };
    } catch {
      // ignore invalid env URL and fall back to admin-saved URL
    }
  }
  const savedUrl = (liveStore.sharedGasUrl || '').trim();
  if (savedUrl) {
    try {
      return { url: validateAppsScriptUrl(savedUrl).toString(), source: 'admin' };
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

  const outbound = {
    ...parsed.data.payload,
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
    let json: { ok?: boolean; error?: string; [k: string]: unknown } = {};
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
      res.status(502).json({
        ok: false,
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
    if (resolved.syncToken) u.searchParams.set('token', resolved.syncToken);

    const result = await fetchAppsScriptSafe(u.toString(), { method: 'GET' });
    if (result.status < 200 || result.status >= 300) {
      res.status(502).json({
        ok: false,
        error: `Google Apps Script mengembalikan HTTP ${result.status}.`,
      });
      return;
    }
    let json: { ok?: boolean; error?: string; data?: Record<string, unknown>; pulledAt?: string } = {};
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
      res.status(403).json({
        ok: false,
        error: typeof json.error === 'string' ? json.error : 'Gagal menarik data dari Apps Script.',
      });
      return;
    }
    res.json({ ok: true, pulledAt: json.pulledAt, data: json.data || {} });
  } catch (err) {
    res.status(502).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Gagal menghubungi Google Apps Script.',
    });
  }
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

function normalizeShiftSettings(raw: unknown): LiveShiftSettings {
  const s = (raw && typeof raw === 'object' ? raw : {}) as Partial<LiveShiftSettings>;
  return {
    googleFormUrl: sanitizeShiftFormUrl(s.googleFormUrl),
    tokenListrikFormUrl: sanitizeShiftFormUrl(s.tokenListrikFormUrl),
    transferApnFormUrl: sanitizeShiftFormUrl(s.transferApnFormUrl),
    gudangSoFormUrl: sanitizeShiftFormUrl(s.gudangSoFormUrl),
    gudangPoFormUrl: sanitizeShiftFormUrl(s.gudangPoFormUrl),
  };
}

interface LiveAppSnapshot {
  cashBooks: { retail: number; simpin: number; subsidi: number };
  products: Array<Record<string, unknown>>;
  members: Array<Record<string, unknown>>;
  loans: Array<Record<string, unknown>>;
  transactions: Array<Record<string, unknown>>;
  subsidyRecords: Array<Record<string, unknown>>;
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
  deletedSarprasIds: string[];
  deletedVehicleIds: string[];
  deletedEmployeeIds: string[];
  deletedArchiveIds: string[];
  deletedRequestIds: string[];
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
    },
    shifts: [],
    loginLogs: [],
    cashLogs: [],
    auditLogs: [],
    reportArchives: [],
    adminRequests: [],
  };
}

function loadLiveStore(): LiveStoreData {
  const fallback: LiveStoreData = {
    version: 0,
    updatedAt: new Date().toISOString(),
    initialized: false,
    sharedGasUrl: '',
    deletedSarprasIds: [],
    deletedVehicleIds: [],
    deletedEmployeeIds: [],
    deletedArchiveIds: [],
    deletedRequestIds: [],
    state: createEmptyLiveSnapshot(),
  };
  try {
    if (!fs.existsSync(LIVE_STATE_FILE)) return fallback;
    const raw = fs.readFileSync(LIVE_STATE_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<LiveStoreData>;
    const st = (parsed.state || {}) as Partial<LiveAppSnapshot>;
    const cb = (st.cashBooks || {}) as Partial<LiveAppSnapshot['cashBooks']>;
    return {
      version: typeof parsed.version === 'number' ? parsed.version : 0,
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : fallback.updatedAt,
      initialized: Boolean(parsed.initialized),
      sharedGasUrl: typeof parsed.sharedGasUrl === 'string' ? parsed.sharedGasUrl : '',
      deletedSarprasIds: Array.isArray(parsed.deletedSarprasIds)
        ? parsed.deletedSarprasIds.map(String).slice(-200)
        : [],
      deletedVehicleIds: Array.isArray(parsed.deletedVehicleIds)
        ? parsed.deletedVehicleIds.map(String).slice(-200)
        : [],
      deletedEmployeeIds: Array.isArray(parsed.deletedEmployeeIds)
        ? parsed.deletedEmployeeIds.map(String).slice(-200)
        : [],
      deletedArchiveIds: Array.isArray(parsed.deletedArchiveIds)
        ? parsed.deletedArchiveIds.map(String).slice(-200)
        : [],
      deletedRequestIds: Array.isArray(parsed.deletedRequestIds)
        ? parsed.deletedRequestIds.map(String).slice(-200)
        : [],
      state: {
        cashBooks: {
          retail: Number.isFinite(Number(cb.retail)) ? Number(cb.retail) : 1250000,
          simpin: Number.isFinite(Number(cb.simpin)) ? Number(cb.simpin) : 3400000,
          subsidi: Number.isFinite(Number(cb.subsidi)) ? Number(cb.subsidi) : 450000,
        },
        products: Array.isArray(st.products) ? st.products : [],
        members: Array.isArray(st.members) ? st.members : [],
        loans: Array.isArray(st.loans) ? st.loans : [],
        transactions: Array.isArray(st.transactions) ? st.transactions : [],
        subsidyRecords: Array.isArray(st.subsidyRecords) ? st.subsidyRecords : [],
        employees: Array.isArray(st.employees) ? st.employees : [],
        attendance: Array.isArray(st.attendance) ? st.attendance : [],
        stockLogs: Array.isArray(st.stockLogs) ? st.stockLogs : [],
        goodsReceipts: Array.isArray(st.goodsReceipts) ? st.goodsReceipts : [],
        sarpras: Array.isArray(st.sarpras) ? st.sarpras : [],
        vehicles: Array.isArray(st.vehicles) ? st.vehicles : [],
        vehicleLogs: Array.isArray(st.vehicleLogs) ? st.vehicleLogs : [],
        activeShift: st.activeShift && typeof st.activeShift === 'object' ? st.activeShift : null,
        shiftSettings: normalizeShiftSettings(st.shiftSettings),
        shifts: Array.isArray(st.shifts) ? st.shifts : [],
        loginLogs: Array.isArray(st.loginLogs) ? st.loginLogs : [],
        cashLogs: Array.isArray(st.cashLogs) ? st.cashLogs : [],
        auditLogs: Array.isArray(st.auditLogs) ? st.auditLogs : [],
        reportArchives: Array.isArray(st.reportArchives) ? st.reportArchives : [],
        adminRequests: Array.isArray(st.adminRequests) ? st.adminRequests : [],
      },
    };
  } catch {
    return fallback;
  }
}

function saveLiveStore(data: LiveStoreData): void {
  try {
    ensureDataDir();
    const tmpFile = LIVE_STATE_FILE + '.tmp';
    fs.writeFileSync(tmpFile, JSON.stringify(data));
    fs.renameSync(tmpFile, LIVE_STATE_FILE);
  } catch (err) {
    console.error('Failed to persist live-state.json:', err);
  }
}

const LIVE_SERVER_BOOT_ID = crypto.randomUUID();
let liveStore: LiveStoreData = loadLiveStore();
const liveClients = new Map<string, LiveClientConnection>();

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
    res.write(`event: ${eventName}\n`);
    res.write(`data: ${JSON.stringify(payload)}\n\n`);
  } catch {
    // ignore broken socket
  }
}

function broadcastSseEvent(eventName: string, payload: unknown): void {
  for (const [cid, client] of liveClients.entries()) {
    if (client.res.writableEnded || client.res.destroyed) {
      liveClients.delete(cid);
      continue;
    }
    sendSseEvent(client.res, eventName, payload);
  }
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
    } else if (prev && JSON.stringify(prev) !== JSON.stringify(nextItem)) {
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

app.get('/api/live/state', (req: Request, res: Response) => {
  const central = getCentralGasConfig();
  const isAdminSession = Boolean(getValidSession(req));
  res.json({
    ok: true,
    serverBootId: LIVE_SERVER_BOOT_ID,
    version: liveStore.version,
    updatedAt: liveStore.updatedAt,
    initialized: liveStore.initialized,
    sharedGasUrl: central.url,
    sharedGasSource: central.source,
    hasServerGasToken: Boolean((process.env.GAS_SYNC_TOKEN || '').trim()),
    deletedSarprasIds: liveStore.deletedSarprasIds,
    deletedVehicleIds: liveStore.deletedVehicleIds,
    deletedEmployeeIds: liveStore.deletedEmployeeIds,
    deletedArchiveIds: liveStore.deletedArchiveIds,
    deletedRequestIds: liveStore.deletedRequestIds,
    state: sanitizeStateForViewer(liveStore.state, isAdminSession),
    onlineUsers: getOnlineUsersList(),
  });
});

app.get('/api/live/stream', (req: Request, res: Response) => {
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
    deletedSarprasIds: liveStore.deletedSarprasIds,
    deletedVehicleIds: liveStore.deletedVehicleIds,
    deletedEmployeeIds: liveStore.deletedEmployeeIds,
    deletedArchiveIds: liveStore.deletedArchiveIds,
    deletedRequestIds: liveStore.deletedRequestIds,
    state: liveStore.state,
    onlineUsers: getOnlineUsersList(),
  });

  broadcastSseEvent('presence', { onlineUsers: getOnlineUsersList() });

  const heartbeat = setInterval(() => {
    if (res.writableEnded || res.destroyed) {
      clearInterval(heartbeat);
      liveClients.delete(clientId);
      return;
    }
    const existing = liveClients.get(clientId);
    if (existing) existing.lastSeenAt = new Date().toISOString();
    res.write(': ping\n\n');
  }, 15000);

  req.on('close', () => {
    clearInterval(heartbeat);
    const current = liveClients.get(clientId);
    if (current && current.res === res) {
      liveClients.delete(clientId);
      broadcastSseEvent('presence', { onlineUsers: getOnlineUsersList() });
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
    existing.userName =
      typeof req.body?.userName === 'string' && req.body.userName.trim()
        ? req.body.userName.trim().slice(0, 80)
        : 'Portal Login';
    existing.position =
      typeof req.body?.position === 'string' && req.body.position.trim()
        ? req.body.position.trim().slice(0, 80)
        : '-';
    existing.shift =
      typeof req.body?.shift === 'string' && req.body.shift.trim()
        ? req.body.shift.trim().slice(0, 60)
        : '-';
    existing.lastSeenAt = new Date().toISOString();
    broadcastSseEvent('presence', { onlineUsers: getOnlineUsersList() });
  }
  res.json({ ok: true, onlineUsers: getOnlineUsersList() });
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
      deletedSarprasIds: [],
      deletedVehicleIds: [],
      deletedEmployeeIds: [],
      deletedArchiveIds: [],
      deletedRequestIds: [],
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
    broadcastSseEvent('update', {
      serverBootId: LIVE_SERVER_BOOT_ID,
      version: liveStore.version,
      updatedAt: liveStore.updatedAt,
      sourceClientId: clientId,
      action,
      summary: summary || 'Data direset oleh Admin',
      actor,
      reset: true,
      state: liveStore.state,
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
      flags?.deletedEmployeeId ||
      flags?.deletedRequestId) &&
    !hasAdminSession
  ) {
    res.status(401).json({
      ok: false,
      error: 'Mengatur karyawan, jadwal, atau memproses request membutuhkan sesi Admin Manager.',
    });
    return;
  }

  if (sharedGasUrl !== undefined && hasAdminSession) {
    if (sharedGasUrl === '') {
      liveStore.sharedGasUrl = '';
    } else {
      try {
        liveStore.sharedGasUrl = validateAppsScriptUrl(sharedGasUrl).toString();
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

  const sarprasTombstones = new Set(liveStore.deletedSarprasIds);
  const vehicleTombstones = new Set(liveStore.deletedVehicleIds);
  const employeeTombstones = new Set(liveStore.deletedEmployeeIds);
  const archiveTombstones = new Set(liveStore.deletedArchiveIds);
  const requestTombstones = new Set(liveStore.deletedRequestIds);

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
      delta: liveStore.state,
    });
    res.json({ ok: true, serverBootId: LIVE_SERVER_BOOT_ID, version: liveStore.version, updatedAt: liveStore.updatedAt });
    return;
  }

  // Merge incremental changes idempotently
  const trxMerge = mergeArrayById(liveStore.state.transactions, inc.transactions, {
    sortNewest: true,
    maxItems: 1000,
  });
  const subMerge = mergeArrayById(liveStore.state.subsidyRecords, inc.subsidyRecords, {
    sortNewest: true,
    maxItems: 1000,
    maxPhotosToKeep: 30,
  });
  const attMerge = mergeArrayById(liveStore.state.attendance, inc.attendance, {
    sortNewest: true,
    maxItems: 500,
    maxPhotosToKeep: 40,
  });
  const stkMerge = mergeArrayById(liveStore.state.stockLogs, inc.stockLogs, {
    sortNewest: true,
    maxItems: 1000,
  });
  const grcMerge = mergeArrayById(liveStore.state.goodsReceipts, inc.goodsReceipts, {
    sortNewest: true,
    maxItems: 300,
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
    maxItems: 1000,
    maxPhotosToKeep: 40,
  });
  const shfMerge = mergeArrayById(liveStore.state.shifts, inc.shifts, {
    sortNewest: true,
    maxItems: 300,
    maxPhotosToKeep: 25,
  });
  const lgnMerge = mergeArrayById(liveStore.state.loginLogs, inc.loginLogs, {
    sortNewest: true,
    maxItems: 500,
    maxPhotosToKeep: 40,
  });
  const cshMerge = mergeArrayById(liveStore.state.cashLogs, inc.cashLogs, {
    sortNewest: true,
    maxItems: 1000,
  });
  const audMerge = mergeArrayById(liveStore.state.auditLogs, inc.auditLogs, {
    sortNewest: true,
    maxItems: 2000,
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
  for (const p of inc.products || []) {
    if (!p || !p.id) continue;
    const pid = String(p.id);
    if (!prodMap.has(pid)) {
      prodMap.set(pid, { ...p });
    }
  }
  for (const trx of trxMerge.newlyAdded) {
    const items = Array.isArray(trx.items) ? (trx.items as Array<Record<string, unknown>>) : [];
    for (const it of items) {
      const p = prodMap.get(String(it.id || ''));
      if (p) {
        p.stock = Math.max(0, (Number(p.stock) || 0) - Math.max(0, Number(it.qty) || 0));
      }
    }
  }
  for (const sub of subMerge.newlyAdded) {
    const p = prodMap.get(String(sub.itemId || ''));
    if (p) {
      p.stock = Math.max(0, (Number(p.stock) || 0) - Math.max(0, Number(sub.qty) || 0));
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
  }
  if (flags?.changedProductIds?.length) {
    const changedSet = new Set(flags.changedProductIds);
    for (const p of inc.products || []) {
      const pid = String(p.id || '');
      if (pid && changedSet.has(pid)) {
        prodMap.set(pid, { ...(prodMap.get(pid) || {}), ...p });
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
  for (const m of inc.members || []) {
    const mid = String(m.id || '');
    if (!mid) continue;
    if (!memberMap.has(mid) || changedMemberSet.has(mid)) {
      memberMap.set(mid, m);
    }
  }
  liveStore.state.members = Array.from(memberMap.values());

  // Merge loans (keep higher paidAmount & Lunas status)
  const loanMap = new Map<string, Record<string, unknown>>();
  for (const l of liveStore.state.loans) {
    if (l.id) loanMap.set(String(l.id), l);
  }
  for (const l of inc.loans || []) {
    const lid = String(l.id || '');
    if (!lid) continue;
    const prev = loanMap.get(lid);
    if (!prev) {
      loanMap.set(lid, l);
    } else {
      const paid = Math.max(Number(prev.paidAmount) || 0, Number(l.paidAmount) || 0);
      const isLunas = prev.status === 'Lunas' || l.status === 'Lunas' || paid >= (Number(l.amount) || 0);
      loanMap.set(lid, {
        ...prev,
        ...l,
        paidAmount: paid,
        status: isLunas ? 'Lunas' : 'Aktif',
        syncStatus: prev.syncStatus === 'synced' || l.syncStatus === 'synced' ? 'synced' : 'pending',
      });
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
    } else {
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
    };
  }

  liveStore.version += 1;
  liveStore.updatedAt = new Date().toISOString();
  saveLiveStore(liveStore);

  const delta: Partial<LiveAppSnapshot> = {
    cashBooks: liveStore.state.cashBooks,
    products: liveStore.state.products,
    activeShift: liveStore.state.activeShift,
    shiftSettings: liveStore.state.shiftSettings,
    ...(flags?.changedMemberIds?.length ? { members: liveStore.state.members } : {}),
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
    ...(inc.loans?.length ? { loans: liveStore.state.loans } : {}),
    ...(trxMerge.changedItems.length ? { transactions: trxMerge.changedItems } : {}),
    ...(subMerge.changedItems.length ? { subsidyRecords: subMerge.changedItems } : {}),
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
    delta,
  });

  res.json({
    ok: true,
    serverBootId: LIVE_SERVER_BOOT_ID,
    version: liveStore.version,
    updatedAt: liveStore.updatedAt,
  });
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

    app.get('/@vite/client', (_req: Request, res: Response) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache');
      res.send(noWsViteClient);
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
    app.use(express.static(distDir));
    app.use((_req: Request, res: Response) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`KDKMP server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
