// R11 P2: ASSET-REPORT.md — GLB 质量自动审计
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const MODELS = 'assets/models';
const SKIP = new Set(['blender-enemy-rig.py', 'blender-enemy.py', 'blender-weapon.py', 'blender-optimize.py']);

function parseGLB(filepath) {
  const buf = readFileSync(filepath);
  if (buf.readUInt32LE(0) !== 0x46546C67) return null;
  const jsonLen = buf.readUInt32LE(12);
  const json = JSON.parse(buf.slice(20, 20 + jsonLen).toString());
  let tris = 0, verts = 0, uv = false;
  for (const m of json.meshes ?? []) {
    for (const p of m.primitives ?? []) {
      if (p.indices !== undefined) tris += (json.accessors[p.indices]?.count ?? 0) / 3;
      else tris += (json.accessors[p.attributes?.POSITION]?.count ?? 0) / 3;
      verts += json.accessors[p.attributes?.POSITION]?.count ?? 0;
      if (p.attributes?.TEXCOORD_0 !== undefined) uv = true;
    }
  }
  const texRes = (json.images ?? []).map(im => {
    const bv = json.bufferViews?.[im.bufferView];
    return bv ? `${Math.round(bv.byteLength / 1024)}KB` : '?';
  });
  return {
    size: buf.length, tris: Math.round(tris), verts, uv,
    materials: (json.materials ?? []).map(m => m.name ?? '?'),
    textures: (json.images ?? []).length, texRes,
    skins: (json.skins ?? []).length,
    bones: json.skins?.[0]?.joints?.length ?? 0,
    animations: (json.animations ?? []).map(a => a.name ?? '?'),
    nodes: (json.nodes ?? []).length,
  };
}

const HEROES = {
  'entrance': { min: 8000, needTex: true, label: 'K-7 Entrance' },
  'powercore': { min: 8000, needTex: true, label: 'Power Core' },
  'weapon': { min: 8000, needTex: true, label: 'Hero Rifle' },
  'weaponSniper': { min: 8000, needTex: true, label: 'Sniper Rifle' },
  'weaponShotgun': { min: 8000, needTex: true, label: 'Shotgun' },
  'arms': { min: 5000, needTex: true, label: 'First-Person Arms' },
  'enemy': { min: 5000, needTex: true, label: 'Soldier', needSkin: true, needAnims: true },
  'enemyDrone': { min: 3000, needTex: true, label: 'Drone', needSkin: true, needAnims: true },
  'enemyMech': { min: 5000, needTex: true, label: 'Mech', needSkin: true, needAnims: true },
  'enemyHound': { min: 3000, needTex: true, label: 'Hound', needSkin: true, needAnims: true },
  'coolingUnit': { min: 3000, needTex: true, label: 'Cooling Unit' },
  'controlConsole': { min: 3000, needTex: true, label: 'Control Console' },
};

let md = '# ASSET-REPORT\n\n';
md += `> R11 自动生成——GLB 资产质量审计\n\n`;
md += `| Asset | File | Size | Tris | UV | Textures | Tex Res | Materials | Skins | Bones | Animations | Warnings |\n`;
md += `|---|---|---|---|---|---|---|---|---|---|---|---|\n`;

let warns = 0, fails = 0;
function walk(dir) {
  for (const f of readdirSync(dir, { withFileTypes: true })) {
    const fp = join(dir, f.name);
    if (f.isDirectory()) { walk(fp); continue; }
    if (!f.name.endsWith('.glb')) continue;
    const info = parseGLB(fp);
    if (!info) { md += `| ? | ${fp} | ? | ? | | | | | | | | PARSE FAIL |\n`; fails++; continue; }
    const rel = fp.replace(MODELS + '/', '');
    const sizeKB = Math.round(info.size / 1024);
    const texStr = info.textures > 0 ? `${info.textures} (${info.texRes.join(',')})` : 'NONE';
    const skinStr = info.skins > 0 ? `${info.skins} (${info.bones} bones)` : '-';
    const animStr = info.animations.length > 0 ? info.animations.join(',') : '-';
    // warnings
    const w = [];
    // 匹配 hero key
    let hero = null;
    for (const [hk, hv] of Object.entries(HEROES)) {
      const fn = f.name.replace('wn-', '').replace('.glb', '');
      if (fn === hk || fn === hk.replace('enemy', '').toLowerCase() || rel.includes(hk)) { hero = hv; break; }
    }
    if (hero) {
      if (info.tris < hero.min) { w.push(`WARN: tris ${info.tris} < ${hero.min}`); warns++; }
      if (hero.needTex && info.textures === 0) { w.push(`WARN: no PBR texture`); warns++; }
      if (hero.needSkin && info.skins === 0) { w.push(`FAIL: no skin`); fails++; }
      if (hero.needAnims && info.animations.length < 5) { w.push(`FAIL: <5 animations`); fails++; }
    }
    md += `| ${hero?.label ?? rel} | ${f.name} | ${sizeKB}KB | ${info.tris} | ${info.uv ? '✓' : '✗'} | ${info.textures} | ${texStr} | ${info.materials.join(',')} | ${skinStr} | ${info.animations.length} | ${w.join(' ') || '✓'} |\n`;
  }
}
walk(MODELS);
md += `\n**Warnings**: ${warns} | **Fails**: ${fails}\n\n`;
md += `---\nGenerator: tools/asset-report.mjs | 基线标准：Hero ≥ 5000 tris + PBR 贴图 + UV；敌人需 skin + ≥5 动画\n`;
writeFileSync('ASSET-REPORT.md', md);
console.log(`ASSET-REPORT.md: warns=${warns} fails=${fails}`);
