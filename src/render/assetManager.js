// ============================================================
// WN.R.assets — Hero Asset 管理器（GLB 加载 / fallback / 缓存）
// R10: 从 procedural primitive 切换到外部 production asset
// ============================================================
(function () {
  'use strict';
  const WN = globalThis.WN = globalThis.WN || {};
  if (!WN.R.glb) return; // glb.js 未加载

  const MANIFEST = {
    weapon:      { url: 'assets/models/weapon/wn-hero-rifle.glb', loaded: false, model: null },
    enemy:       { url: 'assets/models/enemy/rigged/wn-soldier.glb', loaded: false, model: null },
    weaponSniper:  { url: 'assets/models/weapon/wn-sniper.glb', loaded: false, model: null },
    weaponShotgun: { url: 'assets/models/weapon/wn-shotgun.glb', loaded: false, model: null },
    enemyDrone:  { url: 'assets/models/enemy/rigged/wn-drone.glb', loaded: false, model: null },
    enemyMech:   { url: 'assets/models/enemy/rigged/wn-mech.glb', loaded: false, model: null },
    enemyHound:  { url: 'assets/models/enemy/rigged/wn-hound.glb', loaded: false, model: null },
    entrance:    { url: 'assets/models/k7/wn-k7-entrance.glb', loaded: false, model: null },
    coolingUnit: { url: 'assets/models/k7/wn-cooling-unit.glb', loaded: false, model: null },
    controlConsole: { url: 'assets/models/k7/wn-control-console.glb', loaded: false, model: null },
    // R14.3：双手模型拆分（blender-arms-split.py）——左右臂独立挂载才能各自包握
    powercore:   { url: 'assets/models/powercore/wn-power-core.glb', loaded: false, model: null },
  };

  // R11 P1 修复：全局单例 preload promise——此前 weaponsView/enemiesView/structuresView
  // 各自调用 loadAll() 会导致同批 GLB 重复 fetch（实测每 GLB 多次网络请求）
  let loadPromise = null;
  function loadAll() {
    if (loadPromise) return loadPromise;
    const promises = [];
    for (const [key, entry] of Object.entries(MANIFEST)) {
      entry.status = entry.loaded ? 'loaded' : 'loading';
      promises.push(
        WN.R.glb.loadURL(entry.url)
          .then(model => { entry.model = model; entry.loaded = true; entry.status = 'loaded'; })
          .catch(err => { entry.error = String(err).slice(0, 120); entry.loaded = false; entry.status = 'failed'; })
      );
    }
    loadPromise = Promise.all(promises);
    return loadPromise;
  }
  // R11 P1：failed 资产可显式重试（清单例后重载）
  function retry(key) {
    const entry = MANIFEST[key];
    if (!entry || entry.status !== 'failed') return loadAll();
    loadPromise = null;
    entry.status = 'loading';
    return loadAll();
  }

  // 获取模型副本（每个使用者需要独立实例）
  function get(key) {
    const e = MANIFEST[key];
    if (!e || !e.loaded || !e.model) return null;
    return e.model; // GLB loader 返回新 Group，可共享（只读）
  }
  function isLoaded(key) { return MANIFEST[key]?.loaded ?? false; }
  function status() {
    return Object.fromEntries(Object.entries(MANIFEST).map(([k, e]) => [k, e.loaded ? 'PASS' : `FAIL: ${e.error ?? 'not loaded'}`]));
  }

  WN.R.assets = { loadAll, get, isLoaded, status, retry };
})();
