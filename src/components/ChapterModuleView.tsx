import React, { useState } from 'react';
import { ArrowRight, ChevronDown, ChevronUp, Filter, Play, RotateCw } from 'lucide-react';
import type {
  ChapterErrorSummary,
  ChemBranch,
  ChemLevel,
  Question,
  QuestionStat,
} from '../types/chemistry.ts';
import {
  DEFAULT_CHAPTER_FILTER,
  filterChapterQuestions,
  type ChapterPracticeFilter,
  type ChapterResumeMap,
} from '../utils/studyTools.ts';

interface ChapterModuleViewProps {
  questions: Question[];
  statsMap: Record<string, QuestionStat>;
  chapterSummaries: ChapterErrorSummary[];
  chapterResumeMap: ChapterResumeMap;
  onStartChapterQuiz: (
    chapterId: number,
    options?: { filter?: ChapterPracticeFilter; resume?: boolean }
  ) => void;
  onGoToMockExam: () => void;
}

export function ChapterModuleView({
  questions,
  statsMap,
  chapterSummaries,
  chapterResumeMap,
  onStartChapterQuiz,
  onGoToMockExam,
}: ChapterModuleViewProps) {
  const [levelFilter, setLevelFilter] = useState<ChemLevel | 'ALL'>('ALL');
  const [branchFilter, setBranchFilter] = useState<ChemBranch | 'ALL'>('ALL');
  const [filterOpen, setFilterOpen] = useState(false);
  const [practiceFilter, setPracticeFilter] = useState<ChapterPracticeFilter>(
    DEFAULT_CHAPTER_FILTER
  );

  const isDefaultFilter =
    practiceFilter.status === 'all' &&
    practiceFilter.difficulty === 'all' &&
    practiceFilter.qType === 'all' &&
    practiceFilter.limit === 0;

  const filteredChapters = chapterSummaries.filter((item) => {
    if (levelFilter !== 'ALL' && item.chapter.level !== levelFilter) return false;
    if (branchFilter !== 'ALL' && item.chapter.branch !== branchFilter) return false;
    return true;
  });

  const getSingleChapterStats = (chapterId: number) => {
    const list = questions.filter((q) => q.chapters.length === 1 && q.chapters[0] === chapterId);
    let core = 0;
    let standard = 0;
    let challenging = 0;
    let attempted = 0;
    for (const q of list) {
      if (q.difficulty === 'Core') core++;
      else if (q.difficulty === 'Challenging') challenging++;
      else standard++;
      if ((statsMap[q.id]?.attempts ?? 0) > 0) attempted++;
    }
    const matched = filterChapterQuestions(questions, chapterId, practiceFilter, statsMap);
    return {
      total: list.length,
      core,
      standard,
      challenging,
      attempted,
      matchedCount: matched.length,
    };
  };

  const crossChapterTotal = questions.filter((q) => q.chapters.length >= 2).length;

  const filterChips = [
    practiceFilter.qType !== 'all'
      ? practiceFilter.qType === 'mcq'
        ? '选择题'
        : '简答题'
      : '全题型',
    practiceFilter.status === 'unattempted'
      ? '未做'
      : practiceFilter.status === 'mistakes'
        ? '待清零错题'
        : '全部状态',
    practiceFilter.difficulty === 'Core'
      ? '简单'
      : practiceFilter.difficulty === 'Standard'
        ? '中等'
        : practiceFilter.difficulty === 'Challenging'
          ? '困难'
          : null,
    practiceFilter.limit > 0 ? `${practiceFilter.limit} 题` : '整章',
  ].filter((x): x is string => Boolean(x));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] pb-4">
        <div className="flex flex-wrap items-center gap-2.5">
          <h1 className="text-xl font-bold tracking-tight text-[#f5f4f0] sm:text-2xl">
            30 章节练习
          </h1>
          <span className="rounded-full border border-white/10 bg-[#17171a] px-2.5 py-0.5 font-mono text-xs text-[#8a8a92] tabular-nums">
            {filteredChapters.length} 章
          </span>
        </div>

        <button
          onClick={onGoToMockExam}
          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium transition-colors hover:bg-[#e0a458]/20 whitespace-nowrap shrink-0 mp-pill"
        >
          跨章综合 ({crossChapterTotal} 题)
          <ArrowRight className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Level & Branch Segmented Controls matching miniprogram/pages/chapters */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="mp-tabs max-w-md">
          {(['ALL', 'AS', 'A2'] as const).map((lvl) => (
            <button
              key={lvl}
              type="button"
              onClick={() => setLevelFilter(lvl)}
              className={`mp-tab ${levelFilter === lvl ? 'mp-tab-on' : ''}`}
            >
              {lvl === 'ALL' ? '全部 (1–30)' : lvl === 'AS' ? 'AS (1–18)' : 'A2 (19–30)'}
            </button>
          ))}
        </div>

        <div className="mp-modes flex-wrap">
          {(['ALL', 'Physical', 'Inorganic', 'Organic', 'Analytical'] as const).map((br) => (
            <button
              key={br}
              type="button"
              onClick={() => setBranchFilter(br)}
              className={`mp-mode ${branchFilter === br ? 'mp-mode-on' : ''}`}
            >
              {br === 'ALL'
                ? '全部分支'
                : br === 'Physical'
                  ? '物理化学'
                  : br === 'Inorganic'
                    ? '无机化学'
                    : br === 'Organic'
                      ? '有机化学'
                      : '波谱分析'}
            </button>
          ))}
        </div>
      </div>

      {/* Collapsible Filter Box matching .filter-box in chapters.wxml */}
      <section className="overflow-hidden rounded-[14px] border border-white/[0.07] bg-[#17171a]">
        <button
          type="button"
          onClick={() => setFilterOpen((v) => !v)}
          className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-white/[0.02]"
        >
          <span className="flex min-w-0 flex-wrap items-center gap-1.5 text-xs">
            <Filter className="h-3.5 w-3.5 shrink-0 text-[#e0a458]" />
            {filterChips.map((chip) => (
              <span
                key={chip}
                className={`rounded-md px-2 py-0.5 text-[11px] ${
                  !isDefaultFilter
                    ? 'bg-[#e0a458]/14 font-medium text-[#f0c48a]'
                    : 'bg-white/[0.05] text-[#9c9ca4]'
                }`}
              >
                {chip}
              </span>
            ))}
          </span>
          <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-[#e0a458]">
            {filterOpen ? '收起' : '筛选'}
            {filterOpen ? (
              <ChevronUp className="h-3.5 w-3.5" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5" />
            )}
          </span>
        </button>

        {filterOpen && (
          <div className="space-y-3 border-t border-white/[0.06] px-4 py-3.5">
            <div className="flex flex-wrap items-center gap-3">
              <span className="w-12 shrink-0 text-xs text-[#7f7f88]">题型</span>
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    { value: 'all', label: '全部题型' },
                    { value: 'mcq', label: '选择题' },
                    { value: 'structured', label: '简答题' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() =>
                      setPracticeFilter((prev) => ({ ...prev, qType: opt.value }))
                    }
                    className={`rounded-lg border px-3 py-1 text-xs transition-colors ${
                      practiceFilter.qType === opt.value
                        ? 'border-[#e0a458]/50 bg-[#e0a458]/16 font-semibold text-[#f0c48a]'
                        : 'border-white/[0.07] bg-white/[0.04] text-[#a8a8b0] hover:text-[#f5f4f0]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <span className="w-12 shrink-0 text-xs text-[#7f7f88]">状态</span>
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    { value: 'all', label: '全部' },
                    { value: 'unattempted', label: '未做' },
                    { value: 'mistakes', label: '待清零错题' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() =>
                      setPracticeFilter((prev) => ({ ...prev, status: opt.value }))
                    }
                    className={`rounded-lg border px-3 py-1 text-xs transition-colors ${
                      practiceFilter.status === opt.value
                        ? 'border-[#e0a458]/50 bg-[#e0a458]/16 font-semibold text-[#f0c48a]'
                        : 'border-white/[0.07] bg-white/[0.04] text-[#a8a8b0] hover:text-[#f5f4f0]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <span className="w-12 shrink-0 text-xs text-[#7f7f88]">难度</span>
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    { value: 'all', label: '全部' },
                    { value: 'Core', label: '简单' },
                    { value: 'Standard', label: '中等' },
                    { value: 'Challenging', label: '困难' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() =>
                      setPracticeFilter((prev) => ({ ...prev, difficulty: opt.value }))
                    }
                    className={`rounded-lg border px-3 py-1 text-xs transition-colors ${
                      practiceFilter.difficulty === opt.value
                        ? 'border-[#e0a458]/50 bg-[#e0a458]/16 font-semibold text-[#f0c48a]'
                        : 'border-white/[0.07] bg-white/[0.04] text-[#a8a8b0] hover:text-[#f5f4f0]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <span className="w-12 shrink-0 text-xs text-[#7f7f88]">题量</span>
              <div className="flex flex-wrap gap-1.5">
                {([0, 10, 15] as const).map((lim) => (
                  <button
                    key={lim}
                    type="button"
                    onClick={() =>
                      setPracticeFilter((prev) => ({ ...prev, limit: lim }))
                    }
                    className={`rounded-lg border px-3 py-1 text-xs transition-colors ${
                      practiceFilter.limit === lim
                        ? 'border-[#e0a458]/50 bg-[#e0a458]/16 font-semibold text-[#f0c48a]'
                        : 'border-white/[0.07] bg-white/[0.04] text-[#a8a8b0] hover:text-[#f5f4f0]'
                    }`}
                  >
                    {lim === 0 ? '整章' : `${lim} 题`}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-between border-t border-white/[0.06] pt-2.5 text-xs">
              <button
                type="button"
                onClick={() => setPracticeFilter(DEFAULT_CHAPTER_FILTER)}
                className="text-[#8a8a92] hover:text-[#f5f4f0]"
              >
                重置
              </button>
              <button
                type="button"
                onClick={() => setFilterOpen(false)}
                className="font-semibold text-[#e0a458] hover:text-[#f0c48a]"
              >
                完成
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Chapter Cards matching .chapter in chapters.wxss */}
      <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
        {filteredChapters.map((item) => {
          const ch = item.chapter;
          const stats = getSingleChapterStats(ch.id);
          const pct = Math.round(item.errorRate * 100);
          const resumeEntry = chapterResumeMap[ch.id];
          const canResume =
            isDefaultFilter &&
            Boolean(resumeEntry) &&
            resumeEntry.lastIndex > 0 &&
            resumeEntry.lastIndex < stats.total;

          return (
            <div
              key={ch.id}
              className="flex flex-col justify-between rounded-[14px] border border-white/[0.06] bg-[#18181b] p-4 sm:p-5 transition-colors hover:border-white/15"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 leading-snug">
                    <span className="font-mono text-xs font-semibold text-[#e0a458]">
                      {ch.code}
                    </span>
                    <span className="text-sm font-semibold text-[#f8f7f4] sm:text-base">
                      {ch.titleEn}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#8a8a8f]">
                    <span>{ch.titleZh}</span>
                    {item.attempts > 0 && (
                      <span className="rounded-md bg-[#ff7878]/12 px-1.5 py-0.5 font-mono text-[11px] text-[#ff9b9b] tabular-nums">
                        错 {pct}%
                      </span>
                    )}
                  </div>

                  {/* Proportional 3-Segment Difficulty Bar + Legend */}
                  <div className="mt-3 space-y-1.5">
                    {stats.total > 0 && (
                      <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-white/[0.06]">
                        {stats.core > 0 && (
                          <div
                            className="bg-[#58c88c]/85"
                            style={{ width: `${(stats.core / stats.total) * 100}%` }}
                          />
                        )}
                        {stats.standard > 0 && (
                          <div
                            className="bg-white/30"
                            style={{ width: `${(stats.standard / stats.total) * 100}%` }}
                          />
                        )}
                        {stats.challenging > 0 && (
                          <div
                            className="bg-[#ff7878]/85"
                            style={{ width: `${(stats.challenging / stats.total) * 100}%` }}
                          />
                        )}
                      </div>
                    )}
                    <div className="flex flex-wrap gap-1.5 text-[11px] tabular-nums">
                      <span className="rounded-md bg-[#58c88c]/10 px-2 py-0.5 text-[#7fe0af]">
                        简单 {stats.core}
                      </span>
                      <span className="rounded-md bg-white/[0.06] px-2 py-0.5 text-[#a8a8ae]">
                        中等 {stats.standard}
                      </span>
                      <span className="rounded-md bg-[#ff7878]/10 px-2 py-0.5 text-[#ff9b9b]">
                        困难 {stats.challenging}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="shrink-0 text-right tabular-nums">
                  <div className="text-2xl font-bold leading-none text-[#f5f4f0]">
                    {isDefaultFilter ? stats.total : stats.matchedCount}
                  </div>
                </div>
              </div>

              <div className="mt-3.5 flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.06] pt-3">
                <div className="flex min-w-[110px] flex-1 items-center gap-2.5 text-xs">
                  {canResume ? (
                    <>
                      <button
                        type="button"
                        onClick={() => onStartChapterQuiz(ch.id, { resume: true })}
                        className="inline-flex items-center gap-1 rounded-md bg-[#e0a458] px-2.5 py-1 text-[11px] font-semibold text-[#1a1208] hover:bg-[#e8b36d]"
                      >
                        <RotateCw className="h-3 w-3" />
                        续做第 {resumeEntry.lastIndex + 1} 题
                      </button>
                      <span className="font-mono text-[11px] text-[#8a8a8f] tabular-nums">
                        {stats.attempted}/{stats.total}
                      </span>
                    </>
                  ) : (
                    <div className="flex flex-1 max-w-[170px] items-center gap-2">
                      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/[0.07]">
                        <div
                          className="h-full rounded-full bg-[#e0a458] transition-all"
                          style={{
                            width: `${stats.total ? (stats.attempted / stats.total) * 100 : 0}%`,
                          }}
                        />
                      </div>
                      <span className="shrink-0 font-mono text-[11px] text-[#8a8a8f] tabular-nums">
                        {isDefaultFilter
                          ? `${stats.attempted}/${stats.total}`
                          : `${stats.matchedCount}/${stats.total}`}
                      </span>
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() =>
                    onStartChapterQuiz(ch.id, {
                      filter: isDefaultFilter ? undefined : practiceFilter,
                      resume: false,
                    })
                  }
                  disabled={stats.matchedCount === 0}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[#e0a458]/40 bg-[#e0a458]/10 px-3.5 py-1.5 text-xs font-semibold text-[#f0c48a] transition-colors hover:bg-[#e0a458] hover:text-[#1a1208] disabled:opacity-35 whitespace-nowrap shrink-0"
                >
                  <Play className="h-3.5 w-3.5" />
                  {canResume
                    ? '从头'
                    : isDefaultFilter
                      ? '开始练习'
                      : `刷这 ${stats.matchedCount} 题`}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
