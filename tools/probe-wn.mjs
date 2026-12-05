// 通用游戏内探针：启动 Chrome → 加载页 → 跳过开场 → 执行 argv[2] JS（可 async）→ 打印结果
// 用法：node tools/probe-wn.mjs '<js expression>' [--shot out.png] [--teleport x,z,yaw,pitch]
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { Cdp, findTab, PORT } from './cdp.mjs';

const CHROME = '/Applications/Google/Chrome/../../../Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const expr = process.argv[2] ?? '1';
const shotIdx = process.argv.indexOf('--shot');
const shotPath = shotIdx > 0 ? process.argv[shotIdx + 1] : null;
const tpIdx = process.argv.indexOf('--teleport');
const tp = tpIdx > 0 ? process.argv[tpIdx + 1].split(',').map(Number) : null;

const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [
  `--remote-debugging-port=${PORT}`,
  '--user-data-dir=/tmp/wn-probe-' + Date.now(),
  '--no-first-run', '--no-default-browser-check',
  '--window-size=1600,900', '--use-angle=metal',
  'http://localhost:8812/',
], { stdio: 'ignore' });

const sleep = (ms) => new Promise(r => setTimeout(r, ms));
let code = 0;
try {
  let tab = null;
  for (let i = 0; i < 40; i++) { try { tab = await findTab('8812'); break; } catch { await sleep(500); } }
  if (!tab) throw new Error('tab not found (8812)');
  const cdp = await Cdp.connect(tab.webSocketDebuggerUrl);
  await sleep(3500);
  await cdp.eval('WN_DEBUG.setRunning(true); WN_DEBUG.sim.st.flags.intro = true; WN_DEBUG.sim.st.flags.introCine = true; document.getElementById("toasts").innerHTML = ""');
  await sleep(600);
  if (tp) {
    await cdp.eval(`WN_DEBUG.teleport(${tp[0]}, ${tp[1]}, ${tp[2] ?? 0}, ${tp[3] ?? 0}); WN_DEBUG.skipTime(481 - WN_DEBUG.state.tMin); WN_DEBUG.sim.player.hp = 100; WN_DEBUG.sim.events.length = 0`);
    await sleep(1500);
  }
  const r = await cdp.eval(`(async () => { ${expr} })()`, true);
  console.log(typeof r === 'string' ? r : JSON.stringify(r));
  if (shotPath) {
    await sleep(300);
    const data = await cdp.send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(shotPath, Buffer.from(data.data, 'base64'));
    console.log('shot → ' + shotPath);
  }
} catch (e) {
  console.error('PROBE FAIL:', e.message);
  code = 1;
} finally {
  chrome.kill();
  process.exit(code);
}
