import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Eraser,
  Hand,
  PenTool,
  Redo2,
  RotateCcw,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { ChemText } from './ChemVisuals.tsx';
import { getClippedImage } from '../utils/imageStore.ts';

export interface BoardStroke {
  color: string;
  width: number;
  widthRatio?: number;
  normalized?: boolean;
  eraser: boolean;
  points: Array<{ x: number; y: number }>;
}

interface HandwritingBoardModalProps {
  isOpen: boolean;
  title?: string;
  questionImages?: string[];
  questionImageId?: string;
  questionText?: string;
  questionZh?: string;
  initialStrokes?: BoardStroke[];
  onSave: (result: { dataUrl: string; strokes: BoardStroke[] }) => void;
  onClose: () => void;
}

const COLORS = ['#1f2933', '#2f6fed', '#e04b4a', '#2f9e6e'];
const COLOR_NAMES = ['墨黑', '靛蓝', '朱红', '松绿'];
const WIDTHS = [
  { label: '细', value: 2.4 },
  { label: '粗', value: 4.2 },
];
const MIN_SCALE = 0.5;
const MAX_SCALE = 4;
const SCRATCHPAD_PAD_PX = 260;

function clamp(n: number, min: number, max: number) {
  return Math.max(min, Math.min(max, n));
}

function round4(n: number) {
  return Math.round(n * 10000) / 10000;
}

function cloneStrokes(list: BoardStroke[] | undefined): BoardStroke[] {
  return (list ?? []).map((s) => ({
    ...s,
    points: s.points.map((p) => ({ ...p })),
  }));
}

function hasVisibleInk(list: BoardStroke[]): boolean {
  return list.some((s) => !s.eraser && s.points.length > 0);
}

function eraserWidth(base: number): number {
  return Math.max(12, base * 3);
}

export function HandwritingBoardModal({
  isOpen,
  title = '题面手写',
  questionImages,
  questionImageId,
  questionText,
  questionZh,
  initialStrokes = [],
  onSave,
  onClose,
}: HandwritingBoardModalProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const bgLayerRef = useRef<HTMLDivElement | null>(null);
  const questionBoxRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const strokesRef = useRef<BoardStroke[]>([]);
  const redoRef = useRef<BoardStroke[]>([]);
  const activeStrokeRef = useRef<BoardStroke | null>(null);
  const drawingRef = useRef(false);
  const panDraggingRef = useRef<{ startX: number; startY: number; tx: number; ty: number } | null>(
    null
  );
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchRef = useRef<{
    dist: number;
    scale: number;
    tx: number;
    ty: number;
    cx: number;
    cy: number;
  } | null>(null);

  const metricsRef = useRef({
    vw: 800,
    vh: 520,
    baseW: 800,
    imgH: 520,
    paperH: 780,
  });
  const viewRef = useRef({ scale: 1, tx: 0, ty: 0 });
  const spaceDownRef = useRef(false);

  const [colorIdx, setColorIdx] = useState(0);
  const [widthIdx, setWidthIdx] = useState(1);
  const [toolMode, setToolMode] = useState<'pen' | 'eraser' | 'pan'>('pen');
  const [viewState, setViewState] = useState({ scale: 1, tx: 0, ty: 0 });
  const [baseWidthPx, setBaseWidthPx] = useState<number>(800);
  const [canUndo, setCanUndo] = useState(false);
  const [canRedo, setCanRedo] = useState(false);

  const [idbImageUrl, setIdbImageUrl] = useState<string | null>(null);
  const [failedUrls, setFailedUrls] = useState<Record<string, boolean>>({});
  const [loadedUrls, setLoadedUrls] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!isOpen) return;
    setFailedUrls({});
    setLoadedUrls({});
    if (!questionImageId) {
      setIdbImageUrl(null);
      return;
    }
    let mounted = true;
    getClippedImage(questionImageId).then((url) => {
      if (mounted) setIdbImageUrl(url);
    });
    return () => {
      mounted = false;
    };
  }, [isOpen, questionImageId]);

  const resolvedImages = useMemo(() => {
    const list = [...(questionImages ?? [])];
    if (idbImageUrl && !list.includes(idbImageUrl)) {
      list.push(idbImageUrl);
    }
    return list;
  }, [questionImages, idbImageUrl]);

  const visibleImages = useMemo(
    () => resolvedImages.filter((u) => !failedUrls[u]),
    [resolvedImages, failedUrls]
  );

  const imagesLoading =
    visibleImages.length > 0 && visibleImages.some((u) => !loadedUrls[u]);

  const syncFlags = useCallback(() => {
    setCanUndo(strokesRef.current.length > 0);
    setCanRedo(redoRef.current.length > 0);
  }, []);

  const syncViewTransform = useCallback(() => {
    const { scale, tx, ty } = viewRef.current;
    if (bgLayerRef.current) {
      bgLayerRef.current.style.transform = `translate3d(${tx}px, ${ty}px, 0) scale(${scale})`;
    }
    setViewState({ scale, tx, ty });
  }, []);

  const clampView = useCallback(() => {
    const { vw, vh, baseW, paperH } = metricsRef.current;
    const v = viewRef.current;
    const w = baseW * v.scale;
    const h = paperH * v.scale;
    if (w <= vw + 0.5) {
      v.tx = (vw - w) / 2;
    } else {
      v.tx = clamp(v.tx, vw - w, 0);
    }
    if (h <= vh + 0.5) {
      v.ty = 0;
    } else {
      v.ty = clamp(v.ty, vh - h, 0);
    }
    syncViewTransform();
  }, [syncViewTransform]);

  const paintStroke = useCallback(
    (
      ctx: CanvasRenderingContext2D,
      stroke: BoardStroke,
      w: number,
      h: number,
      offsetX: number,
      offsetY: number
    ) => {
      if (!stroke.points.length) return;
      const pts = stroke.points.map((pt) =>
        stroke.normalized
          ? { x: offsetX + pt.x * w, y: offsetY + pt.y * h }
          : { x: offsetX + pt.x * viewRef.current.scale, y: offsetY + pt.y * viewRef.current.scale }
      );
      const lineWidth = stroke.widthRatio
        ? Math.max(1, stroke.widthRatio * w)
        : stroke.eraser
          ? eraserWidth(stroke.width || WIDTHS[1].value)
          : stroke.width || WIDTHS[1].value;

      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.lineWidth = lineWidth;

      if (stroke.eraser) {
        ctx.globalCompositeOperation = 'destination-out';
        ctx.strokeStyle = '#000000';
        ctx.fillStyle = '#000000';
      } else {
        ctx.globalCompositeOperation = 'source-over';
        ctx.strokeStyle = stroke.color || COLORS[0];
        ctx.fillStyle = stroke.color || COLORS[0];
      }

      if (pts.length === 1) {
        ctx.beginPath();
        ctx.arc(pts[0].x, pts[0].y, Math.max(1, lineWidth / 2), 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        return;
      }

      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      if (pts.length === 2) {
        ctx.lineTo(pts[1].x, pts[1].y);
      } else {
        for (let i = 1; i < pts.length - 1; i++) {
          const midX = (pts[i].x + pts[i + 1].x) / 2;
          const midY = (pts[i].y + pts[i + 1].y) / 2;
          ctx.quadraticCurveTo(pts[i].x, pts[i].y, midX, midY);
        }
        const last = pts[pts.length - 1];
        ctx.lineTo(last.x, last.y);
      }
      ctx.stroke();
      ctx.restore();
    },
    []
  );

  const redrawInk = useCallback(() => {
    const canvas = canvasRef.current;
    const stage = stageRef.current;
    if (!canvas || !stage) return;
    const rect = stage.getBoundingClientRect();
    const vw = Math.max(240, rect.width);
    const vh = Math.max(200, rect.height);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    const targetW = Math.round(vw * dpr);
    const targetH = Math.round(vh * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, vw, vh);

    const { baseW, imgH } = metricsRef.current;
    const { scale, tx, ty } = viewRef.current;
    const w = baseW * scale;
    const h = imgH * scale;
    const list = activeStrokeRef.current
      ? [...strokesRef.current, activeStrokeRef.current]
      : strokesRef.current;

    for (const s of list) {
      paintStroke(ctx, s, w, h, tx, ty);
    }
  }, [paintStroke]);

  const measureLayout = useCallback(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const rect = stage.getBoundingClientRect();
    if (rect.width < 40 || rect.height < 40) return;

    const vw = rect.width;
    const vh = rect.height;
    const qHeight = questionBoxRef.current?.offsetHeight ?? Math.round(vw * 0.75);
    const imgH = Math.max(120, qHeight);
    const paperH = Math.max(imgH + SCRATCHPAD_PAD_PX, vh);

    metricsRef.current = {
      vw,
      vh,
      baseW: vw,
      imgH,
      paperH,
    };
    setBaseWidthPx(vw);
    clampView();
    redrawInk();
  }, [clampView, redrawInk]);

  const initialStrokesRef = useRef(initialStrokes);
  initialStrokesRef.current = initialStrokes;

  useEffect(() => {
    if (!isOpen) return;
    strokesRef.current = cloneStrokes(initialStrokesRef.current);
    redoRef.current = [];
    activeStrokeRef.current = null;
    drawingRef.current = false;
    panDraggingRef.current = null;
    pointersRef.current.clear();
    pinchRef.current = null;
    viewRef.current = { scale: 1, tx: 0, ty: 0 };
    setToolMode('pen');
    syncFlags();

    const raf = window.requestAnimationFrame(() => {
      measureLayout();
    });
    return () => window.cancelAnimationFrame(raf);
  }, [isOpen, measureLayout, syncFlags]);

  useEffect(() => {
    if (!isOpen) return;
    const stage = stageRef.current;
    const qBox = questionBoxRef.current;
    if (!stage) return;

    const ro = new ResizeObserver(() => {
      measureLayout();
    });
    ro.observe(stage);
    if (qBox) ro.observe(qBox);
    return () => ro.disconnect();
  }, [isOpen, measureLayout]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Space') spaceDownRef.current = true;
      if (e.key === 'Escape') onClose();
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') spaceDownRef.current = false;
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  function toNormRaw(clientX: number, clientY: number) {
    const stage = stageRef.current;
    if (!stage) return { x: 0, y: 0 };
    const rect = stage.getBoundingClientRect();
    const { baseW, imgH } = metricsRef.current;
    const { scale, tx, ty } = viewRef.current;
    return {
      x: (clientX - rect.left - tx) / Math.max(baseW * scale, 1),
      y: (clientY - rect.top - ty) / Math.max(imgH * scale, 1),
    };
  }

  function paperRatio() {
    const { imgH, paperH } = metricsRef.current;
    return Math.max(1, paperH / Math.max(imgH, 1));
  }

  function toNorm(clientX: number, clientY: number, loose: boolean) {
    const raw = toNormRaw(clientX, clientY);
    const yMax = paperRatio();
    const min = loose ? -0.4 : 0;
    return {
      x: round4(clamp(raw.x, min, 1)),
      y: round4(clamp(raw.y, min, loose ? yMax + 0.4 : yMax)),
    };
  }

  function beginPinchFromPointers() {
    const pts = Array.from(pointersRef.current.values());
    if (pts.length < 2) return;
    const stage = stageRef.current;
    if (!stage) return;
    const rect = stage.getBoundingClientRect();

    if (activeStrokeRef.current && activeStrokeRef.current.points.length <= 3) {
      activeStrokeRef.current = null;
      drawingRef.current = false;
    } else if (activeStrokeRef.current) {
      strokesRef.current = [...strokesRef.current, activeStrokeRef.current];
      activeStrokeRef.current = null;
      drawingRef.current = false;
    }

    const [a, b] = pts;
    const dist = Math.hypot(a.x - b.x, a.y - b.y) || 1;
    pinchRef.current = {
      dist,
      scale: viewRef.current.scale,
      tx: viewRef.current.tx,
      ty: viewRef.current.ty,
      cx: (a.x + b.x) / 2 - rect.left,
      cy: (a.y + b.y) / 2 - rect.top,
    };
    redrawInk();
  }

  function handlePointerDown(e: React.PointerEvent<HTMLCanvasElement>) {
    e.currentTarget.setPointerCapture(e.pointerId);
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size >= 2) {
      panDraggingRef.current = null;
      beginPinchFromPointers();
      return;
    }

    const isPanAction =
      toolMode === 'pan' || e.button === 1 || spaceDownRef.current;
    if (isPanAction) {
      panDraggingRef.current = {
        startX: e.clientX,
        startY: e.clientY,
        tx: viewRef.current.tx,
        ty: viewRef.current.ty,
      };
      return;
    }

    const raw = toNormRaw(e.clientX, e.clientY);
    if (raw.x < -0.02 || raw.x > 1.02 || raw.y < -0.02 || raw.y > paperRatio() + 0.02) {
      return;
    }

    const isEraser = toolMode === 'eraser';
    const baseWidth = WIDTHS[widthIdx].value;
    const stageW = metricsRef.current.baseW || 360;
    const pt = toNorm(e.clientX, e.clientY, isEraser);

    drawingRef.current = true;
    activeStrokeRef.current = {
      normalized: true,
      color: COLORS[colorIdx],
      width: baseWidth,
      widthRatio: round4((isEraser ? eraserWidth(baseWidth) : baseWidth) / stageW),
      eraser: isEraser,
      points: [pt],
    };
    redoRef.current = [];
    syncFlags();
    redrawInk();
  }

  function handlePointerMove(e: React.PointerEvent<HTMLCanvasElement>) {
    if (pointersRef.current.has(e.pointerId)) {
      pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }

    if (pointersRef.current.size >= 2) {
      if (!pinchRef.current) {
        beginPinchFromPointers();
        return;
      }
      const pts = Array.from(pointersRef.current.values());
      const [a, b] = pts;
      const stage = stageRef.current;
      if (!stage) return;
      const rect = stage.getBoundingClientRect();
      const start = pinchRef.current;
      const dist = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      const nextScale = clamp(start.scale * (dist / start.dist), MIN_SCALE, MAX_SCALE);
      const anchorX = (start.cx - start.tx) / start.scale;
      const anchorY = (start.cy - start.ty) / start.scale;
      const cx = (a.x + b.x) / 2 - rect.left;
      const cy = (a.y + b.y) / 2 - rect.top;

      viewRef.current.scale = nextScale;
      viewRef.current.tx = cx - anchorX * nextScale;
      viewRef.current.ty = cy - anchorY * nextScale;
      clampView();
      redrawInk();
      return;
    }

    if (panDraggingRef.current) {
      const start = panDraggingRef.current;
      viewRef.current.tx = start.tx + (e.clientX - start.startX);
      viewRef.current.ty = start.ty + (e.clientY - start.startY);
      clampView();
      redrawInk();
      return;
    }

    if (!drawingRef.current || !activeStrokeRef.current) return;
    const pt = toNorm(e.clientX, e.clientY, activeStrokeRef.current.eraser);
    const pts = activeStrokeRef.current.points;
    const last = pts[pts.length - 1];
    const w = metricsRef.current.baseW * viewRef.current.scale;
    const h = metricsRef.current.imgH * viewRef.current.scale;
    if (last && Math.abs((last.x - pt.x) * w) < 1.2 && Math.abs((last.y - pt.y) * h) < 1.2) {
      return;
    }
    pts.push(pt);
    redrawInk();
  }

  function handlePointerUp(e: React.PointerEvent<HTMLCanvasElement>) {
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size < 2 && pinchRef.current) {
      pinchRef.current = null;
      clampView();
      redrawInk();
    }
    if (panDraggingRef.current) {
      panDraggingRef.current = null;
    }
    if (!drawingRef.current) return;
    drawingRef.current = false;
    if (activeStrokeRef.current && activeStrokeRef.current.points.length > 0) {
      strokesRef.current = [...strokesRef.current, activeStrokeRef.current];
    }
    activeStrokeRef.current = null;
    syncFlags();
    redrawInk();
  }

  function zoomBy(delta: number, focalX?: number, focalY?: number) {
    const v = viewRef.current;
    const next = clamp(v.scale + delta, MIN_SCALE, MAX_SCALE);
    if (Math.abs(next - v.scale) < 0.001) return;
    const { vw, vh } = metricsRef.current;
    const cx = focalX ?? vw / 2;
    const cy = focalY ?? vh / 2;
    const k = next / v.scale;
    v.tx = cx - (cx - v.tx) * k;
    v.ty = cy - (cy - v.ty) * k;
    v.scale = next;
    clampView();
    redrawInk();
  }

  function resetZoom() {
    viewRef.current = { scale: 1, tx: 0, ty: 0 };
    clampView();
    redrawInk();
  }

  function handleWheel(e: React.WheelEvent<HTMLDivElement>) {
    const stage = stageRef.current;
    if (!stage) return;
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      const rect = stage.getBoundingClientRect();
      const delta = -e.deltaY * 0.005;
      zoomBy(delta, e.clientX - rect.left, e.clientY - rect.top);
      return;
    }
    viewRef.current.tx -= e.deltaX;
    viewRef.current.ty -= e.deltaY;
    clampView();
    redrawInk();
  }

  function handleUndo() {
    if (!strokesRef.current.length) return;
    const popped = strokesRef.current[strokesRef.current.length - 1];
    strokesRef.current = strokesRef.current.slice(0, -1);
    redoRef.current = [...redoRef.current, popped];
    syncFlags();
    redrawInk();
  }

  function handleRedo() {
    if (!redoRef.current.length) return;
    const restored = redoRef.current[redoRef.current.length - 1];
    redoRef.current = redoRef.current.slice(0, -1);
    strokesRef.current = [...strokesRef.current, restored];
    syncFlags();
    redrawInk();
  }

  function handleClear() {
    if (!strokesRef.current.length) return;
    strokesRef.current = [];
    redoRef.current = [];
    activeStrokeRef.current = null;
    syncFlags();
    redrawInk();
  }

  async function loadExportImage(url: string): Promise<HTMLImageElement | null> {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve(img.naturalWidth > 0 ? img : null);
      img.onerror = () => resolve(null);
      img.src = url;
    });
  }

  async function handleSave() {
    const list = strokesRef.current;
    if (!hasVisibleInk(list) && (initialStrokes?.length ?? 0) === 0) {
      onClose();
      return;
    }
    if (list.length === 0) {
      onSave({ dataUrl: '', strokes: [] });
      onClose();
      return;
    }

    const { baseW, imgH } = metricsRef.current;
    let maxY = 1;
    for (const s of list) {
      if (s.eraser) continue;
      for (const p of s.points) {
        const py = s.normalized ? p.y : p.y / Math.max(imgH, 1);
        if (Number.isFinite(py) && py > maxY) maxY = py;
      }
    }
    const exportH = Math.max(imgH, Math.round(imgH * (maxY > 1 ? maxY + 0.06 : 1)));
    const exportW = Math.max(640, Math.round(baseW));
    const scaleK = exportW / Math.max(baseW, 1);
    const outW = exportW;
    const outH = Math.max(240, Math.round(exportH * scaleK));

    const inkLayer = document.createElement('canvas');
    inkLayer.width = outW;
    inkLayer.height = outH;
    const ictx = inkLayer.getContext('2d');
    if (ictx) {
      const prevScale = viewRef.current.scale;
      viewRef.current.scale = 1;
      for (const s of list) {
        paintStroke(ictx, s, outW, Math.round(imgH * scaleK), 0, 0);
      }
      viewRef.current.scale = prevScale;
    }

    const out = document.createElement('canvas');
    out.width = outW;
    out.height = outH;
    const octx = out.getContext('2d');
    if (!octx) return;

    octx.fillStyle = '#ffffff';
    octx.fillRect(0, 0, outW, outH);

    // 尝试将题目原图一起合成导出；若因跨域 CDN 未带 CORS 头而污染画布，则安全回退为白底笔迹图
    let tainted = false;
    if (visibleImages.length > 0) {
      try {
        const imgs = await Promise.all(visibleImages.map((u) => loadExportImage(u)));
        let yCursor = 0;
        for (const im of imgs) {
          if (!im) continue;
          const h = Math.round((outW * im.naturalHeight) / Math.max(im.naturalWidth, 1));
          octx.drawImage(im, 0, yCursor, outW, h);
          yCursor += h;
        }
        octx.drawImage(inkLayer, 0, 0);
        out.toDataURL('image/jpeg', 0.88);
      } catch {
        tainted = true;
      }
    }

    let dataUrl = '';
    if (tainted || visibleImages.length === 0) {
      const fallback = document.createElement('canvas');
      fallback.width = outW;
      fallback.height = outH;
      const fctx = fallback.getContext('2d');
      if (fctx) {
        fctx.fillStyle = '#ffffff';
        fctx.fillRect(0, 0, outW, outH);
        fctx.drawImage(inkLayer, 0, 0);
        dataUrl = fallback.toDataURL('image/png');
      }
    } else {
      dataUrl = out.toDataURL('image/jpeg', 0.88);
    }

    onSave({
      dataUrl,
      strokes: cloneStrokes(list),
    });
    onClose();
  }

  const scaleText = `${Math.round(viewState.scale * 100)}%`;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-0 sm:p-3 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="flex h-[100dvh] w-full max-w-5xl flex-col overflow-hidden bg-[#0c0c0e] p-2.5 text-[#f4f2ee] shadow-2xl sm:h-[94dvh] sm:rounded-2xl sm:border sm:border-white/[0.08] sm:p-3.5"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header matching hw-head */}
        <div className="flex shrink-0 items-center justify-between gap-3 pb-2.5">
          <div className="flex min-w-0 items-center gap-2">
            <PenTool className="h-4 w-4 shrink-0 text-[#e0a458]" />
            <span className="truncate text-sm font-bold text-[#f4f2ee]">{title}</span>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-9 items-center gap-1 rounded-full border border-white/10 bg-[#1c1c20] px-3.5 text-xs font-medium text-[#c9c9cf] hover:text-[#f4f2ee]"
            >
              <X className="h-3.5 w-3.5" />
              取消
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="inline-flex h-9 items-center rounded-full bg-[#e0a458] px-4 text-xs font-bold text-[#201607] hover:bg-[#eab26a]"
            >
              完成
            </button>
          </div>
        </div>

        {/* Dual-layer Stage matching hw-stage: question layer beneath transparent ink canvas */}
        <div
          ref={stageRef}
          onWheel={handleWheel}
          className="relative min-h-0 flex-1 overflow-hidden rounded-2xl border-2 border-[#e0a458]/45 bg-[#fbfaf7] shadow-[0_8px_30px_rgba(0,0,0,0.5)]"
        >
          {/* Bottom Layer: Question Paper (pointer-events-none so eraser never touches it) */}
          <div
            ref={bgLayerRef}
            style={{
              width: `${baseWidthPx}px`,
              transform: `translate3d(${viewState.tx}px, ${viewState.ty}px, 0) scale(${viewState.scale})`,
              transformOrigin: 'top left',
            }}
            className="pointer-events-none absolute left-0 top-0 z-10 select-none"
          >
            <div ref={questionBoxRef} className="w-full bg-white">
              {visibleImages.length > 0 ? (
                <div className="flex flex-col">
                  {visibleImages.map((url, idx) => (
                    <img
                      key={url}
                      src={url}
                      alt={`${title} 题目第 ${idx + 1} 页`}
                      draggable={false}
                      onLoad={() => {
                        setLoadedUrls((prev) => ({ ...prev, [url]: true }));
                        window.requestAnimationFrame(() => measureLayout());
                      }}
                      onError={() => {
                        setFailedUrls((prev) => ({ ...prev, [url]: true }));
                        window.requestAnimationFrame(() => measureLayout());
                      }}
                      className="block w-full bg-white object-contain"
                    />
                  ))}
                </div>
              ) : (
                <div className="space-y-3 bg-[#fbfaf7] px-5 py-5 text-[#1f2933]">
                  <div className="font-mono text-xs font-semibold text-[#6b7280]">{title}</div>
                  {questionText ? (
                    <p className="whitespace-pre-line text-sm leading-relaxed text-[#1f2933]">
                      <ChemText text={questionText} />
                    </p>
                  ) : (
                    <p className="text-xs text-[#8a857c]">请在下方空白区域手写作答</p>
                  )}
                  {questionZh && (
                    <p className="whitespace-pre-line border-t border-[#e7e2d8] pt-2.5 text-xs leading-relaxed text-[#4b5563]">
                      <ChemText text={questionZh} />
                    </p>
                  )}
                </div>
              )}
            </div>

            {/* Draft scratchpad area beneath question */}
            <div className="min-h-[260px] border-t border-dashed border-[#e5dfd2] bg-[#fbfaf7] px-4 pt-2">
              <span className="text-[11px] text-[#a39d90]">草稿区</span>
            </div>
          </div>

          {/* Top Layer: Transparent Ink Canvas */}
          <canvas
            ref={canvasRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            className={`absolute inset-0 z-20 h-full w-full touch-none ${
              toolMode === 'pan' ? 'cursor-grab active:cursor-grabbing' : 'cursor-crosshair'
            }`}
          />

          {imagesLoading && (
            <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center bg-[#fbfaf7]/85 text-xs text-[#6f6a62]">
              正在载入题目…
            </div>
          )}

          {/* Zoom pill */}
          <button
            type="button"
            onClick={resetZoom}
            title="点击恢复 100%"
            className="absolute bottom-3 right-3 z-30 rounded-full bg-[#1c1c20]/70 px-3 py-1 font-mono text-[11px] font-medium text-[#f4f2ee] backdrop-blur-xs hover:bg-[#1c1c20]"
          >
            {scaleText}
          </button>
        </div>

        {/* Toolbar matching hw-bar */}
        <div className="mt-2.5 flex shrink-0 flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          {/* Colors + Widths */}
          <div className="flex items-center justify-between gap-2 sm:justify-start">
            <div className="flex items-center gap-2 sm:gap-1.5">
              {COLORS.map((c, idx) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => {
                    setColorIdx(idx);
                    setToolMode('pen');
                  }}
                  style={{ backgroundColor: c }}
                  aria-label={COLOR_NAMES[idx]}
                  title={COLOR_NAMES[idx]}
                  className={`h-8 w-8 rounded-full border-2 transition-transform sm:h-7 sm:w-7 ${
                    toolMode === 'pen' && colorIdx === idx
                      ? 'scale-110 border-[#f4f2ee] ring-2 ring-[#e0a458]/60'
                      : 'border-white/25'
                  }`}
                />
              ))}
            </div>
            <div className="flex items-center gap-1.5">
              {WIDTHS.map((w, idx) => (
                <button
                  key={w.label}
                  type="button"
                  onClick={() => {
                    setWidthIdx(idx);
                    if (toolMode === 'pan') setToolMode('pen');
                  }}
                  className={`min-h-[36px] min-w-[42px] rounded-xl border px-2.5 text-xs font-medium transition-colors sm:min-h-[34px] ${
                    widthIdx === idx && toolMode !== 'pan'
                      ? 'border-[#e0a458] bg-[#e0a458] font-semibold text-[#201607]'
                      : 'border-white/10 bg-[#1c1c20] text-[#b9b9c0] hover:border-white/25'
                  }`}
                >
                  {w.label}
                </button>
              ))}
            </div>
          </div>

          {/* Tools + Zoom */}
          <div className="flex items-center justify-between gap-1 sm:justify-end sm:gap-1.5">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setToolMode((m) => (m === 'pan' ? 'pen' : 'pan'))}
                title="拖动查看题目"
                aria-label="拖动查看题目"
                className={`inline-flex h-10 items-center justify-center gap-1 rounded-xl border px-2.5 text-xs font-medium transition-colors sm:h-9 sm:px-3 ${
                  toolMode === 'pan'
                    ? 'border-[#e0a458] bg-[#e0a458] font-semibold text-[#201607]'
                    : 'border-white/10 bg-[#1c1c20] text-[#e4e2dd] hover:border-white/25'
                }`}
              >
                <Hand className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
                <span className="hidden sm:inline">拖动</span>
              </button>
              <button
                type="button"
                onClick={() => setToolMode((m) => (m === 'eraser' ? 'pen' : 'eraser'))}
                title="橡皮（仅擦除笔迹）"
                aria-label="橡皮"
                className={`inline-flex h-10 items-center justify-center gap-1 rounded-xl border px-2.5 text-xs font-medium transition-colors sm:h-9 sm:px-3 ${
                  toolMode === 'eraser'
                    ? 'border-[#e0a458] bg-[#e0a458] font-semibold text-[#201607]'
                    : 'border-white/10 bg-[#1c1c20] text-[#e4e2dd] hover:border-white/25'
                }`}
              >
                <Eraser className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
                <span className="hidden sm:inline">橡皮</span>
              </button>
              <button
                type="button"
                disabled={!canUndo}
                onClick={handleUndo}
                title="撤销"
                aria-label="撤销"
                className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-[#1c1c20] text-xs text-[#e4e2dd] hover:border-white/25 disabled:opacity-35 sm:h-9 sm:w-9"
              >
                <RotateCcw className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
              </button>
              <button
                type="button"
                disabled={!canRedo}
                onClick={handleRedo}
                title="重做"
                aria-label="重做"
                className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-[#1c1c20] text-xs text-[#e4e2dd] hover:border-white/25 disabled:opacity-35 sm:h-9 sm:w-9"
              >
                <Redo2 className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
              </button>
              <button
                type="button"
                disabled={!canUndo}
                onClick={handleClear}
                title="清空笔迹"
                aria-label="清空笔迹"
                className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-[#ff7878]/35 bg-[#1c1c20] text-xs text-[#ff9b9b] hover:bg-[#ff7878]/10 disabled:opacity-35 sm:h-9 sm:w-9"
              >
                <Trash2 className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
              </button>
            </div>

            <div className="mx-0.5 hidden h-5 w-px bg-white/12 sm:block" />

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => zoomBy(-0.25)}
                title="缩小"
                aria-label="缩小"
                className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-[#1c1c20] text-[#e4e2dd] hover:border-white/25 sm:h-9 sm:w-9"
              >
                <ZoomOut className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
              </button>
              <button
                type="button"
                onClick={resetZoom}
                className="h-10 min-w-[44px] px-1 font-mono text-xs text-[#a8a8ae] hover:text-[#f4f2ee] sm:h-9"
              >
                {scaleText}
              </button>
              <button
                type="button"
                onClick={() => zoomBy(0.25)}
                title="放大"
                aria-label="放大"
                className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-[#1c1c20] text-[#e4e2dd] hover:border-white/25 sm:h-9 sm:w-9"
              >
                <ZoomIn className="h-4 w-4 sm:h-3.5 sm:w-3.5" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
