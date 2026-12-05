// ============================================================
// sky-gate — R6 PHASE 2.3：黑太阳回归门（SKY1-SKY4）
// 8 方位 × 4 天气/时段 截图；逐图分析天空区暗块占比。
// Gate：任何一图天空区（不含底部 25% 视图模型区）出现
//       >2% 的近黑像素块（luminance<30）→ FAIL。
// 证据：verify/evidence/sky.json（绑定 buildHash）
// ============================================================
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { Cdp, PORT, sleep } from './cdp.mjs';
import { evidenceEnvelope } from './buildhash.mjs';
import { decodePng, darkRatio } from './png-luminance.mjs';

const OUT = '/tmp/wn-sky-scan';  // R22b 扫描图是中间产物（111MB/次），改写系统临时目录不再进仓库
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const chrome = spawn(CHROME, [
  `--remote-debugging-port=${PORT}`,
  '--user-data-dir=/tmp/wn-sky-' + Date.now(),
  '--no-first-run', '--no-default-browser-check',
  '--window-size=1280,720', '--use-angle=metal',
  'http://localhost:8812/',
], { stdio: 'ignore' });

const DIRS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
const yawOf = { N: 0, NE: -Math.PI / 4, E: -Math.PI / 2, SE: -3 * Math.PI / 4, S: Math.PI, SW: 3 * Math.PI / 4, W: Math.PI / 2, NW: Math.PI / 4 };
const WX = [
  ['clear-day', 481],      // 晴冷白天
  ['clear-lowlight', 720], // 低光时段（黄昏/黎明）
  ['light', 520],          // 小雪
  ['storm', 620],          // 暴风雪
];

async function waitTab() {
  for (let i = 0; i < 30; i++) {
    try {
      const res = await fetch(`http://localhost:${PORT}/json/list`);
      const page = (await res.json()).find(t => t.type === 'page' && t.url.includes('8812'));
      if (page) return page;
    } catch { /* 启动中 */ }
    await sleep(500);
  }
  throw new Error('no tab');
}

const evidence = { ...evidenceEnvelope('node tools/sky-gate.mjs'), shots: [], gates: {} };
let anyArtifact = false;

try {
  const tab = await waitTab();
  const cdp = await Cdp.connect(tab.webSocketDebuggerUrl);
  await cdp.send('Page.bringToFront', {}).catch(() => {});
  await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true }).catch(() => {});
  await sleep(3500);
  for (let i = 0; i < 30; i++) { if (await cdp.eval('!!window.WN_DEBUG')) break; await sleep(500); }
  await cdp.eval('WN_DEBUG.setRunning(true)');
  await cdp.eval('WN_DEBUG.sim.st.flags.intro = true');
  await sleep(600);

  // 开阔高地：营地北方平原，天空视野最大化
  for (const [wxName, tMin] of WX) {
    await cdp.eval(`WN_DEBUG.skipTime(${tMin} - WN_DEBUG.state.tMin)`);
    for (const dir of DIRS) {
      await cdp.eval(`WN_DEBUG.teleport(0, 200, ${yawOf[dir].toFixed(4)}, 0.06)`);
      await sleep(900);
      const file = `sky-${wxName}-${dir}.png`;
      await cdp.screenshot(`${OUT}/${file}`);
      // 分析：天空区（y 0.02-0.6，排除底部 25% 视图模型 / HUD）。
      // 判据：luminance<12（≈WebGL 清屏纯黑，山脊剪影实测 ≥12）像素占比 >2% → 黑色块
      const png = decodePng(join(OUT, file));
      const ratio = darkRatio(png, 0.1, 0.02, 0.9, 0.6, 12);
      const artifact = ratio > 0.02;
      if (artifact) anyArtifact = true;
      evidence.shots.push({ file, dir, wx: wxName, darkRatio: +ratio.toFixed(4), artifact });
      console.log(`${artifact ? '✖' : '✔'} ${wxName}/${dir} darkRatio=${(ratio * 100).toFixed(2)}%${artifact ? ' ← 黑色块!' : ''}`);
    }
  }
  evidence.gates = { allClear: !anyArtifact, threshold: 'sky 区(0.1-0.9 x 0.02-0.6) luminance<12（清屏纯黑）像素占比 <=2%；山脊剪影实测该桶 0%' };
  writeFileSync('verify/evidence/sky.json', JSON.stringify(evidence, null, 2));
  console.log(anyArtifact ? 'SKY GATE: FAIL' : 'SKY GATE: PASS');
  if (anyArtifact) process.exitCode = 1;
} catch (e) {
  evidence.fatal = String(e);
  writeFileSync('verify/evidence/sky.json', JSON.stringify(evidence, null, 2));
  console.error('FATAL', e);
  process.exitCode = 1;
} finally {
  chrome.kill('SIGKILL');
  process.exit(process.exitCode ?? 0); // 防 zombie Chrome 占住 CDP 端口
}
