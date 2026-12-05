// Art-pass contact points: stable camp, facility and character screenshots.
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { Cdp, findTab, PORT, sleep } from './cdp.mjs';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const chrome = spawn(CHROME, [
  `--remote-debugging-port=${PORT}`,
  '--user-data-dir=/tmp/wn-art-' + Date.now(),
  '--no-first-run', '--no-default-browser-check',
  '--window-size=1600,900', '--use-angle=metal',
  'http://localhost:8812/',
], { stdio: 'ignore' });
const shots = [
  ['camp-spawn', -2, 274, Math.PI, 0.02],
  ['camp-approach', 0, 302, 0, 0.015],
  ['camp-inside', -6, 272, -Math.PI / 2, 0.03],
  ['radar-approach', -248, -151, 0, 0.08],
  ['k7-approach', 300, 0, 0, 0.05],
  ['k7-threshold', 300, -26.5, 0, 0.02],
  ['forest', -258.8, 173.7, 0, 0.452],
  ['sentinel', 0, 300, 0, -0.02],
];
mkdirSync('verify/shots', { recursive: true });
let cdp;
let failed = false;
try {
  let tab;
  for (let i = 0; i < 40; i++) {
    try { tab = await findTab('8812'); break; } catch { await sleep(500); }
  }
  if (!tab) throw new Error('Chrome game tab unavailable');
  cdp = await Cdp.connect(tab.webSocketDebuggerUrl);
  await cdp.send('Page.bringToFront', {}).catch(() => {});
  await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {});
  await sleep(3500);
  await cdp.eval('WN_DEBUG.setRunning(true); WN_DEBUG.sim.st.flags.intro = true; WN_DEBUG.sim.st.flags.introCine = true');
  await sleep(600);
  const metadata = { at: new Date().toISOString(), shots: [], errors: [] };
  for (const [name, x, z, yaw, pitch] of shots) {
    await cdp.eval(`WN_DEBUG.teleport(${x},${z},${yaw},${pitch}); WN_DEBUG.sim.player.hp = 100; WN_DEBUG.sim.events.length = 0; document.getElementById('toasts').innerHTML = ''`);
    if (name === 'sentinel') {
      await cdp.eval(`(() => {
        const sim = WN_DEBUG.sim;
        sim.enemies.forEach(e => e.alive = false);
        const e = WN.AI.makeEnemy({ id: 'art_sentinel', zone: 'tundra', x: 0, z: 295, yaw: Math.PI, patrol: null });
        e.state = 'patrol'; e.pos = [0, WN.Terrain.height(0, 295), 295];
        sim.enemies.push(e);
      })()`);
    } else {
      await cdp.eval('WN_DEBUG.sim.enemies.forEach(e => e.alive = false)');
    }
    await sleep(1250);
    await cdp.eval("WN_DEBUG.sim.events.length = 0; document.getElementById('toasts').innerHTML = ''");
    const path = `verify/shots/art-${name}.png`;
    await cdp.screenshot(path);
    const info = await cdp.eval('WN_DEBUG.renderInfo()');
    metadata.shots.push({ name, path, calls: info.calls, tris: info.tris });
    console.log('shot', name, 'calls=' + info.calls, 'tris=' + info.tris);
  }
  metadata.errors = await cdp.eval('window.__errs ?? []');
  writeFileSync('verify/shots/art-log.json', JSON.stringify(metadata, null, 2));
  if (metadata.errors.length) throw new Error(`page errors: ${JSON.stringify(metadata.errors.slice(0, 2))}`);
} catch (e) {
  failed = true;
  console.error('ART CAPTURE ERROR', e?.stack ?? String(e));
} finally {
  chrome.kill('SIGKILL');
  process.exit(failed ? 1 : 0);
}
