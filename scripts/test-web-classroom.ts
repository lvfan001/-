// End-to-end verification for Web v1.6.0 utilities, AI config/SSRF, periodic table, mock builder, and classroom API.
// Run with: node scripts/test-web-classroom.ts
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import assert from 'node:assert/strict';
import express from 'express';
import { registerAuthRoutes } from '../server/auth.ts';
import { registerClassroomRoutes } from '../server/classroomApi.ts';
import {
  validateAiEndpoint,
  supportsVisionModel,
  extractJsonObject,
} from '../server/aiGrader.ts';
import {
  encodeMiniSyncCode,
  decodeMiniSyncCode,
  parseImportedAiConfig,
  supportsVisionModelClient,
  exportAiConfigTemplate,
} from '../src/utils/webAiConfig.ts';
import {
  parseMarkSchemeItems,
  computeWeightedScore,
  allocateScoreToPoints,
} from '../src/utils/markscheme.ts';
import { analyzeSelfCheck } from '../src/utils/selfcheck.ts';
import {
  MOCK_PRESETS,
  buildPresetMockPaper,
  getRealBundlesByPaper,
} from '../src/utils/mockPaperBuilder.ts';
import { PERIODIC_ELEMENTS } from '../src/data/dataBooklet.ts';
import type { Question } from '../src/types/chemistry.ts';

const ROOT = path.resolve(import.meta.dirname, '..');
const DATA_DIR = path.join(ROOT, '.data');
const USERS_FILE = path.join(DATA_DIR, 'users.json');
const CLASSROOM_FILE = path.join(DATA_DIR, 'classroom-store.json');
const UPLOADS_DIR = path.join(DATA_DIR, 'homework-uploads');
const BANK_FILE = path.join(ROOT, 'src/data/papacambridgeBank.json');

let passed = 0;
let failed = 0;

async function runCheck(name: string, fn: () => void | Promise<void>) {
  try {
    await fn();
    passed += 1;
    console.log(`PASS  ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`FAIL  ${name}:`, err instanceof Error ? err.message : err);
  }
}

async function reqJson(
  baseUrl: string,
  method: string,
  urlPath: string,
  body?: unknown,
  token?: string
): Promise<{ status: number; data: any }> {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  const resp = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await resp.text();
  let data: any = null;
  try {
    data = JSON.parse(text);
  } catch {
    data = { raw: text };
  }
  return { status: resp.status, data };
}

async function main() {
  const bank = JSON.parse(fs.readFileSync(BANK_FILE, 'utf8')) as Question[];

  // 1. Unit tests
  await runCheck('webAiConfig JSON import/export & vision validation', () => {
    const tpl = exportAiConfigTemplate();
    const parsedTpl = parseImportedAiConfig(tpl);
    assert.ok(parsedTpl.config && !parsedTpl.error);
    assert.ok(parsedTpl.config.text.model);

    const flat = parseImportedAiConfig(
      JSON.stringify({
        baseUrl: 'https://api.deepseek.com/v1',
        apiKey: 'sk-flat-123',
        model: 'deepseek-chat',
        visionBaseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
        visionApiKey: 'sk-vis-456',
        visionModel: 'qwen-vl-max',
      })
    );
    assert.ok(flat.config && !flat.error);
    assert.equal(flat.config.text.model, 'deepseek-chat');
    assert.equal(flat.config.vision.model, 'qwen-vl-max');

    const bad = parseImportedAiConfig('{not valid json');
    assert.ok(bad.error && !bad.config);

    assert.equal(supportsVisionModelClient('qwen-vl-max'), true);
    assert.equal(supportsVisionModelClient('gpt-4o-mini'), true);
    assert.equal(supportsVisionModelClient('deepseek-chat'), false);
    assert.equal(supportsVisionModelClient('qwen-max'), false);

    // Sync code roundtrip
    const syncCode = encodeMiniSyncCode(flat.config!, 'student');
    assert.match(syncCode, /^GRD1-/);
    const decoded = decodeMiniSyncCode(syncCode);
    assert.ok(decoded);
    assert.equal(decoded.scope, 'student');
    assert.equal(decoded.config.text.model, 'deepseek-chat');
    assert.equal(decoded.config.vision.model, 'qwen-vl-max');
  });

  await runCheck('markscheme.ts multi-mark point parsing, partial credit & weighted selfcheck', () => {
    const items = parseMarkSchemeItems(
      ['1(a) electron pair [1]', '1(b) enthalpy calculation = 2 marks', '0 correct = 0 marks'],
      3
    );
    assert.equal(items.length, 2);
    assert.equal(items[0].marks, 1);
    assert.equal(items[1].marks, 2);
    assert.deepEqual(items[1].scoreOptions, [0, 1, 2]);
    assert.equal(computeWeightedScore(items, { 0: 1, 1: 2 }, 3), 3);
    assert.equal(computeWeightedScore(items, { 0: 0, 1: 1 }, 3), 1);
    assert.deepEqual(allocateScoreToPoints(items, 2), [1, 1]);

    const sc = analyzeSelfCheck('enthalpy calculation value', items, 3);
    assert.equal(sc.suggestedScore, 2);
  });

  await runCheck('selfcheck.ts bilingual match, checklist & suggestedScore cap', () => {
    const res = analyzeSelfCheck(
      '反应为放热过程，ΔH = -890 kJ mol-1 (aq)',
      ['exothermic / releases heat (1)', 'units kJ mol-1 and state symbol (aq)'],
      2
    );
    assert.equal(res.hasText, true);
    assert.ok(res.likelyCount >= 1);
    assert.ok(res.suggestedScore <= 2 && res.suggestedScore >= 1);
    assert.ok(res.checklist.length >= 1);

    const capped = analyzeSelfCheck(
      'lone pair nucleophilic substitution curly arrow bromide ion',
      ['lone pair (1)', 'nucleophilic substitution (1)', 'curly arrow (1)', 'bromide ion (1)'],
      2
    );
    assert.ok(capped.suggestedScore <= 2);
  });

  await runCheck('aiGrader.ts SSRF validateAiEndpoint, supportsVisionModel & extractJsonObject', () => {
    assert.throws(() => validateAiEndpoint('http://api.deepseek.com/v1'));
    assert.throws(() => validateAiEndpoint('https://127.0.0.1:8080/v1'));
    assert.throws(() => validateAiEndpoint('https://localhost/v1'));
    assert.throws(() => validateAiEndpoint('https://169.254.169.254/latest'));
    assert.throws(() => validateAiEndpoint('https://192.168.1.10/v1'));
    assert.equal(
      validateAiEndpoint('https://api.deepseek.com/v1'),
      'https://api.deepseek.com/v1/chat/completions'
    );

    assert.equal(supportsVisionModel('qwen-vl-max'), true);
    assert.equal(supportsVisionModel('deepseek-chat'), false);

    const parsed = extractJsonObject(
      '<think>reasoning {ignored}</think>\n```json\n{"awardedMarks": 3, "feedbackZh": "包含{H2O}", "matchedPoints": ["p1"], "missedPoints": []}\n```'
    );
    assert.ok(parsed);
    assert.equal(parsed.awardedMarks, 3);
    assert.equal(parsed.feedbackZh, '包含{H2O}');
  });

  await runCheck('mockPaperBuilder A2 strictly Paper 4 & getRealBundlesByPaper', () => {
    const a2Spec = MOCK_PRESETS.find((p) => p.id === 'a2-mini')!;
    const a2Mini = buildPresetMockPaper(a2Spec, bank);
    assert.ok(a2Mini.questions.length > 0);
    for (const q of a2Mini.questions) {
      assert.equal(q.paperNumber, 4);
    }

    for (const pNum of [1, 2, 4, 5] as const) {
      const bundles = getRealBundlesByPaper(bank, pNum);
      assert.ok(bundles.length > 0, `Paper ${pNum} bundles should be non-empty`);
      for (const b of bundles) {
        assert.equal(b.paperNumber, pNum);
      }
    }
  });

  await runCheck('dataBooklet.ts CAIE periodic elements with row/col/block metadata', () => {
    assert.ok(PERIODIC_ELEMENTS.length >= 114);
    assert.equal(PERIODIC_ELEMENTS[0].z, 1);
    assert.equal(PERIODIC_ELEMENTS[0].symbol, 'H');
    assert.ok(PERIODIC_ELEMENTS.some((e) => e.z === 114 && e.symbol === 'Fl'));
    for (const el of PERIODIC_ELEMENTS) {
      assert.ok(el.row >= 1 && el.row <= 9);
      assert.ok(el.col >= 1 && el.col <= 18);
      assert.ok(['s', 'p', 'd', 'f', 'h'].includes(el.block));
    }
  });

  // 2. End-to-end HTTP test (backing up existing .data files so workspace remains pristine)
  const hadUsers = fs.existsSync(USERS_FILE);
  const usersBackup = hadUsers ? fs.readFileSync(USERS_FILE, 'utf8') : null;
  const hadCls = fs.existsSync(CLASSROOM_FILE);
  const clsBackup = hadCls ? fs.readFileSync(CLASSROOM_FILE, 'utf8') : null;
  const existingUploads = fs.existsSync(UPLOADS_DIR) ? new Set(fs.readdirSync(UPLOADS_DIR)) : new Set<string>();

  const app = express();
  app.use(express.json({ limit: '10mb' }));
  registerAuthRoutes(app);
  registerClassroomRoutes(app);

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    const uniq = Date.now();
    const regTeacherA = await reqJson(baseUrl, 'POST', '/api/auth/register', {
      username: `test_ta_${uniq}`,
      password: 'password123',
      displayName: 'Teacher A',
    });
    const regTeacherB = await reqJson(baseUrl, 'POST', '/api/auth/register', {
      username: `test_tb_${uniq}`,
      password: 'password123',
      displayName: 'Teacher B',
    });
    const regStu1 = await reqJson(baseUrl, 'POST', '/api/auth/register', {
      username: `test_s1_${uniq}`,
      password: 'password123',
      displayName: 'Student One',
    });
    const regStu2 = await reqJson(baseUrl, 'POST', '/api/auth/register', {
      username: `test_s2_${uniq}`,
      password: 'password123',
      displayName: 'Student Two',
    });

    const tokenTA = regTeacherA.data.token as string;
    const tokenTB = regTeacherB.data.token as string;
    const tokenS1 = regStu1.data.token as string;
    const tokenS2 = regStu2.data.token as string;
    assert.ok(tokenTA && tokenTB && tokenS1 && tokenS2);

    await runCheck('teacher activation rejects wrong code & activates two teachers', async () => {
      const bad = await reqJson(baseUrl, 'POST', '/api/classroom/teacher/activate', { code: 'BAD-CODE' }, tokenTA);
      assert.equal(bad.status, 400);

      const okA = await reqJson(
        baseUrl,
        'POST',
        '/api/classroom/teacher/activate',
        { code: 'VACHEM', teacherName: '王老师' },
        tokenTA
      );
      const okB = await reqJson(
        baseUrl,
        'POST',
        '/api/classroom/teacher/activate',
        { code: 'VACHEM', teacherName: '李老师' },
        tokenTB
      );
      assert.equal(okA.status, 200);
      assert.equal(okB.status, 200);
    });

    let classId = '';
    let hwCode = '';
    const mcqQ = bank.find((q) => q.type === 'mcq' && q.correctOption)!;
    const structQ = bank.find((q) => q.type === 'structured')!;

    await runCheck('teacher class creation, masked dual AI config & SSRF check', async () => {
      const clsRes = await reqJson(
        baseUrl,
        'POST',
        '/api/classroom/classes',
        { name: 'A2 Test Class', kind: 'group' },
        tokenTA
      );
      assert.equal(clsRes.status, 200);
      classId = clsRes.data.item._id;

      const ssrfRes = await reqJson(
        baseUrl,
        'PUT',
        '/api/classroom/teacher/ai-config',
        {
          baseUrl: 'https://127.0.0.1:9000/v1',
          apiKey: 'sk-test-key-1234',
          model: 'deepseek-chat',
        },
        tokenTA
      );
      assert.equal(ssrfRes.status, 400);

      const aiSave = await reqJson(
        baseUrl,
        'PUT',
        '/api/classroom/teacher/ai-config',
        {
          baseUrl: 'https://api.deepseek.com/v1',
          apiKey: 'sk-teacher-secret-9999',
          model: 'deepseek-chat',
          visionBaseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
          visionApiKey: 'sk-vision-secret-8888',
          visionModel: 'qwen-vl-max',
        },
        tokenTA
      );
      assert.equal(aiSave.status, 200);

      const aiGet = await reqJson(baseUrl, 'GET', '/api/classroom/teacher/ai-config', undefined, tokenTA);
      assert.equal(aiGet.status, 200);
      assert.equal(aiGet.data.configured, true);
      assert.ok(aiGet.data.apiKeyMasked.includes('****'));
      assert.ok(!JSON.stringify(aiGet.data).includes('sk-teacher-secret-9999'));
    });

    await runCheck('student personal AI config persistence & SSRF check', async () => {
      const badStu = await reqJson(
        baseUrl,
        'PUT',
        '/api/classroom/user/ai-config',
        { baseUrl: 'http://192.168.1.5/v1', apiKey: 'sk-bad', model: 'deepseek-chat' },
        tokenS1
      );
      assert.equal(badStu.status, 400);

      const saveStu = await reqJson(
        baseUrl,
        'PUT',
        '/api/classroom/user/ai-config',
        {
          baseUrl: 'https://api.deepseek.com/v1',
          apiKey: 'sk-stu-secret-5555',
          model: 'deepseek-chat',
          visionModel: 'qwen-vl-max',
          visionBaseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
          visionApiKey: 'sk-stu-vis-6666',
        },
        tokenS1
      );
      assert.equal(saveStu.status, 200);

      const getStu = await reqJson(baseUrl, 'GET', '/api/classroom/user/ai-config', undefined, tokenS1);
      assert.equal(getStu.status, 200);
      assert.equal(getStu.data.configured, true);
      assert.equal(getStu.data.model, 'deepseek-chat');
      assert.ok(getStu.data.apiKeyMasked.includes('****'));
      assert.ok(!JSON.stringify(getStu.data).includes('sk-stu-secret-5555'));
    });

    await runCheck('assignment publish, antiCheat student fetch & submit with photo', async () => {
      const pubRes = await reqJson(
        baseUrl,
        'POST',
        '/api/classroom/assignments',
        {
          title: 'HTTP E2E 测试作业',
          classId,
          kind: 'question-ids',
          questionIds: [mcqQ.id, structQ.id],
          antiCheat: true,
          teacherNote: '简答题请写清步骤',
        },
        tokenTA
      );
      assert.equal(pubRes.status, 200);
      hwCode = pubRes.data.assignment.shortCode;
      assert.match(hwCode, /^HW-[A-Z0-9]{6}$/);

      const hwFetch = await reqJson(baseUrl, 'GET', `/api/classroom/homework/${hwCode}`, undefined, tokenS1);
      assert.equal(hwFetch.status, 200);
      assert.equal(hwFetch.data.questions.length, 2);
      assert.equal(hwFetch.data.questions[0].correctOption, undefined);
      assert.equal(hwFetch.data.questions[0].explanationEn, undefined);

      const tinyPngBase64 =
        'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=';

      const subRes = await reqJson(
        baseUrl,
        'POST',
        '/api/classroom/homework/submit',
        {
          assignmentId: pubRes.data.assignment._id,
          studentName: '张同学',
          usedSeconds: 95,
          answers: [
            { id: mcqQ.id, type: 'mcq', choice: mcqQ.correctOption },
            { id: structQ.id, type: 'structured', text: 'exothermic delta H', photoBase64: tinyPngBase64 },
          ],
        },
        tokenS1
      );
      assert.equal(subRes.status, 200);
      const subId = subRes.data.submissionId as string;
      assert.ok(subId);

      // Pending queue isolation
      const qA = await reqJson(baseUrl, 'GET', '/api/classroom/submissions?status=pending', undefined, tokenTA);
      const qB = await reqJson(baseUrl, 'GET', '/api/classroom/submissions?status=pending', undefined, tokenTB);
      assert.equal(qA.data.pendingCount, 1);
      assert.equal(qA.data.items[0]._id, subId);
      assert.equal(qB.data.items.length, 0);

      // Teacher views detail with photoUrl & submits review with itemComments
      const detailA = await reqJson(baseUrl, 'GET', `/api/classroom/submissions/${subId}`, undefined, tokenTA);
      assert.equal(detailA.status, 200);
      assert.ok(detailA.data.submission.answers[1].photoUrl.startsWith('/api/classroom/uploads/'));

      const reviewRes = await reqJson(
        baseUrl,
        'POST',
        `/api/classroom/submissions/${subId}/review`,
        {
          scores: { [structQ.id]: structQ.marks },
          itemComments: { [structQ.id]: '步骤规范，注意单位 kJ mol-1' },
          teacherComment: '整体表现很好！',
        },
        tokenTA
      );
      assert.equal(reviewRes.status, 200);
      assert.equal(reviewRes.data.percentage, 100);

      // Student reads detail & Student 2 is isolated
      const stuDetail = await reqJson(
        baseUrl,
        'GET',
        `/api/classroom/student/submissions/${subId}`,
        undefined,
        tokenS1
      );
      assert.equal(stuDetail.status, 200);
      assert.equal(stuDetail.data.submission.teacherReviewed, true);
      assert.equal(stuDetail.data.submission.teacherComment, '整体表现很好！');
      assert.equal(
        stuDetail.data.submission.answers[1].teacherNote,
        '步骤规范，注意单位 kJ mol-1'
      );

      const stu2Denied = await reqJson(
        baseUrl,
        'GET',
        `/api/classroom/student/submissions/${subId}`,
        undefined,
        tokenS2
      );
      assert.ok(stu2Denied.status === 403 || stu2Denied.status === 404);
    });

    await runCheck('question bug report & teacher resolve workflow', async () => {
      const repCreate = await reqJson(
        baseUrl,
        'POST',
        '/api/classroom/reports',
        { questionId: mcqQ.id, reasons: ['截图缺失/模糊'], detail: 'E2E test report' },
        tokenS1
      );
      assert.equal(repCreate.status, 200);

      const repList = await reqJson(baseUrl, 'GET', '/api/classroom/reports?status=open', undefined, tokenTA);
      assert.equal(repList.status, 200);
      assert.ok(repList.data.items.some((r: any) => r.questionId === mcqQ.id));

      const repResolve = await reqJson(
        baseUrl,
        'POST',
        '/api/classroom/reports/resolve',
        { questionId: mcqQ.id, status: 'resolved', note: 'Fixed' },
        tokenTA
      );
      assert.equal(repResolve.status, 200);
    });
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    if (hadUsers && usersBackup !== null) fs.writeFileSync(USERS_FILE, usersBackup, 'utf8');
    else if (fs.existsSync(USERS_FILE)) fs.unlinkSync(USERS_FILE);

    if (hadCls && clsBackup !== null) fs.writeFileSync(CLASSROOM_FILE, clsBackup, 'utf8');
    else if (fs.existsSync(CLASSROOM_FILE)) fs.unlinkSync(CLASSROOM_FILE);

    if (fs.existsSync(UPLOADS_DIR)) {
      for (const f of fs.readdirSync(UPLOADS_DIR)) {
        if (!existingUploads.has(f)) {
          fs.unlinkSync(path.join(UPLOADS_DIR, f));
        }
      }
    }
  }

  console.log(`\nSUMMARY: ${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch((err) => {
  console.error('TEST RUNNER CRASH:', err);
  process.exit(1);
});
