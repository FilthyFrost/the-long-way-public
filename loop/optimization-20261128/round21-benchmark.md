# Round 21 benchmark — terrain index cache order

The opt-in `terraincacheorder=1` candidate changes only the order of complete terrain grid quad indices in 8×8 blocks. Vertex attributes, triangle orientations, skirts, density, resolution and materials are unchanged. CPU topology tests were already passing.

The same headed Chrome / ANGLE Vulkan contract was used at 2560×1440 DPR1, high quality, MSAA4+SMAA, shadows2048, density1/viewScale1, uncapped normal loop, 20 seconds of live play.

| Scene | Candidate off | Candidate on | Change |
|---|---:|---:|---:|
| Garage | 136.1527 FPS | 135.9884 FPS | −0.12% |
| Road | 147.6018 FPS | 147.1845 FPS | −0.28% |

Both runs completed without game or harness errors. The candidate is rejected for default use and remains opt-in. The result is consistent with the inventory estimate: terrain is only about 5% of submitted main triangles, so its modeled vertex-cache improvement cannot close the gap to 240 FPS.
