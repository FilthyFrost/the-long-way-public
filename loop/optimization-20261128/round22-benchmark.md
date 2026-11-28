# Round 22 — validated optimizations now active in ordinary play

Production source: `0df5c67` (includes `05fb251`, `9ceb52d`). Original project untouched. The previous 153/163 FPS results used an explicit optimization query bundle; Round20/21 omitted most of it. Runtime receipts prove this configuration discontinuity. This round compares new **plain no-query defaults** against explicit zero controls for those promoted options on the same source.

Contract: RTX5060Ti, headed Chrome ANGLE Vulkan, 2560×1440 DPR1, high, MSAA4+SMAA, shadows2048, density1/view1. Normal game loop, live simulation/audio/saves, no frame cap. Each clean live phase lasts20s. Process receipts show no competing harness or CPU tests. GPU-query runs are separate diagnostics and are not acceptance FPS.

| Clean live fixture | Prior-default controls | New plain defaults | Change | CPU p99 old/new | Gap max old/new |
|---|---:|---:|---:|---:|---:|
| Garage |131.951 FPS|149.324 FPS|+13.17%|16.8/12.0 ms|21.2/14.3 ms|
| Road |136.171 FPS|160.867 FPS|+18.14%|21.9/22.1 ms|73.5/26.3 ms|

Road initial audio max gap94.0→25.7ms. Loading wall time increased garage5.37→9.90s and road3.46→7.34s, because preparation now happens before play. This moves work; it does not erase its cost. Whole-frame median submitted calls garage488 and road335 in both controls/candidate. Animated/streaming triangle totals are retained in raw samples, not asserted equal across wall-time runs.

Actual default receipts: flushSubmission/uniformCache/thumbAsync/mergeJobs/mergeLeases/mergeCapture/mergeQuiet all true. Cloud prep and262144-byte flora mask ready;174/174 garage programs enumerated;233 foley references,622 foley buffers96,005,208bytes and18 engine buffers1,776,000bytes ready at48kHz; prepared audio graph ready.148 thumbnail models prepared with0failed. Default room depth and tree+ground multi active. Rejected candidates remain off.

## Native visual and functional gates

`round22b-plain-inputs-parity` passed all16 actual inputs: first/repeat pickup, first/repeat placement, high-vertex engine, charged throw and stack-support removal. Held-overlay depth parity passed. Uniform-cache7-state same-material native-setter HDR/preSMAA/LDR comparisons passed. Seven actual thumbnail cases passed exact decoded RGBA and exact PNG bytes, including partial alpha and paint variants. Save JPEG bytes and decoded pixels exact; completed-save actual navigation restore retained game state and JPEG unchanged. This does not prove immediate-exit thumbnail completion.

First attempt `round22-plain-inputs-parity` failed before any action with Chrome WrongDocumentError (pointer-lock document was not active). Failure is retained. Harness now brings its owned page to front before clicks/input; retry passed without suppressing errors or changing game controls.

## Remaining operation tail

The16-input retry is NOT universally stutter-free: repeat mug placement had61.6ms gap while max measured game-frame CPU was8.9ms. Immediately preceding frame CPU5.7ms, following frameCPU6.5ms; programs202, pendingworld0, calls272 and3,315,739tri unchanged. No LongTask entry near this gap. Other action gaps were<=13.9ms; support pickup8.1ms, full support/fall10.4ms. Do not dismiss the61.6ms or assign it to PNG without a current aligned browser/driver trace. Untimed held-depth capture is separate and its phase is excluded from action timing.

## Separate GPU diagnostics

One normal frame in23 sampled, no nested queries, asynchronous drain. Garage71 frames / road83; disjoint0 and pending-at-close0 in both. Values below are per-stage medians, milliseconds (sum-of-stage medians is not a total-frame measurement).

| Stage | Garage | Road |
|---|---:|---:|
| Main scene |4.175|4.366|
| Exact depth prepass (`render-other`) |0.406|not run|
| Near shadow |0.420|0.272|
| Far shadow |0.182|0.129|
| Far flora shadow |0.008|0.015|
| Cloud strip |0.058|0.232|
| Final paint/grade |0.453|0.280|
| SMAA |0.190|0.198|

Per-sampled-frame **measured stage sum** median garage6.236ms / road5.817ms, means6.401/5.935ms. Not full end-to-end frame time. Main scene alone already uses essentially the entire4.167ms 240Hz budget; next work must materially reduce main GPU work without changing output. Cloud road tail max1.669ms and near-shadow max1.221ms also remain. GPU hardware clocks during garage~2767–2790MHz, utilization67–94%, no disjoint.

Raw reports/process receipts and all per-frame data: round22-garage-old-default, round22-garage-plain, round22-drive-old-default, round22-drive-plain, round22-plain-inputs-parity (failed), round22b-plain-inputs-parity, round22-garage-gpu-diagnostic, round22-drive-gpu-diagnostic. Summary files: round22-summary.json and round22-gpu-summary.json.

240 FPS and no-stutter goals remain unmet. No visual settings or world behavior were reduced. GPU queue ended; all owned browser/server processes closed.
