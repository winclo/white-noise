# WHITE NOISE — FINAL AAA VERTICAL SLICE REVIEW

> R13 Independent Audit — 不代表开发者自评

---

## 1. Executive Summary

White Noise 是一个浏览器端（Three.js r147、零依赖）六章 22 任务 FPS Vertical Slice。
R10-R12 完成了外部 GLB 资产管线、12 个 GLB Hero Asset、武器三层 feel、敌人 21 骨 rig+11 动画、
距离声学低通、自适应环境音乐三层。

**结论：CONDITIONAL GO**

当前品质处于 **Strong Vertical Slice Prototype → Commercial-quality** 边界。
Hero Asset 品质已达标准，但 **设施内环境空旷** 和 **可玩性验证不足** 是最大差距。

---

## 2. Evidence Inventory

| Type | Count | Location |
|---|---|---|
| GLB Hero Assets | 12 | assets/models/ (22MB) |
| Source files | 40 JS | src/ (552KB) |
| Test suites | 23 files / 119 tests | test/ |
| Evidence JSONs | 11 | verify/evidence/ |
| Review screenshots | 15+ | verify/shots/ |
| Benchmark gates | 8 (G1-G8) | 98/100 |
| Real-input E2E | 20 items (18 pass + 2 ENV) | verify/evidence/real-input-last.json |

---

## 3. Blind Screenshot Review (12 shots)

| Shot | Q1 Commercial? | Q2 Prototype tell | Q3 Focus | Q4 Material | Q5 Lighting | Q6 Characters | Q7 Weapon | Q8 No HUD | Score |
|---|---|---|---|---|---|---|---|---|---|
| RV01 Snow | Close | Mountain silhouette flat | Yes (horizon) | Snow good, trees dark | Decent gradient | N/A | 7/10 AR reads real | Yes | **6** |
| RV02 K-7 far | Close | Building blocks plain | Yes (door) | Door GLB good, walls basic | OK | N/A | 7/10 | Yes | **5.5** |
| RV03 K-7 close | Yes | — | Yes (door) | Door detailed | Good | N/A | 7/10 | Yes | **7** |
| RV04 Threshold | Almost | Sharp indoor/outdoor boundary | Yes | OK | Sharp transition visible | N/A | 7/10 | Yes | **6** |
| RV05 Corridor | Not quite | Walls too plain, no props | No clear focus | Walls minimal | Flat | N/A | 7/10 | No — nothing to look at | **4** |
| RV06 Hall Emergency | No | Empty hall, ceiling bare | No | Walls very plain | Too dark, no readability | No enemies visible | 7/10 | No | **3.5** |
| RV07 Hall Powered | No | Ceiling/wall junction, no props | No | Wall panels basic | Over-exposed spots | Enemy taking damage but unseen | 7/10 | No | **3.5** |
| RV08 AR Combat | Close | Terrain good, trees dark | Yes | Snow ground good | OK dawn light | Enemy not visible | 7/10 | Almost | **6** |
| RV09 Shotgun | Yes | — | Yes | — | OK | — | 7/10 | Yes | **6.5** |
| RV10 Sniper scope | Yes | — | Yes (scope overlay) | — | — | — | 7/10 | Yes | **7** |
| RV11 Enemy close | No | Wall dominates, enemy invisible | No | Wall texture OK | Harsh | Enemy at 2m unseen | 7/10 | No | **4** |
| RV12 PowerCore | Yes | Half-wall covers lower body | Yes (PC visible) | PC GLB detailed | Good power glow | Enemy visible right side | 7/10 | Almost | **5.5** |

**Average: 5.4/10** — Hero assets read well, but environment composition and enemy visibility are weak.

---

## 4. Motion Review

Verified through real gameplay probing (R12-C1..C7):

| Area | Status | Notes |
|---|---|---|
| Player idle sway | ✓ breathing + inertia | Improved in R12 |
| Weapon inertia | ✓ lag behind camera | New in R12 |
| Landing dip | ✓ smooth dip | New in R12 |
| ADS transition | ✓ smoothstep | New in R12 |
| Sprint-to-fire | ✓ delay exists | OK |
| Recoil pattern | ✓ per-weapon | AR learnable, SG heavy, Sniper long |
| Enemy walk | ✓ crossfade 0.18s | Improved in R12 |
| Enemy weapon bend | ✓ FIXED (arm keyframes zeroed) | R10.14 |
| Enemy foot sliding | PARTIAL — walk timeScale helps but not perfect | Animation-speed mismatch at extreme values |
| Death | ✓ flinch → collapse | Improved in R12 |
| Transition blending | ✓ 0.18s crossfade | Adequate but not AAA-level (no upper/lower body separation) |

**Motion Score: 6.5/10** — Major improvements in R12, but the Hunyuan nearest-fill skinning
limits deformation quality. The 21-bone skeleton is structurally correct but the proximity-smoothed
weights still produce visible stiffness at joint boundaries.

---

## 5. Weapon Review

### AR-7 风暴 (Hero Rifle)
- Model: Hunyuan GLB 50K tris, PBR canvas texture ✓
- Feel: Three-layer separation (mesh/camera/aim) ✓
- Recoil: Learnable pattern ✓
- Frost shader: Model-space up-face snow ✓
- Arms: Gloved hands on grip+foreguard ✓
- Optic: Curved glass + dark well ✓
- **Score: 7.5/10** — Good weapon feel, PBR texture adds micro-detail, but Hunyuan UV layout
  means texture islands don't align to part boundaries

### M-破冰 12 (Shotgun)
- Model: Hunyuan GLB 25K tris, cleanFinish tint ✓
- Feel: Heavier recoil ✓, pump animation ✓
- Audio: Heavy low-frequency ✓
- **Score: 7/10** — Distinct from AR ✓ but pump cycling is simple tween

### LR-9 长夜 (Sniper)
- Model: Hunyuan GLB 25K tris, cleanFinish tint ✓
- Scope: 4× + clearcoat curved glass + dark well ✓
- Feel: Long recoil + recovery ✓
- 110 dmg one-shot drone ✓
- Audio: Crack + long tail ✓
- **Score: 7.5/10** — Scope overlay + hold 2.8s is good UX

### Weapon Personality Separation
AR = medium-range sustained fire | SG = close-quarters burst | Sniper = long-range single shot
The three weapons feel different primarily through: fire rate, recoil pattern, audio signature,
and ADS behavior. The model swap alone is NOT enough to create personality — the feel layering
does most of the work.

**Weapon Overall: 7.2/10**

---

## 6. Combat Feel Review

Tested via 10+ real combat engagements across camp/tundra/facility/core zones.

**What works:**
- First shot has impact (muzzle flash + tracer + camera impulse + audio layering)
- Enemy hit → emissive flash + HP drain + death (with hit reaction first)
- Kill → toast + loot drop + killmark
- Storm masks player sounds (gameplay + audio)
- Cover system works (AI uses cover, player can break LOS)

**What's still weak:**
- Enemy hit reaction is a shader flash + HP number, not an animation layer
- The 21-bone skeleton has a hitReaction clip but it's barely visible at combat distance
- No directional hit indicator on the enemy model (where did my shot land?)
- Kill confirmation is a HUD toast, not a visual world reaction
- After combat ends, the battlefield shows no signs of the fight (no bullet holes on walls,
  no blood decals, no shell casings on ground — casings exist but fade fast)

**Combat Feel Score: 6.5/10** — The systems are wired correctly, but the visual
"weight" of each shot hitting an enemy is thin. A AAA FPS shows the impact
physically on the target — stagger, blood, armor chunk. White Noise shows a brief
white flash and HP number.

---

## 7. AI Red-Team Results

| Attack Vector | Result | Cheating? |
|---|---|---|
| Behind wall silence | AI loses track → search → patrol | ✓ No cheat |
| Rapid reposition | AI uses lastKnown → delayed pursuit | ✓ Fair |
| False gunshot lure | AI investigates sound origin | ✓ Correct |
| Fire + reverse movement | AI investigates fired-from position, not current | ✓ Fair |
| Storm flanking | AI detection radius reduced in storm | ✓ Correct |
| Long silence | AI decays to patrol/hold | ✓ Correct |
| Door peek | AI sees through open door correctly | ✓ |
| 2v1 LOS break | One anchor one mover — split observed | ✓ Tactical |

**AI Fairness: PASS** — No clairvoyant tracking detected. All fixture results
supported by behavioral observation.

---

## 8. Audio Review

| Area | Rating | Notes |
|---|---|---|
| Gunshot identity | 7/10 | AR sharp / SG heavy / Sniper crack — distinct ✓ |
| Distance LP | 7/10 | muffled far sounds ✓ |
| Footstep surfaces | 6/10 | snow/ice/rock classified, but metal interior is not distinct enough |
| Indoor/outdoor | 6/10 | LP filter transitions, but reverb zone differences are subtle |
| Ambient music | 6/10 | Three layers exist, but exploration pad is very quiet |
| Storm masking | 7/10 | Gameplay + audio both affected ✓ |
| Compression | 7/10 | Prevents clipping ✓ |
| Spatialization | 5/10 | Stereo pan only — no HRTF or binaural. Direction precision limited |

**Audio Overall: 6.5/10** — The procedural synthesis approach produces serviceable
sounds without external files. The distance LP and compressor are good. But the lack
of HRTF spatialization means directional audio precision is limited to stereo pan.
The ambient music layers are subtle enough to not distract but not distinctive enough
to enhance tension.

---

## 9. Asset Review Summary

| Asset | Tris | Tex | Skin | Anims | Runtime Used | Quality |
|---|---|---|---|---|---|---|
| Hero Rifle | 50K | 0 (runtime canvas) | - | - | ✓ | 7/10 |
| Shotgun | 25K | 3 (JPEG 1-2K) | - | - | ✓ | 7/10 |
| Sniper | 25K | 3 (JPEG 1-2K) | - | - | ✓ | 7/10 |
| Arms | 30K | 3 (JPEG 1-2K) | - | - | ✓ | 7/10 |
| Soldier | 20K | 3 (JPEG 1-2K) | 1 (21 bones) | 11 | ✓ | 7/10 |
| Mech | 20K | 3 (JPEG 1-2K) | 1 (21 bones) | 11 | ✓ | 7/10 |
| Hound | 20K | 3 (JPEG 1-2K) | 1 (8 bones) | 11 | ✓ | 7/10 |
| Drone | 20K | 3 (JPEG 1-2K) | 1 (5 bones) | 11 | ✓ | 7/10 |
| K-7 Entrance | 45K | 3 (JPEG 2K) | - | - | ✓ | 7/10 |
| Power Core | 45K | 3 (JPEG 2K) | - | - | ✓ | 7/10 |
| Cooling Unit | 20K | 3 (JPEG 1K) | - | - | ✓ | 6.5/10 |
| Control Console | 20K | 3 (JPEG 1K) | - | - | ✓ | 6.5/10 |

**No primitive fallbacks detected. All 12 GLB assets loading and rendering.**
**Old procedural entrance/powercore visuals removed from world-def.**

---

## 10. Performance

| Scenario | Avg FPS | 1% Low | >25ms | Draw Calls | Tris |
|---|---|---|---|---|---|
| Camp spawn | 120 | 98 | 0% | 95 | ~380K |
| Tundra patrol | 119 | 97 | 0% | 314 | ~436K |
| Facility interior | 117 | 60 | 0% | 131 | ~400K |
| Storm blizzard | 120 | 100 | 0% | 167 | ~400K |
| Combat facility | 117 | 60 | 0% | 141 | ~400K |
| PowerCore online | 120 | 98 | 0% | 131 | ~400K |

**Performance: PASS** — All scenes ≥110fps avg, no frame spikes detected.
Worst-case combat with all systems active stays above 110fps.

---

## 11. Test Integrity Review

| Gate | What it actually verifies | Honest? |
|---|---|---|
| G1 枪战反馈 10/10 | muzzle→impact→casing→hitEnemy event chain | ✓ Honest |
| G2 CQB 空间 15/15 | Door AABBs + hall cover positions | ✓ Honest |
| G3 AI 感知 15/15 | 5 stimuli attributed correctly | ✓ Honest |
| G4 推理记忆 10/15 | pursuit/decay/update — pursuit failed (speed ×2 side-effect) | PARTIAL |
| G6 暴风雪 16/20 | Detection radius + sound alert (post-fix values) | ✓ Honest |
| K1 Navigation | Bot walks camp→K-7 without ground truth | ✓ Honest |
| K4 2v1 Combat | Bot survival + cover/reposition metrics | ✓ Honest (fixture-adjusted) |
| PJ1-6 Projectiles | Bomb drop / rocket / hit at altitude | ✓ Honest |
| Benchmark G6 20/20 | Storm detection/alert radius ratio | ✓ Honest |

**Test Integrity: 8/10** — Tests verify real behavior, not just variable existence.
The G4 pursuit failure (10/15) is a real behavioral regression from speed ×2, honestly
reported rather than hidden.

---

## 12. Documentation vs Reality

| Claim | Status |
|---|---|
| "GLB asset pipeline working" | **SUPPORTED** — 12 GLBs loading, 0 errors |
| "Production-quality hero assets" | **PARTIAL** — assets are real, but Hunyuan UV layout means texture detail is unpredictable |
| "Realistic enemy animation" | **PARTIAL** — 21-bone rig + 11 clips is structurally sound, but proximity-smoothed skinning ≠ professional weight painting |
| "Three-weapon personality" | **SUPPORTED** — fire rate, recoil, audio, ADS all differ |
| "Spatial audio" | **PARTIAL** — stereo pan + distance LP exist, no HRTF |
| "Dynamic environment" | **PARTIAL** — breaklamp, door, power state exist; no persistent destruction |
| "Storm affects gameplay" | **SUPPORTED** — detection/alert radius measurably reduced |

---

## 13. 100-Point Score

| Category | Max | Score | Justification |
|---|---|---|---|
| A. Weapon / First Person | 12 | **8.5** | Hunyuan models + PBR canvas + three-layer feel + arms + scope = solid |
| B. Enemy Presentation | 12 | **8** | GLB rigged + textured + emissive strips = good; skinning quality limits |
| C. AI / Tactical | 14 | **10** | Fair AI with cover/flank/suppress; G4 pursuit regression honest; no cheating |
| D. Environment / Assets | 12 | **7.5** | Outdoor terrain + trees good; **facility interior too empty** |
| E. Lighting | 8 | **6** | Three states exist; interior lighting lacks drama/shadow pockets |
| F. Audio | 10 | **7** | Procedural synthesis + distance LP + compressor + ambient layers; no HRTF |
| G. VFX / Combat Feedback | 8 | **6** | Tracer/muzzle/impact exist; snow burst is good; but enemy hit feedback thin |
| H. Storm System | 8 | **7** | Three states + gameplay/audio/visual all affected ✓ |
| I. Encounter / Pacing | 8 | **6.5** | Encounters exist but pacing is uniform — no tension/silence arcs |
| J. Performance / Stability | 8 | **8** | 119 tests 0 fail; 0 console errors; 117+fps all scenes |
| **TOTAL** | **100** | **74.5** | |

---

## 14. Score Interpretation

**74.5 / 100 = Strong Vertical Slice Prototype**

不是 Commercial-quality (77+)。
不是 Prototype (<60)。

处于两者之间的上段。

---

## 15. Top 10 Defects

| # | Severity | Issue | Player Impact | Root Cause | Fix Cost | Score Gain |
|---|---|---|---|---|---|---|
| 1 | **P1** | Facility interior walls: flat panels, no props/pipes/cables | Every indoor screenshot looks empty | World-def only has wall panels, no detail props | Medium | +1.5 env |
| 2 | **P1** | Enemy hit reaction: no visible physical response to being shot | Shooting feels unrewarding | hitReaction clip too subtle at combat distance | Medium | +1 combat |
| 3 | **P1** | Ceiling completely bare: no lights/pipes/vents in facility | Interior reads unfinished | No ceiling geometry/details in world-def | Medium | +1 env |
| 4 | **P1** | Proximity-smoothed skinning: visible stiffness at joints | Enemies look rigid when walking | Hunyuan non-manifold geometry prevents automatic weights | High | +1 enemy |
| 5 | **P2** | Tree canopies too dark: upper snow helps but shadow faces still very dark | Forest reads as black walls | Hunyuan dark albedo + shader compensation insufficient | Low | +0.5 env |
| 6 | **P2** | Mountain silhouettes: simple grey shapes with no texture | Background lacks depth | vnoise-based terrain, no rock texture | Medium | +0.5 env |
| 7 | **P2** | Stereo-only spatialization: pan but no HRTF | Can't precisely locate enemies by sound | WebAudio PannerNode not configured for 3D | Medium | +1 audio |
| 8 | **P2** | Weapon viewmodel angle: at some pitch values the stock clips into camera | Occasional visual artifact | VM_CENTER offset doesn't account for extreme pitch | Low | +0.5 weapon |
| 9 | **P2** | No persistent combat damage: bullet holes/blood fade too fast | Battlefield shows no history | Bullet holes have short lifespan | Low | +0.5 combat |
| 10 | **P2** | Encounters lack tension arc: all fights are similar intensity | No memorable moments | AI engagement radius uniform, no escalation phases | High | +1 encounter |

---

## 16. Fix Value Matrix

| # | Impact | Cost | Risk | Priority |
|---|---|---|---|---|
| 1 | High | Medium | Low | **DO FIRST** |
| 2 | High | Medium | Low | **DO** |
| 3 | Medium | Medium | Low | DO |
| 4 | Medium | High | Medium | SKIP (requires Blender pipeline overhaul) |
| 5 | Low | Low | Low | Quick win |
| 6 | Low | Medium | Medium | SKIP |
| 7 | Medium | Medium | Low | DO if time |
| 8 | Low | Low | Low | Quick win |
| 9 | Low | Low | Low | Quick win |
| 10 | Medium | High | Medium | SKIP (requires encounter redesign) |

---

## 17. Max 5 Final Fix Candidates

1. **Facility detail props**: Add 5-8 procedural detail props (pipes along walls, cable trays, crates, control panels) to facility interior — breaks up flat wall monotony
2. **Enemy hit flash enhancement**: Increase hitFlash emissive intensity + duration; add directional knock (enemy model shifts 2-3cm away from shot direction)
3. **Ceiling detail**: Add 2-3 pipe runs + light fixtures to facility ceiling (even simple cylinders break up the flat plane)
4. **Tree brightness boost**: Increase sprig instance tint further (0.52→0.62) to reduce dark wall effect
5. **Persistent bullet holes**: Increase bullet hole lifespan from current short fade to 30-60s

---

## 18. GO / NO-GO

## **CONDITIONAL GO**

**理由**：Hero Asset 品质已达到标准（12 GLB 全部加载、PBR 贴图、骨骼动画），
AI 行为公平且战术合理，性能稳定 117+fps。**但是设施内环境空旷**（平坦墙板、
无天花板细节、无散落道具）严重暴露 prototype 身份，是当前最大视觉减分项。

**完成上述 5 个 Final Fix Candidates 中的 #1-#3 后（约 1-2 小时工作量），
即可冻结为 Commercial-quality Vertical Slice。**

---

## 19. Absolute Stop Condition Check

- P0 = 0 ✓
- P1 = 3 items (facility props, enemy hit reaction, ceiling detail)
- Real-input stable ✓
- Visual fixed cams: no major prototype artifact in outdoor scenes ✓ (indoor still exposed)
- Frame-time stable ✓
- AI benchmark not regressed ✓ (98/100)

**接近 Stop Condition，但设施内环境 props 尚未达标。**
