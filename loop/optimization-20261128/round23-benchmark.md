# Round23 native benchmark receipt — END / SOURCEOPEN

Source6e09011. Sole GPU serial window13:43–13:55, native2560x1440 DPR1 high MSAA4 SMAA shadows2048 density1 view1 Vulkan RTX5060Ti. Default runtime work/audio retained. All own browser/Vite processes closed. Original project untouched. Target240FPS/no-stutter NOT met.

## Candidate gates
- Sky: strict first/hot/restored/originalRepeat HDR16/depthbits/preSMAA/LDR all exact, but masked draw count0. Guard failed scene-safety730. This is NOT accepted candidate parity; no sky clean A/B. Raw round23-sky-strict/report.json retained. After-timing hazard census round23-sky-hazards.json identifies modcar:flakes opaque custom-blend5 depthWrite=true. Terrain canonical batches also listed by generic callback scanner, not inferred unsafe. Root has staged next fix, none applied during measurement.
- Ring earlyexit: strict5cases current/day-side/night-side/movingdoors/settleddoors all exact across first/hot/originalRepeat/restored HDR/depth/preSMAA/LDR. Actual shader-material draw counts20 then16 in every capture.
- Ring clean pair INVALID for adoption: ring0 measured111.568FPS, ring1 110.164FPS, but parts of run had dt0/menu pause (root found simulation13.648s in20.006s control). These cannot show speed benefit. Both raw reports retained. Do not promote.
- Harness now foregrounds before measuredphase, dismisses already-open menu with normal Escape, records menuOpen/visibility/hasFocus perframe, verifies simulation ratio. Profiles/censuses/lastinput pass this valid-live receipt. No forcedticks or simulation shortcuts.

## Independent cold program inventory
round23-cold-programs diagnostic, first realframe CPU288.3ms, programs202->208, readyfalse, warmup geometry detached, worldPending0. Expanded RGB/RGBA warmup has not eliminated startup stalls. Six new firstframe program owners205–210 are all offscreen: unnamed mesh, merged:shadow-hull, proving:cones, KNUCKLE_hub_FR, garage:trees:broadleaf2, world:flora-ground. See round23-cold-owners.json with shader hashes/target sizes/coloritemSize. Programs211–213 first appear frames8/11/14, outside bounded6frame ownercapture. Fresh pre-navigation CPU profile and programkeys retained. No warmup optout exists, so not matched candidate0/1.

## Clean input-only runs
No held/pixel/cache/thumb/save parity captures and no timeline during16-input workflow. First attempt fails after9 receipts while highvertex placement; waitForFunction timeout, later __rt.game missing, failureState pointerlock false; cause unproven. Preserved report/failure/audit, no blanket pass. Repeat mug gap10.7ms in completed segment.
Retry round23b-plain-inputs PASSES all16 trusted-input workflows and conservation. Simulation ratio1.0096, menu/hidden/unfocused frames0 in measured livephase. Repeat mug placement gap8.6ms CPU7.7ms, worst action repeat camera pickup gap18.2ms CPU16.2ms. Others <=11.4ms gap. No recurring61.6ms mug tail, so targeted timeline not launched. No operationLongTask; setupfixtures170ms and coldLongTasks remain explicitly excluded from gameplay capacity, not hidden. This is not universal interaction/no-stutter acceptance.

## Road CPU profile
Diagnostic only,20.058s live, simulation20.072s ratio1.0007, no menu/hidden/unfocused frames. CPU p9911.6ms max23.8ms, only1/2721frames>16.667ms (not previous147). Gap p9912.4ms max30.3ms. Profiler-instrumented135.607FPS is not clean capacity. Clock Performance Timestamp/NavigationStart aligns to performance.now bracket.
Sampled self time in actual driveframe intervals: updateMatrixWorld1557.5ms, projectObject1230.6ms, uniformCache1168.4ms, uniform upload794.0ms, setProgram668.6ms, multiplyMatrices472.8ms, bindVertexArray465.9ms; program/unattributed1281.9ms. One23.8ms longframe dominated clone/prepared/mergeGeometries/bounds/scene-update samples; no basis to claim persistentGLdriverstalls. Full aligned top20frames and ranks in round23-summary.json profileSummary.

## Sparse GPU perdraw census
Separate6s diagnostics, sky0/ring0, no CPU profiler. Road4265queryrows,garage5265, disjoint0/pending0 both. Both valid live simulation/focus. Not cleanFPS.
- Garage15sampledframes: S_bld median0.6603ms; S_floor0.5987ms; sky unnamed fragment7aa662bc0.3019ms. Per-group totals require normalization by sampledframes, not median individual draw.
- Road16sampledframes: world:road446draws total14.639ms (~0.915/sampleframe); terrain208draws13.714ms (~0.857/frame); unnamed flora fragment4d95eebf7.740ms (~0.484/frame); sky0.3605ms/draw.
- Pure read-only after-timing ground census estimates road960/1459instances could reject (283110/451962selected indices),garage1511/2176 (393174/584004indices). NOT production-certified, provenProductionRejects0; only prioritization evidence.
- Full material/object/source hashes, rows and census: round23-draw-summary.json and individualreports.

## Harness changes
perf_variant_parity adds sky/ring same-state oracles/positivecoverage and fallbackpaths; cleanup restores walker. perf_native adds bounded all-interaction or phase timeline gpu/viz/cc capture; perframe livevalidity; roadprofile clockbracket; optional read-only skyhazard/groundcensus. perf_cold_profile attributes firstactual program draws with bounded512entries/6frames. Node syntax checks pass. No production changes by benchmark agent.

Next useful work: preserve skyguard and resolve empty-particle rejection; cold shadowprogram readiness; matrix/projectObject/uniform submission; road+terrain mainfragment costs. Repeat ring0/1 with valid-live contract before any adoption.
