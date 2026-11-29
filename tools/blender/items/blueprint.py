"""
Engineering blueprint models (Pillar 4):

    blender -b --factory-startup --python tools/blender/build.py -- items/blueprint [bp_scroll|bp_sheet|all] [--norender]

Writes public/models/modcar/items/<model>.glb:
  * bp_scroll.glb — ground/shelf pickup: rolled Prussian-blue engineering scroll tied with twine and pale
    paper core visible at both ends. Uses standard materials ONLY (no P_ mover, no ownLook) so ground/shelf
    blueprint scrolls stay 100% batched in MergedCar (+0 steady-state draw calls).
  * bp_sheet.glb  — held unfolded 4:3 engineering sheet (0.36 m wide along X, 0.27 m tall along Blender Z =
    Three.js Y, front printed face pointing toward Blender -Y = Three.js +Z toward the player's eyes).
    Includes a dedicated child mesh `P_blueprint` with clean planar [0, 1] x [0, 1] UV mapping so runtime
    `blueprintVisual.ts` binds a lazy-cached 512x384 CanvasTexture (tex.flipY = false) with upright,
    unmirrored text and schematics, and `held.ts` unfolds it cleanly by scaling `scale.x: 0.16 -> 1.0`.
"""
import math
import os

import bmesh
from mathutils import Matrix

from parts import _kit as K
from parts._kit import V, mat4
from items import junk as J
from items import nd_home as H

OUT = 'public/models/modcar/items'
TAU = math.tau

COLORS = {
    'bp_scroll': (0x1b4d89, 0xeef3f8),
    'bp_sheet': (0x1b4d89, 0xeef3f8),
}


def bp_scroll(P):
    """Rolled Prussian-blue engineering scroll lying on the ground/shelf (0.30 m long along X, 0.056 m diameter):
    hollow outer paper cylinder with an overlapping spiral edge, concentric pale cream paper layers visible at
    both open ends, a crisp pale band near one end, and a double twine tie with knot in the middle."""
    P.ao_distance = 0.025
    L = 0.30
    R = 0.026
    zc = R + 0.002

    # Outer hollow rolled sheet (thick shell open at both ends along X)
    prof_out = [
        (R - 0.0035, -L / 2),
        (R, -L / 2),
        (R, L / 2),
        (R - 0.0035, L / 2),
    ]
    P.lathe('scroll_outer', prof_out, loc=(0.0, 0.0, zc), material='paint', axis='X', segs=28, loop=True, sharp=45.0)

    # Slight overlapping paper lip along the top-front of the roll so it reads unmistakably as rolled paper
    bm = bmesh.new()
    segs_lip = 8
    a0, a1 = math.radians(18), math.radians(78)
    for k in range(segs_lip):
        t0, t1 = k / segs_lip, (k + 1) / segs_lip
        ang0 = a0 + (a1 - a0) * t0
        ang1 = a0 + (a1 - a0) * t1
        r0 = R + 0.0005 + 0.0022 * t0
        r1 = R + 0.0005 + 0.0022 * t1
        p00 = V((-L / 2, math.cos(ang0) * r0, zc + math.sin(ang0) * r0))
        p01 = V((L / 2, math.cos(ang0) * r0, zc + math.sin(ang0) * r0))
        p11 = V((L / 2, math.cos(ang1) * r1, zc + math.sin(ang1) * r1))
        p10 = V((-L / 2, math.cos(ang1) * r1, zc + math.sin(ang1) * r1))
        vs = [bm.verts.new(p) for p in (p00, p01, p11, p10)]
        bm.faces.new(vs)
    bmesh.ops.solidify(bm, geom=bm.faces[:], thickness=0.0018)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    P.mesh('scroll_lip', bm, 'paint', bev=None, sharp=55.0)

    # Inner cream paper spiral layers visible at both open ends
    for (r_in, inset) in ((R - 0.0055, 0.002), (R - 0.0115, 0.004), (R - 0.0175, 0.006)):
        ll = L - inset * 2
        prof_in = [(r_in - 0.002, -ll / 2), (r_in, -ll / 2), (r_in, ll / 2), (r_in - 0.002, ll / 2)]
        P.lathe('paper_core', prof_in, loc=(0.0, 0.0, zc), material='paint_b', axis='X', segs=22, loop=True, sharp=45.0)

    # Recessed dark hollow center bore so ends have crisp depth
    P.cyl('bore_cap', R - 0.0195, L - 0.04, loc=(0.0, 0.0, zc), material='trim', axis='X', segs=16, bev=None)

    # Pale paper index sleeve band near the +X end
    P.lathe(
        'title_band',
        [(R + 0.0004, 0.068), (R + 0.0020, 0.069), (R + 0.0020, 0.106), (R + 0.0004, 0.107)],
        loc=(0.0, 0.0, zc),
        material='paint_b',
        axis='X',
        segs=28,
        loop=True,
        sharp=45.0,
    )

    # Double twine wrap around the middle + neat bow/knot on top
    for dx in (-0.0065, 0.0065):
        P.torus('twine', R + 0.0022, 0.0024, loc=(dx, 0.0, zc), axis='X', segs=28, rsegs=6, material='wood')
    P.sphere('knot', 0.0052, loc=(0.0, 0.0, zc + R + 0.0038), material='wood', u=10, v=6, scale=(1.2, 1.0, 0.8))
    for sy in (-1, 1):
        P.tube(
            'twine_tail',
            [
                (0.0, 0.0, zc + R + 0.004),
                (sy * 0.012, sy * 0.010, zc + R + 0.009),
                (sy * 0.026, sy * 0.005, zc + R + 0.001),
            ],
            0.0018,
            'wood',
            segs=6,
            bend=0.004,
        )
    P.views = [('a', 32, 24), ('b', 210, 28)]


def bp_sheet(P):
    """Held unfolded 4:3 engineering blueprint sheet (W=0.36 m along X, H=0.27 m along Blender Z = Three.js Y).
    The front face points toward Blender -Y (= Three.js +Z, straight at the player's eyes in HeldThing) with
    a slight natural unrolled curl along the left/right edges.

    The printed front surface is exported as a dedicated child mesh `P_blueprint` with exact [0, 1] x [0, 1]
    planar UV mapping:
      - u = 0 at left (-X), u = 1 at right (+X)
      - Blender v = 1 (glTF v = 0, Canvas y = 0 TOP) at top (+Z)
      - Blender v = 0 (glTF v = 1, Canvas y = H BOTTOM) at bottom (z_bot)
    """
    P.ao_distance = 0.02
    W = 0.36
    H_sheet = 0.27
    nx, nz = 12, 6
    thick = 0.0026

    def curl_y(u):
        # Gentle unrolled paper curl: edges bow slightly toward the player (-Y in Blender = +Z in Three.js)
        s = 2.0 * u - 1.0
        return -0.014 * (s * s) + 0.003 * math.cos(math.pi * s)

    # 1. Backing paper sheet (PART, Prussian-blue border on front margin & pale cream engineering paper on back)
    bm_back = bmesh.new()
    front_v = []
    back_v = []
    for i in range(nx + 1):
        u = i / nx
        x = -W / 2 + W * u
        y_mid = curl_y(u)
        cf, cb = [], []
        for j in range(nz + 1):
            v = j / nz
            z = H_sheet * v
            cf.append(bm_back.verts.new((x, y_mid - thick / 2, z)))
            cb.append(bm_back.verts.new((x, y_mid + thick / 2, z)))
        front_v.append(cf)
        back_v.append(cb)

    for i in range(nx):
        for j in range(nz):
            # Front (-Y) faces -> paint (Prussian blue rim)
            ff = bm_back.faces.new((front_v[i][j], front_v[i + 1][j], front_v[i + 1][j + 1], front_v[i][j + 1]))
            ff.material_index = 0
            # Back (+Y) faces -> paint_b (pale cream paper reverse)
            fb = bm_back.faces.new((back_v[i][j], back_v[i][j + 1], back_v[i + 1][j + 1], back_v[i + 1][j]))
            fb.material_index = 1

    # Perimeter edge walls
    for i in range(nx):
        f_bot = bm_back.faces.new((back_v[i][0], back_v[i + 1][0], front_v[i + 1][0], front_v[i][0]))
        f_top = bm_back.faces.new((front_v[i][nz], front_v[i + 1][nz], back_v[i + 1][nz], back_v[i][nz]))
        f_bot.material_index = 1
        f_top.material_index = 1
    for j in range(nz):
        f_l = bm_back.faces.new((front_v[0][j], front_v[0][j + 1], back_v[0][j + 1], back_v[0][j]))
        f_r = bm_back.faces.new((back_v[nx][j], back_v[nx][j + 1], front_v[nx][j + 1], front_v[nx][j]))
        f_l.material_index = 1
        f_r.material_index = 1

    bmesh.ops.recalc_face_normals(bm_back, faces=bm_back.faces[:])
    P.mesh('sheet_body', bm_back, ['paint', 'paint_b'], bev=None, sharp=55.0)

    # Subtle curled scroll-edge rims on left & right edges (looks like freshly unrolled blueprint held in hands)
    for sx in (-1, 1):
        u = 0.0 if sx < 0 else 1.0
        P.cyl(
            'edge_curl',
            0.0052,
            H_sheet + 0.002,
            loc=(sx * (W / 2 - 0.001), curl_y(u) - 0.0022, H_sheet / 2),
            material='paint',
            axis='Z',
            segs=14,
            bev=0.001,
        )

    # 2. Dedicated UV-mapped front print surface `P_blueprint` (slightly proud of front -Y face)
    margin_x = 0.006
    margin_z = 0.005
    w_in = W - 2 * margin_x
    h_in = H_sheet - 2 * margin_z
    bm_uv = bmesh.new()
    uv_lay = bm_uv.loops.layers.uv.new('UVMap')
    grid = []
    for i in range(nx + 1):
        u_in = i / nx
        x = -w_in / 2 + w_in * u_in
        u_sheet = (x + W / 2) / W
        y_face = curl_y(u_sheet) - thick / 2 - 0.0012
        col = []
        for j in range(nz + 1):
            v_in = j / nz
            z = margin_z + h_in * v_in
            col.append(bm_uv.verts.new((x, y_face, z)))
        grid.append(col)

    for i in range(nx):
        for j in range(nz):
            f = bm_uv.faces.new((grid[i][j], grid[i + 1][j], grid[i + 1][j + 1], grid[i][j + 1]))
            # Assign exact [0, 1] x [0, 1] UV (Blender v=1 top -> glTF v=0 top -> Canvas y=0 top with flipY=false)
            u0, u1 = i / nx, (i + 1) / nx
            v0, v1 = j / nz, (j + 1) / nz
            uvs = ((u0, v0), (u1, v0), (u1, v1), (u0, v1))
            for lp, uv in zip(f.loops, uvs):
                lp[uv_lay].uv = uv

    bmesh.ops.recalc_face_normals(bm_uv, faces=bm_uv.faces[:])
    # Ensure front normal points strictly toward -Y (Three.js +Z toward camera)
    for f in bm_uv.faces:
        if f.normal.y > 0:
            f.normal_flip()
    bp_obj = P.mesh('blueprint_face', bm_uv, 'paint', bev=None, sharp=70.0)
    P.mover('P_blueprint', [bp_obj], (0.0, 0.0, H_sheet / 2))
    P.views = [('a', -90, 8), ('b', 90, 15)]

    # Settle onto z = 0 (statics + movers), finish, then write planar UVMap onto P_blueprint
    # AFTER _canonical() (since _canonical rebuilds meshes via from_pydata without UV layers).
    d = J.settle(P, center=False)
    if d.length > 1e-7:
        m = Matrix.Translation(d)
        for (_, objs, pivot) in P.movers:
            for o in objs:
                o.data.transform(m)
                for c in P.cfg[o.name]['cutters']:
                    c.data.transform(m)
            pivot.x += d.x
            pivot.y += d.y
            pivot.z += d.z
    P.finish()

    bp_mover = next(o for o in P.mover_objs if o.name == 'P_blueprint')
    me = bp_mover.data
    uv_layer = me.uv_layers.get('UVMap') or me.uv_layers.new(name='UVMap')
    me.uv_layers.active = uv_layer
    xs = [v.co.x for v in me.vertices]
    zs = [v.co.z for v in me.vertices]
    x0, x1 = min(xs), max(xs)
    z0, z1 = min(zs), max(zs)
    dx = max(x1 - x0, 1e-6)
    dz = max(z1 - z0, 1e-6)
    for poly in me.polygons:
        for li in poly.loop_indices:
            co = me.vertices[me.loops[li].vertex_index].co
            uv_layer.data[li].uv = (
                max(0.0, min(1.0, (co.x - x0) / dx)),
                max(0.0, min(1.0, (co.z - z0) / dz)),
            )

    P.export(os.path.join(OUT, f'{P.id}.glb'))
    e = P.geo_entry()
    print(f'PART {P.id}: {P.tris} tris, bbox {e["bbox"]} (with planar UVMap on P_blueprint)')
    return {P.id: e}


MODELS = {
    'bp_scroll': H.settled(bp_scroll),
    'bp_sheet': bp_sheet,
}


def _after(P, opts):
    J.COLORS.update(COLORS)
    J._after(P, opts)


def main(args):
    K.run(MODELS, args, after=_after, out_dir=OUT, geo=False)
