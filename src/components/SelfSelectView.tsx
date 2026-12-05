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

  const presetCounts = useMemo(() => {
    const map: Record<string, number> = {};
    for (const p of SELF_SELECT_PRESETS) {
      if (p.mode === 'topic' && p.chapterTopics) {
        const topics = Object.values(p.chapterTopics);
        map[p.id] = questions.filter((q) =>
          (q.topics || []).some((t) => topics.includes(t))
        ).length;
      } else {
        map[p.id] = selfSelectPools(questions, p.chapterIds || []).union.length;
      }
    }
    return map;
  }, [questions]);

  const pools = useMemo(() => {
    const sel = Array.from(selected);
    if (!sel.length) return { cross: [], union: [] };
    const preset = presetId ? SELF_SELECT_PRESETS.find((p) => p.id === presetId) : undefined;
    if (preset?.mode === 'topic' && preset.chapterTopics) {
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

  const visibleChapters = useMemo(() => {
    if (!presetId) return CHAPTERS;
    const preset = SELF_SELECT_PRESETS.find((p) => p.id === presetId);
    if (!preset?.chapterIds?.length) return CHAPTERS;
    const ids = new Set(preset.chapterIds);
    return CHAPTERS.filter((c) => ids.has(c.id));
  }, [presetId]);

  const chapterLabel = (c: { id: number; code: string; titleZh: string }) => {
    if (!presetId) return `${c.code} ${c.titleZh.slice(0, 6)}`;
    const labels = SELF_SELECT_PRESETS.find((p) => p.id === presetId)?.chapterLabels || {};
    return labels[c.id] || c.code;
  };

  const selectPreset = (id: string) => {
    const preset = SELF_SELECT_PRESETS.find((p) => p.id === id);
    if (!preset) return;
    if (presetId === id) {
      setPresetId('');
      setSelected(new Set());
      return;
    }
    setPresetId(id);
    setSelected(new Set(preset.chapterIds || []));
  };

  const toggleChapter = (id: number) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelected(next);
  };

  const selectLevel = (lvl: 'AS' | 'A2') => {
    const next = new Set(selected);
    for (const c of CHAPTERS) {
      if (c.level === lvl) next.add(c.id);
    }
    setSelected(next);
  };

  const start = () => {
    if (!reshuffledPaper.length) return;
    const subtitle = `${reshuffledPaper.length} 题 · 选择 ${mcqCount} · 简答 ${structuredCount}`;
    onStartBooklet(reshuffledPaper, currentTitle, subtitle);
  };

  return (
    <div className="space-y-5">
      <div className="border-b border-white/[0.06] pb-4">
        <h1 className="text-xl font-bold tracking-tight text-[#f5f4f0] sm:text-2xl">
          章节自选
        </h1>
      </div>

      {/* Two-Column Layout matching .ss-row in miniprogram/pages/chapters */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 lg:items-start">
        {/* Left: Preset Groups */}
        <section className="mp-card p-5">
          <div className="flex items-center gap-2 text-sm font-bold text-[#f8f7f4]">
            <Layers className="h-4 w-4 text-[#e0a458]" />
            预设分组
          </div>
          <div className="mt-4 flex flex-col gap-2.5">
            {SELF_SELECT_PRESETS.map((p) => {
              const active = presetId === p.id;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => selectPreset(p.id)}
                  className={`flex items-center justify-between rounded-xl border px-4 py-3 text-left transition-colors ${
                    active
                      ? 'border-[#e0a458] bg-[#e0a458] text-[#1a1208]'
                      : 'border-white/10 bg-white/[0.05] text-[#f8f7f4] hover:border-[#e0a458]/50'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-sm font-semibold">{p.titleZh}</div>
                    {p.chapterIds && p.chapterIds.length > 0 && (
                      <div
                        className={`mt-0.5 text-[11px] ${
                          active ? 'text-[#1a1208]/75' : 'text-[#8a8a8e]'
                        }`}
                      >
                        {p.chapterIds.length === 1
                          ? `Ch ${p.chapterIds[0]}`
                          : p.chapterIds.every((id, idx) => idx === 0 || id === p.chapterIds![idx - 1] + 1)
                            ? `Ch ${p.chapterIds[0]}–${p.chapterIds[p.chapterIds.length - 1]}`
                            : p.chapterIds.map((id) => `Ch ${id}`).join(' + ')}
                      </div>
                    )}
                  </div>
                  <span
                    className={`ml-3 shrink-0 font-mono text-xs font-semibold tabular-nums ${
                      active ? 'text-[#1a1208]' : 'text-[#e0a458]'
                    }`}
                  >
                    {presetCounts[p.id] ?? 0} 题
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Right: Chapter Checkboxes */}
        <section className="mp-card p-5">
          <div className="flex items-center justify-between gap-3">
            <div className="text-sm font-bold text-[#f8f7f4]">勾选章节</div>
            {!presetId && (
              <div className="flex items-center gap-3 text-xs font-medium text-[#e0a458]">
                <button
                  type="button"
                  onClick={() => selectLevel('AS')}
                  className="hover:text-[#f0c48a]"
                >
                  全选AS
                </button>
                <button
                  type="button"
                  onClick={() => selectLevel('A2')}
                  className="hover:text-[#f0c48a]"
                >
                  全选A2
                </button>
                {selected.size > 0 && (
                  <button
                    type="button"
                    onClick={() => setSelected(new Set())}
                    className="text-[#8a8a8f] hover:text-[#f5f4f0]"
                  >
                    清空
                  </button>
                )}
              </div>
            )}
          </div>

          {presetId ? (
            <div className="mt-4 flex flex-wrap gap-2">
              {visibleChapters.map((c) => {
                const on = selected.has(c.id);
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => toggleChapter(c.id)}
                    className={`rounded-full border px-3.5 py-1.5 text-xs transition-colors ${
                      on
                        ? 'border-[#e0a458] bg-[#e0a458] font-semibold text-[#1a1208]'
                        : 'border-white/10 bg-white/[0.05] text-[#c8c8cd] hover:border-white/25'
                    }`}
                  >
                    {chapterLabel(c)}
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="mt-4 space-y-4">
              {(['AS', 'A2'] as const).map((lvl) => (
                <div key={lvl}>
                  <div className="text-xs font-semibold text-[#a8a8ae]">
                    {lvl === 'AS' ? 'AS（Ch 1–18）' : 'A2（Ch 19–30）'}
                  </div>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {CHAPTERS.filter((c) => c.level === lvl).map((c) => {
                      const on = selected.has(c.id);
                      return (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => toggleChapter(c.id)}
                          className={`rounded-full border px-3 py-1.5 text-xs transition-colors ${
                            on
                              ? 'border-[#e0a458] bg-[#e0a458] font-semibold text-[#1a1208]'
                              : 'border-white/10 bg-white/[0.05] text-[#c8c8cd] hover:border-white/25'
                          }`}
                        >
                          {c.code}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="mt-4 flex flex-wrap items-center gap-2 text-xs font-semibold tabular-nums">
            {selected.size > 0 ? (
              <>
                <span className="rounded-md bg-[#e0a458]/14 px-2.5 py-0.5 text-[#f0c48a]">
                  已选 {selected.size} 章
                </span>
                <span className="rounded-md bg-white/[0.06] px-2.5 py-0.5 text-[#c9c9cf]">
                  共 {pools.union.length} 题
                </span>
              </>
            ) : (
              <span className="text-[#8a8a8f]">请至少勾选 1 个章节</span>
            )}
          </div>
        </section>
      </div>

      {/* Bottom Result & Count Card */}
      {reshuffledPaper.length > 0 && (
        <section className="mp-card p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-sm font-bold text-[#f8f7f4]">抽题数</div>
            <div className="flex gap-2">
              {COUNT_OPTIONS.map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setCount(n)}
                  className={`rounded-full border px-4 py-1.5 text-xs transition-colors ${
                    count === n
                      ? 'border-[#e0a458] bg-[#e0a458] font-semibold text-[#1a1208]'
                      : 'border-white/10 bg-white/[0.05] text-[#c8c8cd] hover:border-white/25'
                  }`}
                >
                  {n} 题
                </button>
              ))}
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white/[0.04] px-4 py-3.5">
            <div className="text-sm font-bold text-[#f8f7f4]">{currentTitle}</div>
            <div className="flex flex-wrap items-center gap-1.5 font-mono text-[11px] tabular-nums">
              <span className="rounded-md bg-[#e0a458]/14 px-2 py-0.5 font-semibold text-[#f0c48a]">
                {reshuffledPaper.length} 题
              </span>
              <span className="rounded-md bg-white/[0.06] px-2 py-0.5 text-[#c9c9cf]">
                选择 {mcqCount}
              </span>
              <span className="rounded-md bg-white/[0.06] px-2 py-0.5 text-[#c9c9cf]">
                简答 {structuredCount}
              </span>
            </div>
          </div>

          <div className="mt-4 flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={start}
              className="inline-flex flex-1 items-center justify-center gap-1.5 px-5 py-2.5 text-xs sm:flex-initial mp-btn-primary"
            >
              <Play className="h-3.5 w-3.5" />
              开始作答
            </button>
            <button
              type="button"
              onClick={() => setShuffleTick((t) => t + 1)}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-white/[0.08] px-5 py-2.5 text-xs font-medium text-[#f8f7f4] transition-colors hover:bg-white/[0.14] sm:flex-initial"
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
