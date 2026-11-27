// Pure local deterministic keyword self-check for CAIE 9701 structured answers.
// Mirrors miniprogram/utils/selfcheck.js.

const SUBSCRIPT_MAP: Record<string, string> = {
  '₀': '0',
  '₁': '1',
  '₂': '2',
  '₃': '3',
  '₄': '4',
  '₅': '5',
  '₆': '6',
  '₇': '7',
  '₈': '8',
  '₉': '9',
  '⁰': '0',
  '¹': '1',
  '²': '2',
  '³': '3',
  '⁴': '4',
  '⁵': '5',
  '⁶': '6',
  '⁷': '7',
  '⁸': '8',
  '⁹': '9',
  '⁺': '+',
  '⁻': '-',
  '⇌': ' <=> ',
  '→': ' -> ',
  'Δ': 'delta ',
  '°': ' deg ',
  '–': '-',
  '—': '-',
};

const CHEM_BILINGUAL_EQUIV: Array<[string, string[]]> = [
  ['放热', ['exothermic', 'releases heat', 'negative']],
  ['吸热', ['endothermic', 'absorbs heat', 'positive']],
  ['氧化', ['oxidation', 'oxidised', 'oxidized', 'oxidising', 'loses electrons']],
  ['还原', ['reduction', 'reduced', 'reducing', 'gains electrons']],
  ['氧化剂', ['oxidising agent', 'oxidizing agent']],
  ['还原剂', ['reducing agent']],
  ['亲核取代', ['nucleophilic substitution', 'sn1', 'sn2']],
  ['亲核加成', ['nucleophilic addition']],
  ['亲电加成', ['electrophilic addition']],
  ['亲电取代', ['electrophilic substitution']],
  ['自由基取代', ['free radical substitution', 'radical substitution']],
  ['消去', ['elimination']],
  ['水解', ['hydrolysis', 'hydrolysed']],
  ['酯化', ['esterification', 'ester']],
  ['回流', ['reflux']],
  ['蒸馏', ['distil', 'distillation']],
  ['氢键', ['hydrogen bond', 'hydrogen bonding']],
  ['范德华', ['van der waals', 'id-id', 'instantaneous dipole', 'induced dipole']],
  ['瞬时偶极', ['instantaneous dipole', 'induced dipole', 'id-id']],
  ['永久偶极', ['permanent dipole', 'pd-pd']],
  ['孤对电子', ['lone pair', 'lone pairs']],
  ['电负性', ['electronegativity', 'electronegative']],
  ['原子半径', ['atomic radius', 'ionic radius', 'radius']],
  ['屏蔽效应', ['shielding']],
  ['核电荷', ['nuclear charge']],
  ['第一电离能', ['first ionisation energy', 'ionisation energy', 'ionization energy']],
  ['有效碰撞', ['successful collisions', 'effective collisions', 'collision frequency']],
  ['活化能', ['activation energy', 'ea']],
  ['催化剂', ['catalyst', 'alternative pathway']],
  ['沉淀', ['precipitate', 'ppt', 'solid']],
  ['白色沉淀', ['white precipitate']],
  ['褪色', ['decolourises', 'decolorises', 'colourless', 'colorless']],
  ['气泡', ['effervescence', 'bubbles', 'fizzing', 'gas']],
  ['银镜', ['silver mirror']],
  ['砖红色', ['brick red', 'red-brown']],
  ['平衡向右', ['equilibrium shifts right', 'shifts to the right', 'moves right', 'forward reaction']],
  ['平衡向左', ['equilibrium shifts left', 'shifts to the left', 'moves left', 'reverse reaction']],
  ['手性', ['chiral', 'optical isomer', 'enantiomer', 'non-superimposable']],
  ['顺反', ['cis-trans', 'geometrical isomer', 'e-z', 'restricted rotation']],
  ['配位键', ['dative', 'coordinate bond', 'co-ordinate bond']],
  ['配体', ['ligand', 'ligands']],
  ['晶格能', ['lattice energy']],
  ['水合能', ['enthalpy of hydration', 'hydration']],
  ['原子化焓', ['enthalpy of atomisation', 'atomisation']],
  ['熵', ['entropy']],
  ['吉布斯', ['gibbs', 'delta g']],
  ['可行', ['feasible', 'spontaneous']],
  ['不可行', ['not feasible']],
  ['缓冲', ['buffer']],
  ['共轭', ['conjugate']],
  ['路易斯', ['lewis']],
  ['电子对', ['electron pair']],
  ['质子', ['proton', 'h+']],
  ['速率', ['rate']],
  ['浓', ['concentrated', 'concentration']],
  ['稀', ['dilute']],
  ['过量', ['excess']],
  ['酸化', ['acidified']],
  ['无水', ['anhydrous']],
  ['状态符号', ['state symbols']],
  ['碳正离子', ['carbocation']],
  ['偶极', ['dipole']],
  ['极性', ['polar']],
  ['非极性', ['non-polar']],
  ['共价', ['covalent']],
  ['离子键', ['ionic bond', 'electrostatic attraction']],
  ['金属键', ['metallic bond', 'delocalised electrons']],
  ['离域电子', ['delocalised electrons', 'delocalized']],
  ['电化学', ['electrode potential', 'e°']],
  ['标准电极电势', ['standard electrode potential', 'e°']],
];

const STOP_WORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'of', 'to', 'in', 'on', 'at', 'by', 'for', 'with',
  'from', 'into', 'as', 'is', 'are', 'was', 'were', 'be', 'been', 'being', 'that',
  'this', 'these', 'those', 'it', 'its', 'they', 'their', 'which', 'who', 'when',
  'where', 'while', 'than', 'then', 'so', 'not', 'no', 'more', 'less', 'both',
  'each', 'any', 'all', 'has', 'have', 'had', 'do', 'does', 'can', 'will', 'would',
  'between', 'same', 'higher', 'lower', 'greater', 'smaller',
  'allow', 'ignore', 'owtte', 'ora', 'ecf', 'reject', 'award', 'mark', 'marks',
  'max', 'one', 'two', 'three', 'accept', 'correct', 'correctly', 'answer',
  'shown', 'seen', 'must', 'need', 'needs', 'should', 'per', 'use', 'using',
  'm1', 'm2', 'm3', 'm4', 'm5', 'm6', 'b1', 'b2', 'b3', 'c1', 'c2', 'a1', 'a2',
]);

export interface SelfCheckPointResult {
  index: number;
  status: 'likely' | 'partial' | 'missed';
  hitKeywords: string[];
  missKeywords: string[];
  coverage: number;
}

export interface SelfCheckSummary {
  hasText: boolean;
  items: SelfCheckPointResult[];
  likelyCount: number;
  partialCount: number;
  missedCount: number;
  suggestedScore: number;
  checklist: string[];
}

export function normalizeChemText(text: string): string {
  return String(text || '')
    .replace(/[₀₁₂₃₄₅₆₇₈₉⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⇌→Δ°–—]/g, (ch) => SUBSCRIPT_MAP[ch] ?? ch)
    .toLowerCase();
}

function expandAnswerSearchText(answerText: string): string {
  const norm = normalizeChemText(answerText);
  const extras: string[] = [];
  for (const [zh, ens] of CHEM_BILINGUAL_EQUIV) {
    if (norm.includes(zh)) {
      extras.push(...ens);
    }
  }
  return extras.length > 0 ? `${norm} ${extras.join(' ')}` : norm;
}

function tokenizeKeywords(text: string): string[] {
  const norm = normalizeChemText(text).replace(/[\[(]\s*\d+\s*[\])]/g, ' ');
  const rawTokens = norm.match(/[a-z0-9]+(?:[._+-][a-z0-9]+)*/g) ?? [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const tok of rawTokens) {
    const t = tok.replace(/^[._+-]+|[._+-]+$/g, '');
    if (!t || STOP_WORDS.has(t)) continue;
    if (t.length === 1 && !/^(c|h|o|n|s|p|f|k|i|\d)$/.test(t)) continue;
    if (!seen.has(t)) {
      seen.add(t);
      out.push(t);
    }
  }
  return out;
}

function tokenMatches(searchText: string, kw: string): boolean {
  if (!kw || !searchText) return false;
  if (/^\d+(?:\.\d+)?$/.test(kw)) {
    const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(?:^|[^0-9.])${escaped}(?:$|[^0-9.])`).test(searchText);
  }
  if (kw.length <= 2) {
    const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(?:^|[^a-z0-9])${escaped}(?:$|[^a-z0-9])`).test(searchText);
  }
  return searchText.includes(kw);
}

function evaluateBranch(
  searchText: string,
  branchText: string
): { hit: string[]; miss: string[]; coverage: number } {
  const kws = tokenizeKeywords(branchText);
  if (kws.length === 0) return { hit: [], miss: [], coverage: 0 };
  const hit: string[] = [];
  const miss: string[] = [];
  for (const kw of kws) {
    if (tokenMatches(searchText, kw)) hit.push(kw);
    else miss.push(kw);
  }
  return { hit, miss, coverage: hit.length / kws.length };
}

function buildChecklist(points: string[]): string[] {
  const joined = normalizeChemText(points.join(' '));
  const list: string[] = [];
  if (/\(aq\)|\(g\)|\(s\)|\(l\)|state symbol/.test(joined)) {
    list.push('检查状态符号 (s)/(l)/(g)/(aq)');
  }
  if (/s\.f\.|significant figure|d\.p\.|decimal place/.test(joined)) {
    list.push('检查有效数字 / 小数位数');
  }
  if (/\bkj\b|\bmol\b|dm-3|\bpa\b|\bdeg\b|unit/.test(joined)) {
    list.push('检查数值单位与正负号');
  }
  if (/curly arrow|lone pair|dipole|partial/.test(joined)) {
    list.push('检查弯箭头起止、孤对电子与偶极');
  }
  if (/balanced|equation|stoichiom/.test(joined)) {
    list.push('检查方程式配平与电荷守恒');
  }
  if (/precipitate|colour|color|effervescence|bubbles|silver mirror|decolour/.test(joined)) {
    list.push('检查实验现象（颜色/沉淀/气体）');
  }
  return list.slice(0, 4);
}

export function analyzeSelfCheck(
  answerText: string,
  points: Array<string | { text: string; marks?: number }>,
  maxMarks: number
): SelfCheckSummary {
  const rawList = Array.isArray(points) ? points : [];
  const textList = rawList.map((pt) => (typeof pt === 'string' ? pt : String(pt?.text || '')));
  const weightList = rawList.map((pt) =>
    typeof pt === 'object' && pt && Number(pt.marks) > 0 ? Number(pt.marks) : 1
  );
  const hasText = Boolean(String(answerText || '').trim());
  const searchText = hasText ? expandAnswerSearchText(answerText) : '';
  const checklist = buildChecklist(textList);

  let likelyCount = 0;
  let partialCount = 0;
  let missedCount = 0;
  let weightedSuggested = 0;

  const items: SelfCheckPointResult[] = textList.map((pt, index) => {
    const w = weightList[index] || 1;
    if (!hasText) {
      missedCount += 1;
      return {
        index,
        status: 'missed',
        hitKeywords: [],
        missKeywords: tokenizeKeywords(pt).slice(0, 4),
        coverage: 0,
      };
    }

    const branches = String(pt || '')
      .split(/\s+\/\s+|\s+OR\s+/i)
      .map((s) => s.trim())
      .filter(Boolean);
    const candidates = branches.length > 0 ? branches : [String(pt || '')];

    let best = { hit: [] as string[], miss: [] as string[], coverage: 0 };
    for (const br of candidates) {
      const res = evaluateBranch(searchText, br);
      if (
        res.coverage > best.coverage ||
        (res.coverage === best.coverage && res.hit.length > best.hit.length)
      ) {
        best = res;
      }
    }

    let status: 'likely' | 'partial' | 'missed' = 'missed';
    if (best.hit.length > 0 && (best.coverage >= 0.5 || best.hit.length >= 2)) {
      status = 'likely';
      likelyCount += 1;
      weightedSuggested += w;
    } else if (best.hit.length > 0) {
      status = 'partial';
      partialCount += 1;
    } else {
      missedCount += 1;
    }

    return {
      index,
      status,
      hitKeywords: best.hit.slice(0, 4),
      missKeywords: best.miss.slice(0, 4),
      coverage: Math.round(best.coverage * 100),
    };
  });

  const cap = Number(maxMarks) || textList.length || 0;
  return {
    hasText,
    items,
    likelyCount,
    partialCount,
    missedCount,
    suggestedScore: Math.min(cap, weightedSuggested),
    checklist,
  };
}
