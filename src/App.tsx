import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  BarChart3,
  BookOpen,
  DownloadCloud,
  FlaskConical,
  LayoutDashboard,
  Layers,
  LogIn,
  Menu,
  Play,
  RotateCcw,
  Share2,
  Sparkles,
  UserCheck,
  X,
} from 'lucide-react';
import type {
  ActiveQuizSession,
  AppView,
  AuthUser,
  DownloadedPaper,
  MockExamResult,
  Question,
  QuestionStat,
  RevisionPlan,
  RevisionTask,
  SessionSnapshot,
} from './types/chemistry.ts';
import { BUILTIN_QUESTIONS, normalizeQuestionClassification } from './data/questionBank.ts';
import { getChapterById, getModuleById, resolveModuleForChapters } from './data/syllabus.ts';
import {
  computeChapterErrorSummaries,
  computeModuleErrorSummaries,
  getHighFrequencyMistakeQuestions,
  recordQuestionAttempt,
} from './utils/analytics.ts';
import {
  MOCK_PRESETS,
  buildPresetMockPaper,
  sortChapterQuestionsByDifficulty,
} from './utils/mockPaperBuilder.ts';
import {
  filterChapterQuestions,
  type AssignmentPayload,
  type ChapterPracticeFilter,
  type ChapterResumeMap,
} from './utils/studyTools.ts';
import { buildBooklets } from './utils/booklets.ts';
import { OverviewView } from './components/OverviewView.tsx';
import { PaperDownloaderView } from './components/PaperDownloaderView.tsx';
import { ChapterModuleView } from './components/ChapterModuleView.tsx';
import { MockExamSetupView } from './components/MockExamSetupView.tsx';
import { SelfSelectView } from './components/SelfSelectView.tsx';
import { AnalyticsAndPlanView } from './components/AnalyticsAndPlanView.tsx';
import { ClipboardCheck, GraduationCap } from 'lucide-react';
import { QuizWorkspace } from './components/QuizWorkspace.tsx';
import { AccountResetModal, type SyncProgressData } from './components/AccountResetModal.tsx';
import { AssignmentModal } from './components/AssignmentModal.tsx';
import { HomeworkCenterView } from './components/HomeworkCenterView.tsx';
import { TeacherWorkspaceView } from './components/TeacherWorkspaceView.tsx';
import { AiModelConfigModal } from './components/AiModelConfigModal.tsx';
import {
  hasTextModel,
  hasVisionModel,
  loadWebAiConfig,
  type WebAiConfig,
} from './utils/webAiConfig.ts';

const STORAGE_KEYS = {
  customQuestions: 'chem9701_custom_questions_v1',
  downloadedPapers: 'chem9701_downloaded_papers_v1',
  statsMap: 'chem9701_question_stats_v1',
  mockHistory: 'chem9701_mock_history_v1',
  revisionPlan: 'chem9701_revision_plan_v1',
  targetExamDate: 'chem9701_target_date_v1',
  authToken: 'chem9701_auth_token_v1',
  sessionSnapshot: 'chem9701_latest_snapshot_v1',
  chapterResume: 'chem9701_chapter_resume_v1',
};

function loadJsonStorage<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function deepClone<T>(val: T): T {
  return JSON.parse(JSON.stringify(val)) as T;
}

export default function App() {
  const [activeView, setActiveView] = useState<AppView>('overview');
  const [focusMockModules, setFocusMockModules] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [customQuestions, setCustomQuestions] = useState<Question[]>(() =>
    loadJsonStorage<Question[]>(STORAGE_KEYS.customQuestions, [])
  );
  const [downloadedPapers, setDownloadedPapers] = useState<DownloadedPaper[]>(() =>
    loadJsonStorage<DownloadedPaper[]>(STORAGE_KEYS.downloadedPapers, [])
  );
  const [statsMap, setStatsMap] = useState<Record<string, QuestionStat>>(() =>
    loadJsonStorage<Record<string, QuestionStat>>(STORAGE_KEYS.statsMap, {})
  );
  const [mockHistory, setMockHistory] = useState<MockExamResult[]>(() =>
    loadJsonStorage<MockExamResult[]>(STORAGE_KEYS.mockHistory, [])
  );
  const [revisionPlan, setRevisionPlan] = useState<RevisionPlan | null>(() =>
    loadJsonStorage<RevisionPlan | null>(STORAGE_KEYS.revisionPlan, null)
  );
  const [targetExamDate, setTargetExamDate] = useState<string>(() =>
    loadJsonStorage<string>(STORAGE_KEYS.targetExamDate, '2027-05-15')
  );

  const [authToken, setAuthToken] = useState<string | null>(() =>
    localStorage.getItem(STORAGE_KEYS.authToken)
  );
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);
  const [sessionSnapshot, setSessionSnapshot] = useState<SessionSnapshot | null>(() =>
    loadJsonStorage<SessionSnapshot | null>(STORAGE_KEYS.sessionSnapshot, null)
  );
  const [chapterResumeMap, setChapterResumeMap] = useState<ChapterResumeMap>(() =>
    loadJsonStorage<ChapterResumeMap>(STORAGE_KEYS.chapterResume, {})
  );

  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const [accountModalTab, setAccountModalTab] = useState<'wechat' | 'reset'>('reset');
  const [assignmentModalOpen, setAssignmentModalOpen] = useState(false);
  const [aiConfigModalOpen, setAiConfigModalOpen] = useState(false);
  const [webAiCfg, setWebAiCfg] = useState<WebAiConfig>(() => loadWebAiConfig());
  const [activeQuiz, setActiveQuiz] = useState<ActiveQuizSession | null>(null);
  const skipNextSyncRef = useRef(false);
  const aiConfigured = hasTextModel(webAiCfg) || hasVisionModel(webAiCfg);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.customQuestions, JSON.stringify(customQuestions));
  }, [customQuestions]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.downloadedPapers, JSON.stringify(downloadedPapers));
  }, [downloadedPapers]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.statsMap, JSON.stringify(statsMap));
  }, [statsMap]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.mockHistory, JSON.stringify(mockHistory));
  }, [mockHistory]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.revisionPlan, JSON.stringify(revisionPlan));
  }, [revisionPlan]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.targetExamDate, JSON.stringify(targetExamDate));
  }, [targetExamDate]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.sessionSnapshot, JSON.stringify(sessionSnapshot));
  }, [sessionSnapshot]);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.chapterResume, JSON.stringify(chapterResumeMap));
  }, [chapterResumeMap]);

  // Hydrate authenticated user & progress on initial mount
  useEffect(() => {
    if (!authToken) {
      setCurrentUser(null);
      return;
    }
    let cancelled = false;
    fetch('/api/auth/me', {
      headers: { Authorization: `Bearer ${authToken}` },
    })
      .then(async (res) => {
        if (!res.ok) throw new Error('SESSION_EXPIRED');
        return (await res.json()) as { user: AuthUser; progress: SyncProgressData };
      })
      .then((data) => {
        if (cancelled) return;
        skipNextSyncRef.current = true;
        setCurrentUser(data.user);
        setStatsMap(data.progress.statsMap ?? {});
        setMockHistory(data.progress.mockHistory ?? []);
        setRevisionPlan(data.progress.revisionPlan ?? null);
        if (data.progress.targetExamDate) {
          setTargetExamDate(data.progress.targetExamDate);
        }
      })
      .catch(() => {
        if (cancelled) return;
        localStorage.removeItem(STORAGE_KEYS.authToken);
        setAuthToken(null);
        setCurrentUser(null);
      });
    return () => {
      cancelled = true;
    };
  }, [authToken]);

  // Debounced server progress sync when signed in
  useEffect(() => {
    if (!authToken || !currentUser) return;
    if (skipNextSyncRef.current) {
      skipNextSyncRef.current = false;
      return;
    }
    const timer = window.setTimeout(() => {
      fetch('/api/user/progress', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          statsMap,
          mockHistory,
          revisionPlan,
          targetExamDate,
        }),
      }).catch(() => {});
    }, 500);
    return () => window.clearTimeout(timer);
  }, [authToken, currentUser, statsMap, mockHistory, revisionPlan, targetExamDate]);

  const allQuestions = useMemo(
    () => [...customQuestions, ...BUILTIN_QUESTIONS],
    [customQuestions]
  );

  const chapterSummaries = useMemo(
    () => computeChapterErrorSummaries(allQuestions, statsMap),
    [allQuestions, statsMap]
  );

  const moduleSummaries = useMemo(
    () => computeModuleErrorSummaries(allQuestions, statsMap),
    [allQuestions, statsMap]
  );

  function startQuizSession(sessionConfig: ActiveQuizSession) {
    setSessionSnapshot({
      sessionId: sessionConfig.id,
      sessionTitle: sessionConfig.title,
      startedAt: new Date().toISOString(),
      recordedAttemptsCount: 0,
      preStatsMap: deepClone(statsMap),
      preMockHistory: deepClone(mockHistory),
    });
    setActiveQuiz(sessionConfig);
  }

  function handleRecordAttempt(questionId: string, isCorrect: boolean, userAnswer: string) {
    setStatsMap((prev) => recordQuestionAttempt(prev, questionId, isCorrect, userAnswer));
    setSessionSnapshot((prev) =>
      prev ? { ...prev, recordedAttemptsCount: prev.recordedAttemptsCount + 1 } : prev
    );
  }

  function handleMockCompleted(result: MockExamResult) {
    setMockHistory((prev) => [result, ...prev]);
  }

  function handleMockUpdated(
    updatedResult: MockExamResult,
    gradedItems: Array<{ questionId: string; isCorrect: boolean; userAnswer: string }>
  ) {
    setMockHistory((prev) =>
      prev.map((m) => (m.id === updatedResult.id ? updatedResult : m))
    );
    // Re-derive stats cleanly from pre-session snapshot so self-scoring never double-counts attempts
    if (sessionSnapshot && activeQuiz && sessionSnapshot.sessionId === activeQuiz.id) {
      let nextStats = deepClone(sessionSnapshot.preStatsMap);
      for (const item of gradedItems) {
        nextStats = recordQuestionAttempt(
          nextStats,
          item.questionId,
          item.isCorrect,
          item.userAnswer
        );
      }
      setStatsMap(nextStats);
    }
  }

  function handleRollbackLatestSession() {
    if (!sessionSnapshot) return;
    setStatsMap(deepClone(sessionSnapshot.preStatsMap));
    setMockHistory(deepClone(sessionSnapshot.preMockHistory));
    setSessionSnapshot((prev) => (prev ? { ...prev, recordedAttemptsCount: 0 } : null));
  }

  function handleStartChapterQuiz(
    chapterId: number,
    options?: { filter?: ChapterPracticeFilter; resume?: boolean }
  ) {
    const ch = getChapterById(chapterId);
    const list = options?.filter
      ? filterChapterQuestions(allQuestions, chapterId, options.filter, statsMap)
      : sortChapterQuestionsByDifficulty(
          allQuestions.filter((q) => q.chapters.length === 1 && q.chapters[0] === chapterId)
        );
    if (list.length === 0) return;

    const resumeIdx =
      options?.resume && !options?.filter
        ? Math.min(chapterResumeMap[chapterId]?.lastIndex ?? 0, list.length - 1)
        : 0;

    startQuizSession({
      id: `quiz-ch-${chapterId}-${Date.now()}`,
      title: `${ch?.code ?? `Ch ${chapterId}`} · ${ch?.titleEn ?? ''}`,
      subtitle: options?.filter ? `已筛选 ${list.length} 题` : '单章阶梯练习',
      mode: 'practice',
      questions: list,
      initialQuestionIndex: resumeIdx,
      chapterIdForResume: options?.filter ? undefined : chapterId,
    });
  }

  function handleStartDueMistakesQuiz(questionIds: string[]) {
    const idSet = new Set(questionIds);
    const list = allQuestions.filter((q) => idSet.has(q.id));
    if (list.length === 0) return;
    startQuizSession({
      id: `quiz-ebbinghaus-${Date.now()}`,
      title: '艾宾浩斯今日回炉错题',
      subtitle: `1 / 3 / 7 天遗忘曲线回炉 · 连续答对 2 次自动清零 · 共 ${list.length} 题`,
      mode: 'practice',
      questions: list,
    });
  }

  function handleLaunchAssignment(payload: AssignmentPayload) {
    if (payload.kind === 'chapter' && payload.chapterId) {
      const ch = getChapterById(payload.chapterId);
      const list = payload.filter
        ? filterChapterQuestions(allQuestions, payload.chapterId, payload.filter, statsMap)
        : sortChapterQuestionsByDifficulty(
            allQuestions.filter(
              (q) => q.chapters.length === 1 && q.chapters[0] === payload.chapterId
            )
          );
      if (list.length === 0) return;
      startQuizSession({
        id: `assign-ch-${Date.now()}`,
        title: payload.title,
        subtitle:
          payload.teacherNote ??
          `作业任务 · ${ch?.code ?? `Ch ${payload.chapterId}`} (${list.length} 题)`,
        mode: 'practice',
        questions: list,
      });
      return;
    }

    if (payload.kind === 'mock-preset' && payload.presetId) {
      const preset = MOCK_PRESETS.find((p) => p.id === payload.presetId) ?? MOCK_PRESETS[0];
      const built = buildPresetMockPaper(preset, allQuestions, { yearRange: 'all' });
      startQuizSession({
        id: `assign-mock-${Date.now()}`,
        title: payload.title,
        subtitle:
          payload.teacherNote ??
          `${preset.titleZh} · ${built.mcqCount} 选 + ${built.structuredCount} 简答小问 (${built.totalMarks} 分)`,
        mode: 'mock',
        paperModeLabel: preset.paperMode,
        questions: built.questions,
        durationSeconds: preset.durationMinutes * 60,
      });
      return;
    }

    if (payload.kind === 'question-ids' && payload.questionIds?.length) {
      const byId = new Map(allQuestions.map((q) => [q.id, q]));
      const list = payload.questionIds
        .map((id) => byId.get(id))
        .filter((q): q is Question => Boolean(q));
      if (list.length === 0) return;
      startQuizSession({
        id: `assign-custom-${Date.now()}`,
        title: payload.title,
        subtitle: payload.teacherNote ?? `指定真题专练 · 共 ${list.length} 题`,
        mode: 'practice',
        questions: list,
      });
    }
  }

  function handleStartModuleQuiz(moduleId: string, timedMock = false, bookletId?: string) {
    const mod = getModuleById(moduleId);
    const list = allQuestions.filter(
      (q) => q.chapters.length >= 2 && q.moduleId === moduleId
    );
    if (list.length === 0) return;

    if (timedMock) {
      const pool = [...list];
      for (let i = pool.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [pool[i], pool[j]] = [pool[j], pool[i]];
      }
      const chosen = pool.slice(0, Math.min(12, pool.length));
      const durationSeconds = Math.max(
        600,
        chosen.reduce((acc, q) => acc + (q.type === 'mcq' ? 110 : q.marks * 95), 0)
      );
      startQuizSession({
        id: `mock-mod-${moduleId}-${Date.now()}`,
        title: `${mod?.code ?? ''} · ${mod?.titleZh ?? ''}`,
        subtitle: `${mod?.titleEn ?? ''} · 跨章模块限时模考 (随机抽 ${chosen.length} 题)`,
        mode: 'mock',
        paperModeLabel: 'Cross-Chapter Synthesis',
        questions: chosen,
        durationSeconds,
      });
      return;
    }

    // 题册模式：按题册 id 取该册题目
    if (bookletId) {
      const booklet = buildBooklets(moduleId, list).find((b) => b.id === bookletId);
      if (!booklet) return;
      const byId = new Map(list.map((q) => [q.id, q]));
      const chosen = booklet.questionIds
        .map((id) => byId.get(id))
        .filter((q): q is Question => Boolean(q));
      startQuizSession({
        id: `quiz-booklet-${bookletId}-${Date.now()}`,
        title: `${mod?.code ?? ''} · ${mod?.titleZh ?? ''}`,
        subtitle: `${booklet.title} · ${booklet.count} 题 · ${booklet.totalMarks} 分 · 跨章综合专项练习`,
        mode: 'practice',
        questions: chosen,
      });
      return;
    }

    startQuizSession({
      id: `quiz-mod-${moduleId}-${Date.now()}`,
      title: `${mod?.code ?? ''} · ${mod?.titleZh ?? ''}`,
      subtitle: `${mod?.titleEn ?? ''} · 跨章综合专项练习 (≥2 章节)`,
      mode: 'practice',
      questions: list,
    });
  }

  function handleStartMistakesQuiz() {
    const mistakeEntries = getHighFrequencyMistakeQuestions(allQuestions, statsMap);
    const list = mistakeEntries.map((m) => m.question);
    startQuizSession({
      id: `quiz-mistakes-${Date.now()}`,
      title: '高频错题靶向重练',
      subtitle: `按错题次数从高到低排序 · 共 ${list.length} 题`,
      mode: 'practice',
      questions: list,
    });
  }

  function handleStartSelfSelectBooklet(questions: Question[], title: string, subtitle: string) {
    if (!questions.length) return;
    startQuizSession({
      id: `quiz-selfselect-${Date.now()}`,
      title,
      subtitle,
      mode: 'practice',
      questions,
    });
  }

  function handleStartQuickMock() {
    const preset = MOCK_PRESETS[0]; // AS 小模考 (10 选择 + ~15 分简答小问)
    const built = buildPresetMockPaper(preset, allQuestions, {
      yearRange: 'all',
    });
    startQuizSession({
      id: `mock-quick-${Date.now()}`,
      title: `${preset.titleZh} · 快速诊断`,
      subtitle: `${built.mcqCount} 道选择 + ${built.structuredCount} 道简答小问 (${built.structuredMarks} 分) · 总计 ${built.totalMarks} 分`,
      mode: 'mock',
      paperModeLabel: preset.paperMode,
      questions: built.questions,
      durationSeconds: preset.durationMinutes * 60,
    });
  }

  function handleStartTaskQuiz(task: RevisionTask) {
    if (task.focusType === 'mock') {
      handleStartQuickMock();
      return;
    }
    if (task.focusType === 'mistakes') {
      const mistakes = getHighFrequencyMistakeQuestions(allQuestions, statsMap);
      if (mistakes.length > 0) {
        handleStartMistakesQuiz();
        return;
      }
    }
    if (task.focusType === 'module' && task.targetModuleId) {
      handleStartModuleQuiz(task.targetModuleId);
      return;
    }
    if (task.targetChapterIds.length === 1) {
      const single = sortChapterQuestionsByDifficulty(
        allQuestions.filter(
          (q) => q.chapters.length === 1 && q.chapters[0] === task.targetChapterIds[0]
        )
      );
      if (single.length > 0) {
        startQuizSession({
          id: `quiz-task-${task.id}-${Date.now()}`,
          title: task.titleZh,
          subtitle: `Day ${task.dayIndex} · ${task.estimatedMinutes} 分钟`,
          mode: 'practice',
          questions: single,
        });
        return;
      }
    }
    if (task.targetChapterIds.length >= 2) {
      const modId = resolveModuleForChapters(task.targetChapterIds);
      const list = allQuestions.filter(
        (q) =>
          q.chapters.length >= 2 &&
          (modId ? q.moduleId === modId : q.chapters.some((c) => task.targetChapterIds.includes(c)))
      );
      if (list.length > 0) {
        startQuizSession({
          id: `quiz-task-${task.id}-${Date.now()}`,
          title: task.titleZh,
          subtitle: `Day ${task.dayIndex} 跨章复习任务 · ${task.estimatedMinutes} 分钟`,
          mode: 'practice',
          questions: list,
        });
        return;
      }
    }
    handleStartQuickMock();
  }

  function handleToggleRevisionTask(taskId: string) {
    setRevisionPlan((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        tasks: prev.tasks.map((t) =>
          t.id === taskId ? { ...t, completed: !t.completed } : t
        ),
      };
    });
  }

  const navItems: Array<{ id: AppView; label: string; icon: React.ReactNode }> = [
    { id: 'overview', label: '总览', icon: <LayoutDashboard className="h-4 w-4" /> },
    { id: 'practice', label: '章节练习', icon: <BookOpen className="h-4 w-4" /> },
    { id: 'selfselect', label: '章节自选', icon: <Layers className="h-4 w-4" /> },
    { id: 'mock', label: '模考与跨章', icon: <Award className="h-4 w-4" /> },
    { id: 'homework', label: '作业', icon: <ClipboardCheck className="h-4 w-4" /> },
    { id: 'teacher', label: '教师端', icon: <GraduationCap className="h-4 w-4" /> },
    { id: 'analytics', label: '错题复习', icon: <BarChart3 className="h-4 w-4" /> },
    { id: 'papers', label: '真题下载', icon: <DownloadCloud className="h-4 w-4" /> },
  ];

  const currentNavLabel = navItems.find((n) => n.id === activeView)?.label ?? '工作台';

  return (
    <div className="min-h-screen bg-[#101012] text-[#f5f4f0] lg:flex">
      {/* Desktop Left Sidebar (272px) */}
      <aside className="hidden w-[272px] shrink-0 flex-col justify-between border-r border-white/[0.06] bg-[#121215] lg:flex">
        <div>
          <div className="flex h-16 items-center gap-2.5 border-b border-white/[0.06] px-6">
            <FlaskConical className="h-5 w-5 text-[#e0a458]" />
            <span className="font-mono text-base font-bold tracking-tight text-[#f5f4f0] whitespace-nowrap">
              9701Easytest
            </span>
          </div>

          <nav className="space-y-1 p-4" aria-label="主导航">
            {navItems.map((item) => {
              const active = !activeQuiz && activeView === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => {
                    setActiveQuiz(null);
                    setFocusMockModules(false);
                    setActiveView(item.id);
                  }}
                  className={`flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-left text-sm font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-[#e0a458] text-[#1a1208] font-semibold'
                      : 'text-[#a8a8ae] hover:bg-white/[0.04] hover:text-[#f5f4f0]'
                  }`}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="space-y-3 border-t border-white/[0.06] p-4 text-xs text-[#8a8a8f]">
          <div className="space-y-2">
            <button
              onClick={() => {
                setAccountModalTab('wechat');
                setAccountModalOpen(true);
              }}
              className="flex w-full items-center justify-between rounded-xl border border-white/[0.06] bg-[#17171a] px-3 py-2 text-left text-xs font-medium text-[#f5f4f0]/90 transition-colors hover:border-[#e0a458]/50 hover:text-[#f0c48a]"
            >
              <span className="inline-flex items-center gap-1.5 truncate">
                {currentUser ? (
                  <UserCheck className="h-3.5 w-3.5 shrink-0 text-[#e0a458]" />
                ) : (
                  <LogIn className="h-3.5 w-3.5 shrink-0" />
                )}
                <span className="truncate">
                  {currentUser ? `${currentUser.displayName}` : '微信登录'}
                </span>
              </span>
              <span className="font-mono text-[11px] text-[#7f7f88] shrink-0">
                {currentUser ? '已登录' : '未登录'}
              </span>
            </button>
            <button
              onClick={() => setAiConfigModalOpen(true)}
              className="flex w-full items-center justify-between rounded-xl border border-white/[0.06] bg-[#17171a] px-3 py-2 text-left text-xs font-medium text-[#f5f4f0]/90 transition-colors hover:border-[#e0a458]/50 hover:text-[#f0c48a]"
            >
              <span className="inline-flex items-center gap-1.5 truncate">
                <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#e0a458]" />
                <span className="truncate">模型配置 / 同步小程序</span>
              </span>
              <span
                className={`font-mono text-[11px] shrink-0 ${
                  aiConfigured ? 'text-[#7fe0af]' : 'text-[#7f7f88]'
                }`}
              >
                {aiConfigured ? '已配置' : '未配置'}
              </span>
            </button>
            <button
              onClick={() => {
                setAccountModalTab('reset');
                setAccountModalOpen(true);
              }}
              className="flex w-full items-center gap-1.5 rounded-xl border border-white/[0.06] bg-[#17171a] px-3 py-2 text-left text-xs font-medium text-[#a8a8ae] transition-colors hover:border-[#ff7878]/50 hover:text-[#ff9b9b]"
            >
              <RotateCcw className="h-3.5 w-3.5 shrink-0" />
              <span>重置 / 回退练习记录</span>
            </button>
          </div>

          <div className="flex items-center justify-between border-t border-white/[0.06] pt-3 font-mono text-[11px] text-[#7f7f88] tabular-nums">
            <span>CAIE 9701</span>
            <span>2018–2026</span>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Header */}
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-2 border-b border-white/[0.06] bg-[#101012]/95 px-3 backdrop-blur-xs sm:h-16 sm:gap-4 sm:px-8">
          <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-3">
            <button
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="shrink-0 rounded-xl border border-white/10 bg-[#17171a] p-2 text-[#c9c9cf] hover:text-[#e0a458] lg:hidden"
              aria-label="切换导航菜单"
            >
              {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
            <div className="flex min-w-0 items-center gap-2 text-sm text-[#8a8a8f]">
              <span className="hidden font-mono text-xs font-bold tracking-tight text-[#f5f4f0] whitespace-nowrap sm:inline">
                9701Easytest
              </span>
              <span className="hidden sm:inline" aria-hidden="true">/</span>
              <span className="truncate font-semibold text-[#f5f4f0]">
                {activeQuiz ? activeQuiz.title : currentNavLabel}
              </span>
            </div>
          </div>

          {!activeQuiz && (
            <div className="flex shrink-0 items-center gap-1.5 sm:gap-2.5">
              <button
                onClick={() => setAiConfigModalOpen(true)}
                className="inline-flex shrink-0 items-center gap-1 rounded-full border border-white/10 bg-[#17171a] px-2.5 py-1.5 text-xs font-medium text-[#c9c9cf] transition-colors hover:border-[#e0a458]/50 hover:text-[#f0c48a] whitespace-nowrap lg:hidden"
              >
                <Sparkles className="h-3.5 w-3.5 text-[#e0a458]" />
                模型配置
              </button>
              <button
                onClick={() => setAssignmentModalOpen(true)}
                className="hidden shrink-0 items-center gap-1.5 px-3 py-1.5 text-xs font-medium transition-colors hover:bg-[#e0a458]/20 whitespace-nowrap sm:inline-flex mp-pill"
              >
                <Share2 className="h-3.5 w-3.5 text-[#e0a458]" />
                作业码
              </button>
              <button
                onClick={() => {
                  setAccountModalTab('wechat');
                  setAccountModalOpen(true);
                }}
                className="inline-flex shrink-0 items-center gap-1 rounded-full border border-white/10 bg-[#17171a] px-2.5 py-1.5 text-xs font-medium text-[#f5f4f0]/90 transition-colors hover:border-[#e0a458]/50 hover:text-[#f0c48a] whitespace-nowrap sm:gap-1.5 sm:px-3"
              >
                {currentUser ? (
                  <UserCheck className="h-3.5 w-3.5 shrink-0 text-[#e0a458]" />
                ) : (
                  <LogIn className="h-3.5 w-3.5 shrink-0" />
                )}
                <span className="max-w-[72px] truncate sm:max-w-[120px]">
                  {currentUser ? currentUser.displayName : '微信登录'}
                </span>
              </button>
              <button
                onClick={handleStartQuickMock}
                className="hidden shrink-0 items-center gap-1.5 px-3.5 py-1.5 text-xs whitespace-nowrap sm:inline-flex mp-btn-primary"
              >
                <Play className="h-3.5 w-3.5" />
                AS 小模考
              </button>
            </div>
          )}
        </header>

        {/* Mobile Drawer Nav */}
        {mobileMenuOpen && (
          <div className="border-b border-white/[0.06] bg-[#121215] p-3 lg:hidden">
            <nav className="grid grid-cols-2 gap-1.5" aria-label="移动端主导航">
              {navItems.map((item) => {
                const active = !activeQuiz && activeView === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => {
                      setActiveQuiz(null);
                      setFocusMockModules(false);
                      setActiveView(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`flex items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-medium whitespace-nowrap ${
                      active
                        ? 'bg-[#e0a458] text-[#1a1208] font-semibold'
                        : 'bg-[#17171a] text-[#a8a8ae]'
                    }`}
                  >
                    {item.icon}
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="mt-2.5 grid grid-cols-2 gap-1.5 border-t border-white/[0.06] pt-2.5">
              <button
                onClick={() => {
                  setMobileMenuOpen(false);
                  setAssignmentModalOpen(true);
                }}
                className="flex items-center justify-center gap-1.5 rounded-xl border border-white/[0.08] bg-[#17171a] px-3 py-2 text-xs font-medium text-[#f0c48a]"
              >
                <Share2 className="h-3.5 w-3.5 text-[#e0a458]" />
                <span>作业码</span>
              </button>
              <button
                onClick={() => {
                  setMobileMenuOpen(false);
                  setAccountModalTab('reset');
                  setAccountModalOpen(true);
                }}
                className="flex items-center justify-center gap-1.5 rounded-xl border border-white/[0.08] bg-[#17171a] px-3 py-2 text-xs font-medium text-[#a8a8ae]"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>重置记录</span>
              </button>
              <button
                onClick={() => {
                  setMobileMenuOpen(false);
                  setAiConfigModalOpen(true);
                }}
                className="col-span-2 flex items-center justify-between rounded-xl border border-white/[0.08] bg-[#17171a] px-3 py-2 text-xs font-medium text-[#f5f4f0]/85"
              >
                <span className="inline-flex items-center gap-2">
                  <Sparkles className="h-3.5 w-3.5 text-[#e0a458]" />
                  <span>模型配置 / 同步小程序</span>
                </span>
                <span className={`font-mono text-[11px] ${aiConfigured ? 'text-[#7fe0af]' : 'text-[#7f7f88]'}`}>
                  {aiConfigured ? '已配置' : '未配置'}
                </span>
              </button>
            </div>
          </div>
        )}

        {/* Viewport Body */}
        <main className={`mx-auto w-full max-w-6xl flex-1 px-4 py-5 sm:px-8 sm:py-8 ${!activeQuiz ? 'pb-24 lg:pb-8' : ''}`}>
          {activeQuiz ? (
            <QuizWorkspace
              session={activeQuiz}
              authToken={authToken}
              onRequireLogin={() => {
                setAccountModalTab('wechat');
                setAccountModalOpen(true);
              }}
              sessionAttemptCount={
                sessionSnapshot?.sessionId === activeQuiz.id
                  ? sessionSnapshot.recordedAttemptsCount
                  : 0
              }
              onExit={() => setActiveQuiz(null)}
              onRecordAttempt={handleRecordAttempt}
              onMockCompleted={handleMockCompleted}
              onMockUpdated={handleMockUpdated}
              onQuestionIndexChange={(idx, qId) => {
                if (activeQuiz.chapterIdForResume) {
                  const chId = activeQuiz.chapterIdForResume;
                  setChapterResumeMap((prev) => ({
                    ...prev,
                    [chId]: {
                      lastIndex: idx,
                      lastQuestionId: qId,
                      totalQuestions: activeQuiz.questions.length,
                      updatedAt: new Date().toISOString(),
                    },
                  }));
                }
              }}
              onRollbackCurrentSession={handleRollbackLatestSession}
            />
          ) : activeView === 'overview' ? (
            <OverviewView
              questions={allQuestions}
              statsMap={statsMap}
              chapterSummaries={chapterSummaries}
              mockHistory={mockHistory}
              targetExamDate={targetExamDate}
              downloadedPaperCount={downloadedPapers.length}
              onNavigate={setActiveView}
              onStartChapterQuiz={(chId) => handleStartChapterQuiz(chId)}
              onOpenModulesPage={() => {
                setFocusMockModules(true);
                setActiveView('mock');
              }}
              onStartMistakesQuiz={handleStartMistakesQuiz}
              onStartQuickMock={handleStartQuickMock}
            />
          ) : activeView === 'papers' ? (
            <PaperDownloaderView />
          ) : activeView === 'practice' ? (
            <ChapterModuleView
              questions={allQuestions}
              statsMap={statsMap}
              chapterSummaries={chapterSummaries}
              chapterResumeMap={chapterResumeMap}
              onStartChapterQuiz={handleStartChapterQuiz}
              onGoToMockExam={() => {
                setFocusMockModules(true);
                setActiveView('mock');
              }}
            />
          ) : activeView === 'selfselect' ? (
            <SelfSelectView
              questions={allQuestions}
              onStartBooklet={handleStartSelfSelectBooklet}
            />
          ) : activeView === 'mock' ? (
            <MockExamSetupView
              questions={allQuestions}
              moduleSummaries={moduleSummaries}
              statsMap={statsMap}
              mockHistory={mockHistory}
              focusCrossChapter={focusMockModules}
              onStartMock={(config) =>
                startQuizSession({
                  id: `mock-${Date.now()}`,
                  title: config.title,
                  subtitle: config.subtitle ?? 'CAIE 9701 限时模拟测评',
                  mode: 'mock',
                  paperModeLabel: config.paperModeLabel,
                  questions: config.questions,
                  durationSeconds: config.durationSeconds,
                  realPaperFiles: config.realPaperFiles,
                })
              }
              onStartModuleQuiz={handleStartModuleQuiz}
            />
          ) : activeView === 'homework' ? (
            <HomeworkCenterView
              authToken={authToken}
              onRequireLogin={() => {
                setAccountModalTab('wechat');
                setAccountModalOpen(true);
              }}
              onStartHomeworkSession={(session) => setActiveQuiz(session)}
              onLaunchOfflineAssignment={handleLaunchAssignment}
            />
          ) : activeView === 'teacher' ? (
            <TeacherWorkspaceView
              authToken={authToken}
              onRequireLogin={() => {
                setAccountModalTab('wechat');
                setAccountModalOpen(true);
              }}
            />
          ) : (
            <AnalyticsAndPlanView
              questions={allQuestions}
              statsMap={statsMap}
              chapterSummaries={chapterSummaries}
              moduleSummaries={moduleSummaries}
              revisionPlan={revisionPlan}
              targetExamDate={targetExamDate}
              onChangeTargetDate={setTargetExamDate}
              onPlanGenerated={setRevisionPlan}
              onToggleTask={handleToggleRevisionTask}
              onStartMistakesQuiz={handleStartMistakesQuiz}
              onStartDueMistakesQuiz={handleStartDueMistakesQuiz}
              onOpenAssignmentModal={() => setAssignmentModalOpen(true)}
              onStartTaskQuiz={handleStartTaskQuiz}
            />
          )}
        </main>

        {/* Mobile Bottom Tab Bar matching miniprogram/app.json tabBar */}
        {!activeQuiz && (
          <nav
            className="fixed inset-x-0 bottom-0 z-30 flex items-center justify-around border-t border-white/[0.06] bg-[#121215]/95 px-2 py-1.5 backdrop-blur-xs lg:hidden"
            aria-label="移动端底部导航"
          >
            {(
              [
                { id: 'overview', label: '首页', icon: <LayoutDashboard className="h-4 w-4" /> },
                { id: 'practice', label: '练习', icon: <BookOpen className="h-4 w-4" /> },
                { id: 'mock', label: '模考', icon: <Award className="h-4 w-4" /> },
                { id: 'analytics', label: '错题', icon: <BarChart3 className="h-4 w-4" /> },
                { id: 'homework', label: '作业', icon: <ClipboardCheck className="h-4 w-4" /> },
              ] as Array<{ id: AppView; label: string; icon: React.ReactNode }>
            ).map((tab) => {
              const active = activeView === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setActiveQuiz(null);
                    setFocusMockModules(false);
                    setActiveView(tab.id);
                    setMobileMenuOpen(false);
                  }}
                  className={`flex flex-1 flex-col items-center gap-0.5 py-1 text-[11px] font-medium transition-colors ${
                    active ? 'text-[#e0a458]' : 'text-[#7f7f88] hover:text-[#f5f4f0]'
                  }`}
                >
                  {tab.icon}
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </nav>
        )}
      </div>

      <AccountResetModal
        isOpen={accountModalOpen}
        initialTab={accountModalTab}
        onClose={() => setAccountModalOpen(false)}
        authToken={authToken}
        currentUser={currentUser}
        latestSnapshot={sessionSnapshot}
        totalRecordedAttempts={Object.values(statsMap).reduce((s, x) => s + x.attempts, 0)}
        totalMockHistory={mockHistory.length}
        currentProgressPayload={{
          statsMap,
          mockHistory,
          revisionPlan,
          targetExamDate,
        }}
        onAuthSuccess={(token, user, progress) => {
          localStorage.setItem(STORAGE_KEYS.authToken, token);
          skipNextSyncRef.current = true;
          setAuthToken(token);
          setCurrentUser(user);
          setStatsMap(progress.statsMap ?? {});
          setMockHistory(progress.mockHistory ?? []);
          setRevisionPlan(progress.revisionPlan ?? null);
          if (progress.targetExamDate) setTargetExamDate(progress.targetExamDate);
        }}
        onUserUpdated={(user) => setCurrentUser(user)}
        onLogout={() => {
          localStorage.removeItem(STORAGE_KEYS.authToken);
          setAuthToken(null);
          setCurrentUser(null);
        }}
        onRollbackLastSession={handleRollbackLatestSession}
        onFullResetConfirmed={(clearedProgress) => {
          skipNextSyncRef.current = true;
          setStatsMap(clearedProgress.statsMap ?? {});
          setMockHistory(clearedProgress.mockHistory ?? []);
          setRevisionPlan(clearedProgress.revisionPlan ?? null);
          setSessionSnapshot(null);
        }}
      />
      <AssignmentModal
        isOpen={assignmentModalOpen}
        onClose={() => setAssignmentModalOpen(false)}
        questions={allQuestions}
        statsMap={statsMap}
        onLaunchAssignment={handleLaunchAssignment}
        onStartHomeworkSession={(session) => setActiveQuiz(session)}
      />
      <AiModelConfigModal
        isOpen={aiConfigModalOpen}
        onClose={() => setAiConfigModalOpen(false)}
        authToken={authToken}
        onConfigSaved={(next) => setWebAiCfg(next)}
      />
    </div>
  );
}
