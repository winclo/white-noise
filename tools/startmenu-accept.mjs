// ============================================================
// startmenu-accept — 开始界面 继续/重新开始 真机验收：
// 无存档单按钮 / 有存档双按钮 / 继续恢复状态 / 重新开始两步确认
// （arm → 4s 自动取消 / arm → 二次点击清除并重载为全新开局）
// ============================================================
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { Cdp, PORT, sleep } from './cdp.mjs';
import { evidenceEnvelope } from './buildhash.mjs';

const OUT = 'verify';
mkdirSync(OUT + '/evidence', { recursive: true });

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const URL_ = 'http://localhost:8812/';

const chrome = spawn(CHROME, [
  `--remote-debugging-port=${PORT}`,
  '--user-data-dir=/tmp/wn-startmenu-' + Date.now(),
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

async function boot(cdp, ms = 3200) {
  await sleep(ms);
  const errs = await cdp.eval('window.__errs');
  return errs || [];
}

try {
  const tab = await waitTab();
  const cdp = await Cdp.connect(tab.webSocketDebuggerUrl);
  await cdp.send('Page.bringToFront').catch(() => {});
  await cdp.send('Emulation.setFocusEmulationEnabled', {enabled:true}).catch(() => {});

  // M1: 无存档 → 单按钮「进入禁区」，重开按钮隐藏
  await boot(cdp);
  const m1 = await cdp.eval(`(() => {
    const c = document.getElementById('btn-continue'), n = document.getElementById('btn-new');
    return { cText: c.textContent.trim(), cShown: c.offsetParent !== null,
      nHidden: n.style.display === 'none', save: !!localStorage.getItem('WN_SAVE_1') };
  })()`);
  steps.push({ step: 'M1 无存档单按钮', result: (m1.cText.startsWith('进入禁区') && m1.nHidden && !m1.save) ? 'PASS' : 'FAIL ' + JSON.stringify(m1) });

  // M2: 写存档 → 重载 → 双按钮（继续调查 + 重新开始，带日数副行）
  // 注意：save() 内部先 syncToState(sim→st)——标记必须写在 sim.player 上
  await cdp.eval('WN_DEBUG.setRunning(true); WN_DEBUG.sim.player.hp = 77; WN_DEBUG.save()');
  await cdp.eval('location.reload()');
  await boot(cdp);
  const m2 = await cdp.eval(`(() => {
    const c = document.getElementById('btn-continue'), n = document.getElementById('btn-new');
    return { cText: c.textContent.replace(/\\s+/g, ' ').trim(), nShown: n.offsetParent !== null,
      nText: n.textContent.replace(/\\s+/g, ' ').trim() };
  })()`);
  steps.push({ step: 'M2 有存档双按钮', result: (m2.cText.startsWith('继续调查') && m2.cText.includes('日') && m2.nShown && m2.nText.startsWith('重新开始')) ? 'PASS' : 'FAIL ' + JSON.stringify(m2) });

  // M3: 重新开始第一步 = arm（确认态），4s 后自动取消
  await cdp.eval('document.getElementById("btn-new").click()');
  await sleep(200);
  const m3a = await cdp.eval(`(() => {
    const n = document.getElementById('btn-new');
    return { armed: n.classList.contains('arm'), text: n.textContent.replace(/\\s+/g, ' ').trim() };
  })()`);
  // Model an expired deadline before the throttled timer has run. The second
  // click must re-arm the prompt and must never erase the save in this state.
  const expired = await cdp.eval(`(() => {
    const realNow = Date.now;
    try {
      Date.now = () => realNow() + 5000;
      document.getElementById('btn-new').click();
    } finally { Date.now = realNow; }
    return {save: !!localStorage.getItem('WN_SAVE_1'), armed: document.getElementById('btn-new').classList.contains('arm')};
  })()`);
  steps.push({step:'M3b 过期确认不能清除存档',result:expired.save && expired.armed ? 'PASS' : 'FAIL '+JSON.stringify(expired)});
  await sleep(4300);
  const m3b = await cdp.eval(`(() => {
    const n = document.getElementById('btn-new');
    return { armed: n.classList.contains('arm'), text: n.textContent.replace(/\\s+/g, ' ').trim(),
      stillExists: !!localStorage.getItem('WN_SAVE_1') };
  })()`);
  steps.push({ step: 'M3 arm态+4s自动取消', result: (m3a.armed && m3a.text.includes('确认清除') && !m3b.armed && m3b.stillExists) ? 'PASS' : 'FAIL ' + JSON.stringify({ m3a, m3b }) });

  // M4: 继续 → 恢复存档状态（hp=77），开始界面关闭
  await cdp.eval('document.getElementById("btn-continue").click()');
  await sleep(700);
  const m4 = await cdp.eval(`(() => {
    const s = document.getElementById('start');
    return { hp: WN_DEBUG.state.player.hp, runningHidden: s.style.display === 'none',
      intro: WN_DEBUG.state.flags.intro };
  })()`);
  steps.push({ step: 'M4 继续恢复状态', result: (m4.hp === 77 && m4.runningHidden) ? 'PASS' : 'FAIL ' + JSON.stringify(m4) });

  // M5: arm → 二次点击 → 清除存档 + 重载 → 全新开局（单按钮 + hp100 + intro=false）
  await cdp.eval('location.reload()');
  await boot(cdp);
  await cdp.eval('document.getElementById("btn-new").click()');
  await sleep(150);
  await cdp.eval('document.getElementById("btn-new").click()');
  await sleep(3200);
  const m5 = await cdp.eval(`(() => {
    const c = document.getElementById('btn-continue'), n = document.getElementById('btn-new');
    return { cText: c.textContent.trim(), nHidden: n.style.display === 'none',
      save: !!localStorage.getItem('WN_SAVE_1') };
  })()`);
  await cdp.eval('WN_DEBUG.setRunning(true)');
  await sleep(400);
  const m5b = await cdp.eval(`(() => {
    const p = WN_DEBUG.sim.player;
    return { hp: p.hp, intro: WN_DEBUG.state.flags.intro,
      atCamp: Math.hypot(p.pos[0] - 0, p.pos[2] - 270) < 60 };
  })()`);
  steps.push({ step: 'M5 重开=清除+全新开局', result: (m5.cText.startsWith('进入禁区') && m5.nHidden && !m5.save && m5b.hp === 100 && m5b.atCamp) ? 'PASS ' + JSON.stringify(m5b) : 'FAIL ' + JSON.stringify({ m5, m5b }) });

  // M6: 残留错误
  const errs = await cdp.eval('window.__errs');
  steps.push({ step: 'M6 console零错误', result: errs.length === 0 ? 'PASS' : 'FAIL: ' + JSON.stringify(errs.slice(0, 4)) });

  writeFileSync(OUT + '/evidence/startmenu.json', JSON.stringify({
    ...evidenceEnvelope('node tools/startmenu-accept.mjs'),
    at: new Date().toISOString(), steps,
  }, null, 2));

  console.log('=== STARTMENU ACCEPT ===');
  for (const s of steps) console.log(s.result.startsWith('PASS') ? '✔' : '✖', s.step, '→', s.result);
  if (steps.some(s => s.result.startsWith('FAIL'))) process.exitCode = 1;
} catch (e) {
  console.error('FATAL', e);
  writeFileSync(OUT + '/evidence/startmenu.json', JSON.stringify({ ...evidenceEnvelope('node tools/startmenu-accept.mjs (FATAL)'), fatal: String(e), steps }, null, 2));
  process.exitCode = 1;
} finally {
  chrome.kill('SIGKILL');
  process.exit(process.exitCode ?? 0);
}
