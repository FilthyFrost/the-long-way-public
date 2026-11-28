# Round27 exact merged bounds

Opt-in mergebounds=1 (defaultOFF) only at carMerge.meshOf final merged bucket. computeMergedBounds shares the exact extrema pass between native sphere and box, then computes radius in same native operation/vertex order. No approximated transformedAABB, vertex removal, drawRange filtering or quality change. Canonical Three187 ordinaryFloat32 positions only; morph/interleaved/normalized/custom/nonfinite fall back native. Existing bounds identity preserved; attributes/indices unchanged.

Targeted tests:6 new bounds tests PASS, including150 random finiteFloat32 datasets, signedzero/empty/tiny/huge, nativefallbacks, everymesh sedan/pickup/RV under exactmatrix and complete MergedCar output arrays/index/bounds/layers/visibility byteoracle for all3. Existing carmerge/preparedcopies17testsPASS. TypeScriptPASS. Test initialFloat64BufferAttribute typo fixed to BufferAttribute(Float64Array); productionneverneededfix.

CPU benchmark round27-merged-bounds-cpu.json: warmed finalbucket bounds percar, sevenalternating16iterationbrackets: sedan native~1.58ms versuscandidate~.32ms, pickup1.45ms versus.28ms, RV2.79ms versus.56ms. These are isolatedCPU measurements, not nativeFPS orinputgap gains. Native originalpixel/functional/clean operation gate stillrequired. Root next waits intermediatepreparedbounds agent beforefullgate.
