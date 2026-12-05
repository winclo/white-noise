// VS 固定机位捕获（CAM-01~06）——Vertical Slice before/after 对照
// 用法: node tools/vs-capture.mjs before|after
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { Cdp, findTab, PORT } from './cdp.mjs';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const tag = process.argv[2] ?? 'before';
const chrome = spawn(CHROME, [
  `--remote-debugging-port=${PORT}`,
  '--user-data-dir=/tmp/wn-vs-' + Date.now(),
  '--no-first-run', '--no-default-browser-check',
  '--window-size=1600,900', '--use-angle=metal',
  'http://localhost:8812/',
], { stdio: 'ignore' });
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

// 固定摄影点（K-7 Vertical Slice 六机位）
// [name, x, z, yaw, pitch, mode]  mode: clear|storm|interior|powered|combat
const CAMS = [
  ['CAM01-approach', 210, 30, -2.35, 0.02, 'storm'],      // Z1 雪地接近远望 K-7
  ['CAM02-entrance', 296, -14, 0.25, 0.06, 'storm'],      // Z2 主入口近景
  ['CAM03-threshold', 300, -23, 0, -0.04, 'interior'],    // Z3 门内气闸朝大厅
  ['CAM04-hall-emergency', 300, -27.5, 0, 0.02, 'interior'], // Z4 大厅应急态
  ['CAM05-hall-combat', 297, -30, 0.5, 0.0, 'combat'],    // HM3 战斗（敌人在场）
  ['CAM06-hall-powered', 300, -30, 0, 0.06, 'powered'],   // Z5 供电态
];

try {
  let tab = null;
  for (let i = 0; i < 40; i++) { try { tab = await findTab('8812'); break; } catch { await sleep(500); } }
  if (!tab) throw new Error('tab not found');
  const cdp = await Cdp.connect(tab.webSocketDebuggerUrl);
  await sleep(3500);
  await cdp.eval('WN_DEBUG.setRunning(true)');
  await cdp.eval('WN_DEBUG.sim.st.flags.intro = true; WN_DEBUG.sim.st.flags.introCine = true');
  await sleep(800);

  for (const [name, x, z, yaw, pitch, mode] of CAMS) {
    // 场景状态准备
    if (mode === 'storm') {
      await cdp.eval('WN_DEBUG.sim.st.doors["S-1"] = false; WN_DEBUG.sim.st.doors["S-3"] = false');
      await cdp.eval(`WN_DEBUG.teleport(${x}, ${z}, ${(+yaw).toFixed(3)}, ${pitch}); WN_DEBUG.skipTime(490 - WN_DEBUG.state.tMin)`);
    } else if (mode === 'interior') {
      await cdp.eval('WN_DEBUG.sim.st.facilities.power = false; WN_DEBUG.sim.st.doors["S-1"] = true');
      await cdp.eval(`WN_DEBUG.teleport(${x}, ${z}, ${(+yaw).toFixed(3)}, ${pitch}); WN_DEBUG.skipTime(481 - WN_DEBUG.state.tMin)`);
    } else if (mode === 'powered') {
      await cdp.eval('WN_DEBUG.sim.st.facilities.power = true; WN_DEBUG.sim.st.flags.coreLinked = true; WN_DEBUG.sim.st.doors["S-1"] = true');
      await cdp.eval(`WN_DEBUG.teleport(${x}, ${z}, ${(+yaw).toFixed(3)}, ${pitch}); WN_DEBUG.skipTime(530 - WN_DEBUG.state.tMin)`);
    } else if (mode === 'combat') {
      await cdp.eval('WN_DEBUG.sim.st.facilities.power = false; WN_DEBUG.sim.st.doors["S-1"] = true');
      await cdp.eval(`WN_DEBUG.teleport(${x}, ${z}, ${(+yaw).toFixed(3)}, ${pitch}); WN_DEBUG.skipTime(481 - WN_DEBUG.state.tMin)`);
    }
    await sleep(600);
    await cdp.eval('document.getElementById("toasts").innerHTML = ""; WN_DEBUG.sim.events.length = 0; WN_DEBUG.sim.player.hp = 100');
    await sleep(1300);
    const data = await cdp.send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(`verify/shots/vs-${tag}-${name}.png`, Buffer.from(data.data, 'base64'));
    console.log('shot', `vs-${tag}-${name}`);
  }
} catch (e) {
  console.error('PROBE ERROR:', e && (e.stack ?? String(e)));
} finally {
  chrome.kill('SIGKILL');
  setTimeout(() => process.exit(0), 100);
}
