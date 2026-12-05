// 黑太阳归因实验（R6 PHASE 2）：出生点 360° 扫描 + 逐对象隔离
// 用法：node tools/black-sun-probe.mjs [phase]
//   scan   — 12 方位截图（默认）
//   isolate — 对嫌疑对象逐个 visible=false 再拍北向
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { Cdp, PORT, sleep } from './cdp.mjs';

const phase = process.argv[2] ?? 'scan';
const OUT = 'verify/shots/black-sun';
mkdirSync(OUT, { recursive: true });

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const chrome = spawn(CHROME, [
  `--remote-debugging-port=${PORT}`,
  '--user-data-dir=/tmp/wn-bsun-' + Date.now(),
  '--no-first-run', '--no-default-browser-check',
  '--window-size=1280,720', '--use-angle=metal',
  'http://localhost:8812/',
], { stdio: 'ignore' });

async function waitTab() {
  for (let i = 0; i < 30; i++) {
    try {
      const res = await fetch(`http://localhost:${PORT}/json/list`);
      const tabs = await res.json();
      const page = tabs.find(t => t.type === 'page' && t.url.includes('8812'));
      if (page) return page;
    } catch { /* 启动中 */ }
    await sleep(500);
  }
  throw new Error('no tab');
}

try {
  const tab = await waitTab();
  const cdp = await Cdp.connect(tab.webSocketDebuggerUrl);
  await sleep(3500);
  // 等 WN_DEBUG 就绪（最多 15s）
  for (let i = 0; i < 30; i++) {
    if (await cdp.eval('!!window.WN_DEBUG')) break;
    await sleep(500);
  }
  const errs = await cdp.eval('window.__errs');
  if (!(await cdp.eval('!!window.WN_DEBUG'))) {
    throw new Error('WN_DEBUG 未就绪，页面错误: ' + JSON.stringify(errs));
  }
  await cdp.eval('WN_DEBUG.setRunning(true)');
  await cdp.eval('WN_DEBUG.sim.st.flags.intro = true');
  await sleep(800);
  await cdp.eval('WN_DEBUG.teleport(-2, 364, 0)'); // 固定出生点
  await sleep(1200);

  if (phase === 'scan') {
    for (let i = 0; i < 12; i++) {
      const yaw = (i * 30) * Math.PI / 180;
      const deg = i * 30;
      await cdp.eval(`WN_DEBUG.teleport(-2, 364, ${yaw.toFixed(3)}, 0.05)`);
      await sleep(700);
      await cdp.screenshot(`${OUT}/scan-${String(deg).padStart(3, '0')}.png`);
      console.log('scanned yaw', deg);
    }
  } else {
    // isolate：北偏西 30°（雷达方向）+ 正北，逐项隐藏
    const targets = JSON.parse(process.argv[3] ?? '[["_dishMesh",30],["_dishMesh",0],["_anomalyBeam",0]]');
    for (const [handle, deg] of targets) {
      await cdp.eval(`WN_DEBUG.teleport(-2, 364, ${(deg * Math.PI / 180).toFixed(3)}, 0.05)`);
      await sleep(500);
      await cdp.eval(`(() => { const o = WN.R._${handle}; if (!o) return 'MISSING'; o._v = o.visible; o.visible = false; return 'hidden'; })()`);
      await sleep(600);
      await cdp.screenshot(`${OUT}/isolated-${handle}-${String(deg).padStart(3, '0')}.png`);
      await cdp.eval(`(() => { const o = WN.R._${handle}; if (o && o._v !== undefined) o.visible = true; return 'restored'; })()`);
      console.log('isolated', handle, 'at', deg);
    }
  }
  console.log('done');
} catch (e) {
  console.error('FATAL', e);
  process.exitCode = 1;
} finally {
  chrome.kill('SIGKILL');
}
