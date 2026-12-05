// ============================================================
// release-lock — R8 PHASE 20/21：Release Build 冻结 + 证据 Bundle
// 计算 releaseBuildHash（内容字节 SHA-256），将全部最终证据打包到
// verify/release/，逐项校验 buildHash 一致。
// 用法：npm run release-lock
// ============================================================
import { readFileSync, writeFileSync, existsSync, copyFileSync, mkdirSync } from 'node:fs';
import { computeBuildHash, TOOL_VERSION } from './buildhash.mjs';

const bh = computeBuildHash();
const RL = 'verify/release';
mkdirSync(RL, { recursive: true });

const sources = [
  ['tests.json', 'verify/evidence/test-totals.json'],
  ['real-input.json', 'verify/evidence/real-input-last.json'],
  ['perf.json', 'verify/evidence/perf.json'],
  ['visual.json', 'verify/evidence/visual-judge.json'],
  ['sky.json', 'verify/evidence/sky.json'],
  ['console.json', 'verify/release/console.json'],
  ['memory.json', 'verify/release/memory.json'],
  ['mainline-perf.json', 'verify/release/mainline-perf.json'],
];

const bundle = {};
const stale = [];
for (const [name, src] of sources) {
  if (!existsSync(src)) { stale.push(`缺失: ${src}`); continue; }
  const obj = JSON.parse(readFileSync(src, 'utf8'));
  copyFileSync(src, `${RL}/${name}`);
  bundle[name] = { buildHash: obj.buildHash ?? null, timestamp: obj.timestamp ?? null };
  if (obj.buildHash !== bh.full) stale.push(`${name}: ${obj.buildHash?.slice(0, 12) ?? 'null'} ≠ ${bh.short}`);
}

const build = {
  releaseBuildHash: bh.full,
  releaseBuildHashShort: bh.short,
  files: bh.files,
  frozenAt: new Date().toISOString(),
  toolVersion: TOOL_VERSION,
  evidence: bundle,
  staleEvidence: stale,
  verdict: stale.length === 0 ? 'LOCKED' : 'EVIDENCE-STALE',
};
writeFileSync(`${RL}/build.json`, JSON.stringify(build, null, 2));
console.log(`release build: ${bh.short} (${bh.files} files) — evidence ${stale.length === 0 ? 'all consistent' : stale.length + ' STALE'}`);
if (stale.length) { console.error('STALE:', stale.join(' | ')); process.exit(1); }
