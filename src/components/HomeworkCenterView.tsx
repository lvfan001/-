import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  ClipboardCheck,
  Clock,
  FileCheck2,
  Loader2,
  Play,
  RefreshCw,
} from 'lucide-react';
import type { ActiveQuizSession, Question } from '../types/chemistry.ts';
import { decodeAssignmentCode, type AssignmentPayload } from '../utils/studyTools.ts';
import { AiModelConfigModal } from './AiModelConfigModal.tsx';

interface HomeworkCenterViewProps {
  authToken: string | null;
  onRequireLogin: () => void;
  onStartHomeworkSession: (session: ActiveQuizSession) => void;
  onLaunchOfflineAssignment: (payload: AssignmentPayload) => void;
}

interface StudentSubmissionItem {
  _id: string;
  assignmentId: string;
  shortCode: string;
  assignmentTitle: string;
  teacherName: string;
  className: string;
  earnedMarks: number;
  totalMarks: number;
  percentage: number;
  estimatedGrade: string;
  usedSeconds: number;
  submittedAt: number;
  teacherReviewed: boolean;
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
  paperCode?: string;
  questionNumber?: number;
  subPart?: string;
  correctOption?: string | null;
  markSchemePoints?: string[];
}

interface StudentSubmissionDetail extends StudentSubmissionItem {
  answers: SubmissionDetailAnswer[];
}

function extractShortCode(raw: string): string {
  const m = String(raw || '').toUpperCase().match(/\bHW-[A-Z0-9]{6}\b/);
  return m ? m[0] : '';
}

export function HomeworkCenterView({
  authToken,
  onRequireLogin,
  onStartHomeworkSession,
  onLaunchOfflineAssignment,
}: HomeworkCenterViewProps) {
  const [tab, setTab] = useState<'code' | 'history'>('code');
  const [inputCode, setInputCode] = useState('');
  const [loadingCode, setLoadingCode] = useState(false);
  const [codeError, setCodeError] = useState<string | null>(null);

  const [subs, setSubs] = useState<StudentSubmissionItem[]>([]);
  const [loadingSubs, setLoadingSubs] = useState(false);
  const [detail, setDetail] = useState<StudentSubmissionDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [aiModalOpen, setAiModalOpen] = useState(false);

  const detectedShortCode = extractShortCode(inputCode);
  const detectedOffline = !detectedShortCode && inputCode.trim() ? decodeAssignmentCode(inputCode) : null;

  async function fetchMySubmissions() {
    if (!authToken) return;
    setLoadingSubs(true);
    try {
      const resp = await fetch('/api/classroom/student/submissions', {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      const data = await resp.json();
      if (resp.ok) setSubs(data.items ?? []);
    } finally {
      setLoadingSubs(false);
    }
  }

  useEffect(() => {
    if (tab === 'history' && authToken) {
      fetchMySubmissions();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, authToken]);

  async function launchShortCode(code: string) {
    setCodeError(null);
    setLoadingCode(true);
    try {
      const resp = await fetch(`/api/classroom/homework/${encodeURIComponent(code)}`, {
        headers: authToken ? { Authorization: `Bearer ${authToken}` } : {},
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || '加载云端作业失败');
      const a = data.assignment as {
        _id: string;
        shortCode: string;
        title: string;
        teacherName: string;
        teacherNote?: string;
        className?: string;
        antiCheat: boolean;
        durationSeconds?: number;
      };
      onStartHomeworkSession({
        id: `hw-${a._id}-${Date.now()}`,
        title: a.title,
        subtitle: a.teacherNote || `云端作业 ${a.shortCode} · 布置老师：${a.teacherName}`,
        mode: 'mock',
        paperModeLabel: 'Full Diagnostic Mock',
        questions: (data.questions ?? []) as Question[],
        durationSeconds: a.durationSeconds || undefined,
        homework: {
          assignmentId: a._id,
          shortCode: a.shortCode,
          teacherName: a.teacherName,
          teacherNote: a.teacherNote,
          className: a.className,
          antiCheat: a.antiCheat,
          studentName: data.studentName || '',
        },
      });
    } catch (err) {
      setCodeError(err instanceof Error ? err.message : '打开作业失败');
    } finally {
      setLoadingCode(false);
    }
  }

  async function openDetail(id: string) {
    if (!authToken) return;
    setLoadingDetail(true);
    try {
      const resp = await fetch(`/api/classroom/student/submissions/${encodeURIComponent(id)}`, {
        headers: { Authorization: `Bearer ${authToken}` },
      });
      const data = await resp.json();
      if (resp.ok && data.submission) {
        setDetail(data.submission as StudentSubmissionDetail);
      }
    } finally {
      setLoadingDetail(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 border-b border-white/10 pb-5 sm:flex-row sm:items-end">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-[#E0A458]">
            CLOUD HOMEWORK · HW-XXXXXX &amp; TEACHER FEEDBACK
          </p>
          <h1 className="mt-1.5 text-2xl font-semibold tracking-tight text-[#F8F7F4]">
            作业中心 · 输入作业码与查看批改结果
          </h1>
          <p className="mt-1 text-sm text-[#F8F7F4]/60">
            支持老师的云端作业短码（HW-XXXXXX，交卷自动提交批改）与离线口令（CHEM9701-...）。
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setAiModalOpen(true)}
            className="rounded-lg border border-[#E0A458]/40 bg-[#E0A458]/10 px-3 py-1.5 text-xs font-medium text-[#E0A458] hover:bg-[#E0A458]/20"
          >
            模型配置 / 同步小程序
          </button>
          <div className="inline-flex rounded-lg border border-white/12 bg-[#141416] p-1">
          <button
            type="button"
            onClick={() => {
              setTab('code');
              setDetail(null);
            }}
            className={`rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors ${
              tab === 'code'
                ? 'bg-[#E0A458] text-[#111113]'
                : 'text-[#F8F7F4]/70 hover:text-[#F8F7F4]'
            }`}
          >
            输入作业码
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('history');
              setDetail(null);
            }}
            className={`rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors ${
              tab === 'history'
                ? 'bg-[#E0A458] text-[#111113]'
                : 'text-[#F8F7F4]/70 hover:text-[#F8F7F4]'
            }`}
          >
            我的作业与批改
          </button>
          </div>
        </div>
      </div>

      {tab === 'code' ? (
        <div className="rounded-xl border border-white/10 bg-[#18181A] p-6 space-y-4">
          <div>
            <label className="block text-xs font-medium text-[#F8F7F4]/75">
              粘贴老师发的 HW-XXXXXX 云端作业短码，或 CHEM9701-... 离线口令：
            </label>
            <textarea
              rows={3}
              value={inputCode}
              onChange={(e) => {
                setInputCode(e.target.value);
                setCodeError(null);
              }}
              placeholder="例如：HW-AB3K9P 或整段微信群作业消息"
              className="mt-2 w-full rounded-lg border border-white/15 bg-[#111113] p-3 font-mono text-xs text-[#F8F7F4] placeholder:text-[#F8F7F4]/35 focus:border-[#E0A458] focus:outline-none"
            />
          </div>

          {detectedShortCode && (
            <div className="rounded-xl border border-[#E0A458]/40 bg-[#E0A458]/10 p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="font-mono text-xs font-bold text-[#E0A458]">
                  已识别云端作业：{detectedShortCode}
                </div>
                <div className="mt-1 text-xs text-[#F8F7F4]/70">
                  支持手写黑板/拍照作答，交卷后自动提交给布置作业的老师批改。
                </div>
              </div>
              <button
                type="button"
                disabled={loadingCode}
                onClick={() => launchShortCode(detectedShortCode)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#E0A458] px-4 py-2 text-xs font-bold text-[#111113] hover:bg-[#EBB66E] disabled:opacity-50"
              >
                {loadingCode ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
                开始云端作业
              </button>
            </div>
          )}

          {detectedOffline && (
            <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="font-mono text-xs font-bold text-emerald-300">
                  已识别离线作业：{detectedOffline.title}
                </div>
                {detectedOffline.teacherNote && (
                  <div className="mt-1 text-xs text-[#F8F7F4]/70">
                    老师说明：{detectedOffline.teacherNote}
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => onLaunchOfflineAssignment(detectedOffline)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-400 px-4 py-2 text-xs font-bold text-[#111113]"
              >
                <Play className="h-3.5 w-3.5" />
                立即开始
              </button>
            </div>
          )}

          {codeError && (
            <div className="rounded-lg border border-red-500/35 bg-red-500/10 px-4 py-2.5 text-xs text-red-300">
              {codeError}
            </div>
          )}
        </div>
      ) : !authToken ? (
        <div className="rounded-xl border border-white/10 bg-[#18181A] p-8 text-center space-y-3">
          <p className="text-sm text-[#F8F7F4]/70">请先登录后查看你提交过的云端作业与老师批改评语。</p>
          <button
            type="button"
            onClick={onRequireLogin}
            className="rounded-lg bg-[#E0A458] px-4 py-2 text-xs font-bold text-[#111113]"
          >
            登录 / 注册账号
          </button>
        </div>
      ) : detail ? (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() => setDetail(null)}
              className="text-xs font-medium text-[#E0A458] hover:underline"
            >
              ← 返回我的作业列表
            </button>
            <button
              type="button"
              onClick={() => launchShortCode(detail.shortCode)}
              className="rounded-lg border border-white/15 bg-[#18181A] px-3 py-1.5 text-xs text-[#F8F7F4]/80 hover:border-[#E0A458]"
            >
              重新作答
            </button>
          </div>

          <div className="rounded-xl border border-white/10 bg-[#18181A] p-5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-[#F8F7F4]">{detail.assignmentTitle}</h2>
              <span className="font-mono text-sm font-bold text-[#E0A458]">
                {detail.earnedMarks} / {detail.totalMarks} ({detail.percentage}% · {detail.estimatedGrade})
              </span>
            </div>
            <div className="text-xs text-[#F8F7F4]/60">
              布置老师：{detail.teacherName} · {detail.teacherReviewed ? '老师已批改' : '待老师批改'}
            </div>
            {detail.teacherComment && (
              <div className="mt-2 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-3 text-xs text-emerald-200">
                老师总评语：{detail.teacherComment}
              </div>
            )}
          </div>

          <div className="space-y-3">
            {detail.answers.map((a, idx) => (
              <div key={a.id} className="rounded-xl border border-white/10 bg-[#18181A] p-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-semibold text-[#E0A458]">
                    Q{idx + 1} · {a.paperCode} Q{a.questionNumber}
                    {a.subPart ?? ''} [{a.marks} 分]
                  </span>
                  {a.type === 'mcq' ? (
                    <span className={`text-xs font-semibold ${a.correct ? 'text-emerald-300' : 'text-red-300'}`}>
                      {a.correct ? '正确' : `错误 · 选 ${a.choice || '空'} / 答案 ${a.correctOption ?? '—'}`}
                    </span>
                  ) : (
                    <span className="font-mono text-xs font-semibold text-[#E0A458]">
                      得分：{(a.teacherScore ?? a.awardedMarks) ?? '待评分'} / {a.marks}
                    </span>
                  )}
                </div>
                {a.text && <div className="text-xs text-[#F8F7F4]/85">文字作答：{a.text}</div>}
                {a.photoUrl && (
                  <img
                    src={a.photoUrl}
                    alt="手写答卷"
                    className="max-h-72 rounded-lg border border-white/10 bg-white object-contain"
                  />
                )}
                {a.aiFeedback && (
                  <div className="rounded-lg bg-white/[0.04] p-2.5 text-xs text-[#F8F7F4]/80">
                    批改参考：{a.aiFeedback}
                  </div>
                )}
                {a.teacherNote && (
                  <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-2.5 text-xs text-emerald-200">
                    老师批注：{a.teacherNote}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs text-[#F8F7F4]/60">共 {subs.length} 份已提交云端作业</span>
            <button
              type="button"
              onClick={fetchMySubmissions}
              className="inline-flex items-center gap-1 text-xs text-[#E0A458] hover:underline"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              刷新
            </button>
          </div>

          {loadingSubs || loadingDetail ? (
            <div className="rounded-xl border border-white/10 bg-[#18181A] p-8 text-center text-xs text-[#F8F7F4]/60">
              加载中…
            </div>
          ) : subs.length === 0 ? (
            <div className="rounded-xl border border-white/10 bg-[#18181A] p-8 text-center text-xs text-[#F8F7F4]/55">
              还没有已提交的云端作业记录。输入老师的 HW-... 作业码并交卷后会显示在这里。
            </div>
          ) : (
            subs.map((s) => (
              <div
                key={s._id}
                onClick={() => openDetail(s._id)}
                className="cursor-pointer rounded-xl border border-white/10 bg-[#18181A] p-4 transition-colors hover:border-[#E0A458]/50"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <ClipboardCheck className="h-4 w-4 text-[#E0A458]" />
                    <span className="text-sm font-semibold text-[#F8F7F4]">{s.assignmentTitle}</span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        s.teacherReviewed
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : 'bg-amber-500/15 text-amber-300'
                      }`}
                    >
                      {s.teacherReviewed ? '老师已批改' : '待批改'}
                    </span>
                  </div>
                  <div className="font-mono text-sm font-bold text-[#E0A458]">
                    {s.earnedMarks}/{s.totalMarks} ({s.percentage}% · {s.estimatedGrade})
                  </div>
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-4 text-xs text-[#F8F7F4]/55">
                  <span>老师：{s.teacherName}</span>
                  {s.className && <span>班级：{s.className}</span>}
                  <span className="inline-flex items-center gap-1">
                    <Clock className="h-3 w-3" />
                    用时 {Math.round(s.usedSeconds / 60)} 分钟
                  </span>
                  <span className="inline-flex items-center gap-1">
                    {s.teacherReviewed ? <CheckCircle2 className="h-3 w-3 text-emerald-300" /> : <FileCheck2 className="h-3 w-3" />}
                    点击查看逐题批改明细
                  </span>
                </div>
                {s.teacherComment && (
                  <div className="mt-2 rounded-lg bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">
                    老师总评语：{s.teacherComment}
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      <AiModelConfigModal
        mode="modal"
        isOpen={aiModalOpen}
        onClose={() => setAiModalOpen(false)}
        authToken={authToken}
      />
    </div>
  );
}
