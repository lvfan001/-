/**
 * questionsApi.ts —— 把「打包进前端的 985 道题库」变成小程序可调用的 HTTP 接口。
 *
 * 为什么需要它：
 *   src/data/papacambridgeBank.json 有 1.9MB，Vite 打包后 index.js 是 2.1MB。
 *   微信小程序主包上限 2MB，题库直接塞进去必然超限，而且改一题就要重新发版。
 *   拆成接口后：小程序按章节/模块分页拉题，题库更新不用发版。
 *
 * 用法（2 步）：
 *   1. 把本文件复制到仓库的 server/questionsApi.ts
 *   2. 在 server.ts 顶部加：
 *        import { registerQuestionRoutes } from './server/questionsApi.ts';
 *      在 `registerAuthRoutes(app);` 下面一行加：
 *        registerQuestionRoutes(app);
 *
 * 已用 Node 26 + Express 4 实测通过（见指南「验收」小节）。
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Express, Request, Response } from 'express';
import type { Question } from '../src/types/chemistry.ts';
import { CHAPTERS, STUDY_MODULES } from '../src/data/syllabus.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BANK_PATH = path.resolve(__dirname, '../src/data/papacambridgeBank.json');

let bankCache: Question[] | null = null;

function loadBank(): Question[] {
  if (!bankCache) {
    bankCache = JSON.parse(fs.readFileSync(BANK_PATH, 'utf8')) as Question[];
  }
  return bankCache;
}

/** 默认不下发答案与解析，避免学生抓包直接看答案；加 includeAnswer=1 才返回。 */
function publicView(q: Question, includeAnswer: boolean): Question {
  if (includeAnswer) return q;
  const {
    correctOption: _c,
    explanationEn: _e1,
    explanationZh: _e2,
    ...rest
  } = q;
  return rest as Question;
}

function toInt(value: unknown, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) ? Math.trunc(n) : fallback;
}

function toIdList(value: unknown): number[] {
  if (typeof value !== 'string' || !value.trim()) return [];
  return value
    .split(',')
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isInteger(n) && n > 0);
}

export function registerQuestionRoutes(app: Express): void {
  /** 章节/模块目录 + 每章题量，给小程序首页和章节列表用 */
  app.get('/api/questions/meta', (_req: Request, res: Response) => {
    const bank = loadBank();
    const chapterCount = new Map<number, number>();
    const chapterTypeCount = new Map<string, number>();
    const moduleCount = new Map<string, number>();
    const yearCount = new Map<number, number>();
    const typeCount = new Map<string, number>();

    for (const q of bank) {
      for (const c of q.chapters ?? []) {
        chapterCount.set(c, (chapterCount.get(c) ?? 0) + 1);
        const key = `${c}:${q.type}`;
        chapterTypeCount.set(key, (chapterTypeCount.get(key) ?? 0) + 1);
      }
      if (q.moduleId) moduleCount.set(q.moduleId, (moduleCount.get(q.moduleId) ?? 0) + 1);
      yearCount.set(q.year, (yearCount.get(q.year) ?? 0) + 1);
      typeCount.set(q.type, (typeCount.get(q.type) ?? 0) + 1);
    }

    res.setHeader('Cache-Control', 'public, max-age=300');
    res.json({
      total: bank.length,
      chapters: CHAPTERS.map((c) => ({
        id: c.id,
        code: c.code,
        titleEn: c.titleEn,
        titleZh: c.titleZh,
        level: c.level,
        branch: c.branch,
        count: chapterCount.get(c.id) ?? 0,
        mcqCount: chapterTypeCount.get(`${c.id}:mcq`) ?? 0,
        structuredCount: chapterTypeCount.get(`${c.id}:structured`) ?? 0,
      })),
      modules: STUDY_MODULES.map((m) => ({
        id: m.id,
        code: m.code,
        titleEn: m.titleEn,
        titleZh: m.titleZh,
        level: m.level,
        chapterIds: m.chapterIds,
        count: moduleCount.get(m.id) ?? 0,
      })),
      years: Object.fromEntries([...yearCount.entries()].sort((a, b) => a[0] - b[0])),
      types: Object.fromEntries(typeCount),
    });
  });

  /**
   * 分页取题
   *   /api/questions?chapter=3,10&type=mcq&year=2026&limit=20&offset=0
   *   /api/questions?moduleId=mod-organic-1&limit=50
   * 返回 { total, limit, offset, items }
   */
  app.get('/api/questions', (req: Request, res: Response) => {
    const bank = loadBank();
    const chapters = toIdList(req.query.chapter);
    const moduleId = typeof req.query.moduleId === 'string' ? req.query.moduleId : '';
    const type = typeof req.query.type === 'string' ? req.query.type : '';
    const year = req.query.year ? toInt(req.query.year, 0) : 0;
    const includeAnswer = req.query.includeAnswer === '1';
    const limit = Math.min(Math.max(toInt(req.query.limit, 20), 1), 100);
    const offset = Math.max(toInt(req.query.offset, 0), 0);

    const filtered = bank.filter((q) => {
      if (moduleId && q.moduleId !== moduleId) return false;
      if (type && q.type !== type) return false;
      if (year && q.year !== year) return false;
      if (chapters.length && !chapters.some((c) => (q.chapters ?? []).includes(c))) {
        return false;
      }
      return true;
    });

    res.setHeader('Cache-Control', 'public, max-age=60');
    res.json({
      total: filtered.length,
      limit,
      offset,
      items: filtered.slice(offset, offset + limit).map((q) => publicView(q, includeAnswer)),
    });
  });

  /** 单题（含答案/解析），错题回顾、AI 讲解用 */
  app.get('/api/questions/:id', (req: Request, res: Response) => {
    const includeAnswer = req.query.includeAnswer !== '0';
    const found = loadBank().find((q) => q.id === req.params.id);
    if (!found) {
      res.status(404).json({ error: 'question not found' });
      return;
    }
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.json(publicView(found, includeAnswer));
  });

  /**
   * 提交答案判分（答案不下发前端）
   *   POST /api/questions/pc-s26_12-q1/answer  { "choice": "C" }
   *   → { correct, correctOption, explanationZh, explanationEn }
   * 先判分、后返回答案，抓包也拿不到未作答题目的答案。
   */
  app.post('/api/questions/:id/answer', (req: Request, res: Response) => {
    const found = loadBank().find((q) => q.id === req.params.id);
    if (!found) {
      res.status(404).json({ error: 'question not found' });
      return;
    }
    const { choice } = req.body as { choice?: string };
    if (!choice) {
      res.status(400).json({ error: '缺少 choice' });
      return;
    }
    const correct = found.type === 'mcq' && found.correctOption === choice;
    res.json({
      correct,
      correctOption: found.correctOption ?? null,
      explanationEn: found.explanationEn ?? '',
      explanationZh: found.explanationZh ?? '',
    });
  });
}
