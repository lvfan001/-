import type { Question } from '../types/chemistry.ts';

export interface Booklet {
  id: string;
  index: number;
  title: string;
  count: number;
  mcqCount: number;
  structuredCount: number;
  totalMarks: number;
  questionIds: string[];
}

const BOOKLET_TARGET = 10; // 每册目标分值
const BOOKLET_MIN = 5; // 切分时当前册至少 5 分，避免碎册
const BOOKLET_MIN_SIZE = 2; // 每册至少 2 题，避免「1 题一册」
const BIG_MARKS = 8; // ≥8 分的大综合题单独成册

const DIFF_RANK: Record<string, number> = { Core: 0, Standard: 1, Challenging: 2 };

/**
 * 把某综合模块的跨章题切成约 10 分/册的题册。
 * 排序与小程序端 gen-cloud-data.ts 保持一致，保证两端题册划分一致。
 */
export function buildBooklets(moduleId: string, qs: Question[]): Booklet[] {
  const sorted = qs.slice().sort((a, b) => {
    const ra = DIFF_RANK[a.difficulty] ?? 1;
    const rb = DIFF_RANK[b.difficulty] ?? 1;
    if (ra !== rb) return ra - rb;
    if (a.type !== b.type) return a.type === 'mcq' ? -1 : 1;
    if ((a.marks ?? 0) !== (b.marks ?? 0)) return (a.marks ?? 0) - (b.marks ?? 0);
    return (b.year ?? 0) - (a.year ?? 0);
  });

  const books: Question[][] = [];
  let cur: Question[] = [];
  let sum = 0;
  const flush = () => {
    if (cur.length) {
      books.push(cur);
      cur = [];
      sum = 0;
    }
  };
  for (const q of sorted) {
    const m = Number(q.marks) || 1;
    if (m >= BIG_MARKS) {
      flush();
      books.push([q]);
      continue;
    }
    if (
      cur.length &&
      sum + m > BOOKLET_TARGET &&
      sum >= BOOKLET_MIN &&
      cur.length >= BOOKLET_MIN_SIZE
    ) {
      flush();
    }
    cur.push(q);
    sum += m;
  }
  flush();

  return books.map((bq, i) => ({
    id: `${moduleId}:${i + 1}`,
    index: i + 1,
    title: `第 ${i + 1} 册`,
    count: bq.length,
    mcqCount: bq.filter((q) => q.type === 'mcq').length,
    structuredCount: bq.filter((q) => q.type === 'structured').length,
    totalMarks: bq.reduce((s, q) => s + (Number(q.marks) || 1), 0),
    questionIds: bq.map((q) => q.id),
  }));
}

/** 题册完成判定：册内所有题均已作答过 */
export function isBookletDone(
  booklet: Booklet,
  statsMap: Record<string, { attempts?: number }>
): boolean {
  return (
    booklet.questionIds.length > 0 &&
    booklet.questionIds.every((id) => (statsMap[id]?.attempts ?? 0) > 0)
  );
}

// —— 章节自选：8 个预设分组（与小程序的 gen-cloud-data.ts 保持一致） ——
export interface SelfSelectPreset {
  id: string;
  titleZh: string;
  level: 'AS' | 'A2';
  chapterIds?: number[];
  topics?: string[];
  mode: 'cross' | 'single' | 'topic';
}

export const SELF_SELECT_PRESETS: SelfSelectPreset[] = [
  { id: 'ss-as-physical', titleZh: 'AS 物化', level: 'AS', chapterIds: [1, 2, 3, 4, 5, 6, 7, 8, 9], mode: 'cross' },
  { id: 'ss-as-inorganic', titleZh: 'AS 无机', level: 'AS', chapterIds: [10, 11, 12, 13], mode: 'cross' },
  { id: 'ss-as-organic', titleZh: 'AS 有机', level: 'AS', chapterIds: [14, 15, 16, 17, 18], mode: 'cross' },
  { id: 'ss-as-analytical', titleZh: 'AS 分化', level: 'AS', topics: ['ms', 'ir'], mode: 'topic' },
  { id: 'ss-a2-physical', titleZh: 'A2 物化', level: 'A2', chapterIds: [19, 20, 21, 22, 23], mode: 'cross' },
  { id: 'ss-a2-inorganic', titleZh: 'A2 无机', level: 'A2', chapterIds: [24], mode: 'single' },
  { id: 'ss-a2-organic', titleZh: 'A2 有机', level: 'A2', chapterIds: [25, 26, 27, 28, 29], mode: 'cross' },
  { id: 'ss-a2-analytical', titleZh: 'A2 分化', level: 'A2', chapterIds: [30], mode: 'single' },
];

export function selfSelectPool(questions: Question[], m: SelfSelectPreset): Question[] {
  if (m.mode === 'topic') {
    const ts = m.topics || [];
    return questions.filter((q) => (q.topics || []).some((t) => ts.includes(t)));
  }
  const ids = new Set(m.chapterIds || []);
  if (m.mode === 'single') {
    return questions.filter((q) => q.chapters.length === 1 && ids.has(q.chapters[0]));
  }
  return questions.filter((q) => q.chapters.length >= 2 && q.chapters.every((c) => ids.has(c)));
}

export function selfSelectCrossPool(questions: Question[], chapterIds: number[]): Question[] {
  const ids = new Set(chapterIds);
  return questions.filter((q) => q.chapters.length >= 2 && q.chapters.every((c) => ids.has(c)));
}
