# WHITE NOISE (白噪禁区)

**A zero-dependency, continuous-world Arctic tactical FPS in the browser — built around a headless deterministic simulation core, zero-cheat AI perception, and automated Chrome CDP verification.**

![White Noise Camp Overview](verify/smoke/shots/01-camp.png)

> Cut off inside a storm-locked high-latitude exclusion zone, you search for the missing 9th Squad, restore the Sentinel radar array and K-7 power grid, and navigate shifting blizzards across a persistent open world. Everything you change stays changed.

---

## Why This Project Exists (Architecture Highlights)

`WHITE NOISE` was engineered from day one to treat a 3D browser FPS like a verifiable systems project rather than an untestable canvas prototype:

- **Zero npm dependencies & zero build step**: Vendored Three.js, native ES Modules, and Node's built-in test runner (`node --test`). Clone and run directly with `npm run dev`.
- **Headless Deterministic Core (`src/core/`)**: All 25 simulation modules (ballistics, raycast occlusion, cover, navigation, AI state machines, weather, 6-chapter campaign logic, and save migration) contain **zero DOM or Three.js imports**. The entire game runs headlessly in Node `vm` with seeded deterministic replay.
- **Three Non-Negotiable Simulation Invariants**:
  1. **Zero-Cheat AI Perception** — Enemies acquire the player strictly through line-of-sight rays and acoustic events, never by reading player coordinates.
  2. **Single-Source Occlusion** — AI vision, bullet ballistics, grenade blast checks, and navigation query the exact same collision geometry.
  3. **Mission–World Consistency** — Every quest predicate is derived directly from authoritative world state rather than parallel script flags.
- **Real-Browser Automated QA (`tools/` + `test/`)**: 30 Node test suites (unit, combat, AI, stealth, save/reload, full 6-chapter campaign traversal, and player-equivalent bot playtesting) paired with Chrome DevTools Protocol (CDP) real-input verification, first-person viewmodel framing audits, and performance gates.
- **Procedural Blender Asset Pipeline (`assets/models/`)**: Authored Python scripts generate rigged GLB assets—4 enemy archetypes (soldier, mech, hound, drone), 3 firearms, K-7 facility structures, and a 16-joint first-person winter glove rig (`winter-glove.glb`).

<p align="center">
  <img src="verify/smoke/shots/06-blizzard.png" width="49%" alt="Arctic Blizzard Gameplay" />
  <img src="verify/r26-baseline/ar.png" width="49%" alt="First-Person Rifle Viewmodel" />
</p>

---

## Quick Start

Requires **Node.js 20+** and a modern Chromium/Chrome-based browser (WebGL2 + Pointer Lock + Web Audio).

```bash
git clone https://github.com/winclo/white-noise.git
cd white-noise
npm run dev
```

Open **`http://localhost:8812`** (served with `Cache-Control: no-store`) and click to lock pointer & initialize audio.

---

## Verification & Automated Testing

No test frameworks or Playwright binaries required for headless runs; Chrome CDP suites connect directly to a local Chrome instance while `npm run dev` is running.

```bash
npm test                # Quick headless regression: core, AI, saves, missions & combat
npm run test:campaign   # 6-chapter route audit, 30 missions, collision walking & save migration
npm run test:long       # Long-horizon mission chains & player-equivalent bot playthrough
npm run test:all        # Full test suite + build-fingerprint evidence
npm run accept          # Chrome CDP smoke test: assets, FX, input, saves & console errors (requires dev server)
npm run realinput       # Chrome CDP real-input playback verification
npm run accept:hands    # First-person viewmodel & hand framing acceptance check
npm run perf            # Frame-time & rendering performance gate
```

---

## Controls

| Input | Action |
|---|---|
| `W A S D` / `Shift` / `C` / `Space` | Move / Sprint / Crouch / Jump |
| `Mouse` / `LMB` / `RMB` | Look / Fire / Aim Down Sights |
| `RMB` tap or `Q` (Sniper) | Toggle scope zoom (stays zoomed across shots—trackpad friendly) |
| `Ctrl` + Forward | Outdoor sled glide |
| `R` / `1` `2` `3` / `F` / `H` / `G` | Reload / Switch Weapons / Flashlight / Medkit / Grenade |
| `E` | Interact (doors, consoles, breakers, intel, beacons, radio, supplies) |
| `J` or `M` / `F5` / `F3` | Campaign Map & Journal / Quick Save / Performance HUD |

---

## Six-Chapter Continuous-World Campaign

The campaign spans **6 chapters, 30 sequential missions, 87 objective steps, and 21 interconnected zones** across one unbroken map:

| Chapter | Route | Focus |
|---|---|---|
| **1 · Lost Supply Line** | Camp → Convoy → Frozen Crossing → West Woods → Ranger Post | Onboarding, first contact, investigation & storm shelter |
| **2 · Eye of the Sentinel** | Sawmill → Weather Station → Radar Array → Rail Depot | Perimeter breach, area defense & restoring forecasts |
| **3 · False Homing** | Derailment Yard → Crash Site → Comm Tower → Glacier Lab → East Ridge | Search & rescue, extraction signal & exposing the mimic |
| **4 · The Mimic** | Listening Post → K-7 Quarters → Substation → K-7 Main | Optional stealth route, testimonies & indoor CQB |
| **5 · Deep Bore** | Service Road → Drill Site → Quarry Yard → Cooling Pumps → Feedback Station | Core sampling & severing three power conduits |
| **6 · Final Silence** | Central Array → Dual Airlock → Isolation Ring → Power Core → West Bunker | Decryption, final holdout, shutdown & extraction |

- **Stealth vs. Loud Branching (Ch. 4)**: Holding fire, killing your flashlight, and walking past patrols avoids reinforcement waves; going loud remains completable through combat.
- **Persistent World State**: Authoritative state (RNG seed, clock, weather, missions, restored facilities, zone control, enemy snapshots, fog-of-war) serializes cleanly to JSON in `localStorage` with automatic checkpoints and forward-compatible legacy save migration (`campaign.legacySave`).

---

## Repository Structure

```text
white-noise/
├── index.html          # Game entry shell & HUD styles
├── src/
│   ├── main.js         # Runtime bootstrap, input binding & save loop
│   ├── core/           # 25 headless deterministic simulation modules (zero DOM/Three)
│   └── render/         # Three.js renderer, GLB loader, viewmodels, post-FX & Web Audio synth
├── assets/
│   ├── models/         # Authored Blender Python scripts & exported GLB rigs (enemies, weapons, K-7, hands)
│   └── textures/       # Foliage cards & material assets
├── art/                # Concept art & visual direction sheets
├── test/               # 30 headless Node test suites (AI, ballistics, cover, campaign, bot, regressions)
├── tools/              # Zero-dep dev server, Chrome CDP acceptance harnesses & perf benchmarks
└── verify/             # HTML visual review galleries, smoke shots & build-fingerprint evidence
```

---

## Project Status

`WHITE NOISE` is an active playable prototype built through iterative engineering and art-review rounds (through R32). Automated checks labeled `AAA Gate` validate functional, geometric, and framing invariants—they are engineering regression gates, not a claim of commercial AAA art polish.

---

## License

[MIT](LICENSE)
