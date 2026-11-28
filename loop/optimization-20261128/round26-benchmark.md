# Round26 native report — END / SOURCEOPEN

Production0bad2f2. SoleGPU queue ended, allownedChrome/Viteclosed, no activeharness. NativeRTX5060Ti/Vulkan2560x1440DPR1/high/MSAA4/SMAA/shadow2048/density1/view1 unchanged. DefaultskyON, allotherexperimentsOFF unlessexplicitquery. No240FPS/universal no-stutter claim.

## Complete-car profile: measured source of ~50ms hitch
First2profileattempts failed beforeactions because newlycreatedcompletecar stillmoving; preserve round26-world-profile0 and round26b-world-profile0. Harness now waits normalphysicsspeed<=.1 in labeledsetup, neverforcesspeed/ticks. Retry round26c-world-profile0 PASSES12actions with250usCPUprofile. Clock NavigationStart matches PerformanceTimestamp bracket; actualactionframe intervals aligned. Profile/setup retained, action attribution excludes setup.

Files: world.cpuprofile; round26-part-profile-attribution.json/.txt; analyze_round26_world.py.

| action | CPUmaxms | gapmaxms | tryMerge inclusive | prepared inclusive | measureCarShape inclusive |
|---|---:|---:|---:|---:|---:|
|remove0|54.7|56.5|33.13|14.05|5.31|
|mount0|51.7|52.8|32.27|15.49|5.03|
|remove1|49.8|51.6|32.05|16.65|5.46|
|mount1|50.3|51.4|31.78|15.24|4.48|

Inclusive samples overlap and MUST NOT beadded. collectSteps17.3–18.3ms contains prepared; mergeGeometries5.3–6.0ms; finishMerge/hull~5ms. Topself includes fromBufferAttribute~10ms onfirstremove, prepared3.6ms, bounds3.3ms, clone3.2ms, mergeAttributes3.1ms, bufferData1.8ms. MergedgroupIDs6655->6721->6962->7004->7223 prove wholecar derivedmesh replaced at eachdooraction. This substantiates renderer sourceaudit; no longer onlyhypothesis. Dooropen first23.1ms profile additionally sampled HUDplace7.4ms and statsquickPerf/torqueAt; mainpriority stillrebuild.

## Clean completecar directbuffer0/1 pair
Separatefreshpages noCPUprofiler/noqueries/noparitycaptures. Both12actionsPASS, partUIDandcoolantquantity conserved. Livephase validfocus/simulation. Samecanonicalstockcarfactoryfixture and naturalsettle.

| action | control CPU/gapms | direct1 CPU/gapms |
|---|---:|---:|
|remove0|50.6/52.4|46.8/48.5|
|mount0|59.0/61.1|46.4/47.7|
|remove1|49.4/51.0|46.9/48.4|
|mount1|51.7/53.0|46.1/47.3|

Directbuffer helps~2.5–12.6ms CPU in thispair but leaves~48ms gameplayhitch. This does not solve4.167msbudget. Rebuilding unaffectedstaticmerge ishigherleverage target, subjectexactness. EarlierRound25held/cache/PNG/savevisual checks applyunchanged directimplementation. No source/defaultpromotion bybenchmark.

## Crown prewarm inventory
Separatefreshcold diagnostic matchednonmain1 onboth: crown0 firstframe208->208 CPU213.6ms, thennewprogram211frame9/212frame12/213frame15. Crown1 firstframe213->213 CPU209.4ms, ZEROnewprograms acrossentire4safterfirstframewindow. Actualquality unchanged. All5contractsready in12.4ms (crown-instanced/crown-multi/flora-kit-instanced/flora-kit-multi/crown-atlas8), noskips/unsupported. Existingnonmainreceiptpartial for6override-rejectingplayershadows remainshonest. Nativeobserved211ownerconfirmed flagfalse; no falseownerclaim.

round26-crown-multi-parity current/side/night strictHDR16/depth/preSMAA/LDR first/hot/originalrepeat/restored PASS againstoriginalunbatcher, withpreloadenabled. Scope: currentruntime multichain renderedexactly. This is NOT full independentoldatlasbuilder/crownprepare0frozeninitialstate oracle; sourcecachekeytestsownedrenderer provideother evidence. No unqualifieddefaultadoption orcoldnostutterclaim. Firstframe209msstillhuge despitezero programcreation.

## Minimal road trace failed; cause of export size now known
5s categoriesdevtools.timeline,blink.user_timing,toplevel still exceeds256MB; preservedpartial269484032bytes+frames+failure. No validcompleteJSONtrace/noGPUdriverattribution.
Read-onlyboundedlineaudit ofprefix:1,101,309events;1,086,516 aretoplevel ThreadControllerImpl::RunTask.1,066,197events belongtosinglepid3004/tid60948. Consecutive1MBchunks distinctSHA256, so notIOread repeatedchunkbug. Metadata/timeprefix preserved in round26-partial-trace-size-audit.json. Need EXCLUDEtoplevel also, useonlydevtools.timeline+blink.user_timing orselectedthreadfilter nextqueue. Do not repeatbroadtraces.

## Changes/evidence
Harness worldCPUprofile250us + exactclockbracket/operationmarks; peractionmergedgeometryIDs/dirtyflags; naturalphysicalsettle; crownreceipts inmain/coldreport; minimaltraceoption. SyntaxchecksPASS. No productionedits bybenchmark, originalprojectuntouched. SourceOPEN for nextworker/cache implementation, with measuredtryMerge target.
