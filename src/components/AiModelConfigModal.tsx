import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Eye,
  Loader2,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  TEXT_MODEL_PRESETS,
  VISION_MODEL_PRESETS,
  clearWebAiConfig,
  encodeMiniSyncCode,
  loadWebAiConfig,
  saveWebAiConfig,
  supportsVisionModelClient,
  type WebAiConfig,
} from '../utils/webAiConfig.ts';

interface AiModelConfigModalProps {
  /** 'modal' renders an overlay dialog; 'inline' renders embedded card inside TeacherWorkspaceView */
  mode?: 'modal' | 'inline';
  isOpen?: boolean;
  onClose?: () => void;
  authToken?: string | null;
  isTeacher?: boolean;
  onConfigSaved?: (cfg: WebAiConfig) => void;
}

export function AiModelConfigModal({
  mode = 'modal',
  isOpen = true,
  onClose,
  authToken = null,
  isTeacher = false,
  onConfigSaved,
}: AiModelConfigModalProps) {
  const [cfg, setCfg] = useState<WebAiConfig>(() => loadWebAiConfig());
  const [testingText, setTestingText] = useState(false);
  const [testingVision, setTestingVision] = useState(false);
  const [saving, setSaving] = useState(false);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [serverMasked, setServerMasked] = useState<{
    apiKeyMasked?: string;
    visionApiKeyMasked?: string;
  } | null>(null);
  const [syncScope, setSyncScope] = useState<'student' | 'teacher'>(
    isTeacher ? 'teacher' : 'student'
  );
  const [syncCodePreview, setSyncCodePreview] = useState('');

  useEffect(() => {
    setSyncScope(isTeacher ? 'teacher' : 'student');
  }, [isTeacher]);

  useEffect(() => {
    if (mode === 'modal' && !isOpen) return;
    setCfg(loadWebAiConfig());
    setBanner(null);
    setSyncCodePreview('');
    if (authToken) {
      const url = isTeacher
        ? '/api/classroom/teacher/ai-config'
        : '/api/classroom/user/ai-config';
      fetch(url, {
        headers: { Authorization: `Bearer ${authToken}` },
      })
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (!data) return;
          setServerMasked({
            apiKeyMasked: data.apiKeyMasked,
            visionApiKeyMasked: data.visionApiKeyMasked,
          });
          setCfg((prev) => ({
            text: {
              baseUrl: prev.text.baseUrl || data.baseUrl || '',
              apiKey: prev.text.apiKey || '',
              model: prev.text.model || data.model || '',
            },
            vision: {
              baseUrl: prev.vision.baseUrl || data.visionBaseUrl || '',
              apiKey: prev.vision.apiKey || '',
              model: prev.vision.model || data.visionModel || '',
            },
          }));
        })
        .catch(() => {});
    }
  }, [mode, isOpen, authToken, isTeacher]);

  if (mode === 'modal' && !isOpen) return null;

  const visionModelValid =
    !cfg.vision.model.trim() || supportsVisionModelClient(cfg.vision.model.trim());

  async function handleTestModel(kind: 'text' | 'vision') {
    setBanner(null);
    const baseUrl =
      kind === 'text' ? cfg.text.baseUrl : cfg.vision.baseUrl || cfg.text.baseUrl;
    const apiKey =
      kind === 'text' ? cfg.text.apiKey : cfg.vision.apiKey || cfg.text.apiKey;
    const model = kind === 'text' ? cfg.text.model : cfg.vision.model;

    if (kind === 'vision' && !visionModelValid) {
      setBanner({
        type: 'err',
        text: `视觉模型「${cfg.vision.model}」不支持图片识别，请改用 qwen4-max / gemini-2.5-flash / gpt-4o-mini`,
      });
      return;
    }

    if (kind === 'text') setTestingText(true);
    else setTestingVision(true);

    try {
      const resp = await fetch('/api/ai/test-model', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ baseUrl, apiKey, model }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error || '测试失败');
      setBanner({
        type: 'ok',
        text: `${kind === 'text' ? '语言模型' : '视觉模型'} ${data.model} 连接测试成功！`,
      });
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : '测试失败',
      });
    } finally {
      setTestingText(false);
      setTestingVision(false);
    }
  }

  async function handleSave() {
    setBanner(null);
    if (!visionModelValid) {
      setBanner({
        type: 'err',
        text: `视觉模型「${cfg.vision.model}」不支持图片识别，请更换后再保存。`,
      });
      return;
    }
    setSaving(true);
    const saved = saveWebAiConfig(cfg);
    setCfg(saved);
    onConfigSaved?.(saved);

    if (authToken) {
      const endpoint = isTeacher
        ? '/api/classroom/teacher/ai-config'
        : '/api/classroom/user/ai-config';
      try {
        const resp = await fetch(endpoint, {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${authToken}`,
          },
          body: JSON.stringify({
            baseUrl: saved.text.baseUrl,
            apiKey: saved.text.apiKey,
            model: saved.text.model,
            visionModel: saved.vision.model,
            visionBaseUrl: saved.vision.baseUrl,
            visionApiKey: saved.vision.apiKey,
          }),
        });
        const data = await resp.json();
        if (!resp.ok) throw new Error(data.error || '同步服务端失败');
        setServerMasked({
          apiKeyMasked: data.apiKeyMasked,
          visionApiKeyMasked: data.visionApiKeyMasked,
        });
        setBanner({
          type: 'ok',
          text: isTeacher
            ? '双模型配置已保存至本机并同步到教师服务端！'
            : '双模型配置已保存至本机并同步到个人云端账号！',
        });
      } catch (err) {
        setBanner({
          type: 'err',
          text: `已保存到浏览器本机，但同步服务端失败：${
            err instanceof Error ? err.message : '未知错误'
          }`,
        });
      } finally {
        setSaving(false);
      }

      // 已绑定微信时，直接写入云开发 grading_configs：小程序无需再粘贴 GRD1-... 同步码
      void fetch('/api/auth/wechat-bridge/grading-config', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({
          baseUrl: saved.text.baseUrl,
          apiKey: saved.text.apiKey,
          model: saved.text.model,
          visionModel: saved.vision.model,
          visionBaseUrl: saved.vision.baseUrl,
          visionApiKey: saved.vision.apiKey,
        }),
      })
        .then(async (resp) => {
          if (!resp.ok) return;
          const data = (await resp.json()) as { ok?: boolean };
          if (!data?.ok) return;
          setBanner((prev) =>
            prev && prev.type === 'ok'
              ? { type: 'ok', text: `${prev.text} 已同步到微信小程序。` }
              : prev
          );
        })
        .catch(() => {
          // 未绑定微信或云端不可用时静默降级，仍然保留同步码方式
        });
    } else {
      setSaving(false);
      setBanner({ type: 'ok', text: '双模型配置已保存到当前浏览器（登录后可同步到后端）！' });
    }
  }

  async function handleClear() {
    clearWebAiConfig();
    const blank = loadWebAiConfig();
    setCfg(blank);
    setSyncCodePreview('');
    onConfigSaved?.(blank);
    if (authToken) {
      const endpoint = isTeacher
        ? '/api/classroom/teacher/ai-config'
        : '/api/classroom/user/ai-config';
      await fetch(endpoint, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${authToken}`,
        },
        body: JSON.stringify({ clear: true }),
      }).catch(() => {});
      setServerMasked(null);
    }
    setBanner({ type: 'ok', text: '已清空导入的模型配置。' });
  }

  function handleGenerateSyncCode() {
    setBanner(null);
    if (!cfg.text.baseUrl.trim() || !cfg.text.apiKey.trim() || !cfg.text.model.trim()) {
      setBanner({
        type: 'err',
        text: '请先填写语言模型的接口地址、API Key 和模型名称，再生成小程序同步码。',
      });
      return;
    }
    if (!visionModelValid) {
      setBanner({
        type: 'err',
        text: `视觉模型「${cfg.vision.model}」不支持图片识别，请更换后再生成同步码。`,
      });
      return;
    }
    const saved = saveWebAiConfig(cfg);
    setCfg(saved);
    onConfigSaved?.(saved);
    const code = encodeMiniSyncCode(saved, syncScope);
    setSyncCodePreview(code);
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(code).catch(() => {});
    }
    setBanner({
      type: 'ok',
      text: `已生成并复制${syncScope === 'teacher' ? '教师端' : '学生端'}小程序同步码！`,
    });
  }

  const content = (
    <div className="space-y-4">
      {banner && (
        <div
          className={`rounded-xl border px-4 py-2.5 text-xs ${
            banner.type === 'ok'
              ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
              : 'border-red-500/35 bg-red-500/10 text-red-300'
          }`}
        >
          {banner.text}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* 语言模型 */}
        <div className="rounded-xl border border-white/10 bg-[#141416] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-[#E0A458]" />
              <span className="text-sm font-semibold">语言模型 · 文字作答</span>
            </div>
            <button
              type="button"
              disabled={testingText}
              onClick={() => handleTestModel('text')}
              className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-[#18181A] px-2.5 py-1 text-[11px] text-[#F8F7F4]/80 hover:border-[#E0A458]"
            >
              {testingText ? <Loader2 className="h-3 w-3 animate-spin" /> : <CheckCircle2 className="h-3 w-3 text-emerald-300" />}
              测试连接
            </button>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {TEXT_MODEL_PRESETS.map((p) => {
              const active =
                cfg.text.model === p.models[0] &&
                (!cfg.text.baseUrl || cfg.text.baseUrl === p.baseUrl);
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() =>
                    setCfg((prev) => ({
                      ...prev,
                      text: { ...prev.text, baseUrl: p.baseUrl, model: p.models[0] },
                    }))
                  }
                  className={`rounded-full border px-2.5 py-1 text-[11px] transition-colors ${
                    active
                      ? 'border-[#E0A458] bg-[#E0A458]/15 text-[#E0A458] font-medium'
                      : 'border-white/12 bg-[#18181A] text-[#F8F7F4]/75 hover:border-[#E0A458] hover:text-[#E0A458]'
                  }`}
                >
                  {p.label}
                </button>
              );
            })}
          </div>

          <div>
            <label className="block text-[11px] text-[#F8F7F4]/55">接口地址 (Base URL)</label>
            <input
              type="text"
              value={cfg.text.baseUrl}
              onChange={(e) =>
                setCfg((prev) => ({ ...prev, text: { ...prev.text, baseUrl: e.target.value } }))
              }
              placeholder="https://api.deepseek.com/v1"
              className="mt-1 w-full rounded-lg border border-white/12 bg-[#111113] px-3 py-2 font-mono text-xs text-[#F8F7F4]"
            />
          </div>

          <div>
            <label className="block text-[11px] text-[#F8F7F4]/55">
              API Key{' '}
              {serverMasked?.apiKeyMasked && !cfg.text.apiKey
                ? `（已存 ${serverMasked.apiKeyMasked}，留空保持不变）`
                : ''}
            </label>
            <input
              type="password"
              value={cfg.text.apiKey}
              onChange={(e) =>
                setCfg((prev) => ({ ...prev, text: { ...prev.text, apiKey: e.target.value } }))
              }
              placeholder="sk-..."
              className="mt-1 w-full rounded-lg border border-white/12 bg-[#111113] px-3 py-2 font-mono text-xs text-[#F8F7F4]"
            />
          </div>

          <div>
            <label className="block text-[11px] text-[#F8F7F4]/55">模型名</label>
            <input
              type="text"
              value={cfg.text.model}
              onChange={(e) =>
                setCfg((prev) => ({ ...prev, text: { ...prev.text, model: e.target.value } }))
              }
              placeholder="deepseek-chat / qwen-plus / gemini-2.5-flash"
              className="mt-1 w-full rounded-lg border border-white/12 bg-[#111113] px-3 py-2 font-mono text-xs text-[#F8F7F4]"
            />
          </div>
        </div>

        {/* 视觉模型 */}
        <div className="rounded-xl border border-white/10 bg-[#141416] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Eye className="h-4 w-4 text-emerald-300" />
              <span className="text-sm font-semibold">视觉模型 · 手写图</span>
            </div>
            <button
              type="button"
              disabled={testingVision}
              onClick={() => handleTestModel('vision')}
              className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-[#18181A] px-2.5 py-1 text-[11px] text-[#F8F7F4]/80 hover:border-emerald-400"
            >
              {testingVision ? <Loader2 className="h-3 w-3 animate-spin" /> : <CheckCircle2 className="h-3 w-3 text-emerald-300" />}
              测试连接
            </button>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {VISION_MODEL_PRESETS.map((p) => {
              const active =
                cfg.vision.model === p.models[0] &&
                (!cfg.vision.baseUrl || cfg.vision.baseUrl === p.baseUrl);
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() =>
                    setCfg((prev) => ({
                      ...prev,
                      vision: { ...prev.vision, baseUrl: p.baseUrl, model: p.models[0] },
                    }))
                  }
                  className={`rounded-full border px-2.5 py-1 text-[11px] transition-colors ${
                    active
                      ? 'border-emerald-400 bg-emerald-400/15 text-emerald-300 font-medium'
                      : 'border-white/12 bg-[#18181A] text-[#F8F7F4]/75 hover:border-emerald-400 hover:text-emerald-300'
                  }`}
                >
                  {p.label}
                </button>
              );
            })}
          </div>

          <div>
            <label className="block text-[11px] text-[#F8F7F4]/55">
              接口地址（可选，留空复用左侧）
            </label>
            <input
              type="text"
              value={cfg.vision.baseUrl}
              onChange={(e) =>
                setCfg((prev) => ({ ...prev, vision: { ...prev.vision, baseUrl: e.target.value } }))
              }
              placeholder="留空则复用语言模型接口地址"
              className="mt-1 w-full rounded-lg border border-white/12 bg-[#111113] px-3 py-2 font-mono text-xs text-[#F8F7F4]"
            />
          </div>

          <div>
            <label className="block text-[11px] text-[#F8F7F4]/55">
              API Key{' '}
              {serverMasked?.visionApiKeyMasked && !cfg.vision.apiKey
                ? `（已存 ${serverMasked.visionApiKeyMasked}）`
                : '（可选，留空复用左侧）'}
            </label>
            <input
              type="password"
              value={cfg.vision.apiKey}
              onChange={(e) =>
                setCfg((prev) => ({ ...prev, vision: { ...prev.vision, apiKey: e.target.value } }))
              }
              placeholder="留空则复用语言模型 Key"
              className="mt-1 w-full rounded-lg border border-white/12 bg-[#111113] px-3 py-2 font-mono text-xs text-[#F8F7F4]"
            />
          </div>

          <div>
            <label className="block text-[11px] text-[#F8F7F4]/55">模型名</label>
            <input
              type="text"
              value={cfg.vision.model}
              onChange={(e) =>
                setCfg((prev) => ({ ...prev, vision: { ...prev.vision, model: e.target.value } }))
              }
              placeholder="qwen4-max / gemini-2.5-flash / gpt-4o-mini"
              className={`mt-1 w-full rounded-lg border bg-[#111113] px-3 py-2 font-mono text-xs text-[#F8F7F4] ${
                visionModelValid ? 'border-white/12' : 'border-red-500/60'
              }`}
            />
            {!visionModelValid && (
              <p className="mt-1 text-[11px] text-red-300">
                该模型名不支持图像识别，请改用 qwen4-max / gemini-2.5-flash / gpt-4o-mini。
              </p>
            )}
          </div>
        </div>
      </div>

      {/* 同步至微信小程序自动批改 */}
      <div className="rounded-xl border border-[#52B788]/30 bg-[#52B788]/10 p-4 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-xs font-semibold text-[#52B788]">
              同步至微信小程序「自动批改服务」
            </div>
            <p className="mt-0.5 text-[11px] text-[#F8F7F4]/70">
              生成同步码后，在小程序「我的 → 自动批改服务」或「教师工作台 → 同步网页批改配置」粘贴即可。
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={syncScope}
              onChange={(e) => setSyncScope(e.target.value as 'student' | 'teacher')}
              className="rounded-lg border border-white/15 bg-[#141416] px-2.5 py-1.5 text-xs text-[#F8F7F4]"
            >
              <option value="student">学生个人配置</option>
              <option value="teacher">教师工作台配置</option>
            </select>
            <button
              type="button"
              onClick={handleGenerateSyncCode}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#52B788] px-3 py-1.5 text-xs font-semibold text-[#111113] hover:opacity-90"
            >
              <Copy className="h-3.5 w-3.5" />
              生成并复制小程序同步码
            </button>
          </div>
        </div>
        {syncCodePreview && (
          <textarea
            readOnly
            rows={2}
            value={syncCodePreview}
            onClick={(e) => (e.target as HTMLTextAreaElement).select()}
            className="w-full rounded-lg border border-[#52B788]/35 bg-[#111113] p-2 font-mono text-[11px] text-[#7fe0af]"
          />
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <button
          type="button"
          onClick={handleClear}
          className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/30 bg-red-500/10 px-3.5 py-2 text-xs text-red-300 hover:bg-red-500/15"
        >
          <Trash2 className="h-3.5 w-3.5" />
          清除配置
        </button>
        <div className="flex items-center gap-2">
          {mode === 'modal' && onClose && (
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-white/15 bg-[#18181A] px-4 py-2 text-xs text-[#F8F7F4]/80"
            >
              关闭
            </button>
          )}
          <button
            type="button"
            disabled={saving}
            onClick={handleSave}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#E0A458] px-4 py-2 text-xs font-bold text-[#111113] hover:bg-[#EBB66E] disabled:opacity-50"
          >
            {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {authToken
              ? isTeacher
                ? '保存并同步到教师端'
                : '保存并同步到账号'
              : '保存模型配置'}
          </button>
        </div>
      </div>
    </div>
  );

  if (mode === 'inline') {
    return (
      <div className="rounded-xl border border-white/10 bg-[#18181A] p-6">
        <h2 className="text-base font-semibold text-[#F8F7F4]">配置批改模型</h2>
        <p className="mt-1 mb-4 text-xs text-[#F8F7F4]/60">
          纯文字作答调用语言模型，手写照片/黑板图调用视觉模型。
        </p>
        {content}
      </div>
    );
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <div
        className="max-h-[90vh] w-full max-w-4xl overflow-y-auto rounded-xl border border-white/15 bg-[#18181A] p-6 text-[#F8F7F4] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between border-b border-white/10 pb-3">
          <div>
            <h2 className="text-base font-semibold">配置批改模型</h2>
            <p className="mt-0.5 text-xs text-[#F8F7F4]/55">
              配置语言模型（文字）与视觉模型（手写图），可一键生成同步码给小程序
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-white/12 p-1.5 text-[#F8F7F4]/70 hover:text-[#F8F7F4]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        {content}
      </div>
    </div>
  );
}
