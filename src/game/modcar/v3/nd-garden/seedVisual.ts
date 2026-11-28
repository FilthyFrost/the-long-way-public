/**
 * Procedural illustrated front labels for the 11 golden seed packets (256x256 cached CanvasTexture each, < 3 MB VRAM).
 *
 * Compatible with 240fps MergedCar batching & async PartThumbs:
 * - Each `nd_seeds_<crop>` resolves to virtual model `seed_pkt:<crop>` via registerItemModelOf.
 * - `nd_seed_packet.glb` keeps its front label quad under the `P_label` mover node (`P_` prefix is preserved by carMerge).
 * - The texture material is tagged `userData.ownLook = true` so CarMaterials never overwrites it with solid vertex paint.
 */
import * as THREE from 'three';
import { registerItemModelOf } from '../../../../core/modcar/items';
import { CROP_IDS, CROP_INFO, type CropId } from '../../../../core/v3/nd/items';
import { surfaceMaterial } from '../../../render/materials';
import { cloneModel, itemGlb, registerItemModels } from '../../assets';

const PREFIX = 'seed_pkt:';
const CROP_SET: ReadonlySet<string> = new Set(CROP_IDS);
const MAT_CACHE = new Map<CropId, THREE.Material>();

const HEX = (c: number): string => `#${c.toString(16).padStart(6, '0')}`;

/** Hand-crafted botanical icon for each of the 11 golden crops centered around (cx, cy) with radius r */
function drawCropArt(g: CanvasRenderingContext2D, crop: CropId, cx: number, cy: number, r: number): void {
  g.save();
  g.translate(cx, cy);
  g.lineJoin = 'round';
  g.lineCap = 'round';
  switch (crop) {
    case 'tomato': {
      g.fillStyle = '#d93829';
      g.strokeStyle = '#5c1810';
      g.lineWidth = 4;
      g.beginPath();
      g.ellipse(0, 6, r * 0.85, r * 0.72, 0, 0, Math.PI * 2);
      g.fill();
      g.stroke();
      // highlight
      g.fillStyle = 'rgba(255,255,255,0.38)';
      g.beginPath();
      g.ellipse(-r * 0.3, -r * 0.12, r * 0.2, r * 0.12, -0.5, 0, Math.PI * 2);
      g.fill();
      // 5-point green calyx
      g.fillStyle = '#3b8c38';
      g.strokeStyle = '#1e4a1c';
      g.lineWidth = 3;
      g.beginPath();
      for (let i = 0; i < 5; i++) {
        const a = -Math.PI / 2 + (i * Math.PI * 2) / 5;
        g.lineTo(Math.cos(a) * r * 0.42, -r * 0.45 + Math.sin(a) * r * 0.24);
        const a2 = a + Math.PI / 5;
        g.lineTo(Math.cos(a2) * r * 0.14, -r * 0.45 + Math.sin(a2) * r * 0.1);
      }
      g.closePath();
      g.fill();
      g.stroke();
      break;
    }
    case 'potato': {
      g.fillStyle = '#c4965a';
      g.strokeStyle = '#5e4120';
      g.lineWidth = 4;
      g.beginPath();
      g.ellipse(0, 2, r * 0.88, r * 0.62, -0.18, 0, Math.PI * 2);
      g.fill();
      g.stroke();
      // lighter belly + eyes
      g.fillStyle = 'rgba(255,235,195,0.35)';
      g.beginPath();
      g.ellipse(-r * 0.18, -r * 0.12, r * 0.36, r * 0.18, -0.2, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#6e4d28';
      for (const [x, y] of [[-22, 8], [16, -8], [24, 14], [-4, -18], [4, 20]]) {
        g.beginPath();
        g.arc(x, y, 3.2, 0, Math.PI * 2);
        g.fill();
      }
      break;
    }
    case 'onion': {
      // green shoots
      g.strokeStyle = '#4e963c';
      g.lineWidth = 7;
      for (const dx of [-8, 0, 8]) {
        g.beginPath();
        g.moveTo(dx * 0.4, -r * 0.38);
        g.quadraticCurveTo(dx * 1.4, -r * 0.78, dx * 2.1, -r * 0.98);
        g.stroke();
      }
      // golden bulb
      g.fillStyle = '#d48d3e';
      g.strokeStyle = '#663c12';
      g.lineWidth = 4;
      g.beginPath();
      g.moveTo(0, -r * 0.56);
      g.bezierCurveTo(r * 0.85, -r * 0.25, r * 0.85, r * 0.68, 0, r * 0.74);
      g.bezierCurveTo(-r * 0.85, r * 0.68, -r * 0.85, -r * 0.25, 0, -r * 0.56);
      g.fill();
      g.stroke();
      // skin ribs
      g.strokeStyle = 'rgba(102,60,18,0.45)';
      g.lineWidth = 2.5;
      for (const k of [-0.4, 0, 0.4]) {
        g.beginPath();
        g.moveTo(0, -r * 0.48);
        g.quadraticCurveTo(r * k * 1.1, r * 0.12, 0, r * 0.7);
        g.stroke();
      }
      break;
    }
    case 'cabbage': {
      // broad blue-green outer leaves
      g.fillStyle = '#5c9a64';
      g.strokeStyle = '#244d2a';
      g.lineWidth = 3.5;
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3;
        g.beginPath();
        g.ellipse(Math.cos(a) * r * 0.36, Math.sin(a) * r * 0.32, r * 0.52, r * 0.38, a, 0, Math.PI * 2);
        g.fill();
        g.stroke();
      }
      // tight pale green heart
      g.fillStyle = '#9dd486';
      g.beginPath();
      g.arc(0, 0, r * 0.54, 0, Math.PI * 2);
      g.fill();
      g.stroke();
      g.strokeStyle = '#d8f2c2';
      g.lineWidth = 3;
      g.beginPath();
      g.arc(0, 0, r * 0.32, 0.3, 4.4);
      g.stroke();
      break;
    }
    case 'lettuce': {
      // ruffled bright lime-green loose leaves
      g.fillStyle = '#84cc4a';
      g.strokeStyle = '#2f6118';
      g.lineWidth = 3.5;
      g.beginPath();
      for (let i = 0; i <= 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        const rad = r * (0.76 + 0.14 * Math.sin(i * 3));
        const x = Math.cos(a) * rad;
        const y = Math.sin(a) * rad * 0.88;
        if (i === 0) g.moveTo(x, y);
        else g.lineTo(x, y);
      }
      g.closePath();
      g.fill();
      g.stroke();
      // crisp lighter center veins
      g.fillStyle = '#c4f088';
      g.beginPath();
      g.arc(0, 4, r * 0.36, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = '#e8fcc4';
      g.lineWidth = 3;
      for (const a of [-2.2, -1.57, -0.9]) {
        g.beginPath();
        g.moveTo(0, r * 0.35);
        g.lineTo(Math.cos(a) * r * 0.55, Math.sin(a) * r * 0.55);
        g.stroke();
      }
      break;
    }
    case 'garlic': {
      g.fillStyle = '#f2eadc';
      g.strokeStyle = '#7a6c5a';
      g.lineWidth = 3.5;
      // three rounded cloves forming bulb
      for (const [dx, rx] of [[-r * 0.32, r * 0.36], [r * 0.32, r * 0.36], [0, r * 0.42]] as const) {
        g.beginPath();
        g.moveTo(0, -r * 0.82);
        g.quadraticCurveTo(dx + rx * 1.15, -r * 0.05, dx, r * 0.66);
        g.quadraticCurveTo(dx - rx * 0.5, r * 0.72, 0, r * 0.62);
        g.closePath();
        g.fill();
        g.stroke();
      }
      // purple tint lines
      g.strokeStyle = 'rgba(150,105,155,0.45)';
      g.lineWidth = 2.5;
      g.beginPath();
      g.moveTo(0, -r * 0.65);
      g.lineTo(0, r * 0.58);
      g.stroke();
      break;
    }
    case 'chili': {
      // curved glossy red pepper
      g.fillStyle = '#de261c';
      g.strokeStyle = '#63100a';
      g.lineWidth = 4;
      g.beginPath();
      g.moveTo(-r * 0.48, -r * 0.42);
      g.bezierCurveTo(r * 0.15, -r * 0.52, r * 0.82, 0, r * 0.56, r * 0.72);
      g.bezierCurveTo(r * 0.18, r * 0.46, -r * 0.08, r * 0.08, -r * 0.56, -r * 0.12);
      g.closePath();
      g.fill();
      g.stroke();
      // green stem
      g.strokeStyle = '#3c8a32';
      g.lineWidth = 6;
      g.beginPath();
      g.moveTo(-r * 0.5, -r * 0.28);
      g.quadraticCurveTo(-r * 0.78, -r * 0.48, -r * 0.68, -r * 0.78);
      g.stroke();
      // shine
      g.strokeStyle = 'rgba(255,255,255,0.48)';
      g.lineWidth = 4;
      g.beginPath();
      g.moveTo(-r * 0.15, -r * 0.24);
      g.quadraticCurveTo(r * 0.24, -r * 0.12, r * 0.42, r * 0.28);
      g.stroke();
      break;
    }
    case 'apple': {
      g.fillStyle = '#d4312a';
      g.strokeStyle = '#5e1410';
      g.lineWidth = 4;
      g.beginPath();
      g.moveTo(0, -r * 0.46);
      g.bezierCurveTo(r * 0.78, -r * 0.78, r * 0.96, r * 0.48, r * 0.24, r * 0.72);
      g.quadraticCurveTo(0, r * 0.62, -r * 0.24, r * 0.72);
      g.bezierCurveTo(-r * 0.96, r * 0.48, -r * 0.78, -r * 0.78, 0, -r * 0.46);
      g.fill();
      g.stroke();
      // stem + green leaf
      g.strokeStyle = '#633c1e';
      g.lineWidth = 5;
      g.beginPath();
      g.moveTo(0, -r * 0.46);
      g.lineTo(r * 0.06, -r * 0.84);
      g.stroke();
      g.fillStyle = '#4ea33a';
      g.strokeStyle = '#204d18';
      g.lineWidth = 3;
      g.beginPath();
      g.ellipse(r * 0.34, -r * 0.66, r * 0.26, r * 0.13, -0.45, 0, Math.PI * 2);
      g.fill();
      g.stroke();
      break;
    }
    case 'watermelon': {
      // whole dark green striped melon
      g.fillStyle = '#2d7334';
      g.strokeStyle = '#143818';
      g.lineWidth = 4;
      g.beginPath();
      g.arc(0, 0, r * 0.78, 0, Math.PI * 2);
      g.fill();
      g.stroke();
      // light green stripes
      g.strokeStyle = '#7ec468';
      g.lineWidth = 6;
      for (const k of [-0.45, 0, 0.45]) {
        g.beginPath();
        g.moveTo(0, -r * 0.72);
        g.quadraticCurveTo(r * k * 1.4, 0, 0, r * 0.72);
        g.stroke();
      }
      // cute red slice overlay at bottom-right
      g.fillStyle = '#e84148';
      g.strokeStyle = '#225928';
      g.lineWidth = 4;
      g.beginPath();
      g.arc(r * 0.28, r * 0.26, r * 0.48, 0.1, Math.PI - 0.1);
      g.closePath();
      g.fill();
      g.stroke();
      break;
    }
    case 'lemon': {
      g.fillStyle = '#f5d936';
      g.strokeStyle = '#78630c';
      g.lineWidth = 4;
      g.beginPath();
      g.moveTo(-r * 0.88, 0);
      g.bezierCurveTo(-r * 0.62, -r * 0.72, r * 0.62, -r * 0.72, r * 0.88, 0);
      g.bezierCurveTo(r * 0.62, r * 0.72, -r * 0.62, r * 0.72, -r * 0.88, 0);
      g.fill();
      g.stroke();
      // bright highlight + citrus leaf
      g.fillStyle = 'rgba(255,255,255,0.45)';
      g.beginPath();
      g.ellipse(-r * 0.15, -r * 0.22, r * 0.34, r * 0.14, -0.12, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#3b8c32';
      g.strokeStyle = '#1b4716';
      g.lineWidth = 3;
      g.beginPath();
      g.ellipse(r * 0.32, -r * 0.56, r * 0.3, r * 0.14, -0.5, 0, Math.PI * 2);
      g.fill();
      g.stroke();
      break;
    }
    case 'rice': {
      // two arching golden rice stalks with plump grains
      for (const dir of [-1, 1]) {
        g.strokeStyle = '#7d9e38';
        g.lineWidth = 4.5;
        g.beginPath();
        g.moveTo(dir * 6, r * 0.78);
        g.quadraticCurveTo(dir * 16, -r * 0.15, dir * 48, -r * 0.48);
        g.stroke();
        // plump golden grains hanging along upper curve
        g.fillStyle = '#eab938';
        g.strokeStyle = '#7a5610';
        g.lineWidth = 2.5;
        for (let k = 0; k < 5; k++) {
          const t = k / 4;
          const gx = dir * (14 + t * 34);
          const gy = r * (0.04 - t * 0.54) + t * t * 14;
          g.beginPath();
          g.ellipse(gx, gy, 9, 5, dir * (0.4 + t * 0.5), 0, Math.PI * 2);
          g.fill();
          g.stroke();
        }
      }
      // center upright golden head
      g.strokeStyle = '#5e8c2c';
      g.lineWidth = 4;
      g.beginPath();
      g.moveTo(0, r * 0.8);
      g.quadraticCurveTo(-4, 0, 4, -r * 0.76);
      g.stroke();
      g.fillStyle = '#f5ca45';
      g.strokeStyle = '#7a5610';
      g.lineWidth = 2.5;
      for (let k = 0; k < 4; k++) {
        g.beginPath();
        g.ellipse((k % 2 ? 7 : -7), -r * 0.25 - k * 14, 8, 4.5, k % 2 ? 0.45 : -0.45, 0, Math.PI * 2);
        g.fill();
        g.stroke();
      }
      break;
    }
  }
  g.restore();
}

function seedLabelMaterial(crop: CropId): THREE.Material | null {
  const cached = MAT_CACHE.get(crop);
  if (cached) return cached;
  if (typeof document === 'undefined') return null;
  const info = CROP_INFO[crop];
  const cv = document.createElement('canvas');
  cv.width = 384;
  cv.height = 384;
  const g = cv.getContext('2d');
  if (!g) return null;
  g.scale(1.5, 1.5);

  const accent = HEX(info.paint);
  // Warm kraft paper background
  g.fillStyle = '#f6ecd4';
  g.fillRect(0, 0, 256, 256);

  // Subtle decorative border
  g.strokeStyle = accent;
  g.lineWidth = 8;
  g.strokeRect(8, 8, 240, 240);

  // Colored top header banner
  g.fillStyle = accent;
  g.fillRect(10, 10, 236, 44);
  g.fillStyle = crop === 'garlic' || crop === 'lemon' || crop === 'rice' ? '#2c2218' : '#fffaf0';
  g.font = 'bold 20px "Microsoft YaHei", "PingFang SC", sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(`优质良种 · 收×${info.bears}`, 128, 33);

  // Cream illustration medallion (soft sage backdrop for white garlic bulb so it stays high-contrast in direct sun)
  g.fillStyle = crop === 'garlic' ? '#dce6d4' : '#fffaf0';
  g.beginPath();
  g.arc(128, 124, 62, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = 'rgba(60,42,24,0.22)';
  g.lineWidth = 3;
  g.stroke();

  // Bespoke crop artwork
  drawCropArt(g, crop, 128, 124, 48);

  // Bold Chinese name plate at bottom
  g.fillStyle = '#1f1711';
  g.fillRect(12, 192, 232, 52);
  g.fillStyle = '#fffaf0';
  g.font = '900 34px "Microsoft YaHei", "PingFang SC", sans-serif';
  g.fillText(`${info.zh}种子`, 128, 219);

  const tex = new THREE.CanvasTexture(cv);
  tex.flipY = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  const mat = surfaceMaterial({ map: tex, mapEmissive: 0.12, spec: 0.04, side: THREE.DoubleSide, cabinLift: true });
  MAT_CACHE.set(crop, mat);
  return mat;
}

/** Compute planar top-down UVs for P_label (+X = top of packet -> v=0, +Z = right -> u=1) and bind cached material */
function dressSeedPacket(scene: THREE.Group, crop: CropId): void {
  const mat = seedLabelMaterial(crop);
  if (!mat) return;
  const label = scene.getObjectByName('P_label');
  if (!label) return;
  label.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const geo = m.geometry.clone();
    const pos = geo.getAttribute('position');
    if (pos) {
      let minX = Infinity;
      let maxX = -Infinity;
      let minZ = Infinity;
      let maxZ = -Infinity;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const z = pos.getZ(i);
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (z < minZ) minZ = z;
        if (z > maxZ) maxZ = z;
      }
      const dx = Math.max(1e-5, maxX - minX);
      const dz = Math.max(1e-5, maxZ - minZ);
      const uv = new Float32Array(pos.count * 2);
      for (let i = 0; i < pos.count; i++) {
        uv[i * 2] = (pos.getZ(i) - minZ) / dz;
        uv[i * 2 + 1] = (maxX - pos.getX(i)) / dx;
      }
      geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    }
    m.geometry = geo;
    m.material = mat;
    m.userData.ownLook = true;
  });
}

let registered = false;

/** Register per-crop seed packet virtual models (safe to call multiple times) */
export function registerSeedVisuals(): void {
  if (registered) return;
  registered = true;
  registerItemModelOf((inst) => {
    if (!inst.item.startsWith('nd_seeds_')) return null;
    const crop = inst.item.slice('nd_seeds_'.length);
    return CROP_SET.has(crop) ? `${PREFIX}${crop}` : null;
  });
  registerItemModels(
    (model) => model.startsWith(PREFIX) && CROP_SET.has(model.slice(PREFIX.length)),
    async (model) => {
      const crop = model.slice(PREFIX.length) as CropId;
      const base = await itemGlb('nd_seed_packet');
      if (!base) return null;
      const clone = cloneModel(base);
      dressSeedPacket(clone, crop);
      return clone;
    },
  );
}
