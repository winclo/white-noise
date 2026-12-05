// ============================================================
// report-meta — R6 PHASE 0.3：report 退出码纪律的 meta-test
// M1: 构造 STALE 证据（buildHash 不符）→ npm run report 必须 exit≠0
// M2: 构造 Gate FAIL 证据（real-input latest 非全过）→ 必须 exit≠0
// 全程使用临时证据目录与临时输出文件，不触碰真实证据。
// ============================================================
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, rmSync, cpSync, existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');

import { computeBuildHash } from '../tools/buildhash.mjs';
import { assessPerfSample } from '../tools/perf-gates.mjs';

function makeTmpEvidence() {
  const dir = join(tmpdir(), `wn-meta-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  mkdirSync(dir, { recursive: true });
  const bh = computeBuildHash(ROOT).full;
  for (const f of ['test-totals.json', 'perf.json', 'visual-judge.json', 'sky.json', 'real-input-last.json']) {
    const src = join(ROOT, 'verify/evidence', f);
    if (existsSync(src)) {
      const obj = JSON.parse(readFileSync(src, 'utf8'));
      obj.buildHash = bh;
      // Borrow the JSON schema, not the last run's verdict. These are synthetic
      // positive fixtures written ONLY to this temporary directory. Otherwise
      // a previous product failure makes the report test itself fail forever.
      if (f === 'test-totals.json') {
        for (const g of Object.values(obj.groups)) Object.assign(g, { pass: g.tests, fail: 0, skipped: 0, exitCode: 0, timedOut: false });
        for (const name of Object.keys(obj.perTest)) obj.perTest[name] = 'pass';
        Object.assign(obj.totals, { pass: obj.totals.tests, fail: 0, skipped: 0 });
        obj.verdict = 'PASS';
      }
      if (f === 'perf.json') {
        delete obj.fatal;
        const names = ['camp', 'tundra', 'facility', 'storm', 'combat'];
        obj.scenes = Object.fromEntries(names.map(name => [name, {valid:true, avgFps:120, over25Pct:0, hist:{n:120}}]));
        obj.gates = Object.fromEntries(names.map(name => [name, {avgFps_ge110:'PASS', over25_le_0p5pct:'PASS'}]));
      }
      if (f === 'sky.json') obj.gates.allClear = true;
      if (f === 'real-input-last.json') for (const item of obj.results) if (item.result !== 'ENV') item.result = 'PASS';
      // 现场 G20 可以诚实地保持 FAIL；这里只构造报告逻辑的正例。
      if (f === 'visual-judge.json') obj.gates = { ...obj.gates, G18_radar: true, G19_trees: true, G20_heroRoom: true };
      writeFileSync(join(dir, f), JSON.stringify(obj, null, 2));
    }
  }
  const r7Baseline = join(ROOT, 'verify/evidence/r7-baseline');
  if (existsSync(r7Baseline)) cpSync(r7Baseline, join(dir, 'r7-baseline'), { recursive: true });
  const relDir = join(dir, 'release');
  mkdirSync(relDir, { recursive: true });
  for (const f of ['build.json', 'mainline-perf.json', 'console.json', 'memory.json']) {
    const src = join(ROOT, 'verify/release', f);
    if (!existsSync(src)) continue;
    const obj = JSON.parse(readFileSync(src, 'utf8'));
    if (f === 'build.json') {
      obj.releaseBuildHash = bh;
      obj.releaseBuildHashShort = bh.slice(0, 12);
      obj.staleEvidence = [];
      obj.verdict = 'LOCKED';
      for (const ev of Object.values(obj.evidence ?? {})) ev.buildHash = bh;
    } else {
      obj.buildHash = bh;
      if (obj.gates) for (const key of Object.keys(obj.gates)) obj.gates[key] = 'PASS';
      if (f === 'console.json') obj.errors = [];
    }
    writeFileSync(join(relDir, f), JSON.stringify(obj, null, 2));
  }
  return dir;
}

function runReport(evDir, outFile) {
  return spawnSync('node', ['tools/report.mjs'], {
    cwd: ROOT, encoding: 'utf8',
    env: { ...process.env, REPORT_EVIDENCE_DIR: evDir, REPORT_RELEASE_DIR: join(evDir, 'release'), REPORT_OUTPUT: outFile },
  });
}

test('M1: 构造 STALE 证据（buildHash 不符）→ report exit≠0', () => {
  const dir = makeTmpEvidence();
  const out = join(tmpdir(), 'wn-meta-report-m1.md');
  try {
    // 篡改 perf.json 的 buildHash → 旧证据
    const perf = JSON.parse(readFileSync(join(dir, 'perf.json'), 'utf8'));
    perf.buildHash = '0'.repeat(64);
    writeFileSync(join(dir, 'perf.json'), JSON.stringify(perf));
    const r = runReport(dir, out);
    assert.notEqual(r.status, 0, `STALE 证据必须 exit≠0 (status=${r.status})`);
    assert.match(r.stderr ?? r.stdout ?? '', /STALE EVIDENCE/, '应报 STALE EVIDENCE');
    assert.ok(!existsSync(out) || !readFileSync(out, 'utf8').includes('G2 全证据 buildHash 绑定当前源码 | PASS'), 'G2 不得显示 PASS');
  } finally {
    rmSync(dir, { recursive: true, force: true });
    if (existsSync(out)) rmSync(out, { force: true });
  }
});

test('M2: 构造 Gate FAIL 证据（real-input latest 非全过）→ report exit≠0', () => {
  const dir = makeTmpEvidence();
  const out = join(tmpdir(), 'wn-meta-report-m2.md');
  try {
    // 篡改 real-input-last.json：注入一个 FAIL 项（模拟"latest 失败但 last-pass 存在"）
    const ri = JSON.parse(readFileSync(join(dir, 'real-input-last.json'), 'utf8'));
    if (ri.results?.length) ri.results[0].result = 'FAIL';
    ri.allPass = false;
    writeFileSync(join(dir, 'real-input-last.json'), JSON.stringify(ri));
    const r = runReport(dir, out);
    assert.notEqual(r.status, 0, `latest 非 100% PASS 必须 exit≠0 (status=${r.status})`);
    assert.match((r.stderr ?? '') + (r.stdout ?? ''), /real-input latest 有真实 FAIL/, '应明确报 latest 失败');
  } finally {
    rmSync(dir, { recursive: true, force: true });
    if (existsSync(out)) rmSync(out, { force: true });
  }
});

test('M3: 干净且绑定当前 build 的证据 → report exit=0', () => {
  const needed = ['test-totals.json', 'perf.json', 'visual-judge.json', 'sky.json', 'real-input-last.json'];
  for (const f of needed) {
    const p = join(ROOT, 'verify/evidence', f);
    if (!existsSync(p)) return test.skip(`证据未集齐: ${f}`);
    try {
      if (!JSON.parse(readFileSync(p, 'utf8')).buildHash) return test.skip(`${f} 未绑定 buildHash（待终验重生成）`);
    } catch { return test.skip(`${f} 解析失败`); }
  }
  const out = join(tmpdir(), 'wn-meta-report-m3.md');
  const dir = makeTmpEvidence();
  try {
    const r = runReport(dir, out);
    // 允许 BLOCKED（如真人 playtest），不允许 FAIL
    assert.equal(r.status, 0, `干净证据应 exit=0（stderr=${(r.stderr ?? '').slice(0, 300)}）`);
    const report = readFileSync(out, 'utf8');
    if (JSON.parse(readFileSync(join(dir, 'real-input-last.json'), 'utf8')).results.some(item => item.result === 'ENV')) {
      assert.match(report, /RC-G5 real-input 全 PASS（或 ENV 阻塞） \| BLOCKED/, '环境阻塞不得误报 PASS');
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
    if (existsSync(out)) rmSync(out, { force: true });
  }
});

test('M4: 旧 release build 不能被报告成锁定当前构建', () => {
  const dir = makeTmpEvidence();
  const out = join(tmpdir(), 'wn-meta-report-m4.md');
  try {
    const path = join(dir, 'release', 'build.json');
    const build = JSON.parse(readFileSync(path, 'utf8'));
    build.releaseBuildHash = '0'.repeat(64);
    writeFileSync(path, JSON.stringify(build));
    const r = runReport(dir, out);
    assert.notEqual(r.status, 0);
    assert.match(readFileSync(out, 'utf8'), /RC-G1 release build hash 冻结 \| FAIL/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
    if (existsSync(out)) rmSync(out, { force: true });
  }
});

test('M5: 模型资源改变必须改变构建指纹', () => {
  const root = mkdtempSync(join(tmpdir(), 'wn-hash-assets-'));
  try {
    for (const dir of ['src', 'test', 'tools', 'assets/models']) mkdirSync(join(root, dir), { recursive: true });
    for (const file of ['package.json', 'index.html', 'three.min.js']) writeFileSync(join(root, file), 'fixture');
    const model = join(root, 'assets/models/example.glb');
    writeFileSync(model, Buffer.from([1, 2, 3]));
    const before = computeBuildHash(root).full;
    writeFileSync(model, Buffer.from([1, 2, 4]));
    assert.notEqual(computeBuildHash(root).full, before);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('M6: 视觉基础 Gate FAIL 必须让 report exit≠0', () => {
  const dir = makeTmpEvidence();
  const out = join(tmpdir(), 'wn-meta-report-m6.md');
  try {
    const path = join(dir, 'visual-judge.json');
    const visual = JSON.parse(readFileSync(path, 'utf8'));
    visual.gates.G20_heroRoom = false;
    writeFileSync(path, JSON.stringify(visual));
    const r = runReport(dir, out);
    assert.notEqual(r.status, 0, '基础视觉 Gate FAIL 不能返回成功退出码');
    assert.match(readFileSync(out, 'utf8'), /G20 K-7 hero room 无 blockout \| FAIL/);
    assert.match(r.stderr ?? '', /R6 Gate FAIL/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
    if (existsSync(out)) rmSync(out, { force: true });
  }
});

test('M7: 实际测试组 FAIL 仍必须阻止报告通过', () => {
  const dir = makeTmpEvidence(), out = join(dir, 'report.md');
  try {
    const path = join(dir, 'test-totals.json');
    const totals = JSON.parse(readFileSync(path, 'utf8'));
    totals.groups.core.fail = 1;
    totals.groups.core.pass--;
    totals.totals.fail = 1;
    totals.totals.pass--;
    totals.verdict = 'FAIL';
    writeFileSync(path, JSON.stringify(totals));
    const result = runReport(dir, out);
    assert.notEqual(result.status, 0);
    assert.match(readFileSync(out, 'utf8'), /G4 quick 全绿 \| FAIL/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('M8: 性能启动失败且零采样不得假通过', () => {
  const dir = makeTmpEvidence(), out = join(dir, 'report.md');
  try {
    const path = join(dir, 'perf.json');
    const perf = JSON.parse(readFileSync(path, 'utf8'));
    Object.assign(perf, {fatal:'fixture: page unavailable', scenes:{}, gates:{}});
    writeFileSync(path, JSON.stringify(perf));
    const result = runReport(dir, out);
    assert.notEqual(result.status, 0);
    assert.match(readFileSync(out, 'utf8'), /G16 perf avg ≥110 \| FAIL/);
    assert.match(result.stderr, /perf 采样缺失或启动失败/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('M9: 错误机位的高帧率采样不得通过报告', () => {
  const dir = makeTmpEvidence(), out = join(dir, 'report.md');
  try {
    const path = join(dir, 'perf.json');
    const perf = JSON.parse(readFileSync(path, 'utf8'));
    perf.scenes.facility.valid = false;
    writeFileSync(path, JSON.stringify(perf));
    const result = runReport(dir, out);
    assert.notEqual(result.status, 0);
    assert.match(readFileSync(out, 'utf8'), /G16 perf avg ≥110 \| FAIL/);
  } finally { rmSync(dir, {recursive:true,force:true}); }
});

const perfSample = {valid:true,avgFps:120,over25Pct:0,hist:{n:1200}};
const blank60 = {url:'about:blank',visibility:'visible',n:100,stable60Pct:100,over25Pct:0,avgFps:60};
test('PERF1: 游戏平均 80 FPS 不能把 110 FPS 门槛缩到 80 以下', () => {
  const gates = assessPerfSample({...perfSample,avgFps:80}, {blank:{...blank60,avgFps:80,stable60Pct:0}});
  assert.equal(gates.avgFps_ge110, 'FAIL');
});
test('PERF2: 游戏帧尖峰不能自行证明共载并豁免失败', () => {
  const gates = assessPerfSample({...perfSample,avgFps:90,over25Pct:3,p1Fps:40});
  assert.equal(gates.avgFps_ge110, 'FAIL');
  assert.equal(gates.over25_le_0p5pct, 'FAIL');
});
test('PERF3: 真正的稳定 60 Hz 空白页只使 FPS 阻塞，不得通过', () => {
  const gates = assessPerfSample({...perfSample,avgFps:59.8}, {blank:blank60});
  assert.equal(gates.avgFps_ge110, 'BLOCKED');
  assert.equal(gates.over25_le_0p5pct, 'PASS');
  assert.equal(assessPerfSample({...perfSample,avgFps:40}, {blank:blank60}).avgFps_ge110, 'FAIL');
});
test('PERF4: 空采样或错误场景即便有高 FPS 也失败', () => {
  assert.ok(Object.values(assessPerfSample(null)).every(v=>v==='FAIL'));
  assert.ok(Object.values(assessPerfSample({...perfSample,valid:false})).every(v=>v==='FAIL'));
});
test('PERF5: 达到明确门槛的有效场景通过，战斗采用 105 FPS 和 1%', () => {
  assert.ok(Object.values(assessPerfSample(perfSample)).every(v=>v==='PASS'));
  assert.ok(Object.values(assessPerfSample({...perfSample,avgFps:106,over25Pct:.8},{combat:true})).every(v=>v==='PASS'));
  assert.equal(assessPerfSample({...perfSample,avgFps:106,over25Pct:.8}).avgFps_ge110, 'FAIL');
});
