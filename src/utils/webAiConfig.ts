export interface TextModelConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
}

export interface VisionModelConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
}

export interface WebAiConfig {
  text: TextModelConfig;
  vision: VisionModelConfig;
}

export interface ModelPreset {
  id: string;
  label: string;
  baseUrl: string;
  models: string[];
  note: string;
}

const STORAGE_KEY = 'chem9701_web_ai_models_v1';

export const TEXT_MODEL_PRESETS: ModelPreset[] = [
  {
    id: 'deepseek',
    label: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    models: ['deepseek-chat', 'deepseek-reasoner'],
    note: '纯文本批改性价比高。',
  },
  {
    id: 'dashscope',
    label: '通义千问',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    models: ['qwen-plus', 'qwen4-max'],
    note: '阿里云百炼 OpenAI 兼容接口。',
  },
  {
    id: 'gemini',
    label: 'Gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    models: ['gemini-2.5-flash', 'gemini-2.5-pro'],
    note: 'Google AI Studio OpenAI 兼容接口。',
  },
  {
    id: 'openai',
    label: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    models: ['gpt-4o-mini', 'gpt-4o'],
    note: '支持标准 Chat Completions 接口。',
  },
];

export const VISION_MODEL_PRESETS: ModelPreset[] = [
  {
    id: 'qwen4-max',
    label: 'Qwen4-Max',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    models: ['qwen4-max'],
    note: '通义旗舰多模态模型，支持手写化学公式识别。',
  },
  {
    id: 'gemini-vision',
    label: 'Gemini 2.5 Flash',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    models: ['gemini-2.5-flash'],
    note: 'Google Gemini 多模态 OpenAI 兼容接口。',
  },
  {
    id: 'openai-vision',
    label: 'GPT-4o Mini',
    baseUrl: 'https://api.openai.com/v1',
    models: ['gpt-4o-mini', 'gpt-4o'],
    note: '支持手写化学公式与有机机理箭头的图片识别。',
  },
];

export function supportsVisionModelClient(model: string): boolean {
  return /(gpt-4o|gpt-4\.1|gpt-4-turbo|gpt-5|o4|vision|vl|omni|gemini|claude|pixtral|llava|internvl|glm-4v|qvq|qwen4|qwen-4)/i.test(
    String(model || '')
  );
}

export function emptyWebAiConfig(): WebAiConfig {
  return {
    text: { baseUrl: '', apiKey: '', model: '' },
    vision: { baseUrl: '', apiKey: '', model: '' },
  };
}

export function normalizeWebAiConfig(raw: Partial<WebAiConfig> | null | undefined): WebAiConfig {
  return {
    text: {
      baseUrl: String(raw?.text?.baseUrl ?? '').trim().replace(/\/+$/, ''),
      apiKey: String(raw?.text?.apiKey ?? '').trim(),
      model: String(raw?.text?.model ?? '').trim(),
    },
    vision: {
      baseUrl: String(raw?.vision?.baseUrl ?? '').trim().replace(/\/+$/, ''),
      apiKey: String(raw?.vision?.apiKey ?? '').trim(),
      model: String(raw?.vision?.model ?? '').trim(),
    },
  };
}

export function loadWebAiConfig(): WebAiConfig {
  try {
    if (typeof localStorage === 'undefined') return emptyWebAiConfig();
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return emptyWebAiConfig();
    return normalizeWebAiConfig(JSON.parse(raw) as Partial<WebAiConfig>);
  } catch {
    return emptyWebAiConfig();
  }
}

export function saveWebAiConfig(cfg: WebAiConfig): WebAiConfig {
  const norm = normalizeWebAiConfig(cfg);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(norm));
    }
  } catch {
    // ignore storage errors
  }
  return norm;
}

export function clearWebAiConfig(): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(STORAGE_KEY);
    }
  } catch {
    // ignore
  }
}

export function hasTextModel(cfg: WebAiConfig): boolean {
  return Boolean(cfg.text.baseUrl && cfg.text.apiKey && cfg.text.model);
}

export function hasVisionModel(cfg: WebAiConfig): boolean {
  if (cfg.vision.model && supportsVisionModelClient(cfg.vision.model)) {
    const base = cfg.vision.baseUrl || cfg.text.baseUrl;
    const key = cfg.vision.apiKey || cfg.text.apiKey;
    return Boolean(base && key);
  }
  return Boolean(hasTextModel(cfg) && supportsVisionModelClient(cfg.text.model));
}

export function parseImportedAiConfig(rawJson: string): {
  config?: WebAiConfig;
  error?: string;
} {
  let obj: Record<string, unknown>;
  try {
    obj = JSON.parse(String(rawJson || '').trim()) as Record<string, unknown>;
  } catch {
    return { error: 'JSON 格式无效，请检查括号与引号是否完整。' };
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    return { error: '配置文件必须是一个 JSON 对象。' };
  }

  const textObj =
    obj.text && typeof obj.text === 'object' ? (obj.text as Record<string, unknown>) : obj;
  const visionObj =
    obj.vision && typeof obj.vision === 'object' ? (obj.vision as Record<string, unknown>) : null;

  const cfg = normalizeWebAiConfig({
    text: {
      baseUrl: String(textObj.baseUrl ?? textObj.textBaseUrl ?? ''),
      apiKey: String(textObj.apiKey ?? textObj.textApiKey ?? ''),
      model: String(textObj.model ?? textObj.textModel ?? ''),
    },
    vision: {
      baseUrl: String(
        visionObj?.baseUrl ?? obj.visionBaseUrl ?? ''
      ),
      apiKey: String(
        visionObj?.apiKey ?? obj.visionApiKey ?? ''
      ),
      model: String(
        visionObj?.model ?? obj.visionModel ?? ''
      ),
    },
  });

  if (cfg.vision.model && !supportsVisionModelClient(cfg.vision.model)) {
    return {
      error: `导入的视觉模型「${cfg.vision.model}」不是多模态视觉模型，请改用 qwen-vl-max / qwen4-max / gpt-4o-mini / gemini-2.5-flash。`,
    };
  }
  if (!cfg.text.model && !cfg.vision.model) {
    return { error: '未在 JSON 中找到有效的语言模型或视觉模型配置。' };
  }
  return { config: cfg };
}

export function exportAiConfigTemplate(): string {
  return JSON.stringify(
    {
      text: {
        baseUrl: 'https://api.deepseek.com/v1',
        apiKey: 'sk-your-text-model-key',
        model: 'deepseek-chat',
      },
      vision: {
        baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
        apiKey: 'sk-your-vision-model-key',
        model: 'qwen-vl-max',
      },
    },
    null,
    2
  );
}

function utf8ToBase64Url(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 1) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToUtf8(b64u: string): string {
  const b64 = b64u.replace(/-/g, '+').replace(/_/g, '/');
  const padded = b64 + '==='.slice(0, (4 - (b64.length % 4)) % 4);
  const bin = atob(padded);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

/**
 * 生成可粘贴到微信小程序「自动批改服务」/「教师工作台」的同步码（含语言模型 + 视觉模型）
 */
export function encodeMiniSyncCode(
  cfg: WebAiConfig,
  scope: 'student' | 'teacher' = 'student'
): string {
  const norm = normalizeWebAiConfig(cfg);
  const payload = {
    v: 1,
    scope,
    text: norm.text,
    vision: norm.vision,
  };
  return `GRD1-${utf8ToBase64Url(JSON.stringify(payload))}`;
}

export function decodeMiniSyncCode(rawInput: string): {
  scope: 'student' | 'teacher';
  config: WebAiConfig;
} | null {
  const m = String(rawInput || '').trim().match(/GRD1-([A-Za-z0-9_-]+)/);
  if (!m) return null;
  try {
    const obj = JSON.parse(base64UrlToUtf8(m[1])) as {
      v?: number;
      scope?: string;
      text?: Partial<TextModelConfig>;
      vision?: Partial<VisionModelConfig>;
    };
    if (!obj || obj.v !== 1) return null;
    return {
      scope: obj.scope === 'teacher' ? 'teacher' : 'student',
      config: normalizeWebAiConfig({
        text: {
          baseUrl: String(obj.text?.baseUrl || ''),
          apiKey: String(obj.text?.apiKey || ''),
          model: String(obj.text?.model || ''),
        },
        vision: {
          baseUrl: String(obj.vision?.baseUrl || ''),
          apiKey: String(obj.vision?.apiKey || ''),
          model: String(obj.vision?.model || ''),
        },
      }),
    };
  } catch {
    return null;
  }
}
