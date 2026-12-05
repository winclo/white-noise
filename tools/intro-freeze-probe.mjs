// 复现/回归"开场动画后卡死"：Esc 跳过路径 + 看完整场路径 + 点击重锁 + 鼠标视角存活
import { spawn } from 'node:child_process';
import { Cdp, findTab, PORT } from './cdp.mjs';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const chrome = spawn(CHROME, [
  `--remote-debugging-port=${PORT}`,
  '--user-data-dir=/tmp/wn-probe-' + Date.now(),
  '--no-first-run', '--no-default-browser-check',
  '--window-size=1600,900', '--use-angle=metal',
  'http://localhost:8812/',
], { stdio: 'ignore' });

const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const snap = (cdp, tag) => cdp.eval(`(() => ({
  cine: document.body.classList.contains('cine'),
  locked: !!document.pointerLockElement,
  startHidden: document.getElementById('start').style.display === 'none',
  toast: !!document.querySelector('#toasts .toast'),
  time: +(window.WN_DEBUG?.sim?.time ?? -1).toFixed(2),
  intro: !!(window.WN_DEBUG?.sim?.st?.flags?.intro),
  introCine: !!(window.WN_DEBUG?.sim?.st?.flags?.introCine),
  frames: window.WN_DEBUG?.perfSample?.().frames ?? -1,
  yaw: +(window.WN_DEBUG?.sim?.player?.yaw ?? -99).toFixed(3),
  errs: (window.__errs ?? []).slice(0, 3),
}))()`).then(s => console.log(tag, JSON.stringify(s)));

async function click(cdp, x, y) {
  await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
}
async function esc(cdp) {
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'Escape', key: 'Escape', windowsVirtualKeyCode: 27 });
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'Escape', key: 'Escape', windowsVirtualKeyCode: 27 });
}
async function newRun(cdp) {
  await cdp.eval('localStorage.removeItem("WN_SAVE_1"); location.reload()');
  await sleep(4000);
  const b = await cdp.eval(`(() => { const el = document.getElementById('btn-continue'); const r = el.getBoundingClientRect(); return { x: r.x + r.width/2, y: r.y + r.height/2 }; })()`);
  await click(cdp, b.x, b.y);
  await sleep(1500);
}

try {
  console.log('probe start');
  let tab = null;
  for (let i = 0; i < 40; i++) { try { tab = await findTab('8812'); break; } catch { await sleep(500); } }
  if (!tab) throw new Error('chrome tab not found');
  const cdp = await Cdp.connect(tab.webSocketDebuggerUrl);
  cdp.on('Runtime.exceptionThrown', (p) => {
    const d = p.exceptionDetails;
    console.log('EXCEPTION:', (d.exception?.description ?? d.text).slice(0, 300));
  });
  await cdp.send('Runtime.enable');
  await cdp.eval('window.__errs = []; window.addEventListener("error", e => __errs.push(String(e.message) + ":" + e.lineno)); window.addEventListener("unhandledrejection", e => __errs.push("REJ:" + String(e.reason)));');

  // ===== 场景 A：Esc 跳过 =====
  await newRun(cdp);
  await snap(cdp, 'A1 动画中:');
  await esc(cdp);
  await sleep(500);
  await snap(cdp, 'A2 Esc 后 0.5s:');
  await sleep(1500);
  await snap(cdp, 'A2b Esc 后 2s（看 frames 是否增长=rAF 存活）:');
  await click(cdp, 800, 450); // 点击画布 → 应重新锁定
  await sleep(1200);
  await snap(cdp, 'A3 点击后:');
  const yaw0 = await cdp.eval('WN_DEBUG.sim.player.yaw');
  // CDP 鼠标移动（锁定态下产生 movementX）
  for (let i = 0; i < 12; i++) await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 500 + i * 25, y: 450 });
  await sleep(800);
  const yaw1 = await cdp.eval('WN_DEBUG.sim.player.yaw');
  console.log('A4 鼠标视角:', 'yaw', yaw0.toFixed(3), '→', yaw1.toFixed(3), Math.abs(yaw1 - yaw0) > 0.05 ? '→ ALIVE ✓' : '→ DEAD ✗');

  // ===== 场景 B：看完整场（27s，动画自然结束 → enterGame → tryLock 无手势）=====
  await newRun(cdp);
  console.log('B1 动画中，等待 29s…');
  await sleep(29000);
  await snap(cdp, 'B2 动画自然结束后:');
  await click(cdp, 800, 450);
  await sleep(1200);
  await snap(cdp, 'B3 点击后:');
  console.log('--- console errors ---');
  const errs = await cdp.eval('(window.__errs ?? []).slice(0, 8)');
  console.log(JSON.stringify(errs));
  console.log('cineLog:', JSON.stringify(await cdp.eval('window.__cineLog ?? []')))
} catch (e) {
  console.error('PROBE ERROR:', e && (e.stack ?? e.message ?? String(e)));
} finally {
  chrome.kill('SIGKILL');
  setTimeout(() => process.exit(0), 100);
}
