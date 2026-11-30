// Mark Scheme weighted item parser for CAIE 9701 structured questions.
// Mirrors miniprogram/utils/markscheme.js.

export interface MarkSchemePointItem {
  subLabel: string;
  text: string;
  rawText?: string;
  marks: number;
  explicit: boolean;
  alternative?: boolean;
  multiElement?: boolean;
  isHint?: boolean;
  tableResidue?: boolean;
  residueRows?: number;
  logic?: string;
  scoreOptions: number[];
}

const SUB_PREFIX_RE =
  /^\s*(?:question\s*)?(\d+\s*\(\s*[a-z]\s*\)(?:\s*\(\s*(?:[ivx]+|\d+)\s*\))?)\s*(.*)$/i;

const HEADER_RE =
  /^\s*(?:question\s*)?\d+\s*\(\s*[a-z]\s*\)(?:\s*\(\s*(?:[ivx]+|\d+)\s*\))?\s*(?:marks?|total)?\s*(?:[\[(]\s*\d{1,2}\s*[\])]|\d{1,2})?\s*(?:marks?)?\s*$/i;

const LABEL_RE =
  /^\s*(?:question\s*)?\d+\s*\(\s*[a-z]\s*\)(?:\s*\(\s*(?:[ivx]+|\d+)\s*\))?\s*/i;

const DIVIDER_RE = /^\s*(?:route\s*\d+|method\s*\d+|either|alternative(?:\s+method)?)\s*:?\s*$/i;
const ZERO_MARK_RE = /(?:=|–|-|:|\bor\b)\s*0\s*marks?\b|\[\s*0\s*\]\s*$/i;

export function isSectionHeader(point: string): boolean {
  return HEADER_RE.test(String(point || ''));
}

export function isAlternative(point: string): boolean {
  return /^\s*\(?\s*or\b/i.test(String(point || ''));
}

function stripLabel(point: string): string {
  return String(point || '').replace(LABEL_RE, '').trim();
}

function extractTrailingSubTotal(text: string, maxMarks: number): { body: string; total: number | null } {
  const m = String(text || '').match(/^(.*?)(?:\s+)([1-9])\s*$/);
  if (!m) return { body: String(text || ''), total: null };
  const before = m[1].trim();
  const num = Number(m[2]);
  if (maxMarks && num > maxMarks) return { body: String(text || ''), total: null };
  // 注意：这条不能用 /i，否则 [A-Z] 会匹配任意小写字母，"... in the middle 2" 里的 2 就剥不掉
  if (/[A-Z][a-z]?\s*$/.test(before)) {
    return { body: String(text || ''), total: null };
  }
  if (
    /(?:[1-7][spdf]|\([a-z0-9]{1,3}\)|cm|dm|mol|pH|×\s*10|10|\^|–|-|\+|\/|:|=|to|group|period|order|peak|bond|position|carbon|correct|mark|marks|step|electron|electrons)\s*$/i.test(
      before
    )
  ) {
    return { body: String(text || ''), total: null };
  }
  return { body: before, total: num };
}

function extractExplicitMarks(text: string, maxMarks: number): number {
  const s = String(text || '');
  if (ZERO_MARK_RE.test(s)) return 0;
  const isPerBulletRule = /\b(?:for\s+each|each\s+correct|one\s+mark\s+each)\b/i.test(s);
  let maxM = 0;
  let m: RegExpExecArray | null;
  const re1 = /\[\s*([1-9])\s*\]/g;
  while ((m = re1.exec(s))) maxM = Math.max(maxM, Number(m[1]));
  if (!isPerBulletRule) {
    const re2 = /\b([1-9])\s*marks?\b/gi;
    while ((m = re2.exec(s))) maxM = Math.max(maxM, Number(m[1]));
  }
  const leadMultiM = s.match(/^\s*(M[1-9](?:\s*(?:\/|&|\+|,|and)\s*M[1-9])+)\b/i);
  if (leadMultiM) {
    const count = (leadMultiM[1].match(/M[1-9]/gi) || []).length;
    maxM = Math.max(maxM, count);
  }
  return maxMarks ? Math.min(maxMarks, maxM) : maxM;
}

function buildScoreOptions(marks: number): number[] {
  if (marks < 2) return [];
  const opts: number[] = [];
  for (let i = 0; i <= marks; i += 1) opts.push(i);
  return opts;
}

// ---------------- MS 文本还原 ----------------
// 题库 markSchemePoints 由 PDF 抽取而来，化学式被打散成「C l」「H +」「cm 3」「3 o」这类形态，
// 直接展示学生读不懂。这里做保守还原：只动能确定的化学写法，动不了的原样保留。

const ELEMENT_SET = new Set(
  (
    'H He Li Be B C N O F Ne Na Mg Al Si P S Cl Ar K Ca Sc Ti V Cr Mn Fe Co Ni Cu Zn Ga Ge ' +
    'As Se Br Kr Rb Sr Y Zr Nb Mo Tc Ru Rh Pd Ag Cd In Sn Sb Te I Xe Cs Ba La Ce Pr Nd Pm Sm ' +
    'Eu Gd Tb Dy Ho Er Tm Yb Lu Hf Ta W Re Os Ir Pt Au Hg Tl Pb Bi'
  ).split(' ')
);

const SUB_DIGITS: Record<string, string> = {
  '0': '₀', '1': '₁', '2': '₂', '3': '₃', '4': '₄', '5': '₅', '6': '₆', '7': '₇', '8': '₈', '9': '₉',
};
const SUP_CHARS: Record<string, string> = {
  '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹',
  '+': '⁺', '-': '⁻', '–': '⁻', '−': '⁻',
};

function toSubscript(n: string | number): string {
  return String(n).split('').map((c) => SUB_DIGITS[c] ?? c).join('');
}

function toSuperscript(s: string): string {
  return String(s).split('').map((c) => SUP_CHARS[c] ?? c).join('');
}

/**
 * 把 PDF 抽取后被打散的化学写法还原成可读形式：
 * `3 o carbocations` → `3°`、`H +` → `H⁺`、`Ca 2+` → `Ca²⁺`、
 * `C l` → `Cl`、`C 4 H 9` → `C₄H₉`、`cm 3` → `cm³`、`dm –3` → `dm⁻³`。
 * 仅做高置信替换，普通英文句子（`4 correct`、`2 marks`、`pH 13`）保持原样。
 */
export function normalizeChemText(input: string | null | undefined): string {
  let s = String(input ?? '');
  if (!s) return '';

  // 1) 度数：`3 o carbocations` → `3°`（排除 "3 or" / "2 of" 这类虚词）
  s = s.replace(/(^|[\s(])([1-6])\s+[oO°º]\s+([A-Za-z][A-Za-z-]*)/g, (all, pre, n, word) => {
    if (/^(?:or|of|on|off|only|other|one|once|order|oxidation|onwards)$/i.test(word)) return all;
    return `${pre}${n}° ${word}`;
  });

  // 2) 被空格拆开的元素符号：`C l` → `Cl`、`A l` → `Al`
  s = s.replace(/([A-Z])\s+([a-z])(?=[\s()\[\]{},.;:+–\-−→/]|$)/g, (all, a, b) =>
    ELEMENT_SET.has(a + b) ? a + b : all
  );

  // 2.5) 电子排布：`1s 2 2s 2 2p 6` → `1s² 2s² 2p⁶`
  s = s.replace(/([1-7][spdf])\s+(\d{1,2})(?=\s|[.,;)]|$)/g, (_all, orb, num) => orb + toSuperscript(num));

  // 3) 元素符号后的数字变成下标
  s = s.replace(
    /(?<![a-z])([A-Z][a-z]?)\s+(\d{1,3})(?=\s*(?:[A-Z]|[)\]},.;:→/•●-]|\s*$))/g,
    (all, el, num) => (ELEMENT_SET.has(el) ? el + toSubscript(num) : all)
  );

  // 3.5) 化学式内部：`K₂Cr₂O 7` → `O₇`、`NH 3` → `NH₃`
  s = s.replace(/([₀-₉])\s*([A-Z][a-z]?)\s+(\d{1,3})(?=\s|[.,;+–-]|$)/g,
    (_all, prev, el, num) => prev + el + toSubscript(num));
  s = s.replace(/([A-Z][a-z]?)([A-Z][a-z]?)\s+(\d{1,3})(?=\s|[.,;+–-]|$)/g,
    (all, a, b, num) => (ELEMENT_SET.has(a) && ELEMENT_SET.has(b) ? a + b + toSubscript(num) : all));

  // 4) 电荷变成上标：`Ca 2+` → `Ca²⁺`、`H +` → `H⁺`、`S 2 –` → `S²⁻`
  s = s.replace(
    /([A-Z][a-z]?)\s*(\d?)\s*([+–\-−])(?=\s*(?:\(\s*(?:g|aq|l|s)\s*\)|[),.;:/]|→|\s+[a-z]|$))/g,
    (all, el, num, sign) =>
      ELEMENT_SET.has(el) ? el + toSuperscript(num + (sign === '+' ? '+' : '-')) : all
  );

  // 4.5) 下标之后的电荷：`NH₄ +` → `NH₄⁺`
  s = s.replace(/([₀-₉])\s*([+–\-−])(?=\s*(?:[.,;)]|→|$))/g,
    (_all, sub, sign) => sub + toSuperscript(sign === '+' ? '+' : '-'));

  // 5) 体积/浓度单位指数
  s = s.replace(/\b(cm|dm|mm|nm|mol)\s+3\b/g, '$1³');
  s = s.replace(/\b(cm|dm|mm|nm|mol)\s*[–\-−]\s*3\b/g, '$1⁻³');

  // 6) 化学式内部空格压缩，但要区分 `COOH` 与 `OR` / `AND`
  s = s.replace(/([₀-₉⁰-⁹⁺⁻])\s+(?=\()/g, '$1');
  s = s.replace(/([₀-₉⁰-⁹⁺⁻])\s+([A-Z][a-z]?)([A-Za-z]?)/g, (all, prev, el1, el2) => {
    if (!el2) return ELEMENT_SET.has(el1) ? prev + el1 : all;
    if (ELEMENT_SET.has(el1 + el2)) return prev + el1;
    if (ELEMENT_SET.has(el1) && ELEMENT_SET.has(el2)) return prev + el1 + el2;
    return all;
  });

  // 5.5) PDF 字距造成的拆词
  s = s.replace(/([a-z])-\s+([a-z])/g, '$1-$2');
  s = s.replace(/\bsp\s?([23])\b/g, (_all, n) => 'sp' + toSuperscript(n));
  s = s.replace(/\b(\d)\s+(st|nd|rd|th)\b/gi, '$1$2');
  s = s.replace(
    /\b(orbital|electron|ion|atom|shell|bond|proton|neutron|molecule)s? s(?=\s+[A-Za-z]{2,}|[.,;)]|$)/g,
    (_all, word) => word + 's'
  );

  // 6.2) 电荷后的空格：`(Cu⁺ /Ag⁺ )` → `(Cu⁺/Ag⁺)`
  s = s.replace(/([⁺⁻])\s+(?=[/,)])/g, '$1');

  // 6.5) 电子电荷
  s = s.replace(/\be\s*\(\s*[–\-−]\s*\)/g, 'e⁻');

  // 7) 自由基点统一
  s = s.replace(/●/g, '•');

  return s.replace(/\s{2,}/g, ' ').trim();
}

// 仅有图表 / 结构式的单元格抽取后只剩 `OR` / `AND` / 斜杠这类连接词，它们不是得分点内容
const MEANINGLESS_WORDS = /\b(?:or|and|either|both|none|any)\b/gi;

export function isMeaninglessText(text: string | null | undefined): boolean {
  const rest = String(text ?? '')
    .replace(/\[\s*[1-9]\s*\]/g, ' ')
    .replace(MEANINGLESS_WORDS, ' ')
    .replace(/[•·●▪✓✔✗✘×√/\\,.;:!?()[\]{}<>—–\-=+'"“”‘’]/g, ' ')
    .replace(/\s+/g, '')
    .trim();
  return !rest;
}

export const NO_TEXT_POINT_HINT = '仅图示，请对照上方 MS 截图自评';

/** 去掉分值标记 `[1]` / `[2]`，保留 `[Cu(H₂O)₆]` 这类配位式 */
export function stripMarkTags(text: string | null | undefined): string {
  return String(text ?? '')
    .replace(/\s*\[\s*[1-9]\s*\]/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

/**
 * 判断一组 MS 行是不是「表格被拍平」的残留：
 * 原表格里有 `( ) ( ) ( )` 空单元格矩阵或 `✓ ✓ ✓` 勾选矩阵，
 * 抽取后每行都变成一条看似独立的答案，实际只是表格的一行。
 */
export function looksLikeTableResidue(lines: string[]): boolean {
  const arr = (lines || []).map((s) => String(s || '').trim()).filter(Boolean);
  if (arr.length < 3) return false;
  const hasMatrix = arr.some(
    (s) => /(?:\(\s*\)\s*){3,}/.test(s) || /(?:[✓✔]\s*){3,}/.test(s)
  );
  if (!hasMatrix) return false;
  // 组里还有成句的有效描述时，说明是正常要点，不能折叠
  const hasSentence = arr.some(
    (s) => (s.match(/[A-Za-z]{3,}/g) || []).length >= 8 || s.length >= 70
  );
  return !hasSentence;
}

/**
 * 按 `[n]` 标记把 MS 行重建成「一行 = 一个得分点」。
 * PDF 表格里一个单元格常被抽成多行（续行没有分值标记），
 * 若按行拆点会把 2 分的题拆成 3、4 个得分点。
 */
export function mergePointLines(lines: string[]): string[] {
  const src = (lines || []).filter((x) => String(x || '').trim());
  if (!src.length) return [];

  const hasTag = (v: string): boolean => /\[\s*[1-9]\s*\]/.test(String(v || ''));
  const isBullet = (v: string): boolean => /^\s*[•·●▪]\s*/.test(String(v || ''));
  const isStep = (v: string): boolean => /^\s*M[1-9]\s*(?:[:.)]\s*|\s)\S/i.test(String(v || ''));

  const tagTotal = src.reduce((acc, ln) => acc + (String(ln).match(/\[\s*[1-9]\s*\]/g) || []).length, 0);
  const hasStruct = tagTotal > 0 || src.some(isBullet) || src.some(isStep);
  if (!hasStruct) return src.slice();

  let intro = '';
  const body = src.slice();
  const firstBullet = body.findIndex(isBullet);
  if (firstBullet > 0) {
    const head = body.slice(0, firstBullet);
    if (!head.some(hasTag)) {
      intro = head.join(' ').replace(/\s+/g, ' ').trim();
      body.splice(0, firstBullet);
    }
  }

  const out: string[] = [];
  let pending = '';
  for (const raw of body) {
    let ln = String(raw || '').trim();
    if (!ln) continue;
    ln = ln.replace(/\[\s*([1-9])\s*\]\s+\d{1,2}\s*$/, '[$1]');

    if (hasTag(ln)) {
      const text = pending ? `${pending} ${ln}` : ln;
      pending = '';
      const re = /\[\s*([1-9])\s*\]/g;
      let last = 0;
      let m: RegExpExecArray | null;
      while ((m = re.exec(text))) {
        const piece = text.slice(last, m.index).trim();
        if (piece) out.push(`${piece} [${m[1]}]`);
        last = re.lastIndex;
      }
      pending = text.slice(last).trim();
      continue;
    }

    if (isBullet(ln) || isStep(ln)) {
      if (pending) out.push(pending);
      pending = ln;
      continue;
    }

    pending = pending ? `${pending} ${ln}` : ln;
  }
  if (pending) out.push(pending);

  if (!out.length) return [];
  if (intro) out[0] = `${intro} — ${out[0]}`;
  return out;
}

export function parseMarkSchemeItems(rawPoints: string[], maxMarks: number): MarkSchemePointItem[] {
  const cap = Number(maxMarks) || 0;
  const groups: Array<{ label: string; declaredTotal: number | null; lines: string[] }> = [];
  let cur: { label: string; declaredTotal: number | null; lines: string[] } = {
    label: '',
    declaredTotal: null,
    lines: [],
  };

  for (const r of rawPoints || []) {
    const s = String(r || '').trim();
    if (!s) continue;
    const sm = s.match(SUB_PREFIX_RE);
    if (sm) {
      if (cur.label || cur.lines.length) groups.push(cur);
      const label = sm[1].replace(/\s+/g, '');
      const rest = sm[2].trim();
      const onlyNum = rest.match(
        /^(?:marks?|total)?\s*(?:[\[(]\s*(\d{1,2})\s*[\])]|(\d{1,2}))\s*(?:marks?)?$/i
      );
      if (onlyNum) {
        cur = { label, declaredTotal: Number(onlyNum[1] || onlyNum[2]), lines: [] };
      } else if (/^n\/a$/i.test(rest) || /removed from the question paper/i.test(rest)) {
        cur = { label, declaredTotal: 0, lines: [] };
      } else {
        const leadNum = rest.match(/^([1-9])\s+(.+)$/);
        if (leadNum && Number(leadNum[1]) <= (cap || 9) && /\[|mark|\bM1\b/i.test(leadNum[2])) {
          cur = {
            label,
            declaredTotal: Number(leadNum[1]),
            lines: [leadNum[2].trim()],
          };
        } else {
          const tr = extractTrailingSubTotal(rest, cap);
          cur = {
            label,
            declaredTotal: tr.total,
            lines: tr.body ? [tr.body] : [],
          };
        }
      }
    } else if (isAlternative(s)) {
      if (cur.lines.length) cur.lines[cur.lines.length - 1] += ' / ' + stripLabel(s);
      else cur.lines.push(stripLabel(s));
    } else {
      cur.lines.push(s);
    }
  }
  if (cur.label || cur.lines.length) groups.push(cur);

  const items: MarkSchemePointItem[] = [];
  function pushItem(
    subLabel: string,
    text: string,
    marks: number,
    explicit: boolean,
    isHint = false
  ) {
    const m = cap ? Math.min(cap, Math.max(1, Number(marks) || 1)) : Math.max(1, Number(marks) || 1);
    const rawBody = String(text || '');
    // 展示用清洗后的文本，判定仍用原文（`/`、`,`、`and` 结构不受清洗影响）
    const body = normalizeChemText(stripMarkTags(rawBody));
    const alternative =
      !isHint && /(?:\s\/\s|\s+or\s+)/i.test(rawBody) && !/\bor\s+\d+\s*correct/i.test(rawBody);
    const pieces = rawBody.split(/(?:,\s*|\s+and\s+)/i).filter((x) => String(x || '').trim());
    const multiElement = !isHint && m === 1 && !alternative && pieces.length >= 2;
    items.push({
      subLabel: subLabel || '',
      text: body,
      rawText: rawBody,
      isHint,
      marks: m,
      explicit,
      alternative,
      multiElement,
      scoreOptions: buildScoreOptions(m),
    });
  }

  for (const g of groups) {
    if (g.declaredTotal === 0) continue;
    // 整组是表格矩阵残留：没有可勾选的文字得分点，先记一条占位，分数稍后统一分配
    if (looksLikeTableResidue(g.lines)) {
      pushItem(g.label, NO_TEXT_POINT_HINT, Math.max(1, g.lines.length), true, true);
      const added = items[items.length - 1];
      added.tableResidue = true;
      added.residueRows = g.lines.length;
      continue;
    }
    // 先按 `[n]` 标记把单元格内的续行拼回同一个得分点（PDF 表格换行会把 1 个点抽成多行）
    const merged = mergePointLines(
      g.lines.filter((ln) => !DIVIDER_RE.test(ln) && !ZERO_MARK_RE.test(ln))
    );
    // 丢掉只剩 OR / AND / 勾选符号这类连接词的行：它们来自图表单元格，不是得分点内容
    const lines = merged.filter((ln) => !isMeaninglessText(ln));
    if (lines.length === 0) {
      if (g.declaredTotal && g.declaredTotal > 0) {
        const origin = g.lines
          .map((ln) => normalizeChemText(stripMarkTags(stripLabel(ln))))
          .filter((ln) => ln && !isMeaninglessText(ln))
          .join(' ');
        pushItem(g.label, origin || NO_TEXT_POINT_HINT, g.declaredTotal, true, !origin);
      }
      continue;
    }
    if (
      lines.length >= 2 &&
      !/\bM1\b/.test(lines[0]) &&
      /\bM1\b/.test(lines[1]) &&
      g.declaredTotal &&
      lines.length - 1 >= g.declaredTotal
    ) {
      const prefix = lines.shift()!;
      lines[0] = `${prefix} — ${lines[0]}`;
    }
    if (lines.length === 1) {
      const exp = extractExplicitMarks(lines[0], cap);
      const w = exp || g.declaredTotal || 1;
      pushItem(g.label, lines[0], w, Boolean(exp || g.declaredTotal));
    } else {
      const weights = lines.map((ln) => extractExplicitMarks(ln, cap));
      const hasMulti = weights.some((w) => w >= 2);
      if (hasMulti) {
        lines.forEach((ln, idx) => {
          pushItem(idx === 0 ? g.label : '', ln, weights[idx] || 1, weights[idx] > 0);
        });
      } else if (g.declaredTotal && g.declaredTotal > lines.length) {
        const base = Math.floor(g.declaredTotal / lines.length);
        let rem = g.declaredTotal % lines.length;
        lines.forEach((ln, idx) => {
          const w = base + (rem > 0 ? 1 : 0);
          if (rem > 0) rem -= 1;
          pushItem(idx === 0 ? g.label : '', ln, w, true);
        });
      } else {
        lines.forEach((ln, idx) => {
          pushItem(idx === 0 ? g.label : '', ln, 1, false);
        });
      }
    }
  }

  // 表格残留：多个占位合并成一条，分值按「整题剩余可分配分」给出
  const residueItems = items.filter((it) => it.tableResidue);
  if (residueItems.length) {
    const otherSum = items.reduce((acc, it) => acc + (it.tableResidue ? 0 : it.marks), 0);
    const rows = residueItems.reduce((acc, it) => acc + (Number(it.residueRows) || 0), 0);
    const remain = Math.max(1, (cap || 0) - otherSum);
    const label = residueItems[0]?.subLabel || '';
    for (let i = items.length - 1; i >= 0; i -= 1) {
      if (items[i].tableResidue) items.splice(i, 1);
    }
    pushItem(label, NO_TEXT_POINT_HINT, Math.min(remain, rows || remain), true, true);
  }

  const sum = items.reduce((acc, it) => acc + it.marks, 0);
  if (cap > 0 && sum < cap) {
    pushItem(
      items.length ? '其余得分点' : '官方 MS 核对',
      '对照上方官方 MS 截图核对剩余得分点',
      cap - sum,
      true
    );
  }
  return items;
}

export function computeWeightedScore(
  items: MarkSchemePointItem[],
  pointScores: number[] | Record<number, number> | undefined,
  maxMarks: number
): number {
  let sum = 0;
  items.forEach((it, idx) => {
    const val = Array.isArray(pointScores)
      ? Number(pointScores[idx]) || 0
      : pointScores && typeof pointScores === 'object'
        ? Number(pointScores[idx]) || 0
        : 0;
    sum += Math.max(0, Math.min(Number(it.marks) || 1, Math.round(val)));
  });
  const cap = Number(maxMarks) || 0;
  return cap > 0 ? Math.min(cap, sum) : sum;
}

export function allocateScoreToPoints(items: MarkSchemePointItem[], targetScore: number): number[] {
  let left = Math.max(0, Math.round(Number(targetScore) || 0));
  return items.map((it) => {
    const w = Number(it.marks) || 1;
    const give = Math.min(w, left);
    left -= give;
    return give;
  });
}

export function cleanMarkScheme(points: string[]): string[] {
  const out: string[] = [];
  for (const raw of points || []) {
    const text = String(raw || '').trim();
    if (!text) continue;
    if (isSectionHeader(text)) continue;
    if (isAlternative(text)) {
      if (out.length) {
        out[out.length - 1] = `${out[out.length - 1]} / ${stripLabel(text)}`;
      }
      continue;
    }
    const cleaned = stripLabel(text);
    if (cleaned) out.push(cleaned);
  }
  return out;
}
