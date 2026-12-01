import * as THREE from 'three';
import layoutJson from './data/garage.json';

export interface PortalNdcRect {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
}

export interface IndoorPortalState {
  indoorsCam: boolean;
  portalVisible: boolean;
  portalNdc: PortalNdcRect | null;
  portalRects: PortalNdcRect[];
}

interface OpeningDef {
  id: string;
  a: [number, number, number];
  u: [number, number, number];
  v: [number, number, number];
}

interface PortalLayout {
  openings: OpeningDef[];
  door: { x: number; z: number; h: number };
  doors: { travel: number; width: number; x: number; height: number };
}

const PORTAL_LAYOUT = layoutJson as unknown as PortalLayout;
const ROOF_SLOPE = Math.tan((24 * Math.PI) / 180);
const ROOF_SEAT = 4.05;
const Z_HALF = 5.0;
const PORTAL_MARGIN_NDC = 0.03;

/** Height (m) of the underside of the garage roof above local plan z. */
export function roofUnderGarage(z: number): number {
  return ROOF_SEAT + (Z_HALF - Math.abs(z)) * ROOF_SLOPE;
}

/** True when the camera (in garage.root local space) is strictly inside the garage interior shell. */
export function isCameraInsideGarage(x: number, y: number, z: number): boolean {
  return x >= -6.92 && x <= 6.92 && z >= -4.92 && z <= 4.92 && y >= 0.05 && y <= roofUnderGarage(z) - 0.08;
}

const MAX_POLY = 8;
const polyA = Array.from({ length: MAX_POLY }, () => new THREE.Vector3());
const polyB = Array.from({ length: MAX_POLY }, () => new THREE.Vector3());
const quadCorners = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
const tmpProj = new THREE.Vector3();
const tmpSphereCenter = new THREE.Vector3();
const tmpScale = new THREE.Vector3();
const tmpBoxWorld = new THREE.Box3();
const tmpCornerView = Array.from({ length: 8 }, () => new THREE.Vector3());
const tmpEdgeClip = new THREE.Vector3();
const BOX_EDGES: readonly [number, number][] = [
  [0, 1], [1, 3], [3, 2], [2, 0],
  [4, 5], [5, 7], [7, 6], [6, 4],
  [0, 4], [1, 5], [2, 6], [3, 7],
];

function projectPortalQuad(
  c0x: number,
  c0y: number,
  c0z: number,
  c1x: number,
  c1y: number,
  c1z: number,
  c2x: number,
  c2y: number,
  c2z: number,
  c3x: number,
  c3y: number,
  c3z: number,
  ox: number,
  oy: number,
  oz: number,
  viewMat: THREE.Matrix4,
  projMat: THREE.Matrix4,
  zClip: number,
  outRect: PortalNdcRect,
): boolean {
  quadCorners[0].set(c0x + ox, c0y + oy, c0z + oz).applyMatrix4(viewMat);
  quadCorners[1].set(c1x + ox, c1y + oy, c1z + oz).applyMatrix4(viewMat);
  quadCorners[2].set(c2x + ox, c2y + oy, c2z + oz).applyMatrix4(viewMat);
  quadCorners[3].set(c3x + ox, c3y + oy, c3z + oz).applyMatrix4(viewMat);

  for (let i = 0; i < 4; i++) polyA[i].copy(quadCorners[i]);
  let countA = 4;
  let countB = 0;

  for (let i = 0; i < countA; i++) {
    const a = polyA[i];
    const b = polyA[(i + 1) % countA];
    const aIn = a.z <= zClip;
    const bIn = b.z <= zClip;
    if (aIn) {
      polyB[countB++].copy(a);
    }
    if (aIn !== bIn) {
      const denom = b.z - a.z;
      const t = Math.abs(denom) > 1e-8 ? (zClip - a.z) / denom : 0;
      polyB[countB++].copy(a).lerp(b, t);
    }
  }
  if (countB < 3) return false;

  const e = projMat.elements;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < countB; i++) {
    const p = polyB[i];
    const w = e[3] * p.x + e[7] * p.y + e[11] * p.z + e[15];
    if (w <= 1e-6) continue;
    const invW = 1 / w;
    const nx = (e[0] * p.x + e[4] * p.y + e[8] * p.z + e[12]) * invW;
    const ny = (e[1] * p.x + e[5] * p.y + e[9] * p.z + e[13]) * invW;
    if (nx < minX) minX = nx;
    if (nx > maxX) maxX = nx;
    if (ny < minY) minY = ny;
    if (ny > maxY) maxY = ny;
  }
  if (!Number.isFinite(minX)) return false;

  minX -= PORTAL_MARGIN_NDC;
  maxX += PORTAL_MARGIN_NDC;
  minY -= PORTAL_MARGIN_NDC;
  maxY += PORTAL_MARGIN_NDC;

  if (maxX < -1 || minX > 1 || maxY < -1 || minY > 1) return false;

  outRect.minX = Math.max(-1, minX);
  outRect.maxX = Math.min(1, maxX);
  outRect.minY = Math.max(-1, minY);
  outRect.maxY = Math.min(1, maxY);
  return true;
}

const quadRectScratch: PortalNdcRect = { minX: 0, maxX: 0, minY: 0, maxY: 0 };

/**
 * Compute camera-based indoor check and union NDC rectangle of all visible garage portals:
 * dynamic DOOR_L/DOOR_R opening gap (conservative max of smoothstep & linear), 6 wall windows,
 * 2 roof skylights, and the front gable round window.
 */
export function computeIndoorPortalState(
  camera: THREE.Camera,
  origin: { x: number; y: number; z: number },
  leafT: { left: number; right: number },
  garageWorldPos: { x: number; y: number; z: number } = { x: 0, y: 0, z: 0 },
): IndoorPortalState {
  camera.updateMatrixWorld();
  camera.matrixWorldInverse.copy(camera.matrixWorld).invert();

  const camLocalX = camera.position.x + origin.x - garageWorldPos.x;
  const camLocalY = camera.position.y + origin.y - garageWorldPos.y;
  const camLocalZ = camera.position.z + origin.z - garageWorldPos.z;

  const indoorsCam = isCameraInsideGarage(camLocalX, camLocalY, camLocalZ);
  if (!indoorsCam) {
    return { indoorsCam: false, portalVisible: true, portalNdc: null, portalRects: [] };
  }

  const ox = garageWorldPos.x - origin.x;
  const oy = garageWorldPos.y - origin.y;
  const oz = garageWorldPos.z - origin.z;
  const viewMat = camera.matrixWorldInverse;
  const projMat = camera.projectionMatrix;
  const near = (camera as THREE.PerspectiveCamera).near ?? 0.1;
  const zClip = -Math.max(0.05, near);

  let anyVisible = false;
  const union: PortalNdcRect = { minX: 1, maxX: -1, minY: 1, maxY: -1 };
  const rects: PortalNdcRect[] = [];
  const mergeRect = (hit: boolean): void => {
    if (!hit) return;
    anyVisible = true;
    rects.push({ minX: quadRectScratch.minX, maxX: quadRectScratch.maxX, minY: quadRectScratch.minY, maxY: quadRectScratch.maxY });
    if (quadRectScratch.minX < union.minX) union.minX = quadRectScratch.minX;
    if (quadRectScratch.maxX > union.maxX) union.maxX = quadRectScratch.maxX;
    if (quadRectScratch.minY < union.minY) union.minY = quadRectScratch.minY;
    if (quadRectScratch.maxY > union.maxY) union.maxY = quadRectScratch.maxY;
  };

  // 1. Dynamic DOOR_L / DOOR_R opening gap (conservative max of smoothstep & linear leaf travel)
  const d = PORTAL_LAYOUT.doors;
  const door = PORTAL_LAYOUT.door;
  const lClamped = Math.max(0, Math.min(1, leafT.left));
  const rClamped = Math.max(0, Math.min(1, leafT.right));
  const lEase = lClamped * lClamped * (3 - 2 * lClamped);
  const rEase = rClamped * rClamped * (3 - 2 * rClamped);
  const offL = Math.max(lClamped, lEase) * d.travel;
  const offR = Math.max(rClamped, rEase) * d.travel;
  const g0 = -Math.min(door.z, offL);
  const g1 = Math.min(door.z, offR);
  if (g1 - g0 > 0.01) {
    const pad = 0.05;
    const zA = Math.max(-door.z - 0.04, g0 - pad);
    const zB = Math.min(door.z + 0.04, g1 + pad);
    const yA = -0.02;
    const yB = door.h + pad;
    // Check both inner jamb plane (x = 7.0) and leaf track plane (x = 7.09)
    mergeRect(
      projectPortalQuad(door.x, yA, zA, door.x, yA, zB, door.x, yB, zB, door.x, yB, zA, ox, oy, oz, viewMat, projMat, zClip, quadRectScratch),
    );
    mergeRect(
      projectPortalQuad(d.x, yA, zA, d.x, yA, zB, d.x, yB, zB, d.x, yB, zA, ox, oy, oz, viewMat, projMat, zClip, quadRectScratch),
    );
  }

  // 2. All 6 wall windows + 2 roof skylights from garage.json
  for (const op of PORTAL_LAYOUT.openings) {
    const ax = op.a[0];
    const ay = op.a[1];
    const az = op.a[2];
    const ux = op.u[0];
    const uy = op.u[1];
    const uz = op.u[2];
    const vx = op.v[0];
    const vy = op.v[1];
    const vz = op.v[2];
    // Slight 0.04m expansion along u and v for sill/frame bevel safety
    const uLen = Math.hypot(ux, uy, uz) || 1;
    const vLen = Math.hypot(vx, vy, vz) || 1;
    const eu = 0.04 / uLen;
    const ev = 0.04 / vLen;
    const p0x = ax - ux * eu - vx * ev;
    const p0y = ay - uy * eu - vy * ev;
    const p0z = az - uz * eu - vz * ev;
    const uScale = 1 + 2 * eu;
    const vScale = 1 + 2 * ev;
    mergeRect(
      projectPortalQuad(
        p0x,
        p0y,
        p0z,
        p0x + ux * uScale,
        p0y + uy * uScale,
        p0z + uz * uScale,
        p0x + ux * uScale + vx * vScale,
        p0y + uy * uScale + vy * vScale,
        p0z + uz * uScale + vz * vScale,
        p0x + vx * vScale,
        p0y + vy * vScale,
        p0z + vz * vScale,
        ox,
        oy,
        oz,
        viewMat,
        projMat,
        zClip,
        quadRectScratch,
      ),
    );
  }

  // 3. Front gable round window (x = 7.02, y = 4.92, z = 0, r = 0.42 -> conservative square)
  mergeRect(
    projectPortalQuad(
      7.02,
      4.48,
      -0.44,
      7.02,
      4.48,
      0.44,
      7.02,
      5.36,
      0.44,
      7.02,
      5.36,
      -0.44,
      ox,
      oy,
      oz,
      viewMat,
      projMat,
      zClip,
      quadRectScratch,
    ),
  );

  return {
    indoorsCam: true,
    portalVisible: anyVisible,
    portalNdc: anyVisible ? union : null,
    portalRects: rects,
  };
}

export function portalCoversFullScreen(portalNdc: PortalNdcRect): boolean {
  return portalNdc.minX <= -0.96 && portalNdc.maxX >= 0.96 && portalNdc.minY <= -0.96 && portalNdc.maxY >= 0.96;
}

export function portalRectsCoverFullScreen(rects: readonly PortalNdcRect[]): boolean {
  for (let i = 0; i < rects.length; i++) {
    if (portalCoversFullScreen(rects[i])) return true;
  }
  return false;
}

function rectsOverlapNdc(
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
  portalNdc: PortalNdcRect | readonly PortalNdcRect[],
  margin: number,
): boolean {
  if (Array.isArray(portalNdc)) {
    for (let i = 0; i < portalNdc.length; i++) {
      const r = portalNdc[i];
      if (maxX >= r.minX - margin && minX <= r.maxX + margin && maxY >= r.minY - margin && minY <= r.maxY + margin) {
        return true;
      }
    }
    return false;
  }
  const single = portalNdc as PortalNdcRect;
  return (
    maxX >= single.minX - margin &&
    minX <= single.maxX + margin &&
    maxY >= single.minY - margin &&
    minY <= single.maxY + margin
  );
}

/**
 * Exact conservative AABB vs active portal NDC rectangle(s) test with near-plane edge clipping.
 * Used when a large chunk's bounding sphere straddles the camera near plane so chunks behind solid
 * garage walls are accurately culled instead of conservatively leaking through.
 */
export function boxVisibleThroughPortal(
  boxRender: THREE.Box3,
  camera: THREE.Camera,
  portalNdc: PortalNdcRect | readonly PortalNdcRect[],
  margin = 0.08,
): boolean {
  const bMin = boxRender.min;
  const bMax = boxRender.max;
  const viewMat = camera.matrixWorldInverse;
  const near = (camera as THREE.PerspectiveCamera).near ?? 0.1;
  const zClip = -Math.max(0.05, near);

  // If camera is strictly inside the box, it is visible through any open portal.
  if (
    camera.position.x >= bMin.x && camera.position.x <= bMax.x &&
    camera.position.y >= bMin.y && camera.position.y <= bMax.y &&
    camera.position.z >= bMin.z && camera.position.z <= bMax.z
  ) {
    return true;
  }

  let anyInFront = false;
  for (let i = 0; i < 8; i++) {
    const cx = (i & 1) ? bMax.x : bMin.x;
    const cy = (i & 2) ? bMax.y : bMin.y;
    const cz = (i & 4) ? bMax.z : bMin.z;
    tmpCornerView[i].set(cx, cy, cz).applyMatrix4(viewMat);
    if (tmpCornerView[i].z <= zClip) anyInFront = true;
  }
  if (!anyInFront) return false;

  const e = camera.projectionMatrix.elements;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  const push = (px: number, py: number, pz: number): void => {
    const w = e[3] * px + e[7] * py + e[11] * pz + e[15];
    if (w <= 1e-6) return;
    const invW = 1 / w;
    const nx = (e[0] * px + e[4] * py + e[8] * pz + e[12]) * invW;
    const ny = (e[1] * px + e[5] * py + e[9] * pz + e[13]) * invW;
    if (nx < minX) minX = nx;
    if (nx > maxX) maxX = nx;
    if (ny < minY) minY = ny;
    if (ny > maxY) maxY = ny;
  };

  for (let i = 0; i < 8; i++) {
    const c = tmpCornerView[i];
    if (c.z <= zClip) push(c.x, c.y, c.z);
  }
  for (let i = 0; i < BOX_EDGES.length; i++) {
    const a = tmpCornerView[BOX_EDGES[i][0]];
    const b = tmpCornerView[BOX_EDGES[i][1]];
    const aIn = a.z <= zClip;
    const bIn = b.z <= zClip;
    if (aIn !== bIn) {
      const denom = b.z - a.z;
      const t = Math.abs(denom) > 1e-8 ? (zClip - a.z) / denom : 0;
      tmpEdgeClip.copy(a).lerp(b, t);
      push(tmpEdgeClip.x, tmpEdgeClip.y, tmpEdgeClip.z);
    }
  }
  if (!Number.isFinite(minX)) return true;
  return rectsOverlapNdc(minX, maxX, minY, maxY, portalNdc, margin);
}

/**
 * Conservative sphere vs active portal NDC rectangle(s) test (with generous margin, zero pop-in).
 * `centerRender` is in Three.js render space (origin-relative).
 */
export function sphereVisibleThroughPortal(
  centerRender: THREE.Vector3,
  radius: number,
  camera: THREE.Camera,
  portalNdc: PortalNdcRect | readonly PortalNdcRect[],
  margin = 0.08,
): boolean {
  const cView = tmpProj.copy(centerRender).applyMatrix4(camera.matrixWorldInverse);
  const near = (camera as THREE.PerspectiveCamera).near ?? 0.1;
  const zClip = -Math.max(0.05, near);
  if (cView.z - radius > zClip) return false;
  if (cView.z + radius >= zClip) return true;

  const e = camera.projectionMatrix.elements;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (let sx = -1; sx <= 1; sx += 2) {
    const px = cView.x + sx * radius;
    for (let sy = -1; sy <= 1; sy += 2) {
      const py = cView.y + sy * radius;
      for (let sz = -1; sz <= 1; sz += 2) {
        const pz = cView.z + sz * radius;
        const w = e[3] * px + e[7] * py + e[11] * pz + e[15];
        if (w <= 1e-6) return true;
        const invW = 1 / w;
        const nx = (e[0] * px + e[4] * py + e[8] * pz + e[12]) * invW;
        const ny = (e[1] * px + e[5] * py + e[9] * pz + e[13]) * invW;
        if (nx < minX) minX = nx;
        if (nx > maxX) maxX = nx;
        if (ny < minY) minY = ny;
        if (ny > maxY) maxY = ny;
      }
    }
  }
  return rectsOverlapNdc(minX, maxX, minY, maxY, portalNdc, margin);
}

/**
 * Conservatively toggle camera layer 0 on meshes inside `root` based on `portalNdc`
 * (or restore layer 0 when `restoreOnly` is true or a portal covers the full screen).
 * Never touches `.visible` so internal LOD / animation flags remain undisturbed, and
 * never disables layer 0 on meshes with `frustumCulled === false` (shader-displaced).
 */
export function cullGroupByPortal(
  root: THREE.Object3D,
  portalNdc: PortalNdcRect | readonly PortalNdcRect[] | null,
  camera: THREE.Camera,
  restoreOnly = false,
): void {
  const isArr = Array.isArray(portalNdc);
  const restoreAll =
    restoreOnly ||
    !portalNdc ||
    (isArr ? portalNdc.length === 0 || portalRectsCoverFullScreen(portalNdc) : portalCoversFullScreen(portalNdc as PortalNdcRect));
  if (!restoreAll) root.updateMatrixWorld(false);
  const near = (camera as THREE.PerspectiveCamera).near ?? 0.1;
  const zClip = -Math.max(0.05, near);
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh && !(o as THREE.Line).isLine && !(o as THREE.Points).isPoints) return;
    if (o.userData.mirrorOnly) return;
    if (o.userData.portalLayer0 === undefined) o.userData.portalLayer0 = mesh.layers.isEnabled(0);
    if (!o.userData.portalLayer0) return;
    if (restoreAll || mesh.frustumCulled === false) {
      mesh.layers.enable(0);
      return;
    }
    const inst = mesh as THREE.InstancedMesh;
    const sphere = inst.isInstancedMesh ? inst.boundingSphere : mesh.geometry?.boundingSphere;
    if (!sphere) {
      mesh.layers.enable(0);
      return;
    }
    tmpSphereCenter.copy(sphere.center).applyMatrix4(mesh.matrixWorld);
    tmpScale.setFromMatrixScale(mesh.matrixWorld);
    const maxScale = Math.max(Math.abs(tmpScale.x), Math.abs(tmpScale.y), Math.abs(tmpScale.z));
    const r = sphere.radius * maxScale;
    const cView = tmpProj.copy(tmpSphereCenter).applyMatrix4(camera.matrixWorldInverse);
    let vis: boolean;
    if (cView.z - r > zClip) {
      vis = false;
    } else if (cView.z + r >= zClip) {
      const isInstGeo = Boolean((mesh.geometry as THREE.InstancedBufferGeometry | undefined)?.isInstancedBufferGeometry);
      const isBatched = Boolean((mesh as THREE.BatchedMesh).isBatchedMesh);
      if (
        !inst.isInstancedMesh &&
        !isInstGeo &&
        !isBatched &&
        mesh.geometry &&
        !mesh.geometry.boundingBox &&
        mesh.geometry.attributes?.position
      ) {
        mesh.geometry.computeBoundingBox();
      }
      const box = inst.isInstancedMesh
        ? inst.boundingBox
        : isInstGeo || isBatched
          ? null
          : mesh.geometry?.boundingBox;
      if (
        box &&
        !box.isEmpty() &&
        Number.isFinite(box.min.x) &&
        Number.isFinite(box.min.y) &&
        Number.isFinite(box.min.z) &&
        Number.isFinite(box.max.x) &&
        Number.isFinite(box.max.y) &&
        Number.isFinite(box.max.z)
      ) {
        tmpBoxWorld.copy(box).applyMatrix4(mesh.matrixWorld);
        vis = boxVisibleThroughPortal(tmpBoxWorld, camera, portalNdc!);
      } else {
        vis = true;
      }
    } else {
      vis = sphereVisibleThroughPortal(tmpSphereCenter, r, camera, portalNdc!);
    }
    if (vis) {
      mesh.layers.enable(0);
    } else {
      mesh.layers.disable(0);
    }
  });
}
