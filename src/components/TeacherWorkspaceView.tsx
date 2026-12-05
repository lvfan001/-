import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Bot,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  Eye,
  FilePlus2,
  Image as ImageIcon,
  KeyRound,
  LayoutList,
  Loader2,
  RefreshCw,
  Sliders,
  Sparkles,
  Trash2,
  Users,
} from 'lucide-react';
import { CHAPTERS } from '../data/syllabus.ts';
import {
  hasTextModel,
  hasVisionModel,
  loadWebAiConfig,
  type WebAiConfig,
} from '../utils/webAiConfig.ts';
import { AiModelConfigModal } from './AiModelConfigModal.tsx';
import { ChemText } from './ChemVisuals.tsx';
import { formatQuestionTitle } from '../utils/paper.ts';

interface TeacherWorkspaceViewProps {
  authToken: string | null;
  onRequireLogin: () => void;
}

type TeacherTab = 'grade' | 'board' | 'publish' | 'students' | 'models' | 'reports';

interface RoleInfo {
  loggedIn: boolean;
  isTeacher: boolean;
  teacherName: string;
  studentName: string;
  defaultInviteHint?: string;
}

interface ClassroomClass {
  _id: string;
  name: string;
  kind: 'group' | '1v1';
  createdAt: number;
}

interface AssignmentRow {
  _id: string;
  shortCode: string;
  classId: string;
  className: string;
  title: string;
  teacherNote: string;
  kind: string;
  questionCount: number;
  antiCheat: boolean;
  durationSeconds: number;
  createdAt: number;
  submissionCount: number;
  avgPercentage: number;
  reviewedCount: number;
}

interface SubmissionQueueItem {
  _id: string;
  assignmentId: string;
  assignmentTitle: string;
  shortCode: string;
  classId: string;
  className: string;
  studentId: string;
  studentName: string;
  displayName: string;
  earnedMarks: number;
  totalMarks: number;
  percentage: number;
  estimatedGrade: string;
  mcqCorrect: number;
  mcqTotal: number;
  structuredCount: number;
  structuredScored: number;
  usedSeconds: number;
  submittedAt: number;
  teacherReviewed: boolean;
  reviewedAt: number;
  teacherComment: string;
}

interface SubmissionDetailAnswer {
  id: string;
  type: 'mcq' | 'structured';
  marks: number;
  choice?: string;
  text?: string;
  photoUrl?: string;
  correct?: boolean | null;
  awardedMarks?: number | null;
  teacherScore?: number;
  teacherNote?: string;
  aiFeedback?: string;
  aiMatched?: string[];
  aiMissed?: string[];
  aiModel?: string;
  aiUsedImage?: boolean;
  paperCode?: string;
  questionNumber?: number;
  subPart?: string;
  promptEn?: string;
  promptZh?: string;
  clippedImageUrls?: string[];
  msImageUrls?: string[];
  correctOption?: string | null;
  markSchemePoints?: string[];
  modelAnswer?: string;
  explanationEn?: string;
}

interface SubmissionDetail extends SubmissionQueueItem {
  answers: SubmissionDetailAnswer[];
}

interface BoardData {
  assignment: AssignmentRow;
  summary: {
    submittedCount: number;
    avgPercentage: number;
    avgSeconds: number;
  };
  topWrong: Array<{
    id: string;
    wrongCount: number;
    wrongRate: number;
    paperCode: string;
    questionNumber: number;
    subPart: string;
    type: string;
  }>;
  submissions: Array<{
    _id: string;
    studentId: string;
    displayName: string;
    earnedMarks: number;
    totalMarks: number;
    percentage: number;
    estimatedGrade: string;
    usedSeconds: number;
    tooFast: boolean;
    submittedAt: number;
    teacherReviewed: boolean;
    teacherComment: string;
  }>;
}

interface StudentRow {
  studentId: string;
  studentName: string;
  alias: string;
  displayName: string;
  bound?: boolean;
  submissionCount: number;
  avgPercentage: number;
  lastSubmittedAt: number;
  recentSubmissions: Array<{
    submissionId: string;
    assignmentTitle: string;
    earnedMarks: number;
    totalMarks: number;
    percentage: number;
    estimatedGrade: string;
    submittedAt: number;
    teacherReviewed: boolean;
  }>;
}

interface StudentSearchCandidate {
  studentId: string;
  username: string;
  displayName: string;
  wechatBound: boolean;
  added: boolean;
}

interface ReportItem {
  questionId: string;
  paperCode: string;
  questionNumber: number;
  subPart: string;
  type: string;
  clippedImageUrls: string[];
  msImageUrls: string[];
  count: number;
  reasons: string[];
  latestDetail: string;
  latestNote: string;
  status: 'open' | 'resolved' | 'ignored';
  openCount: number;
  lastReportAt: number;
}

interface AiQuestionResult {
  awardedMarks: number;
  feedbackZh: string;
  matchedPoints: string[];
  missedPoints: string[];
  model?: string;
  usedImage?: boolean;
}

function formatDateTime(ts: number): string {
  if (!ts) return '—';
  const d = new Date(ts);
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${m}-${day} ${hh}:${mm}`;
}

export function TeacherWorkspaceView({
  authToken,
  onRequireLogin,
}: TeacherWorkspaceViewProps) {
  const [roleInfo, setRoleInfo] = useState<RoleInfo | null>(null);
  const [loadingRole, setLoadingRole] = useState(false);
  const [inviteCode, setInviteCode] = useState('');
  const [teacherNameInput, setTeacherNameInput] = useState('');
  const [activating, setActivating] = useState(false);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [tab, setTab] = useState<TeacherTab>('grade');
  const [classes, setClasses] = useState<ClassroomClass[]>([]);
  const [assignments, setAssignments] = useState<AssignmentRow[]>([]);
  const [submissions, setSubmissions] = useState<SubmissionQueueItem[]>([]);
  const [pendingCount, setPendingCount] = useState(0);
  const [reviewedCount, setReviewedCount] = useState(0);
  const [gradeStatus, setGradeStatus] = useState<'pending' | 'reviewed' | 'all'>('pending');
  const [gradeClassId, setGradeClassId] = useState('');
  const [loadingQueue, setLoadingQueue] = useState(false);

  // Active grading detail
  const [activeSub, setActiveSub] = useState<SubmissionDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [reviewScores, setReviewScores] = useState<Record<string, number>>({});
  const [reviewComments, setReviewComments] = useState<Record<string, string>>({});
  const [teacherComment, setTeacherComment] = useState('');
  const [expandedRefIds, setExpandedRefIds] = useState<Record<string, boolean>>({});
  const [aiResults, setAiResults] = useState<Record<string, AiQuestionResult>>({});
  const [aiRunningIds, setAiRunningIds] = useState<Record<string, boolean>>({});
  const [aiBatchLoading, setAiBatchLoading] = useState(false);
  const [savingReview, setSavingReview] = useState(false);
  const [zoomPhotoUrl, setZoomPhotoUrl] = useState<string | null>(null);

  // Web AI model config state
  const [webAi, setWebAi] = useState<WebAiConfig>(() => loadWebAiConfig());
  const [aiConfigModalOpen, setAiConfigModalOpen] = useState(false);

  // Board tab
  const [boardClassId, setBoardClassId] = useState('');
  const [activeBoard, setActiveBoard] = useState<BoardData | null>(null);
  const [loadingBoard, setLoadingBoard] = useState(false);

  // Publish tab
  const [pubTitle, setPubTitle] = useState('');
  const [pubNote, setPubNote] = useState('');
  const [pubClassId, setPubClassId] = useState('');
  const [pubKind, setPubKind] = useState<'chapter' | 'mock-preset'>('chapter');
  const [pubChapterId, setPubChapterId] = useState<number>(1);
  const [pubDifficulty, setPubDifficulty] = useState('all');
  const [pubQType, setPubQType] = useState('all');
  const [pubLimit, setPubLimit] = useState(12);
  const [pubPresetId, setPubPresetId] = useState('as-mini');
  const [pubMinutes, setPubMinutes] = useState(30);
  const [pubAntiCheat, setPubAntiCheat] = useState(true);
  const [publishing, setPublishing] = useState(false);
  const [publishedAssignment, setPublishedAssignment] = useState<AssignmentRow | null>(null);

  // Students / classes tab
  const [newClassName, setNewClassName] = useState('');
  const [newClassKind, setNewClassKind] = useState<'group' | '1v1'>('group');
  const [students, setStudents] = useState<StudentRow[]>([]);
  const [aliasDrafts, setAliasDrafts] = useState<Record<string, string>>({});
  const [studentSearchQuery, setStudentSearchQuery] = useState('');
  const [studentCandidates, setStudentCandidates] = useState<StudentSearchCandidate[]>([]);
  const [searchingStudents, setSearchingStudents] = useState(false);

  // Reports tab
  const [reports, setReports] = useState<ReportItem[]>([]);
  const [reportOpenCount, setReportOpenCount] = useState(0);
  const [reportFilter, setReportFilter] = useState<'open' | 'all'>('open');

  const authHeaders = useCallback((): HeadersInit => {
    return authToken ? { Authorization: `Bearer ${authToken}` } : {};
  }, [authToken]);

  const fetchRole = useCallback(async () => {
    setLoadingRole(true);
    try {
      const resp = await fetch('/api/classroom/role', {
        headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
      });
      const data = (await resp.json()) as RoleInfo;
      setRoleInfo(data);
    } catch {
      setRoleInfo(null);
    } finally {
      setLoadingRole(false);
    }
  }, [authToken]);

  const loadClassesAndAssignments = useCallback(async () => {
    if (!authToken) return;
    try {
      const [clsResp, asgResp] = await Promise.all([
        fetch('/api/classroom/classes', { headers: authHeaders() }),
        fetch(
          `/api/classroom/assignments${boardClassId ? `?classId=${encodeURIComponent(boardClassId)}` : ''}`,
          { headers: authHeaders() }
        ),
      ]);
      if (clsResp.ok) {
        const clsData = await clsResp.json();
        setClasses(clsData.items ?? []);
      }
      if (asgResp.ok) {
        const asgData = await asgResp.json();
        setAssignments(asgData.items ?? []);
      }
    } catch {
      // ignore transient network error
    }
  }, [authToken, authHeaders, boardClassId]);

  const loadSubmissionsQueue = useCallback(async () => {
    if (!authToken) return;
    setLoadingQueue(true);
    try {
      const params = new URLSearchParams({ status: gradeStatus });
      if (gradeClassId) params.set('classId', gradeClassId);
      const resp = await fetch(`/api/classroom/submissions?${params.toString()}`, {
        headers: authHeaders(),
      });
      if (!resp.ok) return;
      const data = await resp.json();
      setSubmissions(data.items ?? []);
      setPendingCount(data.pendingCount ?? 0);
      setReviewedCount(data.reviewedCount ?? 0);
    } finally {
      setLoadingQueue(false);
    }
  }, [authToken, authHeaders, gradeStatus, gradeClassId]);

  const loadStudents = useCallback(async () => {
    if (!authToken) return;
    const resp = await fetch('/api/classroom/students', { headers: authHeaders() });
    if (!resp.ok) return;
    const data = await resp.json();
    const list = (data.items ?? []) as StudentRow[];
    setStudents(list);
    const nextDrafts: Record<string, string> = {};
    for (const s of list) nextDrafts[s.studentId] = s.alias || '';
    setAliasDrafts(nextDrafts);
  }, [authToken, authHeaders]);

  const loadReports = useCallback(async () => {
    if (!authToken) return;
    const resp = await fetch(`/api/classroom/reports?status=${reportFilter}`, {
      headers: authHeaders(),
    });
    if (!resp.ok) return;
    const data = await resp.json();
    setReports(data.items ?? []);
    setReportOpenCount(data.openCount ?? 0);
  }, [authToken, authHeaders, reportFilter]);

  useEffect(() => {
    fetchRole();
  }, [fetchRole]);

  useEffect(() => {
    if (!roleInfo?.isTeacher) return;
    loadClassesAndAssignments();
    loadSubmissionsQueue();
    loadReports();
  }, [roleInfo?.isTeacher, loadClassesAndAssignments, loadSubmissionsQueue, loadReports]);

  useEffect(() => {
    if (roleInfo?.isTeacher && tab === 'students') {
      loadStudents();
    }
  }, [roleInfo?.isTeacher, tab, loadStudents]);

  async function handleActivateTeacher(e: React.FormEvent) {
    e.preventDefault();
    if (!authToken) {
      onRequireLogin();
      return;
    }
    setBanner(null);
    setActivating(true);
    try {
      const resp = await fetch('/api/classroom/teacher/activate', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...authHeaders(),
        },
        body: JSON.stringify({
          code: inviteCode.trim(),
          teacherName: teacherNameInput.trim(),
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setBanner({ type: 'err', text: data.error || '激活失败' });
        return;
      }
      setBanner({ type: 'ok', text: `已激活教师工作台：${data.teacherName}` });
      await fetchRole();
    } finally {
      setActivating(false);
    }
  }

  async function openSubmissionDetail(submissionId: string) {
    setLoadingDetail(true);
    setBanner(null);
    try {
      const resp = await fetch(`/api/classroom/submissions/${encodeURIComponent(submissionId)}`, {
        headers: authHeaders(),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setBanner({ type: 'err', text: data.error || '无法读取作业详情' });
        return;
      }
      const sub = data.submission as SubmissionDetail;
      const initScores: Record<string, number> = {};
      const initNotes: Record<string, string> = {};
      const initAi: Record<string, AiQuestionResult> = {};
      for (const a of sub.answers) {
        if (a.type === 'structured') {
          const eff =
            typeof a.teacherScore === 'number'
              ? a.teacherScore
              : typeof a.awardedMarks === 'number'
                ? a.awardedMarks
                : 0;
          initScores[a.id] = eff;
        }
        if (a.teacherNote) initNotes[a.id] = a.teacherNote;
        if (a.aiFeedback) {
          initAi[a.id] = {
            awardedMarks:
              typeof a.awardedMarks === 'number' ? a.awardedMarks : initScores[a.id] ?? 0,
            feedbackZh: a.aiFeedback,
            matchedPoints: a.aiMatched ?? [],
            missedPoints: a.aiMissed ?? [],
            model: a.aiModel,
            usedImage: a.aiUsedImage,
          };
        }
      }
      setActiveSub(sub);
      setReviewScores(initScores);
      setReviewComments(initNotes);
      setTeacherComment(sub.teacherComment || '');
      setAiResults(initAi);
      setExpandedRefIds({});
    } finally {
      setLoadingDetail(false);
    }
  }

  async function runAiGrade(questionIds?: string[]) {
    if (!activeSub || !authToken) return;
    setBanner(null);
    const cfg = loadWebAiConfig();
    const isBatch = !questionIds || questionIds.length === 0;
    if (isBatch) {
      setAiBatchLoading(true);
    } else {
      const next: Record<string, boolean> = {};
      for (const id of questionIds) next[id] = true;
      setAiRunningIds((prev) => ({ ...prev, ...next }));
    }

    try {
      const resp = await fetch(
        `/api/classroom/submissions/${encodeURIComponent(activeSub._id)}/ai-grade`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...authHeaders(),
          },
          body: JSON.stringify({
            questionIds,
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
        }
      );
      const data = (await resp.json()) as {
        error?: string;
        results?: Record<string, AiQuestionResult>;
        errors?: Array<{ questionId: string; error: string }>;
      };
      if (!resp.ok) {
        setBanner({ type: 'err', text: data.error || 'AI 批改调用失败' });
        return;
      }

      const incoming = data.results ?? {};
      const errList = data.errors ?? [];
      setAiResults((prev) => ({ ...prev, ...incoming }));
      setReviewScores((prev) => {
        const next = { ...prev };
        for (const [qid, res] of Object.entries(incoming)) {
          next[qid] = res.awardedMarks;
        }
        return next;
      });
      const okCount = Object.keys(incoming).length;
      if (errList.length > 0) {
        setBanner({
          type: okCount > 0 ? 'ok' : 'err',
          text: `AI 完成 ${okCount} 题，${errList.length} 题未成功：${errList[0].error}`,
        });
      } else {
        setBanner({
          type: 'ok',
          text: `AI 批改完成（${okCount} 道简答题已生成分数与逐条批注，请核对后保存）。`,
        });
      }
    } finally {
      if (isBatch) {
        setAiBatchLoading(false);
      } else if (questionIds) {
        setAiRunningIds((prev) => {
          const next = { ...prev };
          for (const id of questionIds) delete next[id];
          return next;
        });
      }
    }
  }

  async function handleSaveReview(moveToNext: boolean) {
    if (!activeSub || !authToken) return;
    setSavingReview(true);
    setBanner(null);
    try {
      const resp = await fetch(
        `/api/classroom/submissions/${encodeURIComponent(activeSub._id)}/review`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...authHeaders(),
          },
          body: JSON.stringify({
            scores: reviewScores,
            itemComments: reviewComments,
            teacherComment: teacherComment.trim(),
            aiResults,
          }),
        }
      );
      const data = await resp.json();
      if (!resp.ok) {
        setBanner({ type: 'err', text: data.error || '保存批改失败' });
        return;
      }

      const currentId = activeSub._id;
      await loadSubmissionsQueue();
      if (moveToNext) {
        const params = new URLSearchParams({ status: 'pending' });
        if (gradeClassId) params.set('classId', gradeClassId);
        const qResp = await fetch(`/api/classroom/submissions?${params.toString()}`, {
          headers: authHeaders(),
        });
        const qData = qResp.ok ? await qResp.json() : { items: [] };
        const nextPending = ((qData.items ?? []) as SubmissionQueueItem[]).find(
          (item) => item._id !== currentId
        );
        if (nextPending) {
          await openSubmissionDetail(nextPending._id);
          setBanner({
            type: 'ok',
            text: `上一份已保存（${data.earnedMarks}/${data.totalMarks}），已自动切换下一份待批作业。`,
          });
          return;
        }
        setActiveSub(null);
        setBanner({ type: 'ok', text: '全部待批作业已批改完成！' });
        return;
      }

      await openSubmissionDetail(currentId);
      setBanner({
        type: 'ok',
        text: `批改已保存：总分 ${data.earnedMarks}/${data.totalMarks}（${data.percentage}% · ${data.estimatedGrade}）`,
      });
    } finally {
      setSavingReview(false);
    }
  }

  async function handleOpenBoard(assignmentId: string) {
    setLoadingBoard(true);
    setBanner(null);
    try {
      const resp = await fetch(
        `/api/classroom/assignments/${encodeURIComponent(assignmentId)}/board`,
        { headers: authHeaders() }
      );
      const data = await resp.json();
      if (!resp.ok) {
        setBanner({ type: 'err', text: data.error || '加载看板失败' });
        return;
      }
      setActiveBoard(data as BoardData);
    } finally {
      setLoadingBoard(false);
    }
  }

  async function handlePublishAssignment(e: React.FormEvent) {
    e.preventDefault();
    setPublishing(true);
    setBanner(null);
    setPublishedAssignment(null);
    try {
      const resp = await fetch('/api/classroom/assignments', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...authHeaders(),
        },
        body: JSON.stringify({
          title: pubTitle.trim() || undefined,
          teacherNote: pubNote.trim(),
          classId: pubClassId,
          kind: pubKind,
          chapterId: pubChapterId,
          presetId: pubPresetId,
          filter: {
            difficulty: pubDifficulty,
            qType: pubQType,
            limit: pubLimit,
          },
          durationSeconds: Math.max(0, pubMinutes) * 60,
          antiCheat: pubAntiCheat,
        }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        setBanner({ type: 'err', text: data.error || '发布失败' });
        return;
      }
      setPublishedAssignment(data.assignment as AssignmentRow);
      setBanner({
        type: 'ok',
        text: `作业已发布！分享码：${data.assignment.shortCode}`,
      });
      await loadClassesAndAssignments();
    } finally {
      setPublishing(false);
    }
  }

  async function handleCreateClass(e: React.FormEvent) {
    e.preventDefault();
    if (!newClassName.trim()) return;
    const resp = await fetch('/api/classroom/classes', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...authHeaders(),
      },
      body: JSON.stringify({ name: newClassName.trim(), kind: newClassKind }),
    });
    const data = await resp.json();
    if (!resp.ok) {
      setBanner({ type: 'err', text: data.error || '创建失败' });
      return;
    }
    setNewClassName('');
    setBanner({ type: 'ok', text: `已创建：${data.item.name}` });
    await loadClassesAndAssignments();
  }

  async function handleDeleteClass(classId: string) {
    const resp = await fetch(`/api/classroom/classes/${encodeURIComponent(classId)}`, {
      method: 'DELETE',
      headers: authHeaders(),
    });
    if (resp.ok) {
      await loadClassesAndAssignments();
    }
  }

  async function handleSaveAlias(studentId: string) {
    const resp = await fetch(`/api/classroom/students/${encodeURIComponent(studentId)}/alias`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        ...authHeaders(),
      },
      body: JSON.stringify({ alias: aliasDrafts[studentId] || '' }),
    });
    if (resp.ok) {
      setBanner({ type: 'ok', text: '学生备注已更新' });
      await loadStudents();
    }
  }

  async function handleSearchStudents(e?: React.FormEvent) {
    e?.preventDefault();
    if (!authToken) return;
    setSearchingStudents(true);
    try {
      const q = studentSearchQuery.trim();
      const resp = await fetch(
        `/api/classroom/students/search${q ? `?keyword=${encodeURIComponent(q)}` : ''}`,
        { headers: authHeaders() }
      );
      if (resp.ok) {
        const data = await resp.json();
        setStudentCandidates((data.items ?? []) as StudentSearchCandidate[]);
      }
    } finally {
      setSearchingStudents(false);
    }
  }

  async function handleAddStudent(studentId: string) {
    if (!authToken) return;
    const resp = await fetch('/api/classroom/students/add', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...authHeaders(),
      },
      body: JSON.stringify({ studentId }),
    });
    const data = await resp.json();
    if (!resp.ok) {
      setBanner({ type: 'err', text: data.error || '添加学生失败' });
      return;
    }
    setBanner({
      type: 'ok',
      text: `已添加学生「${data.studentName}」，其网页端登录即可直接使用你的 AI 批改服务`,
    });
    setStudentCandidates((prev) =>
      prev.map((c) => (c.studentId === studentId ? { ...c, added: true } : c))
    );
    await loadStudents();
  }

  async function handleRemoveStudent(studentId: string) {
    if (!authToken) return;
    const resp = await fetch(`/api/classroom/students/${encodeURIComponent(studentId)}`, {
      method: 'DELETE',
      headers: authHeaders(),
    });
    if (resp.ok) {
      setBanner({ type: 'ok', text: '已移除学生绑定' });
      setStudentCandidates((prev) =>
        prev.map((c) => (c.studentId === studentId ? { ...c, added: false } : c))
      );
      await loadStudents();
    }
  }

  async function handleResolveReport(questionId: string, status: 'resolved' | 'ignored') {
    const resp = await fetch('/api/classroom/reports/resolve', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...authHeaders(),
      },
      body: JSON.stringify({ questionId, status }),
    });
    if (resp.ok) {
      await loadReports();
      setBanner({ type: 'ok', text: status === 'resolved' ? '已标记为已修复' : '已忽略该反馈' });
    }
  }

  if (loadingRole && !roleInfo) {
    return (
      <div className="flex items-center justify-center py-20 text-sm text-[#F8F7F4]/60">
        <Loader2 className="mr-2 h-4 w-4 animate-spin text-[#E0A458]" />
        正在校验教师工作台权限...
      </div>
    );
  }

  if (!authToken || !roleInfo?.loggedIn) {
    return (
      <div className="mp-card mx-auto max-w-2xl p-8 text-center">
        <KeyRound className="mx-auto h-10 w-10 text-[#e0a458]" />
        <h2 className="mt-4 text-xl font-bold text-[#f5f4f0]">教师工作台</h2>
        <div className="mt-4 flex flex-wrap items-center justify-center gap-2 text-xs">
          <span className="rounded-lg border border-[#e0a458]/40 bg-[#e0a458]/12 px-3 py-1 font-medium text-[#f0c48a]">
            1 登录账号
          </span>
          <span className="text-[#5c5c64]">→</span>
          <span className="rounded-lg border border-white/[0.08] bg-[#141416] px-3 py-1 text-[#c9c9cf]">
            2 邀请码激活
          </span>
          <span className="text-[#5c5c64]">→</span>
          <span className="rounded-lg border border-white/[0.08] bg-[#141416] px-3 py-1 text-[#c9c9cf]">
            3 批改工作台
          </span>
        </div>
        <button
          type="button"
          onClick={onRequireLogin}
          className="mt-6 px-5 py-2.5 text-sm mp-btn-primary"
        >
          立即登录 / 注册
        </button>
      </div>
    );
  }

  if (!roleInfo.isTeacher) {
    return (
      <div className="mp-card mx-auto max-w-xl p-7 sm:p-8">
        <div className="flex items-center gap-3">
          <div className="rounded-xl bg-[#e0a458]/15 p-2.5 text-[#e0a458]">
            <KeyRound className="h-6 w-6" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-[#f5f4f0]">激活教师工作台</h2>
            <div className="mt-1 flex items-center gap-1.5 text-[11px] text-[#8a8a92]">
              <span className="text-[#7fe0af]">✓ 1 已登录</span>
              <span className="text-[#5c5c64]">→</span>
              <span className="text-[#f0c48a]">2 邀请码</span>
              <span className="text-[#5c5c64]">→</span>
              <span>3 工作台</span>
            </div>
          </div>
        </div>

        {banner && (
          <div
            className={`mt-4 rounded-xl border px-3.5 py-2.5 text-xs ${
              banner.type === 'ok'
                ? 'border-[#58c88c]/40 bg-[#58c88c]/10 text-[#7fe0af]'
                : 'border-[#ff7878]/40 bg-[#ff7878]/10 text-[#ff9b9b]'
            }`}
          >
            {banner.text}
          </div>
        )}

        <form onSubmit={handleActivateTeacher} className="mt-5 space-y-4">
          <div>
            <label className="text-xs font-medium text-[#a8a8ae]">教师称呼（学生端可见）</label>
            <input
              type="text"
              value={teacherNameInput}
              onChange={(e) => setTeacherNameInput(e.target.value)}
              placeholder="例如：刘老师 / Mr. Liu"
              className="mt-1.5 w-full rounded-xl border border-white/14 bg-[#141416] px-3.5 py-2.5 text-sm text-[#f8f7f4] outline-none focus:border-[#e0a458]"
            />
          </div>
          <div>
            <label className="text-xs font-medium text-[#a8a8ae]">教师邀请码</label>
            <input
              type="text"
              value={inviteCode}
              onChange={(e) => setInviteCode(e.target.value)}
              placeholder="向管理员获取教师邀请码"
              className="mt-1.5 w-full rounded-xl border border-white/14 bg-[#141416] px-3.5 py-2.5 text-sm text-[#f8f7f4] outline-none focus:border-[#e0a458]"
            />
            {roleInfo.defaultInviteHint && (
              <p className="mt-1.5 text-[11px] text-[#f0c48a]">
                本地调试默认邀请码：<code>{roleInfo.defaultInviteHint}</code>
              </p>
            )}
          </div>
          <button
            type="submit"
            disabled={activating || !inviteCode.trim()}
            className="inline-flex w-full items-center justify-center gap-2 px-4 py-2.5 text-sm mp-btn-primary"
          >
            {activating && <Loader2 className="h-4 w-4 animate-spin" />}
            立即激活教师端
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header & Tabs */}
      <div className="mp-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-medium text-[#e0a458]">
              已认证教师：{roleInfo.teacherName}
            </p>
            <h1 className="mt-0.5 text-xl font-bold text-[#f5f4f0]">教师工作台</h1>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setAiConfigModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium hover:bg-[#e0a458]/20 mp-pill"
            >
              <Sliders className="h-3.5 w-3.5" />
              {hasTextModel(webAi) || hasVisionModel(webAi) ? '已配置 AI 模型' : '配置 AI 模型'}
            </button>
            <button
              type="button"
              onClick={() => {
                loadClassesAndAssignments();
                loadSubmissionsQueue();
                loadReports();
              }}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-[#141416] px-3 py-1.5 text-xs text-[#c9c9cf] hover:border-white/25"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              刷新
            </button>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          {(
            [
              {
                id: 'grade',
                label: `批改 (${pendingCount})`,
                icon: <ClipboardCheck className="h-3.5 w-3.5" />,
              },
              {
                id: 'board',
                label: `已发作业 (${assignments.length})`,
                icon: <LayoutList className="h-3.5 w-3.5" />,
              },
              {
                id: 'publish',
                label: '布置',
                icon: <FilePlus2 className="h-3.5 w-3.5" />,
              },
              {
                id: 'students',
                label: '班级 / 学生',
                icon: <Users className="h-3.5 w-3.5" />,
              },
              {
                id: 'models',
                label: 'AI 模型',
                icon: <Bot className="h-3.5 w-3.5" />,
              },
              {
                id: 'reports',
                label: `错图反馈 (${reportOpenCount})`,
                icon: <AlertTriangle className="h-3.5 w-3.5" />,
              },
            ] as Array<{ id: TeacherTab; label: string; icon: React.ReactNode }>
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setTab(item.id);
                if (item.id !== 'grade') setActiveSub(null);
                if (item.id !== 'board') setActiveBoard(null);
              }}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-medium transition ${
                tab === item.id
                  ? 'bg-[#e0a458] font-bold text-[#1a1208]'
                  : 'border border-white/[0.08] bg-[#1a1a1d] text-[#a8a8ae] hover:border-white/20 hover:text-[#f5f4f0]'
              }`}
            >
              {item.icon}
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {banner && (
        <div
          className={`rounded-xl border px-4 py-2.5 text-xs ${
            banner.type === 'ok'
              ? 'border-[#58c88c]/40 bg-[#58c88c]/10 text-[#7fe0af]'
              : 'border-[#ff7878]/40 bg-[#ff7878]/10 text-[#ff9b9b]'
          }`}
        >
          {banner.text}
        </div>
      )}

      {/* TAB 1: GRADING QUEUE & DETAIL */}
      {tab === 'grade' && !activeSub && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-[#18181B] p-4">
            <div className="flex flex-wrap gap-2">
              {(
                [
                  { id: 'pending', label: `待批改 (${pendingCount})` },
                  { id: 'reviewed', label: `已批改 (${reviewedCount})` },
                  { id: 'all', label: '全部提交' },
                ] as const
              ).map((st) => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => setGradeStatus(st.id)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-medium ${
                    gradeStatus === st.id
                      ? 'bg-[#E0A458]/20 text-[#E0A458] ring-1 ring-[#E0A458]/50'
                      : 'bg-[#141416] text-[#F8F7F4]/65 hover:text-[#F8F7F4]'
                  }`}
                >
                  {st.label}
                </button>
              ))}
            </div>
            <select
              value={gradeClassId}
              onChange={(e) => setGradeClassId(e.target.value)}
              className="rounded-lg border border-white/10 bg-[#141416] px-3 py-1.5 text-xs text-[#F8F7F4] outline-none"
            >
              <option value="">全部班级 / 1v1</option>
              {classes.map((c) => (
                <option key={c._id} value={c._id}>
                  {c.name} ({c.kind === '1v1' ? '1v1' : '班级'})
                </option>
              ))}
            </select>
          </div>

          {loadingQueue ? (
            <div className="flex items-center justify-center py-12 text-xs text-[#F8F7F4]/60">
              <Loader2 className="mr-2 h-4 w-4 animate-spin text-[#E0A458]" />
              加载批改队列...
            </div>
          ) : submissions.length === 0 ? (
            <div className="rounded-2xl border border-white/10 bg-[#18181B] p-10 text-center text-sm text-[#F8F7F4]/55">
              当前筛选下暂无学生作业提交。请在「布置作业」生成短码发给学生后，学生提交的作答与手写照片会出现在这里。
            </div>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {submissions.map((sub) => (
                <button
                  key={sub._id}
                  type="button"
                  onClick={() => openSubmissionDetail(sub._id)}
                  className="mp-card flex flex-col justify-between p-4 text-left transition hover:border-[#e0a458]/55"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-[#f5f4f0]">{sub.displayName}</span>
                        {sub.className && (
                          <span className="rounded-full bg-white/[0.08] px-2 py-0.5 text-[11px] text-[#c9c9cf]">
                            {sub.className}
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-xs text-[#a8a8ae]">
                        {sub.assignmentTitle} ·{' '}
                        <code className="text-[#e0a458]">{sub.shortCode}</code>
                      </p>
                    </div>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                        sub.teacherReviewed
                          ? 'bg-[#58c88c]/16 text-[#7fe0af]'
                          : 'bg-[#ff7878]/16 text-[#ff9b9b]'
                      }`}
                    >
                      {sub.teacherReviewed ? '已批改' : '待批改'}
                    </span>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-2.5 text-xs text-[#8a8a8f]">
                    <span>
                      得分 <strong className="text-[#e0a458]">{sub.earnedMarks}/{sub.totalMarks}</strong> ({sub.percentage}% ·{' '}
                      {sub.estimatedGrade})
                    </span>
                    <span>
                      简答 {sub.structuredScored}/{sub.structuredCount} ·{' '}
                      {formatDateTime(sub.submittedAt)}
                    </span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 1 DETAIL: ACTIVE SUBMISSION GRADING */}
      {tab === 'grade' && (loadingDetail || activeSub) && (
        <div className="space-y-4">
          {loadingDetail && !activeSub ? (
            <div className="flex items-center justify-center py-12 text-xs text-[#F8F7F4]/60">
              <Loader2 className="mr-2 h-4 w-4 animate-spin text-[#E0A458]" />
              正在加载作答明细...
            </div>
          ) : (
            activeSub && (
              <>
                <div className="rounded-2xl border border-white/10 bg-[#18181B] p-5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => setActiveSub(null)}
                        className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-[#141416] px-2.5 py-1.5 text-xs text-[#F8F7F4]/80 hover:border-white/25"
                      >
                        <ArrowLeft className="h-3.5 w-3.5" />
                        返回队列
                      </button>
                      <div>
                        <h2 className="text-base font-bold text-[#F8F7F4]">
                          {activeSub.displayName} · {activeSub.assignmentTitle}
                        </h2>
                        <p className="text-xs text-[#F8F7F4]/60">
                          当前总分 {activeSub.earnedMarks}/{activeSub.totalMarks}（
                          {activeSub.percentage}% · Grade {activeSub.estimatedGrade}） · 提交于{' '}
                          {formatDateTime(activeSub.submittedAt)}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setAiConfigModalOpen(true)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-[#141416] px-3 py-2 text-xs text-[#F8F7F4]/85 hover:border-[#E0A458]"
                      >
                        <Sliders className="h-3.5 w-3.5 text-[#E0A458]" />
                        {hasTextModel(webAi) ? webAi.text.model : '配置语言模型'}
                        {hasVisionModel(webAi) ? ` + ${webAi.vision.model}` : ''}
                      </button>
                      <button
                        type="button"
                        disabled={aiBatchLoading}
                        onClick={() => runAiGrade()}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[#E0A458] px-3.5 py-2 text-xs font-semibold text-[#141416] hover:bg-[#e6b36f] disabled:opacity-50"
                      >
                        {aiBatchLoading ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <Sparkles className="h-3.5 w-3.5" />
                        )}
                        一键 AI 批改全部简答
                      </button>
                    </div>
                  </div>
                  <p className="mt-2.5 text-[11px] text-[#F8F7F4]/55">
                    提示：无手写图的简答题使用语言模型；包含手写/拍照草稿的题目自动调用导入的视觉模型批改。老师可对 AI 给分微调或直接手动打分与逐题批注。
                  </p>
                </div>

                <div className="space-y-4">
                  {activeSub.answers.map((ans, idx) => {
                    const isStruct = ans.type === 'structured';
                    const aiRes = aiResults[ans.id];
                    const currentScore =
                      reviewScores[ans.id] ??
                      (typeof ans.teacherScore === 'number'
                        ? ans.teacherScore
                        : ans.awardedMarks ?? 0);
                    const refOpen = Boolean(expandedRefIds[ans.id]);

                    const qt = formatQuestionTitle(ans.paperCode, ans.questionNumber, ans.subPart);

                    return (
                      <div
                        key={ans.id}
                        className="mp-card p-5"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span className="rounded-md bg-white/10 px-2 py-0.5 font-semibold text-[#f5f4f0]">
                              Q{idx + 1}
                            </span>
                            {ans.paperCode && (
                              <span className="font-mono font-semibold text-[#c9c9cf]">
                                {qt.title}
                              </span>
                            )}
                            {qt.yearTag && <span className="mp-year-pill">{qt.yearTag}</span>}
                            <span
                              className={`rounded-md px-2 py-0.5 text-[11px] font-medium ${
                                isStruct
                                  ? 'bg-[#e0a458]/16 text-[#e0a458]'
                                  : 'bg-white/[0.08] text-[#c9c9cf]'
                              }`}
                            >
                              {isStruct ? `简答 · ${ans.marks} 分` : `选择 · ${ans.marks} 分`}
                            </span>
                          </div>

                          <button
                            type="button"
                            onClick={() =>
                              setExpandedRefIds((prev) => ({
                                ...prev,
                                [ans.id]: !prev[ans.id],
                              }))
                            }
                            className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-[#141416] px-2.5 py-1 text-[11px] text-[#F8F7F4]/75 hover:border-white/25"
                          >
                            <Eye className="h-3 w-3" />
                            {refOpen ? '收起题干与 MS' : '查看题干与 MS'}
                          </button>
                        </div>

                        {refOpen && (
                          <div className="mt-3 space-y-3 rounded-xl border border-white/10 bg-[#141416] p-3.5 text-xs">
                            {ans.promptEn && (
                              <div className="text-[#F8F7F4]/85">
                                <span className="font-semibold text-[#E0A458]">题干：</span>
                                <ChemText text={ans.promptEn} />
                              </div>
                            )}
                            {ans.clippedImageUrls && ans.clippedImageUrls.length > 0 && (
                              <div className="flex flex-wrap gap-2">
                                {ans.clippedImageUrls.map((url) => (
                                  <img
                                    key={url}
                                    src={url}
                                    alt="QP"
                                    className="max-h-56 rounded-lg border border-white/10 bg-white object-contain"
                                  />
                                ))}
                              </div>
                            )}
                            {ans.markSchemePoints && ans.markSchemePoints.length > 0 && (
                              <div>
                                <p className="font-semibold text-[#52B788]">Mark Scheme 得分点：</p>
                                <ul className="mt-1 list-disc space-y-1 pl-4 text-[#F8F7F4]/80">
                                  {ans.markSchemePoints.map((pt, pIdx) => (
                                    <li key={pIdx}>
                                      <ChemText text={pt} />
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            )}
                            {ans.msImageUrls && ans.msImageUrls.length > 0 && (
                              <div className="flex flex-wrap gap-2">
                                {ans.msImageUrls.map((url) => (
                                  <img
                                    key={url}
                                    src={url}
                                    alt="MS"
                                    className="max-h-48 rounded-lg border border-white/10 bg-white object-contain"
                                  />
                                ))}
                              </div>
                            )}
                          </div>
                        )}

                        {!isStruct ? (
                          <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#141416] px-4 py-3 text-xs">
                            <span>
                              学生选择：
                              <strong className="ml-1 text-[#F8F7F4]">
                                {ans.choice || '未作答'}
                              </strong>
                              <span className="mx-2 text-white/20">|</span>
                              标准答案：
                              <strong className="ml-1 text-[#52B788]">
                                {ans.correctOption || '—'}
                              </strong>
                            </span>
                            <span
                              className={`font-semibold ${
                                ans.correct ? 'text-[#52B788]' : 'text-[#EF6461]'
                              }`}
                            >
                              {ans.correct ? `✓ 得 ${ans.marks} 分` : '✗ 得 0 分'}
                            </span>
                          </div>
                        ) : (
                          <div className="mt-3 space-y-3">
                            <div className="rounded-xl border border-white/10 bg-[#141416] p-3.5 text-xs">
                              <p className="text-[#F8F7F4]/55">学生文字作答：</p>
                              <p className="mt-1 whitespace-pre-wrap text-sm text-[#F8F7F4]">
                                {ans.text?.trim() || '（未填写文字答案）'}
                              </p>
                              {ans.photoUrl && (
                                <div className="mt-3">
                                  <p className="mb-1.5 flex items-center gap-1 text-[#E0A458]">
                                    <ImageIcon className="h-3.5 w-3.5" />
                                    学生手写草稿 / 照片（点击放大）：
                                  </p>
                                  <button
                                    type="button"
                                    onClick={() => setZoomPhotoUrl(ans.photoUrl || null)}
                                    className="overflow-hidden rounded-xl border border-white/15 bg-white"
                                  >
                                    <img
                                      src={ans.photoUrl}
                                      alt="学生手写作答"
                                      className="max-h-56 object-contain"
                                    />
                                  </button>
                                </div>
                              )}
                            </div>

                            {aiRes && (
                              <div className="rounded-xl border border-[#E0A458]/35 bg-[#E0A458]/10 p-3.5 text-xs">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <span className="font-semibold text-[#E0A458]">
                                    AI 批改建议：{aiRes.awardedMarks}/{ans.marks} 分
                                    {aiRes.model ? ` · ${aiRes.model}` : ''}
                                  </span>
                                  {aiRes.usedImage && (
                                    <span className="rounded-full bg-[#E0A458]/20 px-2 py-0.5 text-[10px] text-[#E0A458]">
                                      已识别手写图像
                                    </span>
                                  )}
                                </div>
                                <p className="mt-1.5 text-[#F8F7F4]/90">{aiRes.feedbackZh}</p>
                                {aiRes.matchedPoints.length > 0 && (
                                  <p className="mt-1 text-[#52B788]">
                                    ✓ 命中得分点：{aiRes.matchedPoints.join('；')}
                                  </p>
                                )}
                                {aiRes.missedPoints.length > 0 && (
                                  <p className="mt-1 text-[#EF6461]">
                                    ✗ 漏失/扣分点：{aiRes.missedPoints.join('；')}
                                  </p>
                                )}
                              </div>
                            )}

                            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#141416] p-3">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-xs text-[#F8F7F4]/70">本题给分：</span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setReviewScores((p) => ({
                                      ...p,
                                      [ans.id]: Math.max(0, currentScore - 1),
                                    }))
                                  }
                                  className="h-7 w-7 rounded-lg border border-white/15 bg-[#18181B] text-xs font-bold text-[#F8F7F4]"
                                >
                                  -
                                </button>
                                <input
                                  type="number"
                                  min={0}
                                  max={ans.marks}
                                  value={currentScore}
                                  onChange={(e) => {
                                    const n = Math.max(
                                      0,
                                      Math.min(ans.marks, Math.round(Number(e.target.value) || 0))
                                    );
                                    setReviewScores((p) => ({ ...p, [ans.id]: n }));
                                  }}
                                  className="w-14 rounded-lg border border-white/15 bg-[#18181B] py-1 text-center text-sm font-bold text-[#E0A458] outline-none"
                                />
                                <button
                                  type="button"
                                  onClick={() =>
                                    setReviewScores((p) => ({
                                      ...p,
                                      [ans.id]: Math.min(ans.marks, currentScore + 1),
                                    }))
                                  }
                                  className="h-7 w-7 rounded-lg border border-white/15 bg-[#18181B] text-xs font-bold text-[#F8F7F4]"
                                >
                                  +
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setReviewScores((p) => ({ ...p, [ans.id]: 0 }))
                                  }
                                  className="rounded-lg border border-white/10 px-2 py-1 text-[11px] text-[#EF6461] hover:border-[#EF6461]/40"
                                >
                                  0 分
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setReviewScores((p) => ({ ...p, [ans.id]: ans.marks }))
                                  }
                                  className="rounded-lg border border-white/10 px-2 py-1 text-[11px] text-[#52B788] hover:border-[#52B788]/40"
                                >
                                  满分 ({ans.marks})
                                </button>
                              </div>

                              <button
                                type="button"
                                disabled={
                                  Boolean(aiRunningIds[ans.id]) ||
                                  (!ans.text?.trim() && !ans.photoUrl)
                                }
                                onClick={() => runAiGrade([ans.id])}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-[#E0A458]/40 bg-[#E0A458]/10 px-2.5 py-1 text-xs font-medium text-[#E0A458] hover:bg-[#E0A458]/20 disabled:opacity-45"
                              >
                                {aiRunningIds[ans.id] ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <Sparkles className="h-3.5 w-3.5" />
                                )}
                                AI 批改本题
                              </button>
                            </div>
                          </div>
                        )}

                        <div className="mt-3">
                          <input
                            type="text"
                            value={reviewComments[ans.id] ?? ''}
                            onChange={(e) =>
                              setReviewComments((p) => ({ ...p, [ans.id]: e.target.value }))
                            }
                            placeholder="单题批注（选填，例如：缺状态符号 / 有效数字保留 3 位）"
                            className="w-full rounded-xl border border-white/10 bg-[#141416] px-3 py-2 text-xs text-[#F8F7F4] outline-none focus:border-[#E0A458]"
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Review Save Footer */}
                <div className="rounded-2xl border border-white/10 bg-[#18181B] p-5 space-y-3">
                  <label className="text-xs font-semibold text-[#F8F7F4]/80">教师总评语</label>
                  <textarea
                    rows={2}
                    value={teacherComment}
                    onChange={(e) => setTeacherComment(e.target.value)}
                    placeholder="填写整份作业的总体评语与下一步复习建议..."
                    className="w-full rounded-xl border border-white/10 bg-[#141416] px-3.5 py-2.5 text-sm text-[#F8F7F4] outline-none focus:border-[#E0A458]"
                  />
                  <div className="flex flex-wrap justify-end gap-2.5">
                    <button
                      type="button"
                      disabled={savingReview}
                      onClick={() => handleSaveReview(false)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-[#141416] px-4 py-2 text-xs font-semibold text-[#F8F7F4] hover:border-[#E0A458] disabled:opacity-50"
                    >
                      {savingReview ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <CheckCircle2 className="h-3.5 w-3.5 text-[#52B788]" />
                      )}
                      保存批改结果
                    </button>
                    <button
                      type="button"
                      disabled={savingReview}
                      onClick={() => handleSaveReview(true)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-[#E0A458] px-4 py-2 text-xs font-semibold text-[#141416] hover:bg-[#e6b36f] disabled:opacity-50"
                    >
                      保存并批下一份
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </>
            )
          )}
        </div>
      )}

      {/* TAB 2: ASSIGNMENT BOARD */}
      {tab === 'board' && !activeBoard && (
        <div className="space-y-4">
          <div className="flex items-center justify-between rounded-2xl border border-white/10 bg-[#18181B] p-4">
            <span className="text-xs text-[#F8F7F4]/70">按班级 / 1v1 筛选作业</span>
            <select
              value={boardClassId}
              onChange={(e) => setBoardClassId(e.target.value)}
              className="rounded-lg border border-white/10 bg-[#141416] px-3 py-1.5 text-xs text-[#F8F7F4]"
            >
              <option value="">全部班级 / 1v1</option>
              {classes.map((c) => (
                <option key={c._id} value={c._id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          {assignments.length === 0 ? (
            <div className="rounded-2xl border border-white/10 bg-[#18181B] p-10 text-center text-sm text-[#F8F7F4]/55">
              尚未发布云端作业，请点击「布置作业」创建第一份作业。
            </div>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {assignments.map((asg) => (
                <div
                  key={asg._id}
                  className="rounded-2xl border border-white/10 bg-[#18181B] p-4 flex flex-col justify-between gap-3"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-semibold text-[#F8F7F4]">{asg.title}</h3>
                        <p className="mt-1 text-xs text-[#F8F7F4]/60">
                          短码 <code className="text-[#E0A458]">{asg.shortCode}</code> ·{' '}
                          {asg.questionCount} 题 · {asg.className || '通用班级'}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard?.writeText(asg.shortCode);
                          setBanner({ type: 'ok', text: `已复制短码 ${asg.shortCode}` });
                        }}
                        className="rounded-lg border border-white/10 bg-[#141416] p-1.5 text-xs text-[#F8F7F4]/75 hover:border-[#E0A458]"
                        title="复制短码"
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                  <div className="flex items-center justify-between border-t border-white/10 pt-2.5 text-xs">
                    <span className="text-[#F8F7F4]/65">
                      已交 {asg.submissionCount} 份 · 均分 {asg.avgPercentage}% · 已批{' '}
                      {asg.reviewedCount}
                    </span>
                    <button
                      type="button"
                      disabled={loadingBoard}
                      onClick={() => handleOpenBoard(asg._id)}
                      className="rounded-lg bg-[#E0A458]/15 px-3 py-1 font-medium text-[#E0A458] hover:bg-[#E0A458]/25"
                    >
                      查看看板
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'board' && activeBoard && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-white/10 bg-[#18181B] p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setActiveBoard(null)}
                  className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-[#141416] px-2.5 py-1.5 text-xs text-[#F8F7F4]/80"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  返回作业列表
                </button>
                <div>
                  <h2 className="text-base font-bold text-[#F8F7F4]">
                    {activeBoard.assignment.title}
                  </h2>
                  <p className="text-xs text-[#F8F7F4]/60">
                    短码 {activeBoard.assignment.shortCode} · 已交{' '}
                    {activeBoard.summary.submittedCount} 人 · 平均正确率{' '}
                    {activeBoard.summary.avgPercentage}%
                  </p>
                </div>
              </div>
            </div>

            {activeBoard.topWrong.length > 0 && (
              <div className="mt-4 rounded-xl border border-white/10 bg-[#141416] p-3.5">
                <p className="text-xs font-semibold text-[#EF6461]">高频错题 / 待批题统计</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {activeBoard.topWrong.map((w) => (
                    <span
                      key={w.id}
                      className="rounded-lg border border-white/10 bg-[#18181B] px-2.5 py-1 text-xs text-[#F8F7F4]/80"
                    >
                      {w.paperCode} Q{w.questionNumber}
                      {w.subPart} · {w.wrongCount} 人（{w.wrongRate}%）
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="space-y-2.5">
            {activeBoard.submissions.map((s) => (
              <div
                key={s._id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-[#18181B] px-4 py-3 text-xs"
              >
                <div>
                  <span className="font-semibold text-[#F8F7F4]">{s.displayName}</span>
                  {s.tooFast && (
                    <span className="ml-2 rounded-full bg-[#EF6461]/15 px-2 py-0.5 text-[10px] text-[#EF6461]">
                      用时偏短
                    </span>
                  )}
                  <p className="mt-0.5 text-[#F8F7F4]/60">
                    {s.earnedMarks}/{s.totalMarks} 分 ({s.percentage}% · {s.estimatedGrade}) ·{' '}
                    {formatDateTime(s.submittedAt)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setTab('grade');
                    openSubmissionDetail(s._id);
                  }}
                  className="rounded-lg bg-[#E0A458] px-3 py-1.5 font-semibold text-[#141416]"
                >
                  {s.teacherReviewed ? '查看 / 修改批改' : '立即批改'}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 3: PUBLISH ASSIGNMENT */}
      {tab === 'publish' && (
        <form
          onSubmit={handlePublishAssignment}
          className="rounded-2xl border border-white/10 bg-[#18181B] p-5 space-y-4"
        >
          <h2 className="text-base font-bold text-[#F8F7F4]">发布云端作业（生成 HW-XXXXXX 短码）</h2>
          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <label className="text-xs text-[#F8F7F4]/70">作业标题</label>
              <input
                type="text"
                value={pubTitle}
                onChange={(e) => setPubTitle(e.target.value)}
                placeholder="例如：Ch26 A2 酰氯专题作业"
                className="mt-1 w-full rounded-xl border border-white/10 bg-[#141416] px-3 py-2 text-xs text-[#F8F7F4] outline-none focus:border-[#E0A458]"
              />
            </div>
            <div>
              <label className="text-xs text-[#F8F7F4]/70">指定班级 / 1v1 学生（可选）</label>
              <select
                value={pubClassId}
                onChange={(e) => setPubClassId(e.target.value)}
                className="mt-1 w-full rounded-xl border border-white/10 bg-[#141416] px-3 py-2 text-xs text-[#F8F7F4]"
              >
                <option value="">不限班级（通用短码）</option>
                {classes.map((c) => (
                  <option key={c._id} value={c._id}>
                    {c.name} ({c.kind === '1v1' ? '1v1' : '班级'})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setPubKind('chapter')}
              className={`rounded-xl px-3.5 py-1.5 text-xs font-medium ${
                pubKind === 'chapter'
                  ? 'bg-[#e0a458] font-bold text-[#1a1208]'
                  : 'border border-white/10 bg-[#141416] text-[#a8a8ae]'
              }`}
            >
              按章节抽题
            </button>
            <button
              type="button"
              onClick={() => setPubKind('mock-preset')}
              className={`rounded-xl px-3.5 py-1.5 text-xs font-medium ${
                pubKind === 'mock-preset'
                  ? 'bg-[#e0a458] font-bold text-[#1a1208]'
                  : 'border border-white/10 bg-[#141416] text-[#a8a8ae]'
              }`}
            >
              AS / A2 套卷模拟抽题
            </button>
          </div>

          {pubKind === 'chapter' ? (
            <div className="grid gap-3 md:grid-cols-4">
              <div className="md:col-span-2">
                <label className="text-xs text-[#F8F7F4]/70">章节</label>
                <select
                  value={pubChapterId}
                  onChange={(e) => setPubChapterId(Number(e.target.value))}
                  className="mt-1 w-full rounded-xl border border-white/10 bg-[#141416] px-3 py-2 text-xs text-[#F8F7F4]"
                >
                  {CHAPTERS.map((ch) => (
                    <option key={ch.id} value={ch.id}>
                      {ch.code} · {ch.titleZh} ({ch.level})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs text-[#F8F7F4]/70">题型</label>
                <select
                  value={pubQType}
                  onChange={(e) => setPubQType(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-white/10 bg-[#141416] px-3 py-2 text-xs text-[#F8F7F4]"
                >
                  <option value="all">全部题型</option>
                  <option value="mcq">仅选择题</option>
                  <option value="structured">仅简答题</option>
                </select>
              </div>
              <div>
                <label className="text-xs text-[#F8F7F4]/70">题数上限</label>
                <input
                  type="number"
                  min={1}
                  max={60}
                  value={pubLimit}
                  onChange={(e) => setPubLimit(Number(e.target.value) || 10)}
                  className="mt-1 w-full rounded-xl border border-white/10 bg-[#141416] px-3 py-2 text-xs text-[#F8F7F4]"
                />
              </div>
            </div>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              <div>
                <label className="text-xs text-[#F8F7F4]/70">模拟卷预设</label>
                <select
                  value={pubPresetId}
                  onChange={(e) => setPubPresetId(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-white/10 bg-[#141416] px-3 py-2 text-xs text-[#F8F7F4]"
                >
                  <option value="as-mini">AS 精简诊断卷（P1+P2）</option>
                  <option value="as-full">AS 综合模拟卷（P1+P2）</option>
                  <option value="a2-mini">A2 Paper 4 精简卷</option>
                  <option value="a2-full">A2 Paper 4 综合卷</option>
                </select>
              </div>
              <div>
                <label className="text-xs text-[#F8F7F4]/70">难度过滤（章节模式下生效）</label>
                <select
                  value={pubDifficulty}
                  onChange={(e) => setPubDifficulty(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-white/10 bg-[#141416] px-3 py-2 text-xs text-[#F8F7F4]"
                >
                  <option value="all">全部难度</option>
                  <option value="Core">Core</option>
                  <option value="Standard">Standard</option>
                  <option value="Challenging">Challenging</option>
                </select>
              </div>
            </div>
          )}

          <div className="grid gap-3 md:grid-cols-2">
            <div>
              <label className="text-xs text-[#F8F7F4]/70">限时（分钟，0 为不限时）</label>
              <input
                type="number"
                min={0}
                max={240}
                value={pubMinutes}
                onChange={(e) => setPubMinutes(Number(e.target.value) || 0)}
                className="mt-1 w-full rounded-xl border border-white/10 bg-[#141416] px-3 py-2 text-xs text-[#F8F7F4]"
              />
            </div>
            <div>
              <label className="text-xs text-[#F8F7F4]/70">教师寄语（学生拉取作业时可见）</label>
              <input
                type="text"
                value={pubNote}
                onChange={(e) => setPubNote(e.target.value)}
                placeholder="例如：简答题请尽量手写上传或写清机理关键词"
                className="mt-1 w-full rounded-xl border border-white/10 bg-[#141416] px-3 py-2 text-xs text-[#F8F7F4]"
              />
            </div>
          </div>

          <label className="flex items-center gap-2 text-xs text-[#F8F7F4]/80">
            <input
              type="checkbox"
              checked={pubAntiCheat}
              onChange={(e) => setPubAntiCheat(e.target.checked)}
              className="accent-[#E0A458]"
            />
            开启防偷看（学生提交作业前隐藏标准答案与 Mark Scheme）
          </label>

          <button
            type="submit"
            disabled={publishing}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-xs mp-btn-primary"
          >
            {publishing && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            发布作业并生成分享短码
          </button>

          {publishedAssignment && (
            <div className="rounded-xl border border-[#58c88c]/40 bg-[#58c88c]/10 p-4 text-xs text-[#f5f4f0]">
              <p className="font-semibold text-[#7fe0af]">
                作业发布成功：{publishedAssignment.title}（{publishedAssignment.questionCount} 题）
              </p>
              <p className="mt-1">
                学生打开「作业中心」或「作业码」，输入短码{' '}
                <code className="rounded bg-black/40 px-2 py-0.5 text-sm font-bold text-[#e0a458]">
                  {publishedAssignment.shortCode}
                </code>{' '}
                即可开始作答并提交给你批改。
              </p>
            </div>
          )}
        </form>
      )}

      {/* TAB 4: CLASSES & 1V1 */}
      {tab === 'students' && (
        <div className="space-y-4">
          <form
            onSubmit={handleCreateClass}
            className="flex flex-wrap items-end gap-3 rounded-2xl border border-white/10 bg-[#18181B] p-4"
          >
            <div className="flex-1 min-w-[200px]">
              <label className="text-xs text-[#F8F7F4]/70">新建班级或 1v1 学生档案</label>
              <input
                type="text"
                value={newClassName}
                onChange={(e) => setNewClassName(e.target.value)}
                placeholder="例如：AS-2 班 或 Alice (1v1)"
                className="mt-1 w-full rounded-xl border border-white/10 bg-[#141416] px-3 py-2 text-xs text-[#F8F7F4]"
              />
            </div>
            <select
              value={newClassKind}
              onChange={(e) => setNewClassKind(e.target.value as 'group' | '1v1')}
              className="rounded-xl border border-white/10 bg-[#141416] px-3 py-2 text-xs text-[#F8F7F4]"
            >
              <option value="group">班课分组</option>
              <option value="1v1">1v1 辅导</option>
            </select>
            <button
              type="submit"
              className="rounded-xl bg-[#E0A458] px-4 py-2 text-xs font-semibold text-[#141416]"
            >
              新建
            </button>
          </form>

          <div className="grid gap-3 md:grid-cols-2">
            {classes.map((c) => (
              <div
                key={c._id}
                className="flex items-center justify-between rounded-xl border border-white/10 bg-[#18181B] px-4 py-3 text-xs"
              >
                <div>
                  <span className="font-semibold text-[#F8F7F4]">{c.name}</span>
                  <span className="ml-2 rounded-full bg-white/10 px-2 py-0.5 text-[10px] text-[#F8F7F4]/70">
                    {c.kind === '1v1' ? '1v1' : '班级'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => handleDeleteClass(c._id)}
                  className="text-[#EF6461] hover:opacity-80"
                  title="删除"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>

          <div className="rounded-2xl border border-white/10 bg-[#18181B] p-4 space-y-3">
            <div>
              <h3 className="text-sm font-semibold text-[#F8F7F4]">
                添加学生（共享老师 AI 批改服务）
              </h3>
              <p className="mt-1 text-[11px] text-[#F8F7F4]/55">
                搜索已注册网页端账号的学生并添加后，该学生在网页端登录即可直接使用你配置的语言/视觉 AI 批改（注：微信小程序端「我的学生」与网页端账号体系相互独立）。
              </p>
            </div>
            <form onSubmit={handleSearchStudents} className="flex flex-wrap gap-2">
              <input
                type="text"
                value={studentSearchQuery}
                onChange={(e) => setStudentSearchQuery(e.target.value)}
                placeholder="输入学生账号名或昵称（留空查看最近注册）"
                className="flex-1 min-w-[200px] rounded-xl border border-white/10 bg-[#141416] px-3 py-2 text-xs text-[#F8F7F4]"
              />
              <button
                type="submit"
                disabled={searchingStudents}
                className="rounded-xl bg-[#E0A458] px-4 py-2 text-xs font-semibold text-[#141416] disabled:opacity-50"
              >
                {searchingStudents ? '搜索中...' : '搜索学生'}
              </button>
            </form>
            {studentCandidates.length > 0 && (
              <div className="space-y-2 pt-1">
                {studentCandidates.map((c) => (
                  <div
                    key={c.studentId}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#141416] px-3 py-2 text-xs"
                  >
                    <div>
                      <span className="font-semibold text-[#F8F7F4]">{c.displayName}</span>
                      <span className="ml-2 font-mono text-[11px] text-[#F8F7F4]/55">
                        @{c.username}
                      </span>
                      {c.wechatBound && (
                        <span className="ml-2 rounded-full bg-[#52B788]/15 px-2 py-0.5 text-[10px] text-[#7fe0af]">
                          已绑微信
                        </span>
                      )}
                    </div>
                    {c.added ? (
                      <span className="rounded-lg bg-white/10 px-2.5 py-1 text-[11px] text-[#7fe0af]">
                        已添加
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleAddStudent(c.studentId)}
                        className="rounded-lg bg-[#E0A458] px-3 py-1 text-xs font-semibold text-[#141416]"
                      >
                        添加共享
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-white/10 bg-[#18181B] p-4 space-y-3">
            <h3 className="text-sm font-semibold text-[#F8F7F4]">
              我的学生名册（{students.length} 人）
            </h3>
            {students.length === 0 ? (
              <p className="text-xs text-[#F8F7F4]/55">暂无学生绑定或提交记录。</p>
            ) : (
              students.map((stu) => (
                <div
                  key={stu.studentId}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#141416] p-3 text-xs"
                >
                  <div>
                    <p className="font-semibold text-[#F8F7F4]">
                      {stu.displayName}
                      {stu.bound && (
                        <span className="ml-2 rounded-full bg-[#E0A458]/15 px-2 py-0.5 text-[10px] font-medium text-[#E0A458]">
                          已共享 AI
                        </span>
                      )}
                      <span className="ml-2 text-[#F8F7F4]/55 font-normal">
                        （提交 {stu.submissionCount} 次 · 均分 {stu.avgPercentage}%）
                      </span>
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={aliasDrafts[stu.studentId] ?? ''}
                      onChange={(e) =>
                        setAliasDrafts((p) => ({ ...p, [stu.studentId]: e.target.value }))
                      }
                      placeholder="老师备注名"
                      className="rounded-lg border border-white/10 bg-[#18181B] px-2.5 py-1 text-xs text-[#F8F7F4]"
                    />
                    <button
                      type="button"
                      onClick={() => handleSaveAlias(stu.studentId)}
                      className="rounded-lg border border-[#E0A458]/40 px-2.5 py-1 text-[#E0A458]"
                    >
                      保存备注
                    </button>
                    {stu.bound && (
                      <button
                        type="button"
                        onClick={() => handleRemoveStudent(stu.studentId)}
                        className="rounded-lg border border-[#EF6461]/40 px-2.5 py-1 text-[#EF6461]"
                      >
                        移除
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB 5: INLINE AI MODEL CONFIG */}
      {tab === 'models' && (
        <AiModelConfigModal
          mode="inline"
          authToken={authToken}
          isTeacher
          onConfigSaved={(saved) => setWebAi(saved)}
        />
      )}

      {/* TAB 6: QUESTION / IMAGE REPORTS */}
      {tab === 'reports' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between rounded-2xl border border-white/10 bg-[#18181B] p-4">
            <span className="text-xs text-[#F8F7F4]/70">学生提交的截图标注 / 答案错误反馈</span>
            <div className="flex gap-2">
              {(['open', 'all'] as const).map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setReportFilter(f)}
                  className={`rounded-full px-3.5 py-1 text-xs font-medium ${
                    reportFilter === f
                      ? 'bg-[#e0a458] font-bold text-[#1a1208]'
                      : 'bg-[#141416] text-[#a8a8ae]'
                  }`}
                >
                  {f === 'open' ? '待处理' : '全部'}
                </button>
              ))}
            </div>
          </div>

          {reports.length === 0 ? (
            <div className="rounded-2xl border border-white/10 bg-[#18181B] p-10 text-center text-sm text-[#F8F7F4]/55">
              暂无待处理的错图/题干反馈。
            </div>
          ) : (
            reports.map((rep) => (
              <div
                key={rep.questionId}
                className="rounded-2xl border border-white/10 bg-[#18181B] p-4 space-y-2 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-[#F8F7F4]">
                    {rep.paperCode} Q{rep.questionNumber}
                    {rep.subPart} · 累计反馈 {rep.count} 次
                  </span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => handleResolveReport(rep.questionId, 'resolved')}
                      className="rounded-lg bg-[#52B788]/20 px-2.5 py-1 text-[#52B788]"
                    >
                      标记已修复
                    </button>
                    <button
                      type="button"
                      onClick={() => handleResolveReport(rep.questionId, 'ignored')}
                      className="rounded-lg bg-white/10 px-2.5 py-1 text-[#F8F7F4]/70"
                    >
                      忽略
                    </button>
                  </div>
                </div>
                <p className="text-[#F8F7F4]/75">
                  原因：{rep.reasons.join('、') || '未勾选'}
                  {rep.latestDetail ? ` — ${rep.latestDetail}` : ''}
                </p>
              </div>
            ))
          )}
        </div>
      )}

      {/* AI Model Modal */}
      <AiModelConfigModal
        mode="modal"
        isOpen={aiConfigModalOpen}
        onClose={() => setAiConfigModalOpen(false)}
        authToken={authToken}
        isTeacher
        onConfigSaved={(saved) => setWebAi(saved)}
      />

      {/* Zoomed Photo Lightbox */}
      {zoomPhotoUrl && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
          onClick={() => setZoomPhotoUrl(null)}
        >
          <img
            src={zoomPhotoUrl}
            alt="手写大图"
            className="max-h-[90vh] max-w-[92vw] rounded-xl bg-white object-contain"
          />
        </div>
      )}
    </div>
  );
}
