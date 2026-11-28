# Round28 postoverwrite integrated, native gate pending

Source: src/game/render/postOverwrite.ts, src/game/render/frame.ts, harness/sim/post_overwrite.test.ts. Original project untouched. Query postoverwrite=1 is default OFF. Frame.postOverwrite exposes runtime enabled and frames/skipped/fallbacks for same-material OFF/ON/OFF comparison.

Implementation is exactly scoped to Frame.pass owned non-null bloom/final targets. begin() runs immediately before bloom chain and certifies the original fullscreen geometry/matrices once per synchronous chain. Each draw preserves original renderer.render call and only suppresses autoClear in try/finally while source/material/target/callback guards remain certified. Main, held, outline, SMAA and canvas behavior unchanged. No shader arithmetic, geometry, quality, resolution, target format/samples or pass count changed.

Hardening applied from review: own-key plus value equality; reject initial nonempty defines, nondefault GLSL, enabled extensions, custom callbacks. Positive real finalMat gl_FragCoord dither test retained. Constructor trust boundary documented: four known private Frame producer shaders, not a generic GLSL coverage analyzer. Unknown/mutated state falls back; unversioned raw geometry and matrix checks happen at chain entry as documented.

## Validation

- Focused postoverwrite suite: 35 passed, including construction of actual Frame and eligibility of all four original materials without shader mutations.
- Combined postoverwrite + exact_depth_prepass + sky_depth_mask: 3 files / 105 passed.
- npx tsc --noEmit -p .: PASS after final test changes.
- Scoped git diff --check: PASS.
- GPU/native: NOT RUN by this agent. No performance or visual parity claim yet.

## Native instructions

Launch with postoverwrite=1 so frame.postOverwrite exists; toggle its enabled property between OFF/ON/OFF with exact same scene/material/uniform state. Capture controller counts outside clean timing. At five bloom levels, expect 5 down + 4 up + 1 final = 10 skipped clears per normal SMAA frame. SMAA's own edge/weight/blend clears remain original. A canvas finish (SMAA disabled) remains an automatic-clear fallback.

Require all intermediate bloom targets and HDR/depth/preSMAA/final exact comparisons, day/night/weather/held/outline/resize states, then matched clean garage/road A/B/A. No speed claim before those results; fast-clear compression may offset or reverse benefit.
