import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Award,
  Ban,
  BookOpen,
  Camera,
  Check,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  FileText,
  Flag,
  Languages,
  Loader2,
  PenTool,
  Printer,
  RotateCcw,
  Sliders,
  Sparkles,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import type {
  ActiveQuizSession,
  MockExamResult,
  Question,
} from '../types/chemistry.ts';
import {
  estimateCaieGrade,
  getChapterById,
  getModuleById,
} from '../data/syllabus.ts';
import { CHEM_QUICK_SYMBOLS } from '../data/dataBooklet.ts';
import {
  computeWeightedScore,
  parseMarkSchemeItems,
} from '../utils/markscheme.ts';
import { hasTextModel, hasVisionModel, loadWebAiConfig } from '../utils/webAiConfig.ts';
import { COMBO_HINTS, formatQuestionTitle, isComboMcq } from '../utils/paper.ts';
import { ChemDiagram, ChemText, ClippedQuestionImage } from './ChemVisuals.tsx';
import { DataBookletDrawer } from './DataBookletDrawer.tsx';
import { PrintableWorksheetModal } from './PrintableWorksheetModal.tsx';
import { HandwritingBoardModal, type BoardStroke } from './HandwritingBoardModal.tsx';
import { AiModelConfigModal } from './AiModelConfigModal.tsx';

interface QuizWorkspaceProps {
  session: ActiveQuizSession;
  sessionAttemptCount?: number;
  authToken?: string | null;
  onRequireLogin?: () => void;
  onExit: () => void;
  onRecordAttempt: (questionId: string, isCorrect: boolean, userAnswer: string) => void;
  onMockCompleted: (result: MockExamResult) => void;
  onMockUpdated?: (
    result: MockExamResult,
    gradedItems: Array<{ questionId: string; isCorrect: boolean; userAnswer: string }>
  ) => void;
  onQuestionIndexChange?: (index: number, questionId: string) => void;
  onRollbackCurrentSession?: () => void;
}

interface AnswerState {
  selectedOption?: 'A' | 'B' | 'C' | 'D';
  writtenText?: string;
  photoDataUrl?: string;
  boardStrokes?: BoardStroke[];
  checkedPointIndices?: number[];
  pointScores?: Record<number, number>;
  msRevealed?: boolean;
  selfScore?: number;
  aiGrade?: {
    awardedMarks: number;
    feedbackZh: string;
    matchedPoints: string[];
    missedPoints: string[];
    providerId?: string;
    providerLabel?: string;
    model?: string;
  };
  submittedInPractice?: boolean;
  isCorrect?: boolean;
  earnedMarks?: number;
}

interface GradingProviderOption {
  id: 'deepseek' | 'openai-compatible' | 'gemini';
  label: string;
  model: string;
  configured: boolean;
  supportsVision?: boolean;
}

async function compressHandwrittenPhoto(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('读取图片失败'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('解析图片失败'));
      img.onload = () => {
        const maxDim = 1400;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result));
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export function QuizWorkspace({
  session,
  sessionAttemptCount = 0,
  authToken = null,
  onRequireLogin,
  onExit,
  onRecordAttempt,
  onMockCompleted,
  onMockUpdated,
  onQuestionIndexChange,
  onRollbackCurrentSession,
}: QuizWorkspaceProps) {
  const initialIdx = Math.min(
    Math.max(0, session.initialQuestionIndex ?? 0),
    Math.max(0, session.questions.length - 1)
  );
  const [currentIndex, setCurrentIndex] = useState(initialIdx);
  const [showChinese, setShowChinese] = useState(false);
  const [answers, setAnswers] = useState<Record<string, AnswerState>>({});
  const [flagged, setFlagged] = useState<Record<string, boolean>>({});
  const [eliminatedOpts, setEliminatedOpts] = useState<
    Record<string, Partial<Record<'A' | 'B' | 'C' | 'D', boolean>>>
  >({});
  const [secondsLeft, setSecondsLeft] = useState(session.durationSeconds ?? 0);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [mockReport, setMockReport] = useState<MockExamResult | null>(null);
  const [gradingAi, setGradingAi] = useState(false);
  const [batchGradingInfo, setBatchGradingInfo] = useState<{
    running: boolean;
    done: number;
    total: number;
  } | null>(null);
  const [gradingQuestionId, setGradingQuestionId] = useState<string | null>(null);
  const [aiGradeError, setAiGradeError] = useState<string | null>(null);
  const [gradingProviders, setGradingProviders] = useState<GradingProviderOption[]>([]);
  const [selectedProvider, setSelectedProvider] = useState<string>('auto');
  const [serverUserAi, setServerUserAi] = useState<{
    configured: boolean;
    source: 'user' | 'teacher';
    teacherName?: string;
    model?: string;
    visionModel?: string;
    supportsVision: boolean;
  } | null>(null);
  const [confirmRollback, setConfirmRollback] = useState(false);
  const [rolledBackNotice, setRolledBackNotice] = useState(false);
  const [showExtractedText, setShowExtractedText] = useState(false);
  const [pdfPreview, setPdfPreview] = useState<{ title: string; fileName: string } | null>(null);
  const [bookletOpen, setBookletOpen] = useState(false);
  const [printModalOpen, setPrintModalOpen] = useState(false);
  const [handwritingOpen, setHandwritingOpen] = useState(false);
  const [aiConfigModalOpen, setAiConfigModalOpen] = useState(false);
  const [webAiVersion, setWebAiVersion] = useState(0);
  const [studentNameInput, setStudentNameInput] = useState(() => {
    try {
      return localStorage.getItem('9701_student_name') || '';
    } catch {
      return '';
    }
  });
  const [homeworkSyncState, setHomeworkSyncState] = useState<{
    status: 'idle' | 'submitting' | 'ok' | 'err';
    msg?: string;
  }>({ status: 'idle' });
  const [reportModalOpen, setReportModalOpen] = useState(false);
  const [reportReasons, setReportReasons] = useState<string[]>([]);
  const [reportDetail, setReportDetail] = useState('');
  const [reportSubmitting, setReportSubmitting] = useState(false);
  const [reportMsg, setReportMsg] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const questions = session.questions;
  const currentQ: Question | undefined = questions[currentIndex];
  const currentAns: AnswerState = currentQ ? answers[currentQ.id] ?? {} : {};

  useEffect(() => {
    if (currentQ && !mockReport) {
      onQuestionIndexChange?.(currentIndex, currentQ.id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentIndex, currentQ?.id, mockReport]);

  function getDifficultyBadge(diff: Question['difficulty']): { label: string; cls: string } {
    if (diff === 'Core') {
      return {
        label: '简单',
        cls: 'border-[#58c88c]/35 bg-[#58c88c]/10 text-[#7fe0af]',
      };
    }
    if (diff === 'Challenging') {
      return {
        label: '困难',
        cls: 'border-[#ff7878]/35 bg-[#ff7878]/10 text-[#ff9b9b]',
      };
    }
    return {
      label: '中等',
      cls: 'border-white/12 bg-white/[0.04] text-[#a8a8ae]',
    };
  }

  useEffect(() => {
    let active = true;
    fetch('/api/questions/grading-providers', {
      headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!active || !data) return;
        const list = (data.providers ?? []) as GradingProviderOption[];
        setGradingProviders(list.filter((p) => p.configured));
        setServerUserAi(data.userAi ?? null);
        if (data.defaultProvider) {
          setSelectedProvider(data.defaultProvider);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [authToken, webAiVersion]);

  useEffect(() => {
    if (mockReport) return;
    const timer = window.setInterval(() => {
      setElapsedSeconds((s) => s + 1);
      if (session.mode === 'mock' && session.durationSeconds) {
        setSecondsLeft((prev) => {
          if (prev <= 1) {
            return 0;
          }
          return prev - 1;
        });
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [mockReport, session.mode, session.durationSeconds]);

  useEffect(() => {
    if (session.mode === 'mock' && session.durationSeconds && secondsLeft === 0 && !mockReport) {
      handleSubmitMock();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [secondsLeft]);

  if (!currentQ) {
    return (
      <div className="rounded-xl border border-white/10 bg-[#18181A] p-10 text-center">
        <p className="text-sm text-[#F8F7F4]/65">当前分组暂无可练习的真题。</p>
        <button
          onClick={onExit}
          className="mt-4 rounded-lg bg-[#E0A458] px-4 py-2 text-sm font-semibold text-[#111113]"
        >
          返回
        </button>
      </div>
    );
  }

  function updateAnswer(qId: string, patch: Partial<AnswerState>) {
    setAnswers((prev) => ({
      ...prev,
      [qId]: { ...(prev[qId] ?? {}), ...patch },
    }));
  }

  function handleExecuteRollback() {
    onRollbackCurrentSession?.();
    setAnswers({});
    setFlagged({});
    setMockReport(null);
    setCurrentIndex(0);
    setElapsedSeconds(0);
    setSecondsLeft(session.durationSeconds ?? 0);
    setConfirmRollback(false);
    setRolledBackNotice(true);
  }

  function handleSelectMcq(label: 'A' | 'B' | 'C' | 'D') {
    if (!currentQ) return;
    if (session.mode === 'practice' && currentAns.submittedInPractice) return;
    setRolledBackNotice(false);
    if (session.mode === 'mock') {
      updateAnswer(currentQ.id, { selectedOption: label });
      return;
    }
    const isCorrect = label === currentQ.correctOption;
    updateAnswer(currentQ.id, {
      selectedOption: label,
      submittedInPractice: true,
      isCorrect,
      earnedMarks: isCorrect ? currentQ.marks : 0,
    });
    onRecordAttempt(currentQ.id, isCorrect, label);
  }

  function handleToggleMarkPoint(idx: number) {
    if (!currentQ) return;
    const items = parseMarkSchemeItems(currentQ.markSchemePoints ?? [], currentQ.marks);
    const weight = items[idx]?.marks ?? 1;
    const prevMap = { ...(currentAns.pointScores ?? {}) };
    const nextVal = (prevMap[idx] ?? 0) > 0 ? 0 : weight;
    prevMap[idx] = nextVal;
    const checked = items
      .map((_, i) => i)
      .filter((i) => (prevMap[i] ?? 0) > 0);
    const suggestedScore = computeWeightedScore(items, prevMap, currentQ.marks);
    updateAnswer(currentQ.id, {
      pointScores: prevMap,
      checkedPointIndices: checked,
      ...(!currentAns.submittedInPractice ? { selfScore: suggestedScore } : {}),
    });
  }

  function handleSetPracticePointScore(idx: number, score: number) {
    if (!currentQ || currentAns.submittedInPractice) return;
    const items = parseMarkSchemeItems(currentQ.markSchemePoints ?? [], currentQ.marks);
    const maxW = items[idx]?.marks ?? 1;
    const clamped = Math.max(0, Math.min(maxW, Math.round(score)));
    const prevMap = { ...(currentAns.pointScores ?? {}) };
    prevMap[idx] = clamped;
    const checked = items
      .map((_, i) => i)
      .filter((i) => (prevMap[i] ?? 0) > 0);
    const suggestedScore = computeWeightedScore(items, prevMap, currentQ.marks);
    updateAnswer(currentQ.id, {
      pointScores: prevMap,
      checkedPointIndices: checked,
      selfScore: suggestedScore,
    });
  }

  function handleToggleStructuredMs() {
    if (!currentQ) return;
    const nextOpen = !currentAns.msRevealed;
    const suggested =
      currentAns.selfScore !== undefined
        ? currentAns.selfScore
        : currentAns.aiGrade?.awardedMarks;
    updateAnswer(currentQ.id, {
      msRevealed: nextOpen,
      ...(nextOpen && suggested !== undefined ? { selfScore: suggested } : {}),
    });
  }

  function handleConfirmSelfScore(overrideScore?: number) {
    if (!currentQ || currentAns.submittedInPractice) return;
    const rawScore = overrideScore ?? currentAns.selfScore;
    if (rawScore === undefined) return;
    const earned = Math.max(0, Math.min(currentQ.marks, Math.round(rawScore)));
    const isCorrect = earned >= Math.ceil(currentQ.marks * 0.6);
    setRolledBackNotice(false);
    updateAnswer(currentQ.id, {
      msRevealed: true,
      selfScore: earned,
      submittedInPractice: true,
      isCorrect,
      earnedMarks: earned,
    });
    onRecordAttempt(
      currentQ.id,
      isCorrect,
      currentAns.writtenText?.trim() || `自评 ${earned}/${currentQ.marks} 分`
    );
  }

  function insertSymbolIntoAnswer(symbol: string) {
    if (!currentQ) return;
    const el = textareaRef.current;
    const existing = currentAns.writtenText ?? '';
    if (!el) {
      updateAnswer(currentQ.id, { writtenText: existing + symbol });
      return;
    }
    const start = el.selectionStart ?? existing.length;
    const end = el.selectionEnd ?? existing.length;
    const next = existing.slice(0, start) + symbol + existing.slice(end);
    updateAnswer(currentQ.id, { writtenText: next });
    window.requestAnimationFrame(() => {
      el.focus();
      const pos = start + symbol.length;
      el.setSelectionRange(pos, pos);
    });
  }

  async function handleUploadHandwrittenPhoto(
    qId: string,
    e: React.ChangeEvent<HTMLInputElement>
  ) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const dataUrl = await compressHandwrittenPhoto(file);
      updateAnswer(qId, { photoDataUrl: dataUrl });
    } catch (err) {
      setAiGradeError(err instanceof Error ? err.message : '图片处理失败，请重试。');
    }
  }

  function toggleEliminateOption(qId: string, label: 'A' | 'B' | 'C' | 'D') {
    setEliminatedOpts((prev) => ({
      ...prev,
      [qId]: {
        ...(prev[qId] ?? {}),
        [label]: !prev[qId]?.[label],
      },
    }));
  }

  async function requestAiGradeForQuestion(targetQ: Question, ans: AnswerState) {
    const cfg = loadWebAiConfig();
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (authToken) headers.Authorization = `Bearer ${authToken}`;
    const resp = await fetch('/api/questions/grade-structured', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        promptEn: targetQ.promptEn,
        markSchemePoints: targetQ.markSchemePoints ?? [],
        modelAnswer: targetQ.modelAnswer,
        explanationEn: targetQ.explanationEn,
        maxMarks: targetQ.marks,
        studentAnswer: ans.writtenText ?? '',
        studentImageBase64: ans.photoDataUrl,
        preferredProvider: selectedProvider,
        textConfig: hasTextModel(cfg)
          ? {
              baseUrl: cfg.text.baseUrl.trim(),
              apiKey: cfg.text.apiKey.trim(),
              model: cfg.text.model.trim(),
              label: '导入语言模型',
            }
          : undefined,
        visionConfig: hasVisionModel(cfg)
          ? {
              baseUrl: (cfg.vision.baseUrl || cfg.text.baseUrl).trim(),
              apiKey: (cfg.vision.apiKey || cfg.text.apiKey).trim(),
              model: cfg.vision.model.trim(),
              label: '导入视觉模型',
            }
          : undefined,
      }),
    });
    const data = await resp.json();
    if (!resp.ok) {
      throw new Error(
        data.error || 'AI 阅卷请求失败，请点击「导入 / 配置 AI 模型」填入接口或对照 MS 自评。'
      );
    }
    return data as NonNullable<AnswerState['aiGrade']>;
  }

  async function handleAiGradeStructured() {
    if (!currentQ || (!currentAns.writtenText?.trim() && !currentAns.photoDataUrl)) return;
    const targetQ = currentQ;
    setGradingAi(true);
    setAiGradeError(null);
    try {
      const data = await requestAiGradeForQuestion(targetQ, currentAns);
      updateAnswer(targetQ.id, {
        aiGrade: data,
        msRevealed: true,
        ...(typeof data.awardedMarks === 'number' ? { selfScore: data.awardedMarks } : {}),
      });
    } catch (err) {
      setAiGradeError(err instanceof Error ? err.message : 'AI 阅卷异常');
    } finally {
      setGradingAi(false);
    }
  }

  function buildMockResultFromAnswers(
    ansMap: Record<string, AnswerState>,
    existingId?: string,
    existingCompletedAt?: string
  ): {
    result: MockExamResult;
    gradedItems: Array<{ questionId: string; isCorrect: boolean; userAnswer: string }>;
  } {
    let totalMarks = 0;
    let earnedMarks = 0;
    const chapterMap = new Map<number, { attempts: number; wrong: number }>();
    const wrongIds: string[] = [];
    const gradedItems: Array<{ questionId: string; isCorrect: boolean; userAnswer: string }> = [];

    for (const q of questions) {
      totalMarks += q.marks;
      const ans = ansMap[q.id] ?? {};
      let qCorrect = false;
      let qEarned = 0;
      let userAnsSummary = '未作答';

      if (q.type === 'mcq') {
        qCorrect = ans.selectedOption === q.correctOption;
        qEarned = qCorrect ? q.marks : 0;
        userAnsSummary = ans.selectedOption ?? '未选择';
      } else {
        const pts = q.markSchemePoints?.length ?? q.marks;
        const checked = ans.checkedPointIndices?.length ?? 0;
        if (ans.selfScore !== undefined) {
          qEarned = Math.max(0, Math.min(q.marks, Math.round(ans.selfScore)));
        } else if (ans.aiGrade?.awardedMarks !== undefined) {
          qEarned = Math.max(0, Math.min(q.marks, Math.round(ans.aiGrade.awardedMarks)));
        } else {
          qEarned = Math.min(q.marks, Math.round((checked / Math.max(1, pts)) * q.marks));
        }
        qCorrect = qEarned >= Math.ceil(q.marks * 0.6);
        userAnsSummary =
          ans.writtenText?.trim() ||
          (ans.photoDataUrl ? '[手写照片作答]' : `自评 ${qEarned}/${q.marks} 分`);
      }

      earnedMarks += qEarned;
      if (!qCorrect) wrongIds.push(q.id);
      gradedItems.push({ questionId: q.id, isCorrect: qCorrect, userAnswer: userAnsSummary });

      for (const chId of q.chapters) {
        const prev = chapterMap.get(chId) ?? { attempts: 0, wrong: 0 };
        chapterMap.set(chId, {
          attempts: prev.attempts + 1,
          wrong: prev.wrong + (qCorrect ? 0 : 1),
        });
      }
    }

    const percentage = totalMarks > 0 ? Math.round((earnedMarks / totalMarks) * 100) : 0;
    const result: MockExamResult = {
      id: existingId ?? `mock-${Date.now()}`,
      title: session.title,
      paperMode: session.paperModeLabel ?? 'Full Diagnostic Mock',
      completedAt: existingCompletedAt ?? new Date().toISOString(),
      durationSeconds: elapsedSeconds,
      totalMarks,
      earnedMarks,
      percentage,
      estimatedGrade: estimateCaieGrade(percentage),
      chapterBreakdown: Array.from(chapterMap.entries()).map(([chapterId, val]) => ({
        chapterId,
        attempts: val.attempts,
        wrong: val.wrong,
      })),
      questionIds: questions.map((q) => q.id),
      wrongQuestionIds: wrongIds,
    };

    return { result, gradedItems };
  }

  async function syncHomeworkSubmission(ansMap: Record<string, AnswerState>) {
    if (!session.homework) return;
    if (!authToken) {
      setHomeworkSyncState({
        status: 'err',
        msg: '尚未登录账号，无法将作答提交给老师批改。请登录后点击重新提交。',
      });
      return;
    }
    setHomeworkSyncState({ status: 'submitting', msg: '正在上传作答与手写稿给老师...' });
    try {
      const resp = await fetch('/api/classroom/homework/submit', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          assignmentId: session.homework.assignmentId,
          studentName: studentNameInput.trim(),
          usedSeconds: elapsedSeconds,
          answers: questions.map((q) => {
            const a = ansMap[q.id] ?? {};
            return {
              id: q.id,
              type: q.type,
              choice: a.selectedOption || '',
              text: a.writtenText || '',
              photoDataUrl: a.photoDataUrl || '',
            };
          }),
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setHomeworkSyncState({ status: 'err', msg: data.error || '提交给老师失败' });
        return;
      }
      setHomeworkSyncState({
        status: 'ok',
        msg: `已提交给 ${session.homework.teacherName} 批改（短码 ${session.homework.shortCode}），稍后可在「作业中心」查看老师逐题批改结果。`,
      });
    } catch {
      setHomeworkSyncState({ status: 'err', msg: '网络异常，未能提交给老师，请重试。' });
    }
  }

  function handleSubmitMock() {
    const { result, gradedItems } = buildMockResultFromAnswers(answers);
    for (const item of gradedItems) {
      onRecordAttempt(item.questionId, item.isCorrect, item.userAnswer);
    }
    setMockReport(result);
    onMockCompleted(result);
    if (session.homework) {
      void syncHomeworkSubmission(answers);
    }
  }

  async function handleSubmitQuestionReport() {
    if (!currentQ) return;
    if (!authToken) {
      setReportMsg('请先登录账号后再提交错图/错题反馈');
      onRequireLogin?.();
      return;
    }
    setReportSubmitting(true);
    setReportMsg(null);
    try {
      const resp = await fetch('/api/classroom/reports', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          questionId: currentQ.id,
          paperCode: currentQ.paperCode,
          questionNumber: currentQ.questionNumber,
          subPart: currentQ.subPart || '',
          type: currentQ.type,
          clippedImageUrls: currentQ.clippedImageUrls || [],
          msImageUrls: currentQ.msImageUrls || [],
          reason: (reportReasons.length ? reportReasons : ['题目截图/解析需核对']).join('、'),
          detail: reportDetail.trim(),
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setReportMsg(data.error || '反馈提交失败');
        return;
      }
      setReportMsg('感谢反馈！已登记并推送给教师端「错图反馈」队列。');
      setReportReasons([]);
      setReportDetail('');
    } finally {
      setReportSubmitting(false);
    }
  }

  function handleUpdateMockStructuredScore(qId: string, score: number) {
    if (!mockReport) return;
    const nextAnswers: Record<string, AnswerState> = {
      ...answers,
      [qId]: { ...(answers[qId] ?? {}), selfScore: score, msRevealed: true },
    };
    setAnswers(nextAnswers);
    const { result, gradedItems } = buildMockResultFromAnswers(
      nextAnswers,
      mockReport.id,
      mockReport.completedAt
    );
    setMockReport(result);
    onMockUpdated?.(result, gradedItems);
  }

  function updateMockPointScores(q: Question, nextPointScores: Record<number, number>) {
    if (!mockReport) return;
    const items = parseMarkSchemeItems(q.markSchemePoints ?? [], q.marks);
    const score = computeWeightedScore(items, nextPointScores, q.marks);
    const checked = items.map((_, idx) => idx).filter((idx) => (nextPointScores[idx] ?? 0) > 0);
    const nextAnswers: Record<string, AnswerState> = {
      ...answers,
      [q.id]: {
        ...(answers[q.id] ?? {}),
        pointScores: nextPointScores,
        checkedPointIndices: checked,
        selfScore: score,
        msRevealed: true,
      },
    };
    setAnswers(nextAnswers);
    const { result, gradedItems } = buildMockResultFromAnswers(
      nextAnswers,
      mockReport.id,
      mockReport.completedAt
    );
    setMockReport(result);
    onMockUpdated?.(result, gradedItems);
  }

  async function handleAiGradeSingleInMockReport(q: Question) {
    if (!mockReport) return;
    const ans = answers[q.id] ?? {};
    if (!ans.writtenText?.trim() && !ans.photoDataUrl) return;
    setGradingQuestionId(q.id);
    setAiGradeError(null);
    try {
      const data = await requestAiGradeForQuestion(q, ans);
      const nextAnswers: Record<string, AnswerState> = {
        ...answers,
        [q.id]: {
          ...ans,
          aiGrade: data,
          selfScore: data.awardedMarks,
          msRevealed: true,
        },
      };
      setAnswers(nextAnswers);
      const { result, gradedItems } = buildMockResultFromAnswers(
        nextAnswers,
        mockReport.id,
        mockReport.completedAt
      );
      setMockReport(result);
      onMockUpdated?.(result, gradedItems);
    } catch (err) {
      setAiGradeError(err instanceof Error ? err.message : 'AI 批改失败');
    } finally {
      setGradingQuestionId(null);
    }
  }

  async function handleBatchAiGradeMockStructured() {
    if (!mockReport) return;
    const targets = questions.filter(
      (q) =>
        q.type === 'structured' &&
        (answers[q.id]?.writtenText?.trim() || answers[q.id]?.photoDataUrl) &&
        !answers[q.id]?.aiGrade
    );
    if (targets.length === 0) return;

    setAiGradeError(null);
    setBatchGradingInfo({ running: true, done: 0, total: targets.length });
    let workingAnswers = { ...answers };

    for (let i = 0; i < targets.length; i++) {
      const q = targets[i];
      const ans = workingAnswers[q.id] ?? {};
      try {
        const data = await requestAiGradeForQuestion(q, ans);
        workingAnswers = {
          ...workingAnswers,
          [q.id]: {
            ...ans,
            aiGrade: data,
            selfScore: data.awardedMarks,
            msRevealed: true,
          },
        };
        setAnswers(workingAnswers);
        const { result, gradedItems } = buildMockResultFromAnswers(
          workingAnswers,
          mockReport.id,
          mockReport.completedAt
        );
        setMockReport(result);
        onMockUpdated?.(result, gradedItems);
      } catch (err) {
        setAiGradeError(
          `第 ${i + 1} 问 (${q.paperCode} Q${q.questionNumber}${q.subPart ?? ''}) AI 批改失败：${
            err instanceof Error ? err.message : '未知错误'
          }`
        );
      }
      setBatchGradingInfo({ running: true, done: i + 1, total: targets.length });
    }
    setBatchGradingInfo(null);
  }

  function formatTimer(sec: number): string {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  if (mockReport) {
    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] pb-4">
          <div>
            <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-[#e0a458]">
              MOCK ASSESSMENT REPORT
            </p>
            <h1 className="mt-1 text-xl font-bold text-[#f5f4f0] sm:text-2xl">
              模考报告 · {mockReport.title}
            </h1>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {onRollbackCurrentSession &&
              (!confirmRollback ? (
                <button
                  onClick={() => setConfirmRollback(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 mp-pill"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  回退本次模考
                </button>
              ) : (
                <div className="inline-flex items-center gap-1.5">
                  <button
                    onClick={handleExecuteRollback}
                    className="px-3 py-1.5 text-xs whitespace-nowrap mp-btn-primary"
                  >
                    确认撤回
                  </button>
                  <button
                    onClick={() => setConfirmRollback(false)}
                    className="rounded-xl border border-white/12 bg-[#17171a] px-2.5 py-1.5 text-xs text-[#a8a8ae] whitespace-nowrap"
                  >
                    取消
                  </button>
                </div>
              ))}
            <button
              onClick={() => setPrintModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/12 bg-[#17171a] px-3 py-1.5 text-xs font-medium text-[#c9c9cf] hover:border-[#e0a458]/50 hover:text-[#f0c48a] whitespace-nowrap shrink-0"
            >
              <Printer className="h-3.5 w-3.5" />
              导出可打印卷
            </button>
            <button
              onClick={() => setShowChinese((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/12 bg-[#17171a] px-3 py-1.5 text-xs font-medium text-[#c9c9cf] hover:border-[#e0a458]/50 hover:text-[#f0c48a] whitespace-nowrap shrink-0"
            >
              <Languages className="h-3.5 w-3.5" />
              {showChinese ? '隐藏中文' : '显示中文'}
            </button>
            <button
              onClick={onExit}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs whitespace-nowrap shrink-0 mp-btn-primary"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              返回工作台
            </button>
          </div>
        </div>

        <div className="mp-hero grid grid-cols-2 divide-y divide-white/[0.07] text-center sm:grid-cols-4 sm:divide-x sm:divide-y-0">
          <div className="p-4 sm:p-5">
            <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#8a8a8f]">
              总得分
            </div>
            <div className="mt-1.5 font-mono text-2xl font-bold text-[#f5f4f0] tabular-nums">
              {mockReport.earnedMarks}
              <span className="text-sm font-normal text-[#8a8a8f]">/{mockReport.totalMarks}</span>
            </div>
          </div>
          <div className="p-4 sm:p-5">
            <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#8a8a8f]">
              得分率
            </div>
            <div className="mt-1.5 font-mono text-2xl font-bold text-[#f5f4f0] tabular-nums">
              {mockReport.percentage}%
            </div>
          </div>
          <div className="p-4 sm:p-5">
            <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#8a8a8f]">
              CAIE 预估等级
            </div>
            <div className="mt-1.5 flex items-center justify-center gap-1.5 font-mono text-2xl font-extrabold text-[#e0a458]">
              <Award className="h-5 w-5" />
              {mockReport.estimatedGrade}
            </div>
          </div>
          <div className="p-4 sm:p-5">
            <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#8a8a8f]">
              错题
            </div>
            <div className="mt-1.5 font-mono text-2xl font-bold text-[#ff9b9b] tabular-nums">
              {mockReport.wrongQuestionIds.length} 题
            </div>
          </div>
        </div>

        {session.homework && (
          <div
            className={`rounded-[14px] border p-4 text-xs ${
              homeworkSyncState.status === 'ok'
                ? 'border-[#58c88c]/40 bg-[#58c88c]/10 text-[#7fe0af]'
                : homeworkSyncState.status === 'err'
                  ? 'border-[#ff7878]/40 bg-[#ff7878]/10 text-[#ff9b9b]'
                  : 'border-[#e0a458]/40 bg-[#e0a458]/10 text-[#f0c48a]'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="font-semibold">
                  云端作业回传（短码 {session.homework.shortCode} · {session.homework.teacherName}）
                </p>
                <p className="mt-0.5 text-[#f5f4f0]/85">
                  {homeworkSyncState.msg || '正在准备提交作答给老师...'}
                </p>
              </div>
              {homeworkSyncState.status === 'err' && (
                <div className="flex items-center gap-2">
                  {!authToken && onRequireLogin && (
                    <button
                      type="button"
                      onClick={onRequireLogin}
                      className="px-3 py-1.5 text-xs mp-btn-primary"
                    >
                      去登录
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => syncHomeworkSubmission(answers)}
                    className="px-3 py-1.5 text-xs mp-btn-ghost"
                  >
                    重新提交给老师
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {session.realPaperFiles && session.realPaperFiles.length > 0 && (
          <div className="mp-card border-[#58c88c]/25 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-[#7fe0af]">
                  OFFICIAL REAL PAPER FILES
                </div>
                <div className="mt-1 text-sm font-semibold text-[#f5f4f0]">
                  本套试卷官方原卷（QP）与评分标准（MS）PDF
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                {session.realPaperFiles.map((ref) => (
                  <React.Fragment key={ref.paperCode}>
                    <button
                      type="button"
                      onClick={() =>
                        setPdfPreview({
                          title: `${ref.paperCode} Question Paper`,
                          fileName: ref.qpFileName,
                        })
                      }
                      className="inline-flex items-center gap-1.5 rounded-full border border-[#e0a458]/45 px-3 py-1 font-mono text-xs text-[#e0a458] hover:bg-[#e0a458]/10"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      {ref.paperCode} QP
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setPdfPreview({
                          title: `${ref.paperCode} Mark Scheme`,
                          fileName: ref.msFileName,
                        })
                      }
                      className="inline-flex items-center gap-1.5 rounded-full border border-[#58c88c]/40 bg-[#58c88c]/10 px-3 py-1 font-mono text-xs text-[#7fe0af] hover:bg-[#58c88c]/20"
                    >
                      <FileText className="h-3.5 w-3.5" />
                      {ref.paperCode} MS
                    </button>
                  </React.Fragment>
                ))}
              </div>
            </div>
          </div>
        )}

        {questions.some((q) => q.type === 'structured') && (() => {
          const structQs = questions.filter((q) => q.type === 'structured');
          const reviewedCount = structQs.filter(
            (q) =>
              answers[q.id]?.selfScore !== undefined ||
              answers[q.id]?.aiGrade !== undefined
          ).length;
          const aiGradableCount = structQs.filter(
            (q) =>
              (answers[q.id]?.writtenText?.trim() || answers[q.id]?.photoDataUrl) &&
              !answers[q.id]?.aiGrade
          ).length;
          return (
            <div className="mp-banner p-5">
              <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                <div>
                  <div className="font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-[#e0a458]">
                    POST-MOCK STRUCTURED REVIEW
                  </div>
                  <div className="mt-1 text-sm font-bold text-[#f5f4f0]">
                    简答改分：已完成 {reviewedCount} / {structQs.length} 问
                  </div>
                  <p className="mt-0.5 text-xs text-[#a8a8ae]">
                    对照下方官方 MS 勾选得分点，或使用一键 AI 批改，总分与等级将实时校准。
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setAiConfigModalOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-white/12 bg-[#17171a] px-3 py-2 text-xs font-medium text-[#c9c9cf] hover:border-[#e0a458]/50 hover:text-[#f0c48a] whitespace-nowrap"
                  >
                    <Sliders className="h-3.5 w-3.5 text-[#e0a458]" />
                    模型配置
                  </button>
                  {gradingProviders.length > 1 && (
                    <select
                      value={selectedProvider}
                      onChange={(e) => setSelectedProvider(e.target.value)}
                      className="rounded-xl border border-white/12 bg-[#141416] px-2.5 py-2 text-xs text-[#f5f4f0]"
                    >
                      {gradingProviders.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.label} {p.supportsVision ? '(识图)' : ''}
                        </option>
                      ))}
                    </select>
                  )}
                  <button
                    type="button"
                    onClick={handleBatchAiGradeMockStructured}
                    disabled={aiGradableCount === 0 || Boolean(batchGradingInfo?.running)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs whitespace-nowrap mp-btn-primary"
                  >
                    {batchGradingInfo?.running ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        批改中 ({batchGradingInfo.done}/{batchGradingInfo.total})
                      </>
                    ) : (
                      <>
                        <Sparkles className="h-3.5 w-3.5" />
                        一键 AI 批改 ({aiGradableCount})
                      </>
                    )}
                  </button>
                </div>
              </div>
              {aiGradeError && (
                <div className="mt-3 rounded-xl border border-[#ff7878]/35 bg-[#ff7878]/10 px-3 py-2 text-xs text-[#ff9b9b]">
                  {aiGradeError}
                </div>
              )}
            </div>
          );
        })()}

        <div className="space-y-4">
          <h2 className="text-sm font-bold text-[#f2f1ed]">
            逐题解析与评分标准复盘
          </h2>
          {questions.map((q, idx) => {
            const ans = answers[q.id] ?? {};
            const isWrong = mockReport.wrongQuestionIds.includes(q.id);
            const currentStructScore =
              ans.selfScore !== undefined
                ? ans.selfScore
                : ans.aiGrade?.awardedMarks;
            const qt = formatQuestionTitle(q.paperCode, q.questionNumber, q.subPart);
            return (
              <div key={q.id} className="mp-card p-5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-bold text-[#e0a458]">
                      第 {idx + 1} 题
                    </span>
                    <span className="font-mono font-semibold text-[#f5f4f0]">{qt.title}</span>
                    {qt.yearTag && <span className="mp-year-pill">{qt.yearTag}</span>}
                    <span className="text-[#8a8a8f] tabular-nums">{q.marks} 分</span>
                    <span className="font-mono text-[#e0a458]">
                      {q.chapters.map((c) => getChapterById(c)?.code ?? `Ch ${c}`).join(' + ')}
                    </span>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1 font-semibold ${
                      isWrong ? 'text-[#ff9b9b]' : 'text-[#7fe0af]'
                    }`}
                  >
                    {isWrong ? (
                      <>
                        <XCircle className="h-3.5 w-3.5" />{' '}
                        {q.type === 'structured'
                          ? currentStructScore !== undefined
                            ? `得 ${currentStructScore}/${q.marks} 分 · 需巩固`
                            : '待核对 MS 自评'
                          : '需巩固'}
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="h-3.5 w-3.5" />{' '}
                        {q.type === 'structured' && currentStructScore !== undefined
                          ? `得 ${currentStructScore}/${q.marks} 分 · 达标`
                          : '达标'}
                      </>
                    )}
                  </span>
                </div>
                {!(q.clippedImageUrls && q.clippedImageUrls.length > 0) && (
                  <p className="mt-2 text-sm text-[#F8F7F4]">
                    <ChemText text={q.promptEn} />
                  </p>
                )}
                {showChinese && q.promptZh && (
                  <p className="mt-1.5 rounded-lg border border-white/10 bg-[#141416] px-3 py-2 text-xs text-[#F8F7F4]/80">
                    <ChemText text={q.promptZh} />
                  </p>
                )}
                {q.clippedImageUrls?.map((url, imgIdx) => (
                  <ClippedQuestionImage
                    key={url}
                    imageUrl={url}
                    alt={`${q.paperCode} Q${q.questionNumber} Page ${imgIdx + 1}`}
                    caption={
                      q.clippedImageUrls!.length > 1
                        ? `${q.paperCode} Q${q.questionNumber}${q.subPart ?? ''} 原卷截图（第 ${imgIdx + 1}/${q.clippedImageUrls!.length} 页）`
                        : `${q.paperCode} Q${q.questionNumber}${q.subPart ?? ''} 原卷截图`
                    }
                  />
                ))}
                {q.clippedImageId && (
                  <ClippedQuestionImage
                    imageId={q.clippedImageId}
                    alt={`${q.paperCode} Q${q.questionNumber}`}
                  />
                )}
                {(q.diagramSpec || q.diagramType) && (
                  <ChemDiagram
                    type={q.diagramType}
                    spec={q.diagramSpec}
                    caption={q.diagramCaption}
                  />
                )}
                {q.type === 'mcq' && (
                  <p className="mt-2 font-mono text-xs text-[#F8F7F4]/70">
                    你的选择：{ans.selectedOption ?? '未选'} · 正确答案：{q.correctOption}
                  </p>
                )}
                {q.type === 'structured' && (
                  <div className="mt-3 space-y-3 rounded-xl border border-white/10 bg-[#141416] p-3.5">
                    <div className="text-xs font-semibold text-[#F8F7F4]/80">你的作答内容：</div>
                    {ans.writtenText?.trim() ? (
                      <p className="whitespace-pre-line rounded-lg border border-white/[0.06] bg-[#111113] p-2.5 text-xs text-[#F8F7F4]/85">
                        {ans.writtenText}
                      </p>
                    ) : !ans.photoDataUrl ? (
                      <p className="text-xs text-[#F8F7F4]/45">（本题未填写文字或上传手写照片）</p>
                    ) : null}
                    {ans.photoDataUrl && (
                      <img
                        src={ans.photoDataUrl}
                        alt="学生手写答案照片"
                        className="max-h-72 rounded-lg border border-white/15 bg-white object-contain"
                      />
                    )}

                    {ans.aiGrade && (
                      <div className="rounded-lg border border-[#E0A458]/30 bg-[#E0A458]/10 p-3 text-xs text-[#F8F7F4]/85 space-y-1">
                        <div className="font-mono font-semibold text-[#E0A458]">
                          AI 批改建议：{ans.aiGrade.awardedMarks} / {q.marks} 分
                          {ans.aiGrade.providerLabel ? ` · ${ans.aiGrade.providerLabel}` : ''}
                        </div>
                        <p>{ans.aiGrade.feedbackZh}</p>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-3">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="mr-1 font-mono text-[11px] text-[#F8F7F4]/60">
                          核对 MS 得分：
                        </span>
                        {q.marks <= 10 ? (
                          Array.from({ length: q.marks + 1 }, (_, s) => (
                            <button
                              key={s}
                              type="button"
                              onClick={() => handleUpdateMockStructuredScore(q.id, s)}
                              className={`rounded-md border px-2.5 py-1 font-mono text-xs font-semibold transition-colors ${
                                currentStructScore === s
                                  ? 'border-[#E0A458] bg-[#E0A458] text-[#111113]'
                                  : 'border-white/12 bg-[#18181A] text-[#F8F7F4]/80 hover:border-[#E0A458]'
                              }`}
                            >
                              {s}分
                            </button>
                          ))
                        ) : (
                          <input
                            type="number"
                            min={0}
                            max={q.marks}
                            value={currentStructScore ?? ''}
                            onChange={(e) =>
                              handleUpdateMockStructuredScore(
                                q.id,
                                Math.max(0, Math.min(q.marks, Number(e.target.value) || 0))
                              )
                            }
                            placeholder={`0-${q.marks}`}
                            className="w-20 rounded border border-white/15 bg-[#111113] px-2 py-1 font-mono text-xs text-[#F8F7F4]"
                          />
                        )}
                      </div>

                      {(ans.writtenText?.trim() || ans.photoDataUrl) && (
                        <button
                          type="button"
                          onClick={() => handleAiGradeSingleInMockReport(q)}
                          disabled={gradingQuestionId === q.id || Boolean(batchGradingInfo?.running)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[#E0A458]/40 bg-[#E0A458]/10 px-3 py-1.5 text-xs font-medium text-[#E0A458] hover:bg-[#E0A458] hover:text-[#111113] disabled:opacity-40"
                        >
                          {gradingQuestionId === q.id ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Sparkles className="h-3.5 w-3.5" />
                          )}
                          AI 批改本题
                        </button>
                      )}
                    </div>
                  </div>
                )}
                {q.type === 'structured' &&
                  q.markSchemePoints &&
                  q.markSchemePoints.length > 0 &&
                  (() => {
                    const items = parseMarkSchemeItems(q.markSchemePoints, q.marks);
                    if (!items.length) return null;
                    const pScores = ans.pointScores ?? {};
                    return (
                      <div className="mt-3 rounded-[14px] border border-white/[0.06] bg-[#17171a] p-3.5 space-y-2">
                        <div className="text-xs font-semibold text-[#f5f4f0]">
                          得分点逐条核对：
                        </div>
                        <div className="space-y-2">
                          {items.map((item, idx) => {
                            const ptsGot = pScores[idx] ?? 0;
                            const isOn = ptsGot > 0;
                            return (
                              <div
                                key={idx}
                                className={`rounded-xl border p-2.5 text-xs ${
                                  isOn
                                    ? 'border-[#e0a458]/55 bg-[#e0a458]/[0.08]'
                                    : 'border-white/[0.06] bg-white/[0.03]'
                                }`}
                              >
                                <label className="flex cursor-pointer items-start gap-2.5 text-[#d8d8de]">
                                  <input
                                    type="checkbox"
                                    checked={isOn}
                                    onChange={() => {
                                      const next = { ...pScores, [idx]: isOn ? 0 : item.marks };
                                      updateMockPointScores(q, next);
                                    }}
                                    className="mt-0.5 accent-[#e0a458]"
                                  />
                                  <div className="flex-1 min-w-0 space-y-1">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      {item.subLabel && (
                                        <span className="rounded bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10px] text-[#9e9ea6]">
                                          {item.subLabel}
                                        </span>
                                      )}
                                      <span
                                        className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                                          item.marks >= 2
                                            ? 'border border-[#e0a458]/45 bg-[#e0a458]/22 text-[#ffd188]'
                                            : 'bg-[#58c88c]/14 text-[#8fd9b3]'
                                        }`}
                                      >
                                        {ptsGot > 0 && ptsGot < item.marks
                                          ? `${ptsGot}/${item.marks}分`
                                          : `+${item.marks}分`}
                                      </span>
                                    </div>
                                    <div>
                                      <ChemText text={item.text} />
                                    </div>
                                    {item.scoreOptions.length > 0 && (
                                      <div className="flex flex-wrap gap-1 pt-1">
                                        {item.scoreOptions.map((scVal) => (
                                          <button
                                            key={scVal}
                                            type="button"
                                            onClick={(e) => {
                                              e.preventDefault();
                                              const next = { ...pScores, [idx]: scVal };
                                              updateMockPointScores(q, next);
                                            }}
                                            className={`rounded-md px-2 py-0.5 font-mono text-[10px] font-semibold ${
                                              ptsGot === scVal
                                                ? 'bg-[#e0a458] text-[#1a1208]'
                                                : 'border border-white/15 bg-[#141416] text-[#c9c9cf] hover:border-[#e0a458]'
                                            }`}
                                          >
                                            {scVal}分
                                          </button>
                                        ))}
                                      </div>
                                    )}
                                  </div>
                                </label>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })()}
                {q.msImageUrls?.map((url, msIdx) => (
                  <ClippedQuestionImage
                    key={url}
                    imageUrl={url}
                    alt={`${q.paperCode} Q${q.questionNumber} Mark Scheme ${msIdx + 1}`}
                    caption={
                      q.msImageUrls!.length > 1
                        ? `Official Mark Scheme 原卷评分标准截图（${msIdx + 1}/${q.msImageUrls!.length}）`
                        : 'Official Mark Scheme 原卷评分标准截图'
                    }
                  />
                ))}
                {q.msImageId && (
                  <ClippedQuestionImage
                    imageId={q.msImageId}
                    alt={`${q.paperCode} Mark Scheme`}
                    caption="Official Mark Scheme 原卷评分标准截图"
                  />
                )}
                <p className="mt-2.5 border-t border-white/[0.06] pt-2.5 text-xs leading-relaxed text-[#F8F7F4]/65">
                  <ChemText text={q.explanationEn} />
                </p>
                {showChinese && q.explanationZh && (
                  <p className="mt-1 text-xs leading-relaxed text-[#F8F7F4]/75">
                    中文精析：<ChemText text={q.explanationZh} />
                  </p>
                )}
              </div>
            );
          })}
        </div>

        <PrintableWorksheetModal
          isOpen={printModalOpen}
          onClose={() => setPrintModalOpen(false)}
          title={mockReport.title}
          subtitle={`${mockReport.paperMode} · 预估等级 ${mockReport.estimatedGrade} (${mockReport.percentage}%)`}
          questions={questions}
        />

        {pdfPreview && (
          <div
            className="fixed inset-0 z-50 flex flex-col bg-black/90 p-3 backdrop-blur-xs sm:p-6"
            onClick={() => setPdfPreview(null)}
          >
            <div
              className="mx-auto flex h-full w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-white/15 bg-[#18181A]"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between gap-3 border-b border-white/10 px-4 py-3">
                <div className="truncate font-mono text-xs font-semibold text-[#F8F7F4]">
                  {pdfPreview.title} · {pdfPreview.fileName}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <a
                    href={`/api/papers/download-file?file=${encodeURIComponent(pdfPreview.fileName)}`}
                    download={pdfPreview.fileName}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#141416] px-3 py-1.5 text-xs font-medium text-[#F8F7F4]/85 hover:border-[#E0A458] hover:text-[#E0A458]"
                  >
                    <Download className="h-3.5 w-3.5" />
                    下载 PDF
                  </a>
                  <button
                    type="button"
                    onClick={() => setPdfPreview(null)}
                    className="inline-flex items-center gap-1 rounded-lg bg-[#E0A458] px-3 py-1.5 text-xs font-semibold text-[#111113]"
                  >
                    <X className="h-3.5 w-3.5" />
                    关闭
                  </button>
                </div>
              </div>
              <iframe
                src={`/api/papers/download-file?file=${encodeURIComponent(pdfPreview.fileName)}&inline=1`}
                title={pdfPreview.title}
                className="h-full w-full bg-white"
              />
            </div>
          </div>
        )}
        <AiModelConfigModal
          mode="modal"
          isOpen={aiConfigModalOpen}
          authToken={authToken}
          onClose={() => setAiConfigModalOpen(false)}
          onConfigSaved={() => setWebAiVersion((v) => v + 1)}
        />
      </div>
    );
  }

  const modObj = currentQ.moduleId ? getModuleById(currentQ.moduleId) : undefined;
  const diffBadge = getDifficultyBadge(currentQ.difficulty);
  const currentTitle = formatQuestionTitle(
    currentQ.paperCode,
    currentQ.questionNumber,
    currentQ.subPart
  );
  const comboMcq = isComboMcq(currentQ);
  const mcqEntries = questions
    .map((q, idx) => ({ q, idx }))
    .filter((entry) => entry.q.type === 'mcq');
  const structuredEntries = questions
    .map((q, idx) => ({ q, idx }))
    .filter((entry) => entry.q.type === 'structured');
  const hasBothSections = mcqEntries.length > 0 && structuredEntries.length > 0;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] pb-3.5">
        <div className="flex min-w-0 items-center gap-3">
          <button
            onClick={onExit}
            className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-[#17171a] px-3 py-1.5 text-xs font-medium text-[#c9c9cf] hover:border-[#e0a458]/50 hover:text-[#f0c48a] whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            退出
          </button>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="truncate text-base font-bold text-[#f5f4f0]">{session.title}</h1>
              {session.mode === 'practice' && (
                <div className="inline-flex items-center gap-1 rounded-full border border-white/[0.08] bg-[#141416] px-2.5 py-0.5 text-[11px]">
                  {(
                    [
                      { key: 'Core', label: '基础' },
                      { key: 'Standard', label: '标准' },
                      { key: 'Challenging', label: '拔高' },
                    ] as const
                  ).map((stage, sIdx) => {
                    const activeStage = (currentQ.difficulty || 'Standard') === stage.key;
                    return (
                      <React.Fragment key={stage.key}>
                        <span
                          className={
                            activeStage
                              ? 'font-semibold text-[#e0a458]'
                              : 'text-[#6c6c74]'
                          }
                        >
                          {stage.label}
                        </span>
                        {sIdx < 2 && <span className="text-[#4a4a52]">→</span>}
                      </React.Fragment>
                    );
                  })}
                </div>
              )}
              {session.mode === 'mock' && session.subtitle && (
                <span className="truncate rounded-full border border-white/[0.08] bg-[#141416] px-2.5 py-0.5 font-mono text-[11px] text-[#8a8a92]">
                  {session.paperModeLabel ?? 'Mock'}
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onRollbackCurrentSession &&
            sessionAttemptCount > 0 &&
            (!confirmRollback ? (
              <button
                onClick={() => setConfirmRollback(true)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 mp-pill"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                回退 ({sessionAttemptCount})
              </button>
            ) : (
              <div className="inline-flex items-center gap-1.5">
                <button
                  onClick={handleExecuteRollback}
                  className="px-3 py-1.5 text-xs whitespace-nowrap mp-btn-primary"
                >
                  确认回退
                </button>
                <button
                  onClick={() => setConfirmRollback(false)}
                  className="rounded-xl border border-white/12 bg-[#17171a] px-2.5 py-1.5 text-xs text-[#a8a8ae] whitespace-nowrap"
                >
                  取消
                </button>
              </div>
            ))}

          {session.realPaperFiles && session.realPaperFiles.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              {session.realPaperFiles.map((ref) => (
                <button
                  key={ref.paperCode}
                  type="button"
                  onClick={() =>
                    setPdfPreview({
                      title: `${ref.paperCode} 官方原卷 QP`,
                      fileName: ref.qpFileName,
                    })
                  }
                  className="inline-flex items-center gap-1 rounded-full border border-[#e0a458]/40 bg-[#e0a458]/10 px-2.5 py-1 font-mono text-xs font-medium text-[#f0c48a] hover:bg-[#e0a458]/20 whitespace-nowrap shrink-0"
                >
                  <FileText className="h-3 w-3" />
                  原卷 PDF
                </button>
              ))}
            </div>
          )}

          <button
            type="button"
            onClick={() => {
              setReportMsg(null);
              setReportModalOpen(true);
            }}
            className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-[#17171a] px-2.5 py-1.5 text-xs font-medium text-[#8a8a8f] hover:border-[#ff7878]/45 hover:text-[#ff9b9b] whitespace-nowrap shrink-0"
          >
            <AlertTriangle className="h-3.5 w-3.5" />
            纠错
          </button>

          <button
            type="button"
            onClick={() => setBookletOpen(true)}
            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium hover:bg-[#e0a458]/20 whitespace-nowrap shrink-0 mp-pill"
          >
            <BookOpen className="h-3.5 w-3.5" />
            Data
          </button>

          <button
            onClick={() => setShowChinese((v) => !v)}
            className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-[#17171a] px-3 py-1.5 text-xs font-medium text-[#c9c9cf] hover:border-[#e0a458]/50 hover:text-[#f0c48a] whitespace-nowrap shrink-0"
          >
            <Languages className="h-3.5 w-3.5" />
            {showChinese ? '隐藏中文' : '中文'}
          </button>

          <div className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-[#17171a] px-3 py-1.5 font-mono text-xs font-semibold text-[#e0a458] tabular-nums">
            <Clock className="h-3.5 w-3.5 text-[#e0a458]/80" />
            {session.mode === 'mock'
              ? `剩余 ${formatTimer(secondsLeft)}`
              : formatTimer(elapsedSeconds)}
          </div>

          {session.mode === 'mock' && (
            <button
              onClick={handleSubmitMock}
              className="px-4 py-1.5 text-xs whitespace-nowrap shrink-0 mp-btn-primary"
            >
              交卷并评分
            </button>
          )}
        </div>
      </div>

      {session.homework && (
        <div className="mp-banner flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-xs">
          <div className="text-[#f5f4f0]/90">
            <span className="font-semibold text-[#e0a458]">
              云端作业：{session.homework.shortCode}
            </span>
            <span className="mx-2 text-white/20">|</span>
            <span>布置教师：{session.homework.teacherName}</span>
            {session.homework.className && <span>（{session.homework.className}）</span>}
            {session.homework.teacherNote && (
              <span className="ml-2 text-[#a8a8ae]">· 说明：{session.homework.teacherNote}</span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={studentNameInput}
              onChange={(e) => {
                setStudentNameInput(e.target.value);
                try {
                  localStorage.setItem('9701_student_name', e.target.value);
                } catch {
                  // ignore storage errors
                }
              }}
              placeholder="输入你的实名"
              className="rounded-xl border border-white/14 bg-[#141416] px-2.5 py-1 text-xs text-[#f5f4f0] outline-none focus:border-[#e0a458]"
            />
            {session.mode !== 'mock' && (
              <button
                type="button"
                onClick={handleSubmitMock}
                className="px-3 py-1 text-xs mp-btn-primary"
              >
                交卷给老师
              </button>
            )}
          </div>
        </div>
      )}

      {rolledBackNotice && (
        <div className="flex items-center justify-between rounded-[14px] border border-[#58c88c]/35 bg-[#58c88c]/10 px-4 py-2.5 text-xs text-[#7fe0af]">
          <span>已无损回退本次练习记录，题库错题统计与正确率已还原至练习前状态。</span>
          <button
            onClick={() => setRolledBackNotice(false)}
            className="font-semibold hover:underline"
          >
            知道了
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="mp-card p-5 sm:p-6 lg:col-span-9">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.06] pb-3 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-base font-bold text-[#e0a458] tabular-nums">
                {currentIndex + 1} / {questions.length}
              </span>
              <span className="font-mono font-medium text-[#c9c9cf]">
                {currentTitle.title}
              </span>
              {currentQ.type === 'structured' && (
                <span className="rounded-md bg-white/[0.06] px-2 py-0.5 font-mono text-[11px] text-[#c9c9cf] tabular-nums">
                  {currentQ.marks} 分
                </span>
              )}
              {currentTitle.yearTag && (
                <span className="mp-year-pill">{currentTitle.yearTag}</span>
              )}
              <span className={`rounded-md border px-2 py-0.5 text-[11px] font-medium ${diffBadge.cls}`}>
                {diffBadge.label}
              </span>
              <span className="font-mono text-[#e0a458]">
                {currentQ.chapters.map((id) => getChapterById(id)?.code ?? `Ch ${id}`).join(' + ')}
              </span>
              {modObj && (
                <span className="rounded-md bg-white/[0.05] px-1.5 py-0.5 font-mono text-[11px] text-[#8a8a8f]">
                  {modObj.code}
                </span>
              )}
            </div>

            <button
              onClick={() =>
                setFlagged((prev) => ({ ...prev, [currentQ.id]: !prev[currentQ.id] }))
              }
              className={`inline-flex items-center gap-1 text-xs font-medium transition-colors ${
                flagged[currentQ.id]
                  ? 'text-[#e0a458]'
                  : 'text-[#8a8a8f] hover:text-[#f5f4f0]'
              }`}
            >
              <Flag className="h-3.5 w-3.5" />
              {flagged[currentQ.id] ? '已标记' : '标记'}
            </button>
          </div>

          {currentQ.type === 'structured' && currentQ.clippedImageUrls && currentQ.clippedImageUrls.length > 0 && currentQ.promptEn && (
            <div className="mt-3 flex items-center justify-between">
              <button
                type="button"
                onClick={() => setShowExtractedText((v) => !v)}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#e0a458] hover:text-[#f0c48a]"
              >
                <FileText className="h-3.5 w-3.5" />
                {showExtractedText ? '隐藏英文题干' : '查看英文题干'}
              </button>
            </div>
          )}

          <div className="mt-3 space-y-2.5">
            {(!(currentQ.clippedImageUrls && currentQ.clippedImageUrls.length > 0) ||
              (currentQ.type === 'structured' && showExtractedText)) && (
              <p className="whitespace-pre-line rounded-xl border border-white/[0.06] bg-white/[0.03] px-4 py-3 text-sm leading-relaxed text-[#f5f4f0]/90">
                <ChemText text={currentQ.promptEn} />
              </p>
            )}
            {showChinese && currentQ.promptZh && (
              <p className="whitespace-pre-line rounded-xl border border-white/[0.06] bg-white/[0.03] px-4 py-3 text-sm leading-relaxed text-[#c9c9cf]">
                <ChemText text={currentQ.promptZh} />
              </p>
            )}
          </div>

          {currentQ.clippedImageUrls?.map((url, imgIdx) => (
            <ClippedQuestionImage
              key={url}
              imageUrl={url}
              alt={`${currentTitle.title} Page ${imgIdx + 1}`}
              caption={
                currentQ.clippedImageUrls!.length > 1
                  ? `${currentTitle.title}${currentTitle.yearTag ? ` (${currentTitle.yearTag})` : ''} · 第 ${imgIdx + 1}/${currentQ.clippedImageUrls!.length} 页`
                  : `${currentTitle.title}${currentTitle.yearTag ? ` (${currentTitle.yearTag})` : ''}`
              }
            />
          ))}

          {currentQ.clippedImageId && (
            <ClippedQuestionImage
              imageId={currentQ.clippedImageId}
              alt={`${currentQ.paperCode} Q${currentQ.questionNumber}`}
              caption={
                currentQ.diagramCaption ?? `${currentQ.paperCode} Q${currentQ.questionNumber} 原卷截图`
              }
            />
          )}

          {(currentQ.diagramSpec || currentQ.diagramType) && (
            <ChemDiagram
              type={currentQ.diagramType}
              spec={currentQ.diagramSpec}
              caption={currentQ.diagramCaption}
            />
          )}

          {currentQ.type === 'mcq' && currentQ.options ? (
            currentQ.clippedImageUrls?.length &&
            currentQ.options.every((o) => o.text.includes('见原卷截图')) ? (
              <div className="mt-4">
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {currentQ.options.map((opt, oi) => {
                    const isSelected = currentAns.selectedOption === opt.label;
                    const isRevealed =
                      session.mode === 'practice' && currentAns.submittedInPractice;
                    const isCorrectOpt = currentQ.correctOption === opt.label;
                    const isEliminated = Boolean(eliminatedOpts[currentQ.id]?.[opt.label]);

                    let btnClass =
                      'border-white/10 bg-[#1a1a1d] hover:border-[#e0a458]/50 text-[#f5f4f0]';
                    if (isRevealed) {
                      if (isCorrectOpt) {
                        btnClass = 'border-[#58c88c] bg-[#58c88c]/14 text-[#7fe0af]';
                      } else if (isSelected && !isCorrectOpt) {
                        btnClass = 'border-[#ff7878] bg-[#ff7878]/12 text-[#ff9b9b]';
                      } else {
                        btnClass = 'border-white/10 bg-[#1a1a1d] text-[#f5f4f0] opacity-75';
                      }
                    } else if (isSelected) {
                      btnClass = 'border-[#e0a458] bg-[#e0a458]/12 text-[#e0a458]';
                    } else if (isEliminated) {
                      btnClass = 'border-white/[0.06] bg-[#141416] text-[#8a8a8f] opacity-45 line-through';
                    }

                    return (
                      <div key={opt.label} className="relative">
                        <button
                          onClick={() => handleSelectMcq(opt.label)}
                          className={`flex h-16 w-full flex-col items-center justify-center rounded-xl border px-3 transition-all active:scale-[0.98] ${btnClass}`}
                        >
                          <div className="flex items-center gap-1.5">
                            <span className="text-xl font-bold leading-tight">{opt.label}</span>
                            {isRevealed && isCorrectOpt && !comboMcq && (
                              <Check className="h-4 w-4 text-[#7fe0af]" />
                            )}
                            {isRevealed && isSelected && !isCorrectOpt && !comboMcq && (
                              <X className="h-4 w-4 text-[#ff9b9b]" />
                            )}
                          </div>
                          {comboMcq && COMBO_HINTS[oi] && (
                            <span
                              className={`mt-0.5 text-[10px] font-medium leading-none ${
                                isSelected
                                  ? 'text-[#e0a458]/80'
                                  : isRevealed && isCorrectOpt
                                    ? 'text-[#7fe0af]/80'
                                    : isRevealed && isSelected && !isCorrectOpt
                                      ? 'text-[#ff9b9b]/80'
                                      : 'text-[#8a8a92]'
                              }`}
                            >
                              {COMBO_HINTS[oi]}
                            </span>
                          )}
                        </button>
                        {!isRevealed && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              toggleEliminateOption(currentQ.id, opt.label);
                            }}
                            title={isEliminated ? '取消排除' : '划掉排除此项'}
                            className={`absolute right-1.5 top-1.5 rounded p-1 transition-colors ${
                              isEliminated
                                ? 'bg-[#ff7878]/15 text-[#ff9b9b]'
                                : 'text-[#7f7f88] hover:text-[#f5f4f0]'
                            }`}
                          >
                            <Ban className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="mt-5 space-y-2.5">
                {currentQ.options.map((opt) => {
                  const isSelected = currentAns.selectedOption === opt.label;
                  const isRevealed =
                    session.mode === 'practice' && currentAns.submittedInPractice;
                  const isCorrectOpt = currentQ.correctOption === opt.label;
                  const isEliminated = Boolean(eliminatedOpts[currentQ.id]?.[opt.label]);

                  let btnClass =
                    'border-white/10 bg-[#1a1a1d] hover:border-[#e0a458]/50 text-[#f5f4f0]';
                  if (isRevealed) {
                    if (isCorrectOpt) {
                      btnClass = 'border-[#58c88c] bg-[#58c88c]/14 text-[#7fe0af]';
                    } else if (isSelected && !isCorrectOpt) {
                      btnClass = 'border-[#ff7878] bg-[#ff7878]/12 text-[#ff9b9b]';
                    }
                  } else if (isSelected) {
                    btnClass = 'border-[#e0a458] bg-[#e0a458]/12 text-[#e0a458]';
                  } else if (isEliminated) {
                    btnClass = 'border-white/[0.06] bg-[#141416] text-[#8a8a8f] opacity-45 line-through';
                  }

                  return (
                    <div key={opt.label} className="flex items-center gap-2">
                      <button
                        onClick={() => handleSelectMcq(opt.label)}
                        className={`flex flex-1 items-center gap-3.5 rounded-xl border px-4 py-3 text-left text-sm transition-colors ${btnClass}`}
                      >
                        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-current/25 font-mono text-xs font-bold">
                          {opt.label}
                        </span>
                        <span className="flex-1">
                          <ChemText text={opt.text} />
                        </span>
                        {isRevealed && isCorrectOpt && (
                          <span className="text-xs font-semibold text-[#7fe0af]">正确</span>
                        )}
                        {isRevealed && isSelected && !isCorrectOpt && (
                          <span className="text-xs font-semibold text-[#ff9b9b]">误选</span>
                        )}
                      </button>
                      {!isRevealed && (
                        <button
                          type="button"
                          onClick={() => toggleEliminateOption(currentQ.id, opt.label)}
                          title={isEliminated ? '取消排除' : '划掉排除此项'}
                          className={`rounded-xl border p-2.5 transition-colors ${
                            isEliminated
                              ? 'border-[#ff7878]/40 bg-[#ff7878]/15 text-[#ff9b9b]'
                              : 'border-white/10 bg-[#1c1c20] text-[#7f7f88] hover:text-[#f5f4f0]'
                          }`}
                        >
                          <Ban className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )
          ) : (
            <div className="mt-4 space-y-3.5">
              <div>
                {/* Tools Row matching .q-tools in structured.wxml */}
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setHandwritingOpen(true)}
                    className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition-colors ${
                      currentAns.boardStrokes?.length
                        ? 'border-[#e0a458]/65 bg-[#e0a458]/14 text-[#f0c48a] font-semibold'
                        : 'border-white/10 bg-[#1c1c20] text-[#e6e6ec] hover:border-[#e0a458]/50'
                    }`}
                  >
                    <PenTool className="h-3.5 w-3.5 text-[#e0a458]" />
                    {currentAns.boardStrokes?.length ? '查看手写' : '手写'}
                  </button>
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-white/10 bg-[#1c1c20] px-3 py-1.5 text-xs font-medium text-[#e6e6ec] transition-colors hover:border-[#e0a458]/50">
                    <Camera className="h-3.5 w-3.5 text-[#e0a458]" />
                    {currentAns.photoDataUrl ? '更换拍照' : '拍照'}
                    <input
                      type="file"
                      accept="image/*"
                      capture="environment"
                      onChange={(e) => handleUploadHandwrittenPhoto(currentQ.id, e)}
                      className="hidden"
                    />
                  </label>
                  {currentAns.photoDataUrl && (
                    <button
                      type="button"
                      onClick={() => updateAnswer(currentQ.id, { photoDataUrl: undefined })}
                      className="inline-flex items-center gap-1 rounded-xl border border-[#ff7878]/35 bg-[#1c1c20] px-2.5 py-1.5 text-xs text-[#ff9b9b] hover:bg-[#ff7878]/10"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      移除
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setReportMsg(null);
                      setReportModalOpen(true);
                    }}
                    className="ml-auto text-xs text-[#76767e] hover:text-[#c9c9cf]"
                  >
                    纠错
                  </button>
                </div>

                {/* Chemistry Quick Symbol Bar matching .symbol-bar */}
                <div className="mt-3 flex flex-wrap items-center gap-1 rounded-t-xl border border-b-0 border-white/10 bg-[#141416] px-2.5 py-1.5">
                  <span className="mr-1 text-[11px] text-[#7f7f86]">符号</span>
                  {CHEM_QUICK_SYMBOLS.map((sym) => (
                    <button
                      key={sym.label}
                      type="button"
                      title={sym.title}
                      onClick={() => insertSymbolIntoAnswer(sym.insert)}
                      className="rounded-md border border-white/10 bg-[#1f1f23] px-2 py-0.5 font-mono text-xs text-[#e8e8ee] hover:border-[#e0a458] hover:text-[#e0a458]"
                    >
                      {sym.label}
                    </button>
                  ))}
                </div>

                <textarea
                  ref={textareaRef}
                  rows={4}
                  value={currentAns.writtenText ?? ''}
                  onChange={(e) =>
                    updateAnswer(currentQ.id, { writtenText: e.target.value })
                  }
                  placeholder="请输入文本"
                  className="w-full rounded-b-xl border border-white/12 bg-[#1a1a1d] px-3.5 py-2.5 text-sm leading-relaxed text-[#f8f7f4] placeholder:text-[#7f7f88] focus:border-[#e0a458] focus:outline-none"
                />

                {currentAns.photoDataUrl && (
                  <div className="mt-2.5 rounded-xl border border-[#e0a458]/35 bg-[#141416] p-3">
                    <div className="mb-2 flex items-center justify-between text-xs">
                      <span className="font-mono text-[#f0c48a]">
                        已附手写稿（支持对照答案自评或 AI 批改）
                      </span>
                      <button
                        type="button"
                        onClick={() => updateAnswer(currentQ.id, { photoDataUrl: undefined })}
                        className="inline-flex items-center gap-1 text-[#ff9b9b] hover:underline"
                      >
                        <Trash2 className="h-3 w-3" />
                        移除
                      </button>
                    </div>
                    <img
                      src={currentAns.photoDataUrl}
                      alt="学生手写草稿预览"
                      className="max-h-64 rounded-lg border border-white/10 bg-white object-contain"
                    />
                  </div>
                )}
              </div>

              {session.mode === 'practice' && (
                <div className="flex flex-wrap items-center gap-2.5">
                  {!currentAns.submittedInPractice && !session.homework?.antiCheat && (
                    <button
                      onClick={handleToggleStructuredMs}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs whitespace-nowrap shrink-0 mp-btn-primary"
                    >
                      {currentAns.msRevealed ? '收起答案' : '查看答案'}
                    </button>
                  )}

                  <button
                    onClick={handleAiGradeStructured}
                    disabled={
                      (!currentAns.writtenText?.trim() && !currentAns.photoDataUrl) || gradingAi
                    }
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs whitespace-nowrap shrink-0 mp-btn-ghost"
                  >
                    {gradingAi ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="h-3.5 w-3.5" />
                    )}
                    {gradingAi ? '批改中…' : 'AI 批改'}
                  </button>

                  {gradingProviders.length > 1 && (
                    <select
                      value={selectedProvider}
                      onChange={(e) => setSelectedProvider(e.target.value)}
                      className="rounded-xl border border-white/12 bg-[#141416] px-3 py-2 text-xs font-medium text-[#c9c9cf] focus:border-[#e0a458] focus:outline-none"
                      aria-label="选择批改 AI 模型"
                    >
                      {gradingProviders.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.label} ({p.model}){p.supportsVision ? ' · 识图' : ''}
                        </option>
                      ))}
                    </select>
                  )}

                  <button
                    type="button"
                    onClick={() => setAiConfigModalOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-[#1c1c20] px-3 py-2 text-xs font-medium text-[#a8a8ae] hover:border-[#e0a458]/50 hover:text-[#f0c48a] whitespace-nowrap shrink-0"
                  >
                    <Sliders className="h-3.5 w-3.5 text-[#e0a458]" />
                    模型配置
                  </button>
                  {serverUserAi?.configured && serverUserAi.source === 'teacher' && (
                    <span className="inline-flex items-center rounded-lg border border-[#58c88c]/35 bg-[#58c88c]/10 px-2.5 py-1 text-[11px] font-medium text-[#7fe0af]">
                      已共享 {serverUserAi.teacherName || '老师'} AI{serverUserAi.supportsVision ? '（含识图）' : ''}
                    </span>
                  )}
                </div>
              )}

              {aiGradeError && (
                <div className="rounded-xl border border-[#ff7878]/35 bg-[#ff7878]/10 px-4 py-3 text-xs text-[#ff9b9b]">
                  {aiGradeError}
                </div>
              )}

              {currentAns.aiGrade && (
                <div className="space-y-2 rounded-xl border border-[#e0a458]/35 bg-[#e0a458]/[0.08] p-4 text-xs text-[#c9c9cf]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono font-bold text-[#e0a458]">
                      AI 批改参考：{currentAns.aiGrade.awardedMarks} / {currentQ.marks} 分
                    </span>
                    {currentAns.aiGrade.providerLabel && (
                      <span className="rounded-lg border border-[#e0a458]/35 bg-[#e0a458]/14 px-2 py-0.5 font-mono text-[11px] text-[#ffd188]">
                        {currentAns.aiGrade.providerLabel}
                        {currentAns.aiGrade.model && currentAns.aiGrade.model !== 'none'
                          ? ` · ${currentAns.aiGrade.model}`
                          : ''}
                      </span>
                    )}
                  </div>
                  <p className="leading-relaxed">{currentAns.aiGrade.feedbackZh}</p>
                  {currentAns.aiGrade.matchedPoints?.length > 0 && (
                    <div className="space-y-1 border-t border-[#e0a458]/20 pt-2 text-[#7fe0af]">
                      <div className="font-semibold">✓ 命中要点：</div>
                      <ul className="list-disc space-y-0.5 pl-4">
                        {currentAns.aiGrade.matchedPoints.map((pt, i) => (
                          <li key={i}>{pt}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                  {currentAns.aiGrade.missedPoints?.length > 0 && (
                    <div className="space-y-1 border-t border-[#e0a458]/20 pt-2 text-[#ffd188]">
                      <div className="font-semibold">✗ 待补充要点：</div>
                      <ul className="list-disc space-y-0.5 pl-4">
                        {currentAns.aiGrade.missedPoints.map((pt, i) => (
                          <li key={i}>{pt}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {session.mode === 'practice' &&
            currentQ.type === 'structured' &&
            (currentAns.msRevealed || currentAns.submittedInPractice) && (
              <div className="mt-5 space-y-4 rounded-[14px] border border-white/[0.06] bg-[#141416] p-4 sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-sm font-bold text-[#f5f4f0]">
                    官方评分标准
                  </div>
                  <span className="font-mono text-xs text-[#e0a458]">
                    满分 {currentQ.marks} 分
                  </span>
                </div>

                {currentQ.msImageUrls?.map((url, msIdx) => (
                  <ClippedQuestionImage
                    key={url}
                    imageUrl={url}
                    alt={`${currentQ.paperCode} Q${currentQ.questionNumber} Mark Scheme ${msIdx + 1}`}
                    caption={
                      currentQ.msImageUrls!.length > 1
                        ? `Official Mark Scheme 原卷评分标准截图（${msIdx + 1}/${currentQ.msImageUrls!.length}）`
                        : 'Official Mark Scheme 原卷评分标准截图'
                    }
                  />
                ))}
                {currentQ.msImageId && (
                  <ClippedQuestionImage
                    imageId={currentQ.msImageId}
                    alt={`${currentQ.paperCode} Mark Scheme`}
                    caption="Official Mark Scheme 原卷评分标准截图"
                  />
                )}

                {(() => {
                  const pointItems = parseMarkSchemeItems(
                    currentQ.markSchemePoints ?? [],
                    currentQ.marks
                  );
                  return (
                    <>
                      {pointItems.length > 0 && (
                        <div className="rounded-[14px] border border-white/[0.06] bg-[#17171a] p-3.5">
                          <div className="text-xs font-semibold text-[#f5f4f0]">
                            得分点核对：
                          </div>
                          <div className="mt-2.5 space-y-2">
                            {pointItems.map((item, idx) => {
                              const ptsGot = currentAns.pointScores?.[idx] ?? 0;
                              const isOn = ptsGot > 0;
                              return (
                                <div
                                  key={idx}
                                  className={`rounded-xl border p-2.5 text-xs ${
                                    isOn
                                      ? 'border-[#e0a458]/55 bg-[#e0a458]/[0.08]'
                                      : 'border-white/[0.06] bg-white/[0.03]'
                                  }`}
                                >
                                  <label className="flex cursor-pointer items-start gap-2.5 text-[#d8d8de]">
                                    <input
                                      type="checkbox"
                                      checked={isOn}
                                      disabled={currentAns.submittedInPractice}
                                      onChange={() => handleToggleMarkPoint(idx)}
                                      className="mt-0.5 accent-[#e0a458]"
                                    />
                                    <div className="flex-1 min-w-0 space-y-1">
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        {item.subLabel && (
                                          <span className="rounded bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10px] text-[#9e9ea6]">
                                            {item.subLabel}
                                          </span>
                                        )}
                                        <span
                                          className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                                            item.marks >= 2
                                              ? 'border border-[#e0a458]/45 bg-[#e0a458]/22 text-[#ffd188]'
                                              : 'bg-[#58c88c]/14 text-[#8fd9b3]'
                                          }`}
                                        >
                                          {ptsGot > 0 && ptsGot < item.marks
                                            ? `${ptsGot}/${item.marks}分`
                                            : `+${item.marks}分`}
                                        </span>
                                      </div>
                                      <div>
                                        <ChemText text={item.text} />
                                      </div>
                                      {item.scoreOptions.length > 0 && (
                                        <div className="flex flex-wrap gap-1 pt-1">
                                          {item.scoreOptions.map((scVal) => (
                                            <button
                                              key={scVal}
                                              type="button"
                                              disabled={currentAns.submittedInPractice}
                                              onClick={(e) => {
                                                e.preventDefault();
                                                handleSetPracticePointScore(idx, scVal);
                                              }}
                                              className={`rounded-md px-2 py-0.5 font-mono text-[10px] font-semibold disabled:opacity-50 ${
                                                ptsGot === scVal
                                                  ? 'bg-[#e0a458] text-[#1a1208]'
                                                  : 'border border-white/15 bg-[#141416] text-[#c9c9cf] hover:border-[#e0a458]'
                                              }`}
                                            >
                                              {scVal}分
                                            </button>
                                          ))}
                                        </div>
                                      )}
                                    </div>
                                  </label>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </>
                  );
                })()}

                {currentQ.modelAnswer && (
                  <p className="text-xs font-medium text-[#F8F7F4]/90">
                    <ChemText text={currentQ.modelAnswer} />
                  </p>
                )}
                {currentQ.explanationEn && !/^Official CAIE\b/i.test(currentQ.explanationEn.trim()) && (
                  <p className="text-xs leading-relaxed text-[#F8F7F4]/65">
                    <ChemText text={currentQ.explanationEn} />
                  </p>
                )}
                {showChinese && currentQ.explanationZh && (
                  <p className="rounded-lg border border-white/10 bg-[#18181A] px-3 py-2 text-xs leading-relaxed text-[#F8F7F4]/80">
                    中文精析：<ChemText text={currentQ.explanationZh} />
                  </p>
                )}

                {!currentAns.submittedInPractice ? (
                  <div className="rounded-[14px] border border-[#e0a458]/35 bg-[#17171a] p-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-xs font-semibold text-[#f5f4f0]">
                        自评得分：
                      </div>
                      <span className="font-mono text-xs font-semibold text-[#e0a458]">
                        {currentAns.selfScore !== undefined
                          ? `${currentAns.selfScore} / ${currentQ.marks} 分`
                          : '尚未选择得分'}
                      </span>
                    </div>

                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      {currentQ.marks <= 10 ? (
                        Array.from({ length: currentQ.marks + 1 }, (_, s) => {
                          const selected = currentAns.selfScore === s;
                          return (
                            <button
                              key={s}
                              type="button"
                              onClick={() => updateAnswer(currentQ.id, { selfScore: s })}
                              className={`rounded-xl border px-3 py-1.5 font-mono text-xs font-semibold transition-colors ${
                                selected
                                  ? 'border-[#e0a458] bg-[#e0a458] text-[#1a1208]'
                                  : 'border-white/12 bg-[#141416] text-[#c9c9cf] hover:border-[#e0a458] hover:text-[#f0c48a]'
                              }`}
                            >
                              {s} 分{s === currentQ.marks ? '（满分）' : s === 0 ? '（全错）' : ''}
                            </button>
                          );
                        })
                      ) : (
                        <div className="flex flex-wrap items-center gap-2">
                          {[0, Math.floor(currentQ.marks / 2), currentQ.marks].map((s) => (
                            <button
                              key={s}
                              type="button"
                              onClick={() => updateAnswer(currentQ.id, { selfScore: s })}
                              className={`rounded-xl border px-3 py-1.5 font-mono text-xs font-semibold ${
                                currentAns.selfScore === s
                                  ? 'border-[#e0a458] bg-[#e0a458] text-[#1a1208]'
                                  : 'border-white/12 bg-[#141416] text-[#c9c9cf]'
                              }`}
                            >
                              {s} 分
                            </button>
                          ))}
                          <input
                            type="number"
                            min={0}
                            max={currentQ.marks}
                            value={currentAns.selfScore ?? ''}
                            onChange={(e) =>
                              updateAnswer(currentQ.id, {
                                selfScore: Math.max(
                                  0,
                                  Math.min(currentQ.marks, Number(e.target.value) || 0)
                                ),
                              })
                            }
                            placeholder="输入分数"
                            className="w-24 rounded-xl border border-white/14 bg-[#101012] px-2.5 py-1.5 font-mono text-xs text-[#f5f4f0]"
                          />
                        </div>
                      )}
                    </div>

                    <div className="mt-3.5 flex flex-wrap items-center gap-2 border-t border-white/[0.06] pt-3">
                      <button
                        type="button"
                        onClick={() => handleConfirmSelfScore()}
                        disabled={currentAns.selfScore === undefined}
                        className="inline-flex items-center gap-1.5 px-4 py-2 text-xs whitespace-nowrap mp-btn-primary"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {currentAns.selfScore !== undefined
                          ? `提交自评（${currentAns.selfScore} / ${currentQ.marks}）`
                          : '请先点选得分'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleConfirmSelfScore(currentQ.marks)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-[#58c88c]/40 bg-[#58c88c]/10 px-3.5 py-2 text-xs font-medium text-[#7fe0af] hover:bg-[#58c88c]/20 whitespace-nowrap"
                      >
                        记满分 ({currentQ.marks}分)
                      </button>
                      <button
                        type="button"
                        onClick={() => handleConfirmSelfScore(0)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-[#ff7878]/40 bg-[#ff7878]/10 px-3.5 py-2 text-xs font-medium text-[#ff9b9b] hover:bg-[#ff7878]/20 whitespace-nowrap"
                      >
                        记 0 分
                      </button>
                    </div>
                  </div>
                ) : (
                  <div
                    className={`rounded-[14px] border p-3.5 ${
                      currentAns.isCorrect
                        ? 'border-[#58c88c]/40 bg-[#58c88c]/10'
                        : 'border-[#e0a458]/35 bg-[#e0a458]/10'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold">
                      <span className="inline-flex items-center gap-1.5">
                        {currentAns.isCorrect ? (
                          <>
                            <CheckCircle2 className="h-4 w-4 text-[#7fe0af]" />
                            <span className="text-[#7fe0af]">
                              已提交自评 {currentAns.earnedMarks ?? 0} / {currentQ.marks} 分 · 作答达标
                            </span>
                          </>
                        ) : (
                          <>
                            <XCircle className="h-4 w-4 text-[#e0a458]" />
                            <span className="text-[#f0c48a]">
                              已提交自评 {currentAns.earnedMarks ?? 0} / {currentQ.marks} 分 · 需巩固（
                              {currentQ.chapters
                                .map((id) => getChapterById(id)?.code ?? `Ch ${id}`)
                                .join(' / ')}
                              ）
                            </span>
                          </>
                        )}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            )}

          {session.mode === 'practice' &&
            currentQ.type === 'mcq' &&
            currentAns.submittedInPractice && (
              <div
                className={`mt-5 rounded-[14px] border p-4 ${
                  currentAns.isCorrect
                    ? 'border-[#58c88c]/40 bg-[#58c88c]/10'
                    : 'border-[#ff7878]/35 bg-[#ff7878]/[0.08]'
                }`}
              >
                <div className="flex items-center gap-2 text-sm font-bold">
                  {currentAns.isCorrect ? (
                    <>
                      <CheckCircle2 className="h-4 w-4 text-[#7fe0af]" />
                      <span className="text-[#7fe0af]">回答正确</span>
                    </>
                  ) : (
                    <div className="flex flex-wrap items-center gap-2">
                      <XCircle className="h-4 w-4 text-[#ff9b9b]" />
                      <span className="text-[#ff9b9b]">
                        正确答案 {currentQ.correctOption}
                      </span>
                      {currentQ.chapters.map((id) => (
                        <span
                          key={id}
                          className="rounded-md bg-[#ff7878]/14 px-2 py-0.5 font-mono text-[11px] text-[#ff9b9b]"
                        >
                          {getChapterById(id)?.code ?? `Ch ${id}`} +1
                        </span>
                      ))}
                    </div>
                  )}
                </div>
                {currentQ.msImageUrls?.map((url, msIdx) => (
                  <ClippedQuestionImage
                    key={url}
                    imageUrl={url}
                    alt={`${currentQ.paperCode} Q${currentQ.questionNumber} Mark Scheme ${msIdx + 1}`}
                    caption={
                      currentQ.msImageUrls!.length > 1
                        ? `Official Mark Scheme (${msIdx + 1}/${currentQ.msImageUrls!.length})`
                        : 'Official Mark Scheme'
                    }
                  />
                ))}
                {currentQ.msImageId && (
                  <ClippedQuestionImage
                    imageId={currentQ.msImageId}
                    alt={`${currentQ.paperCode} Mark Scheme`}
                    caption="Official Mark Scheme"
                  />
                )}
                {currentQ.modelAnswer && (
                  <p className="mt-2 text-xs font-medium text-[#F8F7F4]/90">
                    <ChemText text={currentQ.modelAnswer} />
                  </p>
                )}
                {currentQ.explanationEn && !/^Official CAIE\b/i.test(currentQ.explanationEn.trim()) && (
                  <p className="mt-2 text-xs leading-relaxed text-[#F8F7F4]/75">
                    <ChemText text={currentQ.explanationEn} />
                  </p>
                )}
                {showChinese && currentQ.explanationZh && (
                  <p className="mt-1.5 rounded-lg border border-white/10 bg-[#141416] px-3 py-2 text-xs leading-relaxed text-[#F8F7F4]/80">
                    中文精析：<ChemText text={currentQ.explanationZh} />
                  </p>
                )}
              </div>
            )}

          <div className="mt-6 flex items-center justify-between border-t border-white/[0.06] pt-4">
            <button
              onClick={() => setCurrentIndex((i) => Math.max(0, i - 1))}
              disabled={currentIndex === 0}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs mp-btn-ghost"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              上一题
            </button>

            <button
              onClick={() =>
                currentIndex < questions.length - 1
                  ? setCurrentIndex((i) => i + 1)
                  : session.mode === 'mock'
                    ? handleSubmitMock()
                    : onExit()
              }
              className="inline-flex items-center gap-1.5 px-5 py-2 text-xs mp-btn-primary"
            >
              {currentIndex < questions.length - 1
                ? '下一题'
                : session.mode === 'mock'
                  ? '完成并交卷'
                  : '完成'}
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <aside className="mp-card p-5 lg:col-span-3">
          <div className="flex items-center justify-between">
            <span className="text-sm font-bold text-[#f5f4f0]">答题卡</span>
            <span className="font-mono text-xs text-[#8a8a8f] tabular-nums">
              {questions.length} 题
            </span>
          </div>

          <div className="mt-2.5 flex flex-wrap items-center gap-3 text-[11px] text-[#8a8a8f]">
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-[#58c88c]" />
              答对
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-[#ff7878]" />
              答错
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-2 rounded-full bg-[#e0a458]" />
              当前/已答
            </span>
          </div>

          {hasBothSections ? (
            <div className="mt-3.5 space-y-4">
              <div>
                <div className="mb-2 flex items-center justify-between font-mono text-[11px] text-[#8a8a8f]">
                  <span>SECTION A · 选择</span>
                  <span>
                    {mcqEntries.length} 题 · {mcqEntries.reduce((s, e) => s + e.q.marks, 0)}m
                  </span>
                </div>
                <div className="grid grid-cols-5 gap-2">
                  {mcqEntries.map(({ q, idx }) => {
                    const ans = answers[q.id];
                    const isCurrent = idx === currentIndex;
                    const isFlagged = flagged[q.id];
                    const hasAnswer = Boolean(ans?.selectedOption || ans?.submittedInPractice);

                    let cellStyle = 'border-white/[0.08] bg-[#232327] text-[#d8d8de]';
                    if (session.mode === 'practice' && ans?.submittedInPractice) {
                      cellStyle = ans.isCorrect
                        ? 'border-[#58c88c]/55 bg-[#58c88c]/16 text-[#7fe0af]'
                        : 'border-[#ff7878]/55 bg-[#ff7878]/14 text-[#ff9b9b]';
                    } else if (hasAnswer) {
                      cellStyle = 'border-[#e0a458]/45 bg-[#e0a458]/10 text-[#f0c48a]';
                    }
                    if (isCurrent) {
                      cellStyle += ' border-[#e0a458] ring-2 ring-[#e0a458]/35';
                    }

                    return (
                      <button
                        key={q.id}
                        onClick={() => setCurrentIndex(idx)}
                        title={`${q.paperCode} Q${q.questionNumber}`}
                        className={`relative flex h-9 items-center justify-center rounded-lg border font-mono text-xs font-semibold tabular-nums transition-colors ${cellStyle}`}
                      >
                        {idx + 1}
                        {isFlagged && (
                          <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-[#e0a458]" />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="border-t border-white/[0.06] pt-3">
                <div className="mb-2 flex items-center justify-between font-mono text-[11px] text-[#e0a458]">
                  <span>SECTION B · 简答</span>
                  <span>
                    {structuredEntries.length} 问 ·{' '}
                    {structuredEntries.reduce((s, e) => s + e.q.marks, 0)}m
                  </span>
                </div>
                <div className="grid grid-cols-4 gap-2">
                  {structuredEntries.map(({ q, idx }) => {
                    const ans = answers[q.id];
                    const isCurrent = idx === currentIndex;
                    const isFlagged = flagged[q.id];
                    const hasAnswer = Boolean(
                      ans?.writtenText?.trim() || ans?.msRevealed || ans?.submittedInPractice
                    );

                    let cellStyle = 'border-white/[0.08] bg-[#232327] text-[#d8d8de]';
                    if (session.mode === 'practice' && ans?.submittedInPractice) {
                      cellStyle = ans.isCorrect
                        ? 'border-[#58c88c]/55 bg-[#58c88c]/16 text-[#7fe0af]'
                        : 'border-[#ff7878]/55 bg-[#ff7878]/14 text-[#ff9b9b]';
                    } else if (hasAnswer) {
                      cellStyle = 'border-[#e0a458]/45 bg-[#e0a458]/10 text-[#f0c48a]';
                    }
                    if (isCurrent) {
                      cellStyle += ' border-[#e0a458] ring-2 ring-[#e0a458]/35';
                    }

                    return (
                      <button
                        key={q.id}
                        onClick={() => setCurrentIndex(idx)}
                        title={`${q.paperCode} Q${q.questionNumber}${q.subPart ?? ''} (${q.marks}m)`}
                        className={`relative flex h-10 flex-col items-center justify-center rounded-lg border font-mono text-xs font-semibold tabular-nums leading-tight transition-colors ${cellStyle}`}
                      >
                        <span>{idx + 1}</span>
                        <span className="text-[9px] opacity-70">{q.marks}m</span>
                        {isFlagged && (
                          <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-[#e0a458]" />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : (
            <div className="mt-3.5 grid grid-cols-5 gap-2">
              {questions.map((q, idx) => {
                const ans = answers[q.id];
                const isCurrent = idx === currentIndex;
                const isFlagged = flagged[q.id];
                const hasAnswer = Boolean(
                  ans?.selectedOption ||
                    ans?.writtenText?.trim() ||
                    ans?.msRevealed ||
                    ans?.submittedInPractice
                );

                let cellStyle = 'border-white/[0.08] bg-[#232327] text-[#d8d8de]';
                if (session.mode === 'practice' && ans?.submittedInPractice) {
                  cellStyle = ans.isCorrect
                    ? 'border-[#58c88c]/55 bg-[#58c88c]/16 text-[#7fe0af]'
                    : 'border-[#ff7878]/55 bg-[#ff7878]/14 text-[#ff9b9b]';
                } else if (hasAnswer) {
                  cellStyle = 'border-[#e0a458]/45 bg-[#e0a458]/10 text-[#f0c48a]';
                }
                if (isCurrent) {
                  cellStyle += ' border-[#e0a458] ring-2 ring-[#e0a458]/35';
                }

                return (
                  <button
                    key={q.id}
                    onClick={() => setCurrentIndex(idx)}
                    title={`${q.paperCode} Q${q.questionNumber}${q.subPart ?? ''} (${q.marks}m)`}
                    className={`relative flex flex-col items-center justify-center rounded-lg border font-mono text-xs font-semibold tabular-nums leading-tight transition-colors ${
                      q.type === 'structured' ? 'h-10' : 'h-9'
                    } ${cellStyle}`}
                  >
                    <span>{idx + 1}</span>
                    {q.type === 'structured' && (
                      <span className="text-[9px] opacity-70">{q.marks}m</span>
                    )}
                    {isFlagged && (
                      <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-[#e0a458]" />
                    )}
                  </button>
                );
              })}
            </div>
          )}

          <div className="mt-4 flex items-center justify-between border-t border-white/[0.06] pt-3 font-mono text-xs text-[#8a8a8f] tabular-nums">
            <span>{questions.length} 题</span>
            <span>{questions.reduce((a, b) => a + b.marks, 0)} 分</span>
          </div>
        </aside>
      </div>

      {pdfPreview && (
        <div
          className="fixed inset-0 z-50 flex flex-col bg-black/90 p-3 backdrop-blur-xs sm:p-6"
          onClick={() => setPdfPreview(null)}
        >
          <div
            className="mx-auto flex h-full w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-white/15 bg-[#18181A]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 border-b border-white/10 px-4 py-3">
              <div className="truncate font-mono text-xs font-semibold text-[#F8F7F4]">
                {pdfPreview.title} · {pdfPreview.fileName}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <a
                  href={`/api/papers/download-file?file=${encodeURIComponent(pdfPreview.fileName)}`}
                  download={pdfPreview.fileName}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-[#141416] px-3 py-1.5 text-xs font-medium text-[#F8F7F4]/85 hover:border-[#E0A458] hover:text-[#E0A458]"
                >
                  <Download className="h-3.5 w-3.5" />
                  下载 PDF
                </a>
                <button
                  type="button"
                  onClick={() => setPdfPreview(null)}
                  className="inline-flex items-center gap-1 rounded-lg bg-[#E0A458] px-3 py-1.5 text-xs font-semibold text-[#111113]"
                >
                  <X className="h-3.5 w-3.5" />
                  关闭
                </button>
              </div>
            </div>
            <iframe
              src={`/api/papers/download-file?file=${encodeURIComponent(pdfPreview.fileName)}&inline=1`}
              title={pdfPreview.title}
              className="h-full w-full bg-white"
            />
          </div>
        </div>
      )}
      <DataBookletDrawer isOpen={bookletOpen} onClose={() => setBookletOpen(false)} />

      <HandwritingBoardModal
        isOpen={handwritingOpen}
        title={`${currentQ.paperCode} Q${currentQ.questionNumber}${currentQ.subPart ?? ''}`}
        questionImages={currentQ.clippedImageUrls}
        questionImageId={currentQ.clippedImageId}
        questionText={currentQ.promptEn}
        questionZh={showChinese ? currentQ.promptZh : undefined}
        initialStrokes={currentAns.boardStrokes}
        onClose={() => setHandwritingOpen(false)}
        onSave={({ dataUrl, strokes }) => {
          if (!currentQ) return;
          updateAnswer(currentQ.id, {
            photoDataUrl: dataUrl,
            boardStrokes: strokes,
          });
        }}
      />

      <AiModelConfigModal
        mode="modal"
        isOpen={aiConfigModalOpen}
        authToken={authToken}
        onClose={() => setAiConfigModalOpen(false)}
        onConfigSaved={() => setWebAiVersion((v) => v + 1)}
      />

      {reportModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          onClick={() => setReportModalOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-white/10 bg-[#1a1a1d] p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#f5f4f0]">
                反馈题目问题 · {currentTitle.title}
              </h3>
              <button
                type="button"
                onClick={() => setReportModalOpen(false)}
                className="rounded-lg p-1 text-[#8a8a8f] hover:text-[#f5f4f0]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              {['截图缺失/模糊', '题干与小问错位', 'MS 答案有误', '翻译表述不清'].map((r) => {
                const active = reportReasons.includes(r);
                return (
                  <button
                    key={r}
                    type="button"
                    onClick={() =>
                      setReportReasons((prev) =>
                        active ? prev.filter((x) => x !== r) : [...prev, r]
                      )
                    }
                    className={`rounded-full border px-3 py-1 text-xs transition-colors ${
                      active
                        ? 'border-[#e0a458] bg-[#e0a458] font-semibold text-[#1a1208]'
                        : 'border-white/10 bg-[#232327] text-[#c9c9d0]'
                    }`}
                  >
                    {r}
                  </button>
                );
              })}
            </div>
            <textarea
              rows={3}
              value={reportDetail}
              onChange={(e) => setReportDetail(e.target.value)}
              placeholder="可选：一句话说明哪里不对（如有）"
              className="w-full rounded-xl border border-white/14 bg-[#101012] p-3 text-xs text-[#f8f7f4] outline-none focus:border-[#e0a458]"
            />
            {reportMsg && <p className="text-xs text-[#f0c48a]">{reportMsg}</p>}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReportModalOpen(false)}
                className="rounded-xl border border-white/10 bg-[#232327] px-4 py-1.5 text-xs text-[#c9c9d0]"
              >
                取消
              </button>
              <button
                type="button"
                disabled={reportSubmitting}
                onClick={handleSubmitQuestionReport}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs mp-btn-primary"
              >
                {reportSubmitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                提交反馈
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
