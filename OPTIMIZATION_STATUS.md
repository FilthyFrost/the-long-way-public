# Performance optimization status — 2026-11-28

Active independent copy: D:/tlw-240fps-20261128. Original D:/tlw-v3 remains read-only. Goal unmet.

Baseline: RTX5060Ti / ANGLE Vulkan, headed Chrome, 2560x1440 DPR1, high, MSAA4+SMAA, shadows2048, density1/view1. Actual rendered throughput differs from the120Hz display refresh.

Garage20s:121.764FPS, CPU p99/max24.4/26.1ms, max gap26.5ms, cold gap123.5ms. Road20s:142.869FPS, CPU p99/max25.4/69.6ms, max gap70ms, cold gap82.8ms. Five live road thumbnail captures cost40.6–49.6ms.

First round:5536d14 exact site-distance guard and optional flushsubmit;4f23d9f optional conservative outline sampling bounds;4970b59 whole-canvas snapshot and worker JPEG encoding. Optional render flags default off pending native evidence.

Combined TypeScript/build pass. Full suite207 files:3054 passed,4 skipped,37.77s. All raw reports in loop/optimization-20261128/.

Round1 native: garage125.688FPS and road149.113FPS with flush enabled, versus121.610/142.151 on matched source without it. Goal unmet; road max gap73.7ms remains. Save thumbnail main-thread call0.1–1ms; original JPEG bytes and decoded pixels identical. Completed-save navigation restore passes. Outline six actual targets exact in HDR/mask/preSMAA/LDR, but merged-root bounds usually fall back fullscreen.

Profile evidence: vec3/vec4 array native uploads dominate sampled self time, with identical room/local lamp arrays uploaded roughly146 times per frame. First driving frame spends approximately35.5ms in synthetic reference loudness generation used for recorded sound gain. Both are being addressed next.

Round2 candidates:8af6869 optional uniformcache=1;0f7ad7c optional looseshapestamp=1. Seventeen focused geometry/physics tests pass, including500 frames at240Hz compared exactly to original recomputation through geometry mutations and repeated drops. Native candidate proof pending.

Pending image encoding may be cancelled by immediate navigation; saved game state remains synchronous. Completed-save restore does not prove immediate-exit thumbnail equivalence. Preserve this distinction in acceptance.

Round2 native completed: garage132.0868FPS, road156.6157FPS with flush/cache/loudness bank. Matched cache gain garage5.35%,road4.17%; no240claim. Audio references remove first-drive loudOf spike: maxCPU71.8->25.8ms, maxgap72.3->26.2ms. Initialgesture~72ms remains before PCM candidate. Actual battery outlineROI150.78 vs147.04FPS, pixels exact; setup187ms includes massive worldstreaming, not solely outlinecompile.

GPU phase evidence: garage main5.590ms, total~7.21ms; clouds.185ms. Shared car and garage material shaders dominate drawranking. Native uniform timing included GPUbackpressure: CPU cache alone cannotreach240. Real pickup/place tests pass functionally but synchronous tryMerge19-24ms and supportgap~72ms persist.

Round3 source07c4028: optional headlightzero/roomlampzero/garagesunzero exact-zero lighting branches; primitive-restart outlinecensus fallback; optional loosemergejobs async merge+inplace removal; optional foleypcmbank actualcontext PCM buffer preparation. TypeScript/buildPASS, full217files3106PASS4skip39.73s. Source frozen, solebenchmarkagent running originalshaderpixelgates+nativeAB; no gainclaims forround3untilreceipts. PCM byteidentity44.1/48/96k andcompletebank/fallback/no-livecopy10testsPASS. Merge39focusedtests include1200framestateparity; soft.5msbudget doesnotbound fullsnapshot validation.

Round4 completed (8ece0c7): 221 test files, 3128 passed / 4 skipped; TypeScript/build pass. Exact byte snapshots cut native merge guard maximum to3.2ms and snapshot maximum to5.7ms in the clean fixture. Engine PCM and prepared graph reduce audio.start to0.2ms and sounds to2ms; cold whole-frame gaps remain. All16 heavy interaction steps pass functionally, but support pickup still produces66.9ms frame gap.

Strict wear-color optimization passes13 native HDR/pre-SMAA/LDR equality states but regresses136.167->132.322FPS: staysOFF. Headlight zero-work shader fails strict pixels and staysOFF. Corrected main geometry census:4,387,835 triangles/340calls, flora57percent and meadow23percent. Private main-resolution probe was contaminated by scheduling/compilation outliers and is NOT quantitative fill-rate evidence.

Latest support-hitch attribution: cached PartThumbs.pump promise executes draw/shoot/canvas.toDataURL after the game callback. Barrel PNG self time47.135ms in control and27.258ms in candidate CPU profiles aligns with the long support frame. Exact asynchronous thumbnail rendering/encoding is now the priority; native action wrappers and pixel parity pending. Goal still unmet, no240FPS or no-stutter acceptance claim.
