// A game's own frame rate must never lower its performance requirement.
export function assessPerfSample(sample, { combat = false, blank = null } = {}) {
  const targetFps = combat ? 105 : 110, spikeLimit = combat ? 1 : .5;
  const valid = sample?.valid === true && sample.hist?.n >= 50
    && Number.isFinite(sample.avgFps) && sample.avgFps > 0
    && Number.isFinite(sample.over25Pct) && sample.over25Pct >= 0;
  // A stable, genuinely blank 60 Hz page can establish a display limit.
  // It makes an unattainable FPS target BLOCKED, never PASS. Product spikes
  // alone cannot establish outside contention or waive failed gates.
  const displayLimited = blank?.url === 'about:blank' && blank.visibility === 'visible'
    && blank.n >= 50 && blank.stable60Pct >= 95 && blank.over25Pct <= .5
    && blank.avgFps >= 55 && blank.avgFps <= 65;
  const avgPass = valid && sample.avgFps >= targetFps;
  const avgBlocked = valid && !avgPass && displayLimited && sample.avgFps >= blank.avgFps * .9;
  return {
    scene_valid: valid ? 'PASS' : 'FAIL',
    [`avgFps_ge${targetFps}`]: avgPass ? 'PASS' : avgBlocked ? 'BLOCKED' : 'FAIL',
    [`over25_le_${combat ? '1' : '0p5'}pct`]: valid && sample.over25Pct <= spikeLimit ? 'PASS' : 'FAIL',
  };
}
