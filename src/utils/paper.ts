import type { Question } from '../types/chemistry.ts';

const CODE_RE = /^(?:9701\/)?(\d{2})\/(M\/J|O\/N|F\/M)\/(\d{2})$/;
const SEASON_TEXT: Record<string, string> = {
  'M/J': '夏',
  'O/N': '秋',
  'F/M': '春',
};

export interface ParsedPaperCode {
  paperName: string;
  year: string;
  season: string;
  yearTag: string;
}

export function parsePaperCode(paperCode?: string): ParsedPaperCode {
  const code = String(paperCode || '').trim();
  const matched = code.match(CODE_RE);
  if (!matched) {
    return { paperName: code, year: '', season: '', yearTag: '' };
  }
  const year = `20${matched[3]}`;
  const season = SEASON_TEXT[matched[2]] || '';
  return {
    paperName: `Paper ${matched[1]}`,
    year,
    season,
    yearTag: season ? `${year} ${season}` : year,
  };
}

export function formatQuestionTitle(
  paperCode?: string,
  questionNumber?: number,
  subPart?: string
): { paperName: string; yearTag: string; title: string } {
  const info = parsePaperCode(paperCode);
  const number = questionNumber ? `Q${questionNumber}${subPart || ''}` : '';
  return {
    paperName: info.paperName,
    yearTag: info.yearTag,
    title: number ? `${info.paperName} · ${number}` : info.paperName,
  };
}

export const COMBO_HINTS = ['1, 2, 3', '1, 2', '2, 3', '1'] as const;
const COMBO_YEARS = new Set([2018, 2019, 2020, 2021]);

function paperNumberOf(q: Partial<Question>): number {
  const direct = Number(q.paperNumber);
  if (direct) return direct;
  const matched = /^\d{4}\/(\d{2})\//.exec(String(q.paperCode || ''));
  return matched ? Math.floor(Number(matched[1]) / 10) : 0;
}

function yearOf(q: Partial<Question>): number {
  const direct = Number(q.year);
  if (direct) return direct;
  const matched = /\/(\d{2})$/.exec(String(q.paperCode || ''));
  return matched ? 2000 + Number(matched[1]) : 0;
}

function comboOptionShape(prompt: string): boolean | null {
  const text = String(prompt || '').replace(/\s+/g, ' ');
  const matched = text.match(
    /\bA\s+([^B]{1,24})\s+B\s+([^C]{1,24})\s+C\s+([^D]{1,24})\s+D\s+(.{1,24})$/
  );
  if (!matched) return null;
  const digits = (s: string) => s.replace(/[^123]/g, '');
  return (
    digits(matched[1]) === '123' &&
    digits(matched[2]) === '12' &&
    digits(matched[3]) === '23' &&
    digits(matched[4]) === '1'
  );
}

/**
 * Matches 1/2/3 combination MCQs (2018-2021 P1 Q31-40 or three numbered statements).
 */
export function isComboMcq(q?: Partial<Question> | null): boolean {
  if (!q || q.type !== 'mcq') return false;
  if (!q.paperNumber && !q.paperCode) return false;
  const paperNo = paperNumberOf(q);
  const questionNo = Number(q.questionNumber) || 0;
  const prompt = String(q.promptEn || '');

  const shape = comboOptionShape(prompt);
  if (shape === false) return false;
  if (shape === true) return true;

  if (paperNo === 1 && COMBO_YEARS.has(yearOf(q)) && questionNo >= 31 && questionNo <= 40) {
    return true;
  }

  if (!prompt || paperNo !== 1) return false;
  if (/(two|four|five|both) statements?/i.test(prompt)) return false;
  if (!/which statements are correct\?/i.test(prompt)) return false;
  if (!/(three|3) statements?[^.]{0,60}(are|is) (given|listed|shown)/i.test(prompt)) {
    return false;
  }
  const marks = prompt.match(/(?:^|\s)([123])\s+(?=[A-Z(])/g) || [];
  const distinct = new Set(marks.map((m) => m.trim().charAt(0)));
  return distinct.size === 3;
}
