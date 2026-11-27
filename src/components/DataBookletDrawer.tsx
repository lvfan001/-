import React, { useMemo, useState } from 'react';
import { BookOpen, Search, X } from 'lucide-react';
import {
  CNMR_SHIFTS,
  ELECTRODE_POTENTIALS,
  HNMR_SHIFTS,
  IR_ABSORPTION_TABLE,
  PERIODIC_ELEMENTS,
  type PeriodicElement,
} from '../data/dataBooklet.ts';

interface DataBookletDrawerProps {
  isOpen: boolean;
  onClose: () => void;
}

type BookletTab = 'periodic' | 'ir' | 'nmr' | 'electrode';

const BLOCK_STYLES: Record<PeriodicElement['block'], string> = {
  h: 'border-sky-400/35 bg-sky-500/10',
  s: 'border-amber-400/35 bg-amber-500/10',
  p: 'border-emerald-400/30 bg-emerald-500/10',
  d: 'border-violet-400/30 bg-violet-500/10',
  f: 'border-rose-400/30 bg-rose-500/10',
};

export function DataBookletDrawer({ isOpen, onClose }: DataBookletDrawerProps) {
  const [tab, setTab] = useState<BookletTab>('periodic');
  const [query, setQuery] = useState('');
  const [selectedEl, setSelectedEl] = useState<PeriodicElement>(
    () => PERIODIC_ELEMENTS.find((e) => e.z === 6) ?? PERIODIC_ELEMENTS[0]
  );

  const matchedSet = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return null;
    const set = new Set<number>();
    for (const el of PERIODIC_ELEMENTS) {
      if (
        el.symbol.toLowerCase().includes(q) ||
        el.name.toLowerCase().includes(q) ||
        String(el.z) === q ||
        el.ar.includes(q)
      ) {
        set.add(el.z);
      }
    }
    return set;
  }, [query]);

  const { mainRows, lanthanoids, actinoids } = useMemo(() => {
    const byPos = new Map<string, PeriodicElement>();
    for (const el of PERIODIC_ELEMENTS) {
      byPos.set(`${el.row}-${el.col}`, el);
    }
    const rows: Array<Array<PeriodicElement | null>> = [];
    for (let r = 1; r <= 7; r++) {
      const cells: Array<PeriodicElement | null> = [];
      for (let c = 1; c <= 18; c++) {
        cells.push(byPos.get(`${r}-${c}`) ?? null);
      }
      rows.push(cells);
    }
    return {
      mainRows: rows,
      lanthanoids: PERIODIC_ELEMENTS.filter((e) => e.row === 8),
      actinoids: PERIODIC_ELEMENTS.filter((e) => e.row === 9),
    };
  }, []);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/75 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="flex h-full w-full max-w-4xl flex-col border-l border-white/15 bg-[#141416] text-[#F8F7F4] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 border-b border-white/10 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <BookOpen className="h-4 w-4 text-[#E0A458]" />
            <div>
              <div className="font-mono text-[10px] uppercase tracking-[0.18em] text-[#E0A458]">
                CAIE 9701 DATA BOOKLET
              </div>
              <h2 className="text-sm font-semibold text-[#F8F7F4]">
                考纲高频速查手册（周期表 / IR / NMR / 电极电势）
              </h2>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-[#18181A] px-2.5 py-1.5 text-xs text-[#F8F7F4]/80 hover:border-[#E0A458] hover:text-[#E0A458]"
          >
            <X className="h-3.5 w-3.5" />
            关闭
          </button>
        </div>

        <div className="flex flex-wrap gap-1.5 border-b border-white/10 bg-[#111113] px-5 py-2.5">
          {(
            [
              { id: 'periodic', label: '周期表 & Ar' },
              { id: 'ir', label: 'IR 红外波数' },
              { id: 'nmr', label: '¹H / ¹³C NMR' },
              { id: 'electrode', label: '标准电极电势 E°' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`rounded-lg px-3 py-1.5 font-mono text-xs font-medium transition-colors ${
                tab === item.id
                  ? 'bg-[#E0A458] font-semibold text-[#111113]'
                  : 'border border-white/10 bg-[#18181A] text-[#F8F7F4]/70 hover:text-[#F8F7F4]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto p-5">
          {tab === 'periodic' && (
            <div className="space-y-4">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-[#F8F7F4]/40" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => {
                    const val = e.target.value;
                    setQuery(val);
                    const q = val.trim().toLowerCase();
                    if (q) {
                      const first = PERIODIC_ELEMENTS.find(
                        (el) =>
                          el.symbol.toLowerCase().includes(q) ||
                          el.name.toLowerCase().includes(q) ||
                          String(el.z) === q ||
                          el.ar.includes(q)
                      );
                      if (first) setSelectedEl(first);
                    }
                  }}
                  placeholder="快速搜索元素符号、英文名或原子序数（如 Cl、Cu、26、35.5）..."
                  className="w-full rounded-lg border border-white/15 bg-[#18181A] py-2 pl-9 pr-3 text-xs text-[#F8F7F4] placeholder:text-[#F8F7F4]/35 focus:border-[#E0A458] focus:outline-none"
                />
              </div>

              {/* 官方 4 项数值信息卡 */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E0A458]/35 bg-[#18181A] px-4 py-3">
                <div className="flex items-center gap-3">
                  <div className="flex h-12 w-12 flex-col items-center justify-center rounded-lg border border-[#E0A458]/50 bg-[#E0A458]/15 font-mono">
                    <span className="text-[10px] text-[#E0A458]">{selectedEl.z}</span>
                    <span className="text-base font-bold text-[#F8F7F4] leading-tight">
                      {selectedEl.symbol}
                    </span>
                  </div>
                  <div>
                    <div className="text-sm font-semibold capitalize text-[#F8F7F4]">
                      {selectedEl.name}
                    </div>
                    <div className="font-mono text-xs text-[#F8F7F4]/60">
                      Atomic number: {selectedEl.z} · Relative atomic mass (Ar):{' '}
                      <span className="font-semibold text-[#E0A458]">{selectedEl.ar}</span>
                    </div>
                  </div>
                </div>
                <div className="font-mono text-[11px] text-[#F8F7F4]/45">
                  CAIE 9701 Data Booklet 第 17 页完整 114 元素
                </div>
              </div>

              {/* 18 族完整周期表 */}
              <div className="overflow-x-auto pb-2">
                <div className="min-w-[760px] space-y-1">
                  <div className="grid grid-cols-18 gap-1 text-center font-mono text-[10px] text-[#F8F7F4]/40">
                    {Array.from({ length: 18 }, (_, idx) => (
                      <div key={idx}>{idx + 1}</div>
                    ))}
                  </div>
                  {mainRows.map((row, rIdx) => (
                    <div key={rIdx} className="grid grid-cols-18 gap-1">
                      {row.map((el, cIdx) => {
                        if (!el) {
                          if ((rIdx === 5 || rIdx === 6) && cIdx === 2) {
                            return (
                              <div
                                key={cIdx}
                                className="flex items-center justify-center rounded border border-dashed border-rose-400/30 bg-rose-500/5 font-mono text-[9px] text-rose-300/75"
                              >
                                {rIdx === 5 ? '57–71' : '89–103'}
                              </div>
                            );
                          }
                          return <div key={cIdx} />;
                        }
                        const isSelected = selectedEl.z === el.z;
                        const isMatched = matchedSet ? matchedSet.has(el.z) : true;
                        return (
                          <button
                            key={el.z}
                            type="button"
                            onClick={() => setSelectedEl(el)}
                            className={`flex flex-col items-center rounded border p-1 text-center transition-all ${
                              BLOCK_STYLES[el.block]
                            } ${
                              isSelected
                                ? 'ring-2 ring-[#E0A458] border-[#E0A458]'
                                : 'hover:border-white/40'
                            } ${isMatched ? 'opacity-100' : 'opacity-25'}`}
                          >
                            <span className="font-mono text-[8px] leading-none text-[#F8F7F4]/55">
                              {el.z}
                            </span>
                            <span className="font-mono text-xs font-bold leading-tight text-[#F8F7F4]">
                              {el.symbol}
                            </span>
                            <span className="font-mono text-[8px] leading-none text-[#E0A458] tabular-nums">
                              {el.ar}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  ))}

                  <div className="pt-2 space-y-1">
                    {[
                      { label: '镧系 57–71', list: lanthanoids },
                      { label: '锕系 89–103', list: actinoids },
                    ].map((series) => (
                      <div key={series.label} className="grid grid-cols-18 gap-1 items-center">
                        <div className="col-span-2 text-right pr-1 font-mono text-[9px] text-[#F8F7F4]/50">
                          {series.label}
                        </div>
                        {series.list.map((el) => {
                          const isSelected = selectedEl.z === el.z;
                          const isMatched = matchedSet ? matchedSet.has(el.z) : true;
                          return (
                            <button
                              key={el.z}
                              type="button"
                              onClick={() => setSelectedEl(el)}
                              className={`flex flex-col items-center rounded border p-1 text-center transition-all ${
                                BLOCK_STYLES[el.block]
                              } ${
                                isSelected
                                  ? 'ring-2 ring-[#E0A458] border-[#E0A458]'
                                  : 'hover:border-white/40'
                              } ${isMatched ? 'opacity-100' : 'opacity-25'}`}
                            >
                              <span className="font-mono text-[8px] leading-none text-[#F8F7F4]/55">
                                {el.z}
                              </span>
                              <span className="font-mono text-xs font-bold leading-tight text-[#F8F7F4]">
                                {el.symbol}
                              </span>
                              <span className="font-mono text-[8px] leading-none text-[#E0A458] tabular-nums">
                                {el.ar}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
              <p className="font-mono text-[11px] text-[#F8F7F4]/45">
                注：CAIE 9701 计算题相对原子质量统一采用官方 1 位小数标准（如 Cl = 35.5，Cu = 63.5，Fe = 55.8）。
              </p>
            </div>
          )}

          {tab === 'ir' && (
            <div className="space-y-3">
              <p className="text-xs text-[#F8F7F4]/60">
                Characteristic infrared absorption frequencies (CAIE 9701 Syllabus)：
              </p>
              <div className="overflow-hidden rounded-xl border border-white/10 bg-[#18181A]">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-white/10 bg-[#111113] font-mono text-[11px] text-[#F8F7F4]/55">
                    <tr>
                      <th className="px-3.5 py-2.5">化学键</th>
                      <th className="px-3.5 py-2.5">官能团</th>
                      <th className="px-3.5 py-2.5">波数范围</th>
                      <th className="px-3.5 py-2.5">峰形特征</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.06]">
                    {IR_ABSORPTION_TABLE.map((row, idx) => (
                      <tr key={idx} className="hover:bg-white/[0.02]">
                        <td className="px-3.5 py-2.5 font-mono font-semibold text-[#E0A458]">
                          {row.bond}
                        </td>
                        <td className="px-3.5 py-2.5 text-[#F8F7F4]/85">{row.groupZh}</td>
                        <td className="px-3.5 py-2.5 font-mono text-[#F8F7F4] tabular-nums">
                          {row.range}
                        </td>
                        <td className="px-3.5 py-2.5 text-[#F8F7F4]/65">{row.appearance}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === 'nmr' && (
            <div className="space-y-5">
              <div>
                <h3 className="mb-2 font-mono text-xs font-semibold text-[#E0A458]">
                  ¹H NMR 化学位移 δ (ppm)
                </h3>
                <div className="overflow-hidden rounded-xl border border-white/10 bg-[#18181A]">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-white/10 bg-[#111113] font-mono text-[11px] text-[#F8F7F4]/55">
                      <tr>
                        <th className="px-3 py-2">氢环境</th>
                        <th className="px-3 py-2">δ (ppm)</th>
                        <th className="px-3 py-2">考场提示</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/[0.06]">
                      {HNMR_SHIFTS.map((row, idx) => (
                        <tr key={idx}>
                          <td className="px-3 py-2 font-mono text-[#F8F7F4]">{row.env}</td>
                          <td className="px-3 py-2 font-mono font-semibold text-[#E0A458] tabular-nums whitespace-nowrap">
                            {row.shiftPpm}
                          </td>
                          <td className="px-3 py-2 text-[#F8F7F4]/65">{row.noteZh}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div>
                <h3 className="mb-2 font-mono text-xs font-semibold text-emerald-300">
                  ¹³C NMR 化学位移 δ (ppm)
                </h3>
                <div className="overflow-hidden rounded-xl border border-white/10 bg-[#18181A]">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-white/10 bg-[#111113] font-mono text-[11px] text-[#F8F7F4]/55">
                      <tr>
                        <th className="px-3 py-2">碳环境</th>
                        <th className="px-3 py-2">δ (ppm)</th>
                        <th className="px-3 py-2">说明</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/[0.06]">
                      {CNMR_SHIFTS.map((row, idx) => (
                        <tr key={idx}>
                          <td className="px-3 py-2 font-mono text-[#F8F7F4]">{row.env}</td>
                          <td className="px-3 py-2 font-mono font-semibold text-emerald-300 tabular-nums whitespace-nowrap">
                            {row.shiftPpm}
                          </td>
                          <td className="px-3 py-2 text-[#F8F7F4]/65">{row.noteZh}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {tab === 'electrode' && (
            <div className="space-y-3">
              <p className="text-xs text-[#F8F7F4]/60">
                高频标准电极电势 E° (298 K, 1 mol dm⁻³)，越靠下氧化性越强（更容易发生还原反应）：
              </p>
              <div className="overflow-hidden rounded-xl border border-white/10 bg-[#18181A]">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-white/10 bg-[#111113] font-mono text-[11px] text-[#F8F7F4]/55">
                    <tr>
                      <th className="px-3.5 py-2.5">电极半反应 (Reduction)</th>
                      <th className="px-3.5 py-2.5 text-right">E° / V</th>
                      <th className="px-3.5 py-2.5">高频场景</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.06]">
                    {ELECTRODE_POTENTIALS.map((row, idx) => (
                      <tr key={idx} className="hover:bg-white/[0.02]">
                        <td className="px-3.5 py-2 font-mono text-[#F8F7F4]">{row.halfEquation}</td>
                        <td
                          className={`px-3.5 py-2 text-right font-mono font-semibold tabular-nums ${
                            row.eTheta.startsWith('-')
                              ? 'text-sky-300'
                              : row.eTheta === '0.00'
                                ? 'text-[#F8F7F4]'
                                : 'text-[#E0A458]'
                          }`}
                        >
                          {row.eTheta}
                        </td>
                        <td className="px-3.5 py-2 text-[#F8F7F4]/60">{row.noteZh || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
