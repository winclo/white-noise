// ============================================================
// buildhash — R6 PHASE 0：内容级 SHA-256 构建指纹
// 对 src/**、test/**、tools/**、assets/**、package.json、index.html、three.min.js
// 的**文件内容字节**（按稳定路径排序拼接）计算 SHA-256。
// 全部证据必须绑定此 hash；不匹配 = STALE EVIDENCE = Gate FAIL。
// R9.1：排除 OS/编辑器 junk（.DS_Store 等）——外部评审实测 Finder metadata
// 混入 ZIP 后 hash 漂移，把全部 Release 证据误判成 STALE（12991e2c…≠caf95f…）。
// 规则是 denylist 而非 allowlist：宁可多算也不得漏掉任何真实源文件。
// ============================================================
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

export const TOOL_VERSION = 'R9.1';

// junk：隐藏文件（.DS_Store 等）、macOS 资源叉目录、编辑器临时/备份
function isJunk(rel) {
  const base = rel.split('/').pop();
  if (base.startsWith('.') || base === '__MACOSX' || base === 'thumbs.db' || base === 'desktop.ini') return true;
  if (/\.(swp|tmp|orig|rej|log|bak)$/.test(base) || base.endsWith('~')) return true;
  return false;
}

export function computeBuildHash(root = process.cwd()) {
  const paths = [];
  let skipped = 0;
  const walk = (rel) => {
    const abs = join(root, rel);
    if (statSync(abs).isDirectory()) {
      for (const f of readdirSync(abs).sort()) walk(join(rel, f));
    } else if (isJunk(rel)) skipped++;
    else paths.push(rel);
  };
  for (const d of ['src', 'test', 'tools', 'assets']) walk(d);
  for (const f of ['package.json', 'index.html', 'three.min.js']) if (!isJunk(f)) paths.push(f);
  paths.sort();
  const h = createHash('sha256');
  for (const p of paths) {
    h.update(p.replace(/\\/g, '/'));
    h.update('\0');
    h.update(readFileSync(join(root, p)));
    h.update('\0');
  }
  const full = h.digest('hex');
  return { full, short: full.slice(0, 12), files: paths.length, junkSkipped: skipped };
}

// 证据文件标准封套字段
export function evidenceEnvelope(command) {
  const bh = computeBuildHash();
  return {
    buildHash: bh.full,
    buildHashShort: bh.short,
    timestamp: new Date().toISOString(),
    command,
    toolVersion: TOOL_VERSION,
  };
}
