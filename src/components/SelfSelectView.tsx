import React, { useMemo, useState } from 'react';
import { Layers, Play, RefreshCw } from 'lucide-react';
import type { Question } from '../types/chemistry.ts';
import { CHAPTERS } from '../data/syllabus.ts';
import {
  assembleSelfSelectPaper,
  SELF_SELECT_PRESETS,
  selfSelectPools,
} from '../utils/booklets.ts';

interface SelfSelectViewProps {
  questions: Question[];
  onStartBooklet: (questions: Question[], title: string, subtitle: string) => void;
}

const COUNT_OPTIONS = [20, 40, 60];

export function SelfSelectView({ questions, onStartBooklet }: SelfSelectViewProps) {
  const [presetId, setPresetId] = useState('');
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [count, setCount] = useState(40);

  const pools = useMemo(() => {
    const sel = Array.from(selected);
    if (!sel.length) return { cross: [], union: [] };
    const preset = presetId ? SELF_SELECT_PRESETS.find((p) => p.id === presetId) : undefined;
    if (preset?.mode === 'topic' && preset.chapterTopics) {
      // 主题分组：勾选章节 → 主题（如 AS 分化 ch3→ms / ch18→ir）
      const topics = sel
        .map((c) => preset.chapterTopics![c])
        .filter((t): t is string => Boolean(t));
      const pool = questions.filter((q) => (q.topics || []).some((t) => topics.includes(t)));
      return { cross: pool, union: pool };
    }
    return selfSelectPools(questions, sel);
  }, [questions, presetId, selected]);

  const [shuffleTick, setShuffleTick] = useState(0);
  const reshuffledPaper = useMemo(
    () => assembleSelfSelectPaper(pools.cross, pools.union, count),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pools.cross, pools.union, count, shuffleTick]
  );

  const mcqCount = reshuffledPaper.filter((q) => q.type === 'mcq').length;
  const structuredCount = reshuffledPaper.length - mcqCount;

  const currentTitle = presetId
    ? (SELF_SELECT_PRESETS.find((p) => p.id === presetId)?.titleZh ?? '章节自选')
    : '章节自选';

  // 选中分组时章节联动：仅展示该分组涵盖章节
  const visibleChapters = useMemo(() => {
    if (!presetId) return CHAPTERS;
    const preset = SELF_SELECT_PRESETS.find((p) => p.id === presetId);
    if (!preset?.chapterIds?.length) return CHAPTERS;
    const ids = new Set(preset.chapterIds);
    return CHAPTERS.filter((c) => ids.has(c.id));
  }, [presetId]);

  const chapterLabel = (c: { id: number; code: string }) => {
    if (!presetId) return c.code;
    const labels = SELF_SELECT_PRESETS.find((p) => p.id === presetId)?.chapterLabels || {};
    return labels[c.id] || c.code;
  };

  const selectPreset = (id: string) => {
    const preset = SELF_SELECT_PRESETS.find((p) => p.id === id);
    if (!preset) return;
    if (presetId === id) {
      // 再点已选分组 = 取消，回到自由勾选
      setPresetId('');
      setSelected(new Set());
      return;
    }
    setPresetId(id);
    setSelected(new Set(preset.chapterIds || []));
  };

  const toggleChapter = (id: number) => {
    // 保持分组（不清空），在分组范围内勾选/取消章节
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelected(next);
  };

  const start = () => {
    if (!reshuffledPaper.length) return;
    const subtitle = `${reshuffledPaper.length} 题 · 选择 ${mcqCount} 排前 · 简答 ${structuredCount} 排后 · 自动组卷`;
    onStartBooklet(reshuffledPaper, currentTitle, subtitle);
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-white/10 pb-5">
        <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-[#F8F7F4]/50">
          MODULE 03 · CROSS-CHAPTER SELF-SELECT (EXAM SCOPE)
        </p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight text-[#F8F7F4]">章节自选</h1>
        <p className="mt-1.5 max-w-3xl text-sm text-[#F8F7F4]/65">
          自选章节作为考试范围，自动抽题组成一张模拟试卷；综合题安排在卷末，选择题在前、简答题在后。
        </p>
      </div>

      {/* 预设分组 */}
      <section className="rounded-xl border border-white/10 bg-[#18181A] p-4">
        <div className="flex items-center gap-2 text-xs font-semibold text-[#F8F7F4]/85">
          <Layers className="h-3.5 w-3.5 text-[#E0A458]" />
          预设分组
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          {SELF_SELECT_PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => selectPreset(p.id)}
              className={`rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${
                presetId === p.id
                  ? 'border-[#E0A458] bg-[#E0A458]/15 text-[#E0A458]'
                  : 'border-white/12 bg-[#141416] text-[#F8F7F4]/80 hover:border-[#E0A458]/60 hover:text-[#E0A458]'
              }`}
            >
              {p.titleZh}
              <span className="ml-1.5 text-[#F8F7F4]/45">{pools.union.length}</span>
            </button>
          ))}
        </div>
      </section>

      {/* 自由勾选 */}
      <section className="rounded-xl border border-white/10 bg-[#18181A] p-4">
        <div className="text-xs font-semibold text-[#F8F7F4]/85">
          {presetId ? '本分组涵盖章节（点击可切换自由勾选）' : '自由勾选章节（考试范围）'}
        </div>

        {presetId ? (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {visibleChapters.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => toggleChapter(c.id)}
                className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
                  selected.has(c.id)
                    ? 'bg-[#E0A458] text-[#111113]'
                    : 'bg-[#141416] text-[#F8F7F4]/70 hover:bg-white/[0.08]'
                }`}
              >
                {chapterLabel(c)}
              </button>
            ))}
          </div>
        ) : (
          <div className="mt-3 space-y-2">
            {(['AS', 'A2'] as const).map((lvl) => (
              <div key={lvl}>
                <div className="font-mono text-[10px] uppercase text-[#F8F7F4]/45">
                  {lvl === 'AS' ? 'AS（Ch 1–18）' : 'A2（Ch 19–30）'}
                </div>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {CHAPTERS.filter((c) => c.level === lvl).map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => toggleChapter(c.id)}
                      className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
                        selected.has(c.id)
                          ? 'bg-[#E0A458] text-[#111113]'
                          : 'bg-[#141416] text-[#F8F7F4]/70 hover:bg-white/[0.08]'
                      }`}
                    >
                      {c.code}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="mt-3 text-xs font-medium text-[#E0A458]">
          {selected.size === 0 && !presetId ? (
            '请选择预设分组或至少勾选 1 个章节'
          ) : (
            `已选 ${presetId ? '分组' : selected.size + ' 章'} · 共 ${pools.union.length} 题`
          )}
        </div>
      </section>

      {/* 抽题数 + 组卷结果 */}
      {reshuffledPaper.length > 0 && (
        <section className="rounded-xl border border-white/10 bg-[#18181A] p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs font-semibold text-[#F8F7F4]/85">抽题数</div>
            <div className="flex gap-2">
              {COUNT_OPTIONS.map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setCount(n)}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                    count === n
                      ? 'bg-[#E0A458] text-[#111113]'
                      : 'bg-[#141416] text-[#F8F7F4]/70 hover:bg-white/[0.08]'
                  }`}
                >
                  {n} 题
                </button>
              ))}
            </div>
          </div>

          <div className="mt-4 rounded-lg bg-white/[0.04] px-4 py-3">
            <div className="text-sm font-semibold text-[#F8F7F4]">{currentTitle}</div>
            <div className="mt-1 text-xs text-[#F8F7F4]/60">
              共 {reshuffledPaper.length} 题 · 选择 {mcqCount} 排前 · 简答 {structuredCount} 排后 · 题号连续
            </div>
          </div>

          <div className="mt-4 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={start}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#E0A458] px-4 py-2 text-xs font-semibold text-[#111113] transition-colors hover:bg-[#EBB66E]"
            >
              <Play className="h-3.5 w-3.5" />
              开始作答
            </button>
            <button
              type="button"
              onClick={() => setShuffleTick((t) => t + 1)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/12 bg-[#141416] px-4 py-2 text-xs font-medium text-[#F8F7F4]/85 transition-colors hover:border-[#E0A458]/60 hover:text-[#E0A458]"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              换一批
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
