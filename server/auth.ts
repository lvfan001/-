import crypto from 'node:crypto';
import type { Express, Request, Response } from 'express';
import type { MockExamResult, QuestionStat, RevisionPlan } from '../src/types/chemistry.ts';
import {
  BridgeUnavailableError,
  callBridge,
  isBridgeConfigured,
  type BridgePollResult,
  type BridgeSession,
  type BridgeState,
} from './bridge.ts';
import {
  DEFAULT_EXAM_DATE,
  mergeProgressPayloads,
  progressSummary,
  progressToBridgePatch,
  stateToProgress,
  type ProgressPayload,
} from './progressMap.ts';
import {
  addUserToStore,
  createDefaultProgress,
  getTokenSecret,
  getUserById,
  getUserByOpenId,
  getUserByUsername,
  isCloudStoreEnabled,
  newUserId,
  persistUser,
  persistUserNow,
  type StoredUser,
} from './userStore.ts';

export type UserProgressPayload = ProgressPayload;

export type { StoredUser };

export interface PublicUser {
  id: string;
  username: string;
  displayName: string;
  hasPassword: boolean;
  createdAt: string;
  /** 是否已绑定微信（绑定后网页与小程序的练习进度双向同步） */
  wechatBound: boolean;
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPasswordHash(password: string, storedHash?: string): boolean {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derivedBuf = crypto.scryptSync(password, salt, 64);
  if (keyBuf.length !== derivedBuf.length) return false;
  return crypto.timingSafeEqual(keyBuf, derivedBuf);
}

function signToken(userId: string): string {
  const payload = Buffer.from(
    JSON.stringify({ uid: userId, iat: Date.now() }),
    'utf8'
  ).toString('base64url');
  const sig = crypto
    .createHmac('sha256', getTokenSecret())
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

function verifyToken(token: string): string | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expected = crypto
    .createHmac('sha256', getTokenSecret())
    .update(payload)
    .digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      uid?: string;
    };
    return parsed.uid ?? null;
  } catch {
    return null;
  }
}

function toPublicUser(u: StoredUser): PublicUser {
  return {
    id: u.id,
    username: u.username,
    displayName: u.displayName,
    hasPassword: Boolean(u.passwordHash),
    createdAt: u.createdAt,
    wechatBound: Boolean(u.wechatOpenId),
  };
}

function extractBearer(req: Request): string | null {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith('Bearer ')) return null;
  return auth.slice(7).trim() || null;
}

export function resolveAuthenticatedUser(req: Request): StoredUser | null {
  const token = extractBearer(req);
  if (!token) return null;
  const uid = verifyToken(token);
  if (!uid) return null;
  return getUserById(uid) ?? null;
}

export function getAuthenticatedUser(req: Request): PublicUser | null {
  const user = resolveAuthenticatedUser(req);
  return user ? toPublicUser(user) : null;
}

function sanitizeProgress(raw: unknown): ProgressPayload {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Partial<ProgressPayload>;
  return {
    statsMap: obj.statsMap && typeof obj.statsMap === 'object' ? (obj.statsMap as Record<string, QuestionStat>) : {},
    mockHistory: Array.isArray(obj.mockHistory) ? (obj.mockHistory as MockExamResult[]) : [],
    revisionPlan: (obj.revisionPlan as RevisionPlan | null) ?? null,
    targetExamDate:
      typeof obj.targetExamDate === 'string' && obj.targetExamDate
        ? obj.targetExamDate
        : DEFAULT_EXAM_DATE,
  };
}

function sanitizeDisplayName(name: unknown, fallback: string): string {
  const s = String(name ?? '').trim();
  return (s || fallback).slice(0, 32);
}

/**
 * 拉取云端 state 并把网页进度合并进去（云端为权威，字段级合并）。
 * 返回合并后的网页进度，同时把最新 state 缓存到 user.miniState。
 */
async function pullMergedProgress(user: StoredUser): Promise<ProgressPayload | null> {
  if (!user.wechatOpenId || !isBridgeConfigured()) return null;
  const res = await callBridge<{ state: unknown; updatedAt: number; conflicts?: string[] }>(
    'webBridgeMergeProgress',
    {
      openid: user.wechatOpenId,
      progress: progressToBridgePatch(user.progress ?? createDefaultProgress()),
      baseUpdatedAt: user.miniStateUpdatedAt ?? 0,
    }
  );
  user.miniState = res.state ?? null;
  user.miniStateUpdatedAt = Number(res.updatedAt) || Date.now();
  const merged = stateToProgress(res.state);
  user.progress = merged;
  persistUser(user);
  return merged;
}

/** 网页进度回写云端（供 PUT /api/user/progress 使用） */
async function pushProgressToCloud(user: StoredUser): Promise<string[]> {
  if (!user.wechatOpenId || !isBridgeConfigured()) return [];
  const res = await callBridge<{ state: unknown; updatedAt: number; conflicts?: string[] }>(
    'webBridgeMergeProgress',
    {
      openid: user.wechatOpenId,
      progress: progressToBridgePatch(user.progress ?? createDefaultProgress()),
      baseUpdatedAt: user.miniStateUpdatedAt ?? 0,
    }
  );
  user.miniState = res.state ?? null;
  user.miniStateUpdatedAt = Number(res.updatedAt) || Date.now();
  return Array.isArray(res.conflicts) ? res.conflicts : [];
}

function bridgeErrorResponse(res: Response, err: unknown): void {
  if (err instanceof BridgeUnavailableError) {
    res.status(503).json({
      error: '微信同步服务尚未配置（CLOUDBASE_API_URL / WEB_BRIDGE_SECRET），请使用账号密码登录。',
      code: 'BRIDGE_UNAVAILABLE',
    });
    return;
  }
  res.status(502).json({ error: err instanceof Error ? err.message : '微信同步服务异常' });
}

export function registerAuthRoutes(app: Express): void {
  // ---------------- 会话 ----------------
  app.get('/api/auth/me', async (req: Request, res: Response) => {
    const user = resolveAuthenticatedUser(req);
    if (!user) {
      res.status(401).json({ error: '未登录或会话已过期' });
      return;
    }
    let progress = (user.progress ?? createDefaultProgress()) as ProgressPayload;
    let syncedAt = user.miniStateUpdatedAt ?? 0;
    if (user.wechatOpenId && isBridgeConfigured()) {
      try {
        const merged = await pullMergedProgress(user);
        if (merged) {
          progress = merged;
          syncedAt = user.miniStateUpdatedAt ?? 0;
        }
      } catch (err) {
        // 云端不可用时保持本地进度，不打断登录态
        console.warn('[auth] 拉取云端进度失败：', err instanceof Error ? err.message : err);
      }
    }
    res.json({
      user: toPublicUser(user),
      progress,
      wechatSyncedAt: syncedAt,
      bridgeConfigured: isBridgeConfigured(),
    });
  });

  // ---------------- 账号密码 ----------------
  app.post('/api/auth/register', async (req: Request, res: Response) => {
    const { username, password, displayName, initialProgress } = req.body as {
      username?: string;
      password?: string;
      displayName?: string;
      initialProgress?: UserProgressPayload;
    };

    const cleanUsername = (username ?? '').trim().toLowerCase();
    if (!/^[a-zA-Z0-9_\u4e00-\u9fa5]{3,32}$/.test(cleanUsername)) {
      res.status(400).json({
        error: '账号名需为 3–32 位字母、数字、下划线或中文字符。',
      });
      return;
    }
    if (!password || password.length < 6) {
      res.status(400).json({ error: '密码长度至少为 6 位。' });
      return;
    }
    if (getUserByUsername(cleanUsername)) {
      res.status(409).json({ error: '该账号名已存在，请直接登录或更换用户名。' });
      return;
    }

    const user: StoredUser = {
      id: newUserId(),
      username: cleanUsername,
      displayName: sanitizeDisplayName(displayName, cleanUsername),
      passwordHash: hashPassword(password),
      createdAt: new Date().toISOString(),
      progress: initialProgress ? sanitizeProgress(initialProgress) : createDefaultProgress(),
    };
    addUserToStore(user);
    await persistUserNow(user);

    res.json({
      token: signToken(user.id),
      user: toPublicUser(user),
      progress: user.progress,
    });
  });

  app.post('/api/auth/login', (req: Request, res: Response) => {
    const { username, password } = req.body as { username?: string; password?: string };
    const cleanUsername = (username ?? '').trim().toLowerCase();
    if (!cleanUsername || !password) {
      res.status(400).json({ error: '请输入账号和密码。' });
      return;
    }

    const user = getUserByUsername(cleanUsername);
    if (!user || !verifyPasswordHash(password, user.passwordHash)) {
      res.status(401).json({ error: '账号或密码不正确。' });
      return;
    }

    res.json({
      token: signToken(user.id),
      user: toPublicUser(user),
      progress: user.progress ?? createDefaultProgress(),
    });
  });

  app.post('/api/auth/set-password', (req: Request, res: Response) => {
    const user = resolveAuthenticatedUser(req);
    if (!user) {
      res.status(401).json({ error: '请先登录账号。' });
      return;
    }

    const { currentPassword, newPassword } = req.body as {
      currentPassword?: string;
      newPassword?: string;
    };

    if (!newPassword || newPassword.length < 6) {
      res.status(400).json({ error: '新密码长度至少为 6 位。' });
      return;
    }
    if (user.passwordHash && !verifyPasswordHash(currentPassword ?? '', user.passwordHash)) {
      res.status(403).json({ error: '原密码验证未通过，无法修改密码。' });
      return;
    }

    user.passwordHash = hashPassword(newPassword);
    persistUser(user);
    res.json({ ok: true, user: toPublicUser(user) });
  });

  app.post('/api/auth/verify-password', (req: Request, res: Response) => {
    const user = resolveAuthenticatedUser(req);
    if (!user) {
      res.status(401).json({ error: '请先登录账号并设置密码。' });
      return;
    }
    const { password } = req.body as { password?: string };
    if (!user.passwordHash) {
      res.status(400).json({ error: '当前账号尚未设置密码，请先设置密码。' });
      return;
    }
    if (!verifyPasswordHash(password ?? '', user.passwordHash)) {
      res.status(403).json({ error: '密码验证失败，请核对后重试。' });
      return;
    }
    res.json({ verified: true });
  });

  app.post('/api/auth/reset-progress', async (req: Request, res: Response) => {
    const user = resolveAuthenticatedUser(req);
    if (!user) {
      res.status(401).json({ error: '请先用微信授权登录，再执行全部记录清空。' });
      return;
    }
    const { pin } = req.body as { pin?: string };
    const code = String(pin ?? '').trim();
    if (!/^\d{4,6}$/.test(code)) {
      res.status(400).json({ error: '请输入 4–6 位数字二级密码。' });
      return;
    }

    // 二级密码由小程序设置并保存在云端 state.pinHash，这里取最新值校验
    let miniState = (user.miniState ?? null) as Record<string, unknown> | null;
    if (user.wechatOpenId && isBridgeConfigured()) {
      try {
        const out = await callBridge<{ state: unknown; updatedAt: number }>('webBridgeGetState', {
          openid: user.wechatOpenId,
        });
        miniState = (out.state as Record<string, unknown>) ?? miniState;
        user.miniState = out.state ?? null;
        user.miniStateUpdatedAt = Number(out.updatedAt) || Date.now();
      } catch (err) {
        console.warn('[auth] 读取云端二级密码失败：', err instanceof Error ? err.message : err);
      }
    }

    const pinHash = miniState && typeof miniState.pinHash === 'string' ? miniState.pinHash : '';
    if (!pinHash) {
      res.status(400).json({
        error: '尚未设置二级密码。请打开小程序「我的 → 账号与安全 → 二级密码」设置 4–6 位数字后再试。',
      });
      return;
    }
    const expected = crypto
      .createHash('sha256')
      .update('chem9701:' + code)
      .digest('hex');
    if (expected !== pinHash) {
      res.status(403).json({ error: '二级密码错误：未清除任何记录。' });
      return;
    }

    const keepExamDate = user.progress?.targetExamDate ?? DEFAULT_EXAM_DATE;
    user.progress = createDefaultProgress(keepExamDate);
    if (user.wechatOpenId && isBridgeConfigured()) {
      try {
        const out = await callBridge<{ state: unknown; updatedAt: number }>('webBridgeResetState', {
          openid: user.wechatOpenId,
        });
        user.miniState = out.state ?? null;
        user.miniStateUpdatedAt = Number(out.updatedAt) || Date.now();
      } catch (err) {
        console.warn('[auth] 云端进度重置失败：', err instanceof Error ? err.message : err);
      }
    }
    persistUser(user);
    res.json({ ok: true, progress: user.progress });
  });

  // ---------------- 微信登录（小程序 wx.login 直连后端，保留兼容） ----------------
  app.post('/api/auth/wechat', async (req: Request, res: Response) => {
    const { code } = (req.body ?? {}) as { code?: string };
    if (!code) {
      res.status(400).json({ error: '缺少 code' });
      return;
    }

    const appid = process.env.WECHAT_APPID;
    const secret = process.env.WECHAT_SECRET;
    if (!appid || !secret || appid.startsWith('MY_')) {
      res.status(500).json({
        error: '服务端未配置 WECHAT_APPID / WECHAT_SECRET，请在 .env 里填写后重启',
      });
      return;
    }

    const url = new URL('https://api.weixin.qq.com/sns/jscode2session');
    url.searchParams.set('appid', appid);
    url.searchParams.set('secret', secret);
    url.searchParams.set('js_code', code);
    url.searchParams.set('grant_type', 'authorization_code');

    let openid = '';
    try {
      const resp = await fetch(url, { signal: AbortSignal.timeout(10000) });
      const data = (await resp.json()) as {
        openid?: string;
        errcode?: number;
        errmsg?: string;
      };
      if (!data.openid) {
        res.status(400).json({
          error: `微信登录失败：${data.errcode ?? ''} ${data.errmsg ?? ''}`.trim(),
        });
        return;
      }
      openid = data.openid;
    } catch (err) {
      res.status(502).json({ error: `请求微信服务器失败：${(err as Error).message}` });
      return;
    }

    let user = getUserByOpenId(openid);
    if (!user) {
      user = {
        id: newUserId(),
        username: `wx_${openid.slice(0, 16)}`,
        displayName: '微信同学',
        createdAt: new Date().toISOString(),
        progress: createDefaultProgress(),
        wechatOpenId: openid,
      };
      addUserToStore(user);
      await persistUserNow(user);
    }

    res.json({
      token: signToken(user.id),
      user: toPublicUser(user),
      progress: user.progress,
      hasState: user.miniState != null,
    });
  });

  // ---------------- 微信桥接登录（个人主体小程序可用） ----------------
  app.get('/api/auth/wechat-bridge/status', (_req: Request, res: Response) => {
    res.json({
      configured: isBridgeConfigured(),
      cloudStore: isCloudStoreEnabled(),
    });
  });

  // 1) 网页端发起：生成 6 位确认码（+ 小程序码）
  app.post('/api/auth/wechat-bridge/init', async (_req: Request, res: Response) => {
    if (!isBridgeConfigured()) {
      bridgeErrorResponse(res, new BridgeUnavailableError());
      return;
    }
    try {
      const session = await callBridge<BridgeSession>('webBridgeCreate', {});
      if (!session || !session.sessionId || !session.code) {
        res.status(502).json({ error: '云开发未返回有效会话，请稍后重试。' });
        return;
      }
      res.json({
        sessionId: session.sessionId,
        code: session.code,
        qrDataUrl: session.qrDataUrl || '',
        expiresIn: session.expiresIn || 300,
      });
    } catch (err) {
      bridgeErrorResponse(res, err);
    }
  });

  // 2) 网页端轮询：确认后签发 JWT
  app.get('/api/auth/wechat-bridge/poll', async (req: Request, res: Response) => {
    const sessionId = String(req.query.sessionId || '').trim();
    if (!sessionId) {
      res.status(400).json({ error: '缺少 sessionId' });
      return;
    }
    if (!isBridgeConfigured()) {
      bridgeErrorResponse(res, new BridgeUnavailableError());
      return;
    }
    try {
      const poll = await callBridge<BridgePollResult>('webBridgePoll', { sessionId });
      if (poll.status === 'pending') {
        res.json({ status: 'pending', expiresIn: poll.expiresIn ?? 0 });
        return;
      }
      if (poll.status !== 'confirmed') {
        res.json({ status: poll.status });
        return;
      }

      const openid = String(poll.openid || '');
      if (!openid) {
        res.status(502).json({ error: '云端未返回微信身份，请重试。' });
        return;
      }

      let user = getUserByOpenId(openid);
      if (!user) {
        user = {
          id: newUserId(),
          username: `wx_${openid.replace(/[^A-Za-z0-9]/g, '').slice(0, 16)}`,
          displayName: poll.displayName || '微信同学',
          createdAt: new Date().toISOString(),
          progress: stateToProgress(poll.state),
          wechatOpenId: openid,
          miniState: poll.state ?? null,
          miniStateUpdatedAt: Number(poll.updatedAt) || 0,
        };
        addUserToStore(user);
        await persistUserNow(user);
      } else {
        user.miniState = poll.state ?? user.miniState;
        user.miniStateUpdatedAt = Number(poll.updatedAt) || user.miniStateUpdatedAt || 0;
        if (poll.displayName && user.displayName === '微信同学') {
          user.displayName = sanitizeDisplayName(poll.displayName, user.displayName);
        }
        user.progress = stateToProgress(poll.state);
        persistUser(user);
      }

      const merged = await pullMergedProgress(user).catch(() => null);
      res.json({
        status: 'confirmed',
        token: signToken(user.id),
        user: toPublicUser(user),
        progress: merged ?? user.progress,
        isTeacher: Boolean(poll.isTeacher),
        gradingConfig: poll.gradingConfig ?? null,
      });
    } catch (err) {
      bridgeErrorResponse(res, err);
    }
  });

  // 3) 已登录的密码账号绑定微信（含冲突检测与安全合并）
  app.post('/api/auth/wechat-bridge/bind', async (req: Request, res: Response) => {
    const user = resolveAuthenticatedUser(req);
    if (!user) {
      res.status(401).json({ error: '请先登录网页账号后再绑定微信。' });
      return;
    }
    if (!isBridgeConfigured()) {
      bridgeErrorResponse(res, new BridgeUnavailableError());
      return;
    }
    const { sessionId, merge } = (req.body ?? {}) as { sessionId?: string; merge?: boolean };
    if (!sessionId) {
      res.status(400).json({ error: '缺少 sessionId' });
      return;
    }

    try {
      const poll = await callBridge<BridgePollResult>('webBridgePoll', { sessionId });
      if (poll.status === 'pending') {
        res.json({ status: 'pending', expiresIn: poll.expiresIn ?? 0 });
        return;
      }
      if (poll.status !== 'confirmed') {
        res.json({ status: poll.status });
        return;
      }

      const openid = String(poll.openid || '');
      if (!openid) {
        res.status(502).json({ error: '云端未返回微信身份，请重试。' });
        return;
      }
      if (user.wechatOpenId && user.wechatOpenId !== openid) {
        res.status(409).json({
          error: '当前网页账号已绑定其他微信，请先解除绑定后再操作。',
          code: 'ALREADY_BOUND',
        });
        return;
      }

      const existing = getUserByOpenId(openid);
      if (existing && existing.id !== user.id) {
        const summary = progressSummary(existing.progress);
        if (!merge) {
          res.status(409).json({
            status: 'conflict',
            code: 'WECHAT_HAS_ACCOUNT',
            error: `该微信已自动创建一个网页账号（${existing.displayName}，累计 ${summary.attempts} 次作答），是否把它的进度合并到当前账号？`,
            conflict: {
              userId: existing.id,
              displayName: existing.displayName,
              attempts: summary.attempts,
              questions: summary.questions,
              mocks: summary.mocks,
            },
          });
          return;
        }
        // 安全合并：按题取 attempts 较大者，模考按 id 去重
        const out = mergeProgressPayloads(user.progress, existing.progress);
        user.progress = out.progress;
        existing.wechatOpenId = undefined;
        existing.mergedInto = user.id;
        user.miniState = existing.miniState ?? user.miniState;
        user.miniStateUpdatedAt =
          Number(poll.updatedAt) || existing.miniStateUpdatedAt || user.miniStateUpdatedAt;
        persistUser(existing);
      }

      user.wechatOpenId = openid;
      if (poll.state) {
        const cloudProgress = stateToProgress(poll.state);
        const out = mergeProgressPayloads(user.progress, cloudProgress);
        user.progress = out.progress;
        user.miniState = poll.state;
        user.miniStateUpdatedAt = Number(poll.updatedAt) || Date.now();
      }
      persistUser(user);
      await persistUserNow(user);

      // 把网页端老进度推给小程序，完成首次双向对齐
      try {
        await pushProgressToCloud(user);
      } catch (err) {
        console.warn('[auth] 绑定后回写云端失败：', err instanceof Error ? err.message : err);
      }

      res.json({
        status: 'confirmed',
        user: toPublicUser(user),
        progress: user.progress,
        mergedFromAccount: Boolean(existing && existing.id !== user.id && merge),
      });
    } catch (err) {
      bridgeErrorResponse(res, err);
    }
  });

  // 解除微信绑定（保留网页账号）
  app.post('/api/auth/wechat-bridge/unbind', (req: Request, res: Response) => {
    const user = resolveAuthenticatedUser(req);
    if (!user) {
      res.status(401).json({ error: '请先登录。' });
      return;
    }
    user.wechatOpenId = undefined;
    user.miniState = undefined;
    user.miniStateUpdatedAt = 0;
    persistUser(user);
    res.json({ ok: true, user: toPublicUser(user) });
  });

  // ---------------- 小程序状态（HTTP 模式兼容） ----------------
  app.get('/api/mini/state', (req: Request, res: Response) => {
    const user = resolveAuthenticatedUser(req);
    if (!user) {
      res.status(401).json({ error: '未登录' });
      return;
    }
    res.json({
      state: user.miniState ?? null,
      updatedAt:
        user.miniStateUpdatedAt ??
        ((user.miniState as { updatedAt?: number } | undefined)?.updatedAt ?? 0),
      user: toPublicUser(user),
    });
  });

  app.put('/api/mini/state', (req: Request, res: Response) => {
    const user = resolveAuthenticatedUser(req);
    if (!user) {
      res.status(401).json({ error: '未登录' });
      return;
    }
    const raw = (req.body ?? {}) as { state?: unknown };
    if (raw.state != null && JSON.stringify(raw.state).length > 2 * 1024 * 1024) {
      res.status(413).json({ error: '状态过大（上限 2MB）' });
      return;
    }
    user.miniState = raw.state ?? null;
    user.miniStateUpdatedAt = Date.now();
    persistUser(user);
    res.json({ ok: true });
  });

  // ---------------- 网页进度 ----------------
  app.put('/api/user/progress', async (req: Request, res: Response) => {
    const user = resolveAuthenticatedUser(req);
    if (!user) {
      res.status(401).json({ error: '未登录' });
      return;
    }
    user.progress = sanitizeProgress(req.body);

    let synced = false;
    let conflicts: string[] = [];
    if (user.wechatOpenId && isBridgeConfigured()) {
      try {
        conflicts = await pushProgressToCloud(user);
        synced = true;
      } catch (err) {
        console.warn('[auth] 回写云端进度失败：', err instanceof Error ? err.message : err);
      }
    }
    persistUser(user);
    res.json({ ok: true, synced, conflicts });
  });

  // ---------------- 模型配置：一键写入小程序 grading_configs ----------------
  app.post('/api/auth/wechat-bridge/grading-config', async (req: Request, res: Response) => {
    const user = resolveAuthenticatedUser(req);
    if (!user || !user.wechatOpenId) {
      res.status(401).json({ error: '请先绑定微信后再同步模型配置。' });
      return;
    }
    if (!isBridgeConfigured()) {
      bridgeErrorResponse(res, new BridgeUnavailableError());
      return;
    }
    try {
      const config = (req.body ?? {}) as Record<string, unknown>;
      const out = await callBridge<{ ok?: boolean; error?: string }>(
        'webBridgeSaveGradingConfig',
        { openid: user.wechatOpenId, config }
      );
      if (out?.error) {
        res.status(400).json({ error: out.error });
        return;
      }
      res.json({ ok: true, ...out });
    } catch (err) {
      bridgeErrorResponse(res, err);
    }
  });

  // 兼容旧调用：拉取当前用户云端模型配置摘要
  app.get('/api/auth/wechat-bridge/grading-config', async (req: Request, res: Response) => {
    const user = resolveAuthenticatedUser(req);
    if (!user || !user.wechatOpenId) {
      res.status(401).json({ error: '请先绑定微信。' });
      return;
    }
    if (!isBridgeConfigured()) {
      bridgeErrorResponse(res, new BridgeUnavailableError());
      return;
    }
    try {
      const out = await callBridge<BridgeState & { gradingConfig?: unknown }>('webBridgeGetState', {
        openid: user.wechatOpenId,
      });
      res.json({ ok: true, gradingConfig: (out as { gradingConfig?: unknown }).gradingConfig ?? null });
    } catch (err) {
      bridgeErrorResponse(res, err);
    }
  });
}
