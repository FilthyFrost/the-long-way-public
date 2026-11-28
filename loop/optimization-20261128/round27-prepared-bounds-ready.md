# Prepared intermediate bounds deferral ready for root integration review

Production/carMerge.ts unchanged by this agent. Helper `deferPreparedBounds-stage.ts`; integration snippet `deferPreparedBounds-integration.patch`, opt-in `mergepreparedbounds=1`, default OFF. Root owns integration.

## What is eliminated

Current `prepared`: src.clone copies existing bounds; applyMatrix4 transforms position/normal/tangent, then recomputes boundingBox if nonnull and sphere if nonnull. `collectSteps` computes the exact per-part box again. `meshOf` computes sphere and box again (or root's optional mergedBounds exact shared-pass helper). Temporary prepared clone never renders or escapes except into these collect/material-bucket paths.

Candidate clears ONLY canonical privately owned clone bounds before unchanged applyMatrix4. This skips the intermediate box scan plus sphere extrema/radius scans. collectSteps still calls native computeBoundingBox on transformed positions exactly; meshOf still computes final authoritative sphere+box exactly. No AABB corner transform approximation. Single-piece bucket also receives final bounds before publication. Source bounds, source arrays, source geometry metadata untouched. Existing source.clone call and its native effects still happen. No other code or simulation/animation change.

## Guard/fallback

Pinned187, exact canonical BufferGeometry source and clone, native source clone/copy, native clone applyMatrix4/computeBounds, no morph attrs, canonical position Float32 storage with ordinary get/set/apply methods and nonshared clone/source storage. All clone attrs must have canonical native access/transform methods to exclude callbacks that could observe timing/state. Bounds objects canonical, matrix canonical affine bottom row and finite entries <=1e6. Preflight position values must be finite and <=1e30, guaranteeing transformed Float32 positions finite (3e36+translation well below max Float32), so skipped intermediate bounds cannot suppress native NaN diagnostics. Nonfinite/overflow/projective/custom/interleaved/morph/subclass paths fall back unchanged. No bound input is trusted as a substitute for the actual position array.

Cost includes an additional linear finite preflight, yet actual representative model benchmark below still gains. Broader trust/producer certificates could remove that scan later but are not assumed now. Intermediate boundingBox/boundingSphere are intentionally null until collector/finalization; only final and per-part outputs are claimed equal.

## Executed CPU verification

`node loop/optimization-20261128/deferPreparedBounds-test.mjs`:23 checks PASS. Extracts actual production prepared function body and substitutes only the staged deferral hook; original call remains independent of all flags. Final arrays/index/versions/metadata/bounds, native collect partbox, source immutability equal. Includes box/sphere/no-bounds/morph/subclass/interleaved/missingnormal/mirror/paint/nonpaint, custom computeSphere fallback, NaN/affine guard fallback, source bounds retained, and multi-piece mergeGeometries final result equality.

`node loop/optimization-20261128/deferPreparedBounds-glb-bench.mjs`:36 actual GLB meshes (largest12 single-material sedan/pickup/rv), all eligible, all output byte and partbox/finalbound checks PASS. GLTFLoader CPU-only, no renderer/browser/GPU. Source bounds are explicitly prepared as actual loaded/previously used parts have them; full setup cost is outside repeated action preparation timing and no claim is made for sources with null bounds (guard skips those).

Each timing pipeline: actual prepared body -> native collect computeBox -> native final computeSphere+computeBox. BOTH control and candidate use directbuffers, so reported benefit is incremental deferral only, not directbuffer gain counted twice. Six warm calls per variant; seven alternating order brackets,16 calls each per mesh. Median per mesh summed across12 meshes:

| model | control ms | candidate ms | improvement |
|---|---:|---:|---:|
| sedan | 130.9606 | 109.8024 | 16.16% |
| pickup | 104.3905 | 85.8715 | 17.74% |
| rv | 177.2042 | 137.5328 | 22.39% |

Raw brackets retained in `round27-prepared-bounds-glb.json`. This is a single-piece prepared/finalization CPU diagnostic, NOT whole-car assembly/native frame FPS. It does not include actual multi-mesh concatenation/hull/driver upload time, so those gains cannot be inferred. No game240/no-stutter claim.

## Root integration and native gate

Copy helper into src/game/render/deferPreparedBounds.ts, apply three-line hook/flag patch, add source-extraction regression tests to harness if retaining. Run TS plus focused merged bounds/carmerge/geometry allocation tests. CPU oracle currently reads staged helper; switch its source to production after integration to avoid stale staging results. Retain defaultOFF until native action and strict HDR/depth parity pass. Test independently from mergebounds1 and then the combined path, because both reduce scans at different levels; root's shared-pass final arithmetic remains unchanged.

Native completecar remove/mount2cycles default/direct1/defer1/both as feasible with actual cold inventory and final geometry/hull hashes. Require final/perpart boxes and shadow hull equality, no changed material flags, no delayed animation/pick response. This attacks the profiled assembly scans without depending on unresolved panel-retention matrix coverage.
