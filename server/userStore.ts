import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { callBridge, isBridgeConfigured } from './bridge.ts';
import type { ProgressPayload } from './progressMap.ts';

/**
 * 网页端账号存储。
 *
 * 历史实现把用户写在 `.data/auth-store.json`，Render 免费实例磁盘是临时的，
 * 重启 / 重新部署即丢失。现在改以 CloudBase `web_users` 集合为主存储：
 * - 启动时 hydrate：云端 → 内存（本地文件仅作兜底镜像）；
 * - 写入时先更新内存 + 文件，再异步写云端（失败重试，不阻塞请求）；
 * - tokenSecret 也持久化到 `web_auth_meta/main`，避免每次重启随机生成导致全体掉登录。
 */

export interface StoredUser {
  id: string;
  username: string;
  displayName: string;
  passwordHash?: string;
  createdAt: string;
  progress: ProgressPayload;
  /** 微信小程序 openid（微信登录 / 绑定后才有） */
  wechatOpenId?: string;
  /** 小程序端整包状态：统计、错题本、考试日期等 */
  miniState?: unknown;
  /** 最近一次从云端 state 同步到的 updatedAt，用于冲突判定 */
  miniStateUpdatedAt?: number;
  updatedAt?: number;
  /** 账号被合并到另一个网页账号时记录目标 id */
  mergedInto?: string;
}

export interface AuthStoreData {
  tokenSecret: string;
  users: StoredUser[];
}

interface CloudUser extends StoredUser {
  updatedAt?: number;
}

const DATA_DIR = path.resolve(process.cwd(), '.data');
const STORE_PATH = path.join(DATA_DIR, 'auth-store.json');

let memory: AuthStoreData | null = null;
let hydrated = false;
let hydratedAt = 0;
const retryTimers = new Map<string, NodeJS.Timeout>();

function randomSecret(): string {
  return crypto.randomBytes(32).toString('hex');
}

function defaultProgress(targetExamDate = '2027-05-15'): ProgressPayload {
  return {
    statsMap: {},
    mockHistory: [],
    revisionPlan: null,
    targetExamDate,
  };
}

export function createDefaultProgress(targetExamDate?: string): ProgressPayload {
  return defaultProgress(targetExamDate);
}

function readFileStore(): AuthStoreData {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    if (!fs.existsSync(STORE_PATH)) {
      return { tokenSecret: '', users: [] };
    }
    const parsed = JSON.parse(fs.readFileSync(STORE_PATH, 'utf8')) as Partial<AuthStoreData>;
    return {
      tokenSecret: typeof parsed.tokenSecret === 'string' ? parsed.tokenSecret : '',
      users: Array.isArray(parsed.users) ? (parsed.users as StoredUser[]) : [],
    };
  } catch {
    return { tokenSecret: '', users: [] };
  }
}

function writeFileStore(store: AuthStoreData): void {
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(
      STORE_PATH,
      JSON.stringify({ tokenSecret: store.tokenSecret, users: store.users }, null, 2),
      'utf8'
    );
  } catch (err) {
    console.warn('[userStore] 写入本地镜像失败：', err instanceof Error ? err.message : err);
  }
}

function envSecret(): string {
  const v = String(process.env.AUTH_TOKEN_SECRET || '').trim();
  if (!v || v === 'CHANGE_ME_SESSION_SECRET') return '';
  return v;
}

export function getTokenSecret(): string {
  const fromEnv = envSecret();
  if (fromEnv) return fromEnv;
  const store = getStore();
  if (!store.tokenSecret) {
    store.tokenSecret = randomSecret();
    writeFileStore(store);
    if (isBridgeConfigured()) {
      callBridge('webMetaSave', { meta: { tokenSecret: store.tokenSecret } }).catch(() => {});
    }
  }
  return store.tokenSecret;
}

export function getStore(): AuthStoreData {
  if (memory) return memory;
  const file = readFileStore();
  memory = {
    tokenSecret: file.tokenSecret || randomSecret(),
    users: file.users,
  };
  return memory;
}

export function isCloudStoreEnabled(): boolean {
  return isBridgeConfigured();
}

export function isHydrated(): boolean {
  return hydrated;
}

export function hydratedTimestamp(): number {
  return hydratedAt;
}

function toCloudUser(user: StoredUser): Record<string, unknown> {
  const clean: Record<string, unknown> = { ...user };
  delete clean.updatedAt;
  return clean;
}

function fromCloudUser(raw: unknown): StoredUser {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    id: String(obj.id || obj._id || ''),
    username: String(obj.username || ''),
    displayName: String(obj.displayName || '同学'),
    passwordHash: typeof obj.passwordHash === 'string' ? obj.passwordHash : undefined,
    createdAt: String(obj.createdAt || new Date().toISOString()),
    progress: (obj.progress && typeof obj.progress === 'object'
      ? obj.progress
      : defaultProgress()) as ProgressPayload,
    wechatOpenId: typeof obj.wechatOpenId === 'string' ? obj.wechatOpenId : undefined,
    miniState: obj.miniState ?? undefined,
    updatedAt: Number(obj.updatedAt) || 0,
    mergedInto: typeof obj.mergedInto === 'string' ? obj.mergedInto : undefined,
  };
}

async function pushToCloud(user: StoredUser, attempt = 0): Promise<void> {
  if (!isBridgeConfigured()) return;
  try {
    await callBridge('webUserPut', { user: toCloudUser(user) });
  } catch (err) {
    const nextAttempt = attempt + 1;
    if (nextAttempt <= 3) {
      const delay = [2000, 6000, 15000][nextAttempt - 1] ?? 15000;
      const existing = retryTimers.get(user.id);
      if (existing) clearTimeout(existing);
      const timer = setTimeout(() => {
        retryTimers.delete(user.id);
        void pushToCloud(user, nextAttempt);
      }, delay);
      timer.unref?.();
      retryTimers.set(user.id, timer);
    } else {
      console.warn(
        `[userStore] 云端保存失败（${user.id}）：`,
        err instanceof Error ? err.message : err
      );
    }
  }
}

/** 启动时调用：从 CloudBase 拉取全部网页账号（失败不影响服务启动） */
export async function hydrateUserStore(): Promise<void> {
  const file = readFileStore();
  const store: AuthStoreData = {
    tokenSecret: envSecret() || file.tokenSecret || '',
    users: file.users.slice(),
  };

  if (isBridgeConfigured()) {
    try {
      const meta = await callBridge<{ meta: { tokenSecret?: string } | null }>('webMetaGet');
      if (meta?.meta?.tokenSecret) store.tokenSecret = meta.meta.tokenSecret;
      const list = await callBridge<{ items: CloudUser[]; total?: number }>('webUserList');
      const byId = new Map<string, StoredUser>();
      store.users.forEach((u) => {
        if (u && u.id) byId.set(u.id, u);
      });
      let adopted = 0;
      (list.items || []).forEach((row) => {
        const cloudUser = fromCloudUser(row);
        if (!cloudUser.id) return;
        const local = byId.get(cloudUser.id);
        if (!local || (cloudUser.updatedAt || 0) >= (local.updatedAt || 0)) {
          byId.set(cloudUser.id, cloudUser);
          adopted += 1;
        }
      });
      store.users = Array.from(byId.values());
      console.log(
        `[userStore] 已从 CloudBase 载入 ${list.items?.length ?? 0} 个网页账号（采用 ${adopted} 条云端版本）`
      );
      // 本地独有账号回写云端，完成迁移
      for (const user of store.users) {
        if (!(list.items || []).some((row) => row.id === user.id)) {
          await pushToCloud(user);
        }
      }
    } catch (err) {
      console.warn(
        '[userStore] 云端账号载入失败，本次回退本地文件：',
        err instanceof Error ? err.message : err
      );
    }
  }

  if (!store.tokenSecret) store.tokenSecret = randomSecret();
  memory = store;
  hydrated = true;
  hydratedAt = Date.now();
  writeFileStore(store);

  if (isBridgeConfigured() && !envSecret()) {
    callBridge('webMetaSave', { meta: { tokenSecret: store.tokenSecret } }).catch(() => {});
  }
}

export function listUsers(): StoredUser[] {
  return getStore().users;
}

export function getUserById(id: string): StoredUser | undefined {
  if (!id) return undefined;
  return getStore().users.find((u) => u.id === id);
}

export function getUserByUsername(username: string): StoredUser | undefined {
  const clean = String(username || '').trim().toLowerCase();
  if (!clean) return undefined;
  return getStore().users.find((u) => u.username.toLowerCase() === clean);
}

export function getUserByOpenId(openid: string): StoredUser | undefined {
  if (!openid) return undefined;
  return getStore().users.find((u) => u.wechatOpenId === openid);
}

export function addUserToStore(user: StoredUser): void {
  const store = getStore();
  user.updatedAt = Date.now();
  store.users.push(user);
  writeFileStore(store);
}

/** 更新一个用户：同步内存 + 本地镜像，云端异步写入 */
export function persistUser(user: StoredUser): void {
  const store = getStore();
  user.updatedAt = Date.now();
  const idx = store.users.findIndex((u) => u.id === user.id);
  if (idx >= 0) store.users[idx] = user;
  else store.users.push(user);
  writeFileStore(store);
  void pushToCloud(user);
}

/** 等待云端写入完成（注册 / 绑定时使用，保证跨实例可见） */
export async function persistUserNow(user: StoredUser): Promise<void> {
  persistUser(user);
  if (isBridgeConfigured()) {
    try {
      await callBridge('webUserPut', { user: toCloudUser(user) });
    } catch (err) {
      console.warn(
        '[userStore] 云端立即写入失败，已排入重试：',
        err instanceof Error ? err.message : err
      );
    }
  }
}

export function newUserId(): string {
  return `usr_${crypto.randomBytes(8).toString('hex')}`;
}
