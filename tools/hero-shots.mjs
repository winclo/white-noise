// 4 Hero Asset 游戏内截图
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { Cdp, findTab, PORT } from './cdp.mjs';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const chrome = spawn(CHROME, [
  `--remote-debugging-port=${PORT}`,
  '--user-data-dir=/tmp/wn-hero-' + Date.now(),
  '--no-first-run', '--no-default-browser-check',
  '--window-size=1600,900', '--use-angle=metal',
  'http://localhost:8812/',
], { stdio: 'ignore' });
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

const shots = [
  // [name, teleport_x, z, yaw, pitch, prep_js]
  ['hero-weapon', 300, -20, 0, -0.05, `
    WN_DEBUG.sim.st.facilities.power = true;
    WN_DEBUG.sim.st.doors['S-1'] = true;
    WN_DEBUG.sim.st.player.weapon = 'ar';
  `],
  ['hero-enemy', 285, -30, 1.1, 0.0, `
    WN_DEBUG.sim.st.facilities.power = true;
    WN_DEBUG.sim.st.doors['S-1'] = true;
    // 确保有存活敌人在大厅
    const hostiles = WN_DEBUG.sim.enemies.filter(e => e.alive && e.zone === 'facility');
    if (hostiles.length > 0) {
      hostiles[0].pos = [306, WN_DEBUG.sim.player.pos[1] - 1.2, -33];
      hostiles[0].state = 'combat';
    }
  `],
  ['hero-entrance', 300, -12, 0, 0.08, `
    WN_DEBUG.sim.st.facilities.power = false;
    WN_DEBUG.sim.st.doors['S-1'] = false;
  `],
  ['hero-powercore', 300, -28, 0, 0.14, `
    WN_DEBUG.sim.st.facilities.power = true;
    WN_DEBUG.sim.st.flags.coreLinked = true;
  `],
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

  for (const [name, x, z, yaw, pitch, prep] of shots) {
    await cdp.eval(prep);
    await cdp.eval(`WN_DEBUG.teleport(${x}, ${z}, ${(+yaw).toFixed(3)}, ${pitch}); WN_DEBUG.skipTime(481 - WN_DEBUG.state.tMin); WN_DEBUG.sim.player.hp = 100`);
    await sleep(400);
    await cdp.eval('document.getElementById("toasts").innerHTML = ""; WN_DEBUG.sim.events.length = 0');
    await sleep(1400);
    const data = await cdp.send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(`verify/shots/hero-${name}.png`, Buffer.from(data.data, 'base64'));
    console.log('shot', name);
  }
} catch (e) {
  console.error('ERROR:', e && (e.stack ?? String(e)));
} finally {
  chrome.kill('SIGKILL');
  setTimeout(() => process.exit(0), 100);
}
