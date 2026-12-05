// ============================================================
// guide-accept — 任务目标指引真机验收：
// 屏幕标记在场/目标行距离/背对边缘钳制/近距隐藏/
// 地图目标菱形+虚线（像素断言）/console 零错误
// ============================================================
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { Cdp, PORT, sleep } from './cdp.mjs';
import { evidenceEnvelope } from './buildhash.mjs';

const OUT = 'verify';
mkdirSync(OUT + '/evidence', { recursive: true });
mkdirSync(OUT + '/shots', { recursive: true });

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const URL_ = 'http://localhost:8812/';

const chrome = spawn(CHROME, [
  `--remote-debugging-port=${PORT}`,
  '--user-data-dir=/tmp/wn-guide-' + Date.now(),
  '--no-first-run', '--no-default-browser-check',
  '--window-size=1280,720', '--use-angle=metal',
  URL_,
], { stdio: 'ignore' });

const steps = [];

async function waitTab(retries = 30) {
  for (let i = 0; i < retries; i++) {
    try {
      const res = await fetch(`http://localhost:${PORT}/json/list`);
      const tabs = await res.json();
      const page = tabs.find(t => t.type === 'page' && t.url.includes('8812'));
      if (page) return page;
    } catch { /* chrome 启动中 */ }
    await sleep(500);
  }
  throw new Error('chrome tab not found');
}

try {
  const tab = await waitTab();
  const cdp = await Cdp.connect(tab.webSocketDebuggerUrl);
  await sleep(3200);
  await cdp.eval('WN_DEBUG.setRunning(true)');
  await cdp.eval('WN_DEBUG.sim.st.flags.intro = true');
  await cdp.eval('WN_DEBUG.sim.enemies.forEach(e => e.alive = false)');
  await sleep(400);

  // N1: 标记在场 + 目标行含距离
  const n1 = await cdp.eval(`(() => {
    const el = document.getElementById('obj-marker');
    const line = document.getElementById('objective').textContent;
    return { shown: el.style.display === 'block', line, hasM: /· \\d+m$/.test(line) };
  })()`);
  steps.push({ step: 'N1 标记在场+目标行距离', result: (n1.shown && n1.hasM) ? `PASS ${n1.line}` : 'FAIL ' + JSON.stringify(n1) });

  // N2: 面向目标 → 标记在屏内（非 edge）
  const yawRadar = await cdp.eval('WN.Mx.yawFrom([-248 - WN_DEBUG.sim.player.pos[0], 0, -195 - WN_DEBUG.sim.player.pos[2]])');
  await cdp.eval(`WN_DEBUG.teleport(0, 340, ${yawRadar}, 0.02)`);
  await sleep(700);
  const n2 = await cdp.eval(`(() => {
    const el = document.getElementById('obj-marker');
    return { shown: el.style.display === 'block', edge: el.classList.contains('edge') };
  })()`);
  await cdp.eval(`document.getElementById('toasts').innerHTML = ''`);
  await cdp.screenshot(OUT + '/shots/guide-onscreen.png');
  steps.push({ step: 'N2 屏内标记', result: (n2.shown && !n2.edge) ? 'PASS' : 'FAIL ' + JSON.stringify(n2) });

  // N3: 背对目标 → edge 钳制
  await cdp.eval(`WN_DEBUG.teleport(0, 340, ${yawRadar} + Math.PI, 0)`);
  await sleep(600);
  const n3 = await cdp.eval(`(() => {
    const el = document.getElementById('obj-marker');
    return { shown: el.style.display === 'block', edge: el.classList.contains('edge') };
  })()`);
  steps.push({ step: 'N3 背对边缘钳制', result: (n3.shown && n3.edge) ? 'PASS' : 'FAIL ' + JSON.stringify(n3) });

  // N4: 近距 <15m → 隐藏
  await cdp.eval('WN_DEBUG.teleport(-246, -197, 0, 0)');
  await sleep(600);
  const n4 = await cdp.eval(`document.getElementById('obj-marker').style.display`);
  steps.push({ step: 'N4 近距隐藏', result: n4 === 'none' ? 'PASS' : 'FAIL display=' + n4 });

  // N5: 地图目标菱形+虚线（造探索数据后像素断言）
  await cdp.eval('WN.Missions.reveal(WN_DEBUG.sim, 0, 270, 90); WN.Missions.reveal(WN_DEBUG.sim, -60, 150, 75); WN.Missions.reveal(WN_DEBUG.sim, -135, 15, 82); WN.Missions.reveal(WN_DEBUG.sim, -195, -105, 82); WN.Missions.reveal(WN_DEBUG.sim, -248, -195, 68)');
  await cdp.eval(`document.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyM', bubbles: true }))`);
  await sleep(600);
  const n5 = await cdp.eval(`(() => {
    const cv = document.getElementById('map-canvas');
    const d = cv.getContext('2d').getImageData(0, 0, 560, 560).data;
    let lit = 0, cyan = 0;
    for (let i = 0; i < d.length; i += 16) {
      if (d[i] + d[i+1] + d[i+2] > 120) lit++;
      if (d[i+2] > 200 && d[i+1] > 160 && d[i] < 180 && d[i+2] - d[i] > 60) cyan++;
    }
    const wrap = document.getElementById('map-wrap');
    const centered = wrap.style.display === 'flex';
    return { lit, cyan, centered };
  })()`);
  await cdp.screenshot(OUT + '/shots/guide-map.png');
  await cdp.eval(`document.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyM', bubbles: true }))`);
  steps.push({ step: 'N5 地图目标菱形+虚线+居中', result: (n5.lit > 500 && n5.cyan > 2 && n5.centered) ? `PASS lit=${n5.lit} cyan=${n5.cyan}` : 'FAIL ' + JSON.stringify(n5) });

  // N6: console 零错误
  const errs = await cdp.eval('window.__errs');
  steps.push({ step: 'N6 console零错误', result: errs.length === 0 ? 'PASS' : 'FAIL: ' + JSON.stringify(errs.slice(0, 4)) });

  writeFileSync(OUT + '/evidence/guide.json', JSON.stringify({ ...evidenceEnvelope('node tools/guide-accept.mjs'), at: new Date().toISOString(), steps }, null, 2));
  console.log('=== GUIDE ACCEPT ===');
  for (const s of steps) console.log(s.result.startsWith('PASS') ? '✔' : '✖', s.step, '→', s.result);
  if (steps.some(s => s.result.startsWith('FAIL'))) process.exitCode = 1;
} catch (e) {
  writeFileSync(OUT + '/evidence/guide.json', JSON.stringify({ ...evidenceEnvelope('node tools/guide-accept.mjs (FATAL)'), fatal: String(e), steps }, null, 2));
  console.error('FATAL', e);
  process.exitCode = 1;
} finally {
  chrome.kill('SIGKILL');
  process.exit(process.exitCode ?? 0);
}
