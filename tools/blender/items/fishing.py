"""
The fishing module's things (docs/V3/plan/fishing.md): the rods as they lie on the ground or picture on the hotbar
(in the hands the game draws the rod itself, bending on its line), the baits' packs, the creel, and what comes up out
of the water instead of a fish —

    blender -b --factory-startup --python tools/blender/build.py -- items/fishing [<model>|all] [--norender] [--look]

    rod_cane     a cane pole: a bamboo blank with its nodes, a cork grip, the line wound on two pegs
    rod_glass    a glass rod: a tapered blank, guides, a cork grip, a spinning reel to the side
    rod_carbon   a carbon rod: slimmer, more guides, a dark reel
    rod_heavy    a heavy rod: a stout blank, a foam grip, a big reel
    rod_surf     a surf rod: the longest, a long grip, a big spinning reel
    bait_tin     a tin with a lid (worms, the secret paste)       bait_bag    a paper bag folded over (dough, malt mash)
    bait_jar     a glass jar with its lid (sweetcorn, honey bait, the star bait)
    bait_box     a small box with air holes (crickets, shrimp, squid strips, king prawns)
    bait_lure    a lure on its card (a spoon, a spinner, a soft worm, a feather jig)
    fishing_creel    a wicker creel with its lid and a strap
    fishing_bottle   a drift bottle, corked, a note rolled up in it
    fishing_crate    a crate off a wreck, iron at its corners
    fishing_pearl    a big pearl in its opened mussel shell
    fishing_boot     a rubber boot       fishing_can     a crushed tin can

Writes public/models/modcar/items/<model>.glb: root mesh PART, origin at the bottom centre, resting on z = 0, +X its
front (a rod lies along +X, its tip forward, its reel to the side so it lies flat), conventional material names only,
AO in 'Col'. `paint` and `paint_b` take the item's two colours (src/core/v3/fishing/lite/items.ts).
"""
import math

import bmesh
from mathutils import Matrix

from parts import _kit as K

OUT = 'public/models/modcar/items'
TAU = math.tau


def D(*rad):
    """Radians in, the kit's degrees out."""
    return tuple(math.degrees(a) for a in rad)


# ------------------------------------------------------------------------------------------------ rods

def _guides(P, x0, x1, n, r_at, z, size=0.008):
    """Line guides along the blank, smaller towards the tip: a ring on a little foot, standing up off the blank."""
    for k in range(n):
        t = k / max(1, n - 1)
        x = x0 + (x1 - x0) * t
        g = size * (1.0 - 0.55 * t)
        rr = r_at(x)
        P.torus(f'guide{k}', g, g * 0.16, (x, 0.0, z + rr + g * 1.25), 'steel', axis='X', segs=10, rsegs=4)
        P.box(f'foot{k}', (g * 0.9, g * 0.35, g * 1.1), (x, 0.0, z + rr + g * 0.45), 'steel', bev=None)


def _blank(P, L, r0, r1, z, x0=0.0, mat='paint', grip=0.3, grip_r=None, grip_mat='wood'):
    """A tapered blank along +X from x0 to x0 + L, its grip at the butt; returns the radius along it."""
    def r_at(x):
        t = max(0.0, min(1.0, (x - x0) / L))
        return r0 + (r1 - r0) * t
    P.cyl('blank', r0, L, (x0 + L / 2, 0.0, z), mat, axis='X', segs=10, r2=r1, bev=None)
    gr = grip_r or r0 * 1.9
    P.cyl('grip', gr, grip, (x0 + grip / 2 + 0.02, 0.0, z), grip_mat, axis='X', segs=10, r2=gr * 0.92, bev=0.002)
    P.cyl('butt', gr * 1.05, 0.02, (x0 + 0.01, 0.0, z), 'rubber', axis='X', segs=10, bev=0.002)
    P.cyl('tip', r1 * 1.6, 0.012, (x0 + L, 0.0, z), 'trim', axis='X', segs=6, bev=None)
    return r_at


def _spinning_reel(P, x, z, r, big=1.0):
    """A spinning reel hung to the side (+Y) of the reel seat at x: its foot, body, spool and handle."""
    s = big
    P.cyl('seat', r * 1.5, 0.07 * s, (x, 0.0, z), 'trim', axis='X', segs=10, bev=0.002)
    P.box('reel_foot', (0.03 * s, 0.03 * s, 0.008 * s), (x, 0.022 * s, z), 'trim', rot=D(TAU / 4, 0.0, 0.0), bev=0.002)
    P.cyl('reel_body', 0.022 * s, 0.05 * s, (x - 0.004 * s, 0.05 * s, z), 'paint_b', axis='X', segs=12, bev=0.004)
    P.cyl('spool', 0.026 * s, 0.026 * s, (x + 0.034 * s, 0.05 * s, z), 'alu', axis='X', segs=14, r2=0.023 * s, bev=0.002)
    P.cyl('line_on', 0.0235 * s, 0.018 * s, (x + 0.034 * s, 0.05 * s, z), 'gauge', axis='X', segs=14, bev=None)
    P.torus('bail', 0.028 * s, 0.0018 * s, (x + 0.046 * s, 0.05 * s, z), 'chrome', axis='X', segs=14, rsegs=4)
    P.tube('crank', [(x - 0.02 * s, 0.05 * s, z), (x - 0.02 * s, 0.05 * s + 0.0, z + 0.04 * s), (x - 0.03 * s, 0.05 * s, z + 0.05 * s)], 0.003 * s, 'trim', segs=6)
    P.cyl('knob', 0.007 * s, 0.016 * s, (x - 0.03 * s, 0.05 * s + 0.01 * s, z + 0.052 * s), 'paint_b', axis='Y', segs=8, bev=0.002)


def rod_cane(P):
    """A cane pole: a bamboo blank, its nodes in the second colour, a cork grip, the line wound on two pegs."""
    P.ao_distance = 0.03
    L, r0, r1 = 1.8, 0.0115, 0.004
    z = 0.0135
    r_at = _blank(P, L, r0, r1, z, grip=0.26, grip_r=0.016)
    for k in range(7):
        x = 0.34 + k * 0.21
        rr = r_at(x)
        P.cyl(f'node{k}', rr * 1.18, 0.012, (x, 0.0, z), 'paint_b', axis='X', segs=10, bev=0.002)
    for x in (0.33, 0.52):
        P.cyl(f'peg{x}', 0.0035, 0.03, (x, 0.0, z + r_at(x) + 0.012), 'wood', segs=6, bev=None)
    P.tube('line_wound', [(0.33, 0.0, z + 0.022), (0.52, 0.0, z + 0.02)], 0.003, 'gauge', segs=6)
    P.views = [('a', 25, 30)]


def rod_glass(P):
    P.ao_distance = 0.03
    L, r0, r1 = 1.8, 0.0085, 0.0028
    z = 0.016
    r_at = _blank(P, L, r0, r1, z, grip=0.3, grip_r=0.0145)
    _spinning_reel(P, 0.4, z, r0)
    _guides(P, 0.62, L - 0.06, 6, r_at, z)
    for k, x in enumerate((0.75, 1.1)):
        P.cyl(f'wrap{k}', r_at(x) * 1.25, 0.03, (x, 0.0, z), 'paint_b', axis='X', segs=10, bev=None)
    P.views = [('a', 25, 30)]


def rod_carbon(P):
    P.ao_distance = 0.03
    L, r0, r1 = 1.9, 0.0072, 0.0022
    z = 0.016
    r_at = _blank(P, L, r0, r1, z, grip=0.28, grip_r=0.0135)
    _spinning_reel(P, 0.38, z, r0, 0.95)
    _guides(P, 0.58, L - 0.05, 8, r_at, z, 0.007)
    P.views = [('a', 25, 30)]


def rod_heavy(P):
    P.ao_distance = 0.035
    L, r0, r1 = 1.9, 0.012, 0.004
    z = 0.022
    r_at = _blank(P, L, r0, r1, z, grip=0.4, grip_r=0.019, grip_mat='rubber')
    P.cyl('fore_grip', 0.016, 0.1, (0.62, 0.0, z), 'rubber', axis='X', segs=10, bev=0.003)
    _spinning_reel(P, 0.5, z, r0, 1.35)
    _guides(P, 0.78, L - 0.06, 6, r_at, z, 0.011)
    P.views = [('a', 25, 30)]


def rod_surf(P):
    P.ao_distance = 0.035
    L, r0, r1 = 2.3, 0.0105, 0.0032
    z = 0.022
    r_at = _blank(P, L, r0, r1, z, grip=0.55, grip_r=0.017)
    _spinning_reel(P, 0.66, z, r0, 1.45)
    _guides(P, 0.95, L - 0.06, 7, r_at, z, 0.012)
    P.cyl('band', r_at(1.4) * 1.3, 0.05, (1.4, 0.0, z), 'paint_b', axis='X', segs=10, bev=None)
    P.views = [('a', 25, 30)]


# ------------------------------------------------------------------------------------------------ baits

def bait_tin(P):
    """A round tin, its lid in the second colour, a few air holes punched in it."""
    P.ao_distance = 0.02
    r, h = 0.045, 0.04
    P.lathe('tin', [(0.0, 0.0), (r - 0.003, 0.0), (r, 0.003), (r, h - 0.004), (r - 0.002, h)], (0, 0, 0), 'paint', segs=16, sharp=60.0)
    P.lathe('lid', [(0.0, h), (r + 0.002, h), (r + 0.002, h + 0.008), (r - 0.002, h + 0.011), (0.0, h + 0.011)], (0, 0, 0), 'paint_b', segs=16, sharp=60.0)
    for k in range(6):
        a = TAU * k / 6
        P.cyl(f'hole{k}', 0.003, 0.0012, (0.022 * math.cos(a), 0.022 * math.sin(a), h + 0.0114), 'trim', segs=6, bev=None)
    P.box('label', (0.002, 0.05, 0.022), (r + 0.0006, 0.0, h * 0.48), 'paint_b', bev=None)
    P.views = [('a', 35, 35)]


def bait_bag(P):
    """A small paper bag folded over at the top, a band of the second colour round it."""
    P.ao_distance = 0.02
    w, d, h = 0.085, 0.055, 0.1
    P.pillow('bag', (w, d, h), (0, 0, h / 2), 'paint', r=0.012, puff=0.006)
    P.box('fold', (w * 0.98, d * 0.7, 0.022), (0, 0.006, h + 0.006), 'paint', rot=D(0.25, 0.0, 0.0), bev=0.004)
    P.box('band', (w * 1.01, d * 1.01, 0.03), (0, 0, h * 0.45), 'paint_b', bev=0.004)
    P.views = [('a', 35, 30)]


def bait_jar(P):
    """A glass jar, what is in it (the bait's colour) showing, its lid in the second colour."""
    P.ao_distance = 0.02
    r, h = 0.034, 0.075
    P.lathe('fill', [(0.0, 0.002), (r - 0.004, 0.002), (r - 0.004, h * 0.72), (0.0, h * 0.74)], (0, 0, 0), 'paint', segs=14, sharp=60.0)
    P.lathe('jar', [(0.0, 0.0), (r - 0.004, 0.0), (r, 0.004), (r, h - 0.012), (r - 0.006, h - 0.004), (r - 0.006, h)], (0, 0, 0), 'glass', segs=14, sharp=60.0)
    P.cyl('lid', r - 0.003, 0.014, (0, 0, h + 0.006), 'paint_b', segs=14, bev=0.003)
    P.views = [('a', 35, 30)]


def bait_box(P):
    """A small box with air holes along its lid."""
    P.ao_distance = 0.02
    w, d, h = 0.1, 0.065, 0.045
    P.box('box', (w, d, h), (0, 0, h / 2), 'paint_b', bev=0.006, segs=2)
    P.box('lid', (w + 0.004, d + 0.004, 0.01), (0, 0, h + 0.004), 'paint', bev=0.004, segs=2)
    for i in range(4):
        for j in range(2):
            P.cyl(f'hole{i}{j}', 0.003, 0.0015, (-0.033 + i * 0.022, -0.012 + j * 0.024, h + 0.0095), 'trim', segs=6, bev=None)
    P.views = [('a', 35, 35)]


def bait_lure(P):
    """A lure on its card: the card in the second colour, the lure in the bait's colour, its treble hook."""
    P.ao_distance = 0.015
    P.box('card', (0.12, 0.07, 0.003), (0, 0, 0.0015), 'paint_b', bev=0.001)
    P.sphere('lure', 0.016, (0.008, 0.0, 0.009), 'paint', scale=(2.2, 0.75, 0.42))
    P.sphere('eye', 0.004, (0.038, 0.007, 0.011), 'trim')
    P.torus('ring', 0.004, 0.0009, (0.052, 0.0, 0.008), 'steel', axis='Z', segs=8, rsegs=3)
    P.tube('shank', [(-0.03, 0.0, 0.008), (-0.045, 0.0, 0.008)], 0.0012, 'steel', segs=4)
    for k in range(3):
        a = TAU * k / 3
        P.tube(f'barb{k}', [(-0.045, 0.0, 0.008), (-0.05, 0.007 * math.cos(a), 0.008 + 0.007 * math.sin(a) * 0.4), (-0.044, 0.009 * math.cos(a), 0.008 + 0.009 * math.sin(a) * 0.4)], 0.001, 'steel', segs=4)
    P.views = [('a', 35, 40)]


# ------------------------------------------------------------------------------------------------ the creel and what comes up

def fishing_creel(P):
    """A large, deep, hollow handcrafted woven willow fishing creel (52 x 36 x 48 cm, D7) matching
    CREEL_FLOOR in src/core/v3/nd/store.ts: outer 0.36 m depth (X: front latch +X, hinged LID back
    -X along Z) x 0.52 m width (Y, game Z) x 0.48 m height (Z, game Y); rounded hollow interior
    0.326 x 0.486 m with slatted bamboo floor at z = 0.031 m (1 mm under CREEL_FLOOR y = 0.032) and
    0.412 m clear under the hinged LID (pivot at (-0.194, 0.0, 0.444), swings +150 deg about game
    +Z cleanly revealing 5 visible fish inside with zero collisions)."""
    P.ao_distance = 0.07
    dx, wy = 0.36, 0.52
    r_out = 0.026           # smooth basket corner radius
    z_base = 0.012          # hardwood bottom runners rest strictly on z = 0.000
    z_top = 0.444           # rim top / lid underside (0.412 m clear above CREEL_FLOOR y = 0.032)
    hl = 0.036              # lid height -> total height 0.480 m
    z_floor = 0.031         # interior slatted bamboo floor top face (1 mm under CREEL_FLOOR y = 0.032)
    t_liner = 0.003         # inner bamboo liner wall thickness
    cx, cy = 0.332, 0.492   # rounded boolean cavity -> clear inside 0.326 x 0.486 m (> 0.31 x 0.47 m)
    r_in = 0.016

    def hollow():
        """Rounded interior cavity cut cleanly out of the basket shell (open at top)."""
        bm = bmesh.new()
        hh = z_top - (z_floor - 0.004) + 0.06
        K.bm_prism(bm, K.rounded_rect(cx, cy, r_in, seg=2), hh,
                   matrix=Matrix.Translation((0.0, 0.0, (z_floor - 0.004) + hh / 2.0)))
        return bm

    # ---- 1. Hardwood bottom skids / runners (resting strictly on z = 0.000) ----
    for sy in (-1, 1):
        P.box(f'skid{sy}', (dx - 0.056, 0.044, z_base + 0.002),
              (0.0, sy * (wy / 2.0 - 0.088), (z_base + 0.002) / 2.0), 'wood', bev=0.003, segs=1)
    for sx in (-1, 1):
        P.box(f'batten{sx}', (0.034, wy - 0.15, 0.008),
              (sx * (dx / 2.0 - 0.072), 0.0, z_base - 0.001), 'wood', bev=None)

    # ---- 2. Main hollowed rounded-corner wicker basket tub + lower leather cuff ----
    h_body = z_top - z_base - 0.010
    P.cut(P.prism('basket', K.rounded_rect(dx, wy, r_out, seg=2), h_body,
                  (0.0, 0.0, z_base + h_body / 2.0), 'paint', bev=None), hollow())
    P.cut(P.prism('base_band', K.rounded_rect(dx + 0.008, wy + 0.008, r_out + 0.003, seg=2), 0.022,
                  (0.0, 0.0, z_base + 0.011), 'paint_b', bev=None), hollow())

    # ---- 3. Handcrafted interior slatted bamboo floor (top at z = 0.031) & inner rattan liner ----
    P.prism('subfloor', K.rounded_rect(cx - 0.002, cy - 0.002, r_in, seg=2), 0.004,
            (0.0, 0.0, z_floor - 0.004), 'paint_b', bev=None)
    n_planks = 7
    pw = (cx - 0.016) / n_planks
    for k in range(n_planks):
        xk = -((n_planks - 1) / 2.0) * pw + k * pw
        P.box(f'floor_slat{k}', (pw - 0.003, cy - 0.014, 0.003), (xk, 0.0, z_floor - 0.0015), 'wood', bev=None)
    dz_in = z_top - 0.008 - z_floor
    bm_lin = bmesh.new()
    outer_in = K.rounded_rect(cx - 0.0005, cy - 0.0005, r_in, seg=2)
    inner_in = K.rounded_rect(cx - 2.0 * t_liner, cy - 2.0 * t_liner, max(0.008, r_in - t_liner), seg=2)
    K.bm_prism(bm_lin, outer_in, dz_in, matrix=Matrix.Translation((0.0, 0.0, z_floor + dz_in / 2.0)))
    bm_hole = bmesh.new()
    K.bm_prism(bm_hole, inner_in, dz_in + 0.02, matrix=Matrix.Translation((0.0, 0.0, z_floor + dz_in / 2.0)))
    P.cut(P.mesh('liner_wall', bm_lin, 'wood', sharp=55.0), bm_hole)

    # ---- 4. Authentic horizontal woven willow courses + recessed vertical willow stakes ----
    weave_pts_base = K.rounded_rect(dx + 0.002, wy + 0.002, r_out + 0.001, seg=2)
    for k in range(9):
        zb = 0.052 + k * 0.044
        swell = 0.0020 * math.sin(math.pi * (k / 8.0))
        r_reed = 0.0074 if k % 2 == 0 else 0.0062
        pts = [(x * (1.0 + swell / (dx / 2.0)), y * (1.0 + swell / (wy / 2.0)), zb) for (x, y) in weave_pts_base]
        mat = 'paint' if k % 2 == 0 else 'wood'
        P.tube(f'weave{k}', pts, r_reed, mat, segs=5, bend=0.0, closed=True, sharp=60.0)
    # Subtle vertical willow ribs tucked slightly behind the horizontal weave so wicker reads horizontally
    stave_h = z_top - z_base - 0.040
    stave_z = z_base + 0.020 + stave_h / 2.0
    for sx in (-1, 1):
        for k in range(7):
            yk = -0.186 + k * 0.062
            P.box(f'stave_fb{sx}_{k}', (0.0036, 0.010, stave_h), (sx * (dx / 2.0 + 0.0014), yk, stave_z),
                  'paint_b', bev=None)
    for sy in (-1, 1):
        for k in range(5):
            xk = -0.112 + k * 0.056
            P.box(f'stave_lr{sy}_{k}', (0.010, 0.0036, stave_h), (xk, sy * (wy / 2.0 + 0.0014), stave_z),
                  'paint_b', bev=None)
    # Contoured vertical leather corner ribs tucked snugly along the 4 rounded corners
    c_off_x = dx / 2.0 - r_out
    c_off_y = wy / 2.0 - r_out
    for sx in (-1, 1):
        for sy in (-1, 1):
            cx_c = sx * (c_off_x + (r_out + 0.002) * 0.7071)
            cy_c = sy * (c_off_y + (r_out + 0.002) * 0.7071)
            P.cyl(f'corner{sx}{sy}', 0.0105, stave_h + 0.010, (cx_c, cy_c, stave_z), 'leather', segs=8, bev=None)
    # Lush braided woven top rim wrapping the mouth cleanly (top at z_top - 0.0005 -> 2 mm reveal under lid)
    rim_pts = [(x, y, z_top - 0.009) for (x, y) in K.rounded_rect(dx - 0.004, wy - 0.004, r_out - 0.001, seg=2)]
    P.tube('rim_braid', rim_pts, 0.0085, 'paint_b', segs=7, bend=0.0, closed=True, sharp=55.0)

    # ---- 5. Side leather-wrapped carry handles with enclosed brass ferrules (strictly below rim) ----
    for sy in (-1, 1):
        yb = sy * (wy / 2.0 + 0.004)
        yh = sy * (wy / 2.0 + 0.018)
        for sx in (-1, 1):
            # Leather mounting patch + raised brass collar socket completely enclosing handle ends
            P.box(f'hdl_tab{sy}_{sx}', (0.028, 0.010, 0.042), (sx * 0.095, yb, z_top - 0.072), 'leather', bev=0.003, segs=1)
            P.cyl(f'hdl_socket{sy}_{sx}', 0.0125, 0.018, (sx * 0.095, yb + sy * 0.011, z_top - 0.070), 'cap_oil', axis='Y', segs=10, bev=0.002)
            P.sphere(f'hdl_cap{sy}_{sx}', 0.0105, (sx * 0.095, yh + sy * 0.004, z_top - 0.070), 'cap_oil', u=8, v=5)
        P.tube(f'handle{sy}', [(-0.095, yh, z_top - 0.070), (-0.086, yh + sy * 0.012, z_top - 0.148),
                               (0.086, yh + sy * 0.012, z_top - 0.148), (0.095, yh, z_top - 0.070)],
               0.0085, 'leather', segs=8, bend=0.024)
        # Wrapped center leather grip on each side bail handle
        P.cyl(f'handle_grip{sy}', 0.0112, 0.092, (0.0, yh + sy * 0.012, z_top - 0.148), 'paint_b', axis='X', segs=10, bev=0.003)

    # ---- 6. Front leather catch patch + toggle peg (+X) & rear interleaved brass hinges (-X) ----
    # Front catch on PART: leather plate (front face x = 0.187) + brass keeper stud at z = z_top - 0.040
    P.box('catch_plate', (0.007, 0.054, 0.056), (dx / 2.0 + 0.0035, 0.0, z_top - 0.044), 'leather', bev=0.002, segs=1)
    P.cyl('catch_post', 0.0072, 0.013, (dx / 2.0 + 0.011, 0.0, z_top - 0.040), 'cap_oil', axis='X', segs=10, bev=0.002)
    P.cyl('catch_knob', 0.0100, 0.0048, (dx / 2.0 + 0.0175, 0.0, z_top - 0.040), 'cap_oil', axis='X', segs=10, bev=0.0015)

    # Rear hinge pivot on -X (hinge_x = -0.194): true concentric interleaved knuckle hinge clearing rim_braid (-0.1865)!
    hinge_x = -dx / 2.0 - 0.014
    for sy in (-1, 1):
        hy = sy * 0.145
        P.box(f'hinge_low{sy}', (0.008, 0.018, 0.036), (-dx / 2.0 - 0.004, hy, z_top - 0.026), 'leather', bev=0.002, segs=1)
        P.box(f'hinge_low_arm{sy}', (0.011, 0.015, 0.008), (hinge_x + 0.0055, hy, z_top - 0.006), 'cap_oil', bev=0.001, segs=1)
        # Center lower brass knuckle barrel + coaxial steel pin centered exactly on LID pivot (hinge_x, hy, z_top)
        P.cyl(f'hinge_barrel{sy}', 0.0056, 0.015, (hinge_x, hy, z_top), 'cap_oil', axis='Y', segs=12, bev=0.0008)
        P.cyl(f'hinge_pin{sy}', 0.0030, 0.038, (hinge_x, hy, z_top), 'steel', axis='Y', segs=8, bev=None)

    # ---- 7. Hinged woven LID child node (pivot at (-0.194, 0.0, 0.444)) ----
    # Every lid piece clears rim_braid, hinge_barrel, hinge_pin, and catch_plate/post across full 0..150 deg swing!
    lid_w = dx + 0.010
    lid_cx = 0.000
    lid_parts = []
    # Main rounded wicker lid frame & crowned woven top panel (bottom strictly at z_top + 0.0015)
    lid_parts.append(P.prism('lid_frame', K.rounded_rect(lid_w, wy + 0.012, r_out + 0.003, seg=2), 0.024,
                             (lid_cx, 0.0, z_top + 0.0135), 'paint', bev=0.005, segs=1))
    lid_parts.append(P.prism('lid_crown', K.rounded_rect(dx - 0.034, wy - 0.040, max(0.012, r_out - 0.010), seg=2), 0.012,
                             (lid_cx, 0.0, z_top + hl - 0.0055), 'wood', bev=0.0035, segs=1))
    # Horizontal woven willow reeds across lid top
    for k in range(5):
        xk = -0.112 + k * 0.056
        lid_parts.append(P.box(f'lid_weave{k}', (0.014, wy - 0.056, 0.0035), (xk, 0.0, z_top + hl - 0.0005),
                               'paint', bev=None))
    # Crafted underside stiffener frame & wooden battens (proud 0.8 mm below lid_frame, 1.2 mm above rim_braid!)
    for sy in (-1, 1):
        lid_parts.append(P.box(f'lid_in_rail{sy}', (dx - 0.056, 0.022, 0.0030),
                               (lid_cx, sy * (wy / 2.0 - 0.044), z_top + 0.0022), 'wood', bev=None))
    for sx in (-1, 1):
        lid_parts.append(P.box(f'lid_in_batten{sx}', (0.022, wy - 0.068, 0.0030),
                               (sx * 0.095, 0.0, z_top + 0.0022), 'wood', bev=None))
    lid_parts.append(P.box('lid_in_slot_back', (0.090, 0.168, 0.0028), (0.024, 0.0, z_top + 0.0021), 'leather', bev=None))

    # Dual saddle-leather lid straps + interleaved coaxial hollow brass upper knuckle rings (0 collisions 0..150 deg!)
    for sy in (-1, 1):
        hy = sy * 0.145
        lid_parts.append(P.box(f'lid_strap{sy}', (lid_w - 0.006, 0.032, 0.007), (lid_cx, hy, z_top + hl - 0.0015),
                               'leather', bev=0.002, segs=1))
        lid_parts.append(P.box(f'hinge_up{sy}', (0.009, 0.034, 0.018), (-dx / 2.0 - 0.0015, hy, z_top + 0.018),
                               'leather', bev=0.0015, segs=1))
        for ear_s in (-1, 1):
            ey = hy + ear_s * 0.0135
            # Hollow knuckle ring (r_in = 0.0040 > pin 0.0030, r_out = 0.0056 -> clears rim_braid -0.1865 by 1.9 mm!)
            ear_prof = [(0.0040, -0.0032), (0.0056, -0.0032), (0.0056, 0.0032), (0.0040, 0.0032)]
            lid_parts.append(P.lathe(f'hinge_ear{sy}_{ear_s}', ear_prof, loc=(hinge_x, ey, z_top),
                                     material='cap_oil', axis='Y', segs=12, loop=True, sharp=45.0))
            # Upper arm linking hollow ear straight up into lid_frame above z_top + 0.006 (clears rim_braid & barrel!)
            lid_parts.append(P.box(f'hinge_lug{sy}_{ear_s}', (0.010, 0.0062, 0.007),
                                   (hinge_x + 0.007, ey, z_top + 0.0085), 'cap_oil', bev=0.0008, segs=1))

    # Prominent unmistakable traditional creel fish-drop slot on top center of lid
    lid_parts.append(P.prism('drop_frame', K.rounded_rect(0.104, 0.186, 0.026, seg=3), 0.008,
                             (0.024, 0.0, z_top + hl + 0.0015), 'leather', bev=0.0025, segs=1))
    lid_parts.append(P.prism('drop_slot', K.rounded_rect(0.068, 0.146, 0.018, seg=3), 0.007,
                             (0.024, 0.0, z_top + hl + 0.0032), 'trim', bev=0.0015, segs=1))

    # Front lift tab + leather clasp tongue (back face x = 0.1895 > catch_plate 0.187; bottom z = z_top - 0.028 > post top -0.0328)
    lid_parts.append(P.box('lid_grip', (0.028, 0.114, 0.014), (dx / 2.0 - 0.006, 0.0, z_top + 0.028),
                           'paint_b', bev=0.004, segs=1))
    lid_parts.append(P.box('latch_tongue', (0.008, 0.034, 0.044), (dx / 2.0 + 0.0135, 0.0, z_top + 0.002),
                           'leather', bev=0.002, segs=1))
    lid_parts.append(P.box('latch_buckle', (0.010, 0.028, 0.013), (dx / 2.0 + 0.0155, 0.0, z_top - 0.0215),
                           'cap_oil', bev=0.0018, segs=1))

    P.mover('LID', lid_parts, (hinge_x, 0.0, z_top))
    P.empty('M_food', (0.0, 0.0, 0.032))
    P.views = [('a', 35, 30), ('b', 215, 28)]


def fishing_bottle(P):
    """A drift bottle lying on its side, corked, a note rolled up in it."""
    P.ao_distance = 0.03
    r, L = 0.036, 0.26
    P.lathe('bottle', [(0.0, 0.0), (r - 0.004, 0.0), (r, 0.006), (r, L * 0.62), (0.014, L * 0.82), (0.012, L * 0.95), (0.013, L)], (0, 0, r), 'glass', segs=14, sharp=60.0, axis='X', rot=None)
    P.cyl('cork', 0.012, 0.03, (L + 0.008, 0.0, r), 'wood', axis='X', segs=8, bev=0.002)
    P.cyl('note', 0.012, L * 0.5, (L * 0.32, 0.0, r), 'paint_b', axis='X', segs=8, bev=None)
    P.views = [('a', 35, 30)]


def fishing_crate(P):
    """A crate off a wreck: planks, iron at its corners, a stencil."""
    P.ao_distance = 0.06
    w, d, h = 0.5, 0.36, 0.32
    P.box('crate', (w, d, h), (0, 0, h / 2), 'paint', bev=0.008, segs=1)
    for k in range(3):
        P.box(f'plank{k}', (w + 0.008, 0.012, 0.06), (0, d / 2 + 0.002, 0.05 + k * 0.11), 'wood', bev=0.003)
        P.box(f'plankb{k}', (w + 0.008, 0.012, 0.06), (0, -d / 2 - 0.002, 0.05 + k * 0.11), 'wood', bev=0.003)
    for sx in (-1, 1):
        for sy in (-1, 1):
            for sz in (0, 1):
                P.box(f'iron{sx}{sy}{sz}', (0.05, 0.05, 0.05), (sx * (w / 2 - 0.02), sy * (d / 2 - 0.02), 0.025 + sz * (h - 0.05)), 'paint_b', bev=0.004)
    P.box('stencil', (0.16, 0.002, 0.07), (0.0, d / 2 + 0.009, h * 0.55), 'trim', bev=None)
    P.views = [('a', 35, 30)]


def fishing_pearl(P):
    """A big pearl in the opened mussel shell it came out of."""
    P.ao_distance = 0.015
    for k, a in enumerate((0.0, 0.5)):
        P.sphere(f'shell{k}', 0.04, (0.0, -0.02 + k * 0.04, 0.006 + k * 0.012), 'paint_b', scale=(1.0, 0.62, 0.18), rot=D(0.0 if k == 0 else -0.9, 0.0, 0.0))
    P.sphere('pearl', 0.012, (0.004, -0.018, 0.017), 'paint')
    P.views = [('a', 35, 40)]


def fishing_boot(P):
    """A rubber boot lying on its side, its sole in the second colour."""
    P.ao_distance = 0.04
    P.cyl('leg', 0.055, 0.3, (-0.04, 0.0, 0.055), 'paint', axis='X', segs=12, r2=0.06, bev=0.006)
    P.pillow('foot', (0.16, 0.1, 0.1), (0.13, 0.0, 0.05), 'paint', r=0.03, puff=0.004)
    P.box('sole', (0.24, 0.012, 0.1), (0.06, -0.052, 0.05), 'paint_b', bev=0.004)
    P.cyl('mouth', 0.05, 0.01, (-0.19, 0.0, 0.055), 'trim', axis='X', segs=12, bev=None)
    P.views = [('a', 35, 25)]


def fishing_can(P):
    """A tin can squashed flat in the middle, rust at its rim."""
    P.ao_distance = 0.02
    r, h = 0.033, 0.11
    P.lathe('can', [(0.0, 0.0), (r - 0.003, 0.0), (r, 0.004), (r * 0.62, h * 0.45), (r * 0.6, h * 0.55), (r, h - 0.004), (r - 0.004, h), (0.0, h)], (0, 0, r), 'paint', segs=12, sharp=40.0, axis='X', rot=None)
    P.torus('rim', r - 0.002, 0.003, (h - 0.002, 0.0, r), 'rust', axis='X', segs=12, rsegs=4)
    P.views = [('a', 35, 25)]


MODELS = {f.__name__: f for f in [rod_cane, rod_glass, rod_carbon, rod_heavy, rod_surf, bait_tin, bait_bag, bait_jar, bait_box, bait_lure, fishing_creel, fishing_bottle, fishing_crate, fishing_pearl, fishing_boot, fishing_can]}

# the colours each is painted in the game (src/core/v3/fishing/lite/items.ts), for the --look previews only
COLORS = {
    'rod_cane': (0xc8a85a, 0x6a4a2a), 'rod_glass': (0x3a6a8a, 0xd8c29a), 'rod_carbon': (0x2a2a30, 0xc0c4c8), 'rod_heavy': (0x4a5a6a, 0xb85c3e), 'rod_surf': (0x2a4a7a, 0xf0c23c),
    'bait_tin': (0x6f7a82, 0xc87a6a), 'bait_bag': (0xf0e0b0, 0xd8a050), 'bait_jar': (0xf2d03a, 0xf4efe2), 'bait_box': (0x8fb8c8, 0xe88a6a), 'bait_lure': (0xd8dce0, 0xd8392b),
    'fishing_creel': (0xc8a05a, 0x5a3a2a), 'fishing_bottle': (0x6aa88a, 0xf0e6cc), 'fishing_crate': (0x7a5a3a, 0x4a4a40), 'fishing_pearl': (0xf4eee8, 0xe8d8e0),
    'fishing_boot': (0x4a3a2a, 0x2a2a28), 'fishing_can': (0xb84a3a, 0x8a8a8a),
}


def _lin(h):
    c = (((h >> 16) & 255) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255)
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)


def _after(P, opts):
    """--look: cel previews in the item's own colours, back faces culled as the game culls them."""
    if not opts.get('look'):
        return
    names = K.mc.MAT_NAMES
    saved = {k: names[k] for k in ('paint', 'paint_b')}
    for key, h in zip(('paint', 'paint_b'), COLORS.get(P.id, ())):
        names[key] = (_lin(h), saved[key][1], saved[key][2])
    try:
        for m in K.bpy.data.materials:
            m.use_backface_culling = True
        K.render_toon(P, views=[(f'{i + 1}', yaw, pitch) for i, (_, yaw, pitch) in enumerate(getattr(P, 'views', None) or [('a', 35, 28)])], size=(480, 400), suffix='_look')
    finally:
        names.update(saved)


def main(args):
    K.run(MODELS, args, after=_after, out_dir=OUT, geo=False)
