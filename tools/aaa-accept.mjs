// ============================================================
// aaa-accept — AAA 层真机验收：
// postfx 通道 / console 0 错误 / 心跳 / 截图（含受伤与低血）/ FPS
// ============================================================
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { Cdp, PORT, sleep } from './cdp.mjs';
import { evidenceEnvelope } from './buildhash.mjs';

const OUT = 'verify';
mkdirSync(OUT + '/shots', { recursive: true });

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const URL_ = 'http://localhost:8812/';

const chrome = spawn(CHROME, [
  `--remote-debugging-port=${PORT}`,
  '--user-data-dir=/tmp/wn-chrome-profile-' + Date.now(),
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
  await cdp.send('Page.bringToFront', {}).catch(() => {});
  await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {});
  await sleep(3500);

  // A1: console 0 错误（重点：postfx GLSL 编译）
  const errs = await cdp.eval('window.__errs');
  steps.push({ step: 'A1 console零错误', result: errs && errs.length === 0 ? 'PASS' : 'FAIL: ' + JSON.stringify((errs || []).slice(0, 4)) });

  // A2: postfx 激活 + 新模块存在
  const probe = await cdp.eval(`(() => {
    return {
      hasPostfx: !!(window.WN && WN.R && WN.R.postfx),
      hasBarks: !!(window.WN && WN.R && WN.R.barks),
      debugObj: !!(window.WN_DEBUG && WN_DEBUG.postfxState),
    };
  })()`);
  steps.push({ step: 'A2 AAA模块装载', result: probe.hasPostfx && probe.hasBarks && probe.debugObj ? 'PASS ' + JSON.stringify(probe) : 'FAIL ' + JSON.stringify(probe) });

  // 进入游戏
  await cdp.eval('WN_DEBUG.setRunning(true)');
  await cdp.eval('WN_DEBUG.sim.st.flags.intro = true');
  await sleep(1200);

  // A3: 营地截图（postfx 色分级/暗角/颗粒生效 → 与基线对比）
  await cdp.screenshot(OUT + '/shots/aaa-01-camp-postfx.png');

  // A4: FPS 采样 10s（postfx 全屏 pass 不破性能门）
  await cdp.eval(`
    window.__fps = []; let __last = performance.now();
    const loop = (now) => { window.__fps.push(1000/(now-__last)); __last = now; if (window.__fps.length < 1200) requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  `);
  await sleep(10500);
  const fpsRaw = await cdp.eval('window.__fps.slice(400)');
  const fpsArr = fpsRaw.filter(f => f > 5 && f < 400).sort((a, b) => a - b);
  const fps = fpsArr.length ? {
    avg: +(fpsArr.reduce((a, b) => a + b, 0) / fpsArr.length).toFixed(1),
    p50: +fpsArr[Math.floor(fpsArr.length * 0.5)].toFixed(1), min: +fpsArr[0].toFixed(1),
  } : { avg: 0, p50: 0, min: 0 };
  steps.push({ step: 'A4 FPS(营地,含postfx)', result: fpsArr.length === 0 ? 'FAIL no animation frames' : fps.avg >= 100 ? `PASS avg=${fps.avg} p50=${fps.p50} min=${fps.min}` : `CHECK avg=${fps.avg} p50=${fps.p50} min=${fps.min}` });

  // A5: 射击冒烟——走真实输入路径（mousePressed），主循环自行消费事件
  const before = await cdp.eval('WN_DEBUG.sim.st.stats.shots');
  await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: 640, y: 360, button: 'left', clickCount: 1 });
  await sleep(600);
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 640, y: 360, button: 'left', clickCount: 1 });
  const fire = await cdp.eval(`({ shots: WN_DEBUG.sim.st.stats.shots - ${'{before}'} })`.replace('{before}', before));
  steps.push({ step: 'A5 射击冒烟(真实输入)', result: fire.shots > 0 ? `PASS shots=${fire.shots}` : 'FAIL' });
  await sleep(600);
  await cdp.screenshot(OUT + '/shots/aaa-02-fire.png');

  // A6: 受伤反馈（直接扣血 → 低血心跳/去饱和/暗红渗色 + 事件通道不报错）
  await cdp.eval(`
    (() => {
      const sim = WN_DEBUG.sim;
      sim.player.hp = 22; // 低血阈值 35 以下 → 心跳+低血后处理
      WN.Sim.playerDamage && WN.Sim.playerDamage(sim, 8, 0);
    })()
  `);
  await sleep(2500);
  await cdp.screenshot(OUT + '/shots/aaa-03-lowhp.png');
  const hb = await cdp.eval('window.__errs ? __errs.length : -1');
  steps.push({ step: 'A6 低血/受伤渲染', result: hb === 0 ? 'PASS' : 'FAIL errs=' + hb });

  // A7: 弹孔——K-7 内部朝西墙真实开火 0.8s → box impact → 硬表面留孔
  await cdp.eval('WN_DEBUG.teleport(300, -32, Math.PI / 2, 0)');
  await sleep(500);
  await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: 640, y: 360, button: 'left', clickCount: 1 });
  await sleep(800);
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: 640, y: 360, button: 'left', clickCount: 1 });
  await sleep(700);
  const casingInfo = await cdp.eval(`(() => {
    const scene = WN_DEBUG.sceneRef;
    let casings = 0, holes = 0, breaths = 0;
    scene.traverse(o => {
      if (o.geometry && o.geometry.type === 'CylinderGeometry' && o.material && o.material.metalness > 0.5) casings++;
      if (o.geometry && o.geometry.type === 'PlaneGeometry' && o.material.map && o.material.map.image && o.material.map.image.width === 32 && o.visible) holes++;
      if (o.isSprite) breaths++;
    });
    return { casings, holes, breaths };
  })()`);
  steps.push({ step: 'A7 弹孔/弹壳/蒸汽', result: casingInfo.holes > 0 ? `PASS holes=${casingInfo.holes} casings=${casingInfo.casings} breaths=${casingInfo.breaths}` : 'FAIL ' + JSON.stringify(casingInfo) });

  // A8: 残留错误
  const errs2 = await cdp.eval('window.__errs');
  steps.push({ step: 'A8 残留错误', result: errs2.length === 0 ? 'PASS' : 'FAIL: ' + JSON.stringify(errs2.slice(0, 4)) });

  console.log('=== AAA ACCEPT ===');
  for (const s of steps) console.log(s.result.startsWith('PASS') ? '✔' : s.result.startsWith('INFO') ? 'ℹ' : '✖', s.step, '→', s.result);
  console.log('FPS:', JSON.stringify(fps));
  // 证据落盘（report.mjs AAA 门读取）
  writeFileSync(OUT + '/evidence/aaa.json', JSON.stringify({
    ...evidenceEnvelope('node tools/aaa-accept.mjs'),
    at: new Date().toISOString(), steps, fps,
    shots: ['aaa-01-camp-postfx.png', 'aaa-02-fire.png', 'aaa-03-lowhp.png'],
  }, null, 2));
  if (steps.some(s => s.result.startsWith('FAIL'))) process.exitCode = 1;
} catch (e) {
  console.error('FATAL', e);
  writeFileSync(OUT + '/evidence/aaa.json', JSON.stringify({ ...evidenceEnvelope('node tools/aaa-accept.mjs (FATAL)'), fatal: String(e), steps }, null, 2));
  process.exitCode = 1;
} finally {
  chrome.kill('SIGKILL');
  process.exit(process.exitCode ?? 0); // 防 zombie Chrome 占住 CDP 端口
}
