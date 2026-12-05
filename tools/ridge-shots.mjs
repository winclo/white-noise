// 山脊视觉验证截图（R9.6 围墙感修正）
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { Cdp, findTab, PORT } from './cdp.mjs';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const chrome = spawn(CHROME, [
  `--remote-debugging-port=${PORT}`,
  '--user-data-dir=/tmp/wn-ridge-' + Date.now(),
  '--no-first-run', '--no-default-browser-check',
  '--window-size=1280,720', '--use-angle=metal',
  'http://localhost:8812/',
], { stdio: 'ignore' });
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

const shots = [
  ['rv-ridge-north-mid', 0, -260, 0, 0.1],     // 从中北部北望山脊（120m）
  ['rv-ridge-north-rim', 0, -330, 0, 0.18],    // 从凹盆边缘北望（90m，近读）
  ['rv-ridge-east', 300, -80, -Math.PI / 2, 0.08], // 东望侧向轮廓（起伏可见性）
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
  for (const [name, x, z, yaw, pitch] of shots) {
    await cdp.eval(`WN_DEBUG.teleport(${x}, ${z}, ${(+yaw).toFixed(3)}, ${pitch}); WN_DEBUG.skipTime(481 - WN_DEBUG.state.tMin); WN_DEBUG.sim.player.hp = 100`);
    await sleep(400);
    await cdp.eval('document.getElementById("toasts").innerHTML = ""; WN_DEBUG.sim.events.length = 0');
    await sleep(1200);
    const data = await cdp.send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(`verify/shots/${name}.png`, Buffer.from(data.data, 'base64'));
    console.log('shot', name);
  }
} catch (e) {
  console.error('PROBE ERROR:', e && (e.stack ?? String(e)));
} finally {
  chrome.kill('SIGKILL');
  setTimeout(() => process.exit(0), 100);
}
