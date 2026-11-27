import { expect, it } from 'vitest';
import { CarLook } from '../../src/game/render/carMaterials';
import { uniformWearColorShader, originalUniformWearColorShader, UNIFORM_WEAR_COLOR_ENABLED } from '../../src/game/render/zeroWearUniformShader';

function withShaders(run: (source: string) => void): void {
  const look = new CarLook({ dirt: .6, rust: .5, crust: .7, wear: .4 });
  try {
    for (const name of ['paint', 'steel', 'rubber', 'glass', 'lining'] as const) for (const vwear of [false, true]) for (const vmask of [false, true]) {
      run(look.material(name, { ao: true, vpaint: false, vwear, vpart: true, vmask }).fragmentShader);
    }
  } finally { look.dispose(); }
}

it('keeps default/disabled text exact and round-trips all current original car variants', () => {
  expect(UNIFORM_WEAR_COLOR_ENABLED).toBe(false);
  withShaders(source => {
    expect(uniformWearColorShader(source, false)).toBe(source);
    const candidate = uniformWearColorShader(source);
    expect(candidate).toContain('RT_UNIFORM_WEAR_COLOR_BEGIN');
    expect(originalUniformWearColorShader(candidate)).toBe(source);
    expect(uniformWearColorShader(candidate)).toBe(candidate);
  });
});

it('guards five actual statements with uniform arguments and preserves both metal and matte rust paths', () => {
  withShaders(source => {
    const candidate = uniformWearColorShader(source);
    expect(candidate.split('/*RT_UNIFORM_WEAR_COLOR_0*/')).toHaveLength(2);
    expect(candidate.split('/*RT_UNIFORM_WEAR_COLOR_1*/')).toHaveLength(3);
    expect(candidate.split('/*RT_UNIFORM_WEAR_COLOR_2*/')).toHaveLength(2);
    expect(candidate.split('/*RT_UNIFORM_WEAR_COLOR_3*/')).toHaveLength(2);
    expect(candidate).toContain('if (!rtUniformWearColorZero(uWear.y, uWearMax.y))');
    expect(candidate).toContain('if (!rtUniformWearColorZero(uWear.w, uWearMax.w))');
    expect(candidate).toContain('if (!rtUniformWearColorZero(uWear.x, uWearMax.x))');
    expect(candidate).not.toContain('if (crust !='); expect(candidate).not.toContain('if (mud !=');
  });
});

it('retains all texture work for unknown/vertex/masked/measurement/cabin/glass variants and nonfinite uniforms', () => {
  withShaders(source => {
    const candidate = uniformWearColorShader(source);
    expect(candidate).toContain('#if defined(RT_MASK) || defined(RT_VWEAR) || defined(RT_CABIN) || defined(RT_MEASURE) || defined(RT_GLASS) || defined(RT_LENS) || defined(RT_CRUSTCUT)');
    expect(candidate).toContain('if (isnan(base) || isinf(base) || isnan(maximum) || isinf(maximum)) return false;');
    expect(candidate).toContain('return maximum == 0.0 || base <= 0.0;');
  });
});

it('rejects stale or partially changed shader layouts atomically', () => {
  withShaders(source => {
    const changed = source.replace('rtTriStroke(vObj, on, 0.5) - 0.55', 'rtTriStroke(vObj, on, 0.6) - 0.55');
    expect(uniformWearColorShader(changed)).toBe(changed);
    expect(uniformWearColorShader(source + source)).toBe(source + source);
    const candidate = uniformWearColorShader(source);
    expect(() => originalUniformWearColorShader(candidate.replace('RT_UNIFORM_WEAR_COLOR_2', 'CHANGED'))).toThrow();
  });
});
