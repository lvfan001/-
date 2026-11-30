import React, { useState } from 'react';
import { Layers, Play } from 'lucide-react';
import type { Question, QuestionStat } from '../types/chemistry.ts';
import { CHAPTERS } from '../data/syllabus.ts';
import {
  buildBooklets,
  isBookletDone,
  SELF_SELECT_PRESETS,
  selfSelectPool,
  selfSelectCrossPool,
  type Booklet,
} from '../utils/booklets.ts';

interface SelfSelectViewProps {
  questions: Question[];
  statsMap: Record<string, QuestionStat>;
  onStartBooklet: (questions: Question[], title: string, subtitle: string) => void;
}

export function SelfSelectView({ questions, statsMap, onStartBooklet }: SelfSelectViewProps) {
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [pool, setPool] = useState<Question[]>([]);
  const [currentTitle, setCurrentTitle] = useState('');
  const [booklets, setBooklets] = useState<Booklet[]>([]);

  const mcqCount = pool.filter((q) => q.type === 'mcq').length;
  const structuredCount = pool.length - mcqCount;

  const selectPreset = (preset: (typeof SELF_SELECT_PRESETS)[number]) => {
    const p = selfSelectPool(questions, preset);
    setPool(p);
    setCurrentTitle(preset.titleZh);
    setBooklets(buildBooklets(preset.id, p));
    setSelected(new Set(preset.chapterIds || []));
  };

  const toggleChapter = (id: number) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelected(next);
    const ids = Array.from(next);
    if (ids.length >= 2) {
      const p = selfSelectCrossPool(questions, ids);
      setPool(p);
      setCurrentTitle('章节自选 · 交叉题');
      setBooklets(buildBooklets('ss-custom', p));
    } else {
      setPool([]);
      setCurrentTitle('');
      setBooklets([]);
    }
  };

  const startBooklet = (b: Booklet) => {
    const byId = new Map(pool.map((q) => [q.id, q]));
    const chosen = b.questionIds
      .map((id) => byId.get(id))
      .filter((q): q is Question => Boolean(q));
    onStartBooklet(chosen, `${currentTitle} · ${b.title}`, `${b.count} 题 · ${b.totalMarks} 分 · 章节自选`);
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-white/10 pb-5">
        <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-[#F8F7F4]/50">
          MODULE 03 · CROSS-CHAPTER SELF-SELECT (≥2 CHAPTERS)
        </p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight text-[#F8F7F4]">章节自选</h1>
        <p className="mt-1.5 max-w-3xl text-sm text-[#F8F7F4]/65">
          自选若干章节，仅展示这些章节之间的交叉题（题目章节标签完全落在所选集合内）。可点选预设分组快速勾选，或自由勾选章节，命中题按约 10 分/册拆分练习。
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
              onClick={() => selectPreset(p)}
              className={`rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${
                currentTitle === p.titleZh
                  ? 'border-[#E0A458] bg-[#E0A458]/15 text-[#E0A458]'
                  : 'border-white/12 bg-[#141416] text-[#F8F7F4]/80 hover:border-[#E0A458]/60 hover:text-[#E0A458]'
              }`}
            >
              {p.titleZh}
            </button>
          ))}
        </div>
      </section>

      {/* 自由勾选 */}
      <section className="rounded-xl border border-white/10 bg-[#18181A] p-4">
        <div className="text-xs font-semibold text-[#F8F7F4]/85">自由勾选章节（≥2 章）</div>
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

        <div className="mt-3 text-xs font-medium text-[#E0A458]">
          {selected.size < 2
            ? `已选 ${selected.size} 章 · 请至少勾选 2 个章节`
            : `已选 ${selected.size} 章 · 交叉题 ${pool.length} 道（选择 ${mcqCount} / 简答 ${structuredCount}）`}
        </div>
      </section>

      {/* 题册列表 */}
      {booklets.length > 0 && (
        <section className="space-y-2">
          <div className="text-xs font-semibold text-[#F8F7F4]/70">题册（约 10 分/册）</div>
          <div className="max-h-96 space-y-1.5 overflow-y-auto rounded-lg border border-white/[0.06] bg-[#111113] p-2">
            {booklets.map((b) => {
              const done = isBookletDone(b, statsMap);
              return (
                <button
                  key={b.id}
                  type="button"
                  onClick={() => startBooklet(b)}
                  className="flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-2 text-left transition-colors hover:bg-white/[0.06]"
                >
                  <span className="text-xs text-[#F8F7F4]/80">
                    {b.title} · {b.count} 题 · {b.totalMarks} 分
                    {b.mcqCount > 0 ? ` · 含 ${b.mcqCount} 选择` : ''}
                  </span>
                  <span
                    className={`shrink-0 text-xs font-semibold ${
                      done ? 'text-[#58C88C]' : 'text-[#E0A458]'
                    }`}
                  >
                    {done ? '✓ 已完成' : '开始'}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {booklets.length === 0 && selected.size >= 2 && (
        <div className="py-8 text-center text-sm text-[#F8F7F4]/45">
          该章节组合暂无交叉题，请换选其他章节。
        </div>
      )}
    </div>
  );
}
