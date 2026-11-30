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
// mode: union = 考试范围（并集，优先交叉题不足用范围题补足）；topic = 主题题（质谱/红外）
export interface SelfSelectPreset {
  id: string;
  titleZh: string;
  level: 'AS' | 'A2';
  chapterIds?: number[];
  topics?: string[];
  mode: 'union' | 'topic';
  /** 联动展示时章节的显示名覆盖（如 AS 分化：Ch03=MS only / Ch18=IR only） */
  chapterLabels?: Record<number, string>;
  /** 主题分组勾选章节时，章节 → 主题的映射（如 AS 分化 ch3→ms / ch18→ir） */
  chapterTopics?: Record<number, string>;
}

export const SELF_SELECT_PRESETS: SelfSelectPreset[] = [
  { id: 'ss-as-physical', titleZh: 'AS 物化', level: 'AS', chapterIds: [1, 2, 3, 4, 5, 6, 7, 8, 9], mode: 'union' },
  { id: 'ss-as-inorganic', titleZh: 'AS 无机', level: 'AS', chapterIds: [10, 11, 12, 13], mode: 'union' },
  { id: 'ss-as-organic', titleZh: 'AS 有机', level: 'AS', chapterIds: [14, 15, 16, 17, 18], mode: 'union' },
  { id: 'ss-as-analytical', titleZh: 'AS 分化', level: 'AS', topics: ['ms', 'ir'], mode: 'topic', chapterIds: [3, 18], chapterLabels: { 3: 'Ch 03（MS only）', 18: 'Ch 18（IR only）' }, chapterTopics: { 3: 'ms', 18: 'ir' } },
  { id: 'ss-a2-physical', titleZh: 'A2 物化', level: 'A2', chapterIds: [19, 20, 21, 22, 23], mode: 'union' },
  { id: 'ss-a2-inorganic', titleZh: 'A2 无机', level: 'A2', chapterIds: [24], mode: 'union' },
  { id: 'ss-a2-organic', titleZh: 'A2 有机', level: 'A2', chapterIds: [25, 26, 27, 28, 29], mode: 'union' },
  { id: 'ss-a2-analytical', titleZh: 'A2 分化', level: 'A2', chapterIds: [30], mode: 'union' },
];

/** 章节范围内的交叉题（章节标签 ⊆ 所选 且 ≥2 章）与范围题（涉及任一所选章节，并集） */
export function selfSelectPools(
  questions: Question[],
  chapterIds: number[]
): { cross: Question[]; union: Question[] } {
  const ids = new Set(chapterIds);
  const cross = questions.filter(
    (q) => q.chapters.length >= 2 && q.chapters.every((c) => ids.has(c))
  );
  const union = questions.filter((q) => q.chapters.some((c) => ids.has(c)));
  return { cross, union };
}

/** 预设分组的交叉题/范围题集合（topic 分组两者都取主题题） */
export function presetPools(
  questions: Question[],
  m: SelfSelectPreset
): { cross: Question[]; union: Question[] } {
  if (m.mode === 'topic') {
    const ts = m.topics || [];
    const pool = questions.filter((q) => (q.topics || []).some((t) => ts.includes(t)));
    return { cross: pool, union: pool };
  }
  return selfSelectPools(questions, m.chapterIds || []);
}

function shuffleArray<T>(arr: T[]): T[] {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const PAPER_DIFF_RANK: Record<string, number> = { Core: 0, Standard: 1, Challenging: 2 };

/**
 * 组卷：主体按比例混合（从范围题随机抽），交叉题优先作为压轴固定放最末；
 * 选择题排前（难度递进、同难度随机），简答排后（难度+分值递进），贴近真实考试。
 */
export function assembleSelfSelectPaper(
  cross: Question[],
  union: Question[],
  count: number
): Question[] {
  // 压轴交叉题：约每 20 题 1 道，优先取简答大题
  const anchorCount = Math.min(Math.max(Math.round(count / 20), 1), cross.length);
  const anchorCandidates = cross.filter((q) => q.type === 'structured');
  const anchors = shuffleArray(anchorCandidates.length ? anchorCandidates : cross).slice(
    0,
    anchorCount
  );
  const anchorIds = new Set(anchors.map((q) => q.id));
  // 主体：从范围题随机抽，扣除已选压轴，实现比例混合
  const body = shuffleArray(union.filter((q) => !anchorIds.has(q.id))).slice(
    0,
    count - anchors.length
  );

  const mcq = body
    .filter((q) => q.type === 'mcq')
    .sort(
      (a, b) =>
        (PAPER_DIFF_RANK[a.difficulty] ?? 1) - (PAPER_DIFF_RANK[b.difficulty] ?? 1) ||
        Math.random() - 0.5
    );
  const st = body
    .filter((q) => q.type === 'structured')
    .sort(
      (a, b) =>
        (PAPER_DIFF_RANK[a.difficulty] ?? 1) - (PAPER_DIFF_RANK[b.difficulty] ?? 1) ||
        (Number(a.marks) || 1) - (Number(b.marks) || 1)
    );
  const anchorSorted = anchors.slice().sort(
    (a, b) =>
      (PAPER_DIFF_RANK[a.difficulty] ?? 1) - (PAPER_DIFF_RANK[b.difficulty] ?? 1) ||
      (Number(a.marks) || 1) - (Number(b.marks) || 1)
  );
  return mcq.concat(st).concat(anchorSorted);
}
