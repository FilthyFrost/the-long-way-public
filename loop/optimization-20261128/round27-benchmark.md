# Round27 native benchmark — complete, source OPEN

Tested frozen production3b0cbb6, independently copied project D:/tlw-240fps-20261128. All9 native runs completed without game/console errors, concurrent harness/CPU work, hidden/menu/unfocused measured frames or failed simulation-ratio validity. All owned Chrome/Vite closed; final process query finds no harness/tests. GPU idle/source OPEN. Goal remains active:240FPS/no-stutter NOT met; next iteration should use measured residual costs, not stop at this report.

Hardware: RTX5060Ti, ANGLE Vulkan1.4.341, headful normal game loop, native2560x1440DPR1/high/MSAA4/SMAA/shadow2048/density1/view1. Audio running, native simulation and saves active. No quality/UI/control/physics changes. Ordinary default sky depth mask alreadyON; all Round27 bounds/cache experiments remain opt-in. No trace launched per ALLREADY. Minimal trace configuration was fixed offline to remove toplevel; old failed256MB traces preserved.

## Exact merge bounds and gameplay gate

Query mergedirectbuffers=1&mergebounds=1&mergepreparedbounds=1. Real-input16actions PASS, including pickup/place/stack/repeat/held; held HDR/depth original parity PASS, uniform-cache original parity PASS, original PNG pixel parity PASS. Native detached-geometry oracle checks final regular bucket Box3/sphere against canonical Three recomputation with Object.is; hull native sphere checked (native hull deliberately has no boundingBox). Per-part picking boxes reconstructed from unchanged merged position ranges with native setFromBufferAttribute/union, exact too. Initial garage19mesh/13part checksPASS. Completecar after two real door remove/mount cycles42mesh/36part checksPASS. Source bounds unchanged.

These exact runtime bounds checks complement root CPU full attribute/index/box/hull original merge proof. Existing cache/held/PNG pixel references cover their own rendering branches; they are NOT independently rebuilt old-merge scene pixel proofs. No claim that screenshot parity alone certifies omitted intermediate calculations.

## Clean completecar action comparison

All arms use directbuffers1; quickperfcache0 except explicitly labeled cache arm. Both cycles contain12 total dooropen/close, detach/remount and actual coolant draw/pour actions; all12PASS in all5arms. IDs and liquid quantities conserved. No profile/census hooks in these windows. Bothbounds aftertiming exact oracle has no timed-window overhead.

PeakCPU / framegap ms for the four real part actions:

| arm | remove0 | mount0 | remove1 | mount1 |
|---|---:|---:|---:|---:|
|bounds0/prepared0 control|51.0/52.8|47.3/48.5|45.6/47.2|47.7/49.0|
|finalbounds1 only|46.5/48.3|44.0/45.2|42.9/44.4|43.1/44.3|
|preparedbounds1 only|48.2/50.1|45.7/46.9|46.6/48.2|42.8/44.0|
|both1|43.3/45.1|46.0/47.3|40.0/41.7|41.0/42.2|
|quickperfcache1, bounds0|49.6/51.5|47.8/49.1|47.8/49.8|48.5/49.6|

Combined peakCPU lower1.3–7.7ms in this paired run, but40–46ms frames remain and are nowhere near4.167ms. Single sequential arms include scheduler/JIT variance; do not infer additive independent gains or broad steadyFPS uplift. Bothbounds firstdoor18.4/19.7ms vs control19/20.1ms, repeatdoor10.8/11.9 vs11.1/12.4. Other actions remain in raw report. Affected merge reconstruction still dominates detach/remount.

## Exact panel retention cannot simply skip

Separate diagnostic installed before stockcompletecar fixture creation and captured immediate finishMerge baseline. All4 detach/remount rebuilds have125/125 effective source matrices bit-different, maxAbs3.55e-15–8.88e-15; sourcegeometry identitychanges0. All4 also have17 dirt appearancechanges and actual centre-of-gravity changes. Strict cache based on exact old source transform equality has0hits here. Tiny numeric differences must not be rounded/tolerated merely to pass. A new representation may preserve final Float32 bytes despite intermediate differences, but that requires its own actual output proof. Retention NOT integrated or accepted. See round27-panel-matrix-early.md/json and original report. Whole diagnostic timings excluded from clean conclusions.

## QuickPerf native oracle and actual use

Enabled module output and displayed compare-card data equal untouched quickPerfUncached oracle in16cases across both actual vehicle builds. Same Derived object mutated for tiny mass/fuelmass, wheelrr/grip, enginecurve, gearratio and fluidmass; each candidate firstmiss/repeathit verified; cannot-drive and caller returned-object mutation isolation verified. This oracle runs after measurement on detached actual data, does not modify live physics/builds.

Actual12worldactions counters: before0hits0misses, after0hits2misses. Existing UI card cache avoids repeated quickPerf calls in this fixture. Therefore function microbench speedup does not translate to a measured benefit here, and first-call cost remains. Keep defaultOFF pending a real repeated query workflow. No cache-based gameplay speed claim.

## Current defaults, clean20-second windows

| scene | actualFPS | CPUmean/p99/max ms | gapmean/p99/max ms | gaps>16.667ms |
|---|---:|---:|---:|---:|
|garage|143.626|6.335/8.0/9.6|6.963/8.7/10.3|0/2873|
|road|160.735|5.732/21.7/25.7|6.221/22.3/26.3|156/3214|

Garage2874rendered frames, road3215; no nonrendered frames. Simulation ratios1.00036/1.00067. These windows are current-default receipts, not comparative controlled proof of regression versus different earlier rounds. Road still has heavy tail; means do not satisfy user goal. GPU before/after2% readings are idle process-audit snapshots, NOT utilization during actualframes.

## Road census caveat

Read-only aftertiming census35associated-or-namedroad objects,412drawables,206shader materials. StrictCertifiedRoadCount0 because no independent sourcecertificate supplied, productionSafe=false. canonicalRoadCandidates also0, with ALL412objects flagged object-callback/material-callback and scene callback. This strongly suggests cross-module prototype identity mismatch (helper imports rawthree.module.js, runtime may use Viteoptimized Three) rather than all objects truly being custom. Renderer owner must audit identity using same runtime module before interpreting blocker counts. Raw state/shader metadata retained in round27-road-census.json. No roadprepass certification or renderer mutation.

## Artifacts and next work

round27-summary.json contains all nine result summaries/validity/actionpercentiles; each round27-* folder contains full report, unchanged source.diff and processreceipts. New helpers perf_merged_bounds_parity_20261128.mjs and perf_quick_perf_parity_20261128.mjs pass syntax. Native harness integrates diagnostic panelcensus, aftertimingroadcensus, exactbounds/statoracles, and actual cache counters. SourceOPEN handoff: prioritize residual vehicle merge/hull/shape reconstruction and road-tail generation work; need next rootgate before any further GPU. Original project untouched.
