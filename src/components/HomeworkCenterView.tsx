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
import { formatQuestionTitle } from '../utils/paper.ts';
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
      <div className="flex flex-col justify-between gap-3 border-b border-white/[0.06] pb-4 sm:flex-row sm:items-center">
        <div className="space-y-2">
          <h1 className="text-xl font-bold tracking-tight text-[#f5f4f0] sm:text-2xl">
            作业中心
          </h1>
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            <span className="rounded-md border border-[#e0a458]/30 bg-[#e0a458]/10 px-2 py-0.5 font-mono text-[#f0c48a]">
              1 输入 HW- / CHEM9701-
            </span>
            <span className="text-[#5c5c64]">→</span>
            <span className="rounded-md border border-white/[0.08] bg-[#141416] px-2 py-0.5 text-[#c9c9cf]">
              2 作答提交
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setAiModalOpen(true)}
            className="px-3 py-1.5 text-xs font-medium hover:bg-[#e0a458]/20 whitespace-nowrap mp-pill"
          >
            模型配置 / 同步小程序
          </button>
          <div className="mp-tabs">
            <button
              type="button"
              onClick={() => {
                setTab('code');
                setDetail(null);
              }}
              className={`mp-tab ${tab === 'code' ? 'mp-tab-on' : ''}`}
            >
              输入作业码
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('history');
                setDetail(null);
              }}
              className={`mp-tab ${tab === 'history' ? 'mp-tab-on' : ''}`}
            >
              我的作业
            </button>
          </div>
        </div>
      </div>

      {tab === 'code' ? (
        <div className="mp-card space-y-4 p-5 sm:p-6">
          <div>
            <label className="block text-xs font-medium text-[#a8a8ae]">
              输入云端作业码（HW-XXXXXX）或离线口令（CHEM9701-...）
            </label>
            <textarea
              rows={3}
              value={inputCode}
              onChange={(e) => {
                setInputCode(e.target.value);
                setCodeError(null);
              }}
              placeholder="HW-XXXXXX 或 CHEM9701-..."
              className="mt-2 w-full rounded-xl border border-white/10 bg-[#141416] p-3 font-mono text-xs text-[#f8f7f4] placeholder:text-[#7f7f88] focus:border-[#e0a458] focus:outline-none"
            />
          </div>

          {detectedShortCode && (
            <div className="mp-banner flex flex-wrap items-center justify-between gap-3 p-4">
              <div>
                <div className="inline-flex items-center rounded-md bg-[#e0a458] px-2 py-0.5 font-mono text-[11px] font-bold text-[#1a1208]">
                  已识别 {detectedShortCode}
                </div>
                <div className="mt-1.5 text-xs text-[#c9c9cf]">
                  支持手写板或拍照作答，交卷后自动提交给老师批改。
                </div>
              </div>
              <button
                type="button"
                disabled={loadingCode}
                onClick={() => launchShortCode(detectedShortCode)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs mp-btn-primary"
              >
                {loadingCode ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
                开始作业
              </button>
            </div>
          )}

          {detectedOffline && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-[#58c88c]/40 bg-[#58c88c]/10 p-4">
              <div>
                <div className="font-mono text-xs font-bold text-[#7fe0af]">
                  已识别离线作业：{detectedOffline.title}
                </div>
                {detectedOffline.teacherNote && (
                  <div className="mt-1 text-xs text-[#c9c9cf]">
                    老师说明：{detectedOffline.teacherNote}
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => onLaunchOfflineAssignment(detectedOffline)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#58c88c] px-4 py-2 text-xs font-bold text-[#0b1811]"
              >
                <Play className="h-3.5 w-3.5" />
                立即开始
              </button>
            </div>
          )}

          {codeError && (
            <div className="rounded-xl border border-[#ff7878]/35 bg-[#ff7878]/10 px-4 py-2.5 text-xs text-[#ff9b9b]">
              {codeError}
            </div>
          )}
        </div>
      ) : !authToken ? (
        <div className="mp-card space-y-3 p-8 text-center">
          <p className="text-sm text-[#a8a8ae]">请先登录后查看你提交过的云端作业与老师批改评语。</p>
          <button
            type="button"
            onClick={onRequireLogin}
            className="px-5 py-2 text-xs mp-btn-primary"
          >
            微信登录 / 同步账号
          </button>
        </div>
      ) : detail ? (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={() => setDetail(null)}
              className="text-xs font-semibold text-[#e0a458] hover:underline"
            >
              ← 返回我的作业
            </button>
            <button
              type="button"
              onClick={() => launchShortCode(detail.shortCode)}
              className="px-3 py-1.5 text-xs font-medium mp-btn-ghost"
            >
              重新进入作答
            </button>
          </div>

          <div className="mp-card space-y-2 border-[#e0a458]/35 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-bold text-[#f5f4f0]">{detail.assignmentTitle}</h2>
              <span className="font-mono text-sm font-bold text-[#7fe0af]">
                {detail.earnedMarks} / {detail.totalMarks} ({detail.percentage}% · {detail.estimatedGrade})
              </span>
            </div>
            <div className="text-xs text-[#a8a8ae]">
              布置老师：{detail.teacherName} · {detail.teacherReviewed ? '老师已批改' : '待老师批改'}
            </div>
            {detail.teacherComment && (
              <div className="mt-2 rounded-xl bg-[#58c88c]/10 p-3 text-xs text-[#7fe0af]">
                老师总评语：{detail.teacherComment}
              </div>
            )}
          </div>

          <div className="space-y-3">
            {detail.answers.map((a, idx) => {
              const qt = formatQuestionTitle(a.paperCode, a.questionNumber, a.subPart);
              return (
                <div key={a.id} className="mp-card space-y-2 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-md bg-[#e0a458] px-2 py-0.5 font-mono text-[11px] font-bold text-[#1a1208]">
                        Q{idx + 1} · {qt.title}
                      </span>
                      {qt.yearTag && <span className="mp-year-pill">{qt.yearTag}</span>}
                      <span className="text-xs text-[#8a8a8f]">[{a.marks} 分]</span>
                    </div>
                    {a.type === 'mcq' ? (
                      <span className={`text-xs font-semibold ${a.correct ? 'text-[#7fe0af]' : 'text-[#ff9b9b]'}`}>
                        {a.correct ? '对' : `错 · 选 ${a.choice || '空'} / 答案 ${a.correctOption ?? '—'}`}
                      </span>
                    ) : (
                      <span className="font-mono text-xs font-semibold text-[#e0a458]">
                        得分：{(a.teacherScore ?? a.awardedMarks) ?? '待评分'} / {a.marks}
                      </span>
                    )}
                  </div>
                  {a.text && <div className="text-xs text-[#c9c9cf]">我的文字作答：{a.text}</div>}
                  {a.photoUrl && (
                    <img
                      src={a.photoUrl}
                      alt="手写答卷"
                      className="max-h-72 rounded-xl border border-white/10 bg-[#f8f7f4] object-contain"
                    />
                  )}
                  {a.aiFeedback && (
                    <div className="rounded-xl bg-white/[0.04] p-2.5 text-xs text-[#c9c9cf]">
                      AI 批改参考：{a.aiFeedback}
                    </div>
                  )}
                  {a.teacherNote && (
                    <div className="rounded-xl bg-[#58c88c]/10 p-2.5 text-xs text-[#7fe0af]">
                      老师批注：{a.teacherNote}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs text-[#8a8a8f]">共 {subs.length} 份已提交云端作业</span>
            <button
              type="button"
              onClick={fetchMySubmissions}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#e0a458] hover:underline"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              刷新
            </button>
          </div>

          {loadingSubs || loadingDetail ? (
            <div className="mp-card p-8 text-center text-xs text-[#8a8a8f]">
              加载中…
            </div>
          ) : subs.length === 0 ? (
            <div className="mp-card p-8 text-center text-xs text-[#8a8a8f]">
              还没有已提交的云端作业记录。输入老师的 HW-... 作业码并交卷后会显示在这里。
            </div>
          ) : (
            subs.map((s) => (
              <div
                key={s._id}
                onClick={() => openDetail(s._id)}
                className="mp-card cursor-pointer border-[#e0a458]/25 p-4 transition-colors hover:border-[#e0a458]/60"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <ClipboardCheck className="h-4 w-4 text-[#e0a458]" />
                    <span className="text-sm font-bold text-[#f5f4f0]">{s.assignmentTitle}</span>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
                        s.teacherReviewed
                          ? 'bg-[#58c88c]/15 text-[#7fe0af]'
                          : 'bg-[#e0a458]/15 text-[#f0c48a]'
                      }`}
                    >
                      {s.teacherReviewed ? '老师已批改' : '待老师批改'}
                    </span>
                  </div>
                  <div className="font-mono text-sm font-bold text-[#e0a458]">
                    {s.earnedMarks}/{s.totalMarks} ({s.percentage}% · {s.estimatedGrade})
                  </div>
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-4 text-xs text-[#8a8a8f]">
                  <span>{s.teacherName}{s.className ? ` · ${s.className}` : ''}</span>
                  <span className="inline-flex items-center gap-1">
                    <Clock className="h-3 w-3" />
                    用时 {Math.round(s.usedSeconds / 60)} 分钟
                  </span>
                  <span className="inline-flex items-center gap-1 text-[#c9c9cf]">
                    {s.teacherReviewed ? <CheckCircle2 className="h-3 w-3 text-[#7fe0af]" /> : <FileCheck2 className="h-3 w-3" />}
                    查看详情
                  </span>
                </div>
                {s.teacherComment && (
                  <div className="mt-2 rounded-xl bg-[#58c88c]/10 px-3 py-2 text-xs text-[#7fe0af]">
                    老师评语：{s.teacherComment}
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
