# Builds the coastal town in Blender, from the same numbers as the original
# drawn scenery (Scenery.astro): the coast, three hill layers, the island, the
# house clusters, the white church, the tree clumps and the canoes.
#
# The drawing is a 2400x300 view; here it becomes a real scene seen by a camera
# at eye height EYE, with a focal length of F "drawing pixels". Anything that
# sat at (x, y) in the drawing sits on the ray through that pixel, at a depth
# found from where it touched the ground. So from the site's camera (see
# lib/scene3d.ts, which uses the same F / EYE / HZ) everything lands where it
# was drawn, but it is a real 3D scene.
#
# Run inside Blender:  exec(open(".../art/build_town.py").read())
# World (Blender): X right, Y away from the camera, Z up. glTF export flips to Y up.

import bpy, bmesh, math
from mathutils import Vector, Matrix

F = 1714.0  # focal length, in drawing pixels (70 degrees across the 2400 wide view)
EYE = 0.75  # camera height above the water
HZ = 172.0  # the horizon row of the drawing
ROOT = "/Users/vcampos/Dev/eovictor/site"

# ── colours (the site recolours them from its theme; these are placeholders) ──
def lin(c):
    c /= 255
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
def hexcol(h):
    h = h.lstrip("#")
    r, g, b = [int(h[i:i + 2], 16) for i in (0, 2, 4)]
    return (lin(r), lin(g), lin(b), 1)

COLORS = {
    "sand": "#e1dccb", "hill_front": "#a4b99d", "hill_near": "#bccbb3", "hill_far": "#d1dacb",
    "wall": "#fcf8ee", "wall_warm": "#efe0bd", "wall_cool": "#dbe5e6", "wall_rose": "#ecd2c6",
    "roof": "#c4694f", "window": "#8fadb8", "trim_1": "#5f8591", "trim_2": "#7a8f74", "trim_3": "#b9945a",
    "foliage": "#8fae8a", "foliage_dark": "#7c9b7a", "foliage_warm": "#a3b286",
    "wood": "#7a6a55", "palm": "#6f9a74", "hull": "#3d6f7d", "sail": "#fcf8ee", "lantern": "#e3b567",
    "skin": "#b8876a", "shirt": "#c4694f", "straw": "#d9c28a", "motor": "#4a5560", "foam": "#fcf8ee", "trim": "#fcf8ee", "fish": "#5a7a85", "trousers": "#4a4f5a", "plaza": "#d8cfb6", "path": "#cfc29a", "field_a": "#a6bd8f", "field_b": "#c6b47e", "crate": "#9a8466",
}

# ── the drawing's own functions ───────────────────────────────────────────────
def rnd(n):
    v = math.sin(n * 127.1) * 43758.5453
    return v - math.floor(v)

def at(x, keys):
    if x <= keys[0][0]:
        return keys[0][1]
    for (x0, y0), (x1, y1) in zip(keys, keys[1:]):
        if x <= x1:
            return y0 + (y1 - y0) * ((1 - math.cos(math.pi * (x - x0) / (x1 - x0))) / 2)
    return keys[-1][1]

def sstep(a, b, x):
    t = max(0.0, min(1.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)

WL = [(0, 214), (120, 216), (260, 211), (380, 215), (520, 210), (640, 214), (760, 208), (860, 212),
      (960, 204), (1040, 203), (1100, 195), (1160, 199), (1240, 188), (1300, 190), (1370, 179), (1440, 172)]
FAR = [(0, 122), (180, 102), (380, 96), (580, 118), (780, 140), (960, 158), (1150, 169), (1440, 172)]
MID = [(0, 160), (200, 140), (420, 134), (640, 150), (860, 170), (1050, 184), (1300, 184)]
GROUND = [(0, 192), (300, 186), (560, 190), (800, 196), (1000, 199), (1180, 196)]
ISLAND = [(2000, 172), (2100, 160), (2220, 152), (2330, 150), (2400, 154)]

def wl_at(x):
    return at(x, WL) + 1.4 * math.sin(x * 0.045 + 1) + 0.9 * math.sin(x * 0.13 + 2)
def sand_at(x):
    return 1.6 + 1.8 * (0.5 + 0.5 * math.sin(x * 0.021 + 0.5)) * (0.6 + 0.4 * math.sin(x * 0.07))

# ── terrain: a cross-section per drawing column ──────────────────────────────
def profile(x):
    wl, sd = wl_at(x), sand_at(x)
    d0 = F * EYE / max(wl + sd - HZ, 6.0)  # where the water meets the sand
    dw = F * EYE / max(wl - HZ, 6.0)  # where the sand meets the land
    wg, wm, wf = sstep(1060, 1180, x), sstep(1180, 1300, x), sstep(1300, 1440, x)
    gk = at(x, GROUND) * (1 - wg) + wl * wg
    mk = at(x, MID) * (1 - wm) + wl * wm
    fk = at(x, FAR) * (1 - wf) + min(wl, HZ + 3) * wf
    hg = 0.06 * (1 - wg)
    d1 = max(dw * 1.04, F * (EYE - hg) / max(gk - HZ, 3.0))
    d2 = d1 * 1.38
    hm = max(hg + 0.03, EYE - (mk - HZ) * d2 / F) * (1 + 0.06 * math.sin(x * 0.09 + 1) + 0.05 * math.sin(x * 0.23 + 2))
    d3 = d2 * 1.45
    hf = max(EYE - (fk - HZ) * d3 / F, hm + 0.04) * (1 + 0.05 * math.sin(x * 0.13 + 4) + 0.04 * math.sin(x * 0.31))
    d4 = d3 * 1.3
    return dict(d0=d0, dw=dw, d1=d1, d2=d2, d3=d3, hg=hg, hm=hm, hf=hf,
                pts=[(d0 * 0.96, -0.08), (d0, 0.0), (dw, 0.015), (d1, hg), (d2, hm), (d3, hf), (d4, hf * 0.35)])

def hat(p, d):
    pts = p["pts"]
    if d <= pts[0][0]:
        return pts[0][1]
    for (da, ha), (db, hb) in zip(pts, pts[1:]):
        if d <= db:
            t = (1 - math.cos(math.pi * (d - da) / (db - da))) / 2
            return ha + (hb - ha) * t
    return pts[-1][1]

def depth_at_screen(x, ys):
    """the depth at which the land, in column x, is seen at drawing row ys"""
    p = profile(x)
    lo, hi = p["dw"] * 0.98, p["d3"]
    for i in range(161):
        d = lo + (hi - lo) * i / 160
        if HZ + F * (EYE - hat(p, d)) / d <= ys:
            return d, p
    return hi, p

def world(x, d, z=0.0):
    return Vector(((x - 1200.0) * d / F, d, z))

# ── fresh scene ───────────────────────────────────────────────────────────────
for o in list(bpy.data.objects):
    if o.name not in ("PreviewCam", "PreviewSun"):
        bpy.data.objects.remove(o, do_unlink=True)
for blocks in (bpy.data.meshes, bpy.data.materials):
    for b in list(blocks):
        blocks.remove(b)
for c in list(bpy.data.collections):
    bpy.data.collections.remove(c)
col = bpy.data.collections.new("Town")
bpy.context.scene.collection.children.link(col)

mats = {}
for name, hx in COLORS.items():
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes.get("Principled BSDF")
    b.inputs["Base Color"].default_value = hexcol(hx)
    b.inputs["Roughness"].default_value = 1.0
    m.diffuse_color = hexcol(hx)
    mats[name] = m
for n in ("palm", "hull", "wood", "sail", "foam", "fish"):
    mats[n].use_backface_culling = False

def make_object(name, bm, mat_names, triangulate=True):
    if triangulate:
        bmesh.ops.triangulate(bm, faces=bm.faces[:], quad_method="BEAUTY", ngon_method="EAR_CLIP")
    me = bpy.data.meshes.new(name)
    for n in mat_names:
        me.materials.append(mats[n])
    bm.to_mesh(me)
    bm.free()
    o = bpy.data.objects.new(name, me)
    col.objects.link(o)
    return o

# ── land and island ──────────────────────────────────────────────────────────
def build_surface(name, xs, prof, sub, segmat, mat_names):
    bm = bmesh.new()
    rows = []
    for x in xs:
        p = prof(x)
        ring = []
        for si, ((da, _), (db, _)) in enumerate(zip(p["pts"], p["pts"][1:])):
            for k in range(sub[si]):
                ring.append((da + (db - da) * k / sub[si], si))
        ring.append((p["pts"][-1][0], len(sub) - 1))
        rows.append([(bm.verts.new(world(x, d, hat(p, d))), si) for d, si in ring])
    for a, b in zip(rows, rows[1:]):
        for j in range(len(a) - 1):
            f = bm.faces.new([a[j][0], b[j][0], b[j + 1][0], a[j + 1][0]])
            f.material_index = segmat[a[j][1]]
            f.smooth = False
    return make_object(name, bm, mat_names)

land = build_surface("Land", range(-120, 1476, 12), profile, [1, 1, 2, 3, 3, 2], [0, 0, 1, 2, 3, 3],
                     ["sand", "hill_front", "hill_near", "hill_far"])

ISL_D = 380.0
def island_profile(x):
    h = max(0.05, EYE - (at(x, ISLAND) - HZ) * ISL_D / F)
    return dict(pts=[(ISL_D * 0.93, -0.1), (ISL_D * 0.97, 0.0), (ISL_D, h), (ISL_D * 1.12, h * 0.4), (ISL_D * 1.25, 0.0)])
island = build_surface("Island", range(1990, 2412, 14), island_profile, [1, 3, 2, 1], [0, 0, 0, 0], ["hill_far"])

# a broken line of surf along the sand
bm = bmesh.new()
prev = None
for x in range(0, 1445, 8):
    p = profile(x)
    pair = (bm.verts.new(world(x, p["d0"] * 0.982, 0.012)), bm.verts.new(world(x, p["d0"] * 0.999, 0.012)))
    if prev and (x // 8) % 7 not in (3, 4):  # gaps, like the drawn one
        f = bm.faces.new([prev[0], pair[0], pair[1], prev[1]])
        f.smooth = False
    prev = pair
foam = make_object("Foam", bm, ["foam"])

# ── forest: tree clumps, scrub and the lumpy ridges ─────────────────────────
bm = bmesh.new()
FOREST = ["foliage", "foliage_dark", "foliage_warm", "hill_near", "hill_far"]
def sphere(c, r, mat, sub=1):
    res = bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=r, matrix=Matrix.Translation(c) @ Matrix.Diagonal((1, 1, 0.9, 1)))
    for f in {f for v in res["verts"] for f in v.link_faces}:
        f.material_index = FOREST.index(mat)
        f.smooth = False

def clump(x, y0, r, s):
    y = min(y0, wl_at(x) - r * 0.85)
    return [(x - r * 0.55, y + r * 0.1, r * 0.7, s), (x + r * 0.5, y + r * 0.15, r * 0.65, s), (x, y - r * 0.35, r * 0.8, s)]

def crowns(circles, sub):
    for x, y, r, s in circles:
        d, p = depth_at_screen(x, y + r * 0.6)
        rw = r * d / F
        sphere(world(x, d, hat(p, d) + rw * 0.72), rw, FOREST[s], sub)

hill = []
i, x = 0, 4.0
while x < 1260:
    top, bot = at(x, MID), at(x, GROUND)
    if bot - top >= 14:
        hill += clump(x, top + 7 + rnd(i + 300) * (bot - top - 9), 4 + rnd(i + 400) * 5, int(rnd(i + 500) * 3))
    x += 12 + rnd(i) * 12; i += 1
front = []
i, x = 0, 10.0
while x < 1180:
    if abs(x - 840) >= 30:
        top, bot = at(x, GROUND) + 6, wl_at(x) - 2
        front += clump(x, top + (0.4 + 0.6 * rnd(i + 700)) * (bot - top), 4 + rnd(i + 800) * 4, int(rnd(i + 900) * 3))
    x += 30 + rnd(i + 600) * 26; i += 1
scrub = []
i, x = 0, 2.0
while x < 1320:
    r = 2.2 + rnd(i + 1100) * 2.2
    scrub.append((x, wl_at(x) - r * 0.8, r, 2))
    x += 18 + rnd(i + 1000) * 22; i += 1
crowns(hill, 1)
crowns(front, 1)
crowns(scrub, 0)

def ridge(keys, depth_key, h_key, x0, x1, seed, lo, hi, mat, minh):
    i, x = 0, float(x0)
    while x < x1:
        p = profile(x)
        if p[h_key] > minh:
            yc = at(x, keys) + 2 + rnd(seed + i + 90) * 3
            r = lo + rnd(seed + i + 40) * (hi - lo)
            d = p[depth_key]
            sphere(world(x, d, p[h_key] - (yc - at(x, keys)) * d / F), r * d / F, mat, 0)
        x += 5 + rnd(seed + i) * 6; i += 1
ridge(FAR, "d3", "hf", 0, 1300, 1, 7, 15, "hill_far", 0.2)
ridge(MID, "d2", "hm", 0, 1290, 200, 6, 12, "hill_near", 0.2)
i, x = 0, 2000.0
while x < 2400:
    yc = at(x, ISLAND) + 2 + rnd(400 + i + 90) * 3
    r = 5 + rnd(400 + i + 40) * 5
    sphere(world(x, ISL_D, EYE - (yc - HZ) * ISL_D / F), r * ISL_D / F, "hill_far", 0)
    x += 5 + rnd(400 + i) * 6; i += 1
forest = make_object("Forest", bm, FOREST, triangulate=False)

# ── houses and the church ────────────────────────────────────────────────────
bm = bmesh.new()
VIL = ["wall", "wall_warm", "wall_cool", "wall_rose", "roof", "window", "trim_1", "trim_2", "trim_3", "wood"]
HLAYER = bm.verts.layers.float.new("_house")  # exported as a vertex attribute, so the site can light each house's windows
CURRENT_HOUSE = [0]
def poly(M, pts, mat):
    f = bm.faces.new([bm.verts.new(M @ Vector(p)) for p in pts])
    f.material_index = VIL.index(mat)
    f.smooth = False
    for v in f.verts:
        v[HLAYER] = CURRENT_HOUSE[0]

def house(M, wall, trim, kind):
    hw, hd = 16.0, 11.0
    H = 26.0 if kind == "2" else 15.0
    s = -3.0
    poly(M, [(-hw, -hd, s), (hw, -hd, s), (hw, -hd, H), (-hw, -hd, H)], wall)
    poly(M, [(hw, hd, s), (-hw, hd, s), (-hw, hd, H), (hw, hd, H)], wall)
    poly(M, [(hw, -hd, s), (hw, hd, s), (hw, hd, H), (hw, -hd, H)], wall)
    poly(M, [(-hw, hd, s), (-hw, -hd, s), (-hw, -hd, H), (-hw, hd, H)], wall)
    if kind == "g":
        R = 12.0
        poly(M, [(hw, -hd, H), (hw, hd, H), (hw, 0, H + R)], wall)
        poly(M, [(-hw, hd, H), (-hw, -hd, H), (-hw, 0, H + R)], wall)
        poly(M, [(-18, -13, H - 0.5), (18, -13, H - 0.5), (18, 0, H + R + 0.5), (-18, 0, H + R + 0.5)], "roof")
        poly(M, [(18, 13, H - 0.5), (-18, 13, H - 0.5), (-18, 0, H + R + 0.5), (18, 0, H + R + 0.5)], "roof")
    else:
        T = H + 8
        poly(M, [(-19, -13, H), (19, -13, H), (12, -5, T), (-12, -5, T)], "roof")
        poly(M, [(19, 13, H), (-19, 13, H), (-12, 5, T), (12, 5, T)], "roof")
        poly(M, [(19, -13, H), (19, 13, H), (12, 5, T), (12, -5, T)], "roof")
        poly(M, [(-19, 13, H), (-19, -13, H), (-12, -5, T), (-12, 5, T)], "roof")
        poly(M, [(-12, -5, T), (12, -5, T), (12, 5, T), (-12, 5, T)], "roof")
    e = -hd - 0.2
    tm = f"trim_{trim}"
    poly(M, [(-4, e, 0), (3, e, 0), (3, e, 10), (-4, e, 10)], tm)
    poly(M, [(7, e, 6), (13, e, 6), (13, e, 12), (7, e, 12)], tm)
    poly(M, [(8, e - 0.1, 7), (12, e - 0.1, 7), (12, e - 0.1, 11), (8, e - 0.1, 11)], "window")
    if kind == "2":
        poly(M, [(-13, e, 15), (-7, e, 15), (-7, e, 22), (-13, e, 22)], tm)
        poly(M, [(-12, e - 0.1, 16), (-8, e - 0.1, 16), (-8, e - 0.1, 21), (-12, e - 0.1, 21)], "window")

CLUSTERS = [(70, 4), (235, 3), (420, 5), (610, 3), (745, 2), (925, 3), (1040, 2)]
CHURCH_X = 840
houses = []
for c, (cx, n) in enumerate(CLUSTERS):
    for k in range(n):
        seed = c * 20 + k
        x = cx + (k - (n - 1) / 2) * (17 + rnd(seed) * 11) + rnd(seed + 5) * 8
        if abs(x - CHURCH_X) < 26:
            continue
        t = rnd(seed + 9)
        top = at(x, GROUND) + 4
        y = top + t * (wl_at(x) - 2 - top)
        kind = "2" if rnd(seed + 21) > 0.8 else ("g" if rnd(seed + 17) > 0.5 else "h")
        houses.append((x, y, 0.46 + 0.1 * rnd(seed + 11) + 0.1 * t, 1 + int(rnd(seed + 7) * 4), 1 + int(rnd(seed + 13) * 3), kind, seed))
HOUSE_DOORS = []
for hi, (x, y, s, w, t, kind, seed) in enumerate(houses):
    CURRENT_HOUSE[0] = hi
    d, p = depth_at_screen(x, y)
    M = Matrix.Translation(world(x, d, hat(p, d))) @ Matrix.Rotation((rnd(seed + 31) - 0.5) * 0.3, 4, "Z") @ Matrix.Scale(s * d / F, 4)
    house(M, ["wall", "wall_warm", "wall_cool", "wall_rose"][w - 1], t, kind)
    f = M @ Vector((-0.5, -18.0, 0))  # just outside the door
    HOUSE_DOORS.append({"x": round(f.x, 4), "y": round(f.z, 4), "z": round(-f.y, 4)})

# the white church
def church(M):
    def bez(p0, p1, p2, p3, n=6):
        return [tuple((1 - t) ** 3 * a + 3 * (1 - t) ** 2 * t * b + 3 * (1 - t) * t * t * c + t ** 3 * d
                      for a, b, c, d in zip(p0, p1, p2, p3)) for t in [i / n for i in range(1, n + 1)]]
    # the facade's outline in (x, height), counter-clockwise from the front
    top = bez((-24, 32), (-24, 40), (-11, 40), (-9, 46)) + bez((-9, 46), (-7, 53), (7, 53), (9, 46)) + bez((9, 46), (11, 40), (24, 40), (24, 32))
    outline = [(-22, 0), (22, 0), (22, 32), (24, 32)] + list(reversed([(-24, 32)] + top[:-1])) + [(-22, 32)]
    y0, y1 = -3.0, 3.0
    poly(M, [(x, y0, z) for x, z in outline], "wall")
    poly(M, [(x, y1, z) for x, z in reversed(outline)], "wall")
    for (xa, za), (xb, zb) in zip(outline, outline[1:] + outline[:1]):
        poly(M, [(xa, y0, za), (xa, y1, za), (xb, y1, zb), (xb, y0, zb)], "wall")
    # nave behind the facade
    poly(M, [(20, 3, 0), (20, 37, 0), (20, 37, 30), (20, 3, 30)], "wall")
    poly(M, [(-20, 37, 0), (-20, 3, 0), (-20, 3, 30), (-20, 37, 30)], "wall")
    poly(M, [(20, 37, 0), (-20, 37, 0), (-20, 37, 30), (20, 37, 30)], "wall")
    poly(M, [(22, 3, 29.5), (22, 37, 29.5), (0, 37, 40), (0, 3, 40)], "roof")
    poly(M, [(-22, 37, 29.5), (-22, 3, 29.5), (0, 3, 40), (0, 37, 40)], "roof")
    f = y0 - 0.25
    arch = lambda hw, z0, zr, n=8: [(-hw, z0)] + [(hw, z0), (hw, z0 + zr)] + [(hw * math.cos(math.pi * i / n), z0 + zr + hw * math.sin(math.pi * i / n)) for i in range(1, n)] + [(-hw, z0 + zr)]
    poly(M, [(x, f, z) for x, z in arch(6, 0, 7)], "trim_1")  # door
    poly(M, [(x, f - 0.1, z) for x, z in arch(3, 41, 4)], "window")
    poly(M, [(4 * math.cos(2 * math.pi * i / 12), f - 0.1, 26 + 4 * math.sin(2 * math.pi * i / 12)) for i in range(12)], "window")
    for xa in (-24, 20):  # pilasters
        poly(M, [(xa, f, 0), (xa + 4, f, 0), (xa + 4, f, 32), (xa, f, 32)], "trim_1")
    for pts in ([(-1, -1, 53), (1, -1, 53), (1, -1, 64), (-1, -1, 64)], [(-4, -1, 58), (4, -1, 58), (4, -1, 60), (-4, -1, 60)]):
        poly(M, pts, "wall")  # the cross, facing the front
church_y = wl_at(CHURCH_X) - 2.5
cd, cp = depth_at_screen(CHURCH_X, church_y)
CHURCH_M = Matrix.Translation(world(CHURCH_X, cd, hat(cp, cd) - 0.02)) @ Matrix.Scale(0.6 * cd / F, 4)
CURRENT_HOUSE[0] = len(houses)  # the church is the last "house"
church(CHURCH_M)
cf = CHURCH_M @ Vector((0, -16.0, 0))
CHURCH_DOOR = {"x": round(cf.x, 4), "y": round(cf.z, 4), "z": round(-cf.y, 4)}
village = make_object("Village", bm, VIL)

# ── palms along the beach ────────────────────────────────────────────────────
def palm_mesh(seed):
    bm = bmesh.new()
    rings, H, segs = 6, 1.7, 5
    prev = None
    for i in range(rings + 1):
        t = i / rings
        cx, cz, r = 0.28 * t * t * H, t * H, 0.065 - 0.025 * t
        ring = [bm.verts.new((cx + r * math.cos(a), r * math.sin(a), cz)) for a in [k * 2 * math.pi / segs for k in range(segs)]]
        if prev:
            for k in range(segs):
                f = bm.faces.new([prev[k], prev[(k + 1) % segs], ring[(k + 1) % segs], ring[k]])
                f.material_index = 0; f.smooth = False
        prev = ring
    top = Vector((0.28 * H, 0, H))
    for k in range(8):
        a = k * 2 * math.pi / 8 + (rnd(seed + k) - 0.5) * 0.3
        dv = Vector((math.cos(a), math.sin(a), 0)); pp = Vector((-dv.y, dv.x, 0))
        pts = []
        for s in range(5):
            u = s / 4
            c = top + dv * (0.9 * u) + Vector((0, 0, 0.18 * math.sin(math.pi * u * 0.8) - 0.5 * u * u))
            w = 0.13 * math.sin(math.pi * (0.15 + u * 0.85)) * (1 - u * 0.5)
            pts.append((bm.verts.new(c + pp * w), bm.verts.new(c - pp * w)))
        for s in range(4):
            f = bm.faces.new([pts[s][0], pts[s + 1][0], pts[s + 1][1], pts[s][1]])
            f.material_index = 1; f.smooth = False
    me = bpy.data.meshes.new("Palm")
    me.materials.append(mats["wood"]); me.materials.append(mats["palm"])
    bmesh.ops.triangulate(bm, faces=bm.faces[:])
    bm.to_mesh(me); bm.free()
    return me

PALMS = []  # none for now: [150, 330, 470, 590, 700, 905, 1010, 1100]
for i, x in enumerate(PALMS):
    d, p = depth_at_screen(x, wl_at(x) - 0.5)
    h = (34 + 12 * rnd(i + 2000)) * d / F  # about as tall as the houses' roofs
    o = bpy.data.objects.new(f"Palm_{i}", palm_mesh(i * 10)); col.objects.link(o)
    o.location = world(x, d, hat(p, d))
    o.rotation_euler = (0, 0, rnd(i + 2100) * 6.28)
    o.scale = (h / 2.2,) * 3

# ── boats ────────────────────────────────────────────────────────────────────
def canoe_mesh():
    CN = ["hull", "wood", "trim", "lantern", "skin", "shirt", "straw", "motor", "roof"]
    CI = {n: i for i, n in enumerate(CN)}
    bm = bmesh.new()
    def face(pts, mat):
        f = bm.faces.new([bm.verts.new(p) for p in pts]); f.material_index = CI[mat]; f.smooth = False
    def sec(u, inner=False):
        W = 0.22 * (1 - u * u) ** 0.55
        gz = 0.02 + 0.15 * abs(u) ** 3.5
        kz = -0.15 * (1 - abs(u) ** 2.2)
        if inner:
            return [(-W * .86, gz - .006), (-W * .6, (gz + kz) / 2 + .035), (0, kz + .04), (W * .6, (gz + kz) / 2 + .035), (W * .86, gz - .006)]
        return [(-W, gz), (-W * .78, (gz + kz) / 2 - .01), (0, kz), (W * .78, (gz + kz) / 2 - .01), (W, gz)]
    N = 11
    us = [-1 + 2 * i / (N - 1) for i in range(N)]
    for i in range(N - 1):
        xa, xb = us[i] * 1.05, us[i + 1] * 1.05
        so, sn, ia, ib = sec(us[i]), sec(us[i + 1]), sec(us[i], True), sec(us[i + 1], True)
        for k in range(4):
            face([(xa, so[k][0], so[k][1]), (xb, sn[k][0], sn[k][1]), (xb, sn[k + 1][0], sn[k + 1][1]), (xa, so[k + 1][0], so[k + 1][1])], "hull")
            face([(xa, ia[k][0], ia[k][1]), (xa, ia[k + 1][0], ia[k + 1][1]), (xb, ib[k + 1][0], ib[k + 1][1]), (xb, ib[k][0], ib[k][1])], "wood")
        for k in (0, 4):
            face([(xa, so[k][0], so[k][1]), (xb, sn[k][0], sn[k][1]), (xb, ib[k][0], ib[k][1] + .004), (xa, ia[k][0], ia[k][1] + .004)], "trim")
    def box(cx, cy, cz, sx, sy, sz, mat):
        r = bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.Translation((cx, cy, cz)) @ Matrix.Diagonal((sx, sy, sz, 1)))
        for f in {f for v in r["verts"] for f in v.link_faces}:
            f.material_index = CI[mat]; f.smooth = False
    def cone(cx, cy, cz, r1, r2, h, mat, seg=6):
        r = bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=seg, radius1=r1, radius2=r2, depth=h, matrix=Matrix.Translation((cx, cy, cz + h / 2)))
        for f in {f for v in r["verts"] for f in v.link_faces}:
            f.material_index = CI[mat]; f.smooth = False
    def ball(cx, cy, cz, r, mat):
        r_ = bmesh.ops.create_icosphere(bm, subdivisions=1, radius=r, matrix=Matrix.Translation((cx, cy, cz)))
        for f in {f for v in r_["verts"] for f in v.link_faces}:
            f.material_index = CI[mat]; f.smooth = False
    box(0.1, 0, -0.01, 0.07, 0.34, 0.03, "wood")
    box(0.5, 0, 0.0, 0.07, 0.26, 0.03, "wood")
    box(-1.07, 0, 0.13, 0.12, 0.1, 0.22, "motor")  # outboard motor
    cone(-1.07, 0, -0.08, 0.012, 0.012, 0.2, "wood", 4)
    cone(1.0, 0, 0.02, 0.012, 0.012, 0.5, "wood", 5)  # lantern pole
    box(1.0, 0, 0.58, 0.065, 0.065, 0.08, "lantern")
    cone(0.32, 0.05, 0.0, 0.07, 0.06, 0.13, "wood", 6)  # bucket
    for k in range(3):
        ball(0.62 + k * 0.13, 0.0, 0.06 + k * 0.05, 0.045, "roof")  # net floats
    me = bpy.data.meshes.new("Canoe")
    for n in CN:
        me.materials.append(mats[n])
    bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=1e-4)
    bmesh.ops.triangulate(bm, faces=bm.faces[:])
    bm.to_mesh(me); bm.free()
    return me

cme = canoe_mesh()
# (not "Canoe_2": three.js names the near canoe's own parts Canoe_1, Canoe_2, ...)
for name, x, y, s, flip in (("Canoe", 1330, 252, 0.85, 1), ("CanoeFar", 1820, 206, 0.38, -1)):
    d = F * EYE / (y - HZ)
    o = bpy.data.objects.new(name, cme); col.objects.link(o)
    o.location = world(x, d, 0.0)
    o.scale = (130 * s * d / F / 2.1 * flip, abs(130 * s * d / F / 2.1), abs(130 * s * d / F / 2.1))


# ── the fisherman: separate objects, authored in the canoe's own space (the
# site attaches them to the canoe), so his arms can move on their own ─────────
def part(name, shapes, loc):
    bm = bmesh.new()
    mat_names = []
    for kind, mat, *a in shapes:
        if mat not in mat_names:
            mat_names.append(mat)
        if kind == "cone":
            r1, r2, h, z0, seg = a
            res = bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=seg, radius1=r1, radius2=r2, depth=h,
                                        matrix=Matrix.Translation((0, 0, z0 + h / 2)))
        else:
            r, z0 = a
            res = bmesh.ops.create_icosphere(bm, subdivisions=1, radius=r, matrix=Matrix.Translation((0, 0, z0)))
        for f in {f for v in res["verts"] for f in v.link_faces}:
            f.material_index = mat_names.index(mat)
            f.smooth = False
    o = make_object(name, bm, mat_names, triangulate=False)
    o.location = loc
    return o

part("Fisher", [("cone", "shirt", 0.085, 0.05, 0.2, 0.0, 6), ("ball", "skin", 0.05, 0.26),
                ("cone", "straw", 0.11, 0.02, 0.06, 0.29, 8)], (-0.3, 0, 0))
# arms hang from the shoulders and swing from there (origin at the shoulder)
for side, y in (("R", -0.075), ("L", 0.075)):
    part("Arm" + side, [("cone", "shirt", 0.034, 0.028, 0.1, -0.1, 5), ("cone", "skin", 0.028, 0.022, 0.07, -0.17, 5),
                        ("ball", "skin", 0.03, -0.18)], (-0.3, y, 0.17))
# a ring of net floats, radius 1 (the site scales it as the net spreads on the water)
bm = bmesh.new()
for k in range(12):
    a = k * math.pi / 6
    r = bmesh.ops.create_icosphere(bm, subdivisions=1, radius=0.12, matrix=Matrix.Translation((math.cos(a), math.sin(a), 0)))
    for f in {f for v in r["verts"] for f in v.link_faces}:
        f.material_index = 0; f.smooth = False
net = make_object("Net", bm, ["roof"], triangulate=False)



# ── a small fish, seen from the side: nose along +x, flat across y, height in
# z. The site draws many of them (one shared mesh), swimming along the water. ──
bm = bmesh.new()
res = bmesh.ops.create_icosphere(bm, subdivisions=1, radius=1.0, matrix=Matrix.Diagonal((0.5, 0.11, 0.15, 1)))
for f in {f for v in res["verts"] for f in v.link_faces}:
    f.material_index = 0; f.smooth = False
def fin(pts):
    f = bm.faces.new([bm.verts.new(p) for p in pts]); f.material_index = 0; f.smooth = False
fin([(-0.42, 0, 0), (-0.8, 0, 0.24), (-0.8, 0, -0.24)])      # tail
fin([(0.02, 0, 0.14), (0.14, 0, 0.32), (-0.22, 0, 0.12)])    # dorsal
fin([(0.1, 0, -0.12), (0.0, 0, -0.26), (-0.16, 0, -0.1)])    # belly
fin([(0.2, 0, -0.04), (0.02, 0.02, -0.18), (0.0, 0, -0.04)])  # pectoral
make_object("Fish", bm, ["fish"], triangulate=False)


# ── a person (the site draws many, tinted differently): feet at the origin ────
bm = bmesh.new()
def pcone(r1, r2, h, z0, mat):
    r = bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=6, radius1=r1, radius2=r2, depth=h, matrix=Matrix.Translation((0, 0, z0 + h / 2)))
    for f in {f for v in r["verts"] for f in v.link_faces}:
        f.material_index = ["shirt", "skin", "trousers"].index(mat); f.smooth = False
pcone(0.014, 0.011, 0.04, 0.0, "trousers")  # legs
pcone(0.024, 0.017, 0.05, 0.04, "shirt")    # body
r = bmesh.ops.create_icosphere(bm, subdivisions=1, radius=0.017, matrix=Matrix.Translation((0, 0, 0.108)))
for f in {f for v in r["verts"] for f in v.link_faces}:
    f.material_index = 1; f.smooth = False
make_object("Person", bm, ["shirt", "skin", "trousers"], triangulate=False)


# ── the harbour, the market, the paths and the fields ────────────────────────
def tpt(x, d, lift=0.0):
    """a point on the ground at drawing column x and depth d"""
    p = profile(x)
    return world(x, d, max(0.0, hat(p, d)) + lift)
def site(v):
    """to the site's coordinates (x right, y up, z toward the camera)"""
    return {"x": round(v.x, 4), "y": round(v.z, 4), "z": round(-v.y, 4)}

def box_in(bmx, mlist, cx, cy, cz, sx, sy, sz, mat, yaw=0.0, pitch=0.0, origin=(0, 0, 0)):
    M = (Matrix.Translation(origin) @ Matrix.Rotation(yaw, 4, "Z") @ Matrix.Translation((cx, cy, cz))
         @ Matrix.Rotation(pitch, 4, "X") @ Matrix.Diagonal((sx, sy, sz, 1)))
    r = bmesh.ops.create_cube(bmx, size=1.0, matrix=M)
    for f in {f for v in r["verts"] for f in v.link_faces}:
        f.material_index = mlist.index(mat); f.smooth = False

HM = ["wood", "crate", "roof", "trim_3", "wall", "trim_2"]
bm = bmesh.new()

# the wharf: a quay along the shore, with the boat moored alongside its front edge
DOCK = 720
pd = profile(DOCK)
d_edge = pd["d0"]
d_moor = F * EYE / (wl_at(DOCK) + sand_at(DOCK) + 1.5 - HZ)
d_front = d_moor + 0.14
d_back = d_edge + 0.12
d_mid = (d_front + d_back) / 2
X_mid = (DOCK - 1200.0) * d_mid / F
box_in(bm, HM, X_mid, d_mid, 0.04, 1.35, d_back - d_front, 0.03, "wood")
for k in range(5):
    box_in(bm, HM, X_mid - 0.6 + k * 0.3, d_front, 0.05, 0.03, 0.03, 0.1, "trim_2")  # posts along the front
for k in range(3):
    box_in(bm, HM, X_mid - 0.35 + k * 0.35, d_back - 0.1, 0.09, 0.07, 0.05, 0.05, "crate")  # crates for the catch
WHARF = site(Vector((X_mid, d_mid, 0.06)))

# the market: three stalls along the street between the landing and the church
STALLS = []
for i, sx in enumerate((748, 775, 802)):
    p = profile(sx)
    d = p["dw"] * 1.045
    base = tpt(sx, d)
    org = (base.x, base.y, base.z)
    yaw = (rnd(i + 60) - 0.5) * 0.18
    for ax in (-0.1, 0.1):
        for ay in (-0.055, 0.055):
            box_in(bm, HM, ax, ay, 0.06, 0.012, 0.012, 0.12, "wood", yaw, 0, org)      # posts
    box_in(bm, HM, 0, -0.045, 0.027, 0.2, 0.05, 0.05, "wood", yaw, 0, org)             # the table
    box_in(bm, HM, 0, 0, 0.138, 0.26, 0.15, 0.008, "roof" if i % 2 == 0 else "trim_3", yaw, 0.14, org)  # the awning
    box_in(bm, HM, 0.13, 0.0, 0.015, 0.04, 0.03, 0.03, "crate", yaw, 0, org)
    box_in(bm, HM, -0.135, 0.01, 0.012, 0.035, 0.03, 0.025, "crate", yaw, 0, org)
    c, sn = math.cos(yaw), math.sin(yaw)
    vend = Vector((base.x + (-sn) * 0.075, base.y + c * 0.075, base.z))  # behind the table
    buy = Vector((base.x + 0.0 + sn * 0.13, base.y - c * 0.13, base.z))   # in front of it
    STALLS.append({"vendor": site(vend), "buyer": site(buy)})
make_object("Harbour", bm, HM, triangulate=False)

# paved ground in front of the church, a path up the hill to each field, and the fields
bm = bmesh.new()
GM = ["plaza", "path", "field_a", "field_b"]
def gquad(pts, mat):
    f = bm.faces.new([bm.verts.new(q) for q in pts]); f.material_index = GM.index(mat); f.smooth = False
PLAZA = []
for xi in range(796, 892, 8):
    for (da, db) in ((1.02, 1.07), (1.07, 1.13)):
        p0, p1 = profile(xi), profile(xi + 8)
        gquad([tpt(xi, p0["dw"] * da, 0.004), tpt(xi + 8, p1["dw"] * da, 0.004), tpt(xi + 8, p1["dw"] * db, 0.004), tpt(xi, p0["dw"] * db, 0.004)], "plaza")
for xi in (800, 822, 862, 884):
    PLAZA.append(site(tpt(xi, profile(xi)["dw"] * 1.1)))

def ribbon(pts_screen, width=0.05):
    ws = []
    for (x, y) in pts_screen:
        d, p = depth_at_screen(x, y)
        ws.append(tpt(x, d, 0.005))
    for a, b in zip(ws, ws[1:]):
        tx, ty = b.x - a.x, b.y - a.y
        n = math.hypot(tx, ty) or 1.0
        nx, ny = -ty / n * width / 2, tx / n * width / 2
        gquad([a - Vector((nx, ny, 0)), b - Vector((nx, ny, 0)), b + Vector((nx, ny, 0)), a + Vector((nx, ny, 0))], "path")
    return [site(w) for w in ws]
PATHS = [
    ribbon([(562, 207), (592, 198), (530, 191), (582, 184), (516, 177), (548, 171)]),
    ribbon([(205, 203), (166, 194), (218, 186), (160, 179)]),
    ribbon([(335, 207), (364, 197), (318, 189), (354, 181), (322, 173)]),
]
FIELDS = []
for (x0, x1, y0, y1) in ((130, 215, 164, 178), (478, 566, 156, 169), (298, 372, 156, 169)):
    nx_, ny_ = 7, 4
    grid = {}
    for i in range(nx_ + 1):
        for j in range(ny_ + 1):
            x = x0 + (x1 - x0) * i / nx_
            y = y0 + (y1 - y0) * j / ny_
            d, p = depth_at_screen(x, y)
            grid[i, j] = tpt(x, d, 0.006)
    for i in range(nx_):
        for j in range(ny_):
            gquad([grid[i, j], grid[i + 1, j], grid[i + 1, j + 1], grid[i, j + 1]], "field_a" if j % 2 == 0 else "field_b")
    work = []
    for (fx, fy) in ((0.25, 0.3), (0.7, 0.35), (0.35, 0.75), (0.8, 0.8)):
        x = x0 + (x1 - x0) * fx
        y = y0 + (y1 - y0) * fy
        d, p = depth_at_screen(x, y)
        work.append(site(tpt(x, d, 0.006)))
    FIELDS.append({"work": work})
make_object("Ground", bm, GM, triangulate=False)

# a few small boats pulled up on the sand
BEACHED = []
for i, bx in enumerate((556, 592, 640)):
    p = profile(bx)
    d = (p["d0"] + p["dw"]) / 2 * 1.01
    o = bpy.data.objects.new(f"Beached{i}", cme); col.objects.link(o)
    o.location = tpt(bx, d, 0.012)
    s_ = 0.3 + 0.04 * rnd(i + 80)
    o.scale = (s_, s_, s_)
    o.rotation_euler = (0.1 * (rnd(i + 70) - 0.5), 0.08 * (rnd(i + 71) - 0.5), (rnd(i + 72) - 0.5) * 0.6)
    BEACHED.append(site(o.location))

# the far sail
bm = bmesh.new()
def sail_poly(pts, mat, M):
    f = bm.faces.new([bm.verts.new(M @ Vector(p)) for p in pts]); f.material_index = ["sail", "wood"].index(mat); f.smooth = False
sd = F * EYE / (190 - HZ)
M = Matrix.Scale(0.5 * sd / F, 4)  # built around its own origin, so it can rock in place
sail_poly([(0, 0, 0), (22, 0, 4), (0, 0, 34)], "sail", M)
sail_poly([(0, 0, 0), (0, 0, 34), (22, 0, 4)], "sail", M)
sail_poly([(-3, 0, 0), (-3, 0, 24), (-18, 0, 2)], "sail", M)
sail_poly([(-3, 0, 0), (-18, 0, 2), (-3, 0, 24)], "sail", M)
sail_poly([(-20, -3, 0), (26, -3, 0), (20, -3, -7), (-14, -3, -7)], "wood", M)
sail_poly([(26, 3, 0), (-20, 3, 0), (-14, 3, -7), (20, 3, -7)], "wood", M)
sail_poly([(-20, 3, 0), (-20, -3, 0), (-14, -3, -7), (-14, 3, -7)], "wood", M)
sail_poly([(26, -3, 0), (26, 3, 0), (20, 3, -7), (20, -3, -7)], "wood", M)
sail_poly([(-20, -3, 0), (26, -3, 0), (26, 3, 0), (-20, 3, 0)], "wood", M)
far_sail = make_object("FarSail", bm, ["sail", "wood"])
far_sail.location = world(2140, sd, 0)

# ── preview camera, matching the site's ──────────────────────────────────────
cam = bpy.data.objects["PreviewCam"]
cam.location = (0, 0, EYE)
cam.rotation_euler = (math.pi / 2, 0, 0)
cam.data.sensor_fit = "HORIZONTAL"
cam.data.lens = 18.0 / math.tan(math.radians(35))
cam.data.clip_end = 2000
W_, H_ = 1600, 300
cam.data.shift_y = -((172.0 - 150.0) / 300.0) * (H_ / W_)
bpy.context.scene.render.resolution_x = W_
bpy.context.scene.render.resolution_y = H_


# ── where people can go: the doors, the church, and the shore ────────────────
import json
def surface_pt(x, d):
    p = profile(x)
    return {"x": round((x - 1200.0) * d / F, 4), "y": round(max(0.0, hat(p, d)), 4), "z": round(-d, 4)}
street, beach, edge = [], [], []
for x in range(-160, 1500, 40):
    p = profile(x)
    street.append(surface_pt(x, p["dw"] * 1.04))          # just inland of the sand
    beach.append(surface_pt(x, (p["d0"] + p["dw"]) / 2))  # on the sand
    edge.append(surface_pt(x, p["d0"] * 1.001))           # at the water
json.dump({"doors": HOUSE_DOORS, "church": CHURCH_DOOR, "street": street, "beach": beach, "edge": edge,
           "streetX": list(range(-160, 1500, 40)),
           "wharf": WHARF, "stalls": STALLS, "plaza": PLAZA, "paths": PATHS, "fields": FIELDS, "beached": BEACHED},
          open(ROOT + "/public/scene/village.json", "w"))

def tris(o): return sum(len(p.vertices) - 2 for p in o.data.polygons)
result = {o.name: tris(o) for o in col.objects if o.type == "MESH" and not o.name.startswith("Palm_")}
