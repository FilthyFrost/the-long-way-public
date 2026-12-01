import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { applyObliqueNearPlane } from '../../src/game/render/mirror';
import { PRECIP_DEFS, Precipitation } from '../../src/game/env/precip';
import { ShadowPass } from '../../src/game/render/shadow';
import { GLSL_COMMON } from '../../src/game/render/shaderlib';
import { GLSL_PAINT } from '../../src/game/render/paint';
import { IMPOSTOR_FRAGMENT } from '../../src/game/render/crownImpostor';
import { waterMaterial } from '../../src/game/render/water';
import { skyDomeMaterial } from '../../src/game/env/sky';
import { meadowMaterial } from '../../src/game/render/meadowMaterial';

const ROOT = resolve(__dirname, '../..');

describe('M5 / Wave 5 — Lighting, Shadow Union, Willow, Salt-Pan, Water & Sky Visual Fixes', () => {
  it('F17: willow hanging threads orient outward/upward (+0.25) and rtLadder preserves yellow-green shadow chroma', () => {
    const kitSrc = readFileSync(resolve(ROOT, 'src/game/scene/flora/kit.ts'), 'utf8');
    expect(kitSrc).toContain('tD.set(Math.cos(b), 0.25, Math.sin(b)).normalize()');
    expect(kitSrc).not.toContain('tD.set(Math.cos(b), -0.6, Math.sin(b)).normalize()');

    // Verify rtLadder GLSL preserves greenness for yellow-green keys like willow (0xb8c67b -> linear 0.479, 0.565, 0.198)
    expect(GLSL_PAINT).toContain('float yg = clamp((key.g - key.b)');
    expect(GLSL_PAINT).toContain('float greenness = max(g, yg * 0.85)');
    const key = [0.479, 0.565, 0.198];
    const g = Math.min(1, Math.max(0, ((key[1] - key[0]) / Math.max(key[1], 1e-3)) * 2));
    const smooth = (a: number, b: number, x: number) => {
      const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
      return t * t * (3 - 2 * t);
    };
    const yg = Math.min(1, Math.max(0, (key[1] - key[2]) / Math.max(key[1], 1e-3))) * smooth(-0.08, 0.05, key[1] - key[0]);
    const greenness = Math.max(g, yg * 0.85);
    const f0R = key[0] * (0.3 + (0.15 - 0.3) * greenness);
    const f0G = key[1] * (0.24 + (0.34 - 0.24) * greenness);
    const f0B = Math.min(key[2] * (0.45 + (0.58 - 0.45) * greenness), f0G * 0.85);
    // Deep willow shade must stay distinctly green (G well above R and B), never cement-grey
    expect(f0G / f0R).toBeGreaterThan(1.45);
    expect(f0G / f0B).toBeGreaterThan(1.45);

    // Categorical impostor texelFetch clamps coordinates and falls back to alternate view before blended paint.b
    expect(IMPOSTOR_FRAGMENT).toContain('ivec2 atlasSz = textureSize(tPaintAtlas, 0).xy');
    expect(IMPOSTOR_FRAGMENT).toContain('texelFetch(tNormalAtlas, pixB, 0).a >= 0.5');

    // Crown LOD crossfade uses 4x4 Bayer ordered dither without touching alphaToCoverage (preserves Kuwahara alpha)
    const crownSrc = readFileSync(resolve(ROOT, 'src/game/render/crownMaterial.ts'), 'utf8');
    expect(crownSrc).toContain('float rtBayer4(vec2 p)');
    expect(crownSrc).not.toContain('alphaToCoverage');
  });

  it('F18: dust particles use soft radial Gaussian falloff and suppress clear-weather ambient dust (< 0.25)', () => {
    expect(PRECIP_DEFS.dust.width).toBeLessThanOrEqual(0.45);
    expect(PRECIP_DEFS.dust.maxLen).toBeLessThanOrEqual(2.5);
    expect(PRECIP_DEFS.dust.alpha).toBeLessThanOrEqual(0.12);

    const scene = new THREE.Scene();
    const precip = new Precipitation(scene, 1);
    const dustMesh = scene.children[3] as THREE.InstancedMesh;
    const dustMat = dustMesh.material as THREE.ShaderMaterial;
    expect(dustMat.uniforms.uRadial.value).toBe(1);
    expect(dustMat.fragmentShader).toContain('exp(-r2 * 2.6)');

    // Clear-weather ambient dust (0.15) stays hidden
    const zero = new THREE.Vector3();
    precip.update(0.016, { rain: 0, snow: 0, hail: 0, dust: 0.15, leaf: 0, gust: 0 }, zero, zero);
    expect(dustMesh.visible).toBe(false);

    // Strong dust storm (0.7) becomes visible
    precip.update(0.016, { rain: 0, snow: 0, hail: 0, dust: 0.7, leaf: 0, gust: 0 }, new THREE.Vector3(6, 0, 0), zero);
    expect(dustMesh.visible).toBe(true);
    expect(dustMat.uniforms.uAmount.value).toBeGreaterThan(0);

    // Salt pan bare mask in meadowSample + roadGrass gate in meadowMaterial
    const worldBuildSrc = readFileSync(resolve(ROOT, 'src/game/scene/worldBuild.ts'), 'utf8');
    expect(worldBuildSrc).toContain('tp.pan > 0.1');
    const mMat = meadowMaterial({
      cell: 0.25,
      rows: 4,
      fade: [0, -1, 18, 24],
      width: 1,
      tops: 0,
      salt: 1,
      tile: 6,
      tiles: 8,
    });
    expect(mMat.vertexShader).toContain('float roadGrass = smoothstep(0.02, 0.18, B.g)');
    expect(mMat.vertexShader).toContain('* roadGrass');
  });

  it('F19: Cascade Shadow Union preserves far casters inside near 8.5 m cascade with smooth boundary blend', () => {
    const pass = new ShadowPass(1024, true);
    expect(pass.near.radius).toBe(8.5);
    expect(GLSL_COMMON).toContain('return mix(sFar, min(s0, sFar), nearWeight)');
    expect(GLSL_COMMON).toContain('smoothstep(0.82, 0.98, max(e0.x, e0.y))');
    pass.dispose();
  });

  it('F20: Lengyel oblique near-plane clips underwater geometry exactly and keeps above-water & far peaks inside NDC depth', () => {
    for (const reversed of [true, false]) {
      const eye = new THREE.PerspectiveCamera(60, 16 / 9, 0.06, 130000);
      if (reversed) (eye as unknown as { _reversedDepth: boolean })._reversedDepth = true;
      eye.updateProjectionMatrix();
      const y0 = 100;
      const f = new THREE.Vector3(0, -0.15, -1).normalize();
      eye.position.set(0, 2 * y0 - 105, 0);
      eye.up.set(0, -1, 0);
      eye.lookAt(eye.position.x + f.x, eye.position.y - f.y, eye.position.z + f.z);
      eye.updateMatrixWorld(true);
      eye.matrixWorldInverse.copy(eye.matrixWorld).invert();

      const cut = new THREE.Plane(new THREE.Vector3(0, 1, 0), -y0).applyMatrix4(eye.matrixWorldInverse);
      const ok = applyObliqueNearPlane(eye.projectionMatrix, eye.projectionMatrixInverse, cut, reversed);
      expect(ok).toBe(true);

      const ndcZOf = (x: number, y: number, z: number): number => {
        const v = new THREE.Vector3(x, y, z).applyMatrix4(eye.matrixWorldInverse);
        const c = new THREE.Vector4(v.x, v.y, v.z, 1).applyMatrix4(eye.projectionMatrix);
        return c.z / c.w;
      };

      const zBelow = ndcZOf(0, 98, -40);
      const zOn = ndcZOf(0, 100, -40);
      const zNearAbove = ndcZOf(0, 101, -40);
      const zFarPeak = ndcZOf(0, 300, -5000);
      const zVeryFar = ndcZOf(0, 1000, -50000);

      if (reversed) {
        expect(zBelow).toBeGreaterThan(1.0);
        expect(zOn).toBeCloseTo(1.0, 5);
        expect(zNearAbove).toBeLessThan(1.0);
        expect(zNearAbove).toBeGreaterThan(0.0);
        expect(zFarPeak).toBeGreaterThan(0.0);
        expect(zFarPeak).toBeLessThan(1.0);
        expect(zVeryFar).toBeGreaterThan(0.0);
        expect(zVeryFar).toBeLessThan(1.0);
      } else {
        expect(zBelow).toBeLessThan(-1.0);
        expect(zOn).toBeCloseTo(-1.0, 5);
        expect(zNearAbove).toBeGreaterThan(-1.0);
        expect(zNearAbove).toBeLessThan(1.0);
        expect(zFarPeak).toBeGreaterThan(-1.0);
        expect(zFarPeak).toBeLessThan(1.0);
        expect(zVeryFar).toBeGreaterThan(-1.0);
        expect(zVeryFar).toBeLessThan(1.0);
      }
    }
  });

  it('F20: lake/caldera shore density, organic foam (no periodic fract(lap)), and sky cirrocumulus fwidth anti-moiré', () => {
    const waterBuildSrc = readFileSync(resolve(ROOT, 'src/game/scene/waterBuild.ts'), 'utf8');
    expect(waterBuildSrc).toContain('Math.min(112,');
    expect(waterBuildSrc).toContain('Math.min(80,');

    const wondersSrc = readFileSync(resolve(ROOT, 'src/game/scene/wonders.ts'), 'utf8');
    expect(wondersSrc).toContain('const LAKE_CELLS = 120;');
    expect(wondersSrc).toContain('Math.max(-3, Math.min(-0.05, w.lake - tp.bed))');

    const wMat = waterMaterial(true);
    expect(wMat.fragmentShader).not.toContain('fract(lap)');
    expect(wMat.fragmentShader).toContain('float shoreEdge');
    expect(wMat.fragmentShader).toContain('vec2(0.045, 0.075)');

    const skyMat = skyDomeMaterial();
    expect(skyMat.fragmentShader).toContain('float fw = length(fwidth(cloudUV))');
    expect(skyMat.fragmentShader).toContain('float elevFade = smoothstep(0.03, 0.16, d.y)');
  });
});
