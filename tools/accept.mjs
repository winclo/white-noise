// ============================================================
// accept — 真机（有头 Chrome + GPU）验收：
// 页面错误 / FPS / 截图 / 存档持久化 / 音频 / 交互冒烟
// ============================================================
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { Cdp, PORT, sleep } from './cdp.mjs';

const OUT = 'verify/smoke';
mkdirSync(OUT, { recursive: true });
mkdirSync(OUT + '/shots', { recursive: true });
mkdirSync(OUT + '/evidence', { recursive: true });
mkdirSync('verify/shots', { recursive: true });


const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const URL_ = 'http://localhost:8812/';

const chrome = spawn(CHROME, [
  `--remote-debugging-port=${PORT}`,
  '--user-data-dir=/tmp/wn-chrome-profile-' + Date.now(),
  '--no-first-run', '--no-default-browser-check',
  '--window-size=1280,720', '--use-angle=metal',
  URL_,
], { stdio: 'ignore' });

const evidence = { steps: [], errors: [], fps: null };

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
  await sleep(3500); // 等待资源加载

  // S1: 页面错误检查
  const errs = await cdp.eval('window.__errs');
  evidence.errors = errs || [];
  evidence.steps.push({ step: 'S1 页面错误', result: errs && errs.length === 0 ? 'PASS' : 'FAIL: ' + JSON.stringify(errs) });

  // S2: 调试接口存在 + 场景渲染
  const hasDebug = await cdp.eval('!!window.WN_DEBUG && !!WN.R');
  evidence.steps.push({ step: 'S2 调试接口', result: hasDebug ? 'PASS' : 'FAIL' });
  const assets = await cdp.eval('WN.R.assets.loadAll().then(() => WN.R.assets.status())', true);
  const failedAssets = Object.entries(assets).filter(([, status]) => status !== 'PASS');
  evidence.steps.push({ step: 'S2b 模型资源', result: failedAssets.length ? `FAIL ${JSON.stringify(failedAssets)}` : `PASS ${Object.keys(assets).length} 个模型` });

  // S3: 进入游戏（跳过指针锁定的自动化限制，用 setRunning）
  await cdp.eval('WN_DEBUG.setRunning(true)');
  await cdp.eval('WN_DEBUG.sim.st.flags.intro = true');
  await sleep(1500);
  const audioOk = await cdp.eval('WN_DEBUG.audioRunning()');
  evidence.steps.push({ step: 'S3 音频上下文', result: audioOk ? 'PASS' : 'BLOCKED（需真实用户手势）' });

  // S4: FPS 采样 15 秒（站在营地）
  await cdp.eval(`
    window.__fps = []; let __last = performance.now();
    const loop = (now) => { window.__fps.push(1000/(now-__last)); __last = now; if (window.__fps.length < 2000) requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  `);
  await sleep(15000);
  const fpsRaw = await cdp.eval('window.__fps.slice(600)');
  const fpsArr = fpsRaw.filter(f => f > 5 && f < 400).sort((a, b) => a - b);
  const fps = { avg: +(fpsArr.reduce((a, b) => a + b, 0) / fpsArr.length).toFixed(1), p1: +fpsArr[Math.floor(fpsArr.length * 0.01)].toFixed(1), p50: +fpsArr[Math.floor(fpsArr.length * 0.5)].toFixed(1), min: +fpsArr[0].toFixed(1) };
  evidence.fps = fps;
  evidence.steps.push({ step: 'S4 FPS(营地)', result: `INFO avg=${fps.avg} p50=${fps.p50} p1=${fps.p1}` });

  await cdp.screenshot(OUT + '/shots/01-camp.png');

  // S5: 传送各地标截图（含天气变化）
  const spots = [
    ['02-tundra', 0, 100, 0, null],
    ['03-radar', -248, -175, 0, 'radar'],
    ['04-facility', 300, -12, 0, 'facility'],
    ['05-commtower', 30, -292, 0, 'commtower'],
  ];
  const badSpots = [];
  for (const [name, x, z, yaw, poiId] of spots) {
    await cdp.eval(`WN_DEBUG.teleport(${x}, ${z}, ${yaw})`);
    await sleep(900);
    if (poiId) {
      const near = await cdp.eval(`
        (() => {
          const poi = WN_DEBUG.sim.wd.pois.find(p => p.id === '${poiId}');
          const pl = WN_DEBUG.sim.player.pos;
          return !!poi && Math.hypot(pl[0] - poi.x, pl[2] - poi.z) < 35;
        })()
      `);
      if (!near) badSpots.push(name);
    }
    await cdp.screenshot(`${OUT}/shots/${name}.png`);
  }
  evidence.steps.push({ step: 'S5 地标截图', result: badSpots.length ? `FAIL 机位偏离：${badSpots.join(', ')}` : `PASS ${spots.length} 张，机位均靠近对应地标` });

  // S6: 暴风雪场景（跳时间到下一个暴风雪段）
  const stormT = await cdp.eval(`
    (() => {
      const st = WN_DEBUG.state;
      for (let m = st.tMin; m < st.tMin + 240; m += 1) {
        const w = WN.Weather.at(st.seed, m);
        if (w.cur === 'BLIZZARD' && w.blend > 0.5) return m;
      }
      return -1;
    })()
  `);
  if (stormT > 0) {
    await cdp.eval(`WN_DEBUG.skipTime(${stormT} - WN_DEBUG.state.tMin)`);
    await cdp.eval(`WN_DEBUG.teleport(0, 100, 0)`);
    await sleep(900);
    await cdp.screenshot(`${OUT}/shots/06-blizzard.png`);
    evidence.steps.push({ step: 'S6 暴风雪', result: `PASS tMin→${stormT}` });
  } else {
    evidence.steps.push({ step: 'S6 暴风雪', result: 'BLOCKED：4 小时内无暴风雪段' });
  }

  // S7: 射击冒烟（对着营地箱体开火，检查弹药/事件）
  const fireTest = await cdp.eval(`
    (() => {
      const sim = WN_DEBUG.sim;
      const before = sim.st.stats.shots;
      const inp = { mx:0, mz:0, run:false, crouch:false, crouchEdge:false, jump:false,
        ads:true, fire:true, fireEdge:true, reloadEdge:false, interactEdge:false,
        medEdge:false, flashEdge:false, switchTo:null, yaw: sim.player.yaw, pitch: sim.player.pitch };
      for (let i = 0; i < 30; i++) WN.Sim.tick(sim, inp);
      return { shots: sim.st.stats.shots - before, mag: sim.st.player.mag.ar };
    })()
  `);
  evidence.steps.push({ step: 'S7 射击冒烟', result: fireTest.shots > 0 ? `PASS shots=${fireTest.shots}` : 'FAIL' });

  // core 事件使用 [x,y,z] 数组；验证真实 THREE 特效入口没有生成 NaN 坐标。
  const fxCheck = await cdp.eval(`
    (() => {
      const fx = WN_DEBUG.fxRef, before = fx.group.children.length;
      fx.spawnImpact([1, 2, 3], 'box');
      fx.spawnEnemyHit([1, 2, 3]);
      fx.spawnCasing([1, 2, 3], { x: 1, z: 0 }, () => {});
      return fx.group.children.slice(before).map(m => [m.position.x, m.position.y, m.position.z]);
    })()
  `);
  const fxOk = fxCheck.length === 3 && fxCheck.every(p => p.every(Number.isFinite));
  evidence.steps.push({ step: 'S7b 命中/弹壳特效坐标', result: fxOk ? 'PASS' : `FAIL ${JSON.stringify(fxCheck)}` });
  const mapHotkey = await cdp.eval(`
    (() => {
      const before = WN.R.hudInst.mapOpen();
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyJ' }));
      window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyJ' }));
      const opened = WN.R.hudInst.mapOpen();
      window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyJ' }));
      window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyJ' }));
      return !before && opened && !WN.R.hudInst.mapOpen();
    })()
  `);
  evidence.steps.push({ step: 'S7c J 键任务地图', result: mapHotkey ? 'PASS' : 'FAIL' });

  // S8: 存档持久化（写档 → 重载页面 → 读档一致）
  const before = await cdp.eval(`
    (() => {
      WN_DEBUG.teleport(-330, -250, 0);
      WN_DEBUG.sim.st.intel.pois.push('radar');
      WN_DEBUG.sim.player.hp = 77;
      WN.Sim.syncToState(WN_DEBUG.sim);
      return { len: WN_DEBUG.save(), hp: WN_DEBUG.state.player.hp, x: WN_DEBUG.state.player.x };
    })()
  `);
  await cdp.eval('location.reload()');
  await sleep(3500);
  const after = await cdp.eval(`({ hp: WN_DEBUG.state.player.hp, x: WN_DEBUG.state.player.x, pois: WN_DEBUG.state.intel.pois })`);
  const persistOk = before.hp === 77 && after.hp === 77 && Math.abs(after.x - before.x) < 1 && after.pois.includes('radar');
  evidence.steps.push({ step: 'S8 存档持久化', result: persistOk ? `PASS hp=${after.hp} x=${after.x.toFixed(1)}` : `FAIL ${JSON.stringify({ before, after })}` });

  // S9: 残留错误
  const errs2 = await cdp.eval('window.__errs');
  evidence.steps.push({ step: 'S9 重载后错误', result: errs2.length === 0 ? 'PASS' : 'FAIL: ' + JSON.stringify(errs2.slice(0, 3)) });

  // 汇总
  writeFileSync(OUT + '/evidence/accept.json', JSON.stringify(evidence, null, 2));
  console.log('=== ACCEPT RESULTS ===');
  for (const s of evidence.steps) console.log(s.result.startsWith('FAIL') ? '✖' : s.result.startsWith('PASS') ? '✔' : '•', s.step, '→', s.result);
  console.log('FPS:', JSON.stringify(evidence.fps));
  if (evidence.steps.some(s => s.result.startsWith('FAIL'))) process.exitCode = 1;
} catch (e) {
  evidence.fatal = String(e);
  writeFileSync(OUT + '/evidence/accept.json', JSON.stringify(evidence, null, 2));
  console.error('FATAL', e);
  process.exitCode = 1;
} finally {
  chrome.kill('SIGKILL');
  process.exit(process.exitCode ?? 0); // 防 zombie Chrome 占住 CDP 端口
}
