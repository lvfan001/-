import React, { useEffect, useMemo, useState } from 'react';
import {
  Award,
  ChevronRight,
  Clock,
  FileCheck2,
  Layers,
  Play,
  Shuffle,
} from 'lucide-react';
import type {
  MockExamResult,
  MockPaperMode,
  ModuleErrorSummary,
  Question,
  QuestionStat,
  RealPaperFileRef,
} from '../types/chemistry.ts';
import { getChapterById } from '../data/syllabus.ts';
import { formatQuestionTitle } from '../utils/paper.ts';
import { buildBooklets, isBookletDone, type Booklet } from '../utils/booklets.ts';
import {
  MOCK_PRESETS,
  buildPresetMockPaper,
  drawRandomRealPaperBundle,
  drawRealByPaper,
  getAvailableRealPaperBundles,
  getRealBundlesByPaper,
  type MockPresetId,
  type RealPaperBundle,
} from '../utils/mockPaperBuilder.ts';

interface MockExamSetupViewProps {
  questions: Question[];
  moduleSummaries: ModuleErrorSummary[];
  statsMap: Record<string, QuestionStat>;
  mockHistory: MockExamResult[];
  focusCrossChapter?: boolean;
  onStartMock: (config: {
    title: string;
    subtitle?: string;
    paperModeLabel: MockPaperMode;
    questions: Question[];
    durationSeconds: number;
    realPaperFiles?: RealPaperFileRef[];
  }) => void;
  onStartModuleQuiz: (moduleId: string, timedMock?: boolean, bookletId?: string) => void;
}

export function MockExamSetupView({
  questions,
  moduleSummaries,
  statsMap,
  mockHistory,
  focusCrossChapter = false,
  onStartMock,
  onStartModuleQuiz,
}: MockExamSetupViewProps) {
  const [activeLevel, setActiveLevel] = useState<'AS' | 'A2'>('AS');
  const [selectedPresetId, setSelectedPresetId] = useState<MockPresetId>('as-mini');
  const [yearRange, setYearRange] = useState<'all' | '2021-2026' | '2018-2020'>('all');
  const [crossChapterOnly, setCrossChapterOnly] = useState(false);
  const [expandedModules, setExpandedModules] = useState<Record<string, boolean>>({});

  const [lastAsRealKey, setLastAsRealKey] = useState<string | undefined>(undefined);
  const [lastA2RealKey, setLastA2RealKey] = useState<string | undefined>(undefined);
  const [lastPaperKeyMap, setLastPaperKeyMap] = useState<Record<number, string>>({});
  const [previewRealAs, setPreviewRealAs] = useState<RealPaperBundle | null>(null);
  const [previewRealA2, setPreviewRealA2] = useState<RealPaperBundle | null>(null);

  useEffect(() => {
    if (focusCrossChapter) {
      const el = document.getElementById('cross-chapter-modules');
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }
  }, [focusCrossChapter]);

  const selectedPreset = useMemo(
    () => MOCK_PRESETS.find((p) => p.id === selectedPresetId) ?? MOCK_PRESETS[0],
    [selectedPresetId]
  );

  const crossChapterCount = useMemo(
    () => questions.filter((q) => q.chapters.length >= 2).length,
    [questions]
  );

  // 每个综合模块的题册（约 10 分/册），与小程序端切分规则一致
  const moduleBooklets = useMemo(() => {
    const map: Record<string, Booklet[]> = {};
    for (const mod of moduleSummaries) {
      const modQuestions = questions.filter(
        (q) => q.chapters.length >= 2 && q.moduleId === mod.module.id
      );
      map[mod.module.id] = buildBooklets(mod.module.id, modQuestions);
    }
    return map;
  }, [questions, moduleSummaries]);

  const toggleModule = (moduleId: string) => {
    setExpandedModules((prev) => ({ ...prev, [moduleId]: !prev[moduleId] }));
  };

  const availableAsRealPapers = useMemo(
    () => getAvailableRealPaperBundles(questions, 'AS'),
    [questions]
  );
  const availableA2RealPapers = useMemo(
    () => getAvailableRealPaperBundles(questions, 'A2'),
    [questions]
  );
  const paperCounts = useMemo(
    () => ({
      1: getRealBundlesByPaper(questions, 1).length,
      2: getRealBundlesByPaper(questions, 2).length,
      4: getRealBundlesByPaper(questions, 4).length,
      5: getRealBundlesByPaper(questions, 5).length,
    }),
    [questions]
  );

  // Pool availability preview for selected preset
  const poolStats = useMemo(() => {
    const filtered = questions.filter((q) => {
      if (yearRange === '2021-2026' && q.year < 2021) return false;
      if (yearRange === '2018-2020' && (q.year < 2018 || q.year > 2020)) return false;
      if (crossChapterOnly && q.chapters.length < 2) return false;
      if (selectedPreset.level === 'AS') {
        return (q.paperNumber === 1 || q.paperNumber === 2) && q.chapters.every((c) => c <= 18);
      }
      return q.paperNumber === 4 && q.chapters.every((c) => c >= 19);
    });
    const mcqPool = filtered.filter((q) => q.type === 'mcq').length;
    const structList = filtered.filter((q) => q.type === 'structured');
    const structMarks = structList.reduce((s, q) => s + q.marks, 0);
    return {
      mcqPool,
      structCount: structList.length,
      structMarks,
    };
  }, [questions, yearRange, crossChapterOnly, selectedPreset.level]);

  function launchPresetMock() {
    const built = buildPresetMockPaper(selectedPreset, questions, {
      yearRange,
      crossChapterOnly,
    });
    if (built.questions.length === 0) return;

    const yearTag =
      yearRange === 'all'
        ? '2018–2026'
        : yearRange === '2021-2026'
          ? '2021–2026'
          : '2018–2020';

    const compLabel =
      built.mcqCount > 0
        ? `${built.mcqCount} 选择 + ${built.structuredCount} 简答小问 (${built.structuredMarks} 分)`
        : `${built.structuredCount} 简答小问 (共 ${built.structuredMarks} 分)`;

    onStartMock({
      title: `${selectedPreset.titleZh} · ${selectedPreset.titleEn} (${yearTag})`,
      subtitle: `${compLabel} · 总分 ${built.totalMarks} 分 · 简答题按小问独立呈现`,
      paperModeLabel: selectedPreset.paperMode,
      questions: built.questions,
      durationSeconds: built.durationSeconds,
    });
  }

  function launchRandomRealPaper(level: 'AS' | 'A2', preselected?: RealPaperBundle | null) {
    const bundle =
      preselected ??
      drawRandomRealPaperBundle(
        questions,
        level,
        level === 'AS' ? lastAsRealKey : lastA2RealKey
      );
    if (!bundle) return;

    if (level === 'AS') {
      setLastAsRealKey(bundle.key);
      setPreviewRealAs(bundle);
    } else {
      setLastA2RealKey(bundle.key);
      setPreviewRealA2(bundle);
    }

    onStartMock({
      title: `${level} 实测模考 · ${bundle.paperCodes.join(' + ')}`,
      subtitle: `${bundle.year} ${bundle.sessionLabel} ${bundle.variantLabel} 真实整卷 · ${
        bundle.mcqCount > 0 ? `${bundle.mcqCount} 选择 + ` : ''
      }${bundle.structuredCount} 简答小问 · 共 ${bundle.totalMarks} 分`,
      paperModeLabel: level === 'AS' ? 'AS Real Paper Mock' : 'A2 Real Paper Mock',
      questions: bundle.questions,
      durationSeconds: bundle.durationSeconds,
      realPaperFiles: bundle.files,
    });
  }

  function launchSinglePaper(paperNumber: 1 | 2 | 4 | 5) {
    const bundle = drawRealByPaper(questions, paperNumber, lastPaperKeyMap[paperNumber]);
    if (!bundle) return;
    setLastPaperKeyMap((prev) => ({ ...prev, [paperNumber]: bundle.key }));
    onStartMock({
      title: bundle.titleZh,
      subtitle: `${bundle.year} ${bundle.sessionLabel} ${bundle.variantLabel} · ${
        bundle.mcqCount > 0 ? `${bundle.mcqCount} 选择 + ` : ''
      }${bundle.structuredCount} 简答小问 · 共 ${bundle.totalMarks} 分`,
      paperModeLabel: paperNumber <= 2 ? 'AS Real Paper Mock' : 'A2 Real Paper Mock',
      questions: bundle.questions,
      durationSeconds: bundle.durationSeconds,
      realPaperFiles: bundle.files,
    });
  }

  function shufflePreviewRealPaper(level: 'AS' | 'A2') {
    const currentKey = level === 'AS' ? previewRealAs?.key ?? lastAsRealKey : previewRealA2?.key ?? lastA2RealKey;
    const next = drawRandomRealPaperBundle(questions, level, currentKey);
    if (!next) return;
    if (level === 'AS') {
      setPreviewRealAs(next);
      setLastAsRealKey(next.key);
    } else {
      setPreviewRealA2(next);
      setLastA2RealKey(next.key);
    }
  }

  const canLaunchPreset =
    (selectedPreset.mcqCount === 0 || poolStats.mcqPool > 0) && poolStats.structCount > 0;

  return (
    <div className="space-y-8">
      <div className="border-b border-white/[0.06] pb-4">
        <div className="flex flex-wrap items-center gap-2.5">
          <h1 className="text-xl font-bold tracking-tight text-[#f5f4f0] sm:text-2xl">
            模拟考与跨章综合
          </h1>
          <span className="rounded-full border border-white/10 bg-[#17171a] px-2.5 py-0.5 font-mono text-xs text-[#8a8a92] tabular-nums">
            跨章 {crossChapterCount} 题
          </span>
        </div>
      </div>

      {/* SECTION 01: Mini / Full Standardized Mocks */}
      <section className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-sm font-bold text-[#f2f1ed]">
              分层模考
            </div>
            <div className="mp-tabs w-44">
              {(['AS', 'A2'] as const).map((lvl) => (
                <button
                  key={lvl}
                  type="button"
                  onClick={() => {
                    setActiveLevel(lvl);
                    setSelectedPresetId(lvl === 'AS' ? 'as-mini' : 'a2-mini');
                  }}
                  className={`mp-tab font-mono ${activeLevel === lvl ? 'mp-tab-on' : ''}`}
                >
                  {lvl}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {MOCK_PRESETS.filter((p) => p.level === activeLevel).map((preset) => {
              const active = selectedPresetId === preset.id;
              const estTotal = preset.mcqCount + preset.structuredTargetMarks;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => setSelectedPresetId(preset.id)}
                  className={`flex flex-col justify-between rounded-[14px] border p-4 text-left transition-colors ${
                    active
                      ? 'border-[#e0a458] bg-[#e0a458]/10'
                      : 'border-[#e0a458]/20 bg-[#17171a] hover:border-[#e0a458]/45'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-base font-semibold text-[#f5f4f0]">
                        {preset.titleZh}
                      </span>
                      <ChevronRight
                        className={`h-4 w-4 shrink-0 ${
                          active ? 'text-[#e0a458]' : 'text-[#5c5c64]'
                        }`}
                      />
                    </div>
                    <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[11px] tabular-nums">
                      <span className="px-2 py-0.5 font-medium mp-pill">
                        {preset.level === 'AS' ? 'P1 + P2' : 'P4'}
                      </span>
                      <span className="rounded-md bg-white/[0.05] px-2 py-0.5 font-mono text-[#c9c9cf]">
                        {preset.durationMinutes} 分钟
                      </span>
                      <span className="rounded-md bg-white/[0.05] px-2 py-0.5 font-mono text-[#c9c9cf]">
                        {preset.mcqCount > 0 ? `${preset.mcqCount} 选 + ` : ''}{preset.structuredTargetMarks} 简
                      </span>
                      <span className="rounded-md bg-[#e0a458]/14 px-2 py-0.5 font-mono font-semibold text-[#f0c48a]">
                        ~{estTotal} 分
                      </span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          <div className="mp-card p-4 sm:p-5">
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-[#a8a8ae]">
                  年份区间
                </label>
                <select
                  value={yearRange}
                  onChange={(e) =>
                    setYearRange(e.target.value as 'all' | '2021-2026' | '2018-2020')
                  }
                  className="mt-1.5 w-full rounded-xl border border-white/12 bg-[#141416] px-3 py-2 text-xs text-[#f5f4f0] focus:border-[#e0a458] focus:outline-none"
                >
                  <option value="all">2018–2026 全部年份（推荐）</option>
                  <option value="2021-2026">2021–2026 新考纲真题</option>
                  <option value="2018-2020">2018–2020 经典扩充真题</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#a8a8ae]">
                  考点范围
                </label>
                <select
                  value={crossChapterOnly ? 'cross' : 'mixed'}
                  onChange={(e) => setCrossChapterOnly(e.target.value === 'cross')}
                  className="mt-1.5 w-full rounded-xl border border-white/12 bg-[#141416] px-3 py-2 text-xs text-[#f5f4f0] focus:border-[#e0a458] focus:outline-none"
                >
                  <option value="mixed">全题库综合抽取（单章 + 跨章混合）</option>
                  <option value="cross">仅抽取跨章节综合题（≥2 章高难）</option>
                </select>
              </div>
            </div>
          </div>
        </div>

        <div className="mp-hero flex flex-col justify-between p-5 sm:p-6">
          <div>
            <h2 className="text-lg font-bold text-[#f5f4f0]">
              {selectedPreset.titleZh}
            </h2>
            <dl className="mt-4 space-y-2.5 border-t border-white/[0.07] pt-4 text-xs">
              <div className="flex justify-between">
                <dt className="text-[#8a8a8f]">选择题 (Paper 1)</dt>
                <dd className="font-mono font-semibold text-[#f5f4f0] tabular-nums">
                  {selectedPreset.mcqCount > 0
                    ? `${Math.min(selectedPreset.mcqCount, poolStats.mcqPool)} 题 (${Math.min(
                        selectedPreset.mcqCount,
                        poolStats.mcqPool
                      )} 分)`
                    : '无（纯简答）'}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-[#8a8a8f]">
                  简答小问 ({selectedPreset.level === 'AS' ? 'Paper 2' : 'Paper 4'})
                </dt>
                <dd className="font-mono font-semibold text-[#e0a458] tabular-nums">
                  ~{selectedPreset.structuredTargetMarks} 分
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-[#8a8a8f]">预计卷面总分</dt>
                <dd className="font-mono font-semibold text-[#f5f4f0] tabular-nums">
                  ~{selectedPreset.mcqCount + selectedPreset.structuredTargetMarks} 分
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-[#8a8a8f]">限时倒计时</dt>
                <dd className="font-mono text-[#c9c9cf] tabular-nums">
                  {selectedPreset.durationMinutes} 分钟
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-[#8a8a8f]">可用题池储备</dt>
                <dd className="font-mono text-[#a8a8ae] tabular-nums">
                  {selectedPreset.mcqCount > 0 ? `${poolStats.mcqPool} 选 · ` : ''}
                  {poolStats.structCount} 简答 ({poolStats.structMarks} 分)
                </dd>
              </div>
            </dl>
          </div>

          <button
            type="button"
            onClick={launchPresetMock}
            disabled={!canLaunchPreset}
            className="mt-6 inline-flex w-full items-center justify-center gap-2 px-4 py-3 text-xs whitespace-nowrap shrink-0 mp-btn-primary"
          >
            <Play className="h-4 w-4" />
            开始 {selectedPreset.titleZh}
          </button>
        </div>
      </section>

      {/* SECTION 02: Real Past Paper Mock */}
      <section className="space-y-4">
        <div className="flex items-center justify-between border-b border-white/[0.06] pb-3">
          <div className="text-sm font-bold text-[#f2f1ed]">实测真题卷</div>
          <div className="flex items-center gap-1.5 font-mono text-[11px] text-[#a8a8ae] tabular-nums">
            <span className="rounded-md bg-white/[0.05] px-2 py-0.5">AS {availableAsRealPapers.length} 套</span>
            <span className="rounded-md bg-white/[0.05] px-2 py-0.5">A2 {availableA2RealPapers.length} 套</span>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {(
            [
              { p: 1 as const, title: 'Paper 1', tag: '选择题', time: '75m' },
              { p: 2 as const, title: 'Paper 2', tag: '简答题', time: '75m' },
              { p: 4 as const, title: 'Paper 4', tag: '结构化', time: '120m' },
              { p: 5 as const, title: 'Paper 5', tag: '实验分析', time: '75m' },
            ] as const
          ).map((item) => (
            <button
              key={item.p}
              type="button"
              disabled={paperCounts[item.p] === 0}
              onClick={() => launchSinglePaper(item.p)}
              className="mp-card flex flex-col items-start justify-between p-4 text-left transition-colors hover:border-[#e0a458]/45 disabled:opacity-40"
            >
              <div className="flex w-full items-center justify-between gap-2">
                <div className="text-base font-bold text-[#f5f4f0]">{item.title}</div>
                <span className="rounded-md bg-white/[0.05] px-1.5 py-0.5 font-mono text-[10px] text-[#8a8a92]">
                  {item.time}
                </span>
              </div>
              <div className="mt-2 rounded-md bg-white/[0.05] px-2 py-0.5 text-[11px] text-[#a8a8ae]">
                {item.tag}
              </div>
              <div className="mt-3.5 flex w-full items-center justify-between border-t border-white/[0.06] pt-2.5">
                <span className="font-mono text-xs font-semibold text-[#e0a458] tabular-nums">
                  {paperCounts[item.p]} 套
                </span>
                <ChevronRight className="h-3.5 w-3.5 text-[#5c5c64]" />
              </div>
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {/* AS Real Paper Card */}
          <div className="mp-card flex flex-col justify-between p-5 sm:p-6">
            <div>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <span className="rounded-md bg-[#e0a458]/14 px-2 py-0.5 font-mono text-[11px] font-semibold text-[#e0a458]">
                    AS · P1 + P2
                  </span>
                  <span className="rounded-md bg-white/[0.05] px-2 py-0.5 font-mono text-[11px] text-[#a8a8ae]">
                    QP + MS
                  </span>
                </div>
                <span className="font-mono text-[11px] text-[#7f7f88] tabular-nums">
                  {availableAsRealPapers.length} 套
                </span>
              </div>
              <h3 className="mt-2.5 text-base font-bold text-[#f5f4f0]">
                AS 实测真题卷
              </h3>

              {previewRealAs && (
                <div className="mt-3.5 rounded-xl border border-[#e0a458]/30 bg-[#141416] p-3 text-xs">
                  <div className="font-mono font-semibold text-[#e0a458]">
                    {previewRealAs.paperCodes.join(' + ')}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5 font-mono text-[11px] text-[#a8a8ae] tabular-nums">
                    <span>{previewRealAs.year} {previewRealAs.sessionLabel}</span>
                    <span className="rounded bg-white/[0.05] px-1.5 py-0.5">{previewRealAs.mcqCount} 选</span>
                    <span className="rounded bg-white/[0.05] px-1.5 py-0.5">{previewRealAs.structuredCount} 简</span>
                    <span className="rounded bg-[#e0a458]/14 px-1.5 py-0.5 text-[#f0c48a]">{previewRealAs.totalMarks} 分</span>
                  </div>
                </div>
              )}
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-2.5 border-t border-white/[0.06] pt-4">
              <button
                type="button"
                onClick={() => launchRandomRealPaper('AS', previewRealAs)}
                disabled={availableAsRealPapers.length === 0}
                className="inline-flex flex-1 items-center justify-center gap-2 px-4 py-2.5 text-xs whitespace-nowrap mp-btn-primary"
              >
                <Play className="h-3.5 w-3.5" />
                {previewRealAs ? '开考当前 AS 卷' : '随机 AS 实测卷'}
              </button>
              <button
                type="button"
                onClick={() => shufflePreviewRealPaper('AS')}
                disabled={availableAsRealPapers.length === 0}
                className="inline-flex items-center gap-1.5 px-3 py-2.5 text-xs whitespace-nowrap mp-btn-ghost"
              >
                <Shuffle className="h-3.5 w-3.5" />
                换一套
              </button>
            </div>
          </div>

          {/* A2 Real Paper Card */}
          <div className="mp-card flex flex-col justify-between p-5 sm:p-6">
            <div>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <span className="rounded-md bg-[#e0a458]/14 px-2 py-0.5 font-mono text-[11px] font-semibold text-[#e0a458]">
                    A2 · P4
                  </span>
                  <span className="rounded-md bg-white/[0.05] px-2 py-0.5 font-mono text-[11px] text-[#a8a8ae]">
                    QP + MS
                  </span>
                </div>
                <span className="font-mono text-[11px] text-[#7f7f88] tabular-nums">
                  {availableA2RealPapers.length} 套
                </span>
              </div>
              <h3 className="mt-2.5 text-base font-bold text-[#f5f4f0]">
                A2 实测真题卷
              </h3>

              {previewRealA2 && (
                <div className="mt-3.5 rounded-xl border border-[#e0a458]/30 bg-[#141416] p-3 text-xs">
                  <div className="font-mono font-semibold text-[#e0a458]">
                    {previewRealA2.paperCodes.join(' + ')}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5 font-mono text-[11px] text-[#a8a8ae] tabular-nums">
                    <span>{previewRealA2.year} {previewRealA2.sessionLabel}</span>
                    <span className="rounded bg-white/[0.05] px-1.5 py-0.5">{previewRealA2.structuredCount} 简</span>
                    <span className="rounded bg-[#e0a458]/14 px-1.5 py-0.5 text-[#f0c48a]">{previewRealA2.totalMarks} 分</span>
                  </div>
                </div>
              )}
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-2.5 border-t border-white/[0.06] pt-4">
              <button
                type="button"
                onClick={() => launchRandomRealPaper('A2', previewRealA2)}
                disabled={availableA2RealPapers.length === 0}
                className="inline-flex flex-1 items-center justify-center gap-2 px-4 py-2.5 text-xs whitespace-nowrap mp-btn-primary"
              >
                <Play className="h-3.5 w-3.5" />
                {previewRealA2 ? '开考当前 A2 卷' : '随机 A2 实测卷'}
              </button>
              <button
                type="button"
                onClick={() => shufflePreviewRealPaper('A2')}
                disabled={availableA2RealPapers.length === 0}
                className="inline-flex items-center gap-1.5 px-3 py-2.5 text-xs whitespace-nowrap mp-btn-ghost"
              >
                <Shuffle className="h-3.5 w-3.5" />
                换一套
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* SECTION 03: Cross-Chapter Synthesis Modules */}
      <section id="cross-chapter-modules" className="space-y-4">
        <div className="flex items-center justify-between border-b border-white/[0.06] pb-3">
          <div className="flex items-center gap-2">
            <div className="text-sm font-bold text-[#f2f1ed]">
              跨章综合模块
            </div>
            <span className="rounded-md bg-white/[0.05] px-2 py-0.5 font-mono text-[11px] text-[#8a8a92]">
              Modules 01–06
            </span>
          </div>
          <span className="rounded-md bg-white/[0.05] px-2 py-0.5 font-mono text-xs text-[#a8a8ae] tabular-nums">
            {crossChapterCount} 题
          </span>
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {moduleSummaries.map((item) => {
            const mod = item.module;
            const modQuestions = questions.filter(
              (q) => q.chapters.length >= 2 && q.moduleId === mod.id
            );
            const booklets = moduleBooklets[mod.id] || [];
            const doneCount = booklets.filter((b) => isBookletDone(b, statsMap)).length;
            const expanded = !!expandedModules[mod.id];
            const pct = Math.round(item.errorRate * 100);
            const allDone = booklets.length > 0 && doneCount >= booklets.length;

            return (
              <div
                key={mod.id}
                className={`mp-card flex flex-col justify-between p-5 ${
                  mod.id === 'mod-as-organic' ? 'border-[#e0a458]/35' : ''
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="inline-flex items-center gap-1.5 font-mono font-semibold text-[#e0a458]">
                      <Layers className="h-3.5 w-3.5" />
                      <span>{mod.code}</span>
                      <span className="rounded bg-white/[0.06] px-1.5 py-0.5 text-[10px] text-[#a8a8ae]">
                        {mod.level}
                      </span>
                    </span>
                    <span className="font-mono text-[#7f7f88] tabular-nums">
                      {item.attempts > 0
                        ? `错 ${pct}% (${item.wrongCount}/${item.attempts})`
                        : '未测评'}
                    </span>
                  </div>

                  <h3 className="mt-2 text-base font-bold text-[#f5f4f0]">
                    {mod.titleZh}
                  </h3>

                  {/* Module Progress Bar matching chapters.wxss .module-progress */}
                  <div className="mt-3 flex items-center gap-3">
                    <div className="h-1.5 max-w-[200px] flex-1 overflow-hidden rounded-full bg-white/[0.08]">
                      <div
                        className={`h-full rounded-full transition-all ${
                          allDone ? 'bg-[#58c88c]' : 'bg-[#e0a458]'
                        }`}
                        style={{
                          width: `${booklets.length ? (doneCount / booklets.length) * 100 : 0}%`,
                        }}
                      />
                    </div>
                    <span className="text-[11px] text-[#8a8a8f] tabular-nums">
                      {doneCount}/{booklets.length} 册已完成
                    </span>
                  </div>

                  {modQuestions.length > 0 && (
                    <div className="mt-3 border-t border-white/[0.06] pt-2.5">
                      <ul className="space-y-1 text-xs text-[#8a8a8f]">
                        {modQuestions.slice(0, 3).map((q) => {
                          const qt = formatQuestionTitle(q.paperCode, q.questionNumber, q.subPart);
                          return (
                            <li key={q.id} className="flex items-center justify-between gap-2">
                              <span className="inline-flex min-w-0 items-center gap-1.5">
                                <span className="truncate font-mono text-[#c9c9cf]">
                                  {qt.title}
                                </span>
                                {qt.yearTag && <span className="mp-year-pill">{qt.yearTag}</span>}
                              </span>
                              <span className="shrink-0 font-mono text-[11px] text-[#7f7f88]">
                                {q.chapters
                                  .map((id) => getChapterById(id)?.code ?? `Ch ${id}`)
                                  .join(' + ')}
                              </span>
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  )}
                </div>

                <div className="mt-4 flex flex-wrap items-center justify-between gap-2.5 border-t border-white/[0.06] pt-3.5">
                  <div className="flex items-center gap-1.5 font-mono text-xs text-[#a8a8ae] tabular-nums">
                    <span className="rounded-md bg-white/[0.05] px-2 py-0.5">{modQuestions.length} 题</span>
                    <span className="rounded-md bg-white/[0.05] px-2 py-0.5">{booklets.length} 册</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => toggleModule(mod.id)}
                      disabled={booklets.length === 0}
                      className="inline-flex items-center gap-1.5 rounded-full border border-[#e0a458]/40 px-3.5 py-1.5 text-xs font-medium text-[#e0a458] transition-colors hover:bg-[#e0a458]/10 disabled:opacity-35 whitespace-nowrap shrink-0"
                    >
                      {expanded ? '收起题册' : `选择题册 (${booklets.length})`}
                    </button>
                    <button
                      type="button"
                      onClick={() => onStartModuleQuiz(mod.id, true)}
                      disabled={modQuestions.length === 0}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs whitespace-nowrap shrink-0 mp-btn-primary"
                    >
                      <Play className="h-3.5 w-3.5" />
                      模块模考
                    </button>
                  </div>
                </div>

                {expanded && (
                  <div className="mt-3 max-h-64 space-y-1.5 overflow-y-auto rounded-xl border border-white/[0.06] bg-[#141416] p-2">
                    {booklets.map((b) => {
                      const done = isBookletDone(b, statsMap);
                      return (
                        <button
                          key={b.id}
                          type="button"
                          onClick={() => onStartModuleQuiz(mod.id, false, b.id)}
                          className={`flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left transition-colors hover:bg-white/[0.04] ${
                            done
                              ? 'border-[#58c88c]/35 bg-[#58c88c]/[0.05]'
                              : 'border-white/[0.05] bg-[#17171a]'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-[#f8f7f4]">{b.title}</div>
                            <div className="mt-0.5 text-[11px] text-[#8a8a8f]">
                              {b.count} 题 · {b.totalMarks} 分
                              {b.mcqCount > 0 ? ` · 含 ${b.mcqCount} 道选择` : ''}
                            </div>
                          </div>
                          <span
                            className={`shrink-0 text-xs font-semibold ${
                              done ? 'text-[#58c88c]' : 'text-[#e0a458]'
                            }`}
                          >
                            {done ? '✓ 已完成' : '未开始'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* SECTION 04: Historical Mock Records */}
      <section className="mp-card p-5 sm:p-6">
        <div className="flex items-center justify-between border-b border-white/[0.06] pb-3.5">
          <div className="flex items-center gap-2">
            <Award className="h-4 w-4 text-[#e0a458]" />
            <h2 className="text-base font-semibold text-[#f5f4f0]">
              历史模拟考记录 ({mockHistory.length})
            </h2>
          </div>
        </div>

        {mockHistory.length === 0 ? (
          <div className="py-10 text-center text-xs text-[#8a8a8f]">
            尚未完成过模拟考测评。点击上方「分层模考」或「真题演练」生成您的第一份成绩与等级报告。
          </div>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-white/[0.08] font-mono text-[11px] uppercase tracking-[0.08em] text-[#7f7f88]">
                  <th className="py-2.5 pr-4">测评名称</th>
                  <th className="py-2.5 pr-4">完成时间</th>
                  <th className="py-2.5 pr-4 text-right">用时</th>
                  <th className="py-2.5 pr-4 text-right">得分 / 正确率</th>
                  <th className="py-2.5 pr-4 text-center">预估等级</th>
                  <th className="py-2.5">主要失分章节</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {mockHistory.map((m) => {
                  const weakChs = m.chapterBreakdown
                    .filter((b) => b.wrong > 0)
                    .sort((a, b) => b.wrong - a.wrong)
                    .slice(0, 3)
                    .map((b) => getChapterById(b.chapterId)?.code ?? `Ch ${b.chapterId}`);
                  const mins = Math.floor(m.durationSeconds / 60);
                  const secs = m.durationSeconds % 60;

                  return (
                    <tr key={m.id} className="hover:bg-white/[0.03]">
                      <td className="py-3 pr-4 font-medium text-[#f5f4f0]">
                        <div className="flex items-center gap-2">
                          <FileCheck2 className="h-4 w-4 text-[#7f7f88] shrink-0" />
                          <span>{m.title}</span>
                        </div>
                      </td>
                      <td className="py-3 pr-4 font-mono text-xs text-[#8a8a8f] tabular-nums">
                        {new Date(m.completedAt).toLocaleString('zh-CN', {
                          month: '2-digit',
                          day: '2-digit',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </td>
                      <td className="py-3 pr-4 text-right font-mono text-xs text-[#a8a8ae] tabular-nums">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-3 w-3 text-[#7f7f88]" />
                          {mins}m {secs}s
                        </span>
                      </td>
                      <td className="py-3 pr-4 text-right font-mono text-xs font-semibold text-[#f5f4f0] tabular-nums">
                        {m.earnedMarks}/{m.totalMarks} ({m.percentage}%)
                      </td>
                      <td className="py-3 pr-4 text-center font-mono text-sm font-bold text-[#e0a458]">
                        {m.estimatedGrade}
                      </td>
                      <td className="py-3 font-mono text-xs text-[#a8a8ae]">
                        {weakChs.length > 0 ? weakChs.join(' · ') : '全对无失分'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
