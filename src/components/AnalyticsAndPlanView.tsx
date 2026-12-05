import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  CheckSquare,
  Clock,
  Flame,
  Loader2,
  Play,
  Printer,
  Share2,
  Sparkles,
  Square,
} from 'lucide-react';
import type {
  ChapterErrorSummary,
  ModuleErrorSummary,
  Question,
  QuestionStat,
  RevisionPlan,
  RevisionTask,
} from '../types/chemistry.ts';
import { getChapterById, getModuleById } from '../data/syllabus.ts';
import { formatQuestionTitle } from '../utils/paper.ts';
import { getHighFrequencyMistakeQuestions } from '../utils/analytics.ts';
import { getSpacedReviewSchedule } from '../utils/studyTools.ts';
import { ChemText } from './ChemVisuals.tsx';
import { PrintableWorksheetModal } from './PrintableWorksheetModal.tsx';

interface AnalyticsAndPlanViewProps {
  questions: Question[];
  statsMap: Record<string, QuestionStat>;
  chapterSummaries: ChapterErrorSummary[];
  moduleSummaries: ModuleErrorSummary[];
  revisionPlan: RevisionPlan | null;
  targetExamDate: string;
  onChangeTargetDate: (date: string) => void;
  onPlanGenerated: (plan: RevisionPlan) => void;
  onToggleTask: (taskId: string) => void;
  onStartMistakesQuiz: () => void;
  onStartDueMistakesQuiz: (questionIds: string[]) => void;
  onOpenAssignmentModal: () => void;
  onStartTaskQuiz: (task: RevisionTask) => void;
}

export function AnalyticsAndPlanView({
  questions,
  statsMap,
  chapterSummaries,
  moduleSummaries,
  revisionPlan,
  targetExamDate,
  onChangeTargetDate,
  onPlanGenerated,
  onToggleTask,
  onStartMistakesQuiz,
  onStartDueMistakesQuiz,
  onOpenAssignmentModal,
  onStartTaskQuiz,
}: AnalyticsAndPlanViewProps) {
  const [dailyMinutes, setDailyMinutes] = useState(45);
  const [planDays, setPlanDays] = useState(7);
  const [generating, setGenerating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [printMistakesOpen, setPrintMistakesOpen] = useState(false);

  const mistakes = getHighFrequencyMistakeQuestions(questions, statsMap);
  const spacedSchedule = useMemo(
    () => getSpacedReviewSchedule(questions, statsMap),
    [questions, statsMap]
  );
  const attemptedChapters = chapterSummaries
    .filter((c) => c.attempts > 0)
    .sort((a, b) => b.errorRate - a.errorRate || b.wrongCount - a.wrongCount);

  async function handleGeneratePlan() {
    setGenerating(true);
    setErrorMsg(null);
    try {
      const resp = await fetch('/api/plan/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          targetExamDate,
          dailyMinutes,
          planDays,
          chapterStats: chapterSummaries,
          moduleStats: moduleSummaries,
          wrongQuestionIds: mistakes.map((m) => m.question.id),
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setErrorMsg(data.error || '生成复习计划失败，请重试。');
        return;
      }
      onPlanGenerated(data as RevisionPlan);
    } catch (err) {
      setErrorMsg(`网络异常：${err instanceof Error ? err.message : '未知错误'}`);
    } finally {
      setGenerating(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 border-b border-white/[0.06] pb-4 sm:flex-row sm:items-center">
        <div className="flex flex-wrap items-center gap-2.5">
          <h1 className="text-xl font-bold tracking-tight text-[#f5f4f0] sm:text-2xl">
            错题复盘与计划
          </h1>
          <span className="rounded-full border border-white/10 bg-[#17171a] px-2.5 py-0.5 font-mono text-xs text-[#a8a8ae] tabular-nums">
            错题 {mistakes.length}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenAssignmentModal}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium transition-colors hover:bg-[#e0a458]/20 whitespace-nowrap mp-pill"
          >
            <Share2 className="h-3.5 w-3.5 text-[#e0a458]" />
            作业码
          </button>
          {mistakes.length > 0 && (
            <>
              <button
                type="button"
                onClick={() => setPrintMistakesOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-[#17171a] px-3.5 py-1.5 text-xs font-medium text-[#c9c9cf] transition-colors hover:border-[#e0a458]/40 hover:text-[#f0c48a] whitespace-nowrap"
              >
                <Printer className="h-3.5 w-3.5" />
                导出可打印卷
              </button>
              <button
                onClick={onStartMistakesQuiz}
                className="inline-flex items-center gap-1.5 rounded-full border border-[#ff7878]/40 bg-[#ff7878]/14 px-4 py-1.5 text-xs font-semibold text-[#ff9b9b] transition-colors hover:bg-[#ff7878]/25 whitespace-nowrap"
              >
                <Flame className="h-3.5 w-3.5" />
                重做错题 ({mistakes.length})
              </button>
            </>
          )}
        </div>
      </div>

      {/* Ebbinghaus Spaced Repetition Card with visual curve + 2-dot streak */}
      <section className="mp-hero p-5 sm:p-6">
        <div className="flex flex-col justify-between gap-5 lg:flex-row lg:items-center">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-2">
                <Clock className="h-4 w-4 text-[#e0a458]" />
                <h2 className="text-lg font-bold text-[#f8f7f4] tabular-nums">
                  今日待回炉 <span className="text-[#e0a458]">{spacedSchedule.dueToday.length}</span> 题
                </h2>
              </div>
              {spacedSchedule.clearedCount > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full border border-[#58c88c]/35 bg-[#58c88c]/12 px-2.5 py-0.5 font-mono text-xs text-[#7fe0af] tabular-nums">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  已清零 {spacedSchedule.clearedCount}
                </span>
              )}
              {spacedSchedule.upcoming.length > 0 && (
                <span className="rounded-full border border-white/10 bg-[#141416] px-2.5 py-0.5 font-mono text-xs text-[#a8a8ae] tabular-nums">
                  {spacedSchedule.upcoming[0].nextDueInDays} 天后 +{spacedSchedule.upcoming.length}
                </span>
              )}
            </div>

            {/* Visual Ebbinghaus Curve + 2-dot Streak Guide */}
            <div className="flex flex-wrap items-center gap-3">
              <div className="inline-flex items-center gap-2 rounded-xl border border-white/[0.08] bg-[#141416]/80 px-3 py-1.5">
                <svg
                  width="54"
                  height="18"
                  viewBox="0 0 54 18"
                  fill="none"
                  aria-hidden="true"
                  className="shrink-0"
                >
                  <path
                    d="M2 3 C10 14, 15 15, 19 4 C26 12, 31 12, 36 3 C42 9, 47 9, 52 3"
                    stroke="#e0a458"
                    strokeWidth="1.6"
                    strokeLinecap="round"
                  />
                  <circle cx="19" cy="4" r="2" fill="#e0a458" />
                  <circle cx="36" cy="3" r="2" fill="#e0a458" />
                  <circle cx="52" cy="3" r="2" fill="#58c88c" />
                </svg>
                <div className="flex items-center gap-1 font-mono text-[11px] font-medium">
                  <span className="text-[#f0c48a]">1d</span>
                  <span className="text-[#5c5c64]">→</span>
                  <span className="text-[#f0c48a]">3d</span>
                  <span className="text-[#5c5c64]">→</span>
                  <span className="text-[#7fe0af]">7d</span>
                </div>
              </div>

              <div className="inline-flex items-center gap-2 rounded-xl border border-white/[0.08] bg-[#141416]/80 px-3 py-1.5 font-mono text-[11px]">
                <span className="inline-flex items-center gap-1 text-[#7f7f88]">
                  <span className="h-2 w-2 rounded-full border border-[#7f7f88]" />
                  <span className="h-2 w-2 rounded-full border border-[#7f7f88]" />
                </span>
                <span className="text-[#5c5c64]">→</span>
                <span className="inline-flex items-center gap-1 text-[#7fe0af]">
                  <span className="h-2 w-2 rounded-full bg-[#58c88c]" />
                  <span className="h-2 w-2 rounded-full bg-[#58c88c]" />
                  <span className="ml-0.5 font-semibold">清零</span>
                </span>
              </div>
            </div>
          </div>

          <button
            type="button"
            disabled={spacedSchedule.dueToday.length === 0}
            onClick={() =>
              onStartDueMistakesQuiz(spacedSchedule.dueToday.map((i) => i.question.id))
            }
            className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs whitespace-nowrap shrink-0 mp-btn-primary"
          >
            <Play className="h-3.5 w-3.5" />
            开始回炉 ({spacedSchedule.dueToday.length})
          </button>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <section className="mp-card p-5 sm:p-6">
          <div className="flex items-center justify-between border-b border-white/[0.06] pb-3">
            <h2 className="text-sm font-bold text-[#f2f1ed]">
              薄弱章节排行
            </h2>
            <span className="font-mono text-xs text-[#7f7f88] tabular-nums">
              已记录 {attemptedChapters.length} / 30 章
            </span>
          </div>

          {attemptedChapters.length === 0 ? (
            <div className="flex flex-wrap items-center justify-center gap-2 py-10 text-xs text-[#8a8a92]">
              <span className="rounded-lg border border-white/[0.08] bg-[#141416] px-2.5 py-1">章节练习 / 模考</span>
              <span className="text-[#5c5c64]">→</span>
              <span className="rounded-lg border border-white/[0.08] bg-[#141416] px-2.5 py-1">自动统计错率</span>
              <span className="text-[#5c5c64]">→</span>
              <span className="rounded-lg border border-[#e0a458]/30 bg-[#e0a458]/10 px-2.5 py-1 text-[#f0c48a]">薄弱排行</span>
            </div>
          ) : (
            <div className="mt-4 space-y-3.5">
              {attemptedChapters.slice(0, 10).map((item) => {
                const pct = Math.round(item.errorRate * 100);
                const statusText =
                  pct >= 50 ? '高频错题' : pct >= 20 ? '待巩固' : '掌握良好';
                const barClass =
                  pct >= 20
                    ? 'bg-gradient-to-r from-[#e0a458] to-[#ff857a]'
                    : 'bg-[#58c88c]';
                const textColor =
                  pct >= 50
                    ? 'text-[#ff9b9b]'
                    : pct >= 20
                      ? 'text-[#f0c48a]'
                      : 'text-[#7fe0af]';

                return (
                  <div key={item.chapter.id} className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="truncate font-medium text-[#f4f3ef]">
                        <span className="font-mono font-bold text-[#e0a458]">
                          {item.chapter.code}
                        </span>{' '}
                        {item.chapter.titleEn}
                      </span>
                      <span className={`shrink-0 font-mono font-medium tabular-nums ${textColor}`}>
                        {statusText} · {pct}% ({item.wrongCount}/{item.attempts})
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.07]">
                      <div
                        className={`h-full rounded-full ${barClass}`}
                        style={{ width: `${Math.max(4, pct)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section className="mp-card p-5 sm:p-6">
          <div className="flex items-center justify-between border-b border-white/[0.06] pb-3">
            <h2 className="text-sm font-bold text-[#f2f1ed]">
              跨章节模块错误率 (≥2 章)
            </h2>
            <span className="font-mono text-xs text-[#7f7f88]">Modules 01–06</span>
          </div>

          <div className="mt-3 divide-y divide-white/[0.06]">
            {moduleSummaries.map((m) => {
              const pct = Math.round(m.errorRate * 100);
              return (
                <div
                  key={m.module.id}
                  className="flex items-center justify-between gap-4 py-3 text-sm"
                >
                  <div className="min-w-0">
                    <div className="truncate font-medium text-[#f4f3ef]">
                      <span className="font-mono text-xs font-semibold text-[#e0a458]">
                        {m.module.code}
                      </span>{' '}
                      {m.module.titleZh}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2 font-mono text-xs tabular-nums">
                    <span className="rounded-md bg-white/[0.05] px-2 py-0.5 text-[11px] text-[#8a8a92]">
                      {m.questionCount} 题
                    </span>
                    {m.attempts > 0 ? (
                      <span
                        className={
                          pct >= 50
                            ? 'font-semibold text-[#ff9b9b]'
                            : pct >= 20
                              ? 'font-semibold text-[#f0c48a]'
                              : 'font-semibold text-[#7fe0af]'
                        }
                      >
                        {pct}% ({m.wrongCount}/{m.attempts})
                      </span>
                    ) : (
                      <span className="text-[#7f7f88]">未测评</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      <section className="mp-card p-5 sm:p-6">
        <div className="flex flex-col justify-between gap-4 border-b border-white/[0.06] pb-4 lg:flex-row lg:items-end">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-[#e0a458]" />
            <h2 className="text-base font-bold text-[#f5f4f0]">
              复习计划生成器
            </h2>
          </div>

          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label className="block text-xs font-medium text-[#a8a8ae]">目标考试日期</label>
              <div className="relative mt-1">
                <Calendar className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-[#7f7f88]" />
                <input
                  type="date"
                  value={targetExamDate}
                  onChange={(e) => onChangeTargetDate(e.target.value)}
                  className="rounded-xl border border-white/12 bg-[#141416] py-1.5 pl-8 pr-2.5 font-mono text-xs text-[#f5f4f0] focus:border-[#e0a458] focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#a8a8ae]">每日学习时长</label>
              <select
                value={dailyMinutes}
                onChange={(e) => setDailyMinutes(Number(e.target.value))}
                className="mt-1 rounded-xl border border-white/12 bg-[#141416] px-2.5 py-1.5 text-xs text-[#f5f4f0] focus:border-[#e0a458] focus:outline-none"
              >
                <option value={30}>30 分钟/天</option>
                <option value={45}>45 分钟/天</option>
                <option value={60}>60 分钟/天</option>
                <option value={90}>90 分钟/天</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-[#a8a8ae]">计划周期</label>
              <select
                value={planDays}
                onChange={(e) => setPlanDays(Number(e.target.value))}
                className="mt-1 rounded-xl border border-white/12 bg-[#141416] px-2.5 py-1.5 text-xs text-[#f5f4f0] focus:border-[#e0a458] focus:outline-none"
              >
                <option value={7}>7 天冲刺计划</option>
                <option value={14}>14 天强化计划</option>
              </select>
            </div>

            <button
              onClick={handleGeneratePlan}
              disabled={generating}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs whitespace-nowrap shrink-0 mp-btn-primary"
            >
              {generating ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              生成复习计划
            </button>
          </div>
        </div>

        {errorMsg && (
          <div className="mt-4 rounded-xl border border-[#ff7878]/35 bg-[#ff7878]/10 px-4 py-2.5 text-xs text-[#ff9b9b]">
            {errorMsg}
          </div>
        )}

        {!revisionPlan ? (
          <div className="flex flex-wrap items-center justify-center gap-2 py-8 text-xs text-[#8a8a92]">
            <span className="rounded-lg border border-white/[0.08] bg-[#141416] px-2.5 py-1">1 考期与时长</span>
            <span className="text-[#5c5c64]">→</span>
            <span className="rounded-lg border border-[#e0a458]/30 bg-[#e0a458]/10 px-2.5 py-1 text-[#f0c48a]">2 生成日程</span>
            <span className="text-[#5c5c64]">→</span>
            <span className="rounded-lg border border-white/[0.08] bg-[#141416] px-2.5 py-1">3 直达刷题</span>
          </div>
        ) : (
          <div className="mt-4 space-y-4">
            <div className="mp-banner p-4 text-xs text-[#f5f4f0]">
              <div className="font-mono font-semibold text-[#e0a458]">
                诊断策略总览 · {revisionPlan.planDays} 天（{revisionPlan.dailyMinutes} 分钟/天）
              </div>
              <p className="mt-1 leading-relaxed text-[#c9c9cf]">{revisionPlan.aiSummaryZh}</p>
            </div>

            <div className="divide-y divide-white/[0.06]">
              {revisionPlan.tasks.map((task) => {
                const mod = task.targetModuleId ? getModuleById(task.targetModuleId) : null;
                return (
                  <div
                    key={task.id}
                    className="flex flex-col justify-between gap-3 py-3.5 sm:flex-row sm:items-center"
                  >
                    <div className="flex items-start gap-3">
                      <button
                        onClick={() => onToggleTask(task.id)}
                        className="mt-0.5 text-[#7f7f88] hover:text-[#e0a458]"
                        aria-label="切换任务完成状态"
                      >
                        {task.completed ? (
                          <CheckSquare className="h-5 w-5 text-[#58c88c]" />
                        ) : (
                          <Square className="h-5 w-5" />
                        )}
                      </button>

                      <div>
                        <div className="flex flex-wrap items-center gap-2 text-xs text-[#8a8a8f]">
                          <span className="font-mono font-semibold text-[#c9c9cf] tabular-nums">
                            Day {task.dayIndex} ({task.dateLabel})
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">{task.estimatedMinutes} min</span>
                          {mod && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono text-[#e0a458]">{mod.code}</span>
                            </>
                          )}
                        </div>
                        <div
                          className={`mt-1 text-sm font-semibold ${
                            task.completed ? 'text-[#7f7f88] line-through' : 'text-[#f5f4f0]'
                          }`}
                        >
                          {task.titleZh}
                        </div>
                        <p className="mt-0.5 text-xs text-[#8a8a8f]">{task.reasonZh}</p>
                      </div>
                    </div>

                    <button
                      onClick={() => onStartTaskQuiz(task)}
                      className="inline-flex items-center gap-1.5 self-start px-3.5 py-1.5 text-xs font-semibold sm:self-center whitespace-nowrap shrink-0 mp-pill"
                    >
                      <Play className="h-3.5 w-3.5" />
                      去执行
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>

      <section className="mp-card p-5 sm:p-6">
        <div className="flex items-center gap-2 border-b border-white/[0.06] pb-3">
          <AlertTriangle className="h-4 w-4 text-[#e0a458]" />
          <h2 className="text-sm font-bold text-[#f2f1ed]">
            错题档案明细 ({mistakes.length})
          </h2>
        </div>

        {mistakes.length === 0 ? (
          <div className="py-8 text-center text-xs text-[#8a8a8f]">
            还没有错题记录。
          </div>
        ) : (
          <div className="mt-2 divide-y divide-white/[0.06]">
            {mistakes.map(({ question, stat }) => {
              const rate = Math.round((stat.wrongCount / Math.max(1, stat.attempts)) * 100);
              const qt = formatQuestionTitle(
                question.paperCode,
                question.questionNumber,
                question.subPart
              );
              return (
                <div key={question.id} className="py-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-semibold text-[#f4f3ef]">
                        {qt.title}
                      </span>
                      {qt.yearTag && <span className="mp-year-pill">{qt.yearTag}</span>}
                      <span className="rounded-full border border-white/12 px-2.5 py-0.5 text-[11px] text-[#9e9ea6]">
                        {question.type === 'mcq' ? '选择题' : '简答题'}
                      </span>
                      <span className="font-mono text-[#e0a458]">
                        {question.chapters
                          .map((id) => getChapterById(id)?.code ?? `Ch ${id}`)
                          .join(' + ')}
                      </span>
                    </div>
                    <span className="font-mono font-semibold text-[#ff9b9b] tabular-nums">
                      错 {stat.wrongCount} 次 / 共 {stat.attempts} 次 ({rate}%)
                    </span>
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-[#c9c9cf]">
                    <ChemText text={question.promptZh || question.promptEn} />
                  </p>
                  {stat.wrongHistory[0] && (
                    <p className="mt-1 text-xs text-[#8a8a8f]">
                      最近作答：<span className="font-mono text-[#ff9b9b]">{stat.wrongHistory[0].userAnswer}</span>
                      {question.correctOption && (
                        <>
                          {' · '}正确选项：<span className="font-mono font-semibold text-[#7fe0af]">{question.correctOption}</span>
                        </>
                      )}
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
      <PrintableWorksheetModal
        isOpen={printMistakesOpen}
        onClose={() => setPrintMistakesOpen(false)}
        title={`9701Easytest 高频错题专练卷 (${mistakes.length} 题)`}
        subtitle="按错题次数降序排版 · 适合考前纸质打印刷题"
        questions={mistakes.map((m) => m.question)}
      />
    </div>
  );
}
