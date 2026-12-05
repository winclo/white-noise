// R9.5 新内容截图探针（复评用）：守御战场 / 黑太阳碑 / 敌人特写
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { Cdp, findTab, PORT } from './cdp.mjs';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const chrome = spawn(CHROME, [
  `--remote-debugging-port=${PORT}`,
  '--user-data-dir=/tmp/wn-review-' + Date.now(),
  '--no-first-run', '--no-default-browser-check',
  '--window-size=1280,720', '--use-angle=metal',
  'http://localhost:8812/',
], { stdio: 'ignore' });
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

const shots = [
  // [name, x, z, yaw, pitch, 清场]
  ['rv-crate-arena', 0, -396, 0, 0.04, true, false, true],      // 守御战场（掩体内视角）
  ['rv-monolith', -274, 134, Math.PI / 2 + 0.42, 0.2, true, false, true], // 碑近景（抬头含顶部红光）
  ['rv-monolith-far', -266, 138, Math.PI / 2 + 0.45, 0.08, true, false, true], // 碑中景（26m 树检机位）
  ['rv-enemy-sentinel', -244, -178, 0, -0.1, false, true], // 哨兵固定摆拍：敌(-244,-186) 背身朝北
  ['rv-enemy-heavy', 34, -414.5, 0, -0.08, false, true],  // 重装固定摆拍：敌 e_c4(34,-420)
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
  for (const [name, x, z, yaw, pitch, clear, spawnEnemyInFront] of shots) {
    await cdp.eval('document.getElementById("toasts").innerHTML = ""; WN_DEBUG.sim.events.length = 0');
    if (clear) await cdp.eval('WN_DEBUG.sim.enemies = WN_DEBUG.sim.enemies.filter(e => !e.alive); WN_DEBUG.sim.player.hp = 100');
    await cdp.eval(`WN_DEBUG.teleport(${x}, ${z}, ${(+yaw).toFixed(3)}, ${pitch}); WN_DEBUG.skipTime(481 - WN_DEBUG.state.tMin); WN_DEBUG.sim.player.hp = 100`);
    await sleep(400);
    await cdp.eval('document.getElementById("toasts").innerHTML = ""; WN_DEBUG.sim.events.length = 0');
    if (spawnEnemyInFront) {
      await cdp.eval(`(function () {
        const W = window.WN, sim = WN_DEBUG.sim;
        const dir = WN.Mx.dirFrom(sim.viewYaw, 0);
        const ex = sim.player.pos[0] + dir[0] * 4.5, ez = sim.player.pos[2] + dir[2] * 4.5;
        const e = W.AI.makeEnemy({ id: 'e_dbg' + (Date.now() % 99), zone: 'tundra', x: ex, z: ez, yaw: sim.viewYaw, patrol: null });
        e.pos = [ex, WN.Terrain.height(ex, ez), ez];
        e.state = 'patrol';
        sim.enemies.push(e);
      })()`);
      await sleep(700);
      await cdp.eval('document.getElementById("toasts").innerHTML = ""; WN_DEBUG.sim.events.length = 0');
      await sleep(600);
    }
    await sleep(1400);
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
