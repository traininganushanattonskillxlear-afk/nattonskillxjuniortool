import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { fileURLToPath } from 'url';
import express, { type Request, type Response, type NextFunction } from 'express';
import dotenv from 'dotenv';
import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';

dotenv.config();

const execFileAsync = promisify(execFile);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const app = express();
app.use(express.json({ limit: '50mb' }));

// Ephemeral fallback signing key (never persisted in .env.example)
const SESSION_SECRET =
  process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

const TOKEN_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours

// Persistent local store for server-side lesson library & claimed admin hash (when env password unset)
const DATA_DIR = path.resolve(__dirname, 'data');
const LESSONS_FILE = path.resolve(DATA_DIR, 'lessons.json');
const ADMIN_HASH_FILE = path.resolve(DATA_DIR, 'admin-auth.json');
const SETTINGS_FILE = path.resolve(DATA_DIR, 'studio-settings.json');

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPasswordHash(password: string, stored: string): boolean {
  const [salt, keyHex] = stored.split(':');
  if (!salt || !keyHex) return false;
  const expected = Buffer.from(keyHex, 'hex');
  const actual = crypto.scryptSync(password, salt, 64);
  if (expected.length !== actual.length) return false;
  return crypto.timingSafeEqual(expected, actual);
}

interface StoredAdminAuth {
  email: string;
  passwordHash: string;
  claimedAt: string;
}

function readClaimedAdmin(): StoredAdminAuth | null {
  try {
    if (!fs.existsSync(ADMIN_HASH_FILE)) return null;
    const raw = fs.readFileSync(ADMIN_HASH_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    if (
      parsed &&
      typeof parsed.email === 'string' &&
      typeof parsed.passwordHash === 'string'
    ) {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

function getEnvAdminEmail(): string {
  return (process.env.STUDIO_ADMIN_EMAIL || 'nattonskillxjunior@gmail.com')
    .trim()
    .toLowerCase();
}

function getEnvAdminPassword(): string {
  return (process.env.STUDIO_ADMIN_PASSWORD || '').trim();
}

function getAuthState() {
  const envPass = getEnvAdminPassword();
  const claimed = readClaimedAdmin();
  if (envPass) {
    return {
      source: 'env' as const,
      configured: true,
      needsSetup: false,
      email: getEnvAdminEmail(),
    };
  }
  if (claimed) {
    return {
      source: 'claimed' as const,
      configured: true,
      needsSetup: false,
      email: claimed.email.toLowerCase(),
    };
  }
  return {
    source: 'none' as const,
    configured: false,
    needsSetup: true,
    email: getEnvAdminEmail(),
  };
}

interface SessionPayload {
  sub: string;
  email: string;
  exp: number;
}

function signSessionToken(email: string): string {
  const payload: SessionPayload = {
    sub: 'teacher_' + crypto.createHash('sha256').update(email).digest('hex').slice(0, 16),
    email,
    exp: Date.now() + TOKEN_TTL_MS,
  };
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(body)
    .digest('base64url');
  return `${body}.${sig}`;
}

function verifySessionToken(token: string): SessionPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(body)
    .digest('base64url');
  const sigBuf = Buffer.from(sig, 'utf8');
  const expBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const payload = JSON.parse(
      Buffer.from(body, 'base64url').toString('utf8'),
    ) as SessionPayload;
    if (!payload?.email || !payload?.sub || typeof payload.exp !== 'number') {
      return null;
    }
    if (Date.now() > payload.exp) return null;
    return payload;
  } catch {
    return null;
  }
}

interface AuthenticatedRequest extends Request {
  session?: SessionPayload;
}

function getBearerToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (typeof authHeader !== 'string' || !authHeader.startsWith('Bearer ')) {
    return null;
  }
  return authHeader.slice('Bearer '.length).trim() || null;
}

function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const token = getBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }
  const session = verifySessionToken(token);
  if (!session) {
    res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
    return;
  }
  req.session = session;
  next();
}

// ---------- Auth Routes ----------

app.get('/api/auth/status', (_req, res) => {
  const state = getAuthState();
  res.json({
    configured: state.configured,
    needsSetup: state.needsSetup,
    emailHint: state.email,
  });
});

app.get('/api/auth/me', (req: AuthenticatedRequest, res) => {
  const token = getBearerToken(req);
  if (!token) {
    res.json({ authenticated: false, user: null });
    return;
  }
  const session = verifySessionToken(token);
  if (!session) {
    res.json({ authenticated: false, user: null });
    return;
  }
  res.json({
    authenticated: true,
    user: { uid: session.sub, email: session.email },
  });
});

const CredentialsSchema = z.object({
  email: z.string().trim().email().max(160),
  password: z.string().min(6).max(200),
});

app.post('/api/auth/setup', (req, res) => {
  const state = getAuthState();
  if (!state.needsSetup) {
    res.status(409).json({
      error: 'Studio credentials are already configured. Please use Sign In.',
    });
    return;
  }

  const parsed = CredentialsSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: 'Please enter a valid email and a password of at least 6 characters.',
    });
    return;
  }

  const normalizedEmail = parsed.data.email.toLowerCase();
  const record: StoredAdminAuth = {
    email: normalizedEmail,
    passwordHash: hashPassword(parsed.data.password),
    claimedAt: new Date().toISOString(),
  };

  ensureDataDir();
  fs.writeFileSync(ADMIN_HASH_FILE, JSON.stringify(record, null, 2), {
    mode: 0o600,
  });

  const token = signSessionToken(normalizedEmail);
  res.status(201).json({
    token,
    user: {
      uid:
        'teacher_' +
        crypto.createHash('sha256').update(normalizedEmail).digest('hex').slice(0, 16),
      email: normalizedEmail,
    },
  });
});

app.post('/api/auth/login', (req, res) => {
  const parsed = CredentialsSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Please enter a valid email and password.' });
    return;
  }

  const inputEmail = parsed.data.email.toLowerCase();
  const inputPass = parsed.data.password;
  const envPass = getEnvAdminPassword();

  if (envPass) {
    const envEmail = getEnvAdminEmail();
    const emailMatches =
      inputEmail.length === envEmail.length &&
      crypto.timingSafeEqual(Buffer.from(inputEmail), Buffer.from(envEmail));
    const passBuf = Buffer.from(inputPass);
    const envPassBuf = Buffer.from(envPass);
    const passMatches =
      passBuf.length === envPassBuf.length &&
      crypto.timingSafeEqual(passBuf, envPassBuf);

    if (!emailMatches || !passMatches) {
      res.status(401).json({ error: 'Invalid username or password.' });
      return;
    }

    const token = signSessionToken(envEmail);
    res.json({
      token,
      user: {
        uid:
          'teacher_' +
          crypto.createHash('sha256').update(envEmail).digest('hex').slice(0, 16),
        email: envEmail,
      },
    });
    return;
  }

  const claimed = readClaimedAdmin();
  if (!claimed) {
    res.status(409).json({
      needsSetup: true,
      error: 'No studio password has been set yet. Complete the first-run setup below.',
    });
    return;
  }

  const expectedEmail = claimed.email.toLowerCase();
  const emailMatches =
    inputEmail.length === expectedEmail.length &&
    crypto.timingSafeEqual(Buffer.from(inputEmail), Buffer.from(expectedEmail));
  const passMatches = verifyPasswordHash(inputPass, claimed.passwordHash);

  if (!emailMatches || !passMatches) {
    res.status(401).json({ error: 'Invalid username or password.' });
    return;
  }

  const token = signSessionToken(expectedEmail);
  res.json({
    token,
    user: {
      uid:
        'teacher_' +
        crypto.createHash('sha256').update(expectedEmail).digest('hex').slice(0, 16),
      email: expectedEmail,
    },
  });
});

app.post('/api/auth/logout', (_req, res) => {
  res.json({ ok: true });
});

// ---------- Server-Side Lesson Store CRUD (Protected) ----------

function readStoredLessons(): any[] {
  try {
    if (!fs.existsSync(LESSONS_FILE)) return [];
    const parsed = JSON.parse(fs.readFileSync(LESSONS_FILE, 'utf8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeStoredLessons(lessons: any[]) {
  ensureDataDir();
  fs.writeFileSync(LESSONS_FILE, JSON.stringify(lessons, null, 2), { mode: 0o600 });
}

function readStudioSettings(): { vercelAppUrl: string; institutionName: string; updatedAt: number } {
  try {
    if (!fs.existsSync(SETTINGS_FILE)) {
      return {
        vercelAppUrl: (process.env.VERCEL_APP_URL || '').trim(),
        institutionName: 'NATTON SkillX Junior',
        updatedAt: 0,
      };
    }
    const parsed = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8'));
    return {
      vercelAppUrl: typeof parsed?.vercelAppUrl === 'string' ? parsed.vercelAppUrl : '',
      institutionName:
        typeof parsed?.institutionName === 'string' && parsed.institutionName.trim()
          ? parsed.institutionName.trim()
          : 'NATTON SkillX Junior',
      updatedAt: Number(parsed?.updatedAt) || 0,
    };
  } catch {
    return { vercelAppUrl: '', institutionName: 'NATTON SkillX Junior', updatedAt: 0 };
  }
}

function writeStudioSettings(settings: { vercelAppUrl: string; institutionName: string; updatedAt: number }) {
  ensureDataDir();
  fs.writeFileSync(SETTINGS_FILE, JSON.stringify(settings, null, 2), { mode: 0o600 });
}

const StudioSettingsSchema = z.object({
  vercelAppUrl: z
    .string()
    .trim()
    .max(260)
    .refine(
      (v) => {
        if (!v) return true;
        try {
          const u = new URL(/^https?:\/\//i.test(v) ? v : `https://${v}`);
          return u.protocol === 'https:' || u.hostname === 'localhost';
        } catch {
          return false;
        }
      },
      { message: 'Enter a valid HTTPS Vercel URL (e.g., https://your-app.vercel.app).' },
    )
    .optional(),
  institutionName: z.string().trim().min(2).max(120).optional(),
});

app.get('/api/settings', (_req, res) => {
  res.json({ settings: readStudioSettings() });
});

app.put('/api/settings', requireAuth, (req, res) => {
  const parsed = StudioSettingsSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid settings.' });
    return;
  }
  const current = readStudioSettings();
  let normalizedUrl = current.vercelAppUrl;
  if (typeof parsed.data.vercelAppUrl === 'string') {
    const raw = parsed.data.vercelAppUrl.trim().replace(/\/+$/, '');
    normalizedUrl = raw ? (/^https?:\/\//i.test(raw) ? raw : `https://${raw}`) : '';
  }
  const updated = {
    vercelAppUrl: normalizedUrl,
    institutionName: parsed.data.institutionName ?? current.institutionName,
    updatedAt: Date.now(),
  };
  writeStudioSettings(updated);
  res.json({ settings: updated });
});

const GradeTypeSchema = z.enum([
  'CLASS_4',
  'CLASS_5',
  'CLASS_6',
  'CLASS_7',
  'CLASS_8',
  'CLASS_9',
  'CLASS_4_TO_9',
]);

const ActorNameSchema = z.enum(['Chiku', 'Anaya', 'Ajji']);

const LessonWriteSchema = z.object({
  title: z.string().trim().min(2).max(160),
  subject: z.string().trim().min(2).max(80),
  mainTopic: z.string().trim().min(2).max(160),
  grade_type: GradeTypeSchema,
  target_grades: z.array(z.enum(['4', '5', '6', '7', '8', '9'])).min(1).max(6),
  isCombined: z.boolean(),
  difficultyLevel: z.enum([
    'Foundational',
    'Standard',
    'Enriched',
    'Progressive (4–9)',
  ]),
  mascotHost: z.enum(['Auto', 'Chiku', 'Anaya', 'Ajji', 'Ensemble']),
  selectedActors: z.array(ActorNameSchema).min(1).max(3).optional(),
  actorSelectionReason: z.string().max(400).optional(),
  mascotIntro: z.string().trim().min(10).max(800),
  subtopics: z.array(z.string().max(200)).max(12),
  learningObjectives: z.array(z.string().max(240)).max(12),
  examples: z.array(z.string().max(240)).max(12),
  levels: z.array(z.any()).min(1).max(4),
  scenes: z.array(z.any()).min(1).max(16),
  questions: z.object({
    easy: z.array(z.any()).max(10),
    intermediate: z.array(z.any()).max(10),
    advanced: z.array(z.any()).max(10),
    challenge: z.array(z.any()).max(6),
  }),
  includedQuestionLevels: z
    .array(z.enum(['easy', 'intermediate', 'advanced', 'challenge']))
    .max(4),
  assignment: z.object({
    summary: z.string().trim().min(2).max(600),
    tasks: z.array(z.any()).max(8),
  }),
  assignmentDocument: z.any().optional(),
  hasVideo: z.boolean(),
  videoStatus: z.enum(['draft', 'ready']),
  videoDurationSeconds: z.number().int().min(30).max(1800),
  publishedToDevices: z.boolean().optional(),
  category: z.enum(['academic', 'ai_tool']).optional(),
  curriculumTrack: z
    .enum(['ai_tools', 'world_of_ai', 'genai_prompts', 'academic'])
    .optional(),
  trackOrder: z.number().int().min(1).max(100).optional(),
  toolName: z.string().trim().max(120).optional(),
  toolUrl: z.string().trim().max(260).optional(),
});

const LessonSettingsPatchSchema = z.object({
  includedQuestionLevels: z
    .array(z.enum(['easy', 'intermediate', 'advanced', 'challenge']))
    .max(4)
    .optional(),
  hasVideo: z.boolean().optional(),
  videoStatus: z.enum(['draft', 'ready']).optional(),
  videoDurationSeconds: z.number().int().min(30).max(1800).optional(),
  mascotHost: z.enum(['Auto', 'Chiku', 'Anaya', 'Ajji', 'Ensemble']).optional(),
  selectedActors: z.array(ActorNameSchema).min(1).max(3).optional(),
  publishedToDevices: z.boolean().optional(),
  assignmentDocument: z.any().optional(),
});

// Public cross-device catalog for published lessons & videos (strips admin-only answer key if desired — here keeps full lesson video, omits internal ownerId)
app.get('/api/public/lessons', (_req, res) => {
  const all = readStoredLessons();
  const published = all
    .filter((l) => l.publishedToDevices !== false)
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
    .map(({ assignmentDocument: _doc, ownerId: _owner, ...pub }) => ({
      ...pub,
      ownerId: 'shared',
    }));
  res.json({ lessons: published });
});

app.get('/api/lessons', requireAuth, (req: AuthenticatedRequest, res) => {
  const uid = req.session!.sub;
  const all = readStoredLessons();
  const mine = all
    .filter((l) => l.ownerId === uid)
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  res.json({ lessons: mine });
});

app.post('/api/lessons', requireAuth, (req: AuthenticatedRequest, res) => {
  const parsed = LessonWriteSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid lesson payload.' });
    return;
  }
  const uid = req.session!.sub;
  const now = Date.now();
  const id = `lsn_${now.toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
  const record = {
    ...parsed.data,
    publishedToDevices: parsed.data.publishedToDevices !== false,
    id,
    ownerId: uid,
    createdAt: now,
    updatedAt: now,
  };
  const all = readStoredLessons();
  all.unshift(record);
  writeStoredLessons(all);
  res.status(201).json({ lesson: record });
});

app.post('/api/lessons/batch', requireAuth, (req: AuthenticatedRequest, res) => {
  const rawList = Array.isArray(req.body?.lessons) ? req.body.lessons.slice(0, 12) : null;
  if (!rawList || rawList.length === 0) {
    res.status(400).json({ error: 'Provide at least one lesson template.' });
    return;
  }
  const uid = req.session!.sub;
  const now = Date.now();
  const created: any[] = [];
  for (let i = 0; i < rawList.length; i++) {
    const parsed = LessonWriteSchema.safeParse(rawList[i]);
    if (!parsed.success) {
      res.status(400).json({ error: `Invalid starter template at index ${i}.` });
      return;
    }
    created.push({
      ...parsed.data,
      id: `lsn_${(now + i).toString(36)}_${crypto.randomBytes(4).toString('hex')}`,
      ownerId: uid,
      createdAt: now + i,
      updatedAt: now + i,
    });
  }
  const all = readStoredLessons();
  writeStoredLessons([...created, ...all]);
  res.status(201).json({ lessons: created });
});

app.patch('/api/lessons/:lessonId', requireAuth, (req: AuthenticatedRequest, res) => {
  const lessonId = String(req.params.lessonId || '');
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(lessonId)) {
    res.status(400).json({ error: 'Invalid lesson ID.' });
    return;
  }
  const parsed = LessonSettingsPatchSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid update payload.' });
    return;
  }
  const uid = req.session!.sub;
  const all = readStoredLessons();
  const idx = all.findIndex((l) => l.id === lessonId && l.ownerId === uid);
  if (idx === -1) {
    res.status(404).json({ error: 'Lesson not found.' });
    return;
  }
  all[idx] = {
    ...all[idx],
    ...parsed.data,
    updatedAt: Date.now(),
  };
  writeStoredLessons(all);
  res.json({ lesson: all[idx] });
});

app.delete('/api/lessons/:lessonId', requireAuth, (req: AuthenticatedRequest, res) => {
  const lessonId = String(req.params.lessonId || '');
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(lessonId)) {
    res.status(400).json({ error: 'Invalid lesson ID.' });
    return;
  }
  const uid = req.session!.sub;
  const all = readStoredLessons();
  const idx = all.findIndex((l) => l.id === lessonId && l.ownerId === uid);
  if (idx === -1) {
    res.status(404).json({ error: 'Lesson not found.' });
    return;
  }
  all.splice(idx, 1);
  writeStoredLessons(all);
  res.json({ ok: true });
});

app.post(
  '/api/lessons/:lessonId/assignment/regenerate',
  requireAuth,
  async (req: AuthenticatedRequest, res) => {
    if (!process.env.GEMINI_API_KEY) {
      res.status(503).json({
        error: 'Gemini API key is not configured on the server.',
      });
      return;
    }
    const lessonId = String(req.params.lessonId || '');
    const uid = req.session!.sub;
    const all = readStoredLessons();
    const idx = all.findIndex((l) => l.id === lessonId && l.ownerId === uid);
    if (idx === -1) {
      res.status(404).json({ error: 'Lesson not found.' });
      return;
    }
    const lesson = all[idx];
    const videoQuizTexts = [
      ...(lesson.questions?.easy || []),
      ...(lesson.questions?.intermediate || []),
      ...(lesson.questions?.advanced || []),
      ...(lesson.questions?.challenge || []),
    ]
      .map((q: any) => String(q?.question || '').trim())
      .filter(Boolean);

    try {
      const prompt = [
        `Create a brand-new standalone assignment document (with separate Question Paper and Answer Key data) for:`,
        `Chapter Title: ${lesson.title}`,
        `Subject: ${lesson.subject}`,
        `Main Topic: ${lesson.mainTopic}`,
        `Target Grades: ${lesson.target_grades?.join(', ') || lesson.grade_type}`,
        `Subtopics: ${(lesson.subtopics || []).join('; ')}`,
        `Learning Objectives: ${(lesson.learningObjectives || []).join('; ')}`,
        '',
        'CRITICAL: DO NOT repeat, reuse, or paraphrase ANY of the following in-video quiz questions:',
        ...videoQuizTexts.map((q, i) => `${i + 1}. ${q}`),
        '',
        'Generate:',
        '- chapterHeading: clear chapter title',
        '- subtitle: subject and class subtitle',
        '- mcqs: 6 fresh multiple-choice questions (4 options each, exact correctAnswer, short explanation)',
        '- fillInTheBlanks: 5 fresh fill-in-the-blank sentences using "________" for the missing term, with answer and hint',
        '- shortAnswers: 4 fresh short/analytical answer questions with complete modelAnswer and marks (2 to 5)',
      ].join('\n');

      const interaction = await createTextInteractionWithFallback({
        system_instruction:
          'You are a senior Indian K-12 examiner for NATTON SkillX Junior. Build a balanced, printable assignment strictly excluding every question asked inside the lesson video.',
        input: prompt,
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: AssignmentDocSchema,
        },
      });

      const rawText = interaction.output_text?.trim();
      if (!rawText) {
        res.status(502).json({ error: 'Received an empty assignment response.' });
        return;
      }
      const doc = JSON.parse(rawText);
      const mcqs = Array.isArray(doc.mcqs) ? doc.mcqs.slice(0, 10) : [];
      const fillInTheBlanks = Array.isArray(doc.fillInTheBlanks)
        ? doc.fillInTheBlanks.slice(0, 10)
        : [];
      const shortAnswers = Array.isArray(doc.shortAnswers)
        ? doc.shortAnswers.slice(0, 8)
        : [];
      const totalMarks =
        mcqs.length +
        fillInTheBlanks.length +
        shortAnswers.reduce((s: number, q: any) => s + (Number(q.marks) || 3), 0);

      all[idx] = {
        ...lesson,
        assignmentDocument: {
          chapterHeading: String(doc.chapterHeading || `Chapter: ${lesson.title}`),
          subtitle: String(
            doc.subtitle || `${lesson.subject} · Independent Practice Assignment`,
          ),
          totalMarks,
          estimatedMinutes: Math.min(90, Math.max(15, Number(doc.estimatedMinutes) || 30)),
          instructions: Array.isArray(doc.instructions)
            ? doc.instructions.map(String).slice(0, 6)
            : [
                'Read the chapter heading carefully before answering.',
                'All questions here are separate from the questions in the video.',
                'Answer Sections A, B, and C neatly.',
              ],
          mcqs,
          fillInTheBlanks,
          shortAnswers,
          excludesVideoQuestions: true,
        },
        updatedAt: Date.now(),
      };
      writeStoredLessons(all);
      res.json({ lesson: all[idx] });
    } catch (err: any) {
      const summary = formatGeminiErrorSummary(err);
      console.warn('Assignment regeneration error:', summary.status, summary.message);
      res.status(summary.status >= 400 && summary.status < 600 ? summary.status : 500).json({
        error: summary.friendly || 'Unable to regenerate separate assignment document.',
      });
    }
  },
);

// ---------- Gemini TTS Voiceover + Exact Lip-Sync Envelope ----------

const audioAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: 'v1beta',
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const SPEAKER_VOICE_MAP: Record<
  'Chiku' | 'Anaya' | 'Ajji',
  { voice: string; style: string }
> = {
  Chiku: {
    voice: 'Puck',
    style:
      'Friendly, cheerful, energetic robot teacher speaking clearly and warmly to school students',
  },
  Anaya: {
    voice: 'Kore',
    style:
      'Bright, curious, enthusiastic Indian schoolgirl speaking clearly and naturally to classmates',
  },
  Ajji: {
    voice: 'Zephyr',
    style:
      'Warm, gentle, wise grandmother sharing a clear and affectionate classroom story',
  },
};

interface CachedTtsEntry {
  audioBase64: string;
  mimeType: 'audio/wav';
  durationSeconds: number;
  envelope: number[];
  mouthStates: number[];
  fps: number;
  source?: 'gemini' | 'standard';
}

const ttsCache = new Map<string, CachedTtsEntry>();
const MAX_TTS_CACHE = 60;
const TTS_CACHE_DIR = path.resolve(DATA_DIR, 'tts-cache');
let ttsRateLimitedUntil = 0;

function readDiskTtsCache(cacheKey: string): CachedTtsEntry | null {
  try {
    const file = path.join(TTS_CACHE_DIR, `${cacheKey}.json`);
    if (!fs.existsSync(file)) return null;
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (parsed?.audioBase64 && Array.isArray(parsed?.envelope)) {
      return parsed as CachedTtsEntry;
    }
    return null;
  } catch {
    return null;
  }
}

function writeDiskTtsCache(cacheKey: string, entry: CachedTtsEntry) {
  try {
    if (!fs.existsSync(TTS_CACHE_DIR)) {
      fs.mkdirSync(TTS_CACHE_DIR, { recursive: true });
    }
    const file = path.join(TTS_CACHE_DIR, `${cacheKey}.json`);
    fs.writeFileSync(file, JSON.stringify(entry), { mode: 0o600 });
  } catch {
    // non-fatal disk cache write failure
  }
}

function parseRetrySecondsFromError(err: any): number {
  const msg = String(err?.message || '');
  const hmMatch = msg.match(/retry in\s*(?:(\d+)h)?\s*(?:(\d+)m)?\s*(?:(\d+)s)?/i);
  if (hmMatch && (hmMatch[1] || hmMatch[2] || hmMatch[3])) {
    const h = Number(hmMatch[1] || 0);
    const m = Number(hmMatch[2] || 0);
    const s = Number(hmMatch[3] || 0);
    const total = h * 3600 + m * 60 + s;
    if (total > 0) return Math.min(total, 6 * 3600);
  }
  return 60 * 15; // default 15-minute cooldown after 429
}

function extractWavMetaAndEnvelope(
  wavBuf: Buffer,
  fps = 12,
): { durationSeconds: number; envelope: number[]; mouthStates: number[] } {
  let sampleRate = 24000;
  let numChannels = 1;
  let bitsPerSample = 16;
  let dataOffset = 44;
  let dataLength = Math.max(0, wavBuf.length - 44);

  // Parse RIFF WAV chunks safely
  if (
    wavBuf.length > 44 &&
    wavBuf.toString('ascii', 0, 4) === 'RIFF' &&
    wavBuf.toString('ascii', 8, 12) === 'WAVE'
  ) {
    let offset = 12;
    while (offset + 8 <= wavBuf.length) {
      const chunkId = wavBuf.toString('ascii', offset, offset + 4);
      const chunkSize = wavBuf.readUInt32LE(offset + 4);
      if (chunkId === 'fmt ' && offset + 24 <= wavBuf.length) {
        numChannels = wavBuf.readUInt16LE(offset + 10) || 1;
        sampleRate = wavBuf.readUInt32LE(offset + 12) || 24000;
        bitsPerSample = wavBuf.readUInt16LE(offset + 22) || 16;
      } else if (chunkId === 'data') {
        dataOffset = offset + 8;
        dataLength = Math.min(chunkSize, wavBuf.length - dataOffset);
        break;
      }
      offset += 8 + chunkSize + (chunkSize % 2);
    }
  }

  const bytesPerSample = Math.max(1, bitsPerSample / 8);
  const frameStepBytes = Math.max(bytesPerSample, numChannels * bytesPerSample);
  const totalSamples = Math.floor(dataLength / frameStepBytes);
  const durationSeconds = totalSamples / Math.max(1, sampleRate);
  const samplesPerVideoFrame = Math.max(1, Math.floor(sampleRate / fps));
  const totalFrames = Math.max(1, Math.ceil(totalSamples / samplesPerVideoFrame));

  const rawRms: number[] = [];
  let maxRms = 0.001;

  for (let f = 0; f < totalFrames; f++) {
    const startSample = f * samplesPerVideoFrame;
    const endSample = Math.min(totalSamples, startSample + samplesPerVideoFrame);
    let sumSq = 0;
    let count = 0;

    for (let s = startSample; s < endSample; s++) {
      const pos = dataOffset + s * frameStepBytes;
      if (pos + 1 >= wavBuf.length) break;
      const val =
        bitsPerSample === 16 ? wavBuf.readInt16LE(pos) / 32768 : (wavBuf.readUInt8(pos) - 128) / 128;
      sumSq += val * val;
      count++;
    }
    const rms = count > 0 ? Math.sqrt(sumSq / count) : 0;
    rawRms.push(rms);
    if (rms > maxRms) maxRms = rms;
  }

  // Smooth slightly & normalize to 0..1 using 95th percentile headroom so natural speech moves clearly
  const sorted = [...rawRms].sort((a, b) => a - b);
  const p95 = sorted[Math.floor(sorted.length * 0.95)] || maxRms;
  const normBase = Math.max(0.02, p95 * 0.92);

  const envelope: number[] = rawRms.map((val, i) => {
    const prev = rawRms[Math.max(0, i - 1)];
    const next = rawRms[Math.min(rawRms.length - 1, i + 1)];
    const smoothed = val * 0.6 + prev * 0.2 + next * 0.2;
    return Number(Math.min(1, smoothed / normBase).toFixed(3));
  });

  // Map normalized energy to 4 expressive viseme states:
  // 0 = closed, 1 = small open, 2 = wide open, 3 = rounded "O"
  const mouthStates: number[] = envelope.map((amp, i) => {
    if (amp < 0.14) return 0;
    if (amp < 0.42) return 1;
    if (amp > 0.72) return 2;
    return i % 5 === 0 ? 3 : 2;
  });

  return {
    durationSeconds: Number(durationSeconds.toFixed(3)),
    envelope,
    mouthStates,
  };
}

const STANDARD_VOICE_TUNING: Record<
  'Chiku' | 'Anaya' | 'Ajji',
  { tl: string; pitch: number; tempo: number }
> = {
  Chiku: { tl: 'en-US', pitch: 1.02, tempo: 0.98 },
  Anaya: { tl: 'en-IN', pitch: 1.03, tempo: 0.97 },
  Ajji: { tl: 'en-GB', pitch: 0.96, tempo: 0.93 },
};

function normalizeSpeechText(input: string): string {
  return input
    .replace(/_{3,}/g, ' blank ')
    .replace(/→/g, ' to ')
    .replace(/←/g, ' from ')
    .replace(/–|—/g, ', ')
    .replace(/&/g, ' and ')
    .replace(/CO₂|CO2/g, 'carbon dioxide')
    .replace(/O₂/g, 'oxygen')
    .replace(/H₂O/g, 'water')
    .replace(/\b4\s*[-,]\s*9\b/g, '4 to 9')
    .replace(/\b4\s*[-,]\s*5\b/g, '4 to 5')
    .replace(/\b6\s*[-,]\s*7\b/g, '6 to 7')
    .replace(/\b8\s*[-,]\s*9\b/g, '8 to 9')
    .replace(/\bPPTX\b/g, 'PowerPoint')
    .replace(/\bPDFs?\b/g, (m) => (m.endsWith('s') ? 'P D F files' : 'P D F'))
    .replace(/\bFAQs?\b/g, (m) => (m.endsWith('s') ? 'F A Qs' : 'F A Q'))
    .replace(/\bHTTPS\b/g, 'H T T P S')
    .replace(/\bURL\b/g, 'web address')
    .replace(/\bMCQs?\b/g, 'multiple choice questions')
    .replace(/\bQ&A\b/gi, 'questions and answers')
    .replace(/[`*_#\[\]<>|]/g, ' ')
    .replace(/\s*\|\s*/g, ', ')
    .replace(/\s*\/\s*/g, ' or ')
    .replace(/\s*:\s*/g, ': ')
    .replace(/\s+/g, ' ')
    .trim();
}

function splitSpeechChunks(input: string, maxLen = 165): string[] {
  const cleaned = normalizeSpeechText(input);
  if (!cleaned) return [];
  if (cleaned.length <= maxLen) return [cleaned];

  const sentences = cleaned.split(/(?<=[.!?।;:])\s+/);
  const chunks: string[] = [];
  let current = '';

  for (const sentence of sentences) {
    if ((current ? `${current} ${sentence}` : sentence).length <= maxLen) {
      current = current ? `${current} ${sentence}` : sentence;
    } else {
      if (current) chunks.push(current);
      if (sentence.length <= maxLen) {
        current = sentence;
      } else {
        const words = sentence.split(/\s+/);
        current = '';
        for (const w of words) {
          if ((current ? `${current} ${w}` : w).length <= maxLen) {
            current = current ? `${current} ${w}` : w;
          } else {
            if (current) chunks.push(current);
            current = w.slice(0, maxLen);
          }
        }
      }
    }
  }
  if (current) chunks.push(current);
  return chunks.slice(0, 10);
}

async function synthesizeStandardVoiceWav(
  speaker: 'Chiku' | 'Anaya' | 'Ajji',
  text: string,
): Promise<CachedTtsEntry> {
  const tuning = STANDARD_VOICE_TUNING[speaker];
  const chunks = splitSpeechChunks(text, 165);
  if (chunks.length === 0) {
    throw new Error('No dialogue text to synthesize.');
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'skillx-tts-'));
  try {
    const mp3Files: string[] = [];
    for (let i = 0; i < chunks.length; i++) {
      const q = encodeURIComponent(chunks[i]);
      const url = `https://translate.google.com/translate_tts?ie=UTF-8&tl=${tuning.tl}&client=tw-ob&q=${q}`;
      const resp = await fetch(url, {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        },
        signal: AbortSignal.timeout(9000),
      });
      if (!resp.ok) {
        throw new Error(`Standard voice chunk failed (HTTP ${resp.status}).`);
      }
      const buf = Buffer.from(await resp.arrayBuffer());
      if (buf.length < 512) {
        throw new Error('Standard voice returned empty audio.');
      }
      const mp3Path = path.join(tmpDir, `chunk_${i}.mp3`);
      fs.writeFileSync(mp3Path, buf);
      mp3Files.push(mp3Path);
    }

    const outWavPath = path.join(tmpDir, 'combined.wav');
    const atempo = Math.max(0.5, Math.min(2.0, tuning.tempo / tuning.pitch)).toFixed(3);
    const toneAndMaster = [
      `asetrate=24000*${tuning.pitch.toFixed(3)}`,
      'aresample=24000',
      `atempo=${atempo}`,
      'highpass=f=80',
      'lowpass=f=7600',
      'acompressor=threshold=-20dB:ratio=2.5:attack=15:release=180',
      'loudnorm=I=-16:TP=-1.5:LRA=11',
    ].join(',');

    if (mp3Files.length === 1) {
      await execFileAsync(
        'ffmpeg',
        ['-y', '-i', mp3Files[0], '-af', toneAndMaster, '-ac', '1', '-ar', '24000', '-f', 'wav', outWavPath],
        { timeout: 18000 },
      );
    } else {
      // Pad each sentence chunk with a gentle 280ms natural breath pause before concatenating
      const inputs: string[] = [];
      const chainParts: string[] = [];
      const concatRefs: string[] = [];
      mp3Files.forEach((f, idx) => {
        inputs.push('-i', f);
        const padSuffix = idx < mp3Files.length - 1 ? ',apad=pad_dur=0.28' : '';
        chainParts.push(`[${idx}:a]aresample=24000,aformat=sample_fmts=fltp:channel_layouts=mono${padSuffix}[a${idx}]`);
        concatRefs.push(`[a${idx}]`);
      });
      const filterComplex = `${chainParts.join(';')};${concatRefs.join('')}concat=n=${mp3Files.length}:v=0:a=1,${toneAndMaster}[out]`;

      await execFileAsync(
        'ffmpeg',
        [
          '-y',
          ...inputs,
          '-filter_complex',
          filterComplex,
          '-map',
          '[out]',
          '-ac',
          '1',
          '-ar',
          '24000',
          '-f',
          'wav',
          outWavPath,
        ],
        { timeout: 25000 },
      );
    }

    const wavBuffer = fs.readFileSync(outWavPath);
    const fps = 12;
    const { durationSeconds, envelope, mouthStates } = extractWavMetaAndEnvelope(
      wavBuffer,
      fps,
    );

    return {
      audioBase64: wavBuffer.toString('base64'),
      mimeType: 'audio/wav',
      durationSeconds,
      envelope,
      mouthStates,
      fps,
      source: 'standard',
    };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

const TtsRequestSchema = z.object({
  speaker: z.enum(['Chiku', 'Anaya', 'Ajji']).default('Chiku'),
  text: z.string().trim().min(1).max(1200),
});

function setMemTtsCache(cacheKey: string, entry: CachedTtsEntry) {
  if (ttsCache.size >= MAX_TTS_CACHE) {
    const oldestKey = ttsCache.keys().next().value;
    if (oldestKey) ttsCache.delete(oldestKey);
  }
  ttsCache.set(cacheKey, entry);
}

app.post('/api/videos/tts', async (req, res) => {
  const parsed = TtsRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Invalid voiceover request.' });
    return;
  }

  const { speaker, text } = parsed.data;
  const cacheKey = crypto
    .createHash('sha256')
    .update(`${speaker}::${text}`)
    .digest('hex');

  // 1) Serve cached studio Gemini WAV immediately if available
  const memHit = ttsCache.get(cacheKey);
  if (memHit && (memHit.source === 'gemini' || Date.now() < ttsRateLimitedUntil || !process.env.GEMINI_API_KEY)) {
    res.json(memHit);
    return;
  }

  const diskHit = readDiskTtsCache(cacheKey);
  if (diskHit && (diskHit.source === 'gemini' || Date.now() < ttsRateLimitedUntil || !process.env.GEMINI_API_KEY)) {
    setMemTtsCache(cacheKey, diskHit);
    res.json(diskHit);
    return;
  }

  // 2) Try Gemini 3.8 TTS studio voice when key is set and NOT in 429 cooldown
  if (process.env.GEMINI_API_KEY && Date.now() >= ttsRateLimitedUntil) {
    const profile = SPEAKER_VOICE_MAP[speaker];
    try {
      const interaction = await audioAi.interactions.create({
        model: 'gemini-3.8-flash-lite-tts',
        input: [
          {
            type: 'text',
            text,
            annotations: [
              {
                type: 'speech_metadata',
                style: profile.style,
              },
            ],
          },
        ],
        response_format: { type: 'audio' },
        generation_config: {
          speech_config: [
            {
              language: 'en-US',
              voice: profile.voice,
            },
          ],
        },
        store: false,
      });

      const audio = interaction.output_audio;
      if (audio?.data) {
        const wavBuffer = Buffer.from(audio.data, 'base64');
        const fps = 12;
        const { durationSeconds, envelope, mouthStates } = extractWavMetaAndEnvelope(
          wavBuffer,
          fps,
        );
        const entry: CachedTtsEntry = {
          audioBase64: audio.data,
          mimeType: 'audio/wav',
          durationSeconds,
          envelope,
          mouthStates,
          fps,
          source: 'gemini',
        };
        setMemTtsCache(cacheKey, entry);
        writeDiskTtsCache(cacheKey, entry);
        res.json(entry);
        return;
      }
    } catch (err: any) {
      const summary = formatGeminiErrorSummary(err);
      if (summary.status === 429) {
        const retryAfterSeconds = parseRetrySecondsFromError(err);
        ttsRateLimitedUntil = Date.now() + retryAfterSeconds * 1000;
        console.warn(
          `Gemini TTS quota reached (429). Cooldown ${retryAfterSeconds}s — switching seamlessly to standard WAV voiceover.`,
        );
      } else {
        console.warn('Gemini TTS unavailable, using standard WAV fallback:', summary.message);
      }
    }
  }

  // 3) Serve cached standard WAV if we already synthesized it earlier
  if (memHit) {
    res.json(memHit);
    return;
  }
  if (diskHit) {
    setMemTtsCache(cacheKey, diskHit);
    res.json(diskHit);
    return;
  }

  // 4) Generate real audible 24kHz mono WAV fallback (works in ALL browsers, iframes & MP4 exports!)
  try {
    const standardEntry = await synthesizeStandardVoiceWav(speaker, text);
    setMemTtsCache(cacheKey, standardEntry);
    writeDiskTtsCache(cacheKey, standardEntry);
    res.json(standardEntry);
  } catch (fallbackErr: any) {
    console.error('Standard WAV fallback failed:', fallbackErr?.message || fallbackErr);
    res.status(502).json({
      code: 'RATE_LIMITED',
      error: 'Voiceover service is temporarily busy. Using built-in device speech.',
    });
  }
});

// ---------- MP4 Video Export via FFmpeg (H.264 + AAC + Lip-Sync) ----------

const imageDataUrlSchema = z
  .string()
  .min(64)
  .max(4_500_000)
  .regex(/^data:image\/(png|jpeg|jpg);base64,[A-Za-z0-9+/=]+$/);

const ExportMp4Schema = z.object({
  title: z.string().trim().min(1).max(160),
  slides: z
    .array(
      z.object({
        imageBase64: imageDataUrlSchema.optional(),
        visemeFrames: z.array(imageDataUrlSchema).length(4).optional(),
        audioBase64: z.string().min(64).max(12_000_000).optional(),
        mouthStates: z.array(z.number().int().min(0).max(3)).max(2400).optional(),
        fps: z.number().int().min(6).max(24).optional(),
        durationSeconds: z.number().min(1).max(120),
      }),
    )
    .min(1)
    .max(32),
});

function sanitizeFilename(title: string): string {
  return (
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 64) || 'skillx-lesson'
  );
}

function writeValidatedImage(dataUrl: string, destBase: string): string | null {
  const match = dataUrl.match(/^data:image\/(png|jpeg|jpg);base64,(.+)$/);
  if (!match) return null;
  const isJpeg = match[1] === 'jpeg' || match[1] === 'jpg';
  const buf = Buffer.from(match[2], 'base64');
  if (buf.length < 16) return null;
  if (isJpeg) {
    if (buf[0] !== 0xff || buf[1] !== 0xd8 || buf[2] !== 0xff) return null;
    const outPath = `${destBase}.jpg`;
    fs.writeFileSync(outPath, buf);
    return outPath;
  }
  if (buf[0] !== 0x89 || buf[1] !== 0x50 || buf[2] !== 0x4e || buf[3] !== 0x47) {
    return null;
  }
  const outPath = `${destBase}.png`;
  fs.writeFileSync(outPath, buf);
  return outPath;
}

function writeValidatedWav(rawBase64: string, destPath: string): boolean {
  const clean = rawBase64.replace(/^data:audio\/(wav|x-wav);base64,/, '');
  const buf = Buffer.from(clean, 'base64');
  if (buf.length < 44 || buf.toString('ascii', 0, 4) !== 'RIFF') {
    return false;
  }
  fs.writeFileSync(destPath, buf);
  return true;
}

app.post('/api/videos/export-mp4', async (req, res) => {
  const parsed = ExportMp4Schema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: 'Invalid video export request.',
    });
    return;
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'skillx-mp4-'));
  try {
    const segmentPaths: string[] = [];

    for (let i = 0; i < parsed.data.slides.length; i++) {
      const slide = parsed.data.slides[i];
      const segPath = path.join(tmpDir, `seg_${String(i).padStart(3, '0')}.mp4`);
      const hasAudio = Boolean(slide.audioBase64);
      const wavPath = path.join(tmpDir, `aud_${String(i).padStart(3, '0')}.wav`);

      if (hasAudio) {
        if (!writeValidatedWav(slide.audioBase64!, wavPath)) {
          res.status(400).json({ error: `Slide ${i + 1} audio is not a valid WAV file.` });
          return;
        }
      }

      if (slide.visemeFrames && slide.visemeFrames.length === 4) {
        const frameFiles: string[] = [];
        for (let v = 0; v < 4; v++) {
          const vp = writeValidatedImage(
            slide.visemeFrames[v],
            path.join(tmpDir, `s${i}_v${v}`),
          );
          if (!vp) {
            res.status(400).json({ error: `Slide ${i + 1} frame ${v} is invalid.` });
            return;
          }
          frameFiles.push(vp);
        }

        const fps = slide.fps || 12;
        const frameDur = 1 / fps;
        const states =
          slide.mouthStates && slide.mouthStates.length > 0
            ? slide.mouthStates
            : Array.from(
                { length: Math.max(12, Math.ceil(slide.durationSeconds * fps)) },
                () => 0,
              );

        const concatLines: string[] = [];
        let runState = states[0];
        let runCount = 1;
        for (let f = 1; f < states.length; f++) {
          if (states[f] === runState) {
            runCount++;
          } else {
            const p = frameFiles[runState] || frameFiles[0];
            concatLines.push(`file '${p.replace(/'/g, "'\\''")}'`);
            concatLines.push(`duration ${(runCount * frameDur).toFixed(4)}`);
            runState = states[f];
            runCount = 1;
          }
        }
        const finalFile = frameFiles[runState] || frameFiles[0];
        concatLines.push(`file '${finalFile.replace(/'/g, "'\\''")}'`);
        concatLines.push(`duration ${(runCount * frameDur).toFixed(4)}`);
        concatLines.push(`file '${frameFiles[0].replace(/'/g, "'\\''")}'`);

        const listPath = path.join(tmpDir, `s${i}_frames.txt`);
        fs.writeFileSync(listPath, concatLines.join('\n'), 'utf8');

        const ffmpegArgs = hasAudio
          ? [
              '-y',
              '-f', 'concat', '-safe', '0', '-i', listPath,
              '-i', wavPath,
              '-vf', 'scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2,format=yuv420p',
              '-r', '24',
              '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23',
              '-c:a', 'aac', '-b:a', '128k', '-ar', '24000', '-ac', '1',
              '-shortest',
              segPath,
            ]
          : [
              '-y',
              '-f', 'concat', '-safe', '0', '-i', listPath,
              '-f', 'lavfi', '-i', 'anullsrc=channel_layout=mono:sample_rate=24000',
              '-vf', 'scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2,format=yuv420p',
              '-r', '24',
              '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23',
              '-c:a', 'aac', '-b:a', '128k', '-ar', '24000', '-ac', '1',
              '-t', slide.durationSeconds.toFixed(2),
              segPath,
            ];

        await execFileAsync('ffmpeg', ffmpegArgs, {
          timeout: 120_000,
          maxBuffer: 4 * 1024 * 1024,
        });
      } else if (slide.imageBase64) {
        const framePath = writeValidatedImage(
          slide.imageBase64,
          path.join(tmpDir, `frame_${String(i).padStart(3, '0')}`),
        );
        if (!framePath) {
          res.status(400).json({ error: `Slide ${i + 1} is not a valid image.` });
          return;
        }

        const ffmpegArgs = hasAudio
          ? [
              '-y',
              '-loop', '1', '-i', framePath,
              '-i', wavPath,
              '-vf', 'scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2,format=yuv420p',
              '-r', '24',
              '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23',
              '-c:a', 'aac', '-b:a', '128k', '-ar', '24000', '-ac', '1',
              '-shortest',
              segPath,
            ]
          : [
              '-y',
              '-loop', '1', '-i', framePath,
              '-f', 'lavfi', '-i', 'anullsrc=channel_layout=mono:sample_rate=24000',
              '-vf', 'scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2,format=yuv420p',
              '-r', '24',
              '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23',
              '-c:a', 'aac', '-b:a', '128k', '-ar', '24000', '-ac', '1',
              '-t', slide.durationSeconds.toFixed(2),
              segPath,
            ];

        await execFileAsync('ffmpeg', ffmpegArgs, {
          timeout: 120_000,
          maxBuffer: 4 * 1024 * 1024,
        });
      } else {
        res.status(400).json({ error: `Slide ${i + 1} is missing image data.` });
        return;
      }

      segmentPaths.push(segPath);
    }

    const segListPath = path.join(tmpDir, 'segments.txt');
    const segListContent = segmentPaths
      .map((p) => `file '${p.replace(/'/g, "'\\''")}'`)
      .join('\n');
    fs.writeFileSync(segListPath, segListContent, 'utf8');

    const outPath = path.join(tmpDir, 'final.mp4');
    await execFileAsync(
      'ffmpeg',
      [
        '-y',
        '-f', 'concat', '-safe', '0', '-i', segListPath,
        '-c', 'copy',
        '-movflags', '+faststart',
        outPath,
      ],
      { timeout: 120_000, maxBuffer: 4 * 1024 * 1024 },
    );

    const mp4Buffer = fs.readFileSync(outPath);
    const filename = `${sanitizeFilename(parsed.data.title)}.mp4`;
    res.setHeader('Content-Type', 'video/mp4');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Content-Length', String(mp4Buffer.length));
    res.send(mp4Buffer);
  } catch (err: any) {
    console.error('FFmpeg MP4 export error:', err);
    res.status(500).json({
      error: 'Unable to encode MP4 video with voiceover on the server. Please try again.',
    });
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

// ---------- Gemini Lesson Generator ----------

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

const TEXT_MODEL_FALLBACK_CHAIN = [
  'gemini-helium',
  'gemini-3.5-flash-lite',
  'gemini-4-hydrogen',
] as const;

function formatGeminiErrorSummary(err: any): {
  status: number;
  message: string;
  friendly: string;
} {
  const nestedStatus =
    Number(err?.status) ||
    Number(err?.statusCode) ||
    Number(err?.data$?.httpMeta?.response?.status) ||
    Number(err?.data$?.error?.code) ||
    0;
  const rawMsg =
    typeof err?.data$?.error?.message === 'string' && err.data$.error.message
      ? err.data$.error.message
      : typeof err?.message === 'string' && err.message
        ? err.message
        : 'AI service request failed.';
  const inferredStatus =
    nestedStatus ||
    (rawMsg.includes('503') ? 503 : rawMsg.includes('429') ? 429 : rawMsg.includes('401') ? 401 : rawMsg.includes('403') ? 403 : 500);

  const friendly =
    inferredStatus === 403 || inferredStatus === 401
      ? 'API key was rejected. Please verify GEMINI_API_KEY in Settings > Secrets.'
      : inferredStatus === 429
        ? 'Rate limit or quota reached while generating the lesson. Please wait a moment and try again.'
        : inferredStatus === 503
          ? 'The lesson generator is temporarily busy due to high demand. Please try again in a few seconds.'
          : rawMsg.slice(0, 220);

  return {
    status: inferredStatus,
    message: rawMsg.slice(0, 260),
    friendly,
  };
}

async function createTextInteractionWithFallback(params: {
  system_instruction: string;
  input: string;
  store: boolean;
  response_format: {
    type: 'text';
    mime_type: 'application/json';
    schema: Record<string, any>;
  };
}) {
  let lastErr: any = null;
  for (let i = 0; i < TEXT_MODEL_FALLBACK_CHAIN.length; i++) {
    const model = TEXT_MODEL_FALLBACK_CHAIN[i];
    try {
      return await ai.interactions.create({
        model,
        ...params,
      });
    } catch (err: any) {
      lastErr = err;
      const summary = formatGeminiErrorSummary(err);
      const retryable =
        summary.status === 503 ||
        summary.status === 429 ||
        summary.status === 500 ||
        summary.status === 502 ||
        summary.status === 504 ||
        summary.status === 404;
      if (!retryable || i === TEXT_MODEL_FALLBACK_CHAIN.length - 1) {
        throw err;
      }
      console.warn(
        `Model ${model} unavailable (${summary.status}) — switching to ${TEXT_MODEL_FALLBACK_CHAIN[i + 1]}`,
      );
      await new Promise((resolve) => setTimeout(resolve, 400));
    }
  }
  throw lastErr;
}

const COMBINED_ANNOUNCEMENT =
  'Today we are going to learn this topic step by step, from the basics to more advanced ideas.';

const GRADE_TARGETS: Record<string, string[]> = {
  CLASS_4: ['4'],
  CLASS_5: ['5'],
  CLASS_6: ['6'],
  CLASS_7: ['7'],
  CLASS_8: ['8'],
  CLASS_9: ['9'],
  CLASS_4_TO_9: ['4', '5', '6', '7', '8', '9'],
};

const GenerateLessonRequestSchema = z.object({
  grade_type: GradeTypeSchema,
  subject: z.string().trim().min(2).max(80),
  mainTopic: z.string().trim().min(2).max(160),
  subtopics: z.array(z.string().trim().min(1).max(160)).max(12).optional().default([]),
  learningObjectives: z.array(z.string().trim().min(1).max(200)).max(12).optional().default([]),
  difficultyLevel: z.enum([
    'Foundational',
    'Standard',
    'Enriched',
    'Progressive (4–9)',
  ]),
  examples: z.array(z.string().trim().min(1).max(200)).max(12).optional().default([]),
  mascotHost: z.enum(['Auto', 'Chiku', 'Anaya', 'Ajji', 'Ensemble']).default('Auto'),
  includedQuestionLevels: z
    .array(z.enum(['easy', 'intermediate', 'advanced', 'challenge']))
    .max(4)
    .optional()
    .default(['easy', 'intermediate', 'advanced', 'challenge']),
});

const QuestionItemSchema = {
  type: 'object',
  properties: {
    id: { type: 'string' },
    tier: { type: 'string', enum: ['easy', 'intermediate', 'advanced', 'challenge'] },
    gradeBand: { type: 'string' },
    question: { type: 'string' },
    options: { type: 'array', items: { type: 'string' } },
    correctAnswer: { type: 'string' },
    explanation: { type: 'string' },
  },
  required: ['id', 'tier', 'gradeBand', 'question', 'options', 'correctAnswer', 'explanation'],
};

const AssignmentDocSchema = {
  type: 'object',
  properties: {
    chapterHeading: { type: 'string' },
    subtitle: { type: 'string' },
    estimatedMinutes: { type: 'integer' },
    instructions: { type: 'array', items: { type: 'string' } },
    mcqs: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          gradeBand: { type: 'string' },
          question: { type: 'string' },
          options: { type: 'array', items: { type: 'string' } },
          correctAnswer: { type: 'string' },
          explanation: { type: 'string' },
        },
        required: ['id', 'gradeBand', 'question', 'options', 'correctAnswer', 'explanation'],
      },
    },
    fillInTheBlanks: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          gradeBand: { type: 'string' },
          prompt: { type: 'string' },
          answer: { type: 'string' },
          hint: { type: 'string' },
        },
        required: ['id', 'gradeBand', 'prompt', 'answer'],
      },
    },
    shortAnswers: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          gradeBand: { type: 'string' },
          question: { type: 'string' },
          modelAnswer: { type: 'string' },
          marks: { type: 'integer' },
        },
        required: ['id', 'gradeBand', 'question', 'modelAnswer', 'marks'],
      },
    },
  },
  required: [
    'chapterHeading',
    'subtitle',
    'estimatedMinutes',
    'instructions',
    'mcqs',
    'fillInTheBlanks',
    'shortAnswers',
  ],
};

const LessonResponseSchema = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    selectedActors: {
      type: 'array',
      items: { type: 'string', enum: ['Chiku', 'Anaya', 'Ajji'] },
    },
    actorSelectionReason: { type: 'string' },
    mascotIntro: { type: 'string' },
    subtopics: { type: 'array', items: { type: 'string' } },
    learningObjectives: { type: 'array', items: { type: 'string' } },
    examples: { type: 'array', items: { type: 'string' } },
    levels: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          levelNumber: { type: 'integer' },
          title: { type: 'string' },
          gradeBand: { type: 'string' },
          summary: { type: 'string' },
          vocabulary: { type: 'array', items: { type: 'string' } },
          analogy: { type: 'string' },
          keyPoints: { type: 'array', items: { type: 'string' } },
          activityPrompt: { type: 'string' },
        },
        required: [
          'levelNumber',
          'title',
          'gradeBand',
          'summary',
          'vocabulary',
          'analogy',
          'keyPoints',
          'activityPrompt',
        ],
      },
    },
    scenes: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          order: { type: 'integer' },
          partKey: {
            type: 'string',
            enum: ['intro', 'understand', 'explore', 'deeper', 'test', 'challenge', 'recap'],
          },
          partLabel: { type: 'string' },
          title: { type: 'string' },
          gradeBand: { type: 'string' },
          durationSeconds: { type: 'integer' },
          speaker: { type: 'string', enum: ['Chiku', 'Anaya', 'Ajji'] },
          emotion: {
            type: 'string',
            enum: [
              'happy',
              'excited',
              'pointing',
              'explaining',
              'thinking',
              'curious',
              'celebrating',
            ],
          },
          dialogue: { type: 'string' },
          boardHeading: { type: 'string' },
          boardBullets: { type: 'array', items: { type: 'string' } },
          visualCue: { type: 'string' },
          formulaOrDiagramHint: { type: 'string' },
          checkQuestions: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                id: { type: 'string' },
                type: { type: 'string', enum: ['mcq', 'fill_blank'] },
                question: { type: 'string' },
                options: { type: 'array', items: { type: 'string' } },
                answer: { type: 'string' },
                explanation: { type: 'string' },
              },
              required: ['id', 'type', 'question', 'answer'],
            },
          },
          liveDemo: {
            type: 'object',
            properties: {
              mode: { type: 'string', enum: ['google_search', 'tool_workspace'] },
              buildKind: {
                type: 'string',
                enum: ['video', 'music', 'diagram', 'slide', 'poster', 'writing', 'chat', 'model', 'poll'],
              },
              toolName: { type: 'string' },
              url: { type: 'string' },
              brandColor: { type: 'string' },
              searchQuery: { type: 'string' },
              resultTitle: { type: 'string' },
              resultSnippet: { type: 'string' },
              workspaceHeading: { type: 'string' },
              promptExample: { type: 'string' },
              steps: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    actionLabel: { type: 'string' },
                    inputText: { type: 'string' },
                    outputPreview: { type: 'string' },
                    highlightNote: { type: 'string' },
                  },
                  required: ['actionLabel', 'highlightNote'],
                },
              },
              sampleOutputLines: { type: 'array', items: { type: 'string' } },
              safetyTip: { type: 'string' },
            },
            required: ['mode', 'toolName', 'url', 'brandColor', 'workspaceHeading', 'steps', 'sampleOutputLines'],
          },
        },
        required: [
          'id',
          'order',
          'partKey',
          'partLabel',
          'title',
          'gradeBand',
          'durationSeconds',
          'speaker',
          'emotion',
          'dialogue',
          'boardHeading',
          'boardBullets',
          'visualCue',
        ],
      },
    },
    questions: {
      type: 'object',
      properties: {
        easy: { type: 'array', items: QuestionItemSchema },
        intermediate: { type: 'array', items: QuestionItemSchema },
        advanced: { type: 'array', items: QuestionItemSchema },
        challenge: { type: 'array', items: QuestionItemSchema },
      },
      required: ['easy', 'intermediate', 'advanced', 'challenge'],
    },
    assignment: {
      type: 'object',
      properties: {
        summary: { type: 'string' },
        tasks: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              gradeBand: { type: 'string' },
              title: { type: 'string' },
              instructions: { type: 'string' },
              estimatedMinutes: { type: 'integer' },
            },
            required: ['gradeBand', 'title', 'instructions', 'estimatedMinutes'],
          },
        },
      },
      required: ['summary', 'tasks'],
    },
    assignmentDocument: AssignmentDocSchema,
  },
  required: [
    'title',
    'selectedActors',
    'actorSelectionReason',
    'mascotIntro',
    'subtopics',
    'learningObjectives',
    'examples',
    'levels',
    'scenes',
    'questions',
    'assignment',
    'assignmentDocument',
  ],
};

function buildPedagogicalInstructions(input: z.infer<typeof GenerateLessonRequestSchema>) {
  const isCombined = input.grade_type === 'CLASS_4_TO_9';
  const gradeLabel = isCombined
    ? 'Class 4–9 – All Classes (Combined Multi-Level Mode)'
    : `Class ${input.grade_type.replace('CLASS_', '')}`;

  const baseCast = `Characters in NATTON SkillX Junior classroom:
- Chiku: Friendly, curious teal robot mascot on a wheel. Great at breaking down concepts step-by-step and leading quizzes.
- Anaya: Cheerful, observant schoolgirl with a purple backpack. Loves everyday examples, practical demos, and asking student questions.
- Ajji: Warm, wise grandmother in a maroon saree. Shares relatable Indian home/nature stories and timeless analogies.`;

  const hostPreference =
    input.mascotHost === 'Auto'
      ? `IMPORTANT ACTOR MATCHING: Do NOT include all three actors in every lesson! Choose ONLY the 1 or 2 actor(s) whose personality genuinely fits "${input.subject} — ${input.mainTopic}" for ${gradeLabel}:
  - Pick Chiku for technical, scientific, math logic, robotics, coding, physics, space, or formula-heavy lessons.
  - Pick Anaya for everyday classroom experiments, English grammar/reading, geography, civics, or practical demonstrations.
  - Pick Ajji for stories, history, Indian heritage, moral values, nature/garden observations, nutrition/kitchen analogies, or primary-grade tales.
  Return the chosen array in "selectedActors" (1–2 actors, NEVER all 3 unless genuinely essential) and explain briefly in "actorSelectionReason". EVERY scene's "speaker" MUST belong strictly to "selectedActors".`
      : input.mascotHost === 'Ensemble'
        ? 'Use all three speakers (Chiku, Anaya, and Ajji) thoughtfully across scenes and set "selectedActors" to ["Chiku", "Anaya", "Ajji"].'
        : `Feature ONLY ${input.mascotHost} across all scenes, set "selectedActors" to ["${input.mascotHost}"], and set every scene's "speaker" strictly to "${input.mascotHost}".`;

  const assignmentDocRule = `- "assignmentDocument" (CRITICAL — ADMIN SEPARATE DOCUMENT):
  Generate a completely standalone assignment sheet with:
  - "chapterHeading": "Chapter: <Lesson Title>"
  - "subtitle": subject and class level
  - "estimatedMinutes": 20 to 40
  - "instructions": 3 clear student directions
  - "mcqs": 5 fresh multiple-choice questions (6 for combined mode)
  - "fillInTheBlanks": 5 fresh fill-in-the-blank items using "________" for the blank
  - "shortAnswers": 4 fresh short/analytical answer questions with complete "modelAnswer" and "marks" (2–5)
  STRICT RULE: Every single question inside "assignmentDocument" MUST BE COMPLETELY DIFFERENT from all questions in "questions" (the in-video quiz). Do NOT repeat or paraphrase any in-video question.`;

  const inlineCheckRule = `- "checkQuestions" ON EVERY EXPLAINING SCENE (REQUIRED):
  For every topic/sub-topic explanation scene (partKey: "understand", "explore", or "deeper"), attach EXACTLY 2–3 inline quick-check questions in "checkQuestions":
  - Include at least 1 "mcq" (with 4 concise options and exact matching "answer") AND at least 1 "fill_blank" (using "________" for the missing term and exact "answer").
  - Keep every check strictly tied to the exact topic/sub-topic explained in THAT scene.`;

  const offlineBoardStructureRule = `- OFFLINE CLASSROOM BOARD + SUBTITLE SYNC (CRITICAL FOR BOTH ACADEMIC & AI TOOL LESSONS):
  Design every scene exactly like a warm teacher taking an offline class on a real blackboard:
  - Scene 1 (partKey: "intro"): The board MUST clearly show a simple "Definition: ..." bullet and 1–2 "Example: ..." bullets right at the start of the video so students understand the topic immediately.
  - Every sub-topic explanation scene (partKey: "understand", "explore", "deeper"):
    Structure "boardBullets" explicitly in this exact student-friendly teaching order:
    1. "Where used: <real-life place, app, or situation>"
    2. "Definition: <clear simple meaning matched to the grade>"
    3. "Example: <relatable everyday or live practical example>"
    4. "<key takeaway matching the spoken sentence>"
  - SUBTITLE–BOARD MIRROR RULE: Everything spoken in "dialogue" MUST reflect directly on the board ("boardBullets") in clear, simple student-friendly words. Never write jargon on the board that the mascot does not explain aloud in "dialogue".
  - Keep each "dialogue" warm, smooth, natural (2–4 complete spoken sentences) so subtitles match offline classroom teaching.`;

  const isPracticalToolTopic =
    /canva|chatgpt|notebooklm|gamma|suno|gemini|firefly|teachable machine|scratch|capcut|clipchamp|perplexity|grammarly|napkin|microlitre|curipod|kling|midjourney|copilot|claude|ai tool|artificial intelligence|website|google|app|software|coding|prompt|design tool|presentation|music generator|video editor/i.test(
      `${input.subject} ${input.mainTopic}`,
    );

  const liveDemoRule = isPracticalToolTopic
    ? `- "liveDemo" PRACTICAL LIVE IMPLEMENTATION (REQUIRED FOR AI TOOL / DIGITAL LESSONS):
  Because this lesson teaches a real digital/AI tool, include a realistic "liveDemo" object on scenes 2, 3, and 4:
  - Scene 2 (partKey: "understand"): Use mode: "google_search" to show students searching safely on Google for the official tool website (include "searchQuery", "url", "resultTitle", "resultSnippet", 3 clear "steps", "sampleOutputLines", and a student "safetyTip").
  - Scene 3 (partKey: "explore"): Use mode: "tool_workspace" showing step-by-step live usage inside the tool with a realistic beginner prompt/template ("promptExample"), 3–4 clickable actions in "steps", and 3–4 lines of realistic "sampleOutputLines".
  - Scene 4 (partKey: "deeper"): Use mode: "tool_workspace" showing an advanced Class 8–9 workflow, refinement prompt, or real project export example.`
    : '';

  if (isCombined) {
    return `You are an expert Indian K-12 curriculum designer for NATTON SkillX Junior.
Generate a genuine MULTI-LEVEL lesson for ${gradeLabel}.
CRITICAL: Do NOT write Class 9-level content for Class 4 students. Scaffold vocabulary, depth, analogies, visual cues, and assessments progressively across 3 tiers:
1. Level 1 – Basic Understanding (Classes 4–5): simple everyday language, warm stories, analogies, visual cues, basic recall.
2. Level 2 – Concept Understanding (Classes 6–7): core terminology, practical demonstrations, structured cause-and-effect.
3. Level 3 – Advanced Understanding (Classes 8–9): deeper mechanisms, technical terminology, real-world engineering/scientific applications, analytical reasoning and problem solving.

${baseCast}
${hostPreference}

EXACT REQUIRED STRUCTURE:
- "mascotIntro" MUST include this exact sentence verbatim: "${COMBINED_ANNOUNCEMENT}"
- "levels": EXACTLY 3 objects:
  1. levelNumber: 1, title: "Level 1 – Basic Understanding", gradeBand: "Classes 4–5"
  2. levelNumber: 2, title: "Level 2 – Concept Understanding", gradeBand: "Classes 6–7"
  3. levelNumber: 3, title: "Level 3 – Advanced Understanding", gradeBand: "Classes 8–9"
- "scenes": EXACTLY 6 ordered scenes following the combined video structure:
  - Scene 1 (partKey: "intro", partLabel: "Welcome"): Lead actor announces "${COMBINED_ANNOUNCEMENT}" and previews the journey.
  - Scene 2 (partKey: "understand", partLabel: "Part 1 – Let's Understand", gradeBand: "Classes 4–5"): Simple story/analogy explanation for younger students + 2–3 inline checkQuestions (MCQ + fill_blank).
  - Scene 3 (partKey: "explore", partLabel: "Part 2 – Let's Explore", gradeBand: "Classes 6–7"): Practical examples, terminology & classroom demo + 2–3 inline checkQuestions (MCQ + fill_blank).
  - Scene 4 (partKey: "deeper", partLabel: "Part 3 – Let's Go Deeper", gradeBand: "Classes 8–9"): Deeper concepts, formulas/mechanisms & real-world application + 2–3 inline checkQuestions (MCQ + fill_blank).
  - Scene 5 (partKey: "test", partLabel: "Part 4 – Let's Test What We Learned", gradeBand: "Classes 4–9"): Multi-tier quick quiz review across easy, intermediate, and advanced questions.
  - Scene 6 (partKey: "challenge", partLabel: "Part 5 – Challenge", gradeBand: "Higher-Order"): Reasoning and problem-solving challenge to spark discussion.
${offlineBoardStructureRule}
${inlineCheckRule}
${liveDemoRule}
- "questions": Differentiated in-video question bank with EXACT counts:
  - "easy": EXACTLY 5 multiple-choice questions for "Classes 4–5" (4 concise options each, exact matching correctAnswer).
  - "intermediate": EXACTLY 5 multiple-choice questions for "Classes 6–7".
  - "advanced": EXACTLY 5 multiple-choice questions for "Classes 8–9".
  - "challenge": EXACTLY 3 higher-order-thinking questions for "Higher-Order".
- "assignment": 3 differentiated tasks (one for Classes 4–5, one for Classes 6–7, one for Classes 8–9).
${assignmentDocRule}
- Provide clean, crisp classroom-ready prose. Keep each dialogue 2–4 engaging spoken sentences suitable for video voiceover. Keep chalkboard bullets short (<= 14 words each, 3–4 bullets per scene).`;
  }

  const gradeNum = Number(input.grade_type.replace('CLASS_', ''));
  const tierKey =
    gradeNum <= 5 ? 'easy' : gradeNum <= 7 ? 'intermediate' : 'advanced';
  const depthGuidance =
    gradeNum === 4
      ? 'Use very friendly, concrete Grade 4 words, relatable home/school analogies, story moments, and colorful observation cues. Avoid heavy jargon.'
      : gradeNum === 5
        ? 'Use clear Grade 5 vocabulary, gentle step-by-step explanations, everyday experiments, and visual comparisons.'
        : gradeNum === 6
          ? 'Introduce foundational subject terminology, neat diagrams, cause-and-effect relationships, and everyday practical examples.'
          : gradeNum === 7
            ? 'Build structured conceptual reasoning, accurate scientific/mathematical terms, real-life demonstrations, and comparison thinking.'
            : gradeNum === 8
              ? 'Use rigorous Grade 8 terminology, analytical reasoning, real-world systems/applications, and quantitative or structured examples.'
              : 'Use precise Grade 9 concepts, technical vocabulary, formal laws/equations where relevant, real-world engineering applications, and critical problem-solving.';

  return `You are an expert Indian K-12 curriculum designer for NATTON SkillX Junior.
Generate a SINGLE-GRADE, age-appropriate lesson strictly tailored to ${gradeLabel}.
IMPORTANT: Everything—vocabulary, explanation depth, examples, visual cues, mascot dialogue, questions, and assignment—must fit ${gradeLabel} only.
Pedagogical calibration: ${depthGuidance}

${baseCast}
${hostPreference}

EXACT REQUIRED STRUCTURE:
- "levels": EXACTLY 1 object describing ${gradeLabel} mastery (levelNumber: 1, gradeBand: "${gradeLabel}").
- "scenes": EXACTLY 5 ordered animated video scenes tailored to ${gradeLabel}:
  1. partKey: "intro", partLabel: "Welcome"
  2. partKey: "understand", partLabel: "Core Idea" (+ 2–3 inline checkQuestions: MCQ + fill_blank)
  3. partKey: "explore", partLabel: "Examples in Action" (+ 2–3 inline checkQuestions: MCQ + fill_blank)
  4. partKey: "test", partLabel: "Quick Check"
  5. partKey: "recap", partLabel: "Wrap-Up & Practice"
${inlineCheckRule}
${liveDemoRule}
${offlineBoardStructureRule}
- "questions": Put 5 well-crafted ${gradeLabel} multiple-choice questions inside "${tierKey}" (gradeBand: "${gradeLabel}") and 1 optional bonus challenge question in "challenge" (gradeBand: "${gradeLabel} Challenge"). Leave the other unused tiers as empty arrays [].
- "assignment": 2 age-appropriate tasks for ${gradeLabel}.
${assignmentDocRule}
- Keep each spoken dialogue 2–4 natural, lively sentences suitable for narration. Keep chalkboard bullets short (<= 14 words each, 3–4 bullets per scene).`;
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, hasGeminiKey: Boolean(process.env.GEMINI_API_KEY) });
});

app.post('/api/lessons/generate', async (req, res) => {
  if (!process.env.GEMINI_API_KEY) {
    res.status(503).json({
      error:
        'Gemini API key is not configured on the server. Add GEMINI_API_KEY in Settings > Secrets.',
    });
    return;
  }

  const parsed = GenerateLessonRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      error: 'Invalid lesson generation request.',
      details: parsed.error.flatten(),
    });
    return;
  }

  const input = parsed.data;
  const isCombined = input.grade_type === 'CLASS_4_TO_9';
  const target_grades = GRADE_TARGETS[input.grade_type];
  const gradeLabel = isCombined
    ? 'Class 4–9 – All Classes'
    : `Class ${input.grade_type.replace('CLASS_', '')}`;

  const promptText = [
    `Create a complete lesson package with these parameters:`,
    `- Class / Grade: ${gradeLabel} (grade_type: ${input.grade_type})`,
    `- Subject: ${input.subject}`,
    `- Main Topic: ${input.mainTopic}`,
    `- Difficulty Level: ${input.difficultyLevel}`,
    `- Mascot Host Preference: ${input.mascotHost}`,
    input.subtopics.length > 0
      ? `- Requested Subtopics: ${input.subtopics.join('; ')}`
      : `- Subtopics: Auto-design 4–5 well-ordered subtopics suitable for ${gradeLabel}.`,
    input.learningObjectives.length > 0
      ? `- Requested Learning Objectives: ${input.learningObjectives.join('; ')}`
      : `- Learning Objectives: Auto-design 3–5 clear, measurable objectives for ${gradeLabel}.`,
    input.examples.length > 0
      ? `- Requested Examples: ${input.examples.join('; ')}`
      : `- Examples: Provide relatable Indian classroom and everyday life examples calibrated to ${gradeLabel}.`,
  ].join('\n');

  try {
    const interaction = await createTextInteractionWithFallback({
      system_instruction: buildPedagogicalInstructions(input),
      input: promptText,
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: LessonResponseSchema,
      },
    });

    const rawText = interaction.output_text?.trim();
    if (!rawText) {
      res.status(502).json({
        error: 'The lesson generator returned an empty response. Please try again.',
      });
      return;
    }

    const generated = JSON.parse(rawText);

    let mascotIntro = String(generated.mascotIntro || '').trim();
    if (isCombined && !mascotIntro.includes(COMBINED_ANNOUNCEMENT)) {
      mascotIntro = `${COMBINED_ANNOUNCEMENT} ${mascotIntro}`.trim();
    }

    const rawScenes = Array.isArray(generated.scenes) ? generated.scenes : [];
    const normalizedScenes = rawScenes.map((scene: any, idx: number) => ({
      id: scene.id || `scene_${idx + 1}`,
      order: idx + 1,
      partKey: scene.partKey || 'understand',
      partLabel: scene.partLabel || `Part ${idx + 1}`,
      title: scene.title || `${input.mainTopic} — Scene ${idx + 1}`,
      gradeBand: scene.gradeBand || (isCombined ? 'Classes 4–9' : gradeLabel),
      durationSeconds: Math.min(180, Math.max(15, Number(scene.durationSeconds) || 35)),
      speaker: ['Chiku', 'Anaya', 'Ajji'].includes(scene.speaker) ? scene.speaker : 'Chiku',
      emotion: scene.emotion || 'happy',
      dialogue:
        isCombined && idx === 0 && !String(scene.dialogue || '').includes(COMBINED_ANNOUNCEMENT)
          ? `${COMBINED_ANNOUNCEMENT} ${String(scene.dialogue || '')}`.trim()
          : String(scene.dialogue || ''),
      boardHeading: String(scene.boardHeading || scene.title || input.mainTopic),
      boardBullets: Array.isArray(scene.boardBullets)
        ? scene.boardBullets.map(String).slice(0, 5)
        : [],
      visualCue: String(scene.visualCue || 'Illustrated chalkboard diagram'),
      formulaOrDiagramHint: scene.formulaOrDiagramHint
        ? String(scene.formulaOrDiagramHint)
        : '',
      checkQuestions: Array.isArray(scene.checkQuestions)
        ? scene.checkQuestions
            .slice(0, 3)
            .map((c: any, ci: number) => ({
              id: String(c?.id || `${scene.id || `scene_${idx + 1}`}_chk_${ci + 1}`),
              type: c?.type === 'fill_blank' ? 'fill_blank' : 'mcq',
              question: String(c?.question || ''),
              options: Array.isArray(c?.options)
                ? c.options.map(String).slice(0, 4)
                : undefined,
              answer: String(c?.answer || ''),
              explanation: c?.explanation ? String(c.explanation) : undefined,
            }))
            .filter((c: any) => c.question && c.answer)
        : [],
      liveDemo:
        scene.liveDemo &&
        typeof scene.liveDemo === 'object' &&
        scene.liveDemo.toolName &&
        Array.isArray(scene.liveDemo.steps) &&
        scene.liveDemo.steps.length > 0
          ? {
              mode:
                scene.liveDemo.mode === 'google_search'
                  ? 'google_search'
                  : 'tool_workspace',
              buildKind: [
                'video',
                'music',
                'diagram',
                'slide',
                'poster',
                'writing',
                'chat',
                'model',
                'poll',
              ].includes(String(scene.liveDemo.buildKind || ''))
                ? String(scene.liveDemo.buildKind)
                : undefined,
              toolName: String(scene.liveDemo.toolName).slice(0, 80),
              url: String(scene.liveDemo.url || 'https://www.google.com').slice(0, 200),
              brandColor: /^#[0-9a-fA-F]{6}$/.test(String(scene.liveDemo.brandColor || ''))
                ? String(scene.liveDemo.brandColor)
                : '#0B8A94',
              searchQuery: scene.liveDemo.searchQuery
                ? String(scene.liveDemo.searchQuery).slice(0, 140)
                : undefined,
              resultTitle: scene.liveDemo.resultTitle
                ? String(scene.liveDemo.resultTitle).slice(0, 140)
                : undefined,
              resultSnippet: scene.liveDemo.resultSnippet
                ? String(scene.liveDemo.resultSnippet).slice(0, 260)
                : undefined,
              workspaceHeading: String(
                scene.liveDemo.workspaceHeading || scene.title || input.mainTopic,
              ).slice(0, 140),
              promptExample: scene.liveDemo.promptExample
                ? String(scene.liveDemo.promptExample).slice(0, 320)
                : undefined,
              steps: scene.liveDemo.steps.slice(0, 5).map((st: any) => ({
                actionLabel: String(st?.actionLabel || 'Step').slice(0, 80),
                inputText: st?.inputText ? String(st.inputText).slice(0, 220) : undefined,
                outputPreview: st?.outputPreview
                  ? String(st.outputPreview).slice(0, 260)
                  : undefined,
                highlightNote: String(st?.highlightNote || '').slice(0, 180),
              })),
              sampleOutputLines: Array.isArray(scene.liveDemo.sampleOutputLines)
                ? scene.liveDemo.sampleOutputLines.map(String).slice(0, 6)
                : [],
              safetyTip: scene.liveDemo.safetyTip
                ? String(scene.liveDemo.safetyTip).slice(0, 200)
                : undefined,
            }
          : undefined,
    }));

    const totalDuration = Math.min(
      1800,
      Math.max(
        30,
        normalizedScenes.reduce((sum: number, s: any) => sum + (s.durationSeconds || 30), 0),
      ),
    );

    const normalizeQuestions = (list: any, tier: string, defaultBand: string) =>
      (Array.isArray(list) ? list : []).map((q: any, idx: number) => ({
        id: q.id || `${tier}_${idx + 1}`,
        tier,
        gradeBand: q.gradeBand || defaultBand,
        question: String(q.question || ''),
        options: Array.isArray(q.options) ? q.options.map(String).slice(0, 4) : [],
        correctAnswer: String(q.correctAnswer || ''),
        explanation: String(q.explanation || ''),
      }));

    const allowedActors = Array.isArray(generated.selectedActors)
      ? generated.selectedActors.filter((a: any) =>
          ['Chiku', 'Anaya', 'Ajji'].includes(a),
        )
      : [];
    const selectedActors =
      input.mascotHost === 'Chiku' ||
      input.mascotHost === 'Anaya' ||
      input.mascotHost === 'Ajji'
        ? [input.mascotHost]
        : input.mascotHost === 'Ensemble'
          ? ['Chiku', 'Anaya', 'Ajji']
          : allowedActors.length > 0
            ? Array.from(new Set(allowedActors)).slice(0, 2)
            : ['Chiku'];

    const normalizedScenesWithActors = normalizedScenes.map((s: any, idx: number) => ({
      ...s,
      speaker: selectedActors.includes(s.speaker)
        ? s.speaker
        : selectedActors[idx % selectedActors.length],
    }));

    const rawDoc = generated.assignmentDocument;
    const docMcqs = Array.isArray(rawDoc?.mcqs) ? rawDoc.mcqs.slice(0, 10) : [];
    const docFib = Array.isArray(rawDoc?.fillInTheBlanks)
      ? rawDoc.fillInTheBlanks.slice(0, 10)
      : [];
    const docShort = Array.isArray(rawDoc?.shortAnswers)
      ? rawDoc.shortAnswers.slice(0, 8)
      : [];
    const totalMarks =
      docMcqs.length +
      docFib.length +
      docShort.reduce((sum: number, q: any) => sum + (Number(q?.marks) || 3), 0);

    const assignmentDocument = rawDoc
      ? {
          chapterHeading: String(rawDoc.chapterHeading || `Chapter: ${generated.title || input.mainTopic}`),
          subtitle: String(
            rawDoc.subtitle || `${input.subject} · ${gradeLabel} · Separate Practice Sheet`,
          ),
          totalMarks,
          estimatedMinutes: Math.min(90, Math.max(15, Number(rawDoc.estimatedMinutes) || 30)),
          instructions: Array.isArray(rawDoc.instructions)
            ? rawDoc.instructions.map(String).slice(0, 6)
            : [
                'Read the chapter heading carefully before answering.',
                'These assignment questions are separate from the questions in the video.',
                'Attempt all sections neatly.',
              ],
          mcqs: docMcqs,
          fillInTheBlanks: docFib,
          shortAnswers: docShort,
          excludesVideoQuestions: true,
        }
      : undefined;

    const result = {
      title: String(generated.title || input.mainTopic).slice(0, 160),
      subject: input.subject,
      mainTopic: input.mainTopic,
      grade_type: input.grade_type,
      target_grades,
      isCombined,
      difficultyLevel: input.difficultyLevel,
      mascotHost: input.mascotHost,
      selectedActors,
      actorSelectionReason: String(
        generated.actorSelectionReason ||
          `Matched ${selectedActors.join(' & ')} directly to ${input.subject} — ${input.mainTopic}.`,
      ).slice(0, 400),
      mascotIntro: mascotIntro.slice(0, 800),
      subtopics: Array.isArray(generated.subtopics)
        ? generated.subtopics.map(String).slice(0, 12)
        : input.subtopics,
      learningObjectives: Array.isArray(generated.learningObjectives)
        ? generated.learningObjectives.map(String).slice(0, 12)
        : input.learningObjectives,
      examples: Array.isArray(generated.examples)
        ? generated.examples.map(String).slice(0, 12)
        : input.examples,
      levels: (Array.isArray(generated.levels) ? generated.levels : []).slice(0, 4),
      scenes: normalizedScenesWithActors.slice(0, 16),
      questions: {
        easy: normalizeQuestions(generated.questions?.easy, 'easy', 'Classes 4–5').slice(0, 10),
        intermediate: normalizeQuestions(
          generated.questions?.intermediate,
          'intermediate',
          'Classes 6–7',
        ).slice(0, 10),
        advanced: normalizeQuestions(
          generated.questions?.advanced,
          'advanced',
          'Classes 8–9',
        ).slice(0, 10),
        challenge: normalizeQuestions(
          generated.questions?.challenge,
          'challenge',
          'Higher-Order',
        ).slice(0, 6),
      },
      includedQuestionLevels: isCombined
        ? input.includedQuestionLevels.length > 0
          ? input.includedQuestionLevels
          : ['easy', 'intermediate', 'advanced', 'challenge']
        : (['easy', 'intermediate', 'advanced', 'challenge'] as const).filter((tier) => {
            const arr = generated.questions?.[tier];
            return Array.isArray(arr) && arr.length > 0;
          }),
      assignment: {
        summary: String(
          generated.assignment?.summary || `Apply what you learned about ${input.mainTopic}.`,
        ).slice(0, 600),
        tasks: (Array.isArray(generated.assignment?.tasks)
          ? generated.assignment.tasks
          : []
        ).slice(0, 8),
      },
      assignmentDocument,
      hasVideo: true,
      videoStatus: 'ready',
      videoDurationSeconds: totalDuration,
      publishedToDevices: true,
      category: /canva|chatgpt|notebooklm|gamma|suno|gemini|firefly|teachable machine|scratch|capcut|clipchamp|perplexity|grammarly|napkin|microlitre|curipod|kling|midjourney|copilot|claude|ai tool/i.test(
        `${input.subject} ${input.mainTopic}`,
      )
        ? 'ai_tool'
        : 'academic',
      toolName: /canva|chatgpt|notebooklm|gamma|suno|gemini|firefly|teachable machine|scratch|capcut|clipchamp|perplexity|grammarly|napkin|microlitre|curipod|kling/i.test(
        input.mainTopic,
      )
        ? input.mainTopic.slice(0, 80)
        : undefined,
    };

    // Permanently save every generated lesson to the server library so it persists on refresh & across all devices
    const bearer = getBearerToken(req);
    const activeSession = bearer ? verifySessionToken(bearer) : null;
    const defaultAdminEmail = getEnvAdminEmail();
    const defaultOwnerId =
      activeSession?.sub ||
      'teacher_' +
        crypto.createHash('sha256').update(defaultAdminEmail).digest('hex').slice(0, 16);

    const now = Date.now();
    const id = `lsn_${now.toString(36)}_${crypto.randomBytes(4).toString('hex')}`;
    const savedRecord = {
      ...result,
      id,
      ownerId: defaultOwnerId,
      publishedToDevices: true,
      createdAt: now,
      updatedAt: now,
    };

    const existingLessons = readStoredLessons();
    existingLessons.unshift(savedRecord);
    writeStoredLessons(existingLessons);

    res.json({ lesson: savedRecord, saved: true });
  } catch (err: any) {
    const summary = formatGeminiErrorSummary(err);
    console.warn('Gemini lesson generation error:', summary.status, summary.message);
    res
      .status(summary.status >= 400 && summary.status < 600 ? summary.status : 500)
      .json({ error: summary.friendly });
  }
});

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distPath)) {
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`NATTON SkillX Junior server listening on http://localhost:${PORT}`);
  });
}

startServer();
