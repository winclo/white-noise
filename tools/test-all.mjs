// ============================================================
// test-all — 统一测试入口（R6 PHASE 5）
// npm test          = quick（core + pp + fixtures + weapons，快速反馈）
// npm run test:long = long（integration：B1/B2/K1-K5，长程 E2E）
// npm run test:all  = quick + long（release Gate，REPORT 只认它）
// 证据：verify/evidence/test-totals.json（绑定 buildHash，含 quick/long 时长）
// 超时：显式 TIMEOUT，不允许静默挂住。
// R9.1：spawnSync 的 timeout 只 SIGKILL `node --test` 主进程——其派生的
// worker 子进程继承 stdout 管道继续存活，spawnSync 等管道 EOF 永久阻塞
// （外部评审两轮实测"npm test 不退出"的根因）。改为 detached 进程组 +
// 超时 kill(-pid) 全组击杀，管道必关、必退出。
// ============================================================
import { spawn } from 'node:child_process';
import { openSync, closeSync, readFileSync, unlinkSync } from 'node:fs';
import { writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { evidenceEnvelope, TOOL_VERSION } from './buildhash.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

// 分层定义
const QUICK = [
  { name: 'campaign', files: ['test/campaign.test.js','test/chapters.test.js'], timeoutMs: 180_000 },
  { name: 'core', files: ['test/unit.test.js', 'test/ai.test.js', 'test/world.test.js', 'test/r2.test.js'], timeoutMs: 300_000 },
  { name: 'pp', files: ['test/pp.test.js', 'test/perception-bot.test.js'], timeoutMs: 120_000 },
  { name: 'fixtures', files: ['test/fixtures.test.js'], timeoutMs: 120_000 },
  { name: 'r8', files: ['test/e2e-mainline.test.js', 'test/save-reload.test.js', 'test/death-respawn.test.js', 'test/input-combos.test.js', 'test/kspace.test.js'], timeoutMs: 300_000 },
  { name: 'weapons', files: ['test/weapons-switch.test.js', 'test/weapon-tac.test.js'], timeoutMs: 120_000 },
  { name: 'viewmodel', files: ['test/viewmodel-assets.test.js','test/arm-reach.test.js'], timeoutMs: 120_000 },
  { name: 'grenades', files: ['test/grenades.test.js'], timeoutMs: 120_000 },
  { name: 'projectiles', files: ['test/projectiles.test.js'], timeoutMs: 120_000 },
  { name: 'review', files: ['test/review-regressions.test.js'], timeoutMs: 120_000 },
  { name: 'r14', files: ['test/r14.test.js'], timeoutMs: 120_000 },
  { name: 'r20', files: ['test/r20.test.js'], timeoutMs: 120_000 },
  { name: 'cover', files: ['test/cover.test.js'], timeoutMs: 120_000 },
  { name: 'squad', files: ['test/squad.test.js'], timeoutMs: 180_000 },
  { name: 'reportmeta', files: ['test/report-meta.test.js'], timeoutMs: 120_000 },
];
const LONG = [
  { name: 'integration', files: ['test/bot.test.js', 'test/k-gates.test.js', 'test/k4k5.test.js'], timeoutMs: 900_000 },
];
const SETS = { quick: QUICK, long: LONG, all: [...QUICK, ...LONG] };

// --test-force-exit：子测试全部结束后强制退出（防残留句柄挂住不退出）；
// --test-concurrency=2：峰值负载减半，慢机器上更稳（总时长 +~30% 可接受）
// R9.6 防弹化：①process.execPath 绝对路径——spawn('node') 走 PATH，nvm/volta
// 类 shim 会让真实 node 逃出进程组，kill(-pid) 杀不到 → 孤儿占管道挂死（外部
// 评审环境实测）；②stdio 重定向到文件——管道 EOF 是挂死机制本体，文件句柄
// 不随孙进程存活，close 事件必达、父进程永不因管道阻塞。
let __seq = 0;
function runGroup(files, timeoutMs) {
  return new Promise((resolve) => {
    const outPath = join(ROOT, 'verify', `.test-out-${process.pid}-${__seq++}.log`);
    const outFd = openSync(outPath, 'w');
    const child = spawn(process.execPath, ['--test', '--test-force-exit', '--test-concurrency=2', ...files], {
      cwd: ROOT, stdio: ['ignore', outFd, outFd], detached: true,
    });
    closeSync(outFd);
    let timedOut = false, settled = false;
    const killer = setTimeout(() => {
      timedOut = true;
      try { if (child.pid) process.kill(-child.pid, 'SIGKILL'); } catch { try { child.kill('SIGKILL'); } catch {} /* 已退出 */ }
    }, timeoutMs);
    const finish = (status, signal, error = null) => {
      if (settled) return;
      settled = true;
      clearTimeout(killer);
      let out = '';
      try { out = readFileSync(outPath, 'utf8'); } catch {}
      if (error) out += `\nrunner error: ${error.stack || error}\n`;
      try { unlinkSync(outPath); } catch {}
      resolve({ status, signal, out, timedOut });
    };
    child.on('error', (err) => finish(1, null, err));
    child.on('close', (code, signal) => finish(code, signal));
  });
}

const which = process.argv[2] ?? 'quick';
if (!SETS[which]) {
  console.error(`unknown suite '${which}' — valid: quick, long, all`);
  process.exit(2);
}
const groups = SETS[which];
// Refresh physical approach coordinates from this build before tests use them.
// A route failure is a gate failure, never hidden behind an older JSON artifact.
if (groups.some(g=>g.name==='campaign'||g.name==='r8')) {
  const {result}=await import('./campaign-audit.mjs');
  if(result.failures.length)process.exit(1);
}
const missing = groups.flatMap(g => g.files.filter(f => !existsSync(join(ROOT, f))));
if (missing.length) {
  console.error(`missing test files: ${missing.join(', ')}`);
  process.exit(2);
}

const totals = { tests: 0, pass: 0, fail: 0, skipped: 0 };
const groupResults = {};
const perTest = {};
const durations = { quickMs: 0, longMs: 0, totalMs: 0 };
const t0 = Date.now();
let anyFail = false;

for (const g of groups) {
  const isLong = LONG.some(l => l.name === g.name);
  console.error(`\n=== [${g.name}] ${g.files.join(' ')} ===`);
  const gt0 = Date.now();
  const r = await runGroup(g.files, g.timeoutMs);
  const dur = Date.now() - gt0;
  if (isLong) durations.longMs += dur; else durations.quickMs += dur;
  process.stdout.write(r.out);

  // 超时：显式报告，不算静默（kill(-pid) 后 signal=SIGKILL / timedOut 双确认）
  const timedOut = r.timedOut || r.signal === 'SIGKILL';

  const grab = (key) => {
    const m = r.out.match(new RegExp(`(?:^|\\n)[#ℹ]\\s*${key}\\s+(\\d+)`));
    return m ? +m[1] : null;
  };
  // 逐测试结果：node 24 管道默认 spec 报告器（✔/✖ 前缀）；TAP 行作后备
  for (const m of r.out.matchAll(/^✔\s(.+?)\s\(\d+(?:\.\d+)?ms\)\s*$/gm)) perTest[m[1].trim()] = 'pass';
  for (const m of r.out.matchAll(/^✖\s(.+?)\s\(\d+(?:\.\d+)?ms\)\s*$/gm)) perTest[m[1].trim()] = 'fail';
  for (const m of r.out.matchAll(/^(not )?ok \d+ - (.+)$/gm)) perTest[m[2].trim()] = m[1] ? 'fail' : 'pass';

  const gr = {
    tests: grab('tests'), pass: grab('pass'), fail: grab('fail'), skipped: grab('skipped') ?? grab('skip'),
    exitCode: r.status ?? 1, durationMs: dur, timedOut,
  };
  if (timedOut) {
    gr.fail = (gr.fail ?? 0) + 1;
    console.error(`\n⏱ TIMEOUT: [${g.name}] 超过 ${Math.round(g.timeoutMs / 1000)}s 被强制终止（进程组 SIGKILL）`);
  }
  if (gr.tests === null && !timedOut) { // 解析失败视为失败，不允许静默通过
    gr.tests = 0; gr.pass = 0; gr.fail = 1; gr.parseError = true;
  }
  if (gr.exitCode !== 0 && !timedOut && gr.fail === 0) {
    gr.fail = 1;
    gr.runnerError = true;
  }
  groupResults[g.name] = gr;
  totals.tests += gr.tests ?? 0; totals.pass += gr.pass ?? 0; totals.fail += gr.fail ?? 0; totals.skipped += gr.skipped ?? 0;
  if ((gr.fail ?? 1) > 0 || gr.exitCode !== 0 || timedOut) anyFail = true;
}
durations.totalMs = Date.now() - t0;

const evidence = {
  ...evidenceEnvelope(`node tools/test-all.mjs ${which}`),
  suite: which,
  groups: groupResults,
  perTest,
  totals,
  durations,
  verdict: anyFail ? 'FAIL' : 'PASS',
};
const isFullRun = which === 'all';
mkdirSync(join(ROOT, 'verify', 'evidence'), { recursive: true });
// all 跑写正式证据；quick/long 单跑写 side 文件（正式 REPORT 只认 all）
writeFileSync(join(ROOT, 'verify', 'evidence', isFullRun ? 'test-totals.json' : `test-totals-${which}.json`), JSON.stringify(evidence, null, 2));
console.error(`\nTOTAL=${totals.tests} PASS=${totals.pass} FAIL=${totals.fail} SKIP=${totals.skipped} → ${evidence.verdict}`);
console.error(`durations: quick=${(durations.quickMs / 1000).toFixed(1)}s long=${(durations.longMs / 1000).toFixed(1)}s total=${(durations.totalMs / 1000).toFixed(1)}s (toolVersion ${TOOL_VERSION})`);
if (!isFullRun) console.error(`(side evidence → test-totals-${which}.json；release Gate 需 test:all)`);
else console.error('evidence → verify/evidence/test-totals.json');
process.exit(anyFail ? 1 : 0);
