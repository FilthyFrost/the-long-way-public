"""
The ND tools (docs/ND/PLAN.md, ND3): Nomad Drive's flashlight, polisher, shovel, metal detector, crowbar, compass,
engine and tyre repair kits, battery charger, its two treasure chests and their keys — in our own design, at its
sizes (Flashlight 0.32 m long, Tool-Polishing 0.43, Shovel 1.2, metal detector 1.0, Crowbar 0.79, Compass 0.21 x 0.16,
engine repair kit 0.39 x 0.26 x 0.16, tire repair kit 0.34 x 0.26 x 0.16, battery charger 0.34 x 0.26 x 0.15, Chest 0.82 x
0.6 x 0.45, Key 0.16):

    blender -b --factory-startup --python tools/blender/build.py -- items/nd_tools [<model>|all] [--look] [--norender]

The junk script's conventions (items/junk.py): origin at the bottom centre, x forward (a long tool lies along x, its
working end forward), resting on z = 0; `paint` and `paint_b` take the item's two colours. What moves is its own
child named as the game's loader keeps it apart (assets.ts RIGID): a chest's LID, a compass's needle KNOB_needle,
the polisher's pad KNOB_pad, the flashlight's switch BUTTON_switch. Markers: M_beam (the flashlight's lens, its +x
the way it shines), M_pad (the polisher's pad face), M_blade (the shovel's cutting edge), M_coil (the detector's
coil), M_tip (the crowbar's claw), M_lock (a chest's keyhole), M_clamps (the charger's leads).
"""
import math

import bmesh
from mathutils import Matrix, Vector

from parts import _kit as K
from parts._kit import V, mat4
from items import junk as J
from items import nd_home as H
from items import nd_things as N

OUT = 'public/models/modcar/items'
TAU = math.tau

COLORS = {
    'nd_flashlight': (0xc8372f, 0x2f3236), 'nd_polisher': (0x3e7fb0, 0x2f3236), 'nd_shovel': (0x5d8a34, 0x8a5a3c), 'nd_metal_detector': (0xe8a23a, 0x2f3236),
    'nd_crowbar': (0xc8372f, 0x2f3236), 'nd_compass': (0xc89a46, 0x2f3236), 'nd_engine_kit': (0xc94a24, 0xf0ddb0), 'nd_tire_kit': (0x214266, 0xf4c430),
    'nd_charger': (0x2d4a34, 0x24282c), 'nd_bat_repair': (0x3b6e8c, 0xe8c25a), 'nd_chest_1': (0x8a5a3c, 0x5a5f66), 'nd_chest_2': (0x3e5f8f, 0xd8b04a),
    'nd_key_1': (0x6f7a82, 0x5a5f66), 'nd_key_2': (0xd8b04a, 0xc8372f),
}


# ------------------------------------------------------------------------------------------------ the flashlight

def nd_flashlight(P):
    """A big flashlight (Nomad Drive's Flashlight, 0.32 m): a ribbed barrel (paint) holding its batteries, a wide head
    flaring out to the lens (its glass: lens_head), a rubber tail cap, its switch on top (BUTTON_switch) in a rubber
    boot, a lanyard loop; M_beam at the lens, shining along +x."""
    P.ao_distance = 0.03
    r = 0.022
    prof = [(0.0, -0.15), (r * 0.95, -0.15), (r + 0.002, -0.145), (r + 0.002, -0.12), (r, -0.115), (r, 0.06), (r * 1.15, 0.08), (0.042, 0.13),
            (0.045, 0.14), (0.045, 0.158), (0.04, 0.16), (0.0, 0.16)]
    bm = bmesh.new()
    K.bm_lathe(bm, [(x, z) for (x, z) in prof], segs=24, matrix=Matrix.Translation((0.0, 0.0, 0.045)) @ Matrix.Rotation(math.pi / 2, 4, 'Y'))
    P.mesh('barrel', bm, 'paint', bev=None, sharp=40.0)
    for k in range(9):
        x = -0.1 + k * 0.016
        P.torus('grip_rib', r + 0.0006, 0.0016, loc=(x, 0.0, 0.045), material='paint', axis='X', segs=20, rsegs=4)
    P.cyl('tail', r + 0.003, 0.03, loc=(-0.138, 0.0, 0.045), material='rubber', axis='X', segs=20, bev=0.004)
    P.cyl('bezel', 0.046, 0.012, loc=(0.152, 0.0, 0.045), material='paint_b', axis='X', segs=28, bev=0.003)
    P.cyl('lens', 0.039, 0.004, loc=(0.159, 0.0, 0.045), material='lens_head', axis='X', segs=28, bev=0.001)
    P.cyl('reflector', 0.03, 0.002, loc=(0.1555, 0.0, 0.045), material='chrome', axis='X', segs=24, bev=None)
    P.box('boot', (0.03, 0.022, 0.01), (0.03, 0.0, 0.045 + r + 0.003), 'rubber', bev=0.004)
    since = H.mark_since(P)
    P.box('switch', (0.016, 0.012, 0.006), (0.03, 0.0, 0.045 + r + 0.009), 'paint_b', bev=0.002)
    P.mover('BUTTON_switch', P.statics[since:], (0.03, 0.0, 0.045 + r + 0.006))
    P.torus('lanyard', 0.009, 0.0022, loc=(-0.156, 0.0, 0.045), material='steel', axis='Y', segs=12, rsegs=4)
    P.empty('M_beam', loc=(0.162, 0.0, 0.045))
    P.views = [('a', 35, 25), ('b', 215, 30)]


# ------------------------------------------------------------------------------------------------ the polisher

def nd_polisher(P):
    """A cordless rotary polisher (Nomad Drive's Tool-Polishing, 0.43 m): a long motor body (paint) with its vents and
    the battery pack at the back (paint_b) under a D-handle, a side handle across the front, the gear head turning a
    foam pad underneath (KNOB_pad, the pad's face M_pad)."""
    P.ao_distance = 0.04
    N.soft(P, 'body', (0.24, 0.075, 0.075), (0.0, 0.0, 0.11), 'paint', r=0.025)
    for k in range(4):
        P.box('vent', (0.01, 0.078, 0.004), (-0.06 + k * 0.018, 0.0, 0.135), 'trim', bev=None)
    N.soft(P, 'head', (0.09, 0.08, 0.06), (0.15, 0.0, 0.1), 'paint_b', r=0.015)
    N.soft(P, 'pack', (0.07, 0.08, 0.06), (-0.17, 0.0, 0.07), 'paint_b', r=0.012)
    J.bar(P, 'd_grip', (-0.12, 0.0, 0.15), (-0.21, 0.0, 0.15), 0.03, 0.026, 'rubber', x_hint=(0, 0, 1), bev=0.01)
    P.tube('d_loop', [(-0.21, 0.0, 0.15), (-0.215, 0.0, 0.12), (-0.205, 0.0, 0.1)], 0.012, 'rubber', segs=10, bend=0.4)
    J.bar(P, 'side_handle', (0.15, -0.11, 0.105), (0.15, 0.11, 0.105), 0.026, 0.026, 'rubber', x_hint=(0, 0, 1), bev=0.01)
    P.box('trigger', (0.02, 0.012, 0.016), (-0.14, 0.0, 0.125), 'trim', bev=0.003)
    since = H.mark_since(P)
    P.cyl('backing', 0.065, 0.012, loc=(0.15, 0.0, 0.058), material='trim', segs=28, bev=0.003)
    P.cyl('pad', 0.075, 0.03, loc=(0.15, 0.0, 0.035), material='fabric', segs=32, bev=0.008)
    P.cyl('pad_face', 0.07, 0.004, loc=(0.15, 0.0, 0.019), material='fabric', segs=32, bev=0.002)
    P.mover('KNOB_pad', P.statics[since:], (0.15, 0.0, 0.035))
    P.empty('M_pad', loc=(0.15, 0.0, 0.019))
    P.views = [('a', 35, 25), ('b', 215, 30)]


# ------------------------------------------------------------------------------------------------ the shovel

def nd_shovel(P):
    """A round-point shovel (Nomad Drive's Shovel, 1.2 m): a steel blade (paint) with its tread turned over at the
    top, the socket up the shaft, an ash shaft (wood), a D-grip at its end (paint_b); M_blade at the blade's point."""
    P.ao_distance = 0.05
    L = 1.18
    x0 = -L / 2
    xb = L / 2 - 0.3
    # the blade: a dished outline, the point forward
    pts = []
    for k in range(13):
        t = k / 12
        a = math.pi * (t - 0.5)
        pts.append((xb + 0.06 + 0.24 * math.cos(a) * (1 - 0.25 * abs(math.sin(a))), 0.11 * math.sin(a)))
    pts = [(xb, -0.11)] + pts + [(xb, 0.11)]
    bm = bmesh.new()
    K.bm_prism(bm, [(x, y) for (x, y) in pts], 0.004, matrix=mat4((0.0, 0.0, 0.03)))
    for v in bm.verts:
        v.co.z += 6.0 * (v.co.y ** 2) * 0.9
    P.mesh('blade', bm, 'paint', bev=0.001, segs=1, sharp=30.0)
    P.box('tread', (0.03, 0.22, 0.006), (xb + 0.01, 0.0, 0.034), 'paint', bev=0.002)
    P.cyl('socket', 0.02, 0.16, loc=(xb - 0.05, 0.0, 0.04), material='paint', axis='X', segs=14, bev=0.003, r2=0.016)
    P.cyl('shaft', 0.016, xb - 0.13 - x0, loc=((xb - 0.13 + x0) / 2 + 0.06, 0.0, 0.04), material='wood', axis='X', segs=14, bev=0.003)
    # the D-grip at the end
    P.tube('d', [(x0 + 0.12, 0.0, 0.04), (x0 + 0.06, -0.06, 0.04), (x0, -0.05, 0.04), (x0, 0.05, 0.04), (x0 + 0.06, 0.06, 0.04), (x0 + 0.12, 0.0, 0.04)], 0.011,
           'paint_b', segs=10, bend=0.3)
    P.cyl('d_bar', 0.014, 0.1, loc=(x0, 0.0, 0.04), material='wood', axis='Y', segs=12, bev=0.003)
    P.empty('M_blade', loc=(xb + 0.3, 0.0, 0.03))
    P.views = [('a', 35, 35), ('b', 200, 40)]


# ------------------------------------------------------------------------------------------------ the metal detector

def nd_metal_detector(P):
    """A metal detector (Nomad Drive's metal detector, 1 m): a flat search coil (paint) forward on a jointed shaft (alu)
    to the control box (paint, its dial and its lamp: lens_amber, the needle KNOB_needle), the grip and the arm cuff
    at the back (paint_b); M_coil at the coil's middle."""
    P.ao_distance = 0.05
    # the coil: an elliptical ring with a spoke frame
    cx = 0.36
    for (rx, ry, mat, th) in ((0.13, 0.1, 'paint', 0.014),):
        ring = [(cx + rx * math.cos(a), ry * math.sin(a), 0.012) for a in [k * TAU / 24 for k in range(24)]]
        P.tube('coil', ring, th, mat, segs=10, closed=True)
    P.box('coil_spoke', (0.24, 0.02, 0.008), (cx, 0.0, 0.012), 'paint', bev=0.003)
    P.box('coil_spoke2', (0.02, 0.18, 0.008), (cx, 0.0, 0.012), 'paint', bev=0.003)
    P.box('yoke', (0.03, 0.03, 0.04), (cx - 0.02, 0.0, 0.035), 'trim', bev=0.004)
    # the shaft, bent up to the box
    P.tube('shaft', [(cx - 0.03, 0.0, 0.05), (0.05, 0.0, 0.14), (-0.25, 0.0, 0.25), (-0.42, 0.0, 0.3)], 0.011, 'alu', segs=10, bend=0.2)
    for x, z in ((0.05, 0.14), (-0.15, 0.21)):
        P.cyl('lock', 0.016, 0.03, loc=(x, 0.0, z), material='trim', axis='X', rot=(0, -20, 0), segs=12, bev=0.003)
    # the control box with its dial and lamp, the grip, the cuff
    N.soft(P, 'box', (0.12, 0.07, 0.07), (-0.27, 0.0, 0.29), 'paint', r=0.014)
    P.cyl('dial', 0.024, 0.004, loc=(-0.27, 0.0, 0.327), material='gauge', segs=20, bev=None)
    since = H.mark_since(P)
    P.box('needle', (0.002, 0.02, 0.0015), (-0.27, 0.008, 0.33), 'lens_tail', bev=None)
    P.mover('KNOB_needle', P.statics[since:], (-0.27, 0.0, 0.33))
    P.sphere('lamp', 0.006, loc=(-0.235, 0.022, 0.327), material='lens_amber', u=10, v=6)
    J.bar(P, 'grip', (-0.33, 0.0, 0.3), (-0.4, 0.0, 0.3), 0.03, 0.03, 'rubber', x_hint=(0, 0, 1), bev=0.01)
    P.tube('cuff', [(-0.47, -0.045, 0.33), (-0.48, -0.05, 0.3), (-0.48, 0.0, 0.28), (-0.48, 0.05, 0.3), (-0.47, 0.045, 0.33)], 0.007, 'paint_b', segs=8, bend=0.4)
    P.empty('M_coil', loc=(cx, 0.0, 0.005))
    P.views = [('a', 35, 30), ('b', 200, 35)]


# ------------------------------------------------------------------------------------------------ the crowbar

def nd_crowbar(P):
    """A crowbar (Nomad Drive's Crowbar, 0.79 m): a hexagonal steel bar (paint) with its gooseneck claw curled at one
    end (M_tip at the claw) and a flattened chisel at the other, a band of the second colour as its grip."""
    P.ao_distance = 0.04
    L = 0.72
    pts = [(-L / 2, 0.0, 0.012), (L / 2 - 0.12, 0.0, 0.012), (L / 2 - 0.04, 0.0, 0.025), (L / 2, 0.0, 0.07), (L / 2 - 0.02, 0.0, 0.11), (L / 2 - 0.07, 0.0, 0.115)]
    P.tube('bar', pts, 0.011, 'paint', segs=6, bend=0.35, radius_fn=lambda t: 1.0 - 0.35 * max(0.0, t - 0.8) / 0.2)
    P.box('chisel', (0.05, 0.022, 0.006), (-L / 2 - 0.02, 0.0, 0.008), 'paint', rot=(0, -8, 0), bev=0.002)
    P.box('claw_split', (0.025, 0.004, 0.012), (L / 2 - 0.07, 0.0, 0.118), 'trim', bev=None)
    P.cyl('grip', 0.0125, 0.16, loc=(-L / 2 + 0.12, 0.0, 0.012), material='paint_b', axis='X', segs=6, bev=0.002)
    P.empty('M_tip', loc=(L / 2 - 0.08, 0.0, 0.11))
    P.views = [('a', 35, 30), ('b', 200, 35)]


# ------------------------------------------------------------------------------------------------ the compass

def nd_compass(P):
    """A precision brass pocket field compass (8.8 cm diameter): stepped hollow brass case (paint) with a true
    hollow knurled outer grip ring (never occluding the cavity), lanyard bail at +X (12-o'clock), planar UV-mapped
    P_dial disc for a crisp 512×512 ivory enamel N/E/S/W + 360° degree card, fixed red lubber triangle at +X,
    sculpted floating crimson/silver needle (KNOB_needle), clear glass crystal, and hinged brass sighting lid
    (LID) with internal mirror and vertical aiming hairline."""
    P.ao_distance = 0.014
    R = 0.044
    # Stepped hollow brass circular case (inner cavity recessed cleanly down to z = 0.0085)
    prof = [(0.0, 0.0), (R - 0.004, 0.0), (R, 0.003), (R, 0.0155), (R - 0.0018, 0.0185), (R - 0.0055, 0.0185),
            (R - 0.0055, 0.0085), (0.0, 0.0085)]
    P.lathe('body', prof, loc=(0.0, 0.0, 0.0), material='paint', segs=40, sharp=55.0)
    # HOLLOW knurled dark outer bezel grip ring (only wraps the outer wall R-0.0004 .. R+0.0014; cavity stays 100% open!)
    grip_prof = [(R - 0.0004, 0.0052), (R + 0.0014, 0.0058), (R + 0.0014, 0.0132), (R - 0.0004, 0.0138)]
    P.lathe('grip_band', grip_prof, loc=(0.0, 0.0, 0.0), material='paint_b', segs=40, close='loop', sharp=50.0)
    for k in range(28):
        a = k * TAU / 28
        P.box('knurl', (0.0015, 0.0016, 0.0068), (math.cos(a) * (R + 0.0015), math.sin(a) * (R + 0.0015), 0.0095),
              'paint', rot=(0, 0, math.degrees(a)), bev=None)
    # Top lanyard stem & brass bail ring (+X = 12-o'clock / North sighting axis)
    P.box('stem', (0.009, 0.012, 0.01), (R + 0.003, 0.0, 0.0095), 'paint', bev=0.002)
    P.torus('bail', 0.0088, 0.0021, loc=(R + 0.0125, 0.0, 0.0095), material='paint', segs=20, rsegs=6)
    # Planar UV-mapped recessed dial disc (P_dial: kept separate by RIGID so game assigns 512×512 N/E/S/W 360° CanvasTexture)
    rd = R - 0.0056
    bm = bmesh.new()
    uv_lay = bm.loops.layers.uv.new('UVMap')
    center_v = bm.verts.new((0.0, 0.0, 0.0100))
    ring_v = [bm.verts.new((math.cos(i * TAU / 48) * rd, math.sin(i * TAU / 48) * rd, 0.0100)) for i in range(48)]
    for i in range(48):
        f = bm.faces.new((center_v, ring_v[i], ring_v[(i + 1) % 48]))
        for lp in f.loops:
            co = lp.vert.co
            lp[uv_lay].uv = (0.5 - co.y / (2.0 * rd), 0.5 + co.x / (2.0 * rd))
    dial_obj = P.mesh('dial_face', bm, 'ceramic', sharp=60.0)
    P.mover('P_dial', [dial_obj], (0.0, 0.0, 0.0))
    # Subtle inner brass chapter ring and bold fixed red 12-o'clock lubber triangle at +X rim
    P.torus('chapter_ring', rd - 0.0008, 0.0009, loc=(0.0, 0.0, 0.0106), material='paint', segs=40, rsegs=6)
    P.prism('lubber_n', [(rd - 0.0058, 0.0), (rd + 0.0006, -0.0036), (rd + 0.0006, 0.0036)], 0.0012,
            loc=(0.0, 0.0, 0.0106), material='lens_tail', bev=None)
    # Sculpted 3D floating magnetic needle (KNOB_needle: vivid crimson North arrowhead along +X, bright silver South tail along -X)
    since = H.mark_since(P)
    P.prism('needle_n', [(0.0, -0.0038), (0.0315, 0.0), (0.0, 0.0038)], 0.0016, loc=(0.0, 0.0, 0.0132), material='lens_tail', bev=None)
    P.prism('needle_s', [(0.0, 0.0038), (-0.0295, 0.0), (0.0, -0.0038)], 0.0016, loc=(0.0, 0.0, 0.0132), material='chrome', bev=None)
    P.cyl('pivot_base', 0.0044, 0.0022, loc=(0.0, 0.0, 0.0140), material='paint', segs=16, bev=0.0005)
    P.sphere('pivot_cap', 0.0032, loc=(0.0, 0.0, 0.0153), material='chrome', u=12, v=8, scale=(1, 1, 0.55))
    P.mover('KNOB_needle', P.statics[since:], (0.0, 0.0, 0.0134))
    # Open polished brass bezel lip (no reflective car-windshield glass disc so the enamel N/E/S/W dial stays 100% crisp)
    P.torus('bezel', R - 0.0036, 0.0028, loc=(0.0, 0.0, 0.018), material='paint', segs=40, rsegs=8)
    # Circular protective sighting lid hinged at +X (12-o'clock) with internal mirror and center brass aiming hairline
    since = H.mark_since(P)
    P.cyl('lid', R, 0.0042, loc=(0.0, 0.0, 0.021), material='paint', segs=40, bev=0.0015)
    P.cyl('lid_inlay', R - 0.008, 0.0012, loc=(0.0, 0.0, 0.0232), material='paint_b', segs=36, bev=None)
    P.cyl('mirror', R - 0.007, 0.001, loc=(0.0, 0.0, 0.0189), material='chrome', segs=36, bev=None)
    P.box('mirror_line', (R * 1.55, 0.001, 0.0005), (0.0, 0.0, 0.0183), 'paint', bev=None)
    P.box('lid_catch', (0.0045, 0.014, 0.005), (-R - 0.001, 0.0, 0.0195), 'paint_b', bev=0.001)
    P.mover('LID', P.statics[since:], (R, 0.0, 0.020))
    P.views = [('a', 35, 45), ('b', 160, 40)]


# ------------------------------------------------------------------------------------------------ tactical pouches (repair kits & charger)

def _pouch_ring_yz(w, h, r, z_bot, seg=5):
    """Counter-clockwise 2D rounded rectangle [(y, z)] sitting on z = z_bot (width w in Y, height h in Z)."""
    zc = z_bot + h / 2.0
    return [(y, zc + z) for (y, z) in K.rounded_rect(w, h, r, seg=seg)]


def _zip_perimeter(W, Hh, rc, z_start_frac=0.22):
    """Open 2D polyline [(y, z)] tracing the pouch gusset perimeter up the -Y side, across the top, and down +Y."""
    hw = W / 2.0
    z0 = Hh * z_start_frac
    pts = []
    # Up the -Y side from z0 to Hh - rc
    n_side = 5
    for i in range(n_side):
        pts.append((-hw, z0 + (Hh - rc - z0) * i / n_side))
    # Top-left (-Y, +Z) corner arc: 180 -> 90 deg
    for i in range(7):
        a = math.radians(180.0 - 90.0 * i / 6)
        pts.append((-hw + rc + rc * math.cos(a), Hh - rc + rc * math.sin(a)))
    # Top straight from -hw + rc to +hw - rc
    n_top = 8
    for i in range(1, n_top):
        pts.append((-hw + rc + (W - 2.0 * rc) * i / n_top, Hh))
    # Top-right (+Y, +Z) corner arc: 90 -> 0 deg
    for i in range(7):
        a = math.radians(90.0 - 90.0 * i / 6)
        pts.append((hw - rc + rc * math.cos(a), Hh - rc + rc * math.sin(a)))
    # Down the +Y side from Hh - rc to z0
    for i in range(1, n_side + 1):
        pts.append((hw, Hh - rc - (Hh - rc - z0) * i / n_side))
    return pts


def _sample_polyline(pts, n_samples):
    """Uniformly resample a 2D polyline into [(p, tangent, outward_normal)] along arc length."""
    segs = [math.hypot(b[0] - a[0], b[1] - a[1]) for a, b in zip(pts[:-1], pts[1:])]
    cum = [0.0]
    for s in segs:
        cum.append(cum[-1] + s)
    total = cum[-1] or 1.0
    out = []
    for k in range(n_samples):
        u = total * k / max(1, n_samples - 1)
        idx = 0
        while idx < len(segs) - 1 and cum[idx + 1] < u:
            idx += 1
        frac = (u - cum[idx]) / max(segs[idx], 1e-9)
        a, b = pts[idx], pts[idx + 1]
        py = a[0] + (b[0] - a[0]) * frac
        pz = a[1] + (b[1] - a[1]) * frac
        ty = (b[0] - a[0]) / max(segs[idx], 1e-9)
        tz = (b[1] - a[1]) / max(segs[idx], 1e-9)
        # Polyline goes clockwise (-Y -> top -> +Y), so outward normal in (Y, Z) is (-tz, ty)
        ny, nz = -tz, ty
        out.append(((py, pz), (ty, tz), (ny, nz)))
    return out


def tactical_pouch(P, D, W, Hh, piping_mat='trim', handle_mat='trim', handle_grip_mat='paint_b',
                   zip_x_frac=0.14, pull_style='tab', pull_t=(0.30, 0.70), d_rings=True):
    """High-detail rounded zippered tactical tool pouch resting cleanly on z = 0.000:
    soft pillowed multi-station body (paint), stitched perimeter piping seams, raised metallic
    zipper track with individual sculpted teeth + dual zipper sliders/pulls, top reinforced webbing
    carry handle, side metallic D-rings, and low-profile rubber base skid strips.
    Returns front face X coordinate (+D/2)."""
    rc = min(W, Hh) * 0.18
    r_edge = min(0.022, D * 0.17)
    z_skid = 0.003

    # ---- 1. Low-profile rubber bottom skid strips (resting strictly on z = 0.000) ----
    for sx in (-1, 1):
        P.box('skid', (0.016, W * 0.62, z_skid), (sx * (D * 0.25), 0.0, z_skid / 2.0), 'rubber', bev=None)

    # ---- 2. Softly pillowed multi-station rounded pouch body (X from -D/2 to +D/2) ----
    # Each station tapers smoothly around the front & back rounded shoulders (r_edge)
    stations = [
        (-1.00, 1.00, 0.0018),
        (-0.97, 0.72, 0.0000),
        (-0.91, 0.42, 0.0000),
        (-0.82, 0.18, 0.0000),
        (-0.70, 0.04, 0.0000),
        (-0.42, 0.00, 0.0000),
        (0.00, -0.02, 0.0000),
        (0.42, 0.00, 0.0000),
        (0.70, 0.04, 0.0000),
        (0.82, 0.18, 0.0000),
        (0.91, 0.42, 0.0000),
        (0.97, 0.72, 0.0000),
        (1.00, 1.00, 0.0018),
    ]
    rings = []
    for xf, inset_k, puff in stations:
        x = xf * (D / 2.0) + (puff if xf > 0 else (-puff if xf < 0 else 0.0))
        ins = r_edge * inset_k
        wi = max(0.02, W - 2.0 * ins)
        hi = max(0.02, Hh - z_skid - 1.65 * ins)
        ri = max(0.006, rc - ins * 0.65)
        zb = z_skid + ins * 0.65
        pts = _pouch_ring_yz(wi, hi, ri, zb, seg=5)
        # Subtle plump bag weight sag near lower flanks on central gusset stations
        sag = 0.0032 * max(0.0, 1.0 - abs(xf) * 1.15)
        ring = []
        for (py, pz) in pts:
            wt = max(0.0, 1.0 - abs((pz - z_skid) / max(Hh, 1e-4) - 0.28) * 1.6)
            py2 = py * (1.0 + sag / max(W / 2.0, 1e-4) * wt)
            ring.append((x, py2, max(z_skid, pz)))
        rings.append(ring)
    bm_body = bmesh.new()
    K.bm_loft(bm_body, rings, cap_start=True, cap_end=True)
    bmesh.ops.recalc_face_normals(bm_body, faces=bm_body.faces[:])
    P.mesh('pouch_body', bm_body, 'paint', bev=None, sharp=58.0, wn=False)

    # ---- 3. Raised stitched piping seams framing front & back rounded faces ----
    pip_off = D * 0.39
    pip_ins = r_edge * 0.24
    pip_pts = _pouch_ring_yz(W - 2.0 * pip_ins, Hh - z_skid - 1.5 * pip_ins,
                             max(0.008, rc - pip_ins * 0.5), z_skid + pip_ins * 0.6, seg=5)
    for sx in (-1, 1):
        path = [(sx * pip_off, py, pz) for (py, pz) in pip_pts]
        P.tube('piping', path, 0.0036, piping_mat, segs=6, closed=True, sharp=60.0)

    # ---- 4. Perimeter recessed zipper tape + sculpted metallic zipper teeth + dual pulls ----
    zip_x = D * zip_x_frac
    zpoly = _zip_perimeter(W + 0.001, Hh + 0.0005, rc, z_start_frac=0.20)
    zsamples = _sample_polyline(zpoly, 56)
    # Dark fabric zipper tape band hugging the gusset
    tape_path = [(zip_x, py + ny * 0.0014, pz + nz * 0.0014) for (py, pz), _, (ny, nz) in zsamples]
    P.tube('zip_tape', tape_path, 1.0, 'trim',
           profile=[(-0.0095, -0.0018), (0.0095, -0.0018), (0.0095, 0.0022), (-0.0095, 0.0022)],
           bend=0.0, caps=True, sharp=40.0)
    # Interlocking sculpted metallic zipper teeth batched into one clean bmesh
    bm_teeth = bmesh.new()
    for i, ((py, pz), (ty, tz), (ny, nz)) in enumerate(zsamples[1:-1]):
        stag = 0.0016 if (i % 2 == 0) else -0.0016
        c = V((zip_x + stag, py + ny * 0.0030, pz + nz * 0.0030))
        # Frame: local Z along outward normal (0, ny, nz), local X along +X
        fr = K.frame_from_z((0.0, ny, nz), (1.0, 0.0, 0.0))
        K.bm_cube(bm_teeth, (0.0046, 0.0034, 0.0032), Matrix.Translation(c) @ fr)
    bmesh.ops.recalc_face_normals(bm_teeth, faces=bm_teeth.faces[:])
    P.mesh('zip_teeth', bm_teeth, 'alu', bev=None, sharp=35.0)
    # Dual sculpted zipper sliders & pulls perched along upper perimeter
    for pt in pull_t:
        idx = max(2, min(len(zsamples) - 3, int(round(pt * (len(zsamples) - 1)))))
        (py, pz), (ty, tz), (ny, nz) = zsamples[idx]
        c = V((zip_x, py + ny * 0.0045, pz + nz * 0.0045))
        fr = K.frame_from_z((0.0, ny, nz), (1.0, 0.0, 0.0))
        bm_sl = bmesh.new()
        K.bm_cube(bm_sl, (0.012, 0.016, 0.0065), Matrix.Translation(c) @ fr)
        P.mesh('zip_slider', bm_sl, 'steel', bev=0.0015, segs=1)
        # Pull tab / paracord loop hanging cleanly outward/downward from the slider
        out_dir = V((0.22, ny * 0.7, nz * 0.7 - 0.55)).normalized()
        p0 = c + V((0.0, ny * 0.003, nz * 0.003))
        if pull_style == 'paracord':
            p1 = p0 + out_dir * 0.022
            p2 = p1 + V((0.008, 0.0, -0.012))
            P.tube('zip_cord_r', [p0, p1 + V((0.0, 0.003, 0.0)), p2], 0.0022, 'lens_tail', segs=6, bend=0.006)
            P.tube('zip_cord_w', [p0, p1 + V((0.0, -0.003, 0.0)), p2], 0.0022, 'paint_b', segs=6, bend=0.006)
            P.cyl('zip_toggle', 0.0052, 0.012, loc=tuple(p2), material='trim', axis=out_dir, segs=10, bev=0.0015)
        else:
            p1 = p0 + out_dir * 0.020
            J.bar(P, 'zip_pull', p0, p1, 0.009, 0.0038, 'trim', x_hint=(1, 0, 0), bev=0.0012)
            P.sphere('zip_pull_tip', 0.0045, loc=tuple(p1), material=handle_grip_mat, u=8, v=5, scale=(0.7, 1.1, 1.0))

    # ---- 5. Top reinforced webbing carry handle (behind zipper line) ----
    hx = -D * 0.14
    hy = min(W * 0.25, 0.072)
    for sy in (-1, 1):
        P.box('handle_patch', (0.028, 0.024, 0.005), (hx, sy * hy, Hh + 0.0015), handle_mat, bev=0.0015, segs=1)
        P.cyl('handle_rivet', 0.0032, 0.0025, loc=(hx, sy * hy, Hh + 0.0045), material='alu', segs=10, bev=None)
    h_pts = [
        (hx, -hy, Hh + 0.002),
        (hx, -hy * 0.92, Hh + 0.026),
        (hx, -hy * 0.45, Hh + 0.034),
        (hx, 0.0, Hh + 0.035),
        (hx, hy * 0.45, Hh + 0.034),
        (hx, hy * 0.92, Hh + 0.026),
        (hx, hy, Hh + 0.002),
    ]
    P.tube('carry_handle', h_pts, 1.0, handle_mat,
           profile=[(-0.012, -0.0032), (0.012, -0.0032), (0.012, 0.0032), (-0.012, 0.0032)],
           bend=0.014, caps=True, sharp=45.0)
    # Padded center grip wrap on carry handle
    N.soft(P, 'handle_grip', (0.028, hy * 0.95, 0.012), (hx, 0.0, Hh + 0.035), handle_grip_mat, r=0.0045)

    # ---- 6. Side metallic D-rings & stitched anchor tabs ----
    if d_rings:
        dz = Hh * 0.72
        for sy in (-1, 1):
            P.box('dring_tab', (0.024, 0.008, 0.020), (hx, sy * (W / 2.0 + 0.002), dz), handle_mat, bev=0.002, segs=1)
            P.torus('dring', 0.011, 0.0026, loc=(hx, sy * (W / 2.0 + 0.011), dz - 0.006),
                    material='steel', axis='X', segs=16, rsegs=6)

    return D / 2.0 + 0.0018


def _alligator_clamp(P, root_pos, yaw_deg, pitch_deg, roll_deg, boot_mat):
    """Sculpted copper/brass toothed alligator battery clamp (~8.5 cm long) with rubber handle boots,
    metallic hinge pivot, coil spring, and dual articulated sawtooth jaws held slightly ajar.
    Returns world position of the rear handle wire entry point so jumper cables mate seamlessly."""
    m = mat4(root_pos, (roll_deg, pitch_deg, yaw_deg))
    # Rear insulated rubber grip handles (splaying slightly back toward -Z local, jaws pointing +Z local)
    for s in (-1, 1):
        # Rubber boot handle arm
        bm_h = bmesh.new()
        K.bm_cube(bm_h, (0.0115, 0.0095, 0.040),
                  m @ mat4((0.0, s * 0.008, -0.018), (s * 9.0, 0.0, 0.0)))
        P.mesh('clamp_boot', bm_h, boot_mat, bev=0.0026, segs=2)
        # Flared finger grip rib on outer handle
        bm_r = bmesh.new()
        K.bm_cube(bm_r, (0.0135, 0.0048, 0.013),
                  m @ mat4((0.0, s * 0.0125, -0.028), (s * 12.0, 0.0, 0.0)))
        P.mesh('clamp_grip', bm_r, boot_mat, bev=0.0016, segs=1)
        # Sculpted copper/brass metallic jaw plate (cap_oil warm brass tone) held ajar at +-11 deg
        bm_j = bmesh.new()
        jm = m @ mat4((0.0, s * 0.0055, 0.020), (-s * 11.0, 0.0, 0.0))
        K.bm_cube(bm_j, (0.0105, 0.0042, 0.038), jm)
        # Side jaw flanges
        for sx in (-1, 1):
            K.bm_cube(bm_j, (0.0024, 0.0072, 0.033), jm @ Matrix.Translation((sx * 0.0046, -s * 0.0024, 0.003)))
        # 5 sharp triangular sawtooth alligator teeth along inner jaw bite (strictly within local z = -0.019..+0.019)
        for t in range(5):
            zt = -0.011 + t * 0.0064
            for sx in (-1, 1):
                K.bm_prism(bm_j, [(-0.0025, 0.0), (0.0025, 0.0), (0.0, -s * 0.0046)], 0.0020,
                           matrix=jm @ mat4((sx * 0.0044, -s * 0.0040, zt), (0.0, 90.0, 0.0)))
        bmesh.ops.recalc_face_normals(bm_j, faces=bm_j.faces[:])
        P.mesh('clamp_jaw', bm_j, 'cap_oil', bev=None, sharp=35.0)
    # Central steel pivot rivet & spring drum
    bm_p = bmesh.new()
    K.bm_cyl(bm_p, 0.0052, 0.017, segs=12, matrix=m @ Matrix.Translation((0.0, 0.0, 0.002)) @ K.axis_matrix('X'))
    P.mesh('clamp_pivot', bm_p, 'alu', bev=0.001, segs=1)
    return tuple(m @ V((0.0, 0.0, -0.034)))


def nd_charger(P):
    """Forest-green rounded zippered tactical battery charger pouch (~0.15 x 0.33 x 0.23 m):
    dark tactical horizontal front retainer strap, thick coiled bright-red & charcoal-black jumper
    cables strapped visibly across the front, dual sculpted copper/brass toothed alligator clamps
    hanging off the front-left corner, recessed front mini voltage meter (gauge) & status LED."""
    P.ao_distance = 0.045
    D, W, Hh = 0.148, 0.330, 0.226
    fx = tactical_pouch(P, D, W, Hh, piping_mat='trim', handle_mat='trim', handle_grip_mat='paint_b',
                        zip_x_frac=0.14, pull_style='tab', pull_t=(0.24, 0.76))

    # ---- Dark tactical front cable retainer strap & quick-release buckle ----
    sz = 0.136
    N.soft(P, 'retainer_strap', (0.008, W * 0.86, 0.030), (fx + 0.0155, 0.0, sz), 'trim', r=0.0025)
    for sy in (-1, 1):
        P.box('strap_anchor', (0.018, 0.018, 0.034), (fx + 0.007, sy * (W * 0.43), sz), 'paint_b', bev=0.003, segs=1)
        P.cyl('strap_rivet', 0.0035, 0.003, loc=(fx + 0.0165, sy * (W * 0.43), sz), material='alu', axis='X', segs=10, bev=None)
    # Center tactical clasp buckle
    N.soft(P, 'strap_buckle', (0.012, 0.044, 0.036), (fx + 0.019, 0.0, sz), 'paint_b', r=0.003)
    P.box('strap_buckle_bar', (0.004, 0.016, 0.026), (fx + 0.0245, 0.0, sz), 'steel', bev=0.001, segs=1)

    # ---- Dual sculpted copper/brass toothed alligator clamps hanging off front-left (-Y) corner ----
    # Held cleanly off the floor (jaw tips >= 2.2 cm above z = 0), splayed dynamically off the front-left corner
    red_term = _alligator_clamp(P, (fx + 0.022, -0.106, 0.072), yaw_deg=20.0, pitch_deg=155.0, roll_deg=-24.0, boot_mat='lens_tail')
    blk_term = _alligator_clamp(P, (fx + 0.026, -0.146, 0.080), yaw_deg=-8.0, pitch_deg=162.0, roll_deg=-12.0, boot_mat='rubber')
    P.empty('M_clamps', loc=(fx + 0.026, -0.126, 0.068))

    # ---- Thick coiled bright-red (lens_tail) & charcoal-black (rubber) jumper cables across front ----
    # Red positive cable: loops behind the retainer strap in bold S-coils and plugs directly into red clamp
    red_pts = [
        (fx + 0.004, 0.108, 0.174),
        (fx + 0.011, 0.102, 0.125),
        (fx + 0.012, 0.088, 0.056),
        (fx + 0.012, 0.048, 0.048),
        (fx + 0.011, 0.036, 0.122),
        (fx + 0.010, 0.018, 0.174),
        (fx + 0.010, -0.022, 0.174),
        (fx + 0.011, -0.036, 0.122),
        (fx + 0.012, -0.052, 0.056),
        (fx + 0.016, -0.088, 0.070),
        (red_term[0] - 0.002, red_term[1] + 0.004, red_term[2] + 0.008),
        red_term,
    ]
    P.tube('cable_red', red_pts, 0.0068, 'lens_tail', segs=10, bend=0.022)
    # Black negative cable: nested companion coil weaving behind retainer strap directly into black clamp
    blk_pts = [
        (fx + 0.004, 0.084, 0.176),
        (fx + 0.008, 0.072, 0.124),
        (fx + 0.009, 0.062, 0.072),
        (fx + 0.009, 0.014, 0.068),
        (fx + 0.008, 0.004, 0.125),
        (fx + 0.009, -0.012, 0.158),
        (fx + 0.010, -0.058, 0.156),
        (fx + 0.011, -0.080, 0.125),
        (fx + 0.017, -0.118, 0.116),
        (blk_term[0] - 0.002, blk_term[1] + 0.004, blk_term[2] + 0.008),
        blk_term,
    ]
    P.tube('cable_black', blk_pts, 0.0065, 'rubber', segs=10, bend=0.020)

    # ---- Recessed front mini voltage meter (gauge) & status LED (upper-right front corner) ----
    mx, my, mz, mr = fx + 0.002, 0.092, 0.184, 0.0165
    # Housing front face sits at mx + 0.0055, cleanly behind meter_face (mx + 0.0084)
    N.soft(P, 'meter_housing', (0.010, 0.064, 0.044), (mx + 0.0005, my + 0.008, mz), 'trim', r=0.0032)
    # Hollow chrome bezel ring framing the bright ivory gauge face
    P.lathe('meter_bezel', [
        (0.0, -0.003), (mr + 0.0032, -0.003), (mr + 0.0032, 0.0032),
        (mr + 0.0014, 0.0046), (mr - 0.0002, 0.0036), (mr - 0.0002, -0.0018), (0.0, -0.0018),
    ], loc=(mx + 0.0068, my, mz), material='chrome', axis='X', segs=24, sharp=48.0)
    P.cyl('meter_face', mr - 0.0004, 0.0016, loc=(mx + 0.0076, my, mz), material='gauge', axis='X', segs=24, bev=None)
    N._inject_gauge_uv(P, (mx + 0.0084, my, mz), mr - 0.0004, dn=(1.0, 0.0, 0.0))
    # Static voltage needle indicating charged voltage
    P.box('meter_needle', (0.0016, 0.0020, 0.0135), (mx + 0.0096, my + 0.0032, mz + 0.0045),
          'lens_tail', rot=(-36, 0, 0), bev=None)
    P.cyl('meter_cap', 0.0024, 0.0022, loc=(mx + 0.0098, my, mz), material='chrome', axis='X', segs=10, bev=None)
    # Status LED jewel & chrome collar beside mini meter
    P.cyl('led_bezel', 0.0068, 0.005, loc=(mx + 0.0068, my + 0.028, mz + 0.008), material='chrome', axis='X', segs=14, bev=0.001)
    P.sphere('led_core', 0.0046, loc=(mx + 0.0094, my + 0.028, mz + 0.008), material='emit', u=10, v=6)
    P.sphere('led_lens', 0.0054, loc=(mx + 0.0096, my + 0.028, mz + 0.008), material='lens_amber', u=10, v=6)
    P.cyl('mode_btn', 0.0052, 0.005, loc=(mx + 0.0072, my + 0.028, mz - 0.009), material='steel', axis='X', segs=12, bev=0.001)

    P.views = [('a', 35, 22), ('b', 215, 28)]


def nd_tire_kit(P):
    """Navy-blue rounded zippered hard-soft tire repair kit pouch (~0.16 x 0.33 x 0.24 m):
    bold raised warm-yellow (paint_b) 3D treaded tire & 5-spoke wheel emblem centered on the front,
    bold yellow accent stripes, metallic perimeter zipper teeth, and side elastic loops holding a
    sculpted steel/yellow T-handle tire plug reamer tool & dark rubber vulcanizing plug strips."""
    P.ao_distance = 0.045
    D, W, Hh = 0.156, 0.334, 0.236
    fx = tactical_pouch(P, D, W, Hh, piping_mat='trim', handle_mat='trim', handle_grip_mat='paint_b',
                        zip_x_frac=0.16, pull_style='tab', pull_t=(0.22, 0.78))

    # ---- Bold raised warm-yellow (paint_b) front accent stripes ----
    N.soft(P, 'stripe_bot', (0.0045, W * 0.72, 0.016), (fx + 0.0015, 0.0, 0.038), 'paint_b', r=0.002)
    for sy in (-1, 1):
        for k in range(3):
            N.soft(P, 'accent_bar', (0.0042, 0.046 - k * 0.008, 0.012),
                   (fx + 0.0014, sy * (0.104 + k * 0.003), 0.148 - k * 0.024), 'paint_b', r=0.002)

    # ---- Bold raised warm-yellow (paint_b) 3D treaded tire & 5-spoke wheel emblem ----
    cy, cz = 0.0, 0.128
    # Dark high-contrast circular backing medallion inside the tire ring
    P.cyl('emblem_well', 0.056, 0.004, loc=(fx + 0.002, cy, cz), material='trim', axis='X', segs=32, bev=0.001)
    # Chunky 3D tire body ring (paint_b) with recessed dark sidewall groove & low-profile chunky tire treads
    P.torus('emblem_tire', 0.048, 0.0125, loc=(fx + 0.0060, cy, cz), material='paint_b', axis='X', segs=32, rsegs=12)
    P.torus('emblem_sidewall', 0.0465, 0.0022, loc=(fx + 0.0172, cy, cz), material='trim', axis='X', segs=32, rsegs=6)
    # 18 wide chunky low-profile tire shoulder tread lugs hugging the tire torus (reads as tire, not gear!)
    bm_tread = bmesh.new()
    for k in range(18):
        a = k * TAU / 18.0
        ty = cy + math.cos(a) * 0.0565
        tz = cz + math.sin(a) * 0.0565
        K.bm_cube(bm_tread, (0.0145, 0.0072, 0.0128),
                  mat4((fx + 0.0062, ty, tz), (math.degrees(a), 0.0, 0.0)))
    P.mesh('emblem_treads', bm_tread, 'paint_b', bev=0.0015, segs=1)
    # Inner rim ring + 5 sculpted wheel spokes + center hub & lug bolts
    P.torus('emblem_rim', 0.036, 0.0036, loc=(fx + 0.0068, cy, cz), material='paint_b', axis='X', segs=28, rsegs=6)
    bm_sp = bmesh.new()
    for k in range(5):
        a = k * TAU / 5.0 + math.radians(18.0)
        sy2 = cy + math.cos(a) * 0.021
        sz2 = cz + math.sin(a) * 0.021
        K.bm_cube(bm_sp, (0.0055, 0.028, 0.0082),
                  mat4((fx + 0.0062, sy2, sz2), (math.degrees(a), 0.0, 0.0)))
    P.mesh('emblem_spokes', bm_sp, 'paint_b', bev=0.0012, segs=1)
    P.cyl('emblem_hub', 0.0135, 0.0068, loc=(fx + 0.0068, cy, cz), material='paint_b', axis='X', segs=18, bev=0.0015)
    P.cyl('emblem_hub_cap', 0.0055, 0.0080, loc=(fx + 0.0074, cy, cz), material='trim', axis='X', segs=14, bev=None)

    # ---- Side elastic loops (-Y side) holding sculpted steel/yellow T-handle tire plug reamer tool ----
    sy_l = -W / 2.0
    tx = -0.014
    for lz in (0.072, 0.132):
        P.box('reamer_loop', (0.028, 0.022, 0.018), (tx, sy_l - 0.011, lz), 'trim', bev=0.003, segs=1)
    # Ergonomic warm-yellow T-handle grip perched cleanly above the side loops
    P.cyl('reamer_t_bar', 0.0115, 0.092, loc=(tx, sy_l - 0.017, 0.184), material='paint_b', axis='X', segs=16, bev=0.004)
    for sx in (-1, 1):
        P.cyl('reamer_t_grip', 0.0126, 0.022, loc=(tx + sx * 0.027, sy_l - 0.017, 0.184), material='trim', axis='X', segs=14, bev=0.002)
    P.cyl('reamer_t_stem', 0.010, 0.028, loc=(tx, sy_l - 0.017, 0.168), material='paint_b', segs=14, bev=0.002)
    P.cyl('reamer_collar', 0.0085, 0.010, loc=(tx, sy_l - 0.017, 0.152), material='alu', segs=14, bev=0.0015)
    # Steel spiral-fluted reamer probe shaft extending down through both loops
    P.cyl('reamer_shaft', 0.0046, 0.114, loc=(tx, sy_l - 0.017, 0.092), material='steel', segs=12, bev=0.001)
    for k in range(9):
        P.torus('reamer_flute', 0.0052, 0.0013, loc=(tx, sy_l - 0.017, 0.044 + k * 0.0085),
                material='steel', rot=(16, 0, 0), segs=12, rsegs=4)

    # ---- Opposite side (+Y) elastic loops holding 3 dark rubber vulcanizing plug strips & cement tube ----
    sy_r = W / 2.0
    for lz in (0.078, 0.128):
        P.box('plug_loop', (0.068, 0.014, 0.016), (-0.004, sy_r + 0.007, lz), 'trim', bev=0.0025, segs=1)
    for k in range(3):
        px = -0.028 + k * 0.012
        P.box('plug_strip', (0.0068, 0.0065, 0.106), (px, sy_r + 0.0095, 0.104), 'rubber', bev=0.0018, segs=1)
    # Small aluminum rubber-cement tube tucked alongside the plugs
    P.cyl('cement_tube', 0.0095, 0.072, loc=(0.016, sy_r + 0.0105, 0.098), material='alu', segs=14, bev=0.002)
    P.cyl('cement_cap', 0.0052, 0.014, loc=(0.016, sy_r + 0.0105, 0.141), material='lens_tail', segs=10, bev=0.0015)

    P.views = [('a', 35, 22), ('b', 215, 28)]


def nd_engine_kit(P):
    """Industrial amber-orange heavy zippered mechanic pouch (~0.17 x 0.37 x 0.25 m):
    charcoal reinforced rubber corner bumpers, charcoal front badge plate carrying a bold raised
    cream-gold (paint_b) sculpted crossed open-end wrench + precision toothed gear emblem, and a
    top strapped chrome socket wrench (steel/chrome)."""
    P.ao_distance = 0.048
    D, W, Hh = 0.164, 0.372, 0.244
    fx = tactical_pouch(P, D, W, Hh, piping_mat='trim', handle_mat='trim', handle_grip_mat='paint_b',
                        zip_x_frac=0.14, pull_style='tab', pull_t=(0.24, 0.76))

    # ---- Charcoal reinforced rubber corner bumpers (4 bottom grounded at z = 0.000 + 2 upper side guards) ----
    for sy in (-1, 1):
        # Heavy lower corner wrap bumper (bottom at z = 0.000)
        N.soft(P, 'bumper_bot', (D * 0.90, 0.044, 0.044), (0.0, sy * (W / 2.0 - 0.016), 0.022), 'rubber', r=0.010)
        for k in range(3):
            P.box('bumper_rib', (D * 0.76, 0.005, 0.0055),
                  (0.0, sy * (W / 2.0 + 0.007), 0.012 + k * 0.010), 'trim', bev=None)
        # Upper shoulder corner scuff pad
        N.soft(P, 'bumper_top', (D * 0.72, 0.030, 0.036), (-0.008, sy * (W / 2.0 - 0.010), Hh - 0.038), 'trim', r=0.008)

    # ---- Charcoal front badge plate with corner rivets & bold cream-gold gear + crossed open-end wrench ----
    cy, cz = 0.0, 0.124
    pw, ph = 0.228, 0.146
    N.soft(P, 'badge_plate', (0.008, pw, ph), (fx + 0.003, cy, cz), 'trim', r=0.004)
    # Recessed inner border pinstripe in cream-gold (paint_b)
    b_path = [(fx + 0.0068, y, cz + z) for (y, z) in K.rounded_rect(pw - 0.018, ph - 0.018, 0.014, seg=3)]
    P.tube('badge_border', b_path, 0.0020, 'paint_b', segs=6, closed=True, sharp=45.0)
    for sy in (-1, 1):
        for sz in (-1, 1):
            P.cyl('badge_rivet', 0.0042, 0.003, loc=(fx + 0.0075, sy * (pw / 2.0 - 0.018), cz + sz * (ph / 2.0 - 0.018)),
                  material='alu', axis='X', segs=10, bev=0.0008)

    # Precision 12-tooth spur gear emblem (paint_b) centered at (cy - 0.012, cz)
    gy, gz = -0.012, cz
    gx = fx + 0.0095
    P.cyl('gear_rim', 0.041, 0.0058, loc=(gx, gy, gz), material='paint_b', axis='X', segs=28, bev=0.0012)
    bm_gt = bmesh.new()
    for k in range(12):
        a = k * TAU / 12.0
        K.bm_cube(bm_gt, (0.0055, 0.0115, 0.010),
                  mat4((gx, gy + math.cos(a) * 0.045, gz + math.sin(a) * 0.045), (math.degrees(a), 0.0, 0.0)))
    P.mesh('gear_teeth', bm_gt, 'paint_b', bev=0.001, segs=1)
    # Inner dark wheel recess + 4 spokes + cream-gold center hub
    P.cyl('gear_recess', 0.0285, 0.0064, loc=(gx + 0.0004, gy, gz), material='trim', axis='X', segs=24, bev=None)
    for k in range(4):
        a = k * TAU / 4.0 + math.radians(45.0)
        P.box('gear_spoke', (0.0056, 0.026, 0.0072),
              (gx + 0.0010, gy + math.cos(a) * 0.014, gz + math.sin(a) * 0.014),
              'paint_b', rot=(math.degrees(a), 0, 0), bev=0.0008, segs=1)
    P.cyl('gear_hub', 0.0135, 0.0072, loc=(gx + 0.0008, gy, gz), material='paint_b', axis='X', segs=18, bev=0.0012)
    P.cyl('gear_bore', 0.0062, 0.0082, loc=(gx + 0.0012, gy, gz), material='trim', axis='X', segs=14, bev=None)

    # Bold crossed open-end mechanic's spanner/wrench (paint_b) layered cleanly across the gear!
    wx = fx + 0.0155
    wy, wz = 0.010, cz
    wang = 38.0
    mw = mat4((wx, wy, wz), (wang, 0.0, 0.0)) @ J.FACE_X
    # Open-end jaw (+Y local in FACE_X = along wrench axis), shank, and box-end ring (-Y local)
    # Build wrench silhouette in 2D (u along wrench length, v across width)
    w_shank = [(-0.044, -0.0075), (0.044, -0.0075), (0.044, 0.0075), (-0.044, 0.0075)]
    bm_ws = bmesh.new()
    K.bm_prism(bm_ws, w_shank, 0.0058, matrix=mw)
    bmesh.ops.recalc_face_normals(bm_ws, faces=bm_ws.faces[:])
    P.mesh('wrench_shank', bm_ws, 'paint_b', bev=0.0012, segs=1)
    # Recessed flute along wrench beam for crisp mechanical detail
    bm_wf = bmesh.new()
    K.bm_prism(bm_wf, [(-0.032, -0.0028), (0.032, -0.0028), (0.032, 0.0028), (-0.032, 0.0028)],
               0.0016, matrix=mw @ Matrix.Translation((0.0, 0.0, 0.0030)))
    bmesh.ops.recalc_face_normals(bm_wf, faces=bm_wf.faces[:])
    P.mesh('wrench_flute', bm_wf, 'trim', bev=None, sharp=35.0)
    # C-shaped open-end jaw (+u end)
    jaw_poly = [
        (0.038, -0.013), (0.052, -0.021), (0.070, -0.017), (0.073, -0.009),
        (0.056, -0.009), (0.052, 0.0), (0.056, 0.009), (0.073, 0.009),
        (0.070, 0.017), (0.052, 0.021), (0.038, 0.013),
    ]
    bm_wj = bmesh.new()
    K.bm_prism(bm_wj, jaw_poly, 0.0064, matrix=mw)
    bmesh.ops.recalc_face_normals(bm_wj, faces=bm_wj.faces[:])
    P.mesh('wrench_jaw', bm_wj, 'paint_b', bev=0.0012, segs=1)
    # Closed ring box-end (-u end) with dark hex bore
    bm_wr = bmesh.new()
    K.bm_cyl(bm_wr, 0.0175, 0.0064, segs=18, matrix=mw @ Matrix.Translation((-0.054, 0.0, 0.0)))
    P.mesh('wrench_ring', bm_wr, 'paint_b', bev=0.0012, segs=1)
    bm_wh = bmesh.new()
    K.bm_cyl(bm_wh, 0.0088, 0.0074, segs=6, matrix=mw @ Matrix.Translation((-0.054, 0.0, 0.0003)))
    P.mesh('wrench_hex', bm_wh, 'trim', bev=None, sharp=35.0)

    # ---- Top strapped chrome socket wrench (steel/chrome) secured across top front deck ----
    rx, rz = D * 0.24, Hh + 0.010
    # Two dark elastic keeper straps holding the ratchet cleanly on top
    for sy in (-0.068, 0.038):
        P.box('ratchet_strap', (0.024, 0.022, 0.022), (rx, sy, rz - 0.002), 'trim', bev=0.003, segs=1)
        P.cyl('ratchet_snap', 0.0038, 0.0025, loc=(rx, sy, rz + 0.0095), material='alu', segs=10, bev=None)
    # Knurled steel grip handle (-Y end) + chrome shank + teardrop chrome ratchet head (+Y end) + hex socket
    P.cyl('ratchet_grip', 0.0095, 0.090, loc=(rx, -0.072, rz), material='steel', axis='Y', segs=16, bev=0.0025)
    for k in range(3):
        P.torus('ratchet_band', 0.0098, 0.0016, loc=(rx, -0.100 + k * 0.014, rz), material='rubber', axis='Y', segs=14, rsegs=5)
    P.cyl('ratchet_shank', 0.0062, 0.105, loc=(rx, 0.018, rz), material='chrome', axis='Y', segs=14, bev=0.001)
    P.cyl('ratchet_head', 0.0175, 0.014, loc=(rx, 0.082, rz), material='chrome', segs=20, bev=0.003)
    P.box('ratchet_pawl', (0.010, 0.016, 0.005), (rx, 0.076, rz + 0.0085), 'trim', bev=0.0015, segs=1)
    # Mounted chrome deep socket sticking neatly forward/upward from ratchet anvil
    P.cyl('ratchet_socket', 0.0115, 0.026, loc=(rx, 0.082, rz + 0.018), material='chrome', segs=16, bev=0.002)
    P.torus('socket_knurl', 0.0118, 0.0015, loc=(rx, 0.082, rz + 0.014), material='steel', segs=16, rsegs=5)
    P.cyl('socket_bore', 0.0068, 0.004, loc=(rx, 0.082, rz + 0.030), material='trim', segs=6, bev=None)

    P.views = [('a', 35, 22), ('b', 215, 28)]


def nd_bat_repair(P):
    """Steel-teal rounded zippered battery refurbishment & electrolyte repair kit (~0.15 x 0.34 x 0.23 m, B7):
    charcoal front emblem badge plate with a raised gold (paint_b) 3D battery + lightning bolt icon and
    +/- polarity markers, side-strapped distilled electrolyte refill bottle with red spout cap (-Y),
    brass terminal-post wire cleaning brush & red test probe (+Y), and a top-strapped sculpted chrome
    10 mm battery terminal spanner cleanly clear of the perimeter zipper."""
    P.ao_distance = 0.045
    D, W, Hh = 0.154, 0.340, 0.232
    # d_rings=False leaves full side-holster height clear for the tall electrolyte bottle & wire brush;
    # zip_x_frac=0.04 places the zipper tape cleanly behind the top-deck terminal spanner.
    fx = tactical_pouch(P, D, W, Hh, piping_mat='trim', handle_mat='trim', handle_grip_mat='paint_b',
                        zip_x_frac=0.04, pull_style='tab', pull_t=(0.28, 0.72), d_rings=False)

    # ---- Reinforced charcoal rubber lower corner guards (grounded at z = 0.000) ----
    for sy in (-1, 1):
        N.soft(P, 'bumper_bot', (D * 0.86, 0.038, 0.036), (0.0, sy * (W / 2.0 - 0.014), 0.018), 'rubber', r=0.009)

    # ---- Front charcoal badge plate with gold border pinstripe, corner rivets, battery + bolt emblem ----
    cy, cz = 0.0, 0.126
    pw, ph = 0.214, 0.136
    N.soft(P, 'badge_plate', (0.008, pw, ph), (fx + 0.003, cy, cz), 'trim', r=0.004)
    b_path = [(fx + 0.0068, y, cz + z) for (y, z) in K.rounded_rect(pw - 0.018, ph - 0.018, 0.013, seg=3)]
    P.tube('badge_border', b_path, 0.0020, 'paint_b', segs=6, closed=True, sharp=45.0)
    for sy in (-1, 1):
        for sz in (-1, 1):
            P.cyl('badge_rivet', 0.0040, 0.003,
                  loc=(fx + 0.0075, sy * (pw / 2.0 - 0.018), cz + sz * (ph / 2.0 - 0.018)),
                  material='alu', axis='X', segs=10, bev=0.0008)
    # Lower gold front accent stripe beneath badge plate
    N.soft(P, 'stripe_bot', (0.0045, W * 0.64, 0.013), (fx + 0.0016, 0.0, 0.036), 'paint_b', r=0.002)

    # ---- Raised 3D Car Battery Case + Twin Terminal Posts + Polarity Badges + Lightning Bolt ----
    bx = fx + 0.0095
    bw, bh = 0.124, 0.074
    bz = cz - 0.006
    N.soft(P, 'bat_outline', (0.0065, bw, bh), (bx, cy, bz), 'paint_b', r=0.0028)
    P.box('bat_well', (0.0050, bw - 0.016, bh - 0.016), (bx + 0.0018, cy, bz), 'trim', bev=0.0015, segs=1)
    P.box('bat_lid', (0.0072, bw + 0.006, 0.010), (bx + 0.0004, cy, bz + bh / 2.0 - 0.002), 'paint_b', bev=0.002, segs=1)
    for sy, mat_cap in ((-1, 'lens_tail'), (1, 'alu')):
        py = cy + sy * 0.036
        P.box('bat_post_base', (0.0070, 0.022, 0.014), (bx + 0.0005, py, bz + bh / 2.0 + 0.009), 'paint_b', bev=0.0018, segs=1)
        P.box('bat_post_cap', (0.0078, 0.014, 0.008), (bx + 0.0010, py, bz + bh / 2.0 + 0.017), mat_cap, bev=0.0015, segs=1)
    # Crisp '+' (red) on -Y side and '-' (silver) on +Y side inside battery well
    P.box('plus_h', (0.0038, 0.020, 0.0052), (bx + 0.0044, cy - 0.036, bz + 0.004), 'lens_tail', bev=0.0008, segs=1)
    P.box('plus_v', (0.0038, 0.0052, 0.020), (bx + 0.0044, cy - 0.036, bz + 0.004), 'lens_tail', bev=0.0008, segs=1)
    P.box('minus_h', (0.0038, 0.020, 0.0052), (bx + 0.0044, cy + 0.036, bz + 0.004), 'alu', bev=0.0008, segs=1)
    # Crisp 3D lightning bolt built from two clean convex wedge prisms (guarantees manifold sharp bevels)
    m_bolt = Matrix.Translation((bx + 0.0050, cy, bz)) @ J.FACE_X
    for name_b, poly_b in (
        ('bolt_upper', [(0.004, 0.025), (-0.014, -0.001), (0.005, -0.001)]),
        ('bolt_lower', [(-0.005, 0.001), (0.014, 0.001), (-0.006, -0.025)]),
    ):
        bm_b = bmesh.new()
        K.bm_prism(bm_b, poly_b, 0.0064, matrix=m_bolt)
        bmesh.ops.recalc_face_normals(bm_b, faces=bm_b.faces[:])
        P.mesh(name_b, bm_b, 'paint_b', bev=0.0008, segs=1)

    # ---- Left Side (-Y) Holster: Distilled Electrolyte Refill Bottle with Red Pour Spout ----
    sy_l = -W / 2.0
    ex = -0.006
    ey = sy_l - 0.025
    # Two snug elastic holster bands sized cleanly outside the r=0.0205 bottle (4 mm margin, zero poke-through)
    for lz in (0.072, 0.128):
        P.box('acid_loop', (0.050, 0.052, 0.015), (ex, sy_l - 0.024, lz), 'trim', bev=0.003, segs=1)
    bottle_prof = [
        (0.0, 0.046), (0.0185, 0.046), (0.0205, 0.050), (0.0205, 0.136),
        (0.0178, 0.148), (0.0105, 0.156), (0.0105, 0.168), (0.0, 0.168),
    ]
    P.lathe('electrolyte_bottle', bottle_prof, loc=(ex, ey, 0.0), material='ceramic', segs=20, sharp=50.0)
    # Gold hazard label band & blue electrolyte sight-gauge window tucked cleanly between the two straps
    P.cyl('bottle_label', 0.0210, 0.034, loc=(ex, ey, 0.100), material='paint_b', segs=20, bev=0.001)
    P.box('bottle_level', (0.0024, 0.0055, 0.030), (ex + 0.0206, ey, 0.100), 'cap_water', bev=None)
    # Red safety screw collar & pointed electrolyte filler spout cap (cleanly below pouch shoulder)
    P.cyl('bottle_cap', 0.0124, 0.013, loc=(ex, ey, 0.172), material='lens_tail', segs=16, bev=0.002)
    P.cyl('bottle_spout', 0.0080, 0.024, loc=(ex, ey, 0.190), material='lens_tail', segs=12, r2=0.0030, bev=0.001)

    # ---- Right Side (+Y) Holster: Brass Terminal Cleaning Brush + Compact Red Test Probe ----
    sy_r = W / 2.0
    for lz in (0.074, 0.128):
        P.box('brush_loop', (0.072, 0.034, 0.015), (-0.005, sy_r + 0.016, lz), 'trim', bev=0.0028, segs=1)
    # Battery-post wire brush (rubber grip, steel ferrule, warm brass cap_oil bristle head & lower reamer cone)
    bx_r, by_r = -0.022, sy_r + 0.015
    P.cyl('brush_handle', 0.0098, 0.086, loc=(bx_r, by_r, 0.095), material='rubber', segs=14, bev=0.003)
    P.cyl('brush_ferrule', 0.0106, 0.013, loc=(bx_r, by_r, 0.144), material='steel', segs=14, bev=0.0015)
    P.cyl('brush_bristles', 0.0102, 0.030, loc=(bx_r, by_r, 0.165), material='cap_oil', segs=14, r2=0.0088, bev=0.002)
    P.cyl('post_reamer', 0.0118, 0.018, loc=(bx_r, by_r, 0.046), material='steel', segs=14, bev=0.002)
    # Companion red voltage test probe tucked cleanly beside the brush
    px_r, py_r = 0.014, sy_r + 0.014
    P.cyl('probe_red', 0.0065, 0.076, loc=(px_r, py_r, 0.104), material='lens_tail', segs=12, bev=0.002)
    P.cyl('probe_tip', 0.0022, 0.024, loc=(px_r, py_r, 0.154), material='chrome', segs=8, r2=0.0008, bev=None)
    P.cyl('probe_lead', 0.0038, 0.024, loc=(px_r, py_r, 0.056), material='rubber', segs=8, bev=0.001)

    # ---- Top Front Deck: Strapped Sculpted Chrome 10 mm Battery Terminal Spanner (clear of zipper!) ----
    rx, rz = D * 0.27, Hh + 0.0085
    for sy in (-0.044, 0.044):
        P.box('spanner_strap', (0.022, 0.018, 0.018), (rx, sy, rz - 0.002), 'trim', bev=0.003, segs=1)
        P.cyl('spanner_snap', 0.0035, 0.0025, loc=(rx, sy, rz + 0.0075), material='alu', segs=10, bev=None)
    # Sculpted open-end jaw (-Y) + fluted chrome shank + 10 mm hex box-end ring (+Y)
    P.box('spanner_bar', (0.011, 0.120, 0.0052), (rx, 0.0, rz), 'chrome', bev=0.0014, segs=1)
    P.box('spanner_flute', (0.0046, 0.088, 0.0016), (rx, 0.0, rz + 0.0024), 'steel', bev=None)
    P.cyl('spanner_ring', 0.0145, 0.0064, loc=(rx, 0.068, rz), material='chrome', segs=18, bev=0.0014)
    P.cyl('spanner_bore', 0.0074, 0.0074, loc=(rx, 0.068, rz), material='trim', segs=6, bev=None)
    # Clean C-shaped open-end jaw in XY plane (-Y end) via bm_prism
    jaw_xy = [
        (-0.008, -0.054), (-0.014, -0.063), (-0.013, -0.079), (-0.0065, -0.082),
        (-0.0065, -0.069), (0.0, -0.065), (0.0065, -0.069), (0.0065, -0.082),
        (0.013, -0.079), (0.014, -0.063), (0.008, -0.054),
    ]
    bm_jaw = bmesh.new()
    K.bm_prism(bm_jaw, jaw_xy, 0.0062, matrix=Matrix.Translation((rx, 0.0, rz)))
    bmesh.ops.recalc_face_normals(bm_jaw, faces=bm_jaw.faces[:])
    P.mesh('spanner_jaw', bm_jaw, 'chrome', bev=0.0012, segs=1)

    P.views = [('a', 35, 22), ('b', 215, 28)]


# ------------------------------------------------------------------------------------------------ the chests and their keys

def chest(P, ornate):
    """A treasure chest (Nomad Drive's Chest-01 and -02, 0.82 x 0.6 x 0.45): a box of planks (paint) bound with iron
    (paint_b) — the rare one's bands broader and studded — its domed lid its own child LID hinged at the back, its
    lock plate in front with the keyhole (M_lock), handles at its ends. Hollow, as Nomad Drive's is: its walls 4 cm,
    its floor 5 cm up (0.5 by 0.72 m inside: src/core/v3/nd/store.ts, what is in it stands on its floor)."""
    P.ao_distance = 0.08
    D, W, Hb = 0.58, 0.8, 0.27
    wall, floor = 0.04, 0.05

    def hollow():
        """the inside, cut out of the box and what goes round it (open at the top)"""
        bm = bmesh.new()
        K.bm_cube(bm, (D - 2 * wall, W - 2 * wall, Hb), matrix=Matrix.Translation((0.0, 0.0, floor + Hb / 2)))
        return bm

    P.cut(P.box('box', (D, W, Hb), (0.0, 0.0, Hb / 2), 'paint', bev=0.008), hollow())
    for k in range(4):
        P.cut(P.box('plank_line', (D + 0.002, W + 0.002, 0.004), (0.0, 0.0, 0.06 + k * 0.06), 'trim', bev=None), hollow())
    bw = 0.05 if ornate else 0.035
    for y in (-W / 2 + 0.07, W / 2 - 0.07):
        P.cut(P.box('band', (D + 0.012, bw, Hb + 0.004), (0.0, y, Hb / 2), 'paint_b', bev=0.003), hollow())
    for s in (-1, 1):
        P.tube('handle', [(-0.06, s * (W / 2 + 0.004), Hb * 0.7), (-0.06, s * (W / 2 + 0.03), Hb * 0.66), (0.06, s * (W / 2 + 0.03), Hb * 0.66),
                          (0.06, s * (W / 2 + 0.004), Hb * 0.7)], 0.007, 'paint_b', segs=8, bend=0.3)
    # the lock plate and keyhole
    P.box('lock_plate', (0.012, 0.09, 0.11), (D / 2 + 0.006, 0.0, Hb - 0.05), 'paint_b', bev=0.004)
    P.cyl('keyhole', 0.008, 0.004, loc=(D / 2 + 0.013, 0.0, Hb - 0.05), material='trim', axis='X', segs=10, bev=None)
    P.box('keyslot', (0.004, 0.005, 0.016), (D / 2 + 0.013, 0.0, Hb - 0.062), 'trim', bev=None)
    if ornate:
        for y in (-W / 2 + 0.07, W / 2 - 0.07):
            for z in (0.05, 0.13, 0.21):
                P.sphere('stud', 0.007, loc=(D / 2 + 0.008, y, z), material='paint_b', u=8, v=5)
    # the lid: a half barrel over the box, hinged at the back edge
    since = H.mark_since(P)
    R = D / 2
    arc = [(R * math.cos(a), R * 0.55 * math.sin(a)) for a in [k * math.pi / 12 for k in range(13)]]
    bm = bmesh.new()
    K.bm_prism(bm, [(x, z) for (x, z) in arc], W, matrix=mat4((0.0, 0.0, Hb + 0.002), (90, 0, 0)))
    P.mesh('lid', bm, 'paint', bev=0.006, segs=2, sharp=30.0)
    for y in (-W / 2 + 0.07, W / 2 - 0.07):
        band = [(0.0, y, Hb + 0.002)] + [(R * math.cos(a) * 1.012, y, Hb + 0.002 + R * 0.55 * math.sin(a) * 1.02) for a in [k * math.pi / 12 for k in range(13)]]
        P.tube('lid_band', band[1:], bw * 0.3, 'paint_b', segs=6, bend=0.1)
    P.box('hasp', (0.014, 0.06, 0.07), (D / 2 + 0.01, 0.0, Hb + 0.0), 'paint_b', bev=0.003)
    P.mover('LID', P.statics[since:], (-D / 2, 0.0, Hb + 0.002))
    P.empty('M_lock', loc=(D / 2 + 0.014, 0.0, Hb - 0.05))
    P.views = [('a', 35, 25), ('b', 215, 30)]


def nd_chest_1(P):
    """A common treasure chest (Nomad Drive's Chest-01)."""
    chest(P, False)


def nd_chest_2(P):
    """A rare treasure chest (Nomad Drive's Chest-02): broader bands, studded."""
    chest(P, True)


def key(P, ornate):
    """A key (Nomad Drive's Key-01 and -02, 0.16 m): a ring bow (paint), the shank, its bit (paint_b); the rare one's
    bow a trefoil with a stone in it."""
    P.ao_distance = 0.01
    z = 0.005
    if ornate:
        for k in range(3):
            a = k * TAU / 3 + math.pi
            P.torus('bow', 0.014, 0.0035, loc=(-0.06 + math.cos(a) * 0.012, math.sin(a) * 0.012, z), material='paint', segs=14, rsegs=5)
        P.sphere('stone', 0.006, loc=(-0.06, 0.0, z + 0.001), material='lens_tail', u=8, v=5)
    else:
        P.torus('bow', 0.02, 0.004, loc=(-0.058, 0.0, z), material='paint', segs=18, rsegs=6)
    P.cyl('shank', 0.0035, 0.11, loc=(0.017, 0.0, z), material='paint', axis='X', segs=8, bev=0.001)
    P.box('collar', (0.006, 0.01, 0.01), (-0.03, 0.0, z), 'paint', bev=0.001)
    P.box('bit', (0.016, 0.018, 0.004), (0.064, 0.009, z), 'paint_b', bev=0.001)
    P.box('ward', (0.004, 0.006, 0.0045), (0.062, 0.016, z), 'paint', bev=None)
    P.views = [('a', 35, 50), ('b', 215, 50)]


def nd_key_1(P):
    """A common key (Nomad Drive's Key-01): an iron key with a ring bow."""
    key(P, False)


def nd_key_2(P):
    """A rare key (Nomad Drive's Key-02): a brass key with a trefoil bow and a red stone."""
    key(P, True)


MODELS = {
    'nd_flashlight': nd_flashlight,
    'nd_polisher': nd_polisher,
    'nd_shovel': nd_shovel,
    'nd_metal_detector': nd_metal_detector,
    'nd_crowbar': nd_crowbar,
    'nd_compass': nd_compass,
    'nd_engine_kit': nd_engine_kit,
    'nd_tire_kit': nd_tire_kit,
    'nd_charger': nd_charger,
    'nd_bat_repair': nd_bat_repair,
    'nd_chest_1': nd_chest_1,
    'nd_chest_2': nd_chest_2,
    'nd_key_1': nd_key_1,
    'nd_key_2': nd_key_2,
}
MODELS = {k: H.settled(f) for k, f in MODELS.items()}


def _after(P, opts):
    J.COLORS.update(COLORS)
    J._after(P, opts)


def main(args):
    K.run(MODELS, args, after=_after, out_dir=OUT, geo=False)
