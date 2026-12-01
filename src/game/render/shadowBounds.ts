import * as THREE from 'three';

/** Optional, current-frame lossless shadow depth intervals. No stale/filtered depth. */
export const SHADOW_BOUNDS_ENABLED = typeof location !== 'undefined' && new URLSearchParams(location.search).get('shadowbounds') === '1';
export const shadowBoundsControl = { enabled: SHADOW_BOUNDS_ENABLED };
export const shadowBoundsUniforms = {
  uGarageBoundsEnabled: { value: 0 },
  uGarageBounds0: { value: null as THREE.Texture | null },
  uGarageBounds1: { value: null as THREE.Texture | null },
};

export function shadowBoundsPlan(size: number): number[][] | null {
  if (!Number.isInteger(size) || size < 64 || size % 64 !== 0) return null;
  return [[size / 4, size / 16, size / 64], [size / 4, size / 16]];
}

export class ShadowBounds {
  readonly stats = { frames: 0, passes: 0, size: 0 };
  private levels: THREE.WebGLRenderTarget[][] = [];
  private readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly scene = new THREE.Scene();
  private readonly material = new THREE.ShaderMaterial({
    uniforms: { tInput: { value: null as THREE.Texture | null }, uFirst: { value: 1 } },
    depthTest: false, depthWrite: false, blending: THREE.NoBlending, toneMapped: false,
    vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `
      uniform sampler2D tInput;
      uniform int uFirst;
      void main() {
        ivec2 first = ivec2(gl_FragCoord.xy) * 4;
        float low = 1.0, high = 0.0;
        for (int y=0; y<4; y++) for (int x=0; x<4; x++) {
          vec2 d = texelFetch(tInput, first + ivec2(x,y), 0).rg;
          low = min(low, d.r);
          high = max(high, uFirst == 1 ? d.r : d.g);
        }
        gl_FragColor = vec4(low, high, 0.0, 1.0);
      }`,
  });
  private readonly geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([-1,-1,0, 3,-1,0, -1,3,0], 3));
  constructor() {
    const mesh = new THREE.Mesh(this.geometry, this.material);
    mesh.frustumCulled = false; mesh.name = 'garage:shadow-bounds';
    this.scene.add(mesh);
  }
  render(renderer: THREE.WebGLRenderer, near: THREE.Texture, far: THREE.Texture, size: number): void {
    shadowBoundsUniforms.uGarageBoundsEnabled.value = 0;
    const plan = shadowBoundsPlan(size);
    if (!shadowBoundsControl.enabled || !plan || !renderer.extensions.has('EXT_color_buffer_float')) return;
    if (this.stats.size !== size) {
      for (const chain of this.levels) for (const target of chain) target.dispose();
      this.levels = plan.map(chain => chain.map(side => new THREE.WebGLRenderTarget(side, side, {
        format: THREE.RGFormat, type: THREE.FloatType, depthBuffer: false, stencilBuffer: false,
        minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false, colorSpace: THREE.NoColorSpace,
      })));
      this.stats.size = size;
    }
    const target = renderer.getRenderTarget(), clear = renderer.autoClear;
    const face = renderer.getActiveCubeFace(), mip = renderer.getActiveMipmapLevel();
    try {
      renderer.autoClear = false;
      for (let c=0; c<2; c++) {
        let input = c === 0 ? near : far;
        for (let i=0; i<this.levels[c].length; i++) {
          const level = this.levels[c][i];
          this.material.uniforms.tInput.value = input;
          this.material.uniforms.uFirst.value = i === 0 ? 1 : 0;
          renderer.setRenderTarget(level); renderer.render(this.scene, this.camera);
          this.stats.passes++; input = level.texture;
        }
      }
      shadowBoundsUniforms.uGarageBounds0.value = this.levels[0].at(-1)!.texture;
      shadowBoundsUniforms.uGarageBounds1.value = this.levels[1].at(-1)!.texture;
      shadowBoundsUniforms.uGarageBoundsEnabled.value = 1; this.stats.frames++;
    } finally {
      renderer.autoClear = clear; renderer.setRenderTarget(target, face, mip);
    }
  }
  dispose(): void {
    const owned = new Set(this.levels.flat().map(t => t.texture));
    if (owned.has(shadowBoundsUniforms.uGarageBounds0.value!)) {
      shadowBoundsUniforms.uGarageBoundsEnabled.value = 0;
      shadowBoundsUniforms.uGarageBounds0.value = shadowBoundsUniforms.uGarageBounds1.value = null;
    }
    for (const chain of this.levels) for (const target of chain) target.dispose();
    this.levels = []; this.stats.size = 0; this.geometry.dispose(); this.material.dispose(); this.scene.clear();
  }
}

const DECL = `
/*RT_SHADOW_BOUNDS_DECL*/
uniform float uGarageBoundsEnabled;
uniform sampler2D uGarageBounds0;
uniform sampler2D uGarageBounds1;
float garageDepthConstant(sampler2D bounds, vec3 c, vec3 r, float bias) {
  ivec2 size = textureSize(bounds, 0);
  ivec2 a = ivec2(floor((c.xy-r.xy)*vec2(size)));
  ivec2 b = ivec2(floor((c.xy+r.xy)*vec2(size)));
  if (any(lessThan(a,ivec2(0))) || any(greaterThanEqual(b,size)) || any(greaterThan(b-a,ivec2(1)))) return -1.0;
  vec2 d0=texelFetch(bounds,a,0).rg, d1=texelFetch(bounds,b,0).rg;
  vec2 d2=texelFetch(bounds,ivec2(a.x,b.y),0).rg, d3=texelFetch(bounds,ivec2(b.x,a.y),0).rg;
  float low=min(min(d0.x,d1.x),min(d2.x,d3.x));
  float high=max(max(d0.y,d1.y),max(d2.y,d3.y));
  #ifdef USE_REVERSED_DEPTH_BUFFER
    if (high <= c.z-r.z+bias) return 1.0;
    if (low > c.z+r.z+bias) return 0.0;
  #else
    if (low >= c.z+r.z-bias) return 1.0;
    if (high < c.z-r.z-bias) return 0.0;
  #endif
  return -1.0;
}
// Bound separately-rounded source arithmetic, even across a large render origin.
vec3 garageTransformError(mat4 m, vec3 p, vec3 n, float normalBias) {
  vec3 q = abs(p) + abs(n)*abs(normalBias) + vec3(1.0);
  vec3 magnitude = abs(m[0].xyz)*q.x + abs(m[1].xyz)*q.y + abs(m[2].xyz)*q.z + abs(m[3].xyz);
  return (magnitude + vec3(1.0)) * 0.000004;
}
float garageUniformShadow(vec3 pos, vec3 n, vec3 t1, vec3 t2) {
  if (uGarageBoundsEnabled < 0.5 || uShadowParams.x < 0.5 || dot(n,uSunDir) <= 0.0) return -1.0;
  // Both soft kernels: .035, or noise wander <=.055 then .04 along each tangent.
  // Ring comparison is deliberately unchanged: either outcome mixes identical 0/1 kernels.
  vec3 pad=vec3(uShadowParams.w,uShadowParams.w,0.0);
  vec3 c0=(uShadowMat0*vec4(pos+n*uShadowParams.y*2.0,1.0)).xyz;
  vec3 r0=0.095001*(abs((uShadowMat0*vec4(t1,0.0)).xyz)+abs((uShadowMat0*vec4(t2,0.0)).xyz))+pad+garageTransformError(uShadowMat0,pos,n,uShadowParams.y*2.0);
  if (all(greaterThan(c0-r0,vec3(0.03))) && all(lessThan(c0+r0,vec3(0.97)))) return garageDepthConstant(uGarageBounds0,c0,r0,0.0012);
  if (!(any(lessThanEqual(c0+r0,vec3(0.03))) || any(greaterThanEqual(c0-r0,vec3(0.97))))) return -1.0;
  vec3 c1=(uShadowMat1*vec4(pos+n*uShadowParams.z*1.6,1.0)).xyz;
  vec3 r1=0.095001*(abs((uShadowMat1*vec4(t1,0.0)).xyz)+abs((uShadowMat1*vec4(t2,0.0)).xyz))+pad+garageTransformError(uShadowMat1,pos,n,uShadowParams.z*1.6);
  // Far fade, cascade seams and unknown intervals always retain the original filter.
  if (all(greaterThan(c1-r1,vec3(0.10001,0.10001,0.0))) && all(lessThan(c1+r1,vec3(0.89999,0.89999,1.0)))) return garageDepthConstant(uGarageBounds1,c1,r1,0.0009);
  return -1.0;
}
/*RT_SHADOW_BOUNDS_END*/
`;
const ANCHOR = '    float s = garageSoft(pos, n, t1, t2, 0.035);';
const ANCHOR_ZERO = '    /*RT_GARAGE_ZERO_S*/ s = garageSoft(pos, n, t1, t2, 0.035);';
const BRANCH = `    /*RT_SHADOW_BOUNDS_BRANCH*/
    float constantShadow = garageUniformShadow(pos, n, t1, t2);
    if (constantShadow >= 0.0) return constantShadow * rtCloudShade(pos);
`;
export function garageBoundsShader(shader: string, enabled = SHADOW_BOUNDS_ENABLED): string {
  if (!enabled || shader.includes('RT_SHADOW_BOUNDS_DECL')) return shader;
  const declaration = '  uniform float uExposure;';
  const hasPlain = shader.split(ANCHOR).length === 2;
  const hasZero = shader.split(ANCHOR_ZERO).length === 2;
  if (hasPlain === hasZero || shader.split(declaration).length !== 2 || !shader.includes('float garageSun(')) return shader;
  const anchor = hasPlain ? ANCHOR : ANCHOR_ZERO;
  return shader.replace(declaration, DECL + declaration).replace(anchor, BRANCH + anchor);
}
/** Exact original text for native same-material comparison, not just a uniform-off approximation. */
export function originalGarageBoundsShader(shader: string): string {
  if (!shader.includes('RT_SHADOW_BOUNDS_DECL')) return shader;
  if (!shader.includes(DECL) || !shader.includes(BRANCH)) throw new Error('Unknown shadow bounds shader');
  return shader.replace(DECL, '').replace(BRANCH, '');
}
