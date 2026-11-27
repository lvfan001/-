/**
 * 预生成缺失的原卷/评分标准截图。
 *
 * 背景：仓库里只提交了 1358 / 1970 张截图，剩余的简答题分问截图是运行时
 * 由 paperCropper 从 CAIE PDF 现场裁切生成的，依赖 ImageMagick（identify/convert）。
 * 本脚本把缺失部分一次性补齐，学生端就不会遇到"原卷截图加载失败"。
 *
 * 用法：
 *   npx tsx scripts/prefetch-clipped.ts
 */
import fs from 'node:fs';
import path from 'node:path';
import { ensureClippedImageOnDisk } from '../server/paperCropper.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
const BANK = JSON.parse(
  fs.readFileSync(path.join(ROOT, 'src/data/papacambridgeBank.json'), 'utf8')
) as Array<{ clippedImageUrls?: string[]; msImageUrls?: string[] }>;

const urls = new Set<string>();
for (const q of BANK) {
  for (const u of q.clippedImageUrls ?? []) urls.add(u);
  for (const u of q.msImageUrls ?? []) urls.add(u);
}

const exists = (u: string) => {
  const p = path.join(ROOT, 'public', u);
  return fs.existsSync(p) && fs.statSync(p).size > 250;
};

// 原卷图（qp）优先，评分标准（ms）其次
const queue = [...urls]
  .filter((u) => !exists(u))
  .sort((a, b) => Number(b.includes('/qp/')) - Number(a.includes('/qp/')));
const total = queue.length;
console.log(`引用 ${urls.size} 张，缺失 ${total} 张，开始生成…`);

const failed: string[] = [];
let done = 0;

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T | null> {
  return Promise.race([
    p,
    new Promise<null>((resolve) => setTimeout(() => resolve(null), ms)),
  ]) as Promise<T | null>;
}

async function worker() {
  for (;;) {
    const url = queue.shift();
    if (!url) return;
    const m = url.match(/^\/clipped-papers\/(qp|ms)\/([a-z0-9_]+\.webp)$/);
    if (!m) {
      failed.push(url);
      continue;
    }
    try {
      const out = await withTimeout(ensureClippedImageOnDisk(m[1] as 'qp' | 'ms', m[2]), 60_000);
      if (!out) failed.push(url);
    } catch (err) {
      failed.push(url);
      console.error('FAIL', url, (err as Error).message);
    }
    done++;
    if (done % 20 === 0) console.log(`进度 ${done}/${total}`);
  }
}

const started = Date.now();
await Promise.all(Array.from({ length: 2 }, () => worker()));
console.log(`完成：${done} 张，失败 ${failed.length} 张，用时 ${Math.round((Date.now() - started) / 1000)}s`);

if (failed.length) {
  fs.writeFileSync(path.join(ROOT, 'scripts/prefetch-failed.json'), JSON.stringify(failed, null, 2));
  console.log('失败清单已写入 scripts/prefetch-failed.json');
}
