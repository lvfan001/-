import React from 'react';
import {
  ArrowRight,
  BookOpen,
  ChevronRight,
  DownloadCloud,
  Flame,
  Play,
  Target,
} from 'lucide-react';
import type {
  AppView,
  ChapterErrorSummary,
  MockExamResult,
  Question,
  QuestionStat,
} from '../types/chemistry.ts';
import { STUDY_MODULES } from '../data/syllabus.ts';
import {
  computeOverallAccuracy,
  getDaysUntilExam,
  getHighFrequencyMistakeQuestions,
} from '../utils/analytics.ts';

interface OverviewViewProps {
  questions: Question[];
  statsMap: Record<string, QuestionStat>;
  chapterSummaries: ChapterErrorSummary[];
  mockHistory: MockExamResult[];
  targetExamDate: string;
  downloadedPaperCount: number;
  onNavigate: (view: AppView) => void;
  onStartChapterQuiz: (chapterId: number) => void;
  onOpenModulesPage: () => void;
  onStartMistakesQuiz: () => void;
  onStartQuickMock: () => void;
}

export function OverviewView({
  questions,
  statsMap,
  chapterSummaries,
  mockHistory,
  targetExamDate,
  downloadedPaperCount,
  onNavigate,
  onStartChapterQuiz,
  onOpenModulesPage,
  onStartMistakesQuiz,
  onStartQuickMock,
}: OverviewViewProps) {
  const accuracy = computeOverallAccuracy(statsMap);
  const mistakes = getHighFrequencyMistakeQuestions(questions, statsMap);
  const daysLeft = getDaysUntilExam(targetExamDate);
  const latestMock = mockHistory[0];
  const uniquePaperCount = new Set(questions.map((q) => q.paperCode)).size;

  const topWeakChapters = [...chapterSummaries]
    .filter((c) => c.attempts > 0 && c.wrongCount > 0)
    .sort((a, b) => b.priorityScore - a.priorityScore)
    .slice(0, 4);

  const asOrganicModule = STUDY_MODULES.find((m) => m.id === 'mod-as-organic')!;
  const asOrganicQuestionCount = questions.filter(
    (q) => q.chapters.length >= 2 && q.moduleId === 'mod-as-organic'
  ).length;

  const progressPct = questions.length
    ? Math.min(100, Math.round((accuracy.totalAttempts / questions.length) * 100))
    : 0;

  return (
    <div className="space-y-6">
      {/* Top Quick Action Pills */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-2 rounded-full border border-white/[0.07] bg-[#17171a] px-3 py-1 font-mono text-xs text-[#c9c9cf] tabular-nums">
          <span className="h-1.5 w-1.5 rounded-full bg-[#e0a458]" />
          <span>9701</span>
          <span className="text-white/20">/</span>
          <span>{uniquePaperCount}{downloadedPaperCount > 0 ? `+${downloadedPaperCount}` : ''} 套真题</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigate('papers')}
            className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-medium transition-colors hover:bg-[#e0a458]/20 whitespace-nowrap mp-pill"
          >
            <DownloadCloud className="h-3.5 w-3.5 text-[#e0a458]" />
            下载真题
          </button>
          <button
            type="button"
            onClick={() => onNavigate('practice')}
            className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-[#17171a] px-3 py-1 text-xs font-medium text-[#c9c9cf] transition-colors hover:border-[#e0a458]/40 hover:text-[#f0c48a] whitespace-nowrap"
          >
            30 章练习
          </button>
        </div>
      </div>

      {/* Hero Countdown Card */}
      <section className="mp-hero p-5 sm:p-6">
        <div className="flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
          <div className="min-w-0 flex-1 max-w-md">
            <div className="flex items-center gap-2.5">
              <span className="text-sm font-medium text-[#b4b4bc]">距考试</span>
              <span className="rounded-full border border-[#e0a458]/30 bg-[#e0a458]/10 px-2.5 py-0.5 font-mono text-[11px] font-medium text-[#f0c48a] tabular-nums">
                {uniquePaperCount} 套真题
                {downloadedPaperCount > 0 ? ` +${downloadedPaperCount}` : ''}
              </span>
            </div>
            <div className="mt-2 flex items-baseline gap-1.5">
              <span className="text-4xl font-extrabold leading-none text-[#e0a458] tabular-nums sm:text-5xl">
                {daysLeft}
              </span>
              <span className="text-base font-medium text-[#e0a458]">天</span>
            </div>

            {/* Visual Practice Progress Bar */}
            <div className="mt-4 space-y-1.5">
              <div className="flex items-center justify-between font-mono text-[11px] tabular-nums">
                <span className="text-[#8a8a92]">题库进度</span>
                <span className="text-[#c9c9cf]">
                  <span className="font-semibold text-[#e0a458]">{accuracy.totalAttempts}</span> /{' '}
                  {questions.length.toLocaleString()}
                </span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
                <div
                  className="h-full rounded-full bg-[#e0a458] transition-all"
                  style={{ width: `${Math.max(accuracy.totalAttempts > 0 ? 2 : 0, progressPct)}%` }}
                />
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => onNavigate('practice')}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm whitespace-nowrap mp-btn-primary"
            >
              开始练习
            </button>
            <button
              type="button"
              onClick={onStartQuickMock}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 text-sm whitespace-nowrap mp-btn-ghost"
            >
              <Play className="h-3.5 w-3.5" />
              AS 小模考
            </button>
          </div>
        </div>
      </section>

      {/* 4-Metric Strip */}
      <section className="mp-card grid grid-cols-2 divide-y divide-white/[0.06] text-center sm:grid-cols-4 sm:divide-x sm:divide-y-0">
        <div className="px-4 py-4">
          <div className="text-2xl font-bold text-[#f5f4f0] tabular-nums">
            {accuracy.totalAttempts}
          </div>
          <div className="mt-1 text-xs text-[#82828b]">已练</div>
        </div>

        <div className="px-4 py-4">
          <div className="text-2xl font-bold text-[#e0a458] tabular-nums">
            {accuracy.accuracyPercent !== null ? `${accuracy.accuracyPercent}%` : '—'}
          </div>
          <div className="mt-1 text-xs text-[#82828b]">正确率</div>
        </div>

        <button
          type="button"
          onClick={() => (mistakes.length > 0 ? onStartMistakesQuiz() : onNavigate('analytics'))}
          className="px-4 py-4 transition-colors hover:bg-white/[0.025]"
        >
          <div className="text-2xl font-bold text-[#f5f4f0] tabular-nums">
            {mistakes.length}
          </div>
          <div className="mt-1 text-xs text-[#82828b]">错题</div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('mock')}
          className="px-4 py-4 transition-colors hover:bg-white/[0.025]"
        >
          <div className="text-2xl font-bold text-[#e0a458] tabular-nums">
            {latestMock ? latestMock.estimatedGrade : `${mockHistory.length}`}
          </div>
          <div className="mt-1 text-xs text-[#82828b]">
            {latestMock ? `最近 ${latestMock.percentage}%` : '模考'}
          </div>
        </button>
      </section>

      {/* Mistake Review Entry Banner */}
      {mistakes.length > 0 && (
        <div
          onClick={onStartMistakesQuiz}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onStartMistakesQuiz();
            }
          }}
          className="mp-banner flex cursor-pointer items-center justify-between gap-4 px-5 py-3.5 transition-opacity hover:opacity-90"
        >
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span className="text-sm font-semibold text-[#f0c48a] tabular-nums">
              待清零错题 {mistakes.length} 题
            </span>
            {topWeakChapters.slice(0, 2).map((c) => (
              <span
                key={c.chapter.id}
                className="rounded-md bg-[#ff7878]/14 px-2 py-0.5 font-mono text-[11px] font-medium text-[#ff9b9b] tabular-nums"
              >
                {c.chapter.code} {Math.round(c.errorRate * 100)}%
              </span>
            ))}
          </div>
          <span className="shrink-0 px-3.5 py-1 text-xs font-semibold mp-pill">
            去重练
          </span>
        </div>
      )}

      {/* Three Guided Action Cards */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {/* Card 1: Cross-chapter chip rail */}
        <div className="mp-card flex flex-col justify-between p-5">
          <div>
            <span className="inline-flex items-center rounded-md bg-[#e0a458]/14 px-2 py-0.5 font-mono text-[11px] font-semibold text-[#e0a458]">
              {asOrganicModule.code}
            </span>
            <h2 className="mt-2.5 text-base font-semibold text-[#f5f4f0]">
              {asOrganicModule.titleZh}
            </h2>
            <div className="mt-3 flex flex-wrap items-center gap-1.5">
              {[14, 15, 16, 17, 18].map((chNum, idx) => (
                <React.Fragment key={chNum}>
                  <span className="rounded-lg border border-white/[0.08] bg-[#141416] px-2 py-1 font-mono text-[11px] font-medium text-[#d8d8de]">
                    Ch {chNum}
                  </span>
                  {idx < 4 && (
                    <ArrowRight className="h-3 w-3 shrink-0 text-[#5c5c64]" />
                  )}
                </React.Fragment>
              ))}
            </div>
          </div>
          <div className="mt-4 flex items-center justify-between border-t border-white/[0.06] pt-3.5">
            <span className="rounded-md bg-white/[0.05] px-2 py-0.5 font-mono text-xs text-[#a8a8ae] tabular-nums">
              {asOrganicQuestionCount} 题
            </span>
            <button
              onClick={onOpenModulesPage}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#e0a458] transition-colors hover:text-[#f0c48a] whitespace-nowrap shrink-0"
            >
              前往跨章模块
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Card 2: Wrong-review 1d -> 3d -> 7d visual guide */}
        <div className="mp-card flex flex-col justify-between p-5">
          <div>
            <div className="flex items-center gap-1.5 font-mono text-xs font-semibold text-[#e0a458]">
              <Flame className="h-3.5 w-3.5" />
              <span>错题与回炉</span>
            </div>
            <h2 className="mt-2 text-base font-semibold text-[#f5f4f0]">
              {topWeakChapters.length > 0 ? '薄弱章节高频追踪' : '艾宾浩斯遗忘回炉'}
            </h2>
            {topWeakChapters.length > 0 ? (
              <div className="mt-3 space-y-1.5">
                {topWeakChapters.slice(0, 2).map((c) => (
                  <button
                    key={c.chapter.id}
                    type="button"
                    onClick={() => onStartChapterQuiz(c.chapter.id)}
                    className="flex w-full items-center justify-between rounded-lg border border-white/[0.06] bg-[#141416] px-2.5 py-1.5 text-left text-xs hover:border-[#e0a458]/40 hover:text-[#f0c48a]"
                  >
                    <span className="truncate">
                      <span className="mr-1.5 font-mono font-semibold text-[#e0a458]">
                        {c.chapter.code}
                      </span>
                      <span className="text-[#f2f1ed]">{c.chapter.titleEn}</span>
                    </span>
                    <span className="ml-2 inline-flex shrink-0 items-center gap-1 font-mono text-[#ff9b9b] tabular-nums">
                      {c.wrongCount} 错
                      <ChevronRight className="h-3.5 w-3.5 text-[#5c5c64]" />
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              <div className="mt-3 flex items-center gap-1.5">
                {(['1d', '3d', '7d'] as const).map((step, i) => (
                  <React.Fragment key={step}>
                    <span className="rounded-lg border border-[#e0a458]/30 bg-[#e0a458]/10 px-2.5 py-1 font-mono text-[11px] font-semibold text-[#f0c48a]">
                      {step}
                    </span>
                    {i < 2 && <ArrowRight className="h-3 w-3 shrink-0 text-[#7f7f88]" />}
                  </React.Fragment>
                ))}
                <ArrowRight className="h-3 w-3 shrink-0 text-[#7f7f88]" />
                <span className="rounded-lg border border-[#58c88c]/35 bg-[#58c88c]/12 px-2.5 py-1 font-mono text-[11px] font-semibold text-[#7fe0af]">
                  清零
                </span>
              </div>
            )}
          </div>
          <div className="mt-4 flex items-center justify-between border-t border-white/[0.06] pt-3.5">
            <span className="rounded-md bg-white/[0.05] px-2 py-0.5 font-mono text-xs text-[#a8a8ae] tabular-nums">
              {mistakes.length > 0 ? `${mistakes.length} 题待重练` : '连对 2 次清零'}
            </span>
            <button
              onClick={() =>
                mistakes.length > 0 ? onStartMistakesQuiz() : onNavigate('analytics')
              }
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#e0a458] transition-colors hover:text-[#f0c48a] whitespace-nowrap shrink-0"
            >
              {mistakes.length > 0 ? '立即重练' : '错题诊断'}
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Card 3: Mock & CAIE grade scale */}
        <div className="mp-card flex flex-col justify-between p-5">
          <div>
            <div className="flex items-center gap-1.5 font-mono text-xs font-semibold text-[#7fe0af]">
              <Target className="h-3.5 w-3.5" />
              <span>分层模考与实测</span>
            </div>
            <h2 className="mt-2 text-base font-semibold text-[#f5f4f0]">
              CAIE 等级测评
            </h2>
            <div className="mt-3 flex flex-wrap items-center gap-1.5">
              <span className="rounded-lg border border-white/[0.08] bg-[#141416] px-2 py-1 font-mono text-[11px] font-medium text-[#d8d8de]">
                AS P1+P2
              </span>
              <span className="rounded-lg border border-white/[0.08] bg-[#141416] px-2 py-1 font-mono text-[11px] font-medium text-[#d8d8de]">
                A2 P4
              </span>
              <div className="inline-flex items-center gap-0.5 rounded-lg border border-white/[0.08] bg-[#141416] px-2 py-1 font-mono text-[10px]">
                {(['A*', 'A', 'B', 'C', 'D', 'E', 'U'] as const).map((g) => (
                  <span
                    key={g}
                    className={`rounded px-1 ${
                      g === 'A*'
                        ? 'bg-[#e0a458] font-bold text-[#1a1208]'
                        : 'text-[#7f7f88]'
                    }`}
                  >
                    {g}
                  </span>
                ))}
              </div>
            </div>
          </div>
          <div className="mt-4 flex items-center justify-between border-t border-white/[0.06] pt-3.5">
            <span className="rounded-md bg-white/[0.05] px-2 py-0.5 font-mono text-xs text-[#a8a8ae] tabular-nums">
              已考 {mockHistory.length} 次
            </span>
            <button
              onClick={() => onNavigate('mock')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#e0a458] transition-colors hover:text-[#f0c48a] whitespace-nowrap shrink-0"
            >
              进入模考
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* 30-Chapter Mastery Matrix */}
      <section className="mp-card p-5 sm:p-6">
        <div className="flex flex-col justify-between gap-3 border-b border-white/[0.06] pb-4 sm:flex-row sm:items-center">
          <div className="flex items-center gap-2.5">
            <h2 className="flex items-center gap-2 text-base font-semibold text-[#f5f4f0]">
              <BookOpen className="h-4 w-4 text-[#e0a458]" />
              30 章节掌握矩阵
            </h2>
            <span className="rounded-md bg-white/[0.05] px-2 py-0.5 font-mono text-[11px] text-[#8a8a92]">
              AS 1–18 / A2 19–30
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#a8a8ae]">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.07] bg-[#141416] px-2.5 py-0.5">
              <span className="h-2 w-2 rounded-full bg-white/25" />
              未作
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.07] bg-[#141416] px-2.5 py-0.5">
              <span className="h-2 w-2 rounded-full bg-[#58c88c]" />
              &lt;20%
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.07] bg-[#141416] px-2.5 py-0.5">
              <span className="h-2 w-2 rounded-full bg-[#e0a458]" />
              20–49%
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-white/[0.07] bg-[#141416] px-2.5 py-0.5">
              <span className="h-2 w-2 rounded-full bg-[#ff7878]" />
              ≥50%
            </span>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-5 lg:grid-cols-6">
          {chapterSummaries.map((item) => {
            const pct = Math.round(item.errorRate * 100);
            let statusStyle =
              'border-white/[0.06] bg-[#141416] hover:border-white/20';
            let statusLabel = '未作';
            let statusTextColor = 'text-[#7f7f88]';

            if (item.attempts > 0) {
              if (pct >= 50) {
                statusStyle =
                  'border-[#ff7878]/35 bg-[#ff7878]/10 hover:border-[#ff7878]/60';
                statusLabel = `${pct}% 错`;
                statusTextColor = 'text-[#ff9b9b]';
              } else if (pct >= 20) {
                statusStyle =
                  'border-[#e0a458]/35 bg-[#e0a458]/10 hover:border-[#e0a458]/60';
                statusLabel = `${pct}% 错`;
                statusTextColor = 'text-[#f0c48a]';
              } else {
                statusStyle =
                  'border-[#58c88c]/35 bg-[#58c88c]/10 hover:border-[#58c88c]/60';
                statusLabel = `${pct}% 错`;
                statusTextColor = 'text-[#7fe0af]';
              }
            }

            const singleCount = questions.filter(
              (q) => q.chapters.length === 1 && q.chapters[0] === item.chapter.id
            ).length;

            return (
              <button
                key={item.chapter.id}
                onClick={() => onStartChapterQuiz(item.chapter.id)}
                className={`group flex flex-col justify-between rounded-xl border p-3 text-left transition-colors ${statusStyle}`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="font-mono text-xs font-semibold text-[#e0a458] tabular-nums">
                    {item.chapter.code}
                  </span>
                  <span className="font-mono text-[10px] text-[#7f7f88]">
                    {item.chapter.level}
                  </span>
                </div>
                <div className="mt-1.5 line-clamp-2 text-xs font-medium text-[#f5f4f0] group-hover:text-[#f0c48a]">
                  {item.chapter.titleEn}
                </div>
                <div className="mt-2 flex items-center justify-between text-[11px] tabular-nums">
                  <span className={`font-medium ${statusTextColor}`}>{statusLabel}</span>
                  <span className="font-mono text-[#7f7f88]">{singleCount} 题</span>
                </div>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
