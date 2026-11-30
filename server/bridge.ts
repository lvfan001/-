import crypto from 'node:crypto';

/**
 * 调用 CloudBase 云函数 `api` 的桥接通道。
 *
 * 环境变量：
 * - CLOUDBASE_API_URL：云函数 HTTP 访问服务地址（例如 https://<env>.service.tcloudbase.com/api）
 * - WEB_BRIDGE_SECRET：与云函数一致的 64 位随机密钥
 *
 * 所有请求带 HMAC-SHA256 签名，云函数侧做 ±5 分钟时间窗 + nonce 防重放校验。
 */

export class BridgeUnavailableError extends Error {
  constructor(message = '未配置 CloudBase 桥接（CLOUDBASE_API_URL / WEB_BRIDGE_SECRET）') {
    super(message);
    this.name = 'BridgeUnavailableError';
  }
}

export class BridgeCallError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BridgeCallError';
  }
}

function endpoint(): string {
  return String(process.env.CLOUDBASE_API_URL || '').trim();
}

function secret(): string {
  return String(process.env.WEB_BRIDGE_SECRET || '').trim();
}

export function isBridgeConfigured(): boolean {
  return Boolean(endpoint() && secret());
}

export function bridgeStatus(): { configured: boolean; endpointConfigured: boolean; secretConfigured: boolean } {
  return {
    configured: isBridgeConfigured(),
    endpointConfigured: Boolean(endpoint()),
    secretConfigured: Boolean(secret()),
  };
}

function sha256Hex(input: string): string {
  return crypto.createHash('sha256').update(input, 'utf8').digest('hex');
}

export function signBridgeRequest(
  key: string,
  ts: string,
  nonce: string,
  body: string
): string {
  return crypto
    .createHmac('sha256', key)
    .update(`${ts}\n${nonce}\n${sha256Hex(body)}`)
    .digest('hex');
}

export async function callBridge<T = unknown>(
  action: string,
  payload: Record<string, unknown> = {},
  options: { timeoutMs?: number } = {}
): Promise<T> {
  const url = endpoint();
  const key = secret();
  if (!url || !key) throw new BridgeUnavailableError();

  const body = JSON.stringify({ action, ...payload });
  const ts = String(Date.now());
  const nonce = crypto.randomBytes(16).toString('hex');
  const sig = signBridgeRequest(key, ts, nonce, body);

  let resp: Response;
  try {
    resp = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-bridge-ts': ts,
        'x-bridge-nonce': nonce,
        'x-bridge-sig': sig,
      },
      body,
      signal: AbortSignal.timeout(options.timeoutMs ?? 12000),
    });
  } catch (err) {
    throw new BridgeCallError(
      `调用云开发失败：${err instanceof Error ? err.message : String(err)}`
    );
  }

  const text = await resp.text();
  if (!resp.ok) {
    throw new BridgeCallError(`云开发返回 ${resp.status}：${text.slice(0, 200)}`);
  }
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new BridgeCallError('云开发返回内容不是合法 JSON');
  }
  const obj = (data && typeof data === 'object' ? data : {}) as { error?: string };
  if (obj.error) throw new BridgeCallError(obj.error);
  return data as T;
}

export interface BridgeState {
  state: Record<string, unknown> | null;
  updatedAt: number;
  displayName?: string;
  isTeacher?: boolean;
}

export interface BridgePollResult {
  status: 'pending' | 'confirmed' | 'expired' | 'invalid' | 'consumed';
  openid?: string;
  displayName?: string;
  state?: Record<string, unknown> | null;
  updatedAt?: number;
  isTeacher?: boolean;
  gradingConfig?: unknown;
  expiresIn?: number;
}

export interface BridgeSession {
  sessionId: string;
  code: string;
  qrDataUrl?: string;
  expiresIn: number;
  expiresAt?: number;
}
