import type {
  MockExamResult,
  MockPaperMode,
  QuestionStat,
  RevisionPlan,
} from '../src/types/chemistry.ts';

/**
 * 小程序 state ↔ 网页 progress 的无损映射层。
 *
 * 约定（与云函数 bridge.js 的合并规则保持一致）：
 * - 按题：records[qid].attempts 大者胜，相等取 lastAt 较新者；
 * - 模考：按 id 去重并集，保留最近 50 条；
 * - 考试日期：非默认优先；
 * - 小程序独有字段（pinHash / profile / history / legacy / wrongCount 等）一律不由网页端删除。
 */

export const DEFAULT_EXAM_DATE = '2027-05-15';
const MOCK_LIMIT = 50;

const GRADES = ['A*', 'A', 'B', 'C', 'D', 'E', 'U'] as const;

/**
 * 网页端 QuestionStat 只有 wrongCount，没有累计答对数；
 * 为了让小程序「正确率」不被拉低，桥接层额外携带 correct（仅服务端可见）。
 */
export type ProgressStat = QuestionStat & { correct?: number };

export interface ProgressPayload {
  statsMap: Record<string, ProgressStat>;
  mockHistory: MockExamResult[];
  revisionPlan: RevisionPlan | null;
  targetExamDate: string;
}

interface MiniRecord {
  attempts?: number;
  correct?: number;
  lastCorrect?: boolean;
  lastAt?: number;
  wrongCount?: number;
  consecutiveCorrect?: number;
  lastWrongAt?: number;
  type?: string;
  chapters?: number[];
  paperCode?: string;
  questionNumber?: number;
}

interface MiniMockRecord {
  id?: string;
  title?: string;
  mode?: string;
  createdAt?: number;
  usedSeconds?: number;
  durationSeconds?: number;
  totalMarks?: number;
  earnedMarks?: number;
  percentage?: number;
  estimatedGrade?: string;
  chapterBreakdown?: MockExamResult['chapterBreakdown'];
  questionIds?: string[];
  wrongQuestionIds?: string[];
}

export interface MiniStateLike {
  records?: Record<string, MiniRecord>;
  mockRecords?: MiniMockRecord[];
  examDate?: string;
  revisionPlan?: RevisionPlan;
  updatedAt?: number;
}

function isObj(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

function num(v: unknown, fallback = 0): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function toMs(v: unknown): number {
  if (!v) return 0;
  if (typeof v === 'number') return v > 1e11 ? v : v * 1000;
  const t = Date.parse(String(v));
  return Number.isNaN(t) ? 0 : t;
}

function toIso(ms: number, fallbackNow = false): string {
  const t = ms > 0 ? ms : fallbackNow ? Date.now() : 0;
  return new Date(t).toISOString();
}

function normalizePaperMode(raw: unknown): MockPaperMode {
  const s = String(raw || '').trim();
  const allowed: MockPaperMode[] = [
    'AS Mini Mock',
    'AS Full Mock',
    'A2 Mini Mock',
    'A2 Full Mock',
    'AS Real Paper Mock',
    'A2 Real Paper Mock',
    'Cross-Chapter Synthesis',
    'Paper 1 (MCQ)',
    'Paper 2/4 (Structured)',
    'Full Diagnostic Mock',
  ];
  if (allowed.includes(s as MockPaperMode)) return s as MockPaperMode;
  if (/^paper\s*(2|4)/i.test(s)) return 'Paper 2/4 (Structured)';
  if (/^paper\s*5/i.test(s)) return 'Full Diagnostic Mock';
  if (/^paper\s*1/i.test(s)) return 'Paper 1 (MCQ)';
  return 'AS Full Mock';
}

function normalizeGrade(raw: unknown): MockExamResult['estimatedGrade'] {
  const s = String(raw || '').trim().toUpperCase();
  if (s === 'A*') return 'A*';
  const hit = GRADES.find((g) => g === s);
  return (hit ?? 'U') as MockExamResult['estimatedGrade'];
}

/** 小程序 state → 网页 progress */
export function stateToProgress(input: unknown): ProgressPayload {
  const state = (isObj(input) ? input : {}) as MiniStateLike;
  const statsMap: Record<string, ProgressStat> = {};

  if (isObj(state.records)) {
    Object.keys(state.records as Record<string, MiniRecord>).forEach((id) => {
      const r = (state.records as Record<string, MiniRecord>)[id];
      if (!isObj(r)) return;
      const attempts = Math.max(0, num(r.attempts));
      if (!attempts) return;
      const correct = Math.min(attempts, Math.max(0, num(r.correct)));
      const lastAt = toMs(r.lastAt);
      statsMap[id] = {
        questionId: id,
        attempts,
        correct,
        wrongCount: Math.max(num(r.wrongCount), attempts - correct),
        lastAttemptAt: toIso(lastAt, true),
        lastWrongAt: r.lastWrongAt ? toIso(toMs(r.lastWrongAt)) : undefined,
        lastCorrect: !!r.lastCorrect,
        consecutiveCorrect: Math.max(0, num(r.consecutiveCorrect)),
        wrongHistory: [],
      };
    });
  }

  const mockHistory: MockExamResult[] = [];
  if (Array.isArray(state.mockRecords)) {
    state.mockRecords.forEach((m) => {
      if (!isObj(m) || !m.id) return;
      const total = Math.max(0, num(m.totalMarks));
      const earned = Math.max(0, num(m.earnedMarks));
      const createdAt = toMs(m.createdAt) || Date.now();
      mockHistory.push({
        id: String(m.id),
        title: String(m.title || '小程序模考').slice(0, 60),
        paperMode: normalizePaperMode(m.mode),
        completedAt: toIso(createdAt, true),
        durationSeconds: Math.max(0, num(m.usedSeconds ?? m.durationSeconds)),
        totalMarks: total,
        earnedMarks: earned,
        percentage:
          num(m.percentage) ||
          (total > 0 ? Math.round((earned / total) * 1000) / 10 : 0),
        estimatedGrade: normalizeGrade(m.estimatedGrade),
        chapterBreakdown: Array.isArray(m.chapterBreakdown) ? m.chapterBreakdown : [],
        questionIds: Array.isArray(m.questionIds) ? m.questionIds.map(String) : [],
        wrongQuestionIds: Array.isArray(m.wrongQuestionIds)
          ? m.wrongQuestionIds.map(String)
          : [],
      });
    });
  }
  mockHistory.sort((a, b) => toMs(b.completedAt) - toMs(a.completedAt));

  const examDate =
    typeof state.examDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(state.examDate)
      ? state.examDate
      : DEFAULT_EXAM_DATE;

  return {
    statsMap,
    mockHistory: mockHistory.slice(0, MOCK_LIMIT),
    revisionPlan: isObj(state.revisionPlan) ? (state.revisionPlan as unknown as RevisionPlan) : null,
    targetExamDate: examDate,
  };
}

/** 网页 progress → 提交给云函数的 patch（云函数负责与最新 state 合并） */
export function progressToBridgePatch(progress: ProgressPayload): Record<string, unknown> {
  const statsMap: Record<string, ProgressStat> = {};
  Object.entries(progress.statsMap ?? {}).forEach(([id, raw]) => {
    const stat = raw as ProgressStat;
    const attempts = Math.max(0, num(stat?.attempts));
    const wrongCount = Math.min(attempts, Math.max(0, num(stat?.wrongCount)));
    const correct =
      stat?.correct != null
        ? Math.max(0, Math.min(attempts, num(stat.correct)))
        : Math.max(0, attempts - wrongCount);
    statsMap[id] = { ...stat, questionId: id, attempts, wrongCount, correct };
  });
  return {
    statsMap,
    mockHistory: progress.mockHistory ?? [],
    revisionPlan: progress.revisionPlan ?? null,
    targetExamDate: progress.targetExamDate || DEFAULT_EXAM_DATE,
  };
}

function preferStat(a: ProgressStat, b: ProgressStat): ProgressStat {
  const aAt = toMs(a.lastAttemptAt);
  const bAt = toMs(b.lastAttemptAt);
  if (a.attempts > b.attempts) return a;
  if (b.attempts > a.attempts) return b;
  return aAt >= bAt ? a : b;
}

/** 两个网页账号（老账号 + 微信账号）的安全合并 */
export function mergeProgressPayloads(
  base: ProgressPayload,
  incoming: ProgressPayload
): { progress: ProgressPayload; mergedStats: number; mergedMocks: number } {
  const statsMap: Record<string, ProgressStat> = { ...(base.statsMap ?? {}) };
  let mergedStats = 0;
  Object.entries(incoming.statsMap ?? {}).forEach(([id, stat]) => {
    const prev = statsMap[id];
    if (!prev) {
      statsMap[id] = stat;
      mergedStats += 1;
      return;
    }
    const winner = preferStat(prev, stat);
    if (winner !== prev) {
      statsMap[id] = { ...prev, ...winner, wrongHistory: prev.wrongHistory ?? [] };
      mergedStats += 1;
    }
  });

  const byId = new Map<string, MockExamResult>();
  [...(base.mockHistory ?? []), ...(incoming.mockHistory ?? [])].forEach((m) => {
    const cur = byId.get(m.id);
    if (!cur || num(m.earnedMarks) >= num(cur.earnedMarks)) byId.set(m.id, m);
  });
  const mockHistory = Array.from(byId.values())
    .sort((a, b) => toMs(b.completedAt) - toMs(a.completedAt))
    .slice(0, MOCK_LIMIT);

  const baseDate = base.targetExamDate || DEFAULT_EXAM_DATE;
  const incomingDate = incoming.targetExamDate || DEFAULT_EXAM_DATE;
  const targetExamDate =
    incomingDate !== DEFAULT_EXAM_DATE ? incomingDate : baseDate;

  return {
    progress: {
      statsMap,
      mockHistory,
      revisionPlan: base.revisionPlan ?? incoming.revisionPlan ?? null,
      targetExamDate,
    },
    mergedStats,
    mergedMocks: mockHistory.length,
  };
}

/** 判断网页端是否已有真实进度（用于绑定微信时的冲突提示） */
export function progressSummary(progress: ProgressPayload | null | undefined): {
  attempts: number;
  questions: number;
  mocks: number;
} {
  const statsMap = progress?.statsMap ?? {};
  let attempts = 0;
  Object.values(statsMap).forEach((s) => {
    attempts += num(s?.attempts);
  });
  return {
    attempts,
    questions: Object.keys(statsMap).length,
    mocks: (progress?.mockHistory ?? []).length,
  };
}
