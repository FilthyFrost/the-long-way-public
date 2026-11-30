/**
 * Procedural illustrated engineering blueprints for held unfolded sheets (`bp_sheet:<recipeId>`).
 *
 * Performance & 240fps MergedCar batching contract:
 * - Ground/shelf `bp_*` items keep `model: 'bp_scroll'` (no `ownLook`, 100% batched in MergedCar, +0 draw calls).
 * - Only first-person `HeldThing` resolves `bp_*` to virtual model `bp_sheet:<recipeId>`, registered here via
 *   `registerItemModels` (NEVER `registerItemModelOf`).
 * - Each recipe's 512×384 Prussian-blue CanvasTexture material is rendered lazily ONCE on first equip and cached in
 *   `MAT_CACHE`. The printed face `P_blueprint` is tagged `userData.ownLook = true` so `CarMaterials` preserves it.
 */
import * as THREE from 'three';
import { BLUEPRINT_RECIPES, hits, recipeDef, type Recipe } from '../../../../core/modcar/crafting';
import { surfaceMaterial } from '../../../render/materials';
import { cloneModel, itemGlb, registerItemModels } from '../../assets';

export const BP_SHEET_PREFIX = 'bp_sheet:';

const RECIPE_IDS: ReadonlySet<string> = new Set(BLUEPRINT_RECIPES.map((r) => r.id));
const MAT_CACHE = new Map<string, THREE.Material>();

const W = 512;
const H = 384;

/** Draw dashed dimension line with arrowheads and label between (x0, y0) and (x1, y1) */
function drawDim(g: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number, label: string, off = 0): void {
  g.save();
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const nx = -uy;
  const ny = ux;
  const ax = x0 + nx * off;
  const ay = y0 + ny * off;
  const bx = x1 + nx * off;
  const by = y1 + ny * off;

  // Extension lines
  g.strokeStyle = 'rgba(182, 224, 255, 0.55)';
  g.lineWidth = 1;
  g.setLineDash([]);
  if (Math.abs(off) > 2) {
    g.beginPath();
    g.moveTo(x0, y0);
    g.lineTo(ax + nx * Math.sign(off) * 4, ay + ny * Math.sign(off) * 4);
    g.moveTo(x1, y1);
    g.lineTo(bx + nx * Math.sign(off) * 4, by + ny * Math.sign(off) * 4);
    g.stroke();
  }

  // Main dashed measurement line
  g.strokeStyle = 'rgba(202, 234, 255, 0.8)';
  g.lineWidth = 1.1;
  g.setLineDash([4, 3]);
  g.beginPath();
  g.moveTo(ax, ay);
  g.lineTo(bx, by);
  g.stroke();
  g.setLineDash([]);

  // Arrowheads
  const arrow = (px: number, py: number, dirX: number, dirY: number): void => {
    g.beginPath();
    g.moveTo(px, py);
    g.lineTo(px + dirX * 7 + ny * 3, py + dirY * 7 - nx * 3);
    g.moveTo(px, py);
    g.lineTo(px + dirX * 7 - ny * 3, py + dirY * 7 + nx * 3);
    g.stroke();
  };
  arrow(ax, ay, ux, uy);
  arrow(bx, by, -ux, -uy);

  // Label centered on line
  const mx = (ax + bx) * 0.5;
  const my = (ay + by) * 0.5;
  g.font = '600 10px Consolas, "Courier New", monospace';
  const tw = g.measureText(label).width + 8;
  g.fillStyle = '#194982';
  g.fillRect(mx - tw * 0.5, my - 7, tw, 14);
  g.fillStyle = '#d4eeff';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(label, mx, my);
  g.restore();
}

/** Draw technical white engineering line-art schematic tailored to each blueprint recipe */
function drawSchematic(g: CanvasRenderingContext2D, r: Recipe): void {
  const cx = 216;
  const cy = 204;
  g.save();
  g.translate(cx, cy);
  g.strokeStyle = '#f2f9ff';
  g.fillStyle = 'rgba(218, 240, 255, 0.1)';
  g.lineWidth = 2.4;
  g.lineJoin = 'round';
  g.lineCap = 'round';
  g.textAlign = 'center';
  g.textBaseline = 'middle';

  // Subtle cyan drafting centerlines
  g.save();
  g.strokeStyle = 'rgba(150, 212, 255, 0.34)';
  g.lineWidth = 1;
  g.setLineDash([10, 4, 2, 4]);
  g.beginPath();
  g.moveTo(-148, 0);
  g.lineTo(148, 0);
  g.moveTo(0, -90);
  g.lineTo(0, 90);
  g.stroke();
  g.restore();

  const id = r.id;
  switch (id) {
    case 'crowbar': {
      // Heavy hexagonal pry bar with gooseneck claw & chisel foot
      g.beginPath();
      g.moveTo(-116, 46);
      g.lineTo(-92, 54);
      g.lineTo(-76, 36);
      g.lineTo(74, -22);
      g.quadraticCurveTo(106, -34, 114, -56);
      g.quadraticCurveTo(118, -72, 96, -74);
      g.lineTo(80, -64);
      g.quadraticCurveTo(96, -60, 94, -48);
      g.quadraticCurveTo(88, -36, 66, -28);
      g.lineTo(-82, 28);
      g.lineTo(-98, 42);
      g.closePath();
      g.fill();
      g.stroke();
      // Nail slot detail in claw
      g.lineWidth = 1.5;
      g.beginPath();
      g.moveTo(96, -72);
      g.lineTo(86, -59);
      g.stroke();
      // Knurled grip hatching along shaft
      for (let i = -3; i <= 3; i++) {
        const x = i * 16;
        const y = -x * 0.38 + 4;
        g.beginPath();
        g.moveTo(x - 3, y - 5);
        g.lineTo(x + 3, y + 5);
        g.stroke();
      }
      drawDim(g, -114, 62, 112, -26, 'L=680 mm', 18);
      break;
    }

    case 'jerrycan': {
      // Classic 20L steel jerrycan with triple handle, angled spout & X-stamp
      g.beginPath();
      g.roundRect(-62, -62, 124, 134, 10);
      g.fill();
      g.stroke();
      // Top handle cutouts
      g.beginPath();
      g.roundRect(-48, -78, 96, 22, 6);
      g.stroke();
      g.beginPath();
      g.moveTo(-14, -78);
      g.lineTo(-14, -56);
      g.moveTo(14, -78);
      g.lineTo(14, -56);
      g.stroke();
      // Angled filler neck & cap
      g.beginPath();
      g.moveTo(34, -62);
      g.lineTo(52, -82);
      g.lineTo(66, -72);
      g.lineTo(52, -52);
      g.stroke();
      // Signature X-emboss ribs
      g.lineWidth = 1.8;
      g.beginPath();
      g.moveTo(-42, -32);
      g.lineTo(42, 46);
      g.moveTo(42, -32);
      g.lineTo(-42, 46);
      g.stroke();
      g.beginPath();
      g.strokeRect(-14, -8, 28, 30);
      drawDim(g, -62, 72, 62, 72, 'W=345', 16);
      drawDim(g, -62, -62, -62, 72, 'H=470', -24);
      break;
    }

    case 'tire_kit': {
      // Tire cross-section + patch + T-handle plugger tool
      g.beginPath();
      g.arc(-44, 0, 56, 0, Math.PI * 2);
      g.stroke();
      g.beginPath();
      g.arc(-44, 0, 32, 0, Math.PI * 2);
      g.fill();
      g.stroke();
      // Patch overlay on tire crown
      g.fillStyle = 'rgba(235, 248, 255, 0.25)';
      g.beginPath();
      g.roundRect(-64, -64, 40, 18, 4);
      g.fill();
      g.stroke();
      // T-handle insertion rasp on right
      g.beginPath();
      g.roundRect(42, -56, 74, 16, 4);
      g.fill();
      g.stroke();
      g.beginPath();
      g.moveTo(79, -40);
      g.lineTo(79, 54);
      g.stroke();
      // Spiral rasp teeth
      g.lineWidth = 1.6;
      for (let y = -12; y <= 40; y += 10) {
        g.beginPath();
        g.moveTo(73, y);
        g.lineTo(85, y + 6);
        g.stroke();
      }
      drawDim(g, -100, 62, 12, 62, 'Ø620', 14);
      break;
    }

    case 'roof_rack': {
      // Isometric-style roof basket with longitudinal rails, crossbars & mounting feet
      g.beginPath();
      g.moveTo(-112, -26);
      g.lineTo(76, -54);
      g.lineTo(120, -14);
      g.lineTo(-68, 14);
      g.closePath();
      g.fill();
      g.stroke();
      // Lower deck frame
      g.beginPath();
      g.moveTo(-112, -6);
      g.lineTo(76, -34);
      g.lineTo(120, 6);
      g.lineTo(-68, 34);
      g.closePath();
      g.stroke();
      // Corner vertical posts & cross slats
      for (const [x, y] of [[-112, -26], [76, -54], [120, -14], [-68, 14]] as const) {
        g.beginPath();
        g.moveTo(x, y);
        g.lineTo(x, y + 20);
        g.stroke();
      }
      g.lineWidth = 1.6;
      for (let i = 1; i <= 5; i++) {
        const t = i / 6;
        const x0 = -112 + (76 + 112) * t;
        const y0 = -6 + (-34 + 6) * t;
        g.beginPath();
        g.moveTo(x0, y0);
        g.lineTo(x0 + 44, y0 + 40);
        g.stroke();
      }
      // 4 gutter clamp feet
      g.lineWidth = 2.4;
      for (const [fx, fy] of [[-86, 18], [40, -1], [-46, 36], [84, 16]] as const) {
        g.beginPath();
        g.moveTo(fx, fy);
        g.lineTo(fx, fy + 22);
        g.lineTo(fx - 10, fy + 26);
        g.stroke();
      }
      drawDim(g, -112, 54, 120, 54, 'L=1650 mm', 12);
      break;
    }

    case 'flashlight': {
      // Knurled barrel, flared bezel reflector & beam cone
      g.beginPath();
      g.roundRect(-118, -20, 128, 40, 6);
      g.fill();
      g.stroke();
      // Switch button
      g.strokeRect(-26, -28, 22, 8);
      // Flared head
      g.beginPath();
      g.moveTo(10, -20);
      g.lineTo(52, -38);
      g.lineTo(66, -38);
      g.lineTo(66, 38);
      g.lineTo(52, 38);
      g.lineTo(10, 20);
      g.closePath();
      g.fill();
      g.stroke();
      // Knurling lines
      g.lineWidth = 1.3;
      for (let x = -102; x <= -40; x += 12) {
        g.beginPath();
        g.moveTo(x, -16);
        g.lineTo(x + 8, 16);
        g.moveTo(x + 8, -16);
        g.lineTo(x, 16);
        g.stroke();
      }
      // Beam rays (dashed)
      g.setLineDash([6, 4]);
      g.strokeStyle = 'rgba(218, 242, 255, 0.78)';
      g.beginPath();
      g.moveTo(72, -28);
      g.lineTo(132, -56);
      g.moveTo(72, 0);
      g.lineTo(138, 0);
      g.moveTo(72, 28);
      g.lineTo(132, 56);
      g.stroke();
      g.setLineDash([]);
      drawDim(g, -118, 46, 66, 46, '240 mm', 14);
      break;
    }

    case 'engine_kit': {
      // Piston + double-ended spanner + spark plug schematic
      // Piston on left
      g.beginPath();
      g.roundRect(-108, -56, 66, 60, 4);
      g.fill();
      g.stroke();
      // Compression rings
      g.lineWidth = 1.5;
      for (const ry of [-44, -36, -28]) {
        g.beginPath();
        g.moveTo(-108, ry);
        g.lineTo(-42, ry);
        g.stroke();
      }
      // Wrist pin + connecting rod
      g.beginPath();
      g.arc(-75, -10, 10, 0, Math.PI * 2);
      g.stroke();
      g.lineWidth = 2.4;
      g.beginPath();
      g.moveTo(-81, 0);
      g.lineTo(-86, 56);
      g.lineTo(-64, 56);
      g.lineTo(-69, 0);
      g.stroke();
      g.beginPath();
      g.arc(-75, 58, 14, 0, Math.PI * 2);
      g.stroke();
      // Open-end wrench angled on right
      g.save();
      g.translate(46, 2);
      g.rotate(-0.55);
      g.beginPath();
      g.roundRect(-62, -9, 124, 18, 4);
      g.fill();
      g.stroke();
      g.beginPath();
      g.arc(-68, 0, 18, 0.55, Math.PI * 2 - 0.55);
      g.stroke();
      g.beginPath();
      g.arc(68, 0, 18, Math.PI + 0.55, Math.PI - 0.55);
      g.stroke();
      g.restore();
      drawDim(g, -108, -68, -42, -68, 'BORE Ø86', -10);
      break;
    }

    case 'charger': {
      // Battery charger unit with ammeter gauge + clamp cables
      g.beginPath();
      g.roundRect(-84, -48, 124, 96, 8);
      g.fill();
      g.stroke();
      // Top carry handle
      g.beginPath();
      g.moveTo(-46, -48);
      g.lineTo(-46, -64);
      g.lineTo(4, -64);
      g.lineTo(4, -48);
      g.stroke();
      // Ammeter dial
      g.beginPath();
      g.arc(-44, -10, 22, 0, Math.PI * 2);
      g.stroke();
      g.beginPath();
      g.moveTo(-44, -10);
      g.lineTo(-32, -24);
      g.stroke();
      // Cooling louvers
      g.lineWidth = 1.6;
      for (let y = -32; y <= 30; y += 12) {
        g.beginPath();
        g.moveTo(-6, y);
        g.lineTo(26, y);
        g.stroke();
      }
      // Lead wires + alligator clips
      g.lineWidth = 2.2;
      g.beginPath();
      g.moveTo(40, -18);
      g.bezierCurveTo(74, -22, 74, -44, 102, -40);
      g.moveTo(40, 18);
      g.bezierCurveTo(74, 22, 74, 44, 102, 40);
      g.stroke();
      // + / - clamp jaws
      for (const [cy2, sym] of [[-40, '+'], [40, '−']] as const) {
        g.beginPath();
        g.moveTo(102, cy2 - 8);
        g.lineTo(124, cy2 - 3);
        g.lineTo(124, cy2 + 3);
        g.lineTo(102, cy2 + 8);
        g.closePath();
        g.stroke();
        g.font = 'bold 14px monospace';
        g.fillStyle = '#f2f9ff';
        g.fillText(sym, 108, cy2 - 14);
      }
      drawDim(g, -84, 56, 40, 56, '12V / 15A', 14);
      break;
    }

    case 'ladder': {
      // Rear door ladder with side rails, rungs & top roof hooks
      g.beginPath();
      g.moveTo(-36, 74);
      g.lineTo(-36, -54);
      g.quadraticCurveTo(-36, -74, -18, -74);
      g.moveTo(36, 74);
      g.lineTo(36, -54);
      g.quadraticCurveTo(36, -74, 54, -74);
      g.stroke();
      for (let y = -44; y <= 60; y += 26) {
        g.beginPath();
        g.roundRect(-36, y - 4, 72, 8, 2);
        g.fill();
        g.stroke();
      }
      // Side profile view on right
      g.lineWidth = 1.6;
      g.beginPath();
      g.moveTo(86, 74);
      g.lineTo(86, -56);
      g.quadraticCurveTo(86, -74, 114, -74);
      g.lineTo(114, -56);
      g.stroke();
      drawDim(g, -36, 74, 36, 74, 'W=360', 14);
      drawDim(g, -54, -74, -54, 74, 'H=1480', -16);
      break;
    }

    case 'moto_rack': {
      // Hitch receiver tongue + transverse wheel channel + front wheel chock
      g.beginPath();
      g.roundRect(-124, 14, 248, 22, 4);
      g.fill();
      g.stroke();
      // Wheel chock hoop on left
      g.beginPath();
      g.moveTo(-108, 14);
      g.lineTo(-96, -42);
      g.lineTo(-68, -42);
      g.lineTo(-60, 14);
      g.stroke();
      // Center hitch beam & gussets
      g.beginPath();
      g.rect(-16, 36, 32, 34);
      g.fill();
      g.stroke();
      g.lineWidth = 1.7;
      g.beginPath();
      g.moveTo(-48, 36);
      g.lineTo(-16, 62);
      g.moveTo(48, 36);
      g.lineTo(16, 62);
      g.stroke();
      // Tie-down arch on right
      g.lineWidth = 2.2;
      g.beginPath();
      g.moveTo(74, 14);
      g.lineTo(94, -26);
      g.lineTo(114, 14);
      g.stroke();
      drawDim(g, -124, -56, 124, -56, 'L=1920 mm', -8);
      break;
    }

    case 'wheel_road': {
      // Concentric tyre, tread ribs, 5-lug steel rim & bolt circle
      g.beginPath();
      g.arc(0, 0, 74, 0, Math.PI * 2);
      g.fill();
      g.stroke();
      g.beginPath();
      g.arc(0, 0, 50, 0, Math.PI * 2);
      g.stroke();
      g.beginPath();
      g.arc(0, 0, 42, 0, Math.PI * 2);
      g.stroke();
      g.beginPath();
      g.arc(0, 0, 14, 0, Math.PI * 2);
      g.stroke();
      // 5 lug bolts + ventilation slots
      for (let i = 0; i < 5; i++) {
        const a = -Math.PI / 2 + (i * Math.PI * 2) / 5;
        g.beginPath();
        g.arc(Math.cos(a) * 24, Math.sin(a) * 24, 4, 0, Math.PI * 2);
        g.stroke();
        const a2 = a + Math.PI / 5;
        g.beginPath();
        g.arc(Math.cos(a2) * 34, Math.sin(a2) * 34, 5.5, 0, Math.PI * 2);
        g.stroke();
      }
      // Dashed PCD circle
      g.save();
      g.setLineDash([4, 3]);
      g.lineWidth = 1.1;
      g.beginPath();
      g.arc(0, 0, 24, 0, Math.PI * 2);
      g.stroke();
      g.restore();
      drawDim(g, -74, 78, 74, 78, 'Ø13" 175/70', 10);
      break;
    }

    case 'bat_std':
    case 'bat_house': {
      // Automotive / deep-cycle house battery elevation
      const wide = id === 'bat_house';
      const bw = wide ? 176 : 148;
      const bh = 96;
      g.beginPath();
      g.roundRect(-bw / 2, -bh / 2 + 10, bw, bh, 6);
      g.fill();
      g.stroke();
      // Top lid
      g.strokeRect(-bw / 2 - 4, -bh / 2 - 2, bw + 8, 16);
      // Terminal posts
      g.strokeRect(-bw / 2 + 20, -bh / 2 - 18, 18, 16);
      g.strokeRect(bw / 2 - 38, -bh / 2 - 18, 18, 16);
      // + and - labels
      g.font = 'bold 16px monospace';
      g.fillStyle = '#f2f9ff';
      g.textAlign = 'center';
      g.fillText('+', -bw / 2 + 29, -bh / 2 - 24);
      g.fillText('−', bw / 2 - 29, -bh / 2 - 24);
      // Lightning bolt in center
      g.beginPath();
      g.moveTo(6, -24);
      g.lineTo(-14, 10);
      g.lineTo(2, 10);
      g.lineTo(-6, 40);
      g.lineTo(16, 4);
      g.lineTo(0, 4);
      g.closePath();
      g.fillStyle = 'rgba(225, 245, 255, 0.25)';
      g.fill();
      g.stroke();
      if (wide) {
        // Bus bars / charge bars for house battery
        g.lineWidth = 1.6;
        for (let i = 0; i < 4; i++) g.strokeRect(-bw / 2 + 14 + i * 14, 34, 10, 12);
      }
      drawDim(g, -bw / 2, bh / 2 + 16, bw / 2, bh / 2 + 16, wide ? '12V 200Ah' : '12V 60Ah', 14);
      break;
    }

    case 'rad_std': {
      // Radiator upper/lower headers, vertical cooling tubes & filler cap
      g.beginPath();
      g.roundRect(-96, -58, 192, 116, 4);
      g.fill();
      g.stroke();
      // Header tanks
      g.strokeRect(-96, -58, 192, 18);
      g.strokeRect(-96, 40, 192, 18);
      // Filler cap on top-right
      g.strokeRect(48, -74, 26, 16);
      g.strokeRect(44, -78, 34, 6);
      // Hose stubs
      g.strokeRect(-114, -52, 18, 14);
      g.strokeRect(96, 38, 18, 14);
      // Cooling core fins
      g.lineWidth = 1.3;
      for (let x = -80; x <= 80; x += 16) {
        g.beginPath();
        g.moveTo(x, -40);
        g.lineTo(x, 40);
        g.stroke();
      }
      for (let y = -28; y <= 28; y += 14) {
        g.beginPath();
        g.moveTo(-90, y);
        g.lineTo(90, y);
        g.stroke();
      }
      drawDim(g, -96, 62, 96, 62, 'CORE 580×360', 14);
      break;
    }

    case 'cot': {
      // Folding camp cot side elevation: taut canvas deck + 3 X-frame scissor legs
      g.beginPath();
      g.roundRect(-120, -34, 240, 14, 4);
      g.fill();
      g.stroke();
      // Pillow roll on left
      g.beginPath();
      g.ellipse(-98, -42, 18, 8, 0, 0, Math.PI * 2);
      g.stroke();
      // Three X-scissor leg pairs
      for (const lx of [-82, 0, 82]) {
        g.beginPath();
        g.moveTo(lx - 24, -20);
        g.lineTo(lx + 24, 52);
        g.moveTo(lx + 24, -20);
        g.lineTo(lx - 24, 52);
        g.stroke();
        g.beginPath();
        g.arc(lx, 16, 4, 0, Math.PI * 2);
        g.stroke();
      }
      // Ground reference line
      g.lineWidth = 1.2;
      g.setLineDash([6, 4]);
      g.beginPath();
      g.moveTo(-132, 52);
      g.lineTo(132, 52);
      g.stroke();
      g.setLineDash([]);
      drawDim(g, -120, 60, 120, 60, 'L=1900 mm', 14);
      break;
    }

    case 'battery': {
      // AA/D dry cell pair with positive nub & voltage marking
      for (const dx of [-36, 36]) {
        g.beginPath();
        g.roundRect(dx - 24, -52, 48, 108, 6);
        g.fill();
        g.stroke();
        g.strokeRect(dx - 10, -64, 20, 12);
        g.lineWidth = 1.5;
        g.beginPath();
        g.moveTo(dx - 24, -22);
        g.lineTo(dx + 24, -22);
        g.stroke();
        g.lineWidth = 2.2;
        g.font = 'bold 16px monospace';
        g.fillStyle = '#f2f9ff';
        g.textAlign = 'center';
        g.fillText('+', dx, -32);
        g.fillText('−', dx, 42);
      }
      drawDim(g, -60, 64, 60, 64, '1.5V × 2', 14);
      break;
    }

    case 'rain_bucket': {
      // Tapered rain collection barrel with bail handle, rim hoops & raindrops
      g.beginPath();
      g.moveTo(-58, -44);
      g.lineTo(-44, 64);
      g.lineTo(44, 64);
      g.lineTo(58, -44);
      g.closePath();
      g.fill();
      g.stroke();
      // Top rim ellipse
      g.beginPath();
      g.ellipse(0, -44, 58, 12, 0, 0, Math.PI * 2);
      g.stroke();
      // Reinforcement bands
      g.lineWidth = 1.6;
      g.beginPath();
      g.moveTo(-53, -8);
      g.lineTo(53, -8);
      g.moveTo(-48, 30);
      g.lineTo(48, 30);
      g.stroke();
      // Raindrop arrows entering top
      g.lineWidth = 1.8;
      for (const rx of [-26, 0, 26]) {
        g.beginPath();
        g.moveTo(rx, -84);
        g.lineTo(rx, -62);
        g.lineTo(rx - 4, -68);
        g.moveTo(rx, -62);
        g.lineTo(rx + 4, -68);
        g.stroke();
      }
      drawDim(g, -58, 70, 58, 70, 'CAP 20L', 12);
      break;
    }

    case 'shovel': {
      // D-handle, long straight shaft, socket & pointed digging blade
      // D-handle on left
      g.beginPath();
      g.moveTo(-124, -14);
      g.lineTo(-102, -14);
      g.lineTo(-92, 0);
      g.lineTo(-102, 14);
      g.lineTo(-124, 14);
      g.closePath();
      g.stroke();
      // Shaft
      g.beginPath();
      g.rect(-92, -5, 134, 10);
      g.fill();
      g.stroke();
      // Pointed spade blade on right
      g.beginPath();
      g.moveTo(42, -28);
      g.lineTo(94, -26);
      g.quadraticCurveTo(126, -12, 134, 0);
      g.quadraticCurveTo(126, 12, 94, 26);
      g.lineTo(42, 28);
      g.closePath();
      g.fill();
      g.stroke();
      // Center spine rib
      g.lineWidth = 1.6;
      g.beginPath();
      g.moveTo(42, 0);
      g.lineTo(106, 0);
      g.stroke();
      drawDim(g, -124, 42, 134, 42, 'L=1180 mm', 14);
      break;
    }

    case 'creel': {
      // Woven fishing creel basket with hinged lid & shoulder strap
      g.beginPath();
      g.moveTo(-76, -32);
      g.lineTo(76, -32);
      g.lineTo(66, 56);
      g.quadraticCurveTo(0, 68, -66, 56);
      g.closePath();
      g.fill();
      g.stroke();
      // Hinged lid & fish slot
      g.strokeRect(-80, -46, 160, 14);
      g.strokeRect(-22, -42, 44, 6);
      // Woven lattice lines
      g.lineWidth = 1.2;
      for (let x = -56; x <= 56; x += 22) {
        g.beginPath();
        g.moveTo(x, -32);
        g.lineTo(x * 0.88, 58);
        g.stroke();
      }
      for (let y = -12; y <= 40; y += 18) {
        g.beginPath();
        g.moveTo(-72, y);
        g.lineTo(72, y);
        g.stroke();
      }
      // Strap arc
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(-66, -46);
      g.quadraticCurveTo(0, -88, 66, -46);
      g.stroke();
      drawDim(g, -76, 70, 76, 70, 'W=340', 10);
      break;
    }

    case 'spoon': {
      // Teardrop metal spoon lure with split rings & treble hook
      g.beginPath();
      g.moveTo(-90, 0);
      g.bezierCurveTo(-50, -34, 24, -26, 46, 0);
      g.bezierCurveTo(24, 26, -50, 34, -90, 0);
      g.fill();
      g.stroke();
      // Concave inner dish contour
      g.lineWidth = 1.4;
      g.beginPath();
      g.ellipse(-28, 0, 38, 12, 0, 0, Math.PI * 2);
      g.stroke();
      // Split rings
      g.lineWidth = 2;
      g.beginPath();
      g.arc(-98, 0, 7, 0, Math.PI * 2);
      g.stroke();
      g.beginPath();
      g.arc(54, 0, 7, 0, Math.PI * 2);
      g.stroke();
      // Treble hook
      g.beginPath();
      g.moveTo(61, 0);
      g.lineTo(106, 0);
      g.moveTo(106, 0);
      g.quadraticCurveTo(114, -22, 90, -24);
      g.lineTo(96, -16);
      g.moveTo(106, 0);
      g.quadraticCurveTo(114, 22, 90, 24);
      g.lineTo(96, 16);
      g.stroke();
      drawDim(g, -90, 44, 108, 44, 'L=85 / 18g', 12);
      break;
    }

    case 'hitch_ball': {
      // Receiver tube, tongue plate & 50mm tow ball
      g.beginPath();
      g.rect(-108, -10, 126, 26);
      g.fill();
      g.stroke();
      // Hitch pin hole
      g.beginPath();
      g.arc(-84, 3, 6, 0, Math.PI * 2);
      g.stroke();
      // Drop tongue + flange
      g.beginPath();
      g.moveTo(18, -10);
      g.lineTo(86, -10);
      g.lineTo(86, 12);
      g.lineTo(18, 16);
      g.closePath();
      g.fill();
      g.stroke();
      // Tow ball stem & sphere
      g.strokeRect(50, -30, 18, 20);
      g.beginPath();
      g.arc(59, -48, 22, 0, Math.PI * 2);
      g.fill();
      g.stroke();
      // Nut underneath
      g.strokeRect(46, 12, 26, 14);
      drawDim(g, 37, -76, 81, -76, 'Ø50 mm', -8);
      break;
    }

    case 'rod_swift':
    case 'rod_pro':
    case 'rod_sea':
    case 'rod_heron': {
      // Multi-section tapered fishing rod blank, line guides & spinning/boat reel
      // Cork butt & reel seat
      g.beginPath();
      g.moveTo(-128, 42);
      g.lineTo(-68, 24);
      g.lineTo(-64, 32);
      g.lineTo(-124, 52);
      g.closePath();
      g.fill();
      g.stroke();
      // Tapered graphite blank curving gracefully upward-right
      g.lineWidth = 2.8;
      g.beginPath();
      g.moveTo(-66, 28);
      g.quadraticCurveTo(32, -8, 126, -64);
      g.stroke();
      // Line guides along blank
      g.lineWidth = 1.6;
      for (const [gx, gy, gr] of [[-24, 14, 7], [22, -4, 6], [64, -24, 5], [98, -44, 4], [126, -64, 3.5]] as const) {
        g.beginPath();
        g.moveTo(gx, gy);
        g.lineTo(gx + 3, gy + gr + 4);
        g.stroke();
        g.beginPath();
        g.arc(gx + 3, gy + gr + 7, gr * 0.65, 0, Math.PI * 2);
        g.stroke();
      }
      // Spinning reel under seat
      g.lineWidth = 2.2;
      g.beginPath();
      g.moveTo(-80, 36);
      g.lineTo(-76, 56);
      g.stroke();
      g.beginPath();
      g.arc(-66, 62, 16, 0, Math.PI * 2);
      g.fill();
      g.stroke();
      // Dashed fishing line down from tip
      g.setLineDash([4, 4]);
      g.lineWidth = 1.2;
      g.beginPath();
      g.moveTo(126, -64);
      g.lineTo(126, 36);
      g.stroke();
      g.setLineDash([]);
      // Distinct tier watermark
      g.font = 'bold 11px monospace';
      g.fillStyle = '#c8eaff';
      g.textAlign = 'left';
      const spec = id === 'rod_sea' ? 'HEAVY 3.6m' : id === 'rod_heron' ? 'NIGHT 3.0m' : id === 'rod_pro' ? 'PRO 2.7m' : 'CARBON 2.4m';
      g.fillText(spec, -124, -56);
      break;
    }

    case 'grinder': {
      // Angle grinder body, side handle, wheel guard & abrasive disc
      g.beginPath();
      g.roundRect(-114, -18, 126, 36, 10);
      g.fill();
      g.stroke();
      // Gear head
      g.beginPath();
      g.roundRect(12, -26, 44, 48, 8);
      g.fill();
      g.stroke();
      // Auxiliary top/side handle
      g.beginPath();
      g.roundRect(18, -72, 14, 46, 4);
      g.stroke();
      // Guard hood & spinning disc
      g.beginPath();
      g.arc(44, 34, 46, Math.PI, 0);
      g.stroke();
      g.beginPath();
      g.ellipse(44, 38, 52, 12, 0, 0, Math.PI * 2);
      g.fill();
      g.stroke();
      // Vent slots
      g.lineWidth = 1.4;
      for (let x = -98; x <= -64; x += 8) {
        g.beginPath();
        g.moveTo(x, -10);
        g.lineTo(x, 10);
        g.stroke();
      }
      drawDim(g, -8, 62, 96, 62, 'DISC Ø125', 14);
      break;
    }

    case 'polisher': {
      // Orbital buffer body, D-handle & plush foam pad
      g.beginPath();
      g.roundRect(-84, -36, 134, 42, 12);
      g.fill();
      g.stroke();
      // Arch handle on top
      g.beginPath();
      g.moveTo(-54, -36);
      g.quadraticCurveTo(-54, -68, -14, -68);
      g.lineTo(24, -68);
      g.quadraticCurveTo(44, -68, 44, -36);
      g.stroke();
      // Backing plate & orbital foam pad
      g.beginPath();
      g.roundRect(-42, 6, 114, 14, 3);
      g.stroke();
      g.beginPath();
      g.roundRect(-52, 20, 134, 28, 10);
      g.fill();
      g.stroke();
      // Spin arrows
      g.lineWidth = 1.4;
      g.setLineDash([4, 3]);
      g.beginPath();
      g.ellipse(15, 58, 58, 10, 0, 0, Math.PI * 2);
      g.stroke();
      g.setLineDash([]);
      drawDim(g, -52, 68, 82, 68, 'PAD Ø180', 12);
      break;
    }

    case 'wall_shelf': {
      // Floating shelf board with dual triangular wall brackets
      g.beginPath();
      g.roundRect(-116, -34, 232, 18, 3);
      g.fill();
      g.stroke();
      // Dual L-brackets with diagonal gussets
      for (const bx of [-74, 74]) {
        g.beginPath();
        g.moveTo(bx - 8, -16);
        g.lineTo(bx - 8, 52);
        g.lineTo(bx + 8, 52);
        g.lineTo(bx + 8, -16);
        g.closePath();
        g.fill();
        g.stroke();
        // Screw circles
        g.beginPath();
        g.arc(bx, 6, 3.5, 0, Math.PI * 2);
        g.arc(bx, 34, 3.5, 0, Math.PI * 2);
        g.stroke();
      }
      drawDim(g, -116, -46, 116, -46, 'L=800 mm', -10);
      break;
    }

    case 'pegboard': {
      // Perforated tool pegboard grid + wrench & hammer silhouettes
      g.beginPath();
      g.roundRect(-114, -64, 228, 128, 4);
      g.fill();
      g.stroke();
      // Peg holes
      g.fillStyle = 'rgba(215, 240, 255, 0.55)';
      for (let x = -96; x <= 96; x += 24) {
        for (let y = -46; y <= 46; y += 23) {
          g.beginPath();
          g.arc(x, y, 2.2, 0, Math.PI * 2);
          g.fill();
        }
      }
      // Hanging hammer outline (left)
      g.strokeStyle = '#ffffff';
      g.lineWidth = 2.4;
      g.strokeRect(-72, -36, 42, 14);
      g.strokeRect(-55, -22, 10, 62);
      // Hanging wrench outline (right)
      g.strokeRect(36, -24, 12, 62);
      g.beginPath();
      g.arc(42, -32, 14, 0.7, Math.PI * 2 - 0.7);
      g.stroke();
      drawDim(g, -114, 70, 114, 70, '900 × 500', 10);
      break;
    }

    case 'rod_rack': {
      // Twin horizontal wall brackets with semicircular rod cradles
      for (const y of [-38, 22]) {
        g.beginPath();
        g.roundRect(-112, y, 224, 20, 4);
        g.fill();
        g.stroke();
        for (let x = -80; x <= 80; x += 40) {
          g.beginPath();
          g.arc(x, y, 10, 0, Math.PI);
          g.stroke();
        }
      }
      // Dashed vertical rod outlines held in slots
      g.setLineDash([5, 4]);
      g.lineWidth = 1.4;
      for (const x of [-80, -40, 0, 40, 80]) {
        g.beginPath();
        g.moveTo(x, -68);
        g.lineTo(x, 66);
        g.stroke();
      }
      g.setLineDash([]);
      drawDim(g, -112, 68, 112, 68, '5-SLOT RACK', 10);
      break;
    }

    case 'locker': {
      // Double-door steel storage cabinet front elevation with interior shelf dashed lines
      g.beginPath();
      g.roundRect(-78, -74, 156, 148, 4);
      g.fill();
      g.stroke();
      // Center door seam
      g.beginPath();
      g.moveTo(0, -74);
      g.lineTo(0, 74);
      g.stroke();
      // Handles
      g.lineWidth = 2.6;
      g.beginPath();
      g.moveTo(-12, -12);
      g.lineTo(-12, 12);
      g.moveTo(12, -12);
      g.lineTo(12, 12);
      g.stroke();
      // Louver vents at top of both doors
      g.lineWidth = 1.5;
      for (const sx of [-1, 1]) {
        for (let y = -60; y <= -42; y += 6) {
          g.beginPath();
          g.moveTo(sx * 16, y);
          g.lineTo(sx * 60, y);
          g.stroke();
        }
      }
      // Dashed interior shelves
      g.setLineDash([6, 4]);
      g.strokeStyle = 'rgba(190, 232, 255, 0.65)';
      for (const sy of [-20, 26]) {
        g.beginPath();
        g.moveTo(-74, sy);
        g.lineTo(74, sy);
        g.stroke();
      }
      g.setLineDash([]);
      drawDim(g, -78, 78, 78, 78, 'W=840 H=1650', 10);
      break;
    }

    case 'fridge': {
      // Round-top 24-slot 45W mobile refrigerator with curved crown, handle, shelves & status LED
      g.beginPath();
      g.roundRect(-52, -76, 104, 152, [28, 28, 6, 6]);
      g.fill();
      g.stroke();
      g.beginPath();
      g.moveTo(-52, -16);
      g.lineTo(52, -16);
      g.stroke();
      // Door handle & status LED
      g.strokeRect(30, -48, 8, 22);
      g.beginPath();
      g.arc(34, -60, 4, 0, Math.PI * 2);
      g.stroke();
      // Interior shelf dashed hints
      g.setLineDash([4, 3]);
      for (const y of [8, 34, 58]) {
        g.beginPath();
        g.moveTo(-40, y);
        g.lineTo(40, y);
        g.stroke();
      }
      g.setLineDash([]);
      drawDim(g, -52, 84, 52, 84, '24 SLOTS · 45W', 10);
      break;
    }

    case 'hob': {
      // Pure-electric induction hob (450W / 850W) with concentric coil rings & power dial
      g.beginPath();
      g.roundRect(-94, -56, 188, 112, 8);
      g.fill();
      g.stroke();
      // Induction coil zone
      for (const r of [40, 26, 12]) {
        g.beginPath();
        g.arc(-18, 0, r, 0, Math.PI * 2);
        g.stroke();
      }
      // Control panel & rotary dial on right
      g.strokeRect(42, -40, 38, 80);
      g.beginPath();
      g.arc(61, 14, 11, 0, Math.PI * 2);
      g.stroke();
      g.beginPath();
      g.moveTo(61, 14);
      g.lineTo(61, 4);
      g.stroke();
      drawDim(g, -94, 68, 94, 68, '450 / 850W', 10);
      break;
    }

    case 'van_bench': {
      // Compact vehicle workbench with bench vice, top slab, lower shelf & peg backboard
      // Backboard
      g.beginPath();
      g.rect(-104, -74, 208, 60);
      g.stroke();
      // Tabletop slab
      g.beginPath();
      g.roundRect(-114, -14, 228, 16, 3);
      g.fill();
      g.stroke();
      // Legs & lower shelf
      g.strokeRect(-102, 2, 12, 68);
      g.strokeRect(90, 2, 12, 68);
      g.strokeRect(-90, 42, 180, 10);
      // Drawer under top
      g.strokeRect(-72, 2, 100, 22);
      g.beginPath();
      g.moveTo(-34, 13);
      g.lineTo(-10, 13);
      g.stroke();
      // Bench vice mounted on right corner
      g.strokeRect(58, -32, 34, 18);
      g.beginPath();
      g.moveTo(92, -23);
      g.lineTo(116, -23);
      g.moveTo(112, -33);
      g.lineTo(112, -13);
      g.stroke();
      drawDim(g, -114, 76, 114, 76, 'L=1100 mm', 10);
      break;
    }

    case 'metal_detector': {
      // S-shaft, forearm cuff, control box & circular search coil with signal waves
      // Forearm cuff
      g.beginPath();
      g.arc(-96, -42, 16, -0.4, Math.PI + 0.4);
      g.stroke();
      // Control box
      g.strokeRect(-62, -62, 36, 22);
      // S-curve stem
      g.beginPath();
      g.moveTo(-96, -30);
      g.lineTo(-42, -30);
      g.lineTo(64, 44);
      g.stroke();
      // Hand grip
      g.lineWidth = 3;
      g.beginPath();
      g.moveTo(-42, -30);
      g.lineTo(-50, -6);
      g.stroke();
      // Search coil ellipse
      g.lineWidth = 2.4;
      g.beginPath();
      g.ellipse(76, 52, 42, 14, 0, 0, Math.PI * 2);
      g.fill();
      g.stroke();
      g.beginPath();
      g.ellipse(76, 52, 22, 7, 0, 0, Math.PI * 2);
      g.stroke();
      // Detection waves below coil
      g.lineWidth = 1.4;
      g.setLineDash([4, 3]);
      for (const rad of [24, 38]) {
        g.beginPath();
        g.arc(76, 56, rad, 0.35, Math.PI - 0.35);
        g.stroke();
      }
      g.setLineDash([]);
      break;
    }

    case 'roof_solar': {
      // Framed 4x6 photovoltaic solar panel with cell grid & sun rays
      g.beginPath();
      g.roundRect(-114, -56, 228, 118, 4);
      g.fill();
      g.stroke();
      g.strokeRect(-104, -46, 208, 98);
      // Cell grid
      g.lineWidth = 1.3;
      for (let i = 1; i < 6; i++) {
        const x = -104 + (208 * i) / 6;
        g.beginPath();
        g.moveTo(x, -46);
        g.lineTo(x, 52);
        g.stroke();
      }
      for (let j = 1; j < 4; j++) {
        const y = -46 + (98 * j) / 4;
        g.beginPath();
        g.moveTo(-104, y);
        g.lineTo(104, y);
        g.stroke();
      }
      // Corner mounting brackets
      g.lineWidth = 2.2;
      for (const [bx, by] of [[-122, -40], [-122, 34], [114, -40], [114, 34]] as const) {
        g.strokeRect(bx, by, 8, 12);
      }
      drawDim(g, -114, 68, 114, 68, '200W MONO-SI', 12);
      break;
    }

    default: {
      // Generic orthographic isometric blueprint block with dimension callouts
      g.beginPath();
      g.rect(-72, -46, 144, 92);
      g.fill();
      g.stroke();
      g.beginPath();
      g.arc(0, 0, 28, 0, Math.PI * 2);
      g.stroke();
      drawDim(g, -72, 56, 72, 56, 'STD PART', 14);
      break;
    }
  }

  g.restore();
}

/** Lazily generate & cache the 512×384 Prussian-blue CanvasTexture material for one blueprint recipe */
export function blueprintMaterial(recipeId: string): THREE.Material | null {
  const cached = MAT_CACHE.get(recipeId);
  if (cached) return cached;
  if (typeof document === 'undefined' || !RECIPE_IDS.has(recipeId)) return null;

  const r = recipeDef(recipeId);
  const cv = document.createElement('canvas');
  cv.width = W;
  cv.height = H;
  const g = cv.getContext('2d');
  if (!g) return null;

  // 1. Prussian blue blueprint paper backdrop with subtle vignette
  const bg = g.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#1c5394');
  bg.addColorStop(0.55, '#194982');
  bg.addColorStop(1, '#143c6d');
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);

  // 2. 16 px fine subgrid and 64 px main drafting grid
  g.strokeStyle = 'rgba(210, 236, 255, 0.11)';
  g.lineWidth = 1;
  g.beginPath();
  for (let x = 16; x < W; x += 16) {
    if (x % 64 === 0) continue;
    g.moveTo(x + 0.5, 16);
    g.lineTo(x + 0.5, H - 16);
  }
  for (let y = 16; y < H; y += 16) {
    if (y % 64 === 0) continue;
    g.moveTo(16, y + 0.5);
    g.lineTo(W - 16, y + 0.5);
  }
  g.stroke();

  g.strokeStyle = 'rgba(210, 236, 255, 0.24)';
  g.lineWidth = 1.2;
  g.beginPath();
  for (let x = 64; x < W; x += 64) {
    g.moveTo(x + 0.5, 16);
    g.lineTo(x + 0.5, H - 16);
  }
  for (let y = 64; y < H; y += 64) {
    g.moveTo(16, y + 0.5);
    g.lineTo(W - 16, y + 0.5);
  }
  g.stroke();

  // 3. Double-line architectural frame + corner registration marks
  g.strokeStyle = '#e8f5ff';
  g.lineWidth = 2.4;
  g.strokeRect(12, 12, W - 24, H - 24);
  g.strokeStyle = 'rgba(232, 245, 255, 0.72)';
  g.lineWidth = 1.1;
  g.strokeRect(18, 18, W - 36, H - 36);

  // Corner tick marks
  g.strokeStyle = '#ffffff';
  g.lineWidth = 2;
  for (const [cx, cy, sx, sy] of [
    [18, 18, 1, 1],
    [W - 18, 18, -1, 1],
    [18, H - 18, 1, -1],
    [W - 18, H - 18, -1, -1],
  ] as const) {
    g.beginPath();
    g.moveTo(cx, cy + sy * 14);
    g.lineTo(cx, cy);
    g.lineTo(cx + sx * 14, cy);
    g.stroke();
  }

  // 4. Top-left title block: Chinese name, English subtitle, drawing code
  const idx = BLUEPRINT_RECIPES.findIndex((x) => x.id === r.id) + 1;
  const dwgNo = `DWG-${String(idx).padStart(2, '0')}`;
  g.fillStyle = 'rgba(10, 32, 62, 0.58)';
  g.fillRect(24, 24, 294, 62);
  g.strokeStyle = 'rgba(224, 244, 255, 0.78)';
  g.lineWidth = 1.2;
  g.strokeRect(24, 24, 294, 62);

  g.fillStyle = '#ffffff';
  g.textAlign = 'left';
  g.textBaseline = 'top';
  g.font = '800 25px "Microsoft YaHei", "PingFang SC", sans-serif';
  g.fillText(r.name.zh, 34, 30);

  g.fillStyle = '#b9e0ff';
  g.font = '600 11.5px Consolas, "Courier New", monospace';
  g.fillText(`${dwgNo} · ${r.name.en.toUpperCase()}`, 34, 64);

  // 5. Top-right chapter & star rating badge
  const stars = Math.max(1, Math.min(5, r.chapter - 2));
  const starStr = `${'★'.repeat(stars)}${'☆'.repeat(5 - stars)}`;
  g.fillStyle = 'rgba(10, 32, 62, 0.58)';
  g.fillRect(352, 24, 136, 48);
  g.strokeStyle = 'rgba(224, 244, 255, 0.78)';
  g.strokeRect(352, 24, 136, 48);

  g.fillStyle = '#9fe3ff';
  g.font = '700 12px Consolas, "Courier New", monospace';
  g.textAlign = 'right';
  g.fillText(`CH.${r.chapter} · BLUEPRINT`, 478, 31);
  g.fillStyle = '#ffe082';
  g.font = '700 15px "Segoe UI Symbol", sans-serif';
  g.fillText(starStr, 478, 49);

  // 6. Center engineering schematic drawing
  drawSchematic(g, r);

  // 7. Bottom-right Bill of Materials (BOM) title table
  const bx = 342;
  const by = 266;
  const bw = 146;
  const bh = 94;
  g.fillStyle = 'rgba(10, 30, 58, 0.76)';
  g.fillRect(bx, by, bw, bh);
  g.strokeStyle = '#e8f5ff';
  g.lineWidth = 1.6;
  g.strokeRect(bx, by, bw, bh);
  // Table header band
  g.fillStyle = 'rgba(140, 205, 255, 0.22)';
  g.fillRect(bx, by, bw, 22);
  g.beginPath();
  g.moveTo(bx, by + 22);
  g.lineTo(bx + bw, by + 22);
  g.stroke();

  g.fillStyle = '#d4eeff';
  g.font = '700 11.5px "Microsoft YaHei", "PingFang SC", sans-serif';
  g.textAlign = 'left';
  g.textBaseline = 'middle';
  g.fillText('材料清单 · BOM', bx + 8, by + 11);

  const scrap = r.cost.scrap ?? 0;
  const comp = r.cost.components ?? 0;
  const blows = hits(r.cost);
  let rowY = by + 38;
  g.font = '700 14px "Microsoft YaHei", "PingFang SC", sans-serif';
  if (scrap > 0) {
    g.fillStyle = '#e8f5ff';
    g.textAlign = 'left';
    g.fillText('废料', bx + 10, rowY);
    g.fillStyle = '#ffe082';
    g.textAlign = 'right';
    g.fillText(`×${scrap}`, bx + bw - 10, rowY);
    rowY += 23;
  }
  if (comp > 0) {
    g.fillStyle = '#e8f5ff';
    g.textAlign = 'left';
    g.fillText('元件', bx + 10, rowY);
    g.fillStyle = '#8ef0ff';
    g.textAlign = 'right';
    g.fillText(`×${comp}`, bx + bw - 10, rowY);
    rowY += 23;
  }
  // Divider & hammer count foot inside BOM
  g.strokeStyle = 'rgba(205, 234, 255, 0.4)';
  g.lineWidth = 1;
  g.beginPath();
  g.moveTo(bx + 6, by + bh - 20);
  g.lineTo(bx + bw - 6, by + bh - 20);
  g.stroke();
  g.fillStyle = '#b4dcff';
  g.font = '600 11px Consolas, "Microsoft YaHei", monospace';
  g.textAlign = 'left';
  g.fillText(`锻打 ${blows} 锤`, bx + 10, by + bh - 10);
  g.textAlign = 'right';
  g.fillText('SCALE 1:5', bx + bw - 10, by + bh - 10);

  // 8. Bottom-left drafting scale & quick hint stamp
  g.fillStyle = 'rgba(210, 236, 255, 0.82)';
  g.font = '600 11.5px "Microsoft YaHei", "PingFang SC", sans-serif';
  g.textAlign = 'left';
  g.textBaseline = 'bottom';
  g.fillText('按 [E] 学会图纸 · 任意工作台制造', 26, H - 24);

  const tex = new THREE.CanvasTexture(cv);
  tex.flipY = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;

  const mat = surfaceMaterial({ map: tex, mapEmissive: 0.12, spec: 0.04, side: THREE.DoubleSide, cabinLift: true });
  MAT_CACHE.set(recipeId, mat);
  return mat;
}

/** Bind cached CanvasTexture material onto `P_blueprint` mesh (keeping Blender's planar UVMap intact) */
function dressBlueprintSheet(scene: THREE.Group, recipeId: string): void {
  const mat = blueprintMaterial(recipeId);
  if (!mat) return;
  const face = scene.getObjectByName('P_blueprint');
  if (!face) return;
  face.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    // Preserve native Blender TEXCOORD_0 planar UVMap; only synthesize planar X/Y UVs if somehow missing
    if (!m.geometry.getAttribute('uv')) {
      const geo = m.geometry.clone();
      const pos = geo.getAttribute('position');
      if (pos) {
        let minX = Infinity;
        let maxX = -Infinity;
        let minY = Infinity;
        let maxY = -Infinity;
        for (let i = 0; i < pos.count; i++) {
          const x = pos.getX(i);
          const y = pos.getY(i);
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        }
        const dx = Math.max(1e-5, maxX - minX);
        const dy = Math.max(1e-5, maxY - minY);
        const uv = new Float32Array(pos.count * 2);
        for (let i = 0; i < pos.count; i++) {
          uv[i * 2] = (pos.getX(i) - minX) / dx;
          uv[i * 2 + 1] = (maxY - pos.getY(i)) / dy;
        }
        geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      }
      m.geometry = geo;
    }
    m.material = mat;
    m.userData.ownLook = true;
  });
}

let registered = false;

/** Register virtual `bp_sheet:<recipeId>` held blueprint models (safe to call multiple times) */
export function registerBlueprintVisuals(): void {
  if (registered) return;
  registered = true;
  registerItemModels(
    (model) => model.startsWith(BP_SHEET_PREFIX) && RECIPE_IDS.has(model.slice(BP_SHEET_PREFIX.length)),
    async (model) => {
      const recipeId = model.slice(BP_SHEET_PREFIX.length);
      const base = await itemGlb('bp_sheet');
      if (!base) return null;
      const clone = cloneModel(base);
      dressBlueprintSheet(clone, recipeId);
      return clone;
    },
  );
}

registerBlueprintVisuals();
