import React, { useEffect, useRef, useState } from 'react';
import { Eraser, PenTool, RotateCcw, Trash2, X } from 'lucide-react';

export interface BoardStroke {
  color: string;
  width: number;
  eraser: boolean;
  points: Array<{ x: number; y: number }>;
}

interface HandwritingBoardModalProps {
  isOpen: boolean;
  title?: string;
  initialStrokes?: BoardStroke[];
  onSave: (result: { dataUrl: string; strokes: BoardStroke[] }) => void;
  onClose: () => void;
}

const COLORS = ['#F8F7F4', '#E0A458', '#7FE0AF'];
const WIDTHS = [
  { label: '细', value: 2.5 },
  { label: '中', value: 5 },
];

export function HandwritingBoardModal({
  isOpen,
  title = '手写黑板作答',
  initialStrokes = [],
  onSave,
  onClose,
}: HandwritingBoardModalProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const strokesRef = useRef<BoardStroke[]>([]);
  const activeStrokeRef = useRef<BoardStroke | null>(null);
  const drawingRef = useRef(false);

  const [colorIdx, setColorIdx] = useState(0);
  const [widthIdx, setWidthIdx] = useState(0);
  const [eraser, setEraser] = useState(false);
  const [paperMode, setPaperMode] = useState(false);
  const [exportWhite, setExportWhite] = useState(true);
  const [isEmpty, setIsEmpty] = useState(true);

  function renderStrokeList(
    ctx: CanvasRenderingContext2D,
    strokes: BoardStroke[],
    width: number,
    height: number,
    forWhiteExport = false
  ) {
    ctx.clearRect(0, 0, width, height);
    if (forWhiteExport) {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, width, height);
    }

    for (const s of strokes) {
      if (!s.points.length) continue;
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.lineWidth = s.width * (s.eraser ? 3.5 : 1);

      if (s.eraser) {
        if (forWhiteExport) {
          ctx.strokeStyle = '#FFFFFF';
          ctx.fillStyle = '#FFFFFF';
        } else {
          ctx.globalCompositeOperation = 'destination-out';
          ctx.strokeStyle = 'rgba(0,0,0,1)';
          ctx.fillStyle = 'rgba(0,0,0,1)';
        }
      } else {
        let strokeColor = s.color;
        if (forWhiteExport && s.color.toUpperCase() === '#F8F7F4') {
          strokeColor = '#111113';
        } else if (!forWhiteExport && paperMode && s.color.toUpperCase() === '#F8F7F4') {
          strokeColor = '#111113';
        }
        ctx.strokeStyle = strokeColor;
        ctx.fillStyle = strokeColor;
      }

      const pts = s.points;
      if (pts.length === 1) {
        ctx.beginPath();
        ctx.arc(pts[0].x, pts[0].y, ctx.lineWidth / 2, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length - 1; i++) {
          const midX = (pts[i].x + pts[i + 1].x) / 2;
          const midY = (pts[i].y + pts[i + 1].y) / 2;
          ctx.quadraticCurveTo(pts[i].x, pts[i].y, midX, midY);
        }
        const last = pts[pts.length - 1];
        ctx.lineTo(last.x, last.y);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  function redrawCanvas() {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(300, Math.round(rect.width));
    const h = Math.max(240, Math.round(rect.height));
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const all = activeStrokeRef.current
      ? [...strokesRef.current, activeStrokeRef.current]
      : strokesRef.current;
    renderStrokeList(ctx, all, w, h, false);
  }

  useEffect(() => {
    if (!isOpen) return;
    strokesRef.current = (initialStrokes ?? []).map((s) => ({
      ...s,
      points: s.points.map((p) => ({ ...p })),
    }));
    activeStrokeRef.current = null;
    setIsEmpty(strokesRef.current.length === 0);
    const timer = window.requestAnimationFrame(() => redrawCanvas());
    return () => window.cancelAnimationFrame(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  useEffect(() => {
    if (isOpen) redrawCanvas();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paperMode]);

  if (!isOpen) return null;

  function getPoint(e: React.PointerEvent<HTMLCanvasElement>): { x: number; y: number } {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    };
  }

  function handlePointerDown(e: React.PointerEvent<HTMLCanvasElement>) {
    e.currentTarget.setPointerCapture(e.pointerId);
    drawingRef.current = true;
    const pt = getPoint(e);
    activeStrokeRef.current = {
      color: COLORS[colorIdx],
      width: WIDTHS[widthIdx].value,
      eraser,
      points: [pt],
    };
    setIsEmpty(false);
    redrawCanvas();
  }

  function handlePointerMove(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!drawingRef.current || !activeStrokeRef.current) return;
    activeStrokeRef.current.points.push(getPoint(e));
    redrawCanvas();
  }

  function handlePointerUp() {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    if (activeStrokeRef.current && activeStrokeRef.current.points.length > 0) {
      strokesRef.current = [...strokesRef.current, activeStrokeRef.current];
    }
    activeStrokeRef.current = null;
    redrawCanvas();
  }

  function handleUndo() {
    if (strokesRef.current.length === 0) return;
    strokesRef.current = strokesRef.current.slice(0, -1);
    setIsEmpty(strokesRef.current.length === 0);
    redrawCanvas();
  }

  function handleClear() {
    strokesRef.current = [];
    activeStrokeRef.current = null;
    setIsEmpty(true);
    redrawCanvas();
  }

  function handleSave() {
    if (strokesRef.current.length === 0) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(300, Math.round(rect.width));
    const h = Math.max(240, Math.round(rect.height));
    const offscreen = document.createElement('canvas');
    offscreen.width = w;
    offscreen.height = h;
    const ctx = offscreen.getContext('2d');
    if (!ctx) return;

    if (!exportWhite) {
      ctx.fillStyle = paperMode ? '#FFFFFF' : '#111113';
      ctx.fillRect(0, 0, w, h);
    }
    renderStrokeList(ctx, strokesRef.current, w, h, exportWhite);
    const dataUrl = offscreen.toDataURL('image/png');
    onSave({
      dataUrl,
      strokes: strokesRef.current.map((s) => ({
        ...s,
        points: s.points.map((p) => ({ ...p })),
      })),
    });
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="flex w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-white/[0.08] bg-[#0c0c0e] text-[#f4f2ee] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-white/[0.06] px-5 py-3.5">
          <div className="flex items-center gap-2">
            <PenTool className="h-4 w-4 text-[#e0a458]" />
            <span className="text-sm font-bold">{title}</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-white/10 bg-[#1c1c20] p-1.5 text-[#a8a8ae] hover:text-[#f4f2ee]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-4">
          <div
            className={`relative h-[380px] w-full overflow-hidden rounded-2xl border-2 border-[#e0a458]/45 shadow-[0_8px_30px_rgba(0,0,0,0.5)] ${
              paperMode ? 'bg-[#fbfaf7]' : 'bg-[#0f1215]'
            }`}
          >
            <canvas
              ref={canvasRef}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              onPointerCancel={handlePointerUp}
              className="h-full w-full touch-none cursor-crosshair"
            />
            {isEmpty && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-xs text-[#8A8A8F]">
                手写板画布
              </div>
            )}
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-[#F8F7F4]/55">画笔</span>
              {COLORS.map((c, idx) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => {
                    setColorIdx(idx);
                    setEraser(false);
                  }}
                  style={{ backgroundColor: c }}
                  className={`h-6 w-6 rounded-full border-2 transition-transform ${
                    !eraser && colorIdx === idx
                      ? 'scale-110 border-[#E0A458]'
                      : 'border-white/25'
                  }`}
                  aria-label={`画笔颜色 ${idx + 1}`}
                />
              ))}
              {WIDTHS.map((w, idx) => (
                <button
                  key={w.label}
                  type="button"
                  onClick={() => {
                    setWidthIdx(idx);
                    setEraser(false);
                  }}
                  className={`rounded-lg border px-2.5 py-1 text-xs font-medium ${
                    !eraser && widthIdx === idx
                      ? 'border-[#e0a458] bg-[#e0a458] text-[#201607] font-semibold'
                      : 'border-white/10 bg-[#1c1c20] text-[#b9b9c0]'
                  }`}
                >
                  {w.label}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setEraser((v) => !v)}
                className={`inline-flex items-center gap-1 rounded-xl border px-2.5 py-1 text-xs font-medium ${
                  eraser
                    ? 'border-[#e0a458] bg-[#e0a458] text-[#201607] font-semibold'
                    : 'border-white/10 bg-[#1c1c20] text-[#b9b9c0]'
                }`}
              >
                <Eraser className="h-3.5 w-3.5" />
                橡皮
              </button>
              <button
                type="button"
                onClick={handleUndo}
                className="inline-flex items-center gap-1 rounded-xl border border-white/10 bg-[#1c1c20] px-2.5 py-1 text-xs text-[#e4e2dd] hover:border-white/25"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                撤销
              </button>
              <button
                type="button"
                onClick={handleClear}
                className="inline-flex items-center gap-1 rounded-xl border border-[#ff7878]/35 bg-[#1c1c20] px-2.5 py-1 text-xs text-[#ff9b9b] hover:bg-[#ff7878]/10"
              >
                <Trash2 className="h-3.5 w-3.5" />
                清空
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setPaperMode((v) => !v)}
                className={`rounded-xl border px-2.5 py-1 text-xs font-medium ${
                  paperMode
                    ? 'border-[#e0a458] bg-[#e0a458] text-[#201607] font-semibold'
                    : 'border-white/10 bg-[#1c1c20] text-[#b9b9c0]'
                }`}
              >
                {paperMode ? '黑板模式' : '白纸模式'}
              </button>
              <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-[#a8a8ae]">
                <input
                  type="checkbox"
                  checked={exportWhite}
                  onChange={(e) => setExportWhite(e.target.checked)}
                  className="accent-[#e0a458]"
                />
                导出白底黑字（利好视觉模型识图）
              </label>
            </div>
          </div>

          <div className="mt-4 flex justify-end gap-2.5 border-t border-white/[0.06] pt-3">
            <button
              type="button"
              onClick={onClose}
              className="rounded-full border border-white/10 bg-[#1c1c20] px-4 py-2 text-xs font-medium text-[#c9c9cf]"
            >
              取消
            </button>
            <button
              type="button"
              disabled={isEmpty}
              onClick={handleSave}
              className="rounded-full bg-[#e0a458] px-5 py-2 text-xs font-bold text-[#201607] disabled:opacity-40"
            >
              完成并保存
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
