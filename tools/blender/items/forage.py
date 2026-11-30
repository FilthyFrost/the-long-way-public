"""
Forage in the hand (src/core/v3/forage/items.ts, node W3): one model a family of thing — a mushroom, a handful of
berries, a fruit, a bunch of leaves, a root … — and the forager's tools, as models:

    blender -b --factory-startup --python tools/blender/build.py -- items/forage [<model>|all] [--norender]

Writes public/models/modcar/items/<model>.glb: root mesh PART, origin at the bottom centre, x forward, resting
on z = 0 the way it lies on the ground or in a boot, conventional material names only, AO in 'Col'. `paint` and
`paint_b` take the item's paint and paint2 (a forage kind's first two colours: the cap and the stem of a
mushroom, the berry and its leaf), so one model serves every kind of its family. These are small things seen in
the hand and in a hotbar picture: a handful of simple solids each, no text, no images.
"""
import math

from parts import _kit as K
from items.junk import settle

OUT = 'public/models/modcar/items'


def D(*rad):
    """Radians in, _kit.mat4's degrees out."""
    return tuple(math.degrees(a) for a in rad)


def jit(k, a=0.0):
    """A fixed pseudo-random number in [-0.5, 0.5) (the same on every run)."""
    v = math.sin(k * 12.9898 + a * 78.233) * 43758.5453
    return (v - math.floor(v)) - 0.5


# ------------------------------------------------------------------------------------------------ what is picked
# Lush, plump, tomato-scale (~10–15 cm) cartoon bundles & clusters so picked wild forage feels hearty in hand and world.

def forage_mushroom(P):
    """A hearty cluster of three plump fat mushrooms: broad glossy domed caps in paint, thick swollen stems in paint_b."""
    P.ao_distance = 0.05
    # hero chunky mushroom
    P.lathe('stem', [(0.0, 0.0), (0.025, 0.0), (0.030, 0.018), (0.024, 0.055), (0.019, 0.080), (0.0, 0.080)],
            loc=(-0.014, -0.006, 0.0), material='paint_b', segs=18, sharp=50.0)
    P.lathe('cap', [(0.0, 0.072), (0.044, 0.070), (0.062, 0.076), (0.064, 0.088), (0.052, 0.112), (0.028, 0.126),
                    (0.0, 0.130)], loc=(-0.014, -0.006, 0.0), material='paint', segs=20, sharp=60.0)
    # medium leaning buddy
    P.lathe('stem2', [(0.0, 0.0), (0.017, 0.0), (0.020, 0.014), (0.015, 0.050), (0.0, 0.050)],
            loc=(0.048, 0.026, 0.0), rot=D(0.14, 0.18, 0.4), material='paint_b', segs=14, sharp=50.0)
    P.lathe('cap2', [(0.0, 0.045), (0.030, 0.044), (0.042, 0.050), (0.040, 0.062), (0.024, 0.078), (0.0, 0.084)],
            loc=(0.048, 0.026, 0.0), rot=D(0.14, 0.18, 0.4), material='paint', segs=16, sharp=60.0)
    # plump baby button
    P.lathe('stem3', [(0.0, 0.0), (0.014, 0.0), (0.016, 0.012), (0.012, 0.034), (0.0, 0.034)],
            loc=(0.028, -0.042, 0.0), rot=D(-0.18, 0.12, -0.5), material='paint_b', segs=12, sharp=50.0)
    P.lathe('cap3', [(0.0, 0.030), (0.024, 0.030), (0.032, 0.036), (0.028, 0.048), (0.015, 0.058), (0.0, 0.062)],
            loc=(0.028, -0.042, 0.0), rot=D(-0.18, 0.12, -0.5), material='paint', segs=14, sharp=60.0)
    P.views = [('a', 35, 20), ('b', 215, 25)]


def forage_truffle(P):
    """A chunky knobbly truffle cluster with a pale marbled cut face."""
    P.ao_distance = 0.05
    knobs = [(0.0, 0.0, 0.034, 0.038, (1.1, 0.95, 0.88)), (0.026, 0.018, 0.036, 0.028, (1.0, 1.0, 0.9)),
             (-0.022, 0.020, 0.028, 0.026, (1.0, 1.1, 0.85)), (0.008, -0.026, 0.026, 0.024, (1.2, 1.0, 0.85))]
    for i, (x, y, z, r, s) in enumerate(knobs):
        P.sphere('knob', r, (x, y, z), 'paint', u=10, v=6, scale=s, rot=(i * 0.7, i * 0.4, i))
    P.sphere('cut', 0.020, (0.034, -0.004, 0.054), 'paint_b', u=10, v=5, scale=(1.0, 1.0, 0.3))
    P.views = [('a', 35, 25), ('b', 215, 25)]


def forage_berries(P):
    """A lush overflowing heap of 16 plump berries cradled on three curved leaves (~14 x 13 x 9.5 cm)."""
    P.ao_distance = 0.04
    for i in range(3):
        a = i * math.tau / 3 + 0.25
        P.sphere(f'leaf{i}', 0.058, (0.022 * math.cos(a), 0.022 * math.sin(a), 0.012), 'paint_b', u=12, v=5,
                 scale=(1.25, 0.82, 0.16), rot=D(0.18 * math.sin(a), -0.18 * math.cos(a), a))
    # bottom ring (7), mid ring (6), high crown (3)
    spots = [
        (0.0, 0.0, 0.024), (0.034, 0.006, 0.024), (-0.032, 0.012, 0.024), (0.014, 0.032, 0.024),
        (-0.018, -0.030, 0.024), (0.022, -0.028, 0.024), (-0.032, -0.016, 0.023),
        (0.020, 0.014, 0.048), (-0.020, 0.016, 0.048), (0.004, -0.022, 0.048),
        (-0.022, -0.010, 0.046), (0.024, -0.012, 0.046), (0.0, 0.004, 0.049),
        (0.010, 0.006, 0.070), (-0.012, 0.002, 0.068), (0.002, -0.010, 0.069),
    ]
    for k, (x, y, z) in enumerate(spots):
        P.sphere('berry', 0.0195 + 0.003 * jit(k), (x, y, z), 'paint', u=10, v=6)
    P.views = [('a', 35, 30), ('b', 215, 30)]


def forage_fruit(P):
    """A lush pair of plump tomato-scale fruits nestled together with woody stalks and crisp leaves (~14 x 11 x 11 cm)."""
    P.ao_distance = 0.05
    # primary plump fruit
    P.sphere('fruit', 0.052, (-0.020, -0.006, 0.048), 'paint', u=16, v=10, scale=(1.04, 1.02, 0.92))
    P.cyl('stalk', 0.004, 0.026, (-0.018, -0.006, 0.102), 'wood', segs=8, bev=None)
    P.sphere('leaf1', 0.028, (0.004, 0.008, 0.100), 'paint_b', u=10, v=5, scale=(1.35, 0.72, 0.16), rot=D(0.1, -0.35, 0.35))
    P.sphere('leaf2', 0.022, (-0.036, 0.010, 0.098), 'paint_b', u=10, v=5, scale=(1.25, 0.68, 0.16), rot=D(-0.12, 0.32, 2.5))
    # twin plump fruit leaning alongside
    P.sphere('fruit2', 0.042, (0.044, 0.018, 0.039), 'paint', u=14, v=8, scale=(1.02, 1.0, 0.92), rot=D(0.15, -0.1, 0.4))
    P.cyl('stalk2', 0.0035, 0.022, (0.048, 0.020, 0.082), 'wood', segs=8, rot=D(0.15, -0.1, 0.0), bev=None)
    P.sphere('leaf3', 0.024, (0.062, 0.006, 0.078), 'paint_b', u=10, v=5, scale=(1.3, 0.68, 0.16), rot=D(0.15, -0.4, -0.6))
    P.views = [('a', 35, 20), ('b', 215, 20)]


def forage_leaves(P):
    """A full, tied market-bundle of 12 thick curved wild greens fanning up in 3D (~15 x 12 x 9.5 cm)."""
    P.ao_distance = 0.04
    # tied crisp stem grip + twine wrap (stalks penetrate deeply into the leaf cluster)
    P.cyl('stalks', 0.019, 0.076, (-0.038, 0.0, 0.028), 'paint_b', axis='X', segs=12, bev=0.003)
    P.torus('tie', 0.021, 0.0045, loc=(-0.042, 0.0, 0.028), axis='X', material='wood', segs=16, rsegs=6)
    # 12 plump curved leaves fanned out across 3 volumetric tiers (zero pancake flatness!)
    for i in range(12):
        tier = i % 3
        a = (i / 12.0) * math.tau + 0.25 * tier
        pitch = -0.35 - 0.22 * tier + 0.08 * jit(i)
        yaw = -0.55 + (i % 4) * 0.36
        ox = 0.008 + 0.024 * math.cos(yaw)
        oy = 0.036 * math.sin(yaw) + 0.016 * math.cos(a)
        oz = 0.026 + 0.022 * tier + 0.012 * math.sin(a)
        P.sphere(f'leaf{i}', 0.052, (ox, oy, oz), 'paint', u=10, v=5, scale=(1.25, 0.56, 0.18),
                 rot=D(0.35 * math.sin(a), pitch, yaw))
    P.views = [('a', 35, 30), ('b', 215, 30)]


def forage_sprig(P):
    """A plump tied herb bouquet: 5 arching stems packed with thick lush leaves & flower tips (~15 x 11 x 9.5 cm)."""
    P.ao_distance = 0.04
    # bound base handle + twine
    P.cyl('bundle', 0.016, 0.068, (-0.042, 0.0, 0.026), 'paint_b', axis='X', segs=12, bev=0.002)
    P.torus('tie', 0.018, 0.0042, loc=(-0.046, 0.0, 0.026), axis='X', material='wood', segs=16, rsegs=6)
    stems = [
        (0.0, 0.040, 0.068),
        (0.028, 0.034, 0.058),
        (-0.028, 0.032, 0.058),
        (0.016, 0.054, 0.078),
        (-0.016, 0.050, 0.074),
    ]
    for k, (sy, sz, ex) in enumerate(stems):
        pts = [(-0.048, sy * 0.15, 0.026), (-0.005, sy * 0.55, 0.026 + sz * 0.55), (ex, sy, 0.026 + sz)]
        P.tube(f'stem{k}', pts, 0.0042, 'paint_b', segs=8, bend=0.02)
        for j in range(4):
            t = 0.25 + j * 0.23
            lx = -0.035 + (ex + 0.035) * t
            ly = sy * t
            lz = 0.026 + sz * t
            s = 1 if (j + k) % 2 else -1
            P.sphere(f'leaf{k}_{j}', 0.024, (lx, ly + s * 0.018, lz + 0.006), 'paint', u=8, v=5,
                     scale=(1.2, 0.68, 0.24), rot=D(s * 0.35, -0.3, s * 0.8))
        # plump herb tip / blossom bud
        P.sphere(f'tip{k}', 0.018, (ex + 0.008, sy, 0.026 + sz + 0.008), 'paint', u=8, v=5, scale=(1.15, 0.9, 0.9))
    P.views = [('a', 35, 30), ('b', 215, 30)]


def forage_root(P):
    """Two hearty plump tapered roots nestled side by side with crisp leafy tops (~19 x 9 x 6 cm)."""
    P.ao_distance = 0.04
    P.lathe('root', [(0.0, 0.0), (0.008, 0.006), (0.016, 0.055), (0.025, 0.115), (0.028, 0.155), (0.020, 0.172),
                     (0.0, 0.176)], loc=(-0.088, -0.020, 0.028), material='paint', axis='X', segs=14, sharp=60.0)
    P.cyl('stalks', 0.013, 0.034, (0.098, -0.020, 0.028), 'paint_b', axis='X', segs=10, bev=None)
    P.lathe('root2', [(0.0, 0.0), (0.007, 0.005), (0.014, 0.045), (0.021, 0.098), (0.023, 0.132), (0.016, 0.145),
                      (0.0, 0.148)], loc=(-0.072, 0.022, 0.024), rot=(0.0, 90.0, 10.0), material='paint', segs=14, sharp=60.0)
    P.cyl('stalks2', 0.011, 0.030, (0.080, 0.046, 0.024), 'paint_b', rot=(0.0, 90.0, 10.0), segs=10, bev=None)
    P.views = [('a', 35, 25), ('b', 215, 25)]


def forage_tuber(P):
    """Two plump chunky tubers side by side with textured eyes (~14 x 11 x 8 cm)."""
    P.ao_distance = 0.04
    P.sphere('tuber', 0.048, (-0.018, -0.010, 0.036), 'paint', u=14, v=8, scale=(1.35, 1.02, 0.78), rot=(0.1, 0.05, 0.25))
    P.sphere('tuber2', 0.038, (0.038, 0.024, 0.030), 'paint', u=12, v=7, scale=(1.25, 0.96, 0.78), rot=(-0.1, 0.08, -0.4))
    for (x, y, z) in [(0.020, 0.006, 0.060), (-0.044, -0.024, 0.058), (-0.012, 0.028, 0.048), (0.048, 0.032, 0.052)]:
        P.sphere('eye', 0.0085, (x, y, z), 'paint_b', u=6, v=4, scale=(1.0, 1.0, 0.5))
    P.views = [('a', 35, 25), ('b', 215, 25)]


def forage_nuts(P):
    """A hearty two-tier heap of 7 chunky plump nuts with caps on a leaf (~13 x 12 x 8.5 cm)."""
    P.ao_distance = 0.04
    P.sphere('leaf', 0.062, (0.0, 0.0, 0.008), 'paint_b', u=12, v=5, scale=(1.15, 0.92, 0.14))
    spots = [
        (0.0, 0.0, 0.024, 0.0), (0.042, 0.010, 0.023, 0.8), (-0.018, 0.038, 0.023, 1.9),
        (0.020, -0.036, 0.023, 2.7), (-0.040, -0.016, 0.022, 4.0),
        (0.014, 0.012, 0.054, 1.1), (-0.016, -0.008, 0.052, 3.2),
    ]
    for (x, y, z, a) in spots:
        P.sphere('nut', 0.0225, (x, y, z), 'paint', u=12, v=7, scale=(1.15, 1.0, 0.95), rot=D(0.0, 0.0, a))
        P.sphere('cap', 0.0155, (x - 0.018 * math.cos(a), y - 0.018 * math.sin(a), z + 0.003), 'paint_b', u=10, v=5,
                 scale=(0.72, 1.0, 1.0), rot=D(0.0, 0.0, a))
    P.views = [('a', 35, 30), ('b', 215, 30)]


def forage_grain(P):
    """A plump tied sheaf of golden grain stalks with full ears (~17 x 10 x 8 cm)."""
    P.ao_distance = 0.04
    P.cyl('stalks', 0.017, 0.072, (-0.052, 0.0, 0.026), 'paint_b', axis='X', segs=12, bev=0.002)
    P.torus('tie', 0.019, 0.0045, loc=(-0.032, 0.0, 0.026), axis='X', material='wood', segs=16, rsegs=6)
    ears = [(0.0, 0.044), (0.026, 0.036), (-0.026, 0.036), (0.014, 0.058), (-0.014, 0.056)]
    for k, (ey, ez) in enumerate(ears):
        for i in range(6):
            s = 1 if i % 2 else -1
            P.sphere(f'grain{k}_{i}', 0.0115, (-0.005 + 0.075 * i / 5.0, ey + s * 0.009, ez + 0.004 * (i % 2)),
                     'paint', u=7, v=4, scale=(1.55, 0.88, 0.88), rot=(0.0, -0.15, s * 0.35))
    P.views = [('a', 35, 30), ('b', 215, 30)]


def forage_flower(P):
    """A cheerful tied nosegay bouquet of 5 plump full flower heads with lush collar leaves (~14 x 13 x 10.5 cm)."""
    P.ao_distance = 0.04
    P.cyl('stems', 0.016, 0.046, (-0.048, 0.0, 0.024), 'paint_b', axis='X', segs=12, bev=0.002)
    P.torus('tie', 0.018, 0.0042, loc=(-0.034, 0.0, 0.024), axis='X', material='wood', segs=16, rsegs=6)
    # lush collar leaves cradling the blooms
    for i in range(5):
        a = -1.1 + i * 0.55
        P.sphere(f'collar{i}', 0.036, (-0.005 + 0.02 * math.cos(a), 0.038 * math.sin(a), 0.024), 'paint_b', u=10, v=4,
                 scale=(1.2, 0.6, 0.16), rot=D(0.25 * math.sin(a), -0.35, a))
    # 5 plump layered blooms facing up/forward
    blooms = [
        (0.018, 0.0, 0.068, 0.028, 0.0, -0.25),
        (0.038, 0.034, 0.052, 0.024, 0.35, -0.35),
        (0.038, -0.034, 0.052, 0.024, -0.35, -0.35),
        (-0.004, 0.032, 0.060, 0.023, 0.30, -0.12),
        (-0.004, -0.032, 0.060, 0.023, -0.30, -0.12),
    ]
    for b, (bx, by, bz, r, rx, ry) in enumerate(blooms):
        for i in range(8):
            a = i * math.tau / 8
            P.sphere(f'pet{b}_{i}', r * 0.72, (bx + r * 0.92 * math.cos(a), by + r * 0.92 * math.sin(a), bz),
                     'paint', u=8, v=4, scale=(1.28, 0.62, 0.24), rot=D(rx, ry, a))
        P.sphere(f'eye{b}', r * 0.52, (bx, by, bz + 0.007), 'paint_b', u=10, v=5, scale=(1.0, 1.0, 0.7))
    P.views = [('a', 35, 35), ('b', 215, 35)]


def forage_shell(P):
    """Three chunky glossy shells heaped together (~13 x 11 x 7.5 cm)."""
    P.ao_distance = 0.04
    prof = [(0.0, 0.0), (0.046, 0.0), (0.049, 0.005), (0.044, 0.016), (0.032, 0.026), (0.016, 0.032), (0.0, 0.034)]
    P.lathe('shell', prof, loc=(-0.016, -0.010, 0.0), material='paint', segs=16, sharp=40.0)
    P.lathe('shell2', [(r * 0.88, z * 0.88) for (r, z) in prof], loc=(0.038, 0.020, 0.018), rot=D(0.45, -0.55, 0.4),
            material='paint', segs=14, sharp=40.0)
    P.lathe('shell3', [(r * 0.80, z * 0.80) for (r, z) in prof], loc=(-0.004, 0.028, 0.032), rot=D(-0.4, 0.35, 1.6),
            material='paint', segs=14, sharp=40.0)
    P.sphere('hinge', 0.010, (-0.052, -0.010, 0.009), 'paint_b', u=8, v=5, scale=(0.8, 1.6, 0.7))
    P.views = [('a', 35, 30), ('b', 215, 30)]


def forage_crab(P):
    """A hearty plump crab: rounded shell, two big claws, six legs (~15 x 16 x 6 cm)."""
    P.ao_distance = 0.04
    P.sphere('body', 0.052, (0.0, 0.0, 0.029), 'paint', u=14, v=7, scale=(0.82, 1.15, 0.48))
    for s in (1, -1):
        P.tube('arm', [(0.024, s * 0.038, 0.026), (0.058, s * 0.058, 0.031), (0.076, s * 0.038, 0.028)], 0.008, 'paint',
               segs=8, bend=0.01)
        P.sphere('claw', 0.019, (0.084, s * 0.030, 0.028), 'paint_b', u=10, v=6, scale=(1.3, 0.82, 0.65))
        for i in range(3):
            x0 = 0.010 - i * 0.020
            P.tube('leg', [(x0, s * 0.050, 0.026), (x0 - 0.006, s * 0.082, 0.038), (x0 - 0.012, s * 0.102, 0.004)], 0.0048,
                   'paint', segs=6, bend=0.01)
        P.sphere('eye', 0.0055, (0.038, s * 0.015, 0.048), 'trim', u=6, v=4)
    P.views = [('a', 35, 35), ('b', 215, 35)]


def forage_kelp(P):
    """A thick rolled & folded bundle of glossy kelp ribbons tied neatly (~16 x 11 x 6.5 cm)."""
    P.ao_distance = 0.04
    for i in range(5):
        a = -0.35 + i * 0.18
        P.sphere(f'blade{i}', 0.088, (0.006 * (i - 2), 0.016 * (i - 2), 0.016 + 0.011 * (i % 3)), 'paint', u=12, v=5,
                 scale=(1.1, 0.36, 0.18), rot=(0.18 * jit(i), 0.12 * jit(i, 2), a))
    P.torus('tie', 0.028, 0.005, loc=(0.0, 0.0, 0.024), axis='X', material='paint_b', segs=16, rsegs=6)
    P.views = [('a', 35, 35), ('b', 215, 35)]


def forage_stone(P):
    """A chunky stone nodule with flat facets and a chip beside it (~12 x 10 x 7.5 cm)."""
    P.ao_distance = 0.04
    P.sphere('stone', 0.048, (0.0, 0.0, 0.032), 'paint', u=6, v=4, scale=(1.25, 0.95, 0.72), rot=(0.3, 0.2, 0.5),
             smooth=False, sharp=5.0)
    P.sphere('chip', 0.022, (0.062, 0.026, 0.014), 'paint_b', u=5, v=3, scale=(1.2, 0.85, 0.65), rot=(0.5, 0.1, 1.2),
             smooth=False, sharp=5.0)
    P.views = [('a', 35, 25), ('b', 215, 25)]


def forage_lump(P):
    """A chunky sculpted mound of clay, resin or compost (~12 x 11 x 8 cm)."""
    P.ao_distance = 0.04
    lumps = [(0.0, 0.0, 0.032, 0.042, (1.2, 1.0, 0.78)), (0.032, 0.018, 0.026, 0.028, (1.0, 1.1, 0.82)),
             (-0.028, 0.014, 0.022, 0.026, (1.1, 0.95, 0.82)), (0.004, -0.032, 0.020, 0.024, (1.2, 1.0, 0.78))]
    for i, (x, y, z, r, s) in enumerate(lumps):
        P.sphere('lump', r, (x, y, z), 'paint', u=10, v=6, scale=s, rot=(0.6 * i, 0.3 * i, i))
    for (x, y, z) in [(0.012, 0.006, 0.062), (-0.022, -0.010, 0.048), (0.038, -0.010, 0.044), (0.0, 0.032, 0.048)]:
        P.sphere('speck', 0.0085, (x, y, z), 'paint_b', u=6, v=4, scale=(1.0, 1.0, 0.6))
    P.views = [('a', 35, 25), ('b', 215, 25)]


def forage_jar(P):
    """A hearty squat honey jar: golden contents in paint, tied cloth lid in paint_b (~10 x 10 x 11.5 cm)."""
    P.ao_distance = 0.05
    P.lathe('jar', [(0.0, 0.0), (0.040, 0.0), (0.046, 0.006), (0.049, 0.042), (0.046, 0.075), (0.036, 0.085),
                    (0.036, 0.096), (0.0, 0.096)], material='paint', segs=20, sharp=40.0)
    P.lathe('lid', [(0.0, 0.093), (0.042, 0.093), (0.045, 0.088), (0.046, 0.102), (0.040, 0.110), (0.0, 0.114)],
            material='paint_b', segs=20, sharp=40.0)
    P.torus('string', 0.039, 0.0028, loc=(0.0, 0.0, 0.090), material='trim', segs=20, rsegs=6)
    P.views = [('a', 35, 20), ('b', 215, 20)]


def forage_cane(P):
    """Three lengths of cane, tied twice."""
    P.ao_distance = 0.04
    for i, (y, z, l) in enumerate([(-0.018, 0.016, 0.30), (0.018, 0.016, 0.28), (0.0, 0.046, 0.29)]):
        P.cyl('cane', 0.015, l, (0.0, y, z), 'paint', axis='X', segs=12, bev=None)
        for k in range(3):
            P.torus('node', 0.0155, 0.0028, loc=(-l / 2 + l * (k + 0.5) / 3 + 0.02 * jit(i, k), y, z), axis='X',
                    material='paint', segs=12, rsegs=4)
    for x in (-0.09, 0.09):
        P.torus('tie', 0.035, 0.004, loc=(x, 0.0, 0.026), axis='X', material='paint_b', segs=16, rsegs=5)
    P.views = [('a', 35, 25), ('b', 215, 25)]


def forage_fibre(P):
    """A chunky hank of twisted plant fibre tied in the middle (~17 x 9 x 6.5 cm)."""
    P.ao_distance = 0.04
    pts = [(-0.085, 0.0, 0.024), (-0.042, 0.016, 0.028), (0.0, 0.0, 0.024), (0.042, -0.016, 0.028), (0.085, 0.0, 0.024)]
    for i in range(5):
        dy = 0.011 * (i - 2.0)
        dz = 0.009 * ((i % 3) - 1)
        P.tube('strand', [(x, y + dy * (1.0 if abs(x) > 0.03 else 0.35), z + dz) for (x, y, z) in pts],
               0.010, 'paint', segs=8, bend=0.03)
    P.torus('tie', 0.020, 0.005, loc=(0.0, 0.0, 0.024), axis='X', material='paint_b', segs=14, rsegs=5)
    P.views = [('a', 35, 30), ('b', 215, 30)]


# ------------------------------------------------------------------------------------------------ the forager's things

def forage_knife(P):
    """A short knife on its side: the blade in the main colour, the wooden handle in the second."""
    P.ao_distance = 0.03
    P.box('blade', (0.095, 0.02, 0.002), (0.052, 0.002, 0.007), 'paint', bev=0.0006)
    P.box('handle', (0.085, 0.022, 0.014), (-0.04, 0.0, 0.007), 'paint_b', bev=0.004)
    P.box('guard', (0.007, 0.028, 0.016), (0.004, 0.0, 0.008), 'steel', bev=0.001)
    P.views = [('a', 35, 35), ('b', 215, 35)]


def forage_trowel(P):
    """A trowel: a pointed scoop, a tang, a turned handle."""
    P.ao_distance = 0.03
    P.sphere('scoop', 0.045, (0.062, 0.0, 0.008), 'paint', u=12, v=5, scale=(1.5, 0.75, 0.16))
    P.cyl('tang', 0.005, 0.05, (-0.015, 0.0, 0.013), 'paint', axis='X', segs=8, bev=None)
    P.cyl('handle', 0.013, 0.09, (-0.085, 0.0, 0.013), 'paint_b', axis='X', segs=12, bev=0.004)
    P.views = [('a', 35, 35), ('b', 215, 35)]


def forage_sickle(P):
    """A sickle: a curved blade drawn out to a point, a handle."""
    P.ao_distance = 0.03
    R = 0.085
    arc = [(0.03 + R * math.cos(t), 0.035 + R * math.sin(t), 0.006) for t in [-2.0 + 0.3 * k for k in range(10)]]
    P.tube('blade', arc, 0.0075, 'paint', segs=6, bend=0.004, radius_fn=lambda u: 1.0 - 0.75 * u)
    # (the handle runs on from where the blade begins)
    P.cyl('handle', 0.012, 0.1, (arc[0][0] - 0.052, arc[0][1] + 0.004, 0.012), 'paint_b', axis='X', segs=12, bev=0.004)
    P.views = [('a', 35, 45), ('b', 215, 45)]


def forage_basket(P):
    """A round wicker basket with a hoop handle."""
    P.ao_distance = 0.08
    P.lathe('basket', [(0.0, 0.0), (0.085, 0.0), (0.095, 0.01), (0.115, 0.1), (0.12, 0.118), (0.113, 0.122),
                       (0.106, 0.118), (0.09, 0.016), (0.0, 0.012)], material='paint', segs=24, sharp=45.0)
    for z in (0.03, 0.055, 0.08):
        P.torus('weave', 0.0955 + (z - 0.01) * 0.222, 0.0035, loc=(0.0, 0.0, z), material='paint', segs=24, rsegs=5)
    P.torus('rim', 0.1165, 0.006, loc=(0.0, 0.0, 0.12), material='paint_b', segs=24, rsegs=6)
    P.torus('handle', 0.114, 0.005, loc=(0.0, 0.0, 0.12), axis='Y', material='paint_b', segs=20, rsegs=6, arc=math.pi,
            a0=math.pi)
    P.views = [('a', 35, 25), ('b', 215, 25)]


def forage_page(P):
    """A page torn from a field guide: a plate drawn on it in the second colour, a few lines of print."""
    P.ao_distance = 0.02
    P.box('page', (0.15, 0.105, 0.0016), (0.0, 0.0, 0.0008), 'paint', bev=None)
    P.box('plate', (0.06, 0.05, 0.0008), (-0.035, 0.016, 0.002), 'paint_b', bev=None)
    for i in range(4):
        P.box('line', (0.052 - 0.008 * (i % 2), 0.004, 0.0006), (0.04 - 0.004 * (i % 2), 0.034 - i * 0.014, 0.0019),
              'trim', bev=None)
    for i in range(2):
        P.box('line', (0.12, 0.004, 0.0006), (0.0, -0.028 - i * 0.014, 0.0019), 'trim', bev=None)
    P.views = [('a', 35, 55), ('b', 215, 55)]


MODELS = {
    'forage_mushroom': forage_mushroom,
    'forage_truffle': forage_truffle,
    'forage_berries': forage_berries,
    'forage_fruit': forage_fruit,
    'forage_leaves': forage_leaves,
    'forage_sprig': forage_sprig,
    'forage_root': forage_root,
    'forage_tuber': forage_tuber,
    'forage_nuts': forage_nuts,
    'forage_grain': forage_grain,
    'forage_flower': forage_flower,
    'forage_shell': forage_shell,
    'forage_crab': forage_crab,
    'forage_kelp': forage_kelp,
    'forage_stone': forage_stone,
    'forage_lump': forage_lump,
    'forage_jar': forage_jar,
    'forage_cane': forage_cane,
    'forage_fibre': forage_fibre,
    'forage_knife': forage_knife,
    'forage_trowel': forage_trowel,
    'forage_sickle': forage_sickle,
    'forage_basket': forage_basket,
    'forage_page': forage_page,
}


def main(args):
    # every model is set down on z = 0 with its footprint over the origin (the builders place things by eye)
    table = {}
    for pid, build in MODELS.items():
        def settled(P, build=build):
            build(P)
            settle(P, center=True)
        table[pid] = settled
    K.run(table, args, out_dir=OUT, geo=False)
