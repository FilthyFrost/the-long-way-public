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

Round5 source545ffa6: full225files3149PASS4skip39.70s, TS/buildPASS. Native thumbasync1 passes7 exact PNG byte/RGBA/partial-alpha cases; support pickup60.6->7.7ms, full fall10.8ms. First mug31.2ms and engine21ms remain. Variant union pruning passes6 HDR/preSMAA/LDR/depth-bit states; garage132.904->134.981FPS and road156.430->157.962FPS (singlepairs,~1percent). Mainroadactualsubmittedtriangles reduced88,838–174,046 withsamecalls. Goalunmet.

Round6 active candidates: e3bcb4b exact atomic per-mesh merge read lease (19 focused tests), c080e40 exact meadow bare tile rejection (5 focused tests; native586240 potentiallydeadtri census), b6ab6b9 consecutive variant runs preserving original instance/draw order (18focusedtests). Alloptional/defaultOFF pendingnativegates. Thumbnail loading preparation inprogress.

Round6 completed e397072: full230files3172PASS4skip, TS/buildPASS. Garage control134.941FPS. Meadow134.689FPS, first capture HDR187channels/LDR16channels differ (hot/restored exact); keepOFF/no benefit. Consecutive runs strict3views first/hot/restored HDR/depth exact, actualmain4.388M->2.699Mtri but340->471calls and133.765FPS: keepOFF. Ordinary-surface prepass17draws/3663tri, original/cheap fragments both exact but131.740/132.026FPS: not adopted.

Merge lease16actualactions+7PNGbytes/RGBA PASS. Matchedguard total1643->310.6ms/max3.9->1.2, buildmax2.6; firstcopy snapshotmax14.4ms causes engine replacement25.1ms gap. Thumbnail preparation148models/0failures ~2.4s startup, firstmug12.3ms vs prior31.2ms (crossround comparison); not universalnostutter. New optional mergecapture lazily captures only each atomic source read, complete final source validation retained.

Round7 candidates: e40415a optionalshadowbounds1 current-frame RG32F conservative min/max intervals, original filters on uncertain/cascade-edge pixels; no reduced shadow resolution/taps. Eleven focused shader/lifecycle tests and TS pass. 0c6e009 optionalmergecapture1 (requiresleases+jobs),30focused tests/1200frame parity pass. Native visual/cost/first-action results pending; no240 claim.

Round7 final: variantmulti strict9views HDR/depth/preSMAA/LDR including roadbefore/afterdrive PASS; garage133.261->140.1645FPS, road156.796->160.940FPS. Same native main calls, 1.688M garage triangles removed. mergecapture16inputs/7PNGexact; snapshots288.1->28.1ms/max7.5->1, engineplacement8.6-8.9ms. Allactionmax14.9ms remains above240Hz4.167msbudget. Shadowbounds initialstrictFAIL (originalrepeat also drifts), other8states exact; optionalOFF.

Round8 source77efc4d+c01b9ad: full235files3202PASS4skip38.06s, TS/buildPASS. mergequiet waits only actualplacementpopanimation beforemerging (animation unchanged); native30of32cancellations proven scale-only. openingweights uses GPU-generated RG32F exactlookup ofevery1,048,576 Float32magnitude in[.9375,1), bothsigns,8MiB; originalfunction fallbackoutside. Nointerpolatedlighting/qualityreduction. Scopedrenderer/material uniformowners andcontextrestore;16focusedtestsPASS. Nativeexhaustiveweightbits+mainpixels/cost pending. Goalunmet.

Round8 final: openingweights exhaustive2,097,152 signed Float32 outputs exact,420mainmaterials/7states HDR/depth/LDR exact,7thumbnailPNG exact (thumbnail MeshToon materials are unaffected by opening shader). Clean garage139.6225->81.813FPS, -41.4percent: rejected, OFF. mergequiet16actions pass; queued85->26,canceled70->11,completed15 unchanged; snapshots29.1->9.9ms/max1.3->.9. Allsix placement scale/overshoot animations preserved, none hidden while active. Largest actual action12.7ms, goal unmet. Garage depth37draw/185229tri strictfirst1HDRchannel failure and original-repeat drift; no acceptance/timing yet.

Short cold diagnostic: instrumentation starts before navigation, unlike earlier post-ready cold statistics. Actual first frame1366.4ms under profiling;194 warmup dummy meshes LIVE during firsttwoframes, compileAsync resolves afterthem. onFirstUse/getUniforms ~727ms inclusive; cloudRT getExtension347.1ms self (may include driver synchronization, not proven intrinsic callwork). Frame11 floraCoverMask57.6ms self inside106.5ms frame. All12 frozen original-repeat captures exact, includingcacheOFF/DITHERoffdiagnostics; earlierdrift not reproduced orresolved. These are diagnostic timings, not cleancapacity.

Round9 candidates cdb4421+58ebbcc+c6449e0: optionalpatternliteral guardedMATTEconstant assignment in siblingmainprogram(originalsceneidentity retained),14focusedPASS; optionalvariantmultiground extendsorderedmulti to3-variantgroundpacks,21focusedPASS; optionalwarmisolate detachedshadercompilation and startupclock negativeinitialdt clamp,4focusedPASS. All defaultOFF, no native gain claims. Combined fullsuiteTSbuild inprogress.
Round9 combined gate PASS:237files3222passed4skipped,38.08s,TypeScript/buildclean. Sourcefrozen fornativeRound9; solebenchmarkGPUowner, CPUidle.

Round9 final7a88561: ground multi strict3views eachgarage/road exact; actual346136garage triangles removed/callsunchanged. Matched20s garage138.6062->140.7570,road160.7066->163.1266 (~1.5percent),groundnoextra coldprograms. Pattern firstHOT5HDRdiff retained, repeatall5states+8visiblewitnesses exactbut10s137.9248 vscontrol138.6062 nogain,52extraprograms and~679ms worsefirstframe: keepOFF. Cheapdepth37calls185229tri strict5states includingmovingdoorsPASS;10s150.9608FPS vs20s138.6062 promisingbutunmatcheddurations/diagnosticimplementation.

Round9 truecoldprofile warmisolate0/1 firstCPU1330.5/1241.1ms,live194->0 allframes; startupclock1 bothdt0. FirstEXT_texture_filter_anisotropic nativequery362-369ms stillpresent. Programfirstuse/floramask remainmajorstalls. Instrumentedcausaldiagnostics notcleancapacity.

Round10 sourceOPEN: productionguardeddepthprepass implementation(renderer);43d9822 optionalcloudprepare/floraprepare loadingexactexistingresources(82focusedPASS/TS); rootprogramready optionalinitialscene+syntheticprogram readiness/introspection beforeplay,9focusedPASS/TS+readonlyreview. No simulationadvance orqualityreduction; nativeacceptancepending. StageBrecipeconstants deferredpendingcausalshadercost evidence.
Round10 941277c productiondepth+43d9822resources+ea172ddprogramready combinedgatePASS:240files3257tests4skip37.43s TS/buildPASS. SourcefrozensolebenchmarkGPU. depthprepass/cars preserveoriginalMSAA/vertex/index/mainorder, runtimeclosedcertificates; exactnativecostandfirstusepending.

Round11 source c7513b1 / f8a8298: fixed the precipitation vertex uniform declarations, kept the reversible depth controller available for parity, and added room-scoped depth processing plus detached loading preparation. The full CPU gate is 242 test files, 3260 passed, 4 skipped; TypeScript and build pass.

Round11w strict native result: garage 151.2554 → 151.8537 FPS (+0.40%) and road 159.5003 → 162.9970 FPS (+2.19%) with the room-scoped candidate. HDR, depth, pre-SMAA and LDR, including original-repeat comparisons, passed exactly. Outside the active room the prepass is skipped, so the road result returns to its baseline. Earlier same-source depthroom probes measured garage around 153.46 FPS and road 163.07 FPS; the spread is run-to-run GPU variance, not a 240 FPS result.

Round 12–16 startup and interaction work: frame-finish and exact-depth programs are prepared behind the loading card; merged-car attribute variants are included in the detached warm-up; normal play now enables startup readiness by default with `programready=0` as a diagnostic control. Thumbnail drawing is deferred to idle time, preserving the exact scene/material/camera and PNG output. The cold first-frame CPU fell from about 1,199–1,275 ms to 378–382 ms, and the strict HDR/depth/pre-SMAA/LDR/original-repeat checks passed. The 16-input interaction run passed, with a worst observed gap of 11.5 ms; the thumbnail scheduling change had no meaningful steady-state gain.

Round 18 made the previously validated room-scoped exact depth prepass the default (`depthprepass=0` remains a control). At 2560×1440/high/Vulkan, the clean garage comparison measured 153.670 FPS with the default pass versus 140.495 FPS with it disabled (+9.38% in this matched run); the road was 162.985 versus 162.947 FPS because the room scope skips the pass outside the room. The garage run used 37 exact depth calls and 185,229 triangles, with no runtime errors.

Round 17's indoor garage shader specialization was rejected and removed: the clean pair was 153.52 versus 153.33 FPS, with no meaningful gain and no basis to widen the visual-parity claim.

Round 19's static garage mesh merge prototype was also rejected: the clean pair was 153.14 versus 153.17 FPS, so reducing the static draw list did not improve this GPU-bound scene. The prototype was removed.

The native ceiling remains unmet: the matched high-quality runs are still GPU-bound around 6–6.5 ms per frame in the garage/road fixtures, below 240 FPS (4.167 ms). Real interaction runs still contain operation-specific gaps above the 4.167 ms budget. No universal no-stutter or 240 FPS acceptance claim is made.

Round 20 enabled the already parity-validated ordered multi-draw paths for tree and ground variant packs by default (`variantmulti=0&variantmultiground=0` remain diagnostic controls). Under the same 2560×1440/high/MSAA4+SMAA/Vulkan contract, garage throughput was 131.639 → 134.750 FPS (+2.36%) and road throughput was 142.492 → 147.034 FPS (+3.19%). The candidate runs completed without harness errors; the strict original-pixel gate for this implementation remains in force. Road CPU p99 was 21.3 ms with a 69.4 ms maximum gap, so the 240 FPS and universal no-stutter goals remain unmet.

Current validated source is `d0f84fa`. The independent copy's CPU gate is 242 test files, 3260 passed and 4 skipped; TypeScript is clean. The original `D:/tlw-v3` worktree remains untouched at `92b3f823`.

Round 21 tested the opt-in terrain index cache order (complete 8×8 grid quad reordering only). It was slightly slower in matched native runs: garage 136.153 → 135.988 FPS (−0.12%), road 147.602 → 147.185 FPS (−0.28%); it remains disabled by default.
Round22 native plain-source0df5c67: high1440p unchanged, garage131.951->149.324FPS, road136.171->160.867FPS after previously validated options became defaults. GPU measured main med4.175/4.366ms;16inputs plus cache7/PNG7/save/held parity pass but repeat mug placement61.6ms gap remains (game-frame CPU8.9ms max). No240/no-stutter acceptance. round22-benchmark.md contains evidence.

Round23 active:4eec540 adds exact RGB/RGBA loading contracts (5focusedPASS,TS);7e49f9e skips layout reads only when both item cards are hidden, keeping reopening measurement and all appearance unchanged. Sky currentframe exact-depth mask remains opt-in pending strict parity/native gain. Original D:/tlw-v3 untouched.

Round24 source577e07c native: sky strict original/first/hot/restored HDR16/depth/preSMAA/LDR identical with actual mask activation; activeflakes/placementghost fallback tested. Clean20s garage controls152.818/153.742FPS, sky159.939FPS (+4.34% vscontrolmean153.280), ring155.880FPS (+1.70%). All live simulation/focus valid. Root83cbf75 enables sky bydefault with skydepthmask=0 control; ring remainsOFF pending broader benefit confirmation. Clean16inputsPASS maxgap11.6ms. Nonmain preparation removes6firstframe newprograms (208->208 vs202->208) but diagnosticfirst217ms vs223.9ms; partial onlyplayercustomshadow overridecontracts, staysOFF. Worldoperationfixtures failedbeforeactions because starter sedan lacksdoor/radiator; noexpandedcoverageclaim. Round25 active opt-in dryroaduniformzero and exactuniformbit8comparison; targeted tests and originalsource/arrayoracles pendingnativeacceptance. No240/no-stutterclaim.
