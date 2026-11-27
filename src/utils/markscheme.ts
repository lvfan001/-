// Mark Scheme weighted item parser for CAIE 9701 structured questions.
// Mirrors miniprogram/utils/markscheme.js.

export interface MarkSchemePointItem {
  subLabel: string;
  text: string;
  marks: number;
  explicit: boolean;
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
  if (
    /(?:[A-Z][a-z]?|\)|cm|dm|mol|pH|×\s*10|10|\^|–|-|\+|\/|:|=|to|group|period|order|peak|bond|position|carbon|correct|mark|marks|step|electron|electrons)\s*$/i.test(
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
  function pushItem(subLabel: string, text: string, marks: number, explicit: boolean) {
    const m = cap ? Math.min(cap, Math.max(1, Number(marks) || 1)) : Math.max(1, Number(marks) || 1);
    items.push({
      subLabel: subLabel || '',
      text,
      marks: m,
      explicit,
      scoreOptions: buildScoreOptions(m),
    });
  }

  for (const g of groups) {
    if (g.declaredTotal === 0) continue;
    const lines = g.lines.filter((ln) => !DIVIDER_RE.test(ln) && !ZERO_MARK_RE.test(ln));
    if (lines.length === 0) {
      if (g.declaredTotal && g.declaredTotal > 0) {
        pushItem(g.label, '对照上方官方 MS 截图核对（作图/表格/结构式）', g.declaredTotal, true);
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
