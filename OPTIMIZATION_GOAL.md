# Native 240 FPS optimization — fresh 2026-11-28 baseline

The user explicitly resumed the goal on 2026-11-28 using the latest game, superseding the previous copy's pause.

- Read-only source: `D:/tlw-v3`, source commit `92b3f8236e66b1a3f1f96cc66bda55a7645ef86b`.
- Only writable game project for this effort: `D:/tlw-240fps-20261128`. Independent physical copy and independent Git repository, baseline `5c9e04b`. Original `.git` worktree pointer was excluded intentionally; files, bundled audio and dependencies were copied.
- Previous `D:/tlw-240fps-20261127` is a read-only research reference, not the current game. Never replace current content with that older snapshot.
- Preserve all visual quality: native resolution, DPR, antialiasing, assets, shadows, density, view distance, effects, HUD, controls and camera behavior. Do not disable audio, simulation, streaming, saves or interactions to inflate performance.
- Target at least 240 actual rendered frames per second (4.1667 ms per frame), with no interaction stutters. Begin at 2560x1440 DPR1/high/MSAA4+SMAA if the same local display is confirmed. Record current hardware, browser backend, drawing buffer and every quality setting. Physical display refresh and uncapped rendering throughput are separate.
- Preserve cold/first-use and warm measurements, percentiles, maximum frame gaps, event long tasks, and operation-specific costs. Means alone never establish acceptance. Profiling overhead and setup-only work must be labeled; failed or excluded samples remain visible.
- Native real-input coverage includes pickup, placement, containers, mounting/removing parts, painting/cleaning, vehicle entry/driving, doors, fuel/liquids, cooking, cargo, streaming, saving/reloading, weather and other world mechanics. Expand coverage from actual profiler evidence and current gameplay workflows.
- Use parallel rendering/interaction/benchmark agents; serialize GPU runs. Heavy CPU tests do not overlap native performance measurement. Detect other test workloads and preserve their processes.
- Advance through measurements, bounded changes, functional checks, identical-state original-reference visual checks and native reruns. Do not promise a particular algorithm or claim success without supporting evidence.
- Cindy discovery currently exposes goal defaults but no current-session goal activation operation. This document records the user's goal; it does not activate native `/goal` mode.

Status: active. Round 22 ordinary-entry defaults measured 149.324 FPS in the garage and 160.867 FPS on the road at unchanged native quality. All 16 input actions and cache/thumbnail/save/held-overlay parity passed, but a 61.6 ms repeat-placement frame gap remains. Round 23 adds RGB/RGBA loading preparation and experiments with exact current-frame sky depth rejection. The 240 FPS and universal no-stutter gates remain unmet. See OPTIMIZATION_STATUS.md and the round reports under loop/optimization-20261128/.

