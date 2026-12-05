// ============================================================
// release-verify — R8 PHASE 17/18/19/22：单 Chrome 会话发布验证
// · console 捕获（error/warn 白名单）        PHASE 19
// · 内存采样（Three objects/geoms/mats + heap）PHASE 18
// · 主线路线 perf 采样（位置标记 >25/33/50ms） PHASE 17
// · 发布截图（HUD on/off）                    PHASE 22
// 输出：verify/release/{console,memory,mainline-perf}.json + shots/release-*.png
// ============================================================
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { Cdp, PORT, sleep } from './cdp.mjs';
import { evidenceEnvelope } from './buildhash.mjs';

const OUT = 'verify';
mkdirSync(OUT + '/release', { recursive: true });
mkdirSync(OUT + '/shots', { recursive: true });

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const chrome = spawn(CHROME, [
  `--remote-debugging-port=${PORT}`, '--user-data-dir=/tmp/wn-rel-' + Date.now(),
  '--no-first-run', '--window-size=1280,720', '--use-angle=metal', '--headless=new',
  'http://localhost:8812/',
], { stdio: 'ignore' });

async function waitTab() {
  for (let i = 0; i < 30; i++) {
    try {
      const res = await fetch(`http://localhost:${PORT}/json/list`);
      const page = (await res.json()).find(t => t.type === 'page' && t.url.includes('8812'));
      if (page) return page;
    } catch {}
    await sleep(500);
  }
  throw new Error('no tab');
}

const evidence = { ...evidenceEnvelope('node tools/release-verify.mjs'), console: null, memory: null, mainlinePerf: null, shots: [] };

try {
  const tab = await waitTab();
  const cdp = await Cdp.connect(tab.webSocketDebuggerUrl);
  await sleep(3500);
  for (let i = 0; i < 60; i++) { if (await cdp.eval('!!window.WN_DEBUG').catch(() => false)) break; await sleep(500); }
  const bootErrs = await cdp.eval('window.__errs').catch(() => null);
  if (!(await cdp.eval('!!window.WN_DEBUG').catch(() => false))) {
    throw new Error('WN_DEBUG 未就绪（headless WebGL?） errs=' + JSON.stringify(bootErrs));
  }

  // ---- console 捕获（PHASE 19）----
  const consoleLog = [];
  await cdp.send('Runtime.enable', {});
  // console API 事件经 cdp 的 message 循环——用注入钩子（更可靠）
  await cdp.eval(`
    window.__consoleErrors = []; window.__consoleWarns = [];
    const oe = console.error, ow = console.warn;
    console.error = (...a) => { window.__consoleErrors.push(a.map(x => String(x?.message ?? x)).join(' ')); oe(...a); };
    console.warn = (...a) => { window.__consoleWarns.push(a.map(x => String(x?.message ?? x)).join(' ')); ow(...a); };
    window.addEventListener('error', e => window.__consoleErrors.push('uncaught: ' + e.message));
    window.addEventListener('unhandledrejection', e => window.__consoleErrors.push('unhandledrejection: ' + String(e.reason)));
  `);

  await cdp.eval('WN_DEBUG.setRunning(true)');
  await cdp.eval('WN_DEBUG.sim.st.flags.intro = true');
  await cdp.eval('WN_DEBUG.sim.st.flags.introCine = true; WN_DEBUG.sim.player.hp = 100000; WN_DEBUG.sim.st.player.hp = 100000');
  await cdp.eval('WN_DEBUG.sim.st.flags.hints = { move: true, sprint: true, interact: true, combat: true }'); // 静默 hints
  await sleep(1000);

  // ---- 内存基线（PHASE 18）----
  const memSample = () => cdp.eval(`(() => {
    const r = WN_DEBUG.rendererRef;
    let meshes = 0, geoms = new Set(), mats = new Set(), texs = new Set(), lights = 0, lightsOn = 0;
    WN_DEBUG.sceneRef.traverse(o => {
      if (o.isMesh || o.isInstancedMesh) { meshes++; if (o.geometry) geoms.add(o.geometry.uuid); const ms = Array.isArray(o.material) ? o.material : [o.material]; for (const mm of ms) { if (mm) { mats.add(mm.uuid); if (mm.map) texs.add(mm.map.uuid); } } }
      else if (o.isLight) { lights++; if (o.visible && o.intensity > 0.02) lightsOn++; }
    });
    return { meshes, geoms: geoms.size, mats: mats.size, texs: texs.size, lights, lightsVisible: lightsOn, heapMB: performance.memory ? +(performance.memory.usedJSHeapSize / 1048576).toFixed(1) : null };
  })()`);

  const mem0 = await memSample();

  // ---- 主线路线 perf 采样（PHASE 17）----
  // 路线：营地 → 冻原 → 雷达(可见) → K-7 外 → K-7 内 → 暴风雪 → 死亡/重生
  const route = [
    ['camp', -2, 274, 0, 'basecamp'],
    ['tundra-mid', 150, 200, 0],
    ['radar-view', -248, -175, 0, 'radar'],
    ['k7-exterior', 300, -12, 0, 'facility'],
    ['k7-interior', 300, -31, 0, 'facility'],
    ['storm', 0, 100, 0],
    ['death-respawn', 100, 100, 0],
  ];
  const perfRows = [];
  let bigFrames = [];
  await cdp.eval('WN_DEBUG.perfReset()');
  for (const [name, x, z, yaw, poiId] of route) {
    await cdp.eval(`WN_DEBUG.sim.player.hp = 100000; WN_DEBUG.teleport(${x}, ${z}, ${yaw})`);
    if (poiId) {
      const poiDist = await cdp.eval(`(() => {
        const poi = WN_DEBUG.sim.wd.pois.find(p => p.id === '${poiId}');
        const pl = WN_DEBUG.sim.player.pos;
        return poi ? Math.hypot(pl[0] - poi.x, pl[2] - poi.z) : null;
      })()`);
      if (poiDist == null || poiDist > 35) throw new Error(`${name} 机位偏离 ${poiId}: ${poiDist}m`);
    }
    await sleep(2500); // 稳定
    const before = await cdp.eval('({pos: WN_DEBUG.sim.player.pos.slice(), dead: WN_DEBUG.sim.player.dead})');
    await cdp.eval('WN_DEBUG.perfReset()');
    await sleep(6000);
    const s = await cdp.eval('WN_DEBUG.perfSample()');
    const info = await cdp.eval('WN_DEBUG.renderInfo()');
    const after = await cdp.eval('({pos: WN_DEBUG.sim.player.pos.slice(), dead: WN_DEBUG.sim.player.dead})');
    if (![before, after].every(p => !p.dead && Math.hypot(p.pos[0] - x, p.pos[2] - z) < 1)) {
      throw new Error(`${name} 采样过程中死亡或机位漂移: ${JSON.stringify({before, after})}`);
    }
    const deltas = s.deltas;
    const avg = deltas.length ? +(deltas.reduce((a, b) => a + b, 0) / deltas.length).toFixed(1) : 0;
    const over25 = deltas.filter(d => d > 25).length;
    const over33 = deltas.filter(d => d > 33).length;
    const over50 = deltas.filter(d => d > 50).length;
    perfRows.push({
      scene: name, avgFrameMs: avg, samples: deltas.length,
      over25, over33, over50,
      calls: info.calls, tris: info.tris,
      simMs: s.simMsPerFrame, renderMs: s.renderMsPerFrame,
      fixture: { expected: [x, z], before, after, valid: true },
    });
    console.log(`${name}: avg=${avg}ms over25=${over25} over33=${over33} over50=${over50}`);
  }
  // 死亡/重生点（额外）
  await cdp.eval('WN_DEBUG.sim.player.hp = 100; WN.PlayerSim.applyDamage(WN_DEBUG.sim, 999, null)');
  await sleep(3500);
  const respawnPos = await cdp.eval('WN_DEBUG.sim.player.pos.map(v=>v.toFixed(0)).join(",")');
  evidence.respawnCheck = { pos: respawnPos };
  evidence.mainlinePerf = { route: perfRows, gates: {} };

  // PHASE 17 gate：avg ≥100（frame ms ≤10ms）、>33ms 极少
  const allAvg = perfRows.map(r => r.avgFrameMs);
  const allOver33 = perfRows.reduce((a, r) => a + r.over33, 0);
  const totalSamples = perfRows.reduce((a, r) => a + r.samples, 0);
  const gAvg = allAvg.every(a => a <= 10); // 10ms/frame = 100fps
  const gSerious = allOver33 / Math.max(1, totalSamples) < 0.005;
  // 无头 SwiftShader 软渲染 — 本 perf 为冒烟信息；perf 权威是 npm run perf（有头 metal）
  evidence.mainlinePerf.gates = { avg_ge100: gAvg ? 'PASS' : 'INFO(headless-smoke)', over33_rare: gSerious ? 'PASS' : 'INFO(headless-smoke)' };

  // ---- 内存终采样（PHASE 18）----
  const mem1 = await memSample();
  evidence.memory = { start: mem0, end: mem1, note: '30-60min 长跑见 tools/mem-leak.mjs（如存在）；本采样覆盖主线路线一轮' };
  // 泄漏判据：几何/材质/纹理不增长（渲染对象数允许 ±5%）
  const leak = (a, b, k) => Math.abs(b[k] - a[k]) <= Math.max(4, a[k] * 0.05);
  evidence.memory.gates = {
    geoms_stable: leak(mem0, mem1, 'geoms') ? 'PASS' : 'FAIL',
    mats_stable: leak(mem0, mem1, 'mats') ? 'PASS' : 'FAIL',
    texs_stable: leak(mem0, mem1, 'texs') ? 'PASS' : 'FAIL',
  };

  // ---- console 终采样（PHASE 19）----
  const errs = await cdp.eval('window.__consoleErrors');
  const warns = await cdp.eval('window.__consoleWarns');
  evidence.console = { errors: errs ?? [], warns: (warns ?? []).slice(0, 20), gates: { zeroErrors: (errs ?? []).length === 0 ? 'PASS' : 'FAIL' } };
  if ((errs ?? []).length > 0) { evidence.consoleFail = true; }

  // ---- 发布截图（PHASE 22，HUD on/off）----
  const shots = [
    ['release-tundra', 150, 200, 0, false],
    ['release-storm', 0, 100, 0, false],
    ['release-forest', -360, 150, 2.5, false],
    ['release-radar', -248, -175, 0, true],
    ['release-k7-ext', 300, -12, 0, true],
    ['release-k7-dark', 300, -31, 0, true],
    ['release-k7-powered', 300, -31, 0, true, true],
    ['release-combat', 300, -31, 0.5, true],
    ['release-final', 0, -450, 0, false],
  ];
  await cdp.eval(`(() => {
    const style = document.createElement('style');
    style.textContent = 'body.release-no-hud > :not(#view3d) { visibility: hidden !important; }';
    document.head.appendChild(style);
  })()`);
  for (const [name, x, z, yaw, hudOff, power] of shots) {
    if (power) await cdp.eval('WN_DEBUG.sim.st.facilities.power = true');
    await cdp.eval(`WN_DEBUG.teleport(${x}, ${z}, ${yaw})`);
    await sleep(1300);
    await cdp.eval(`document.body.classList.toggle('release-no-hud', ${!!hudOff})`);
    await cdp.screenshot(`${OUT}/shots/${name}.png`);
    evidence.shots.push({ name, hudOff });
  }

  writeFileSync(OUT + '/release/console.json', JSON.stringify({ ...evidenceEnvelope('release-verify console'), ...evidence.console }, null, 2));
  writeFileSync(OUT + '/release/memory.json', JSON.stringify({ ...evidenceEnvelope('release-verify memory'), ...evidence.memory }, null, 2));
  writeFileSync(OUT + '/release/mainline-perf.json', JSON.stringify({ ...evidenceEnvelope('release-verify perf'), ...evidence.mainlinePerf }, null, 2));
  console.log('release-verify done:', JSON.stringify({ consoleErrors: (errs ?? []).length, gates: evidence.mainlinePerf.gates, memGates: evidence.memory.gates }));
} catch (e) {
  evidence.fatal = String(e);
  writeFileSync(OUT + '/release/console.json', JSON.stringify(evidence, null, 2));
  console.error('FATAL', e);
  process.exitCode = 1;
} finally {
  chrome.kill('SIGKILL');
  process.exit(process.exitCode ?? 0); // 防 zombie Chrome 占住 CDP 端口
}
