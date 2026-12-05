import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Express, Request, Response } from 'express';
import type { Question } from '../src/types/chemistry.ts';
import { getAuthenticatedUser } from './auth.ts';
import { getUserById, listUsers } from './userStore.ts';
import {
  gradeStructuredWithAi,
  supportsVisionModel,
  validateAiEndpoint,
  type CustomModelConfig,
  type CustomVisionConfig,
  type GradeStructuredOutput,
} from './aiGrader.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BANK_PATH = path.resolve(__dirname, '../src/data/papacambridgeBank.json');
const DATA_DIR = path.resolve(process.cwd(), '.data');
const STORE_PATH = path.join(DATA_DIR, 'classroom-store.json');
const UPLOADS_DIR = path.join(DATA_DIR, 'homework-uploads');

const SHORT_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

interface TeacherProfile {
  name: string;
  activatedAt: number;
  inviteCodeUsed: string;
}

export interface TeacherAiConfigStored {
  baseUrl: string;
  apiKey: string;
  model: string;
  visionModel: string;
  visionBaseUrl: string;
  visionApiKey: string;
  updatedAt: number;
}

export interface ClassroomClass {
  _id: string;
  teacherId: string;
  name: string;
  kind: 'group' | '1v1';
  createdAt: number;
  updatedAt: number;
}

export interface ClassroomAssignment {
  _id: string;
  shortCode: string;
  teacherId: string;
  teacherName: string;
  classId: string;
  className: string;
  title: string;
  teacherNote: string;
  kind: 'chapter' | 'mock-preset' | 'question-ids';
  chapterId: number;
  presetId: string;
  filter: { difficulty?: string; qType?: string; limit?: number } | null;
  questionIds: string[];
  questionCount: number;
  antiCheat: boolean;
  durationSeconds: number;
  createdAt: number;
  updatedAt: number;
}

export interface SubmissionAnswerItem {
  id: string;
  type: 'mcq' | 'structured';
  marks: number;
  choice?: string;
  text?: string;
  photoFileName?: string;
  correct?: boolean | null;
  awardedMarks?: number | null;
  teacherScore?: number;
  teacherNote?: string;
  aiFeedback?: string;
  aiMatched?: string[];
  aiMissed?: string[];
  aiModel?: string;
  aiUsedImage?: boolean;
}

export interface ClassroomSubmission {
  _id: string;
  assignmentId: string;
  assignmentTitle: string;
  shortCode: string;
  teacherId: string;
  teacherName: string;
  classId: string;
  className: string;
  studentId: string;
  studentName: string;
  answers: SubmissionAnswerItem[];
  totalMarks: number;
  earnedMarks: number;
  percentage: number;
  estimatedGrade: string;
  mcqTotal: number;
  mcqCorrect: number;
  structuredCount: number;
  structuredScored: number;
  wrongQuestionIds: string[];
  usedSeconds: number;
  submitCount: number;
  teacherReviewed: boolean;
  teacherComment: string;
  reviewedAt?: number;
  submittedAt: number;
  updatedAt: number;
}

export interface QuestionReportRecord {
  _id: string;
  userId: string;
  questionId: string;
  reason: string;
  reasons: string[];
  detail: string;
  latestDetail: string;
  paperCode: string;
  questionNumber: number;
  subPart: string;
  type: string;
  pageSource: string;
  clippedImageUrls: string[];
  msImageUrls: string[];
  status: 'open' | 'resolved' | 'ignored';
  note?: string;
  count: number;
  createdAt: number;
  updatedAt: number;
  lastReportAt: number;
  resolvedAt?: number;
  resolvedBy?: string;
}

interface ClassroomStudentBinding {
  teacherId: string;
  studentId: string;
  studentName: string;
  alias: string;
  createdAt: number;
  updatedAt: number;
}

interface ClassroomStore {
  teachers: Record<string, TeacherProfile>;
  studentNames: Record<string, string>;
  studentAliases: Record<string, Record<string, string>>;
  studentBindings: ClassroomStudentBinding[];
  teacherAiConfigs: Record<string, TeacherAiConfigStored>;
  userAiConfigs: Record<string, TeacherAiConfigStored>;
  classes: ClassroomClass[];
  assignments: ClassroomAssignment[];
  submissions: ClassroomSubmission[];
  reports: QuestionReportRecord[];
}

let bankCache: Question[] | null = null;

function loadBank(): Question[] {
  if (!bankCache) {
    bankCache = JSON.parse(fs.readFileSync(BANK_PATH, 'utf8')) as Question[];
  }
  return bankCache;
}

function getBankMap(): Map<string, Question> {
  const map = new Map<string, Question>();
  for (const q of loadBank()) {
    map.set(q.id, q);
  }
  return map;
}

function readClassroomStore(): ClassroomStore {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(STORE_PATH)) {
    const initial: ClassroomStore = {
      teachers: {},
      studentNames: {},
      studentAliases: {},
      studentBindings: [],
      teacherAiConfigs: {},
      userAiConfigs: {},
      classes: [],
      assignments: [],
      submissions: [],
      reports: [],
    };
    fs.writeFileSync(STORE_PATH, JSON.stringify(initial, null, 2), 'utf8');
    return initial;
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(STORE_PATH, 'utf8')) as Partial<ClassroomStore>;
    return {
      teachers: parsed.teachers ?? {},
      studentNames: parsed.studentNames ?? {},
      studentAliases: parsed.studentAliases ?? {},
      studentBindings: Array.isArray(parsed.studentBindings) ? parsed.studentBindings : [],
      teacherAiConfigs: parsed.teacherAiConfigs ?? {},
      userAiConfigs: parsed.userAiConfigs ?? {},
      classes: Array.isArray(parsed.classes) ? parsed.classes : [],
      assignments: Array.isArray(parsed.assignments) ? parsed.assignments : [],
      submissions: Array.isArray(parsed.submissions) ? parsed.submissions : [],
      reports: Array.isArray(parsed.reports) ? parsed.reports : [],
    };
  } catch {
    return {
      teachers: {},
      studentNames: {},
      studentAliases: {},
      studentBindings: [],
      teacherAiConfigs: {},
      userAiConfigs: {},
      classes: [],
      assignments: [],
      submissions: [],
      reports: [],
    };
  }
}

function writeClassroomStore(store: ClassroomStore): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(STORE_PATH, JSON.stringify(store, null, 2), 'utf8');
}

function randomShortCode(existing: Set<string>): string {
  for (let attempt = 0; attempt < 20; attempt++) {
    let s = '';
    for (let i = 0; i < 6; i++) {
      s += SHORT_CHARS[Math.floor(Math.random() * SHORT_CHARS.length)];
    }
    const code = `HW-${s}`;
    if (!existing.has(code)) return code;
  }
  return `HW-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
}

function estimateGrade(percentage: number): string {
  const p = Number(percentage) || 0;
  if (p >= 84) return 'A*';
  if (p >= 73) return 'A';
  if (p >= 63) return 'B';
  if (p >= 53) return 'C';
  if (p >= 43) return 'D';
  if (p >= 35) return 'E';
  return 'U';
}

function maskKey(key: string | undefined): string {
  const s = String(key || '').trim();
  if (!s) return '';
  if (s.length <= 8) return '****';
  return `${s.slice(0, 4)}****${s.slice(-4)}`;
}

function getAllowedInviteCodes(): string[] {
  const raw = String(process.env.TEACHER_INVITE_CODES || '').trim();
  const parsed = raw
    .split(/[,;\s]+/)
    .map((x) => x.trim())
    .filter(Boolean);
  return parsed.length > 0 ? parsed : ['VACHEM'];
}

function stripAnswer(q: Question): Question {
  const copy = { ...q };
  delete copy.correctOption;
  delete (copy as Partial<Question>).explanationEn;
  delete (copy as Partial<Question>).explanationZh;
  return copy;
}

function savePhotoDataUrl(dataUrlOrBase64: string): string {
  const raw = String(dataUrlOrBase64 || '').trim();
  if (!raw) return '';
  const match = raw.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  const mime = match ? match[1] : 'image/jpeg';
  const base64 = match ? match[2] : raw;
  if (base64.length > 6 * 1024 * 1024) {
    throw new Error('手写图片超过 6MB 上限');
  }
  const ext = /png/i.test(mime) ? 'png' : 'jpg';
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  const filename = `hw_${Date.now()}_${crypto.randomBytes(4).toString('hex')}.${ext}`;
  fs.writeFileSync(path.join(UPLOADS_DIR, filename), Buffer.from(base64, 'base64'));
  return filename;
}

function readPhotoAsDataUrl(filename: string): string {
  if (!filename || !/^[A-Za-z0-9_.-]+\.(jpg|jpeg|png)$/i.test(filename)) return '';
  const filePath = path.join(UPLOADS_DIR, filename);
  if (!fs.existsSync(filePath)) return '';
  const buf = fs.readFileSync(filePath);
  const mime = /\.png$/i.test(filename) ? 'image/png' : 'image/jpeg';
  return `data:${mime};base64,${buf.toString('base64')}`;
}

function resolveAssignmentQuestions(body: Record<string, unknown>): string[] {
  const bank = loadBank();
  const kind =
    body.kind === 'mock-preset' || body.kind === 'question-ids' ? body.kind : 'chapter';
  if (kind === 'question-ids') {
    const ids = Array.isArray(body.questionIds) ? body.questionIds.map(String).filter(Boolean) : [];
    return ids.slice(0, 80);
  }
  if (kind === 'mock-preset') {
    const presetId = String(body.presetId || 'as-mini');
    const level = presetId.startsWith('a2') ? 'A2' : 'AS';
    const isFull = presetId.endsWith('full');
    const mcqTarget = level === 'AS' ? (isFull ? 20 : 10) : 0;
    const structTarget = level === 'AS' ? (isFull ? 30 : 15) : isFull ? 50 : 25;
    const pool = bank.filter((q) =>
      level === 'AS'
        ? (q.paperNumber === 1 || q.paperNumber === 2) && q.chapters.every((c) => c <= 18)
        : q.paperNumber === 4 && q.chapters.every((c) => c >= 19)
    );
    const mcqs = pool.filter((q) => q.type === 'mcq').sort(() => Math.random() - 0.5).slice(0, mcqTarget);
    const structs: Question[] = [];
    let marks = 0;
    for (const q of pool.filter((x) => x.type === 'structured').sort(() => Math.random() - 0.5)) {
      if (marks >= structTarget) break;
      if (marks + q.marks <= structTarget + 2) {
        structs.push(q);
        marks += q.marks;
      }
    }
    return [...mcqs, ...structs].map((q) => q.id);
  }

  const chapterId = Number(body.chapterId) || 1;
  const filter = (body.filter && typeof body.filter === 'object' ? body.filter : {}) as {
    difficulty?: string;
    qType?: string;
    limit?: number;
  };
  const diffOrder: Record<string, number> = { Core: 0, Standard: 1, Challenging: 2 };
  let items = bank
    .filter((q) => q.chapters.length === 1 && q.chapters[0] === chapterId)
    .filter((q) => (!filter.difficulty || filter.difficulty === 'all' ? true : q.difficulty === filter.difficulty))
    .filter((q) => (!filter.qType || filter.qType === 'all' ? true : q.type === filter.qType))
    .sort((a, b) => {
      const dd = (diffOrder[a.difficulty] ?? 1) - (diffOrder[b.difficulty] ?? 1);
      if (dd !== 0) return dd;
      if (a.type !== b.type) return a.type === 'mcq' ? -1 : 1;
      return a.marks - b.marks || b.year - a.year;
    });
  const limit = Number(filter.limit) || 0;
  if (limit > 0 && items.length > limit) items = items.slice(0, limit);
  return items.map((q) => q.id);
}

export interface ResolvedWebUserAiConfig {
  config: TeacherAiConfigStored;
  source: 'user' | 'teacher';
  teacherName?: string;
}

export function getSavedUserAiConfig(userId: string): TeacherAiConfigStored | null {
  if (!userId) return null;
  const store = readClassroomStore();
  return store.userAiConfigs[userId] || store.teacherAiConfigs[userId] || null;
}

export function resolveWebUserAiConfig(userId: string): ResolvedWebUserAiConfig | null {
  if (!userId) return null;
  const store = readClassroomStore();
  const own = store.userAiConfigs[userId] || store.teacherAiConfigs[userId];
  if (own && ((own.baseUrl && own.apiKey && own.model) || own.visionModel)) {
    return { config: own, source: 'user' };
  }

  // Fallback 1: explicit teacher-student binding
  const bindings = store.studentBindings
    .filter((b) => b.studentId === userId)
    .sort((a, b) => (b.updatedAt || b.createdAt) - (a.updatedAt || a.createdAt));
  for (const b of bindings) {
    const tCfg = store.teacherAiConfigs[b.teacherId] || store.userAiConfigs[b.teacherId];
    if (tCfg && ((tCfg.baseUrl && tCfg.apiKey && tCfg.model) || tCfg.visionModel)) {
      const teacherName = store.teachers[b.teacherId]?.name || '老师';
      return { config: tCfg, source: 'teacher', teacherName };
    }
  }

  // Fallback 2: teacher of a recent homework submission by this student
  const recentSubs = store.submissions
    .filter((s) => s.studentId === userId)
    .sort((a, b) => (b.submittedAt || 0) - (a.submittedAt || 0));
  for (const s of recentSubs) {
    const tCfg = store.teacherAiConfigs[s.teacherId] || store.userAiConfigs[s.teacherId];
    if (tCfg && ((tCfg.baseUrl && tCfg.apiKey && tCfg.model) || tCfg.visionModel)) {
      const teacherName = store.teachers[s.teacherId]?.name || s.teacherName || '老师';
      return { config: tCfg, source: 'teacher', teacherName };
    }
  }

  return null;
}

export function registerClassroomRoutes(app: Express): void {
  // 手写图片静态读取
  app.get('/api/classroom/uploads/:filename', (req: Request, res: Response) => {
    const filename = String(req.params.filename || '');
    if (!/^[A-Za-z0-9_.-]+\.(jpg|jpeg|png)$/i.test(filename)) {
      res.status(400).json({ error: '非法文件名' });
      return;
    }
    const filePath = path.join(UPLOADS_DIR, filename);
    if (!fs.existsSync(filePath)) {
      res.status(404).json({ error: '图片不存在' });
      return;
    }
    res.setHeader('Cache-Control', 'private, max-age=86400');
    res.sendFile(filePath);
  });

  // 角色状态
  app.get('/api/classroom/role', (req: Request, res: Response) => {
    const user = getAuthenticatedUser(req);
    const store = readClassroomStore();
    if (!user) {
      res.json({
        loggedIn: false,
        isTeacher: false,
        teacherName: '',
        studentName: '',
        inviteEnabled: true,
        defaultInviteHint: '',
      });
      return;
    }
    const tp = store.teachers[user.id];
    res.json({
      loggedIn: true,
      isTeacher: Boolean(tp),
      teacherName: tp ? tp.name : '',
      studentName: store.studentNames[user.id] || user.displayName || '',
      inviteEnabled: true,
      defaultInviteHint: '',
    });
  });

  // 教师邀请码激活
  app.post('/api/classroom/teacher/activate', (req: Request, res: Response) => {
    const user = getAuthenticatedUser(req);
    if (!user) {
      res.status(401).json({ error: '请先登录账号再激活教师工作台' });
      return;
    }
    const { code, teacherName } = (req.body ?? {}) as { code?: string; teacherName?: string };
    const cleanCode = String(code || '').trim();
    const validCodes = getAllowedInviteCodes();
    if (!cleanCode || !validCodes.some((c) => c.toLowerCase() === cleanCode.toLowerCase())) {
      res.status(400).json({ error: '教师邀请码不正确，请核对后重试' });
      return;
    }
    const store = readClassroomStore();
    const finalName =
      String(teacherName || '').trim().slice(0, 20) ||
      store.teachers[user.id]?.name ||
      user.displayName ||
      '化学老师';
    store.teachers[user.id] = {
      name: finalName,
      activatedAt: Date.now(),
      inviteCodeUsed: cleanCode,
    };
    writeClassroomStore(store);
    res.json({ ok: true, isTeacher: true, teacherName: finalName });
  });

  function requireTeacher(req: Request, res: Response, store: ClassroomStore): { userId: string; teacherName: string } | null {
    const user = getAuthenticatedUser(req);
    if (!user) {
      res.status(401).json({ error: '请先登录账号' });
      return null;
    }
    const tp = store.teachers[user.id];
    if (!tp) {
      res.status(403).json({ error: '需要教师权限，请先激活教师邀请码' });
      return null;
    }
    return { userId: user.id, teacherName: tp.name };
  }

  // 班级管理
  app.get('/api/classroom/classes', (req: Request, res: Response) => {
    const store = readClassroomStore();
    const teacher = requireTeacher(req, res, store);
    if (!teacher) return;
    const items = store.classes
      .filter((c) => c.teacherId === teacher.userId)
      .sort((a, b) => b.createdAt - a.createdAt);
    res.json({ items });
  });

  app.post('/api/classroom/classes', (req: Request, res: Response) => {
    const store = readClassroomStore();
    const teacher = requireTeacher(req, res, store);
    if (!teacher) return;
    const { name, kind } = (req.body ?? {}) as { name?: string; kind?: string };
    const clean = String(name || '').trim().slice(0, 30);
    if (!clean) {
      res.status(400).json({ error: '请输入班级或 1v1 学生名称' });
      return;
    }
    const now = Date.now();
    const item: ClassroomClass = {
      _id: `cls_${crypto.randomBytes(6).toString('hex')}`,
      teacherId: teacher.userId,
      name: clean,
      kind: kind === '1v1' ? '1v1' : 'group',
      createdAt: now,
      updatedAt: now,
    };
    store.classes.push(item);
    writeClassroomStore(store);
    res.json({ ok: true, item });
  });

  app.delete('/api/classroom/classes/:id', (req: Request, res: Response) => {
    const store = readClassroomStore();
    const teacher = requireTeacher(req, res, store);
    if (!teacher) return;
    const idx = store.classes.findIndex(
      (c) => c._id === req.params.id && c.teacherId === teacher.userId
    );
    if (idx === -1) {
      res.status(404).json({ error: '班级不存在或无权删除' });
      return;
    }
    store.classes.splice(idx, 1);
    writeClassroomStore(store);
    res.json({ ok: true });
  });

  // 学生名册 & 备注名（合并手动添加 + 提交过作业的学生）
  app.get('/api/classroom/students/search', (req: Request, res: Response) => {
    const store = readClassroomStore();
    const teacher = requireTeacher(req, res, store);
    if (!teacher) return;
    const keyword = String(req.query.keyword || '').trim().toLowerCase();
    const boundSet = new Set(
      store.studentBindings
        .filter((b) => b.teacherId === teacher.userId)
        .map((b) => b.studentId)
    );
    const items = listUsers()
      .filter((u) => !u.mergedInto && u.id && u.id !== teacher.userId)
      .filter((u) => {
        if (!keyword) return true;
        const name = store.studentNames[u.id] || u.displayName || '';
        const hay = `${u.username} ${name} ${u.id}`.toLowerCase();
        return hay.includes(keyword);
      })
      .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
      .slice(0, 20)
      .map((u) => ({
        studentId: u.id,
        username: u.username,
        displayName: store.studentNames[u.id] || u.displayName || u.username,
        wechatBound: Boolean(u.wechatOpenId),
        added: boundSet.has(u.id),
      }));
    res.json({ items });
  });

  app.post('/api/classroom/students/add', (req: Request, res: Response) => {
    const store = readClassroomStore();
    const teacher = requireTeacher(req, res, store);
    if (!teacher) return;
    const body = (req.body ?? {}) as { studentId?: string; alias?: string };
    const studentId = String(body.studentId || '').trim();
    const alias = String(body.alias || '').trim().slice(0, 24);
    if (!studentId) {
      res.status(400).json({ error: '请选择要添加的学生' });
      return;
    }
    if (studentId === teacher.userId) {
      res.status(400).json({ error: '不能添加自己' });
      return;
    }
    const stuUser = getUserById(studentId);
    if (!stuUser) {
      res.status(404).json({ error: '未找到该学生网页账号' });
      return;
    }
    const stuName = store.studentNames[studentId] || stuUser.displayName || stuUser.username;
    const now = Date.now();
    const existing = store.studentBindings.find(
      (b) => b.teacherId === teacher.userId && b.studentId === studentId
    );
    if (existing) {
      existing.studentName = stuName;
      if (alias) existing.alias = alias;
      existing.updatedAt = now;
    } else {
      store.studentBindings.push({
        teacherId: teacher.userId,
        studentId,
        studentName: stuName,
        alias,
        createdAt: now,
        updatedAt: now,
      });
    }
    if (alias) {
      const cur = store.studentAliases[teacher.userId] ?? {};
      cur[studentId] = alias;
      store.studentAliases[teacher.userId] = cur;
    }
    writeClassroomStore(store);
    res.json({ ok: true, studentName: stuName, alreadyAdded: Boolean(existing) });
  });

  app.delete('/api/classroom/students/:studentId', (req: Request, res: Response) => {
    const store = readClassroomStore();
    const teacher = requireTeacher(req, res, store);
    if (!teacher) return;
    const studentId = String(req.params.studentId || '').trim();
    store.studentBindings = store.studentBindings.filter(
      (b) => !(b.teacherId === teacher.userId && b.studentId === studentId)
    );
    writeClassroomStore(store);
    res.json({ ok: true });
  });

  app.get('/api/classroom/students', (req: Request, res: Response) => {
    const store = readClassroomStore();
    const teacher = requireTeacher(req, res, store);
    if (!teacher) return;
    const aliases = store.studentAliases[teacher.userId] ?? {};
    const subs = store.submissions
      .filter((s) => s.teacherId === teacher.userId)
      .sort((a, b) => b.submittedAt - a.submittedAt);

    const map = new Map<
      string,
      {
        studentId: string;
        studentName: string;
        alias: string;
        displayName: string;
        bound: boolean;
        submissionCount: number;
        totalPercent: number;
        avgPercentage: number;
        lastSubmittedAt: number;
        recentSubmissions: Array<{
          submissionId: string;
          assignmentId: string;
          assignmentTitle: string;
          earnedMarks: number;
          totalMarks: number;
          percentage: number;
          estimatedGrade: string;
          usedSeconds: number;
          submittedAt: number;
          teacherReviewed: boolean;
        }>;
      }
    >();

    for (const b of store.studentBindings) {
      if (b.teacherId !== teacher.userId || !b.studentId) continue;
      const alias = aliases[b.studentId] || b.alias || '';
      map.set(b.studentId, {
        studentId: b.studentId,
        studentName: b.studentName || '未命名学生',
        alias,
        displayName: alias || b.studentName || '未命名学生',
        bound: true,
        submissionCount: 0,
        totalPercent: 0,
        avgPercentage: 0,
        lastSubmittedAt: 0,
        recentSubmissions: [],
      });
    }

    for (const s of subs) {
      let cur = map.get(s.studentId);
      if (!cur) {
        cur = {
          studentId: s.studentId,
          studentName: s.studentName || '未命名学生',
          alias: aliases[s.studentId] || '',
          displayName: aliases[s.studentId] || s.studentName || '未命名学生',
          bound: false,
          submissionCount: 0,
          totalPercent: 0,
          avgPercentage: 0,
          lastSubmittedAt: 0,
          recentSubmissions: [],
        };
        map.set(s.studentId, cur);
      }
      cur.submissionCount += 1;
      cur.totalPercent += s.percentage || 0;
      if (s.submittedAt > cur.lastSubmittedAt) {
        cur.lastSubmittedAt = s.submittedAt;
        if (s.studentName) cur.studentName = s.studentName;
      }
      if (cur.recentSubmissions.length < 10) {
        cur.recentSubmissions.push({
          submissionId: s._id,
          assignmentId: s.assignmentId,
          assignmentTitle: s.assignmentTitle,
          earnedMarks: s.earnedMarks,
          totalMarks: s.totalMarks,
          percentage: s.percentage,
          estimatedGrade: s.estimatedGrade,
          usedSeconds: s.usedSeconds,
          submittedAt: s.submittedAt,
          teacherReviewed: s.teacherReviewed,
        });
      }
    }

    const items = Array.from(map.values())
      .map((it) => ({
        studentId: it.studentId,
        studentName: it.studentName,
        alias: it.alias,
        displayName: it.alias || it.studentName,
        bound: it.bound,
        submissionCount: it.submissionCount,
        avgPercentage: it.submissionCount ? Math.round(it.totalPercent / it.submissionCount) : 0,
        lastSubmittedAt: it.lastSubmittedAt,
        recentSubmissions: it.recentSubmissions,
      }))
      .sort((a, b) => b.lastSubmittedAt - a.lastSubmittedAt || Number(b.bound) - Number(a.bound));

    res.json({ items });
  });

  app.put('/api/classroom/students/:studentId/alias', (req: Request, res: Response) => {
    const store = readClassroomStore();
    const teacher = requireTeacher(req, res, store);
    if (!teacher) return;
    const studentId = String(req.params.studentId || '').trim();
    const alias = String((req.body as { alias?: string })?.alias || '').trim().slice(0, 24);
    const cur = store.studentAliases[teacher.userId] ?? {};
    if (alias) cur[studentId] = alias;
    else delete cur[studentId];
    store.studentAliases[teacher.userId] = cur;
    writeClassroomStore(store);
    res.json({ ok: true, alias });
  });

  function formatMaskedAiConfig(cfg?: TeacherAiConfigStored) {
    if (!cfg) {
      return {
        configured: false,
        baseUrl: '',
        model: '',
        apiKeyMasked: '',
        hasKey: false,
        visionModel: '',
        visionBaseUrl: '',
        visionApiKeyMasked: '',
        hasVisionKey: false,
      };
    }
    return {
      configured: Boolean(cfg.baseUrl && cfg.apiKey && cfg.model),
      baseUrl: cfg.baseUrl,
      model: cfg.model,
      apiKeyMasked: maskKey(cfg.apiKey),
      hasKey: Boolean(cfg.apiKey),
      visionModel: cfg.visionModel,
      visionBaseUrl: cfg.visionBaseUrl,
      visionApiKeyMasked: maskKey(cfg.visionApiKey),
      hasVisionKey: Boolean(cfg.visionApiKey),
    };
  }

  function handleSaveAiConfigMap(
    configMap: Record<string, TeacherAiConfigStored>,
    userId: string,
    store: ClassroomStore,
    req: Request,
    res: Response
  ) {
    const body = (req.body ?? {}) as {
      clear?: boolean;
      baseUrl?: string;
      apiKey?: string;
      model?: string;
      visionModel?: string;
      visionBaseUrl?: string;
      visionApiKey?: string;
    };
    if (body.clear) {
      delete configMap[userId];
      writeClassroomStore(store);
      res.json({ ok: true, configured: false });
      return;
    }

    const prev = configMap[userId];
    const baseUrl = String(body.baseUrl || '').trim().replace(/\/+$/, '');
    const apiKey = String(body.apiKey || '').trim() || prev?.apiKey || '';
    const model = String(body.model || '').trim();
    const visionModel = String(body.visionModel || '').trim();
    const visionBaseUrl = String(body.visionBaseUrl || '').trim().replace(/\/+$/, '');
    const rawVisionKey = String(body.visionApiKey || '').trim();
    const visionApiKey =
      rawVisionKey || (visionBaseUrl === (prev?.visionBaseUrl || '') ? prev?.visionApiKey || '' : '');

    if (baseUrl) {
      try {
        validateAiEndpoint(baseUrl);
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : '语言模型接口地址无效' });
        return;
      }
    }
    if (visionModel && !supportsVisionModel(visionModel)) {
      res.status(400).json({
        error: `视觉模型「${visionModel}」不支持图片识别，请改用 qwen-vl-max / qwen4-max / gpt-4o-mini / gemini-2.5-flash`,
      });
      return;
    }
    if (visionBaseUrl) {
      try {
        validateAiEndpoint(visionBaseUrl);
      } catch (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : '视觉模型接口地址无效' });
        return;
      }
    }
    if ((!baseUrl || !apiKey || !model) && !visionModel) {
      res.status(400).json({ error: '请至少填写完整的语言模型或视觉模型配置' });
      return;
    }

    const next: TeacherAiConfigStored = {
      baseUrl,
      apiKey,
      model,
      visionModel,
      visionBaseUrl,
      visionApiKey,
      updatedAt: Date.now(),
    };
    configMap[userId] = next;
    writeClassroomStore(store);
    res.json({
      ok: true,
      configured: Boolean(baseUrl && apiKey && model),
      apiKeyMasked: maskKey(apiKey),
      visionApiKeyMasked: maskKey(visionApiKey),
    });
  }

  // 学生个人双模型配置持久化
  app.get('/api/classroom/user/ai-config', (req: Request, res: Response) => {
    const user = getAuthenticatedUser(req);
    if (!user) {
      res.status(401).json({ error: '请先登录账号' });
      return;
    }
    const store = readClassroomStore();
    res.json(formatMaskedAiConfig(store.userAiConfigs[user.id]));
  });

  app.put('/api/classroom/user/ai-config', (req: Request, res: Response) => {
    const user = getAuthenticatedUser(req);
    if (!user) {
      res.status(401).json({ error: '请先登录账号' });
      return;
    }
    const store = readClassroomStore();
    handleSaveAiConfigMap(store.userAiConfigs, user.id, store, req, res);
  });

  // 教师独立双模型配置（语言模型 + 视觉模型）
  app.get('/api/classroom/teacher/ai-config', (req: Request, res: Response) => {
    const store = readClassroomStore();
    const teacher = requireTeacher(req, res, store);
    if (!teacher) return;
    res.json(formatMaskedAiConfig(store.teacherAiConfigs[teacher.userId]));
  });

  app.put('/api/classroom/teacher/ai-config', (req: Request, res: Response) => {
    const store = readClassroomStore();
    const teacher = requireTeacher(req, res, store);
    if (!teacher) return;
    handleSaveAiConfigMap(store.teacherAiConfigs, teacher.userId, store, req, res);
  });

  // 布置与管理作业
  app.get('/api/classroom/assignments', (req: Request, res: Response) => {
    const store = readClassroomStore();
    const teacher = requireTeacher(req, res, store);
    if (!teacher) return;
    const classId = typeof req.query.classId === 'string' ? req.query.classId.trim() : '';
    const statsByAssignment = new Map<string, { count: number; sumPct: number; reviewed: number }>();
    for (const s of store.submissions) {
      if (s.teacherId !== teacher.userId) continue;
      const cur = statsByAssignment.get(s.assignmentId) ?? { count: 0, sumPct: 0, reviewed: 0 };
      cur.count += 1;
      cur.sumPct += s.percentage || 0;
      if (s.teacherReviewed) cur.reviewed += 1;
      statsByAssignment.set(s.assignmentId, cur);
    }

    const items = store.assignments
      .filter((a) => a.teacherId === teacher.userId && (!classId || a.classId === classId))
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((a) => {
        const st = statsByAssignment.get(a._id) ?? { count: 0, sumPct: 0, reviewed: 0 };
        return {
          ...a,
          submissionCount: st.count,
          avgPercentage: st.count ? Math.round(st.sumPct / st.count) : 0,
          reviewedCount: st.reviewed,
        };
      });
    res.json({ items });
  });

  app.post('/api/classroom/assignments', (req: Request, res: Response) => {
    const store = readClassroomStore();
    const teacher = requireTeacher(req, res, store);
    if (!teacher) return;
    const body = (req.body ?? {}) as Record<string, unknown>;
    const title = String(body.title || '').trim().slice(0, 60) || '9701Easytest 化学作业';
    const teacherNote = String(body.teacherNote || '').trim().slice(0, 120);
    const classId = String(body.classId || '').trim();
    let className = '';
    if (classId) {
      const cls = store.classes.find((c) => c._id === classId && c.teacherId === teacher.userId);
      if (!cls) {
        res.status(400).json({ error: '所选班级不存在或无权使用' });
        return;
      }
      className = cls.name;
    }

    const questionIds = resolveAssignmentQuestions(body);
    if (!questionIds.length) {
      res.status(400).json({ error: '该筛选条件下没有符合的题目，请调整条件后再发布' });
      return;
    }

    const existingCodes = new Set(store.assignments.map((a) => a.shortCode));
    const now = Date.now();
    const assignment: ClassroomAssignment = {
      _id: `asg_${crypto.randomBytes(6).toString('hex')}`,
      shortCode: randomShortCode(existingCodes),
      teacherId: teacher.userId,
      teacherName: teacher.teacherName,
      classId,
      className,
      title,
      teacherNote,
      kind:
        body.kind === 'mock-preset' || body.kind === 'question-ids' ? body.kind : 'chapter',
      chapterId: Number(body.chapterId) || 0,
      presetId: String(body.presetId || ''),
      filter: (body.filter as ClassroomAssignment['filter']) ?? null,
      questionIds,
      questionCount: questionIds.length,
      antiCheat: body.antiCheat !== false,
      durationSeconds: Number(body.durationSeconds) || 0,
      createdAt: now,
      updatedAt: now,
    };

    store.assignments.push(assignment);
    writeClassroomStore(store);
    res.json({ ok: true, assignment });
  });

  app.delete('/api/classroom/assignments/:id', (req: Request, res: Response) => {
    const store = readClassroomStore();
    const teacher = requireTeacher(req, res, store);
    if (!teacher) return;
    const idx = store.assignments.findIndex(
      (a) => a._id === req.params.id && a.teacherId === teacher.userId
    );
    if (idx === -1) {
      res.status(404).json({ error: '作业不存在或无权删除' });
      return;
    }
    store.assignments.splice(idx, 1);
    writeClassroomStore(store);
    res.json({ ok: true });
  });

  // 单个作业看板
  app.get('/api/classroom/assignments/:id/board', (req: Request, res: Response) => {
    const store = readClassroomStore();
    const teacher = requireTeacher(req, res, store);
    if (!teacher) return;
    const assignment = store.assignments.find(
      (a) => a._id === req.params.id && a.teacherId === teacher.userId
    );
    if (!assignment) {
      res.status(404).json({ error: '作业不存在或无权查看' });
      return;
    }

    const aliases = store.studentAliases[teacher.userId] ?? {};
    const subs = store.submissions
      .filter((s) => s.assignmentId === assignment._id && s.teacherId === teacher.userId)
      .sort((a, b) => b.submittedAt - a.submittedAt);

    const wrongCounts = new Map<string, number>();
    let pctSum = 0;
    let secSum = 0;
    const submissions = subs.map((s) => {
      pctSum += s.percentage || 0;
      secSum += s.usedSeconds || 0;
      for (const qid of s.wrongQuestionIds) {
        wrongCounts.set(qid, (wrongCounts.get(qid) ?? 0) + 1);
      }
      return {
        _id: s._id,
        studentId: s.studentId,
        studentName: s.studentName || '未命名学生',
        displayName: aliases[s.studentId] || s.studentName || '未命名学生',
        earnedMarks: s.earnedMarks,
        totalMarks: s.totalMarks,
        percentage: s.percentage,
        estimatedGrade: s.estimatedGrade,
        mcqCorrect: s.mcqCorrect,
        mcqTotal: s.mcqTotal,
        structuredScored: s.structuredScored,
        structuredCount: s.structuredCount,
        usedSeconds: s.usedSeconds,
        tooFast: s.usedSeconds > 0 && s.usedSeconds < Math.max(20, assignment.questionCount * 5),
        submittedAt: s.submittedAt,
        submitCount: s.submitCount,
        teacherReviewed: s.teacherReviewed,
        teacherComment: s.teacherComment,
      };
    });

    const bankMap = getBankMap();
    const topWrong = Array.from(wrongCounts.entries())
      .map(([qid, count]) => {
        const q = bankMap.get(qid);
        return {
          id: qid,
          wrongCount: count,
          wrongRate: subs.length ? Math.round((count / subs.length) * 100) : 0,
          paperCode: q?.paperCode || '',
          questionNumber: q?.questionNumber || 0,
          subPart: q?.subPart || '',
          type: q?.type || 'mcq',
        };
      })
      .sort((a, b) => b.wrongCount - a.wrongCount)
      .slice(0, 8);

    res.json({
      assignment,
      summary: {
        submittedCount: subs.length,
        avgPercentage: subs.length ? Math.round(pctSum / subs.length) : 0,
        avgSeconds: subs.length ? Math.round(secSum / subs.length) : 0,
      },
      topWrong,
      submissions,
    });
  });

  // 教师跨作业批改队列
  app.get('/api/classroom/submissions', (req: Request, res: Response) => {
    const store = readClassroomStore();
    const teacher = requireTeacher(req, res, store);
    if (!teacher) return;
    const status = typeof req.query.status === 'string' ? req.query.status.trim() : 'all';
    const classId = typeof req.query.classId === 'string' ? req.query.classId.trim() : '';
    const assignmentId =
      typeof req.query.assignmentId === 'string' ? req.query.assignmentId.trim() : '';

    const aliases = store.studentAliases[teacher.userId] ?? {};
    const scoped = store.submissions.filter(
      (s) =>
        s.teacherId === teacher.userId &&
        (!classId || s.classId === classId) &&
        (!assignmentId || s.assignmentId === assignmentId)
    );
    const pendingCount = scoped.filter((s) => !s.teacherReviewed).length;
    const reviewedCount = scoped.length - pendingCount;

    const filtered = scoped
      .filter((s) => {
        if (status === 'pending') return !s.teacherReviewed;
        if (status === 'reviewed') return s.teacherReviewed;
        return true;
      })
      .sort((a, b) => {
        if (a.teacherReviewed !== b.teacherReviewed) return a.teacherReviewed ? 1 : -1;
        return b.submittedAt - a.submittedAt;
      });

    const items = filtered.map((s) => ({
      _id: s._id,
      assignmentId: s.assignmentId,
      assignmentTitle: s.assignmentTitle,
      shortCode: s.shortCode,
      classId: s.classId,
      className: s.className,
      studentId: s.studentId,
      studentName: s.studentName || '未命名学生',
      displayName: aliases[s.studentId] || s.studentName || '未命名学生',
      earnedMarks: s.earnedMarks,
      totalMarks: s.totalMarks,
      percentage: s.percentage,
      estimatedGrade: s.estimatedGrade,
      mcqCorrect: s.mcqCorrect,
      mcqTotal: s.mcqTotal,
      structuredCount: s.structuredCount,
      structuredScored: s.structuredScored,
      usedSeconds: s.usedSeconds,
      submittedAt: s.submittedAt,
      teacherReviewed: s.teacherReviewed,
      reviewedAt: s.reviewedAt || 0,
      teacherComment: s.teacherComment,
    }));

    res.json({
      items,
      pendingCount,
      reviewedCount,
      totalCount: scoped.length,
    });
  });

  // 教师查看单份作答明细
  app.get('/api/classroom/submissions/:id', (req: Request, res: Response) => {
    const store = readClassroomStore();
    const teacher = requireTeacher(req, res, store);
    if (!teacher) return;
    const sub = store.submissions.find(
      (s) => s._id === req.params.id && s.teacherId === teacher.userId
    );
    if (!sub) {
      res.status(404).json({ error: '提交记录不存在或无权查看' });
      return;
    }
    const bankMap = getBankMap();
    const aliases = store.studentAliases[teacher.userId] ?? {};
    const answers = sub.answers.map((a) => {
      const q = bankMap.get(a.id);
      return {
        ...a,
        paperCode: q?.paperCode || '',
        questionNumber: q?.questionNumber || 0,
        subPart: q?.subPart || '',
        promptEn: q?.promptEn || '',
        promptZh: q?.promptZh || '',
        clippedImageUrls: q?.clippedImageUrls || [],
        msImageUrls: q?.msImageUrls || [],
        correctOption: q?.correctOption || null,
        markSchemePoints: q?.markSchemePoints || [],
        modelAnswer: q?.modelAnswer || '',
        explanationEn: q?.explanationEn || '',
        photoUrl: a.photoFileName ? `/api/classroom/uploads/${a.photoFileName}` : '',
      };
    });
    res.json({
      submission: {
        ...sub,
        displayName: aliases[sub.studentId] || sub.studentName || '未命名学生',
        answers,
      },
    });
  });

  // 教师人工保存批改（逐题打分 + 单题批注 + 总评语）
  app.post('/api/classroom/submissions/:id/review', (req: Request, res: Response) => {
    const store = readClassroomStore();
    const teacher = requireTeacher(req, res, store);
    if (!teacher) return;
    const sub = store.submissions.find(
      (s) => s._id === req.params.id && s.teacherId === teacher.userId
    );
    if (!sub) {
      res.status(404).json({ error: '提交记录不存在或无权操作' });
      return;
    }

    const body = (req.body ?? {}) as {
      scores?: Record<string, number>;
      itemComments?: Record<string, string>;
      teacherComment?: string;
      aiResults?: Record<
        string,
        {
          feedbackZh?: string;
          matchedPoints?: string[];
          missedPoints?: string[];
          model?: string;
          usedImage?: boolean;
        }
      >;
    };
    const scoreOverrides = body.scores ?? {};
    const itemComments = body.itemComments ?? {};
    const aiResults = body.aiResults ?? {};
    const teacherComment = String(body.teacherComment || '').trim().slice(0, 300);

    let earnedMarks = 0;
    let totalMarks = 0;
    let structuredScored = 0;
    const wrongQuestionIds: string[] = [];

    sub.answers = sub.answers.map((a) => {
      const marks = Number(a.marks) || 0;
      totalMarks += marks;
      const copy: SubmissionAnswerItem = { ...a };
      if (Object.prototype.hasOwnProperty.call(itemComments, copy.id)) {
        copy.teacherNote = String(itemComments[copy.id] || '').trim().slice(0, 300);
      }
      if (aiResults[copy.id]) {
        const ar = aiResults[copy.id];
        if (ar.feedbackZh !== undefined) copy.aiFeedback = String(ar.feedbackZh).slice(0, 1000);
        if (Array.isArray(ar.matchedPoints)) copy.aiMatched = ar.matchedPoints.slice(0, 15);
        if (Array.isArray(ar.missedPoints)) copy.aiMissed = ar.missedPoints.slice(0, 15);
        if (ar.model) copy.aiModel = String(ar.model);
        if (typeof ar.usedImage === 'boolean') copy.aiUsedImage = ar.usedImage;
      }
      if (copy.type === 'mcq') {
        if (copy.correct) earnedMarks += marks;
        else wrongQuestionIds.push(copy.id);
        return copy;
      }
      if (Object.prototype.hasOwnProperty.call(scoreOverrides, copy.id)) {
        const s = Math.max(0, Math.min(marks, Math.round(Number(scoreOverrides[copy.id]) || 0)));
        copy.teacherScore = s;
        copy.awardedMarks = s;
      }
      const eff = typeof copy.teacherScore === 'number' ? copy.teacherScore : copy.awardedMarks;
      if (typeof eff === 'number') {
        structuredScored += 1;
        const clamped = Math.max(0, Math.min(marks, eff));
        earnedMarks += clamped;
        if (clamped < Math.ceil(marks * 0.6)) wrongQuestionIds.push(copy.id);
      } else {
        wrongQuestionIds.push(copy.id);
      }
      return copy;
    });

    const percentage = totalMarks ? Math.round((earnedMarks / totalMarks) * 100) : 0;
    const estimatedGrade = estimateGrade(percentage);
    const now = Date.now();

    sub.earnedMarks = earnedMarks;
    sub.totalMarks = totalMarks;
    sub.percentage = percentage;
    sub.estimatedGrade = estimatedGrade;
    sub.structuredScored = structuredScored;
    sub.wrongQuestionIds = wrongQuestionIds;
    sub.teacherComment = teacherComment;
    sub.teacherReviewed = true;
    sub.reviewedAt = now;
    sub.updatedAt = now;

    writeClassroomStore(store);
    res.json({
      ok: true,
      earnedMarks,
      totalMarks,
      percentage,
      estimatedGrade,
      teacherComment,
    });
  });

  // 教师在 Web 端调用 AI 批改学生作业（自动按有/无手写图路由视觉模型/语言模型）
  app.post('/api/classroom/submissions/:id/ai-grade', async (req: Request, res: Response) => {
    const store = readClassroomStore();
    const teacher = requireTeacher(req, res, store);
    if (!teacher) return;
    const sub = store.submissions.find(
      (s) => s._id === req.params.id && s.teacherId === teacher.userId
    );
    if (!sub) {
      res.status(404).json({ error: '提交记录不存在或无权操作' });
      return;
    }

    const body = (req.body ?? {}) as {
      questionIds?: string[];
      textConfig?: CustomModelConfig;
      visionConfig?: CustomVisionConfig;
    };
    const saved = store.teacherAiConfigs[teacher.userId];
    const effectiveText: CustomModelConfig | undefined =
      body.textConfig?.baseUrl && body.textConfig?.model
        ? {
            baseUrl: body.textConfig.baseUrl,
            apiKey: body.textConfig.apiKey || saved?.apiKey || '',
            model: body.textConfig.model,
            label: body.textConfig.label || '导入语言模型',
          }
        : saved?.baseUrl && saved?.apiKey && saved?.model
          ? {
              baseUrl: saved.baseUrl,
              apiKey: saved.apiKey,
              model: saved.model,
              label: '已保存语言模型',
            }
          : undefined;

    const effectiveVision: CustomVisionConfig | undefined = body.visionConfig?.model
      ? {
          baseUrl: body.visionConfig.baseUrl || effectiveText?.baseUrl || saved?.visionBaseUrl || '',
          apiKey: body.visionConfig.apiKey || saved?.visionApiKey || effectiveText?.apiKey || '',
          model: body.visionConfig.model,
          label: body.visionConfig.label || '导入视觉模型',
        }
      : saved?.visionModel
        ? {
            baseUrl: saved.visionBaseUrl || saved.baseUrl,
            apiKey: saved.visionApiKey || saved.apiKey,
            model: saved.visionModel,
            label: '已保存视觉模型',
          }
        : undefined;

    const bankMap = getBankMap();
    const targetSet =
      Array.isArray(body.questionIds) && body.questionIds.length
        ? new Set(body.questionIds)
        : null;

    const targets = sub.answers.filter((a) => {
      if (a.type !== 'structured') return false;
      if (targetSet && !targetSet.has(a.id)) return false;
      return Boolean(String(a.text || '').trim() || a.photoFileName);
    });

    if (!targets.length) {
      res.status(400).json({ error: '没有可 AI 批改的已作答简答题' });
      return;
    }

    const results: Record<string, GradeStructuredOutput> = {};
    const errors: Array<{ questionId: string; error: string }> = [];

    let cursor = 0;
    const concurrency = Math.min(2, targets.length);
    async function worker() {
      while (cursor < targets.length) {
        const a = targets[cursor++];
        const q = bankMap.get(a.id);
        const imageDataUrl = a.photoFileName ? readPhotoAsDataUrl(a.photoFileName) : '';
        try {
          const out = await gradeStructuredWithAi({
            promptEn: q?.promptEn || '',
            markSchemePoints: q?.markSchemePoints || [],
            modelAnswer: q?.modelAnswer,
            explanationEn: q?.explanationEn,
            maxMarks: Number(a.marks) || q?.marks || 1,
            studentAnswer: a.text || (imageDataUrl ? '（答案见手写照片）' : ''),
            studentImageBase64: imageDataUrl || undefined,
            textConfig: effectiveText,
            visionConfig: effectiveVision,
          });
          results[a.id] = out;
        } catch (err) {
          errors.push({
            questionId: a.id,
            error: err instanceof Error ? err.message : '批改失败',
          });
        }
      }
    }

    await Promise.all(Array.from({ length: concurrency }, () => worker()));
    res.json({ results, errors });
  });

  // 学生端：按短码拉取云端作业
  app.get('/api/classroom/homework/:code', (req: Request, res: Response) => {
    const codeOrId = String(req.params.code || '').trim();
    const upper = codeOrId.toUpperCase();
    const store = readClassroomStore();
    const a = store.assignments.find(
      (item) => item.shortCode === upper || item._id === codeOrId
    );
    if (!a) {
      res.status(404).json({ error: '未找到该云端作业，请确认 HW-XXXXXX 作业码是否正确' });
      return;
    }
    const bankMap = getBankMap();
    const questions = a.questionIds
      .map((qid) => bankMap.get(qid))
      .filter((q): q is Question => Boolean(q))
      .map((q) => {
        const cleaned = stripAnswer(q);
        if (a.antiCheat) {
          delete cleaned.markSchemePoints;
          delete cleaned.msImageUrls;
          delete cleaned.modelAnswer;
        }
        return cleaned;
      });
    const user = getAuthenticatedUser(req);
    const studentName = user ? store.studentNames[user.id] || user.displayName || '' : '';
    res.json({
      assignment: {
        _id: a._id,
        shortCode: a.shortCode,
        title: a.title,
        teacherName: a.teacherName,
        teacherNote: a.teacherNote,
        className: a.className,
        antiCheat: a.antiCheat,
        durationSeconds: a.durationSeconds,
        questionCount: questions.length,
        createdAt: a.createdAt,
      },
      questions,
      studentName,
    });
  });

  // 学生端：交卷提交作业给老师
  app.post('/api/classroom/homework/submit', (req: Request, res: Response) => {
    const user = getAuthenticatedUser(req);
    if (!user) {
      res.status(401).json({ error: '请先登录账号再提交作业给老师' });
      return;
    }
    const store = readClassroomStore();
    const body = (req.body ?? {}) as {
      assignmentId?: string;
      studentName?: string;
      usedSeconds?: number;
      answers?: Array<{
        id?: string;
        choice?: string;
        text?: string;
        photoDataUrl?: string;
        awardedMarks?: number | null;
      }>;
    };
    const assignmentId = String(body.assignmentId || '').trim();
    const a = store.assignments.find((x) => x._id === assignmentId);
    if (!a) {
      res.status(404).json({ error: '该云端作业已不存在' });
      return;
    }
    const studentName = String(body.studentName || '').trim().slice(0, 20);
    if (!studentName) {
      res.status(400).json({ error: '请先填写你的真实姓名，方便老师查看' });
      return;
    }
    store.studentNames[user.id] = studentName;

    const bankMap = getBankMap();
    const incomingMap = new Map<string, NonNullable<typeof body.answers>[number]>();
    for (const item of body.answers ?? []) {
      if (item && item.id) incomingMap.set(item.id, item);
    }

    let earnedMarks = 0;
    let totalMarks = 0;
    let mcqTotal = 0;
    let mcqCorrect = 0;
    let structuredCount = 0;
    let structuredScored = 0;
    const wrongQuestionIds: string[] = [];

    const existing = store.submissions.find(
      (s) => s.assignmentId === a._id && s.studentId === user.id
    );
    const prevPhotoMap = new Map<string, string>();
    if (existing) {
      for (const pa of existing.answers) {
        if (pa.photoFileName) prevPhotoMap.set(pa.id, pa.photoFileName);
      }
    }

    const answers: SubmissionAnswerItem[] = a.questionIds.map((qid) => {
      const q = bankMap.get(qid);
      const inc = incomingMap.get(qid) ?? {};
      const marks = q?.marks ?? 0;
      totalMarks += marks;

      if (q?.type === 'mcq') {
        mcqTotal += 1;
        const choice = String(inc.choice || '');
        const correct = Boolean(choice && choice === q.correctOption);
        if (correct) {
          mcqCorrect += 1;
          earnedMarks += marks;
        } else {
          wrongQuestionIds.push(qid);
        }
        return {
          id: qid,
          type: 'mcq',
          marks,
          choice,
          correct,
          awardedMarks: correct ? marks : 0,
        };
      }

      structuredCount += 1;
      const text = String(inc.text || '').slice(0, 2000);
      let photoFileName = prevPhotoMap.get(qid) || '';
      const photoRaw = String(inc.photoDataUrl || (inc as { photoBase64?: string }).photoBase64 || '');
      if (photoRaw) {
        photoFileName = savePhotoDataUrl(photoRaw);
      }
      const hasScore = typeof inc.awardedMarks === 'number' && Number.isFinite(inc.awardedMarks);
      let awarded: number | null = null;
      if (hasScore) {
        awarded = Math.max(0, Math.min(marks, Math.round(inc.awardedMarks as number)));
        structuredScored += 1;
        earnedMarks += awarded;
        if (awarded < Math.ceil(marks * 0.6)) wrongQuestionIds.push(qid);
      } else {
        wrongQuestionIds.push(qid);
      }
      return {
        id: qid,
        type: 'structured',
        marks,
        text,
        photoFileName,
        correct: awarded !== null ? awarded >= Math.ceil(marks * 0.6) : null,
        awardedMarks: awarded,
      };
    });

    const percentage = totalMarks ? Math.round((earnedMarks / totalMarks) * 100) : 0;
    const estimatedGrade = estimateGrade(percentage);
    const now = Date.now();
    const usedSeconds = Math.max(0, Math.round(Number(body.usedSeconds) || 0));

    let submissionId: string;
    if (existing) {
      submissionId = existing._id;
      existing.studentName = studentName;
      existing.answers = answers;
      existing.totalMarks = totalMarks;
      existing.earnedMarks = earnedMarks;
      existing.percentage = percentage;
      existing.estimatedGrade = estimatedGrade;
      existing.mcqTotal = mcqTotal;
      existing.mcqCorrect = mcqCorrect;
      existing.structuredCount = structuredCount;
      existing.structuredScored = structuredScored;
      existing.wrongQuestionIds = wrongQuestionIds;
      existing.usedSeconds = usedSeconds;
      existing.submitCount += 1;
      existing.updatedAt = now;
    } else {
      submissionId = `sub_${crypto.randomBytes(6).toString('hex')}`;
      store.submissions.push({
        _id: submissionId,
        assignmentId: a._id,
        assignmentTitle: a.title,
        shortCode: a.shortCode,
        teacherId: a.teacherId,
        teacherName: a.teacherName,
        classId: a.classId,
        className: a.className,
        studentId: user.id,
        studentName,
        answers,
        totalMarks,
        earnedMarks,
        percentage,
        estimatedGrade,
        mcqTotal,
        mcqCorrect,
        structuredCount,
        structuredScored,
        wrongQuestionIds,
        usedSeconds,
        submitCount: 1,
        teacherReviewed: false,
        teacherComment: '',
        submittedAt: now,
        updatedAt: now,
      });
    }

    writeClassroomStore(store);
    res.json({
      ok: true,
      submissionId,
      earnedMarks,
      totalMarks,
      percentage,
      estimatedGrade,
      teacherName: a.teacherName,
    });
  });

  // 学生端：我的作业列表 & 单份批改详情
  app.get('/api/classroom/student/submissions', (req: Request, res: Response) => {
    const user = getAuthenticatedUser(req);
    if (!user) {
      res.status(401).json({ error: '请先登录账号' });
      return;
    }
    const store = readClassroomStore();
    const items = store.submissions
      .filter((s) => s.studentId === user.id)
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, 50)
      .map((s) => ({
        _id: s._id,
        assignmentId: s.assignmentId,
        shortCode: s.shortCode,
        assignmentTitle: s.assignmentTitle,
        teacherName: s.teacherName,
        className: s.className,
        earnedMarks: s.earnedMarks,
        totalMarks: s.totalMarks,
        percentage: s.percentage,
        estimatedGrade: s.estimatedGrade,
        usedSeconds: s.usedSeconds,
        submittedAt: s.submittedAt,
        teacherReviewed: s.teacherReviewed,
        teacherComment: s.teacherComment,
      }));
    res.json({ items });
  });

  app.get('/api/classroom/student/submissions/:id', (req: Request, res: Response) => {
    const user = getAuthenticatedUser(req);
    if (!user) {
      res.status(401).json({ error: '请先登录账号' });
      return;
    }
    const store = readClassroomStore();
    const sub = store.submissions.find(
      (s) => s._id === req.params.id && s.studentId === user.id
    );
    if (!sub) {
      res.status(404).json({ error: '提交记录不存在或无权查看' });
      return;
    }
    const bankMap = getBankMap();
    const answers = sub.answers.map((a) => {
      const q = bankMap.get(a.id);
      return {
        ...a,
        paperCode: q?.paperCode || '',
        questionNumber: q?.questionNumber || 0,
        subPart: q?.subPart || '',
        clippedImageUrls: q?.clippedImageUrls || [],
        msImageUrls: q?.msImageUrls || [],
        correctOption: q?.correctOption || null,
        markSchemePoints: q?.markSchemePoints || [],
        photoUrl: a.photoFileName ? `/api/classroom/uploads/${a.photoFileName}` : '',
      };
    });
    res.json({ submission: { ...sub, answers } });
  });

  // 题目 / 截图报错闭环
  app.post('/api/classroom/reports', (req: Request, res: Response) => {
    const user = getAuthenticatedUser(req);
    const userId = user?.id || 'anon';
    const body = (req.body ?? {}) as Record<string, unknown>;
    const questionId = String(body.questionId || '').trim().slice(0, 120);
    const reason = String(
      body.reason || (Array.isArray(body.reasons) ? body.reasons.join('、') : '') || ''
    )
      .trim()
      .slice(0, 60);
    if (!questionId || !reason) {
      res.status(400).json({ error: '缺少 questionId 或反馈原因' });
      return;
    }
    const store = readClassroomStore();
    const now = Date.now();
    const detail = String(body.detail || '').trim().slice(0, 300);
    const existing = store.reports.find(
      (r) => r.userId === userId && r.questionId === questionId && r.status === 'open'
    );
    if (existing) {
      if (!existing.reasons.includes(reason)) existing.reasons.push(reason);
      existing.reason = reason;
      if (detail) {
        existing.detail = detail;
        existing.latestDetail = detail;
      }
      existing.count += 1;
      existing.lastReportAt = now;
      existing.updatedAt = now;
      writeClassroomStore(store);
      res.json({ ok: true, merged: true, reportId: existing._id, count: existing.count });
      return;
    }

    const doc: QuestionReportRecord = {
      _id: `rep_${crypto.randomBytes(6).toString('hex')}`,
      userId,
      questionId,
      reason,
      reasons: [reason],
      detail,
      latestDetail: detail,
      paperCode: String(body.paperCode || '').trim().slice(0, 60),
      questionNumber: Number(body.questionNumber) || 0,
      subPart: String(body.subPart || '').trim().slice(0, 20),
      type: String(body.type || '').trim().slice(0, 20),
      pageSource: String(body.pageSource || '').trim().slice(0, 20),
      clippedImageUrls: Array.isArray(body.clippedImageUrls)
        ? body.clippedImageUrls.map(String).slice(0, 10)
        : [],
      msImageUrls: Array.isArray(body.msImageUrls) ? body.msImageUrls.map(String).slice(0, 10) : [],
      status: 'open',
      count: 1,
      createdAt: now,
      updatedAt: now,
      lastReportAt: now,
    };
    store.reports.push(doc);
    writeClassroomStore(store);
    res.json({ ok: true, merged: false, reportId: doc._id, count: 1 });
  });

  app.get('/api/classroom/reports', (req: Request, res: Response) => {
    const store = readClassroomStore();
    const teacher = requireTeacher(req, res, store);
    if (!teacher) return;
    const statusFilter = typeof req.query.status === 'string' ? req.query.status.trim() : 'all';

    const byQ = new Map<
      string,
      {
        questionId: string;
        paperCode: string;
        questionNumber: number;
        subPart: string;
        type: string;
        clippedImageUrls: string[];
        msImageUrls: string[];
        count: number;
        reasons: string[];
        latestDetail: string;
        latestNote: string;
        status: 'open' | 'resolved' | 'ignored';
        openCount: number;
        lastReportAt: number;
      }
    >();

    for (const r of store.reports) {
      if (statusFilter !== 'all' && r.status !== statusFilter) continue;
      let item = byQ.get(r.questionId);
      if (!item) {
        item = {
          questionId: r.questionId,
          paperCode: r.paperCode,
          questionNumber: r.questionNumber,
          subPart: r.subPart,
          type: r.type,
          clippedImageUrls: r.clippedImageUrls,
          msImageUrls: r.msImageUrls,
          count: 0,
          reasons: [],
          latestDetail: '',
          latestNote: '',
          status: 'resolved',
          openCount: 0,
          lastReportAt: 0,
        };
        byQ.set(r.questionId, item);
      }
      item.count += r.count || 1;
      if (r.lastReportAt >= item.lastReportAt) {
        item.lastReportAt = r.lastReportAt;
        if (r.latestDetail) item.latestDetail = r.latestDetail;
      }
      for (const rs of r.reasons) {
        if (rs && !item.reasons.includes(rs)) item.reasons.push(rs);
      }
      if (r.note) item.latestNote = r.note;
      if (r.status === 'open') {
        item.status = 'open';
        item.openCount += 1;
      }
    }

    const items = Array.from(byQ.values()).sort((a, b) => {
      if ((a.status === 'open') !== (b.status === 'open')) return a.status === 'open' ? -1 : 1;
      return b.count - a.count || b.lastReportAt - a.lastReportAt;
    });

    res.json({
      items,
      total: items.length,
      openCount: items.filter((i) => i.status === 'open').length,
    });
  });

  app.post('/api/classroom/reports/resolve', (req: Request, res: Response) => {
    const store = readClassroomStore();
    const teacher = requireTeacher(req, res, store);
    if (!teacher) return;
    const body = (req.body ?? {}) as { questionId?: string; status?: string; note?: string };
    const questionId = String(body.questionId || '').trim();
    const status = body.status === 'ignored' ? 'ignored' : 'resolved';
    if (!questionId) {
      res.status(400).json({ error: '缺少 questionId' });
      return;
    }
    const note = String(body.note || '').trim().slice(0, 300);
    const now = Date.now();
    let updated = 0;
    for (const r of store.reports) {
      if (r.questionId === questionId && r.status === 'open') {
        r.status = status;
        r.note = note;
        r.resolvedAt = now;
        r.resolvedBy = teacher.userId;
        r.updatedAt = now;
        updated += 1;
      }
    }
    writeClassroomStore(store);
    res.json({ ok: true, updated, status, questionId });
  });
}
