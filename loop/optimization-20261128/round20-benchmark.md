# Round 20 benchmark

This round measured the validated tree and ground ordered multi-draw path enabled by default against explicit controls with variantmulti=0 and variantmultiground=0. Both runs used the native headed Chrome / ANGLE Vulkan contract at 2560x1440 DPR1, high quality, MSAA4+SMAA, shadows2048, density1/viewScale1, uncapped normal loop, and 20 seconds of live gameplay.

| Scene | Multi-draw off | Multi-draw on | Change |
|---|---:|---:|---:|
| Garage | 131.6394 FPS | 134.7500 FPS | +2.36% |
| Road | 142.4915 FPS | 147.0338 FPS | +3.19% |

The four runs completed without harness errors. The candidate's road CPU p99 was 21.3 ms with a 69.4 ms maximum frame gap; garage CPU p99 was 15.6 ms with an 18.2 ms maximum gap. These native traces therefore do not meet a 240 FPS ceiling or a universal no-stutter guarantee. The previously completed strict original-pixel parity gate for the same ordered multi-draw implementation remains required; no quality or resolution settings were lowered.
