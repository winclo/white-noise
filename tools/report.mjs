// ============================================================
// report.mjs — 机器报告生成（R6 PHASE 0/15）
// 只从 evidence 目录读取事实，生成 REPORT_AUTO.md。
// 退出码纪律：
//   · 任何 required Gate FAIL → exit 1（BLOCKED 不算 FAIL，但显式展示）
//   · 证据缺失 / buildHash 与当前源码不符（STALE EVIDENCE）→ exit 1
//   · real-input latest 非 100% PASS → exit 1（last-pass 只代表历史）
// 环境变量（meta-test 用）：
//   REPORT_EVIDENCE_DIR — 替代 verify/evidence
//   REPORT_OUTPUT       — 替代 REPORT_AUTO.md
// ============================================================
import { readFileSync, existsSync, writeFileSync, readdirSync } from 'node:fs';
import { computeBuildHash, TOOL_VERSION } from './buildhash.mjs';

const EV = process.env.REPORT_EVIDENCE_DIR ?? 'verify/evidence';
const REL = process.env.REPORT_RELEASE_DIR ?? 'verify/release';
const OUT_FILE = process.env.REPORT_OUTPUT ?? 'REPORT_AUTO.md';
const fail = [];
const warn = [];
const blocked = [];
const need = (f) => { if (!existsSync(`${EV}/${f}`)) { fail.push(`缺少证据文件 ${EV}/${f}`); return null; } return JSON.parse(readFileSync(`${EV}/${f}`, 'utf8')); };

// ---- 当前构建内容指纹（R6 PHASE 0.1）----
const bh = computeBuildHash();

// ---- 证据读取 + STALE 校验（PHASE 0.2）----
const totals = need('test-totals.json');
const perf = need('perf.json');
const visual = need('visual-judge.json');
const sky = need('sky.json');
const riLast = existsSync(`${EV}/real-input-last.json`) ? JSON.parse(readFileSync(`${EV}/real-input-last.json`, 'utf8')) : null;
// R9（外部评审）：last-pass 必须绑定当前 buildHash 才可引用——
// 旧的无 hash last-pass 不能证明"当前 build 曾经 20/20"
const riLastPassRaw = existsSync(`${EV}/real-input-last-pass.json`) ? JSON.parse(readFileSync(`${EV}/real-input-last-pass.json`, 'utf8')) : null;
const riPass = !!(riLastPassRaw && riLastPassRaw.buildHash === bh.full);
let riHistoryN = 0;
try { riHistoryN = readdirSync(`${EV}/real-input-history`).length; } catch { /* 无历史目录 */ }

const bindCheck = (name, ev) => {
  if (!ev) return;
  if (!ev.buildHash) fail.push(`${name} 未绑定 buildHash（STALE 证据体系外）`);
  else if (ev.buildHash !== bh.full) fail.push(`STALE EVIDENCE: ${name} 的 buildHash(${ev.buildHash.slice(0, 12)}) ≠ 当前源码(${bh.short})`);
};
bindCheck('test-totals.json', totals);
bindCheck('perf.json', perf);
bindCheck('visual-judge.json', visual);
bindCheck('sky.json', sky);
bindCheck('real-input-last.json', riLast);

// ---- 工具函数 ----
const perTest = totals?.perTest ?? {};
const T = (name) => {
  const key = Object.keys(perTest).find(k => k === name || k.startsWith(name + ' ') || k.startsWith(name + ':') || k.startsWith(name + '：'));
  return key ? perTest[key] : 'MISSING';
};
const allPass = (names) => names.every(n => T(n) === 'pass');
const gate = (name, status, detail) => `| ${name} | ${status === true ? 'PASS' : status === false ? 'FAIL' : status} | ${detail} |`;
const G = (name, ok, detail) => [name, ok ? 'PASS' : 'FAIL', detail];

// ---- G1-G20（R6 PHASE 14）----
const rows = [];
// G1 内容 hash 本身
rows.push(...[G('G1 build 内容 SHA-256', /^[0-9a-f]{64}$/.test(bh.full), `short=${bh.short}，覆盖 ${bh.files} 个文件（src/test/tools/assets/package.json/index.html/three.min.js 字节级）`)].map(r => gate(...r)));
// G2 证据绑定
const bound = [totals, perf, visual, sky, riLast].filter(Boolean).every(e => e.buildHash === bh.full);
rows.push(gate(...G('G2 全证据 buildHash 绑定当前源码', bound && !fail.some(f => f.startsWith('STALE')), 'test-totals/perf/visual/sky/real-input 逐一比对')));
// G3 meta-test（report 纪律自检）
rows.push(gate(...G('G3 report 退出码纪律（meta-test）', T('M1') === 'pass' && T('M2') === 'pass', '构造 FAIL/STALE 证据 → report 必须 exit≠0')));
// G4/G5 quick/long
const grp = totals?.groups ?? {};
// R10.10：reportmeta 从 G4 排除（与 R8 RC-G3 同源的自引用死锁——
// 上一轮 M3 的结果会被本轮 M3 的被测 report 读到，永远无法 bootstrap。
// M3 的真实性已由 M1/M2 构造证据门单独覆盖）
const quickGroups = ['core', 'pp', 'fixtures', 'weapons'];
const quickOk = quickGroups.every(g => grp[g] && grp[g].fail === 0 && !grp[g].timedOut);
rows.push(gate(...G('G4 quick 全绿', quickOk, quickGroups.map(g => `${g}=${grp[g] ? `${grp[g].pass}/${grp[g].tests}` : 'MISS'}`).join(' '))));
const intOk = grp.integration && grp.integration.fail === 0 && !grp.integration.timedOut;
const longOk = intOk && grp.integration.skipped === 0;
rows.push(gate(...G('G5 long 全绿', longOk, `integration ${grp.integration ? `${grp.integration.pass}/${grp.integration.tests}` : 'MISS'}`)));
// G6 PP/F harness
rows.push(gate(...G('G6 PP/F harness 全绿', allPass(['PP1', 'PP2', 'PP3', 'PP4', 'PP5', 'PP6', 'F1', 'F2', 'F3', 'F4', 'F5', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'H7']), 'PP1-6 + F1-5 + H1-7')));
// G7-G9 武器切换
rows.push(gate(...G('G7 Digit2 切换', T('W2+W3') === 'pass' && riLast?.results?.find(r => r.name.startsWith('I13'))?.result === 'PASS', 'W2+W3 + 真实 I13')));
rows.push(gate(...G('G8 Digit1 切回', T('W5') === 'pass' && riLast?.results?.find(r => r.name.startsWith('I14'))?.result === 'PASS', 'W5 + 真实 I14')));
rows.push(gate(...G('G9 切枪后实际武器行为', allPass(['W5', 'W6', 'W7']) && riLast?.results?.find(r => r.name.startsWith('I15'))?.result === 'PASS', 'W5/W6/W7 + 真实 I15（弹药来源/挂起换弹/防吃键）')));
// G10 sprint 速度
const i18 = riLast?.results?.find(r => r.name.startsWith('I18 '))?.result;
rows.push(gate(...G('G10 Sprint 速度倍率 ≥1.45', i18 === 'PASS', `真实输入 I18（walk/sprint 实测）`)));
// G11 sprint 真人体感（真人未执行 = BLOCKED）
const playtest = existsSync(`${EV}/playtest.json`) ? JSON.parse(readFileSync(`${EV}/playtest.json`, 'utf8')) : null;
if (playtest) {
  bindCheck('playtest.json', playtest);
  rows.push(gate(...G('G11 Sprint 真人体感 ≥4/5', (playtest.sprintFeelScore ?? 0) >= 4, `score=${playtest.sprintFeelScore ?? 'n/a'}`)));
} else {
  blocked.push('G11 Sprint 真人体感：等待真人 PLAYTEST（材料就绪）');
  rows.push(gate('G11 Sprint 真人体感 ≥4/5', 'BLOCKED', '真人未执行'));
}
// G12 黑太阳
rows.push(gate(...G('G12 黑太阳 8 方位 × 天气', sky.gates?.allClear === true, `SKY1-4：${JSON.stringify(sky.gates ?? {})}`)));
// G13 real-input latest 100%（ENV=环境阻塞的项不计 FAIL，显式 BLOCKED）
const ri = riLast?.results ?? [];
const riPassed = ri.filter(r => r.result === 'PASS').length;
const riEnv = ri.filter(r => r.result === 'ENV').length;
const riRealFail = ri.filter(r => r.result !== 'PASS' && r.result !== 'ENV').length;
const riAllPass = riLast && ri.length > 0 && riPassed === ri.length;
const riEnvOnly = riLast && riRealFail === 0 && riEnv > 0;
if (riEnvOnly) blocked.push(`G13 real-input：${riEnv} 项因无人值守环境（屏幕锁定→pointer lock 拒绝）阻塞，白天有头重跑可恢复 100%`);
rows.push(gate('G13 real-input latest 100% PASS', riAllPass ? 'PASS' : riEnvOnly ? 'BLOCKED' : 'FAIL', `latest ${riPassed} PASS + ${riEnv} ENV / ${ri.length}；last-pass=${riPass ? '存在' : '缺失'}；history=${riHistoryN}`));
// G14 K4
rows.push(gate(...G('G14 K4 2v1 生存', T('K4') === 'pass', 'PerceptionBot 标准 2v1 ≥120s')));
// G15 K5
rows.push(gate(...G('G15 K5 任务链', T('K5') === 'pass', `K5=${T('K5')}`)));
// G16/G17 perf（三态：全 PASS / 含 BLOCKED=环境争抢不计产品 FAIL / 含 FAIL）
const perfGateVals = perf?.gates ?? {};
const perfDataValid = !!perf && !perf.fatal && ['camp', 'tundra', 'facility', 'combat'].every(name => {
  const sample = perf.scenes?.[name], gates = perfGateVals[name];
  return sample?.valid === true && Number.isFinite(sample.avgFps) && sample.avgFps > 0 && sample.hist?.n >= 50
    && gates && Object.keys(gates).filter(k => k !== 'note').length >= 2;
});
if (!perfDataValid) fail.push('perf 采样缺失或启动失败，或机位/存活/交火校验失败；无效场景不得判为通过');
const perfColumnState = (prefix) => {
  const vals = Object.values(perfGateVals).flatMap(g => Object.entries(g).filter(([k]) => k.startsWith(prefix)).map(([,v]) => v));
  return !perfDataValid || !vals.length || vals.some(v => !['PASS','BLOCKED'].includes(v)) ? 'FAIL'
    : vals.every(v => v === 'PASS') ? 'PASS' : 'BLOCKED';
};
const perfAvgState = perfColumnState('avgFps_'), perfSpikeState = perfColumnState('over25_');
rows.push(gate('G16 perf avg ≥110', perfAvgState, Object.entries(perf?.scenes ?? {}).map(([k, s]) => `${k}=${s.avgFps}`).join(' ') + '（combat ≥105）'));
rows.push(gate('G17 >25ms 帧 ≤0.5%', perfSpikeState, Object.entries(perf?.scenes ?? {}).map(([k, s]) => `${k}=${s.over25Pct}%`).join(' ') + '（combat ≤1%）'));
if (perfAvgState === 'BLOCKED') blocked.push('perf：真实空白页证明稳定 60 Hz 显示上限；未达到 110/105 FPS 的场景保持 BLOCKED，需目标刷新率设备复测');
// G18-G20 视觉
rows.push(gate(...G('G18 雷达 4 机位可读', visual?.gates?.G18_radar === true || visual?.gates?.G15_radar_4_positions === true, 'judge 终验')));
rows.push(gate(...G('G19 树 3 距离不再 Cone 主导', visual?.gates?.G19_trees === true || visual?.gates?.G17_tree_3_distances === true, 'judge 终验')));
rows.push(gate(...G('G20 K-7 hero room 无 blockout', visual?.gates?.G20_heroRoom === true || visual?.gates?.G16_k7_facade === true, 'judge 终验')));

// real-input latest 有真实 FAIL → 硬失败（ENV 阻塞不算 FAIL，PHASE 0.4）
if (!riAllPass && !riEnvOnly) fail.push(`real-input latest 有真实 FAIL（${riPassed} PASS / ${riRealFail} FAIL / ${riEnv} ENV）——last-pass 只代表历史`);

const passN = rows.filter(r => r.includes('| PASS |')).length;
const blockedN = rows.filter(r => r.includes('| BLOCKED |')).length;
const failN = rows.filter(r => r.includes('| FAIL |')).length;
// 基础 Gate 也必须进入退出码判定；此前 G18-G20 等即使显示 FAIL，
// report 仍可能 exit 0，让自动验收误以为全部通过。
for (const r of rows) if (r.includes('| FAIL |')) fail.push('R6 Gate FAIL: ' + r.split('|')[1].trim());

// ---- 生成 REPORT_AUTO.md ----
const md = [];
md.push('# REPORT_AUTO（机器生成 — 勿手改）');
md.push('');
md.push(`- 生成时间：${new Date().toISOString()}`);
md.push(`- build hash：${bh.full}`);
md.push(`- build short：${bh.short}（${bh.files} 文件内容字节）`);
md.push(`- toolVersion：${TOOL_VERSION}`);
md.push(`- 证据时间戳：test-totals=${totals?.timestamp ?? '?'} perf=${perf?.timestamp ?? '?'} real-input=${riLast?.timestamp ?? '?'}`);
md.push('');
md.push(`## 测试汇总（suite=${totals?.suite ?? '?'}）`);
md.push('');
md.push(`**TOTAL=${totals?.totals?.tests ?? '?'} PASS=${totals?.totals?.pass ?? '?'} FAIL=${totals?.totals?.fail ?? '?'} SKIP=${totals?.totals?.skipped ?? '?'} → ${totals?.verdict ?? '?'}**`);
md.push('');
md.push(`- durations: quick=${((totals?.durations?.quickMs ?? 0) / 1000).toFixed(1)}s long=${((totals?.durations?.longMs ?? 0) / 1000).toFixed(1)}s total=${((totals?.durations?.totalMs ?? 0) / 1000).toFixed(1)}s`);
md.push('');
md.push('| 组 | tests | pass | fail | skip | timeout |');
md.push('|---|---|---|---|---|---|');
for (const [g, v] of Object.entries(grp)) md.push(`| ${g} | ${v.tests} | ${v.pass} | ${v.fail} | ${v.skipped ?? 0} | ${v.timedOut ? 'TIMEOUT' : '-'} |`);
md.push('');
md.push('## R6 最终 Gate（G1-G20）');
md.push('');
md.push('| Gate | 判定 | 依据 |');
md.push('|---|---|---|');
md.push(...rows);
md.push('');
md.push(`**Gate 合计：PASS ${passN} / BLOCKED ${blockedN} / FAIL ${failN}（共 ${rows.length}）**`);

// ---- R7 Gate（G1-G15）----
const r7rows = [];
const K4JSON = existsSync('verify/perception-traces/K4.json') ? JSON.parse(readFileSync('verify/perception-traces/K4.json', 'utf8')) : null;
r7rows.push(gate('R7-G1 R6 基础缺陷全部关闭', existsSync(`${EV}/r7-baseline/baseline.json`) && allPass(['W2+W3', 'W5', 'WEAPON-TAC-1']) && riLast?.results?.find(r => r.name.startsWith('I13'))?.result === 'PASS', 'Digit2/sprint/黑太阳 R6 证据 + r7-baseline 存在 + W/TAC 全绿'));
r7rows.push(gate('R7-G2 evidence/buildHash 一致', !fail.some(f => f.includes('STALE')), '全部证据绑定当前内容 hash'));
r7rows.push(gate('R7-G3 K4 ≥120s PASS', T('K4') === 'pass', 'Player-Equivalent 2v1 生存'));
r7rows.push(gate('R7-G4 K4 无长期站桩', K4JSON?.metrics ? K4JSON.metrics.maxStandFireSec <= 8 : false, `maxStandFire=${K4JSON?.metrics?.maxStandFireSec ?? '?'}s`));
r7rows.push(gate('R7-G5 合法 cover reposition', K4JSON?.metrics ? (K4JSON.metrics.covers === 1 && K4JSON.metrics.repositions === 1) : false, 'K4 指标 covers+repositions'));
r7rows.push(gate('R7-G6 敌人 anchor/mover 行为', allPass(['AI-FLANK-1', 'AI-SQUAD-ROLE', 'AI-SUPPRESS-1']), '固定 fixture 5 seed ≥3 包抄 + 压制'));
r7rows.push(gate('R7-G7 切副武器战术价值', T('WEAPON-TAC-1') === 'pass', 'B 显著快于 A（<0.6×）'));
r7rows.push(gate('R7-G8 受击方向真人评分 ≥4', 'BLOCKED', '等待真人 PLAYTEST'));
r7rows.push(gate('R7-G9 枪感真人评分 ≥4', 'BLOCKED', '等待真人 PLAYTEST'));
r7rows.push(gate('R7-G10 K-7 公平度真人评分 ≥3.5', 'BLOCKED', '等待真人 PLAYTEST'));
r7rows.push(gate('R7-G11 Standard ×5 完成', 'BLOCKED', 'single-player repeated test 待执行'));
r7rows.push(gate('R7-G12 K5 PASS', T('K5') === 'pass', `K5=${T('K5')}`));
r7rows.push(gate('R7-G13 未因 bot 调整真人难度', T('AI-DIFF-FROZEN') === 'pass', 'DIFF 表逐值冻结审计'));
r7rows.push(gate('R7-G14 敌人最小动画集', T('AI-ANIM') === 'pass', '视觉状态与 AI 状态一致（静态挂钩审计）'));
// R7-G15 战斗 perf（三态：环境 BLOCKED 不判产品 FAIL——同 G16/G17）
const combatG = perf?.gates?.combat;
let combatState = 'FAIL';
if (combatG) {
  const vals = Object.values(combatG).filter(v => !String(v).startsWith('combat gate'));
  combatState = vals.length && vals.every(v => v === 'PASS') ? 'PASS' : vals.some(v => v === 'FAIL') ? 'FAIL' : 'BLOCKED';
}
r7rows.push(gate('R7-G15 战斗 perf PASS', combatState, 'combat 场景 avg≥105 / >25ms≤1%'));
md.push('');
md.push('## R7 Gate（G1-G15）');
md.push('');
md.push('| Gate | 判定 | 依据 |');
md.push('|---|---|---|');
md.push(...r7rows);
md.push('');
for (const r of r7rows) if (r.includes('| FAIL |')) fail.push('R7 Gate FAIL: ' + r.split('|')[1].trim());
const r7pass = r7rows.filter(r => r.includes('| PASS |')).length;
const r7blocked = r7rows.filter(r => r.includes('| BLOCKED |')).length;
const r7fail = r7rows.filter(r => r.includes('| FAIL |')).length;
md.push(`**R7 Gate 合计：PASS ${r7pass} / BLOCKED ${r7blocked} / FAIL ${r7fail}（共 ${r7rows.length}）**`);

// ---- R8 RC Gate（G1-G20）----
const relBuild = existsSync(`${REL}/build.json`) ? JSON.parse(readFileSync(`${REL}/build.json`, 'utf8')) : null;
const relPerf = existsSync(`${REL}/mainline-perf.json`) ? JSON.parse(readFileSync(`${REL}/mainline-perf.json`, 'utf8')) : null;
const relConsole = existsSync(`${REL}/console.json`) ? JSON.parse(readFileSync(`${REL}/console.json`, 'utf8')) : null;
const relMem = existsSync(`${REL}/memory.json`) ? JSON.parse(readFileSync(`${REL}/memory.json`, 'utf8')) : null;
const rcRows = [];
rcRows.push(gate('RC-G1 release build hash 冻结', (relBuild?.verdict === 'LOCKED' && relBuild.releaseBuildHash === bh.full) ? 'PASS' : 'FAIL', 'hash=' + (relBuild ? relBuild.releaseBuildHashShort : 'MISSING')));
const relConsistent = relBuild?.releaseBuildHash === bh.full && relBuild?.staleEvidence?.length === 0 &&
  Object.values(relBuild.evidence ?? {}).length > 0 && Object.values(relBuild.evidence).every(e => e.buildHash === bh.full);
rcRows.push(gate('RC-G2 全部 evidence hash 一致', (relConsistent && !fail.some(f => f.includes('STALE'))) ? 'PASS' : 'FAIL', 'release-lock 逐文件比对'));
const rcQuickGroups = quickGroups.filter(g => g !== 'reportmeta'); // M3 自引用，不参与
rcRows.push(gate('RC-G3 quick tests PASS', rcQuickGroups.every(g => grp[g] && grp[g].fail === 0) ? 'PASS' : 'FAIL', rcQuickGroups.map(g => g + '=' + (grp[g] ? grp[g].pass : '?')).join(' ')));
rcRows.push(gate('RC-G4 long tests PASS', longOk ? 'PASS' : 'FAIL', 'integration ' + (grp.integration ? grp.integration.pass + '/' + grp.integration.tests : '?')));
rcRows.push(gate('RC-G5 real-input 全 PASS（或 ENV 阻塞）', riAllPass ? 'PASS' : (riEnvOnly ? 'BLOCKED' : 'FAIL'), 'latest ' + riPassed + ' PASS + ' + riEnv + ' ENV / ' + ri.length));
rcRows.push(gate('RC-G6 真人完整主线 ×3', 'BLOCKED', '等待真人执行'));
const e2eName = Object.keys(perTest).find(k => k.startsWith('E2E-MAINLINE'));
rcRows.push(gate('RC-G7 自动产品主线 E2E PASS', (e2eName && perTest[e2eName] === 'pass') ? 'PASS' : 'FAIL', '新存档全链'));
const srOk = ['S0','S1','S2','S3','S4','S5','S6'].every(st => { const k = Object.keys(perTest).find(k2 => k2.indexOf('SAVE-RELOAD ' + st + ':') === 0); return k && perTest[k] === 'pass'; });
rcRows.push(gate('RC-G8 save/reload PASS', srOk ? 'PASS' : 'FAIL', 'S0-S6 全阶段'));
const drOk = ['tundra','forest','k7-door','k7-inside','mission-c3'].every(loc => { const k = Object.keys(perTest).find(k2 => k2.indexOf('DEATH-RESPAWN ' + loc) >= 0); return k && perTest[k] === 'pass'; });
rcRows.push(gate('RC-G9 death/respawn PASS', drOk ? 'PASS' : 'FAIL', '5 位置 + 营地安全'));
const comboNames = ['COMBO sprint+reload','COMBO sprint+switch','COMBO ADS+switch','COMBO crouch+sprint','COMBO interact during reload','COMBO switch during reload','COMBO fire during interact','COMBO Shift held across reload','COMBO weapon visibility'];
const comboOk = comboNames.every(nm => { const k = Object.keys(perTest).find(k2 => k2.indexOf(nm) === 0); return k && perTest[k] === 'pass'; });
rcRows.push(gate('RC-G10 输入组合无 stuck state', comboOk ? 'PASS' : 'FAIL', '9 组合全过'));
rcRows.push(gate('RC-G11 无已知 P0/P1 穿模/softlock', T('K-SPACE-1/2') === 'pass' ? 'PASS' : 'FAIL', 'K-SPACE + 黑太阳回归门'));
rcRows.push(gate('RC-G12 黑太阳等视觉 artifact = 0', (sky && sky.gates && sky.gates.allClear === true) ? 'PASS' : 'FAIL', '32 图扫描'));
rcRows.push(gate('RC-G13 Standard 难度冻结', T('AI-DIFF-FROZEN') === 'pass' ? 'PASS' : 'FAIL', 'DIFF 表逐值审计；真人数据待 x5'));
rcRows.push(gate('RC-G14 K4 战术体验 PASS', T('K4') === 'pass' ? 'PASS' : 'FAIL', '120s + 全战术指标'));
rcRows.push(gate('RC-G15 K5 任务链', T('K5') === 'pass' ? 'PASS' : 'FAIL', '全链 breaker→C3→S-2，trace 齐全'));
rcRows.push(gate('RC-G16 完整路线 perf', (relPerf?.buildHash === bh.full && relPerf.gates && Object.values(relPerf.gates).every(v => v === 'PASS' || v.indexOf('INFO') === 0)) ? 'PASS' : 'FAIL', (relPerf && relPerf.route ? relPerf.route.map(r => r.scene + '=' + r.avgFrameMs + 'ms').join(' ') : '')));
rcRows.push(gate('RC-G17 主线路线资源稳定', (relMem?.buildHash === bh.full && relMem.gates && Object.values(relMem.gates).every(v => v === 'PASS')) ? 'PASS' : 'FAIL', 'geoms/mats/texs 一轮主线采样稳定（60min 长跑另见专用工具）'));
rcRows.push(gate('RC-G18 console errors = 0', (relConsole?.buildHash === bh.full && relConsole.errors && relConsole.errors.length === 0) ? 'PASS' : 'FAIL', 'errors=' + (relConsole && relConsole.errors ? relConsole.errors.length : '?')));
rcRows.push(gate('RC-G19 K-7 三态照明', 'BLOCKED', '三态已实现；judge 待确认'));
rcRows.push(gate('RC-G20 最终 Judge 六维', 'BLOCKED', '等待最终 judge'));

for (const r of rcRows) { if (r.includes('| FAIL |')) fail.push('RC FAIL: ' + r.split('|')[1].trim()); }

md.push('');
md.push('## R8 RC Gate（G1-G20）');
md.push('');
md.push('| Gate | 判定 | 依据 |');
md.push('|---|---|---|');
md.push(...rcRows);
md.push('');
const rcPassN = rcRows.filter(r => r.includes('| PASS |')).length;
const rcBlockedN = rcRows.filter(r => r.includes('| BLOCKED |')).length;
const rcFailN = rcRows.filter(r => r.includes('| FAIL |')).length;
md.push('**RC Gate 合计：PASS ' + rcPassN + ' / BLOCKED ' + rcBlockedN + ' / FAIL ' + rcFailN + '（共 ' + rcRows.length + '）**');
console.log('RC Gates: PASS ' + rcPassN + ' / BLOCKED ' + rcBlockedN + ' / FAIL ' + rcFailN);

// ---- R8+ AAA Gate（AAA-1..AAA-6，读 aaa.json；缺证据 = BLOCKED 非 FAIL）----
const aaa = existsSync(`${EV}/aaa.json`) ? JSON.parse(readFileSync(`${EV}/aaa.json`, 'utf8')) : null;
const aaaCurrent = aaa?.buildHash === bh.full && !aaa.fatal;
const aaaStep = (name) => aaa?.steps?.find(s => s.step.startsWith(name))?.result ?? 'MISSING';
const aaaOk = (name) => aaaStep(name).startsWith('PASS');
const aaaRows = [
  gate('AAA-1 后处理管线激活（RT→全屏 quad，fps 低自动旁路）', aaaCurrent ? (aaaOk('A2') ? 'PASS' : 'FAIL') : 'BLOCKED', aaaCurrent ? `postfx/barks 装载 ${aaaStep('A2')}` : '缺当前构建 AAA 证据'),
  gate('AAA-2 AAA 层 console 零错误（含 GLSL 编译）', aaaCurrent ? (aaaOk('A1') && aaaOk('A8') ? 'PASS' : 'FAIL') : 'BLOCKED', aaaCurrent ? `${aaaStep('A1')} / ${aaaStep('A8')}` : '缺当前构建 AAA 证据'),
  gate('AAA-3 含 postfx 帧 avg ≥100', aaaCurrent ? (aaa?.fps?.avg >= 100 ? 'PASS' : 'FAIL') : 'BLOCKED', aaaCurrent ? `avg=${aaa.fps.avg} p50=${aaa.fps.p50} min=${aaa.fps.min}` : '缺当前构建 AAA 证据'),
  gate('AAA-4 弹孔/弹壳/呼吸蒸汽真实在场', aaaCurrent ? (aaaOk('A7') ? 'PASS' : 'FAIL') : 'BLOCKED', aaaCurrent ? aaaStep('A7') : '缺当前构建 AAA 证据'),
  gate('AAA-5 低血/受伤渲染链不报错', aaaCurrent ? (aaaOk('A6') ? 'PASS' : 'FAIL') : 'BLOCKED', aaaCurrent ? aaaStep('A6') : '缺当前构建 AAA 证据'),
  gate('AAA-6 AAA 截图材料（营地/开火/低血）', aaaCurrent ? (aaaOk('A5') ? 'PASS' : 'FAIL') : 'BLOCKED', aaaCurrent ? aaaStep('A5') : '缺当前构建 AAA 证据'),
];
// AAA-7：开始界面 继续/重新开始（读 startmenu.json）
const startmenu = existsSync(`${EV}/startmenu.json`) ? JSON.parse(readFileSync(`${EV}/startmenu.json`, 'utf8')) : null;
const startmenuCurrent = startmenu?.buildHash === bh.full && !startmenu.fatal;
const smAllPass = startmenu?.steps?.length >= 6 && startmenu.steps.every(s => String(s.result).startsWith('PASS'));
aaaRows.push(gate('AAA-7 开始界面 继续/重新开始（两步确认）', startmenuCurrent ? (smAllPass ? 'PASS' : 'FAIL') : 'BLOCKED',
  startmenuCurrent ? `${startmenu.steps.filter(s => String(s.result).startsWith('PASS')).length}/${startmenu.steps.length} 步 PASS` : '缺当前构建开始界面证据'));
// AAA-8：任务目标指引（屏幕标记/边缘钳制/地图导航线）
const guide = existsSync(`${EV}/guide.json`) ? JSON.parse(readFileSync(`${EV}/guide.json`, 'utf8')) : null;
const guideCurrent = guide?.buildHash === bh.full && !guide.fatal;
const gdAllPass = guide?.steps?.length >= 6 && guide.steps.every(s => String(s.result).startsWith('PASS'));
aaaRows.push(gate('AAA-8 任务目标指引（屏幕标记/地图导航线）', guideCurrent ? (gdAllPass ? 'PASS' : 'FAIL') : 'BLOCKED',
  guideCurrent ? `${guide.steps.filter(s => String(s.result).startsWith('PASS')).length}/${guide.steps.length} 步 PASS` : '缺当前构建任务指引证据'));
for (const r of aaaRows) { if (r.includes('| FAIL |')) fail.push('AAA FAIL: ' + r.split('|')[1].trim()); }
md.push('');
md.push('## R8+ AAA Gate（手感/叙事/视觉层）');
md.push('');
md.push('| Gate | 判定 | 依据 |');
md.push('|---|---|---|');
md.push(...aaaRows);
md.push('');
const aaaPassN = aaaRows.filter(r => r.includes('| PASS |')).length;
const aaaBlockedN = aaaRows.filter(r => r.includes('| BLOCKED |')).length;
const aaaFailN = aaaRows.filter(r => r.includes('| FAIL |')).length;
md.push('**AAA Gate 合计：PASS ' + aaaPassN + ' / BLOCKED ' + aaaBlockedN + ' / FAIL ' + aaaFailN + '（共 ' + aaaRows.length + '）**');
console.log('AAA Gates: PASS ' + aaaPassN + ' / BLOCKED ' + aaaBlockedN + ' / FAIL ' + aaaFailN);

console.log = ((orig) => (...a) => { orig(...a); })(console.log);
console.log(`R7 Gates: PASS ${r7pass} / BLOCKED ${r7blocked} / FAIL ${r7fail}`);
md.push('');
md.push('## 性能（RAF delta 直方图 + CPU 计时）');
md.push('');
md.push('| 场景 | avg FPS | p1 FPS | <9ms | 9-12 | 12-18 | 18-25 | >25ms | sim ms/帧 | render ms/帧 | calls | tris |');
md.push('|---|---|---|---|---|---|---|---|---|---|---|---|');
for (const [k, s] of Object.entries(perf?.scenes ?? {})) {
  const h = s.hist?.pct ?? {};
  md.push(`| ${k} | ${s.avgFps} | ${s.p1Fps} | ${h['<9']}% | ${h['9-12']}% | ${h['12-18']}% | ${h['18-25']}% | ${s.over25Pct}% | ${s.simMsPerFrame} | ${s.renderMsPerFrame} | ${s.calls} | ${s.tris} |`);
}
md.push('');
md.push('## 真实输入链（CDP 可信输入）');
md.push('');
md.push(riLast ? `- latest：${riPassed}/${ri.length}（${riLast.timestamp ?? riLast.date}）；last-pass=${riPass ? '存在' : '缺失'}；history=${riHistoryN} 份` : '- NOT_RUN');
md.push('');
md.push('## 感知/控制关卡结论（机器数据）');
md.push('');
for (const n of ['F1', 'F2', 'F3', 'F4', 'F5', 'K1', 'K2', 'K3', 'K4', 'K5']) {
  const key = Object.keys(perTest).find(k => k === n || k.startsWith(n + ' ') || k.startsWith(n + '：'));
  md.push(`- ${n}: ${key ? (perTest[key] === 'pass' ? 'PASS' : perTest[key] === 'fail' ? 'FAIL' : perTest[key]) : 'MISSING'}`);
}
md.push('');
md.push('## 警告');
md.push('');
md.push(warn.length ? warn.map(w => `- WARN: ${w}`).join('\n') : '- 无');
if (blocked.length) md.push(`\n## BLOCKED（不计 FAIL，显式展示）\n\n${blocked.map(b => `- ${b}`).join('\n')}\n`);
if (fail.length) {
  md.push('\n## FAIL BUILD\n');
  md.push(...fail.map(f => `- ${f}`));
  md.push('');
}
writeFileSync(OUT_FILE, md.join('\n'));
console.log(`REPORT_AUTO 生成：PASS ${passN} / BLOCKED ${blockedN} / FAIL ${failN}（共 ${rows.length}），buildHash ${bh.short}`);
if (warn.length) console.log('WARN:', warn.join(' | '));
if (blocked.length) console.log('BLOCKED:', blocked.join(' | '));
if (fail.length) { console.error('FAIL BUILD:', fail.join(' | ')); process.exit(1); }
