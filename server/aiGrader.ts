import { GoogleGenAI, Type } from '@google/genai';

export type GradingProviderId = 'deepseek' | 'openai-compatible' | 'gemini';

export interface GradingProviderInfo {
  id: GradingProviderId;
  label: string;
  model: string;
  configured: boolean;
  supportsVision: boolean;
}

export interface CustomModelConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
  label?: string;
}

export interface CustomVisionConfig {
  baseUrl?: string;
  apiKey?: string;
  model: string;
  label?: string;
}

export interface GradeStructuredInput {
  promptEn: string;
  markSchemePoints: string[];
  modelAnswer?: string;
  explanationEn?: string;
  maxMarks: number;
  studentAnswer: string;
  studentImageBase64?: string; // Raw base64 (without data:... prefix) or full data URL
  studentImageMimeType?: string;
  preferredProvider?: GradingProviderId | 'auto';
  textConfig?: CustomModelConfig;
  visionConfig?: CustomVisionConfig;
}

export interface GradeStructuredOutput {
  awardedMarks: number;
  feedbackZh: string;
  matchedPoints: string[];
  missedPoints: string[];
  providerId: string;
  providerLabel: string;
  model: string;
  usedImage?: boolean;
  imageHasWork?: boolean;
}

export function supportsVisionModel(model: string): boolean {
  return /(gpt-4o|gpt-4\.1|gpt-4-turbo|gpt-5|o4|vision|vl|omni|gemini|claude|pixtral|llava|internvl|glm-4v|qvq|qwen4|qwen-4)/i.test(
    String(model || '')
  );
}

export function isPrivateOrBlockedHost(hostname: string): boolean {
  const host = String(hostname || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (
    host === 'localhost' ||
    host === '0.0.0.0' ||
    host === '::' ||
    host === '::1' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localhost')
  ) {
    return true;
  }
  if (/^(fc|fd|fe8|fe9|fea|feb)/i.test(host) || /^::ffff:/i.test(host)) return true;
  const m = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }
  return false;
}

export function validateAiEndpoint(baseUrl: string): string {
  const base = String(baseUrl || '').trim().replace(/\/+$/, '');
  if (!base) throw new Error('缺少模型接口地址 (baseUrl)');
  const full = /\/chat\/completions$/.test(base) ? base : `${base}/chat/completions`;
  let parsed: URL;
  try {
    parsed = new URL(full);
  } catch {
    throw new Error('模型接口地址格式不正确');
  }
  const allowLocal = process.env.ALLOW_LOCAL_AI === '1';
  if (parsed.protocol !== 'https:' && !(allowLocal && parsed.protocol === 'http:')) {
    throw new Error('仅支持 https:// 模型接口地址');
  }
  if (!allowLocal && isPrivateOrBlockedHost(parsed.hostname)) {
    throw new Error('安全策略不允许访问内网或本地地址');
  }
  return parsed.toString();
}

function isRealSecret(val: string | undefined): val is string {
  if (!val) return false;
  const trimmed = val.trim();
  if (!trimmed) return false;
  return !/^(MY_|CHANGE_ME|YOUR_|PLACEHOLDER)/i.test(trimmed);
}

function getDeepSeekConfig() {
  const apiKey = process.env.DEEPSEEK_API_KEY;
  if (!isRealSecret(apiKey)) return null;
  const baseUrl = (process.env.DEEPSEEK_BASE_URL || 'https://api.deepseek.com/v1').trim();
  const model = (process.env.DEEPSEEK_MODEL || 'deepseek-chat').trim();
  return { apiKey: apiKey.trim(), baseUrl, model };
}

function getOpenAiCompatibleConfig() {
  const apiKey = process.env.GRADING_AI_API_KEY;
  if (!isRealSecret(apiKey)) return null;
  const baseUrl = (
    process.env.GRADING_AI_BASE_URL || 'https://api.deepseek.com/v1'
  ).trim();
  const model = (process.env.GRADING_AI_MODEL || 'deepseek-chat').trim();
  const label = (process.env.GRADING_AI_LABEL || '外部 OpenAI 兼容 AI').trim();
  return { apiKey: apiKey.trim(), baseUrl, model, label };
}

function getGeminiConfig() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!isRealSecret(apiKey)) return null;
  return { apiKey: apiKey.trim(), model: 'gemini-4-hydrogen' };
}

export function getGradingProvidersStatus(): {
  defaultProvider: GradingProviderId | null;
  providers: GradingProviderInfo[];
} {
  const custom = getOpenAiCompatibleConfig();
  const deepseek = getDeepSeekConfig();
  const gemini = getGeminiConfig();

  const customSupportsVision = Boolean(custom && supportsVisionModel(custom.model));

  const providers: GradingProviderInfo[] = [
    {
      id: 'openai-compatible',
      label: custom?.label ?? '自定义 AI 接口 (OpenAI 兼容)',
      model: custom?.model ?? (process.env.GRADING_AI_MODEL || 'custom-model'),
      configured: Boolean(custom),
      supportsVision: customSupportsVision,
    },
    {
      id: 'deepseek',
      label: 'DeepSeek',
      model: deepseek?.model ?? (process.env.DEEPSEEK_MODEL || 'deepseek-chat'),
      configured: Boolean(deepseek),
      supportsVision: false,
    },
    {
      id: 'gemini',
      label: 'Gemini',
      model: gemini?.model ?? 'gemini-4-hydrogen',
      configured: Boolean(gemini),
      supportsVision: Boolean(gemini),
    },
  ];

  const envPreferred = (process.env.GRADING_AI_PROVIDER || 'auto').trim().toLowerCase();
  let defaultProvider: GradingProviderId | null = null;

  if (
    (envPreferred === 'openai-compatible' && custom) ||
    (envPreferred === 'deepseek' && deepseek) ||
    (envPreferred === 'gemini' && gemini)
  ) {
    defaultProvider = envPreferred;
  } else if (custom) {
    defaultProvider = 'openai-compatible';
  } else if (deepseek) {
    defaultProvider = 'deepseek';
  } else if (gemini) {
    defaultProvider = 'gemini';
  }

  return { defaultProvider, providers };
}

function extractFirstJsonObject(text: string): Record<string, unknown> | null {
  const s = String(text || '');
  let start = -1;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === '{') {
      if (depth === 0) start = i;
      depth += 1;
    } else if (ch === '}' && depth > 0) {
      depth -= 1;
      if (depth === 0 && start >= 0) {
        try {
          return JSON.parse(s.slice(start, i + 1)) as Record<string, unknown>;
        } catch {
          start = -1;
        }
      }
    }
  }
  return null;
}

export function extractJsonObject(raw: string): Record<string, unknown> | null {
  const withoutThink = String(raw || '').replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  const fenced = withoutThink.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const body = (fenced ? fenced[1] : withoutThink).trim();
  return extractFirstJsonObject(body) || extractFirstJsonObject(withoutThink);
}

function buildGradingPromptText(input: GradeStructuredInput, hasImage: boolean): string {
  const msLines = (input.markSchemePoints ?? []).filter((s) => s.trim().length > 0);
  return [
    `You are a strict CAIE A-Level Chemistry (9701) examiner grading a student's structured response.`,
    `Mark Scheme is only the scoring criteria, NOT the student's answer. Only award marks for content actually present in the student's text or handwritten photo.`,
    `Question:\n${input.promptEn}`,
    `Maximum Marks: ${input.maxMarks}`,
    msLines.length > 0
      ? `Official Mark Scheme Points:\n${msLines.join('\n')}`
      : 'Official Mark Scheme Points: (Not provided as text; grade using accurate CAIE 9701 chemistry criteria)',
    input.modelAnswer ? `Model Answer:\n${input.modelAnswer}` : '',
    input.explanationEn ? `Examiner Note:\n${input.explanationEn}` : '',
    input.studentAnswer?.trim()
      ? `Student Typed Answer:\n${input.studentAnswer.trim()}`
      : 'Student Typed Answer: (None — see attached handwritten answer photo)',
    hasImage
      ? 'An image of the student’s handwritten working / organic structural formula / mechanism curly arrows is attached. Carefully inspect all chemical equations, arrows, charges, lone pairs, dipoles, and calculation steps in the image. If the image is blank, blurry, unreadable, or shows no relevant chemistry work, set "imageHasWork": false and "awardedMarks": 0.'
      : '',
    `Task:`,
    `1. Award integer marks strictly from 0 to ${input.maxMarks} based on the official mark scheme points.`,
    `2. List which mark scheme points were matched ("matchedPoints") and which were missed ("missedPoints").`,
    `3. Write concise, helpful Chinese examiner feedback ("feedbackZh") explaining what earned marks and what keywords, state symbols, stoichiometry, curly arrows, or reasoning were missing.`,
    `4. Return ONLY valid JSON with exact keys: {"awardedMarks": number, "feedbackZh": string, "matchedPoints": string[], "missedPoints": string[]${
      hasImage ? ', "imageHasWork": boolean' : ''
    }}.`,
  ]
    .filter(Boolean)
    .join('\n\n');
}

function parseImagePayload(
  raw?: string,
  mimeHint?: string
): { mimeType: string; base64Data: string; dataUrl: string } | null {
  if (!raw || !raw.trim()) return null;
  const trimmed = raw.trim();
  const match = trimmed.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (match) {
    return { mimeType: match[1], base64Data: match[2], dataUrl: trimmed };
  }
  const mimeType = mimeHint && mimeHint.startsWith('image/') ? mimeHint : 'image/jpeg';
  return {
    mimeType,
    base64Data: trimmed,
    dataUrl: `data:${mimeType};base64,${trimmed}`,
  };
}

function normalizeOutput(
  parsed: Record<string, unknown> | null,
  input: GradeStructuredInput,
  meta: { providerId: string; providerLabel: string; model: string },
  hasImage: boolean
): GradeStructuredOutput {
  if (!parsed) {
    return {
      awardedMarks: 0,
      feedbackZh: 'AI 返回格式解析异常，请对照下方官方 Mark Scheme 自评得分。',
      matchedPoints: [],
      missedPoints: input.markSchemePoints ?? [],
      usedImage: hasImage,
      imageHasWork: hasImage,
      ...meta,
    };
  }
  const imageHasWork = hasImage ? parsed.imageHasWork !== false : true;
  const rawMarks = Number(parsed.awardedMarks);
  let awardedMarks = Number.isFinite(rawMarks)
    ? Math.max(0, Math.min(input.maxMarks, Math.round(rawMarks)))
    : 0;
  if (hasImage && !imageHasWork) awardedMarks = 0;

  const matchedPoints = Array.isArray(parsed.matchedPoints)
    ? parsed.matchedPoints.map(String)
    : [];
  const missedPoints = Array.isArray(parsed.missedPoints)
    ? parsed.missedPoints.map(String)
    : [];
  let feedbackZh =
    typeof parsed.feedbackZh === 'string' && parsed.feedbackZh.trim()
      ? parsed.feedbackZh.trim()
      : '已完成对比批改，请结合下方 Mark Scheme 复核得分。';
  if (hasImage && !imageHasWork) {
    feedbackZh = `图片中没有看到可评分的作答，按 0 分处理。${feedbackZh}`;
  }

  return {
    awardedMarks,
    feedbackZh,
    matchedPoints,
    missedPoints,
    usedImage: hasImage,
    imageHasWork,
    ...meta,
  };
}

function friendlyHttpError(label: string, status: number, errBody: string): string {
  if (status === 401) return `${label}：API Key 无效或已过期（401）`;
  if (status === 402) return `${label}：账户余额不足或额度已用完（402）`;
  if (status === 404) return `${label}：模型名不存在或接口地址错误（404）：${errBody.slice(0, 140)}`;
  if (status === 429) return `${label}：请求过于频繁或触发限流（429），请稍后再试`;
  return `${label} API 返回 HTTP ${status}${errBody ? `: ${errBody.slice(0, 180)}` : ''}`;
}

export async function testModelConnection(cfg: {
  baseUrl: string;
  apiKey: string;
  model: string;
}): Promise<{ ok: true; model: string; reply: string }> {
  const baseUrl = String(cfg.baseUrl || '').trim();
  const apiKey = String(cfg.apiKey || '').trim();
  const model = String(cfg.model || '').trim();
  if (!baseUrl || !apiKey || !model) {
    throw new Error('接口地址、API Key、模型名都需要填写完整');
  }
  const endpoint = validateAiEndpoint(baseUrl);
  const resp = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model,
      max_tokens: 16,
      messages: [{ role: 'user', content: 'ping' }],
    }),
    signal: AbortSignal.timeout(25000),
  });
  const text = await resp.text().catch(() => '');
  if (!resp.ok) {
    throw new Error(friendlyHttpError('模型测试', resp.status, text));
  }
  let content = '';
  try {
    const parsed = JSON.parse(text) as { choices?: Array<{ message?: { content?: string } }> };
    content = parsed.choices?.[0]?.message?.content ?? '';
  } catch {
    content = text;
  }
  return { ok: true, model, reply: String(content).slice(0, 40) };
}

async function callOpenAiCompatibleGrader(
  cfg: { apiKey: string; baseUrl: string; model: string; label: string; providerId: string },
  input: GradeStructuredInput
): Promise<GradeStructuredOutput> {
  const endpoint = validateAiEndpoint(cfg.baseUrl);
  const parsedImg = parseImagePayload(input.studentImageBase64, input.studentImageMimeType);
  const hasImage = Boolean(parsedImg);
  const promptText = buildGradingPromptText(input, hasImage);
  const isReasoner = cfg.model.toLowerCase().includes('reasoner');

  async function sendRequest(useJsonFormat: boolean) {
    const userContent: unknown = parsedImg
      ? [
          { type: 'text', text: promptText },
          { type: 'image_url', image_url: { url: parsedImg.dataUrl } },
        ]
      : promptText;

    const payload: Record<string, unknown> = {
      model: cfg.model,
      messages: [
        {
          role: 'system',
          content:
            'You are a strict Cambridge International AS & A Level Chemistry (9701) examiner. Always respond with valid JSON only.',
        },
        { role: 'user', content: userContent },
      ],
      ...(isReasoner ? {} : { temperature: 0.1 }),
      ...(useJsonFormat ? { response_format: { type: 'json_object' } } : {}),
    };

    return fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cfg.apiKey}`,
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(45000),
    });
  }

  let resp = await sendRequest(!isReasoner);
  if (resp.status === 400 && !isReasoner) {
    resp = await sendRequest(false);
  }

  if (!resp.ok) {
    const errBody = await resp.text().catch(() => '');
    throw new Error(friendlyHttpError(cfg.label, resp.status, errBody));
  }

  const data = (await resp.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const content = data.choices?.[0]?.message?.content ?? '';
  const parsed = extractJsonObject(content);

  return normalizeOutput(
    parsed,
    input,
    {
      providerId: cfg.providerId,
      providerLabel: cfg.label,
      model: cfg.model,
    },
    hasImage
  );
}

async function callGeminiGrader(
  apiKey: string,
  model: string,
  input: GradeStructuredInput
): Promise<GradeStructuredOutput> {
  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const parsedImg = parseImagePayload(input.studentImageBase64, input.studentImageMimeType);
  const hasImage = Boolean(parsedImg);
  const promptText = buildGradingPromptText(input, hasImage);
  const contents = parsedImg
    ? {
        parts: [
          {
            inlineData: {
              mimeType: parsedImg.mimeType,
              data: parsedImg.base64Data,
            },
          },
          { text: promptText },
        ],
      }
    : promptText;

  const resp = await ai.models.generateContent({
    model,
    contents,
    config: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          awardedMarks: { type: Type.INTEGER },
          feedbackZh: { type: Type.STRING },
          matchedPoints: { type: Type.ARRAY, items: { type: Type.STRING } },
          missedPoints: { type: Type.ARRAY, items: { type: Type.STRING } },
          ...(hasImage ? { imageHasWork: { type: Type.BOOLEAN } } : {}),
        },
        required: ['awardedMarks', 'feedbackZh', 'matchedPoints', 'missedPoints'],
      },
    },
  });

  const parsed = extractJsonObject(resp.text ?? '');
  return normalizeOutput(
    parsed,
    input,
    {
      providerId: 'gemini',
      providerLabel: 'Gemini',
      model,
    },
    hasImage
  );
}

export async function gradeStructuredWithAi(
  input: GradeStructuredInput
): Promise<GradeStructuredOutput> {
  const hasImage = Boolean(input.studentImageBase64?.trim());
  const customText = input.textConfig;
  const customVision = input.visionConfig;

  const hasCustomText = Boolean(
    customText && customText.baseUrl?.trim() && customText.apiKey?.trim() && customText.model?.trim()
  );

  // 1. 优先使用导入/配置的自定义双模型（视觉模型优先处理含手写图的作答，语言模型处理纯文字作答）
  if (hasImage && customVision?.model?.trim()) {
    const vModel = customVision.model.trim();
    if (!supportsVisionModel(vModel)) {
      throw new Error(`视觉模型「${vModel}」不支持图片识别，请改用 qwen-vl-max / qwen4-max / gpt-4o-mini / gemini-2.5-flash`);
    }
    const vBase = (customVision.baseUrl || customText?.baseUrl || '').trim();
    const vKey = (customVision.apiKey || customText?.apiKey || '').trim();
    if (!vBase || !vKey) {
      throw new Error('视觉模型缺少接口地址或 API Key，请先完善视觉模型配置');
    }
    return callOpenAiCompatibleGrader(
      {
        providerId: 'custom-vision',
        label: customVision.label || '导入视觉模型',
        baseUrl: vBase,
        apiKey: vKey,
        model: vModel,
      },
      input
    );
  }

  if (hasImage && hasCustomText && customText) {
    if (supportsVisionModel(customText.model)) {
      return callOpenAiCompatibleGrader(
        {
          providerId: 'custom-vision',
          label: customText.label || '导入多模态模型',
          baseUrl: customText.baseUrl,
          apiKey: customText.apiKey,
          model: customText.model,
        },
        input
      );
    }
    throw new Error(
      `当前导入的语言模型「${customText.model}」不支持识别手写照片，请在模型配置中补充导入「视觉模型」后再批改本题。`
    );
  }

  if (!hasImage && hasCustomText && customText) {
    return callOpenAiCompatibleGrader(
      {
        providerId: 'custom-text',
        label: customText.label || '导入语言模型',
        baseUrl: customText.baseUrl,
        apiKey: customText.apiKey,
        model: customText.model,
      },
      input
    );
  }

  // 2. 回退到服务端 .env 环境变量配置的模型
  const { defaultProvider } = getGradingProvidersStatus();
  const requested =
    input.preferredProvider && input.preferredProvider !== 'auto'
      ? input.preferredProvider
      : defaultProvider;

  const custom = getOpenAiCompatibleConfig();
  const deepseek = getDeepSeekConfig();
  const gemini = getGeminiConfig();

  const customSupportsVision = Boolean(custom && supportsVisionModel(custom.model));

  let chosen: GradingProviderId | null =
    (requested === 'openai-compatible' && custom) ||
    (requested === 'deepseek' && deepseek) ||
    (requested === 'gemini' && gemini)
      ? requested
      : defaultProvider;

  if (hasImage) {
    const chosenSupportsVision =
      (chosen === 'gemini' && Boolean(gemini)) ||
      (chosen === 'openai-compatible' && customSupportsVision);
    if (!chosenSupportsVision) {
      if (gemini) {
        chosen = 'gemini';
      } else if (custom && customSupportsVision) {
        chosen = 'openai-compatible';
      } else {
        throw new Error(
          '当前未配置支持手写照片识别的视觉模型。请在「AI 模型配置」导入视觉模型（如 Qwen-VL / GPT-4o / Gemini）。'
        );
      }
    }
  }

  if (!chosen) {
    throw new Error(
      '尚未导入或配置批改模型。请点击上方「导入 / 配置模型」导入语言模型与视觉模型 JSON 或填写 Key。'
    );
  }

  if (chosen === 'openai-compatible' && custom) {
    return callOpenAiCompatibleGrader(
      {
        providerId: 'openai-compatible',
        label: custom.label,
        apiKey: custom.apiKey,
        baseUrl: custom.baseUrl,
        model: custom.model,
      },
      input
    );
  }

  if (chosen === 'deepseek' && deepseek) {
    return callOpenAiCompatibleGrader(
      {
        providerId: 'deepseek',
        label: 'DeepSeek',
        apiKey: deepseek.apiKey,
        baseUrl: deepseek.baseUrl,
        model: deepseek.model,
      },
      input
    );
  }

  if (chosen === 'gemini' && gemini) {
    return callGeminiGrader(gemini.apiKey, gemini.model, input);
  }

  throw new Error('未找到可用的 AI 阅卷配置，请先导入或配置模型。');
}
