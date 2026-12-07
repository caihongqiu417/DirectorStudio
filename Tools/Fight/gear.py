"""用 Blender 生成角色装备（兵器、甲饰）的 GLB 和目录。
用法：blender -b -P gear.py -- <输出目录>
装备按「演员坐标」建模：x 向右、y 向上、z 向前，原点在所挂骨骼上，尺寸按髋高 0.90 米的身材。
兵器沿 +y 伸出，握点在原点。成对的装备只做右侧，运行时镜像出左侧。"""
import bpy, bmesh, sys, json, math
from pathlib import Path
from mathutils import Vector, Matrix

OUT = Path(sys.argv[sys.argv.index("--") + 1]); OUT.mkdir(parents=True, exist_ok=True)

def B(x, y, z): return Vector((-x, -z, y))          # 演员坐标 → Blender 坐标（角色面朝 -Y）

MATS = {}
def mat(name, color, metal, rough, glow=None, strength=0):
    if name in MATS: return MATS[name]
    m = bpy.data.materials.new(name); m.use_nodes = True; m.use_backface_culling = False
    p = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    def put(key, value):
        for i in p.inputs:
            if i.identifier == key: i.default_value = value
    put("Base Color", (*color, 1)); put("Metallic", metal); put("Roughness", rough)
    if glow: put("Emission Color", (*glow, 1)); put("Emission Strength", strength)
    MATS[name] = m; return m

def palette(tone):
    if tone == "azure":
        return dict(steel=mat("钢·青", (.30, .36, .46), 1, .28), trim=mat("金", (.95, .68, .25), 1, .22), dark=mat("玄革", (.05, .06, .09), 0, .55),
                    glow=mat("辉·青", (.2, .7, 1), 0, .3, (.25, .75, 1), 6))
    return dict(steel=mat("钢·赤", (.42, .30, .28), 1, .30), trim=mat("金", (.95, .68, .25), 1, .22), dark=mat("玄革", (.05, .06, .09), 0, .55),
                glow=mat("辉·赤", (1, .45, .15), 0, .3, (1, .42, .12), 6))

class Shape:
    """一件装备的一个部件：收集顶点和面，最后成一个 Blender 物体。"""
    def __init__(self): self.bm = bmesh.new(); self.slots = []
    def slot(self, m):
        if m not in self.slots: self.slots.append(m)
        return self.slots.index(m)
    def rings(self, m, rings, closed=True, cap_start=True, cap_end=True):
        """rings：一串截面，每个截面是演员坐标的点列。相邻截面缝成面。"""
        s = self.slot(m); rows = [[self.bm.verts.new(B(*p)) for p in ring] for ring in rings]
        n = len(rows[0])
        for a, b in zip(rows, rows[1:]):
            for i in range(n if closed else n - 1):
                j = (i + 1) % n
                f = self.bm.faces.new((a[i], a[j], b[j], b[i])); f.material_index = s; f.smooth = True
        if cap_start and closed: self.bm.faces.new(list(reversed(rows[0]))).material_index = s
        if cap_end and closed: self.bm.faces.new(rows[-1]).material_index = s
        return rows
    def lathe(self, m, profile, axis_origin=(0, 0, 0), seg=20, sx=1, sz=1):
        """绕 y 轴旋转的轮廓，profile 是 (半径, 高)。"""
        ox, oy, oz = axis_origin
        rings = [[(ox + r * math.cos(2 * math.pi * k / seg) * sx, oy + h, oz + r * math.sin(2 * math.pi * k / seg) * sz) for k in range(seg)] for r, h in profile]
        return self.rings(m, rings)
    def box(self, m, center, size, rot=None):
        cx, cy, cz = center; hx, hy, hz = (v / 2 for v in size); R = rot or Matrix.Identity(3)
        def P(a, b, c):
            v = R @ Vector((a * hx, b * hy, c * hz)); return (cx + v.x, cy + v.y, cz + v.z)
        self.rings(m, [[P(-1, -1, -1), P(1, -1, -1), P(1, -1, 1), P(-1, -1, 1)], [P(-1, 1, -1), P(1, 1, -1), P(1, 1, 1), P(-1, 1, 1)]])
    def build(self, name, bevel=.004, subdiv=0, solid=0):
        self.bm.normal_update(); bmesh.ops.recalc_face_normals(self.bm, faces=self.bm.faces)
        me = bpy.data.meshes.new(name); self.bm.to_mesh(me); self.bm.free()
        ob = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(ob)
        for m in self.slots: me.materials.append(m)
        if solid:
            s = ob.modifiers.new("厚", "SOLIDIFY"); s.thickness = solid; s.offset = 1
        if bevel:
            b = ob.modifiers.new("倒角", "BEVEL"); b.width = bevel; b.segments = 2; b.limit_method = "ANGLE"; b.angle_limit = math.radians(40)
        if subdiv:
            s = ob.modifiers.new("细分", "SUBSURF"); s.levels = subdiv
        w = ob.modifiers.new("法线", "WEIGHTED_NORMAL"); w.keep_sharp = True
        return ob

def ry(deg): return Matrix.Rotation(math.radians(deg), 3, "Y")
def rx(deg): return Matrix.Rotation(math.radians(deg), 3, "X")
def rz(deg): return Matrix.Rotation(math.radians(deg), 3, "Z")
def R(ax, deg):
    """演员坐标里的旋转矩阵（作用在演员坐标的向量上）。"""
    a = math.radians(deg); c, s = math.cos(a), math.sin(a)
    return Matrix(((1, 0, 0), (0, c, -s), (0, s, c))) if ax == "x" else Matrix(((c, 0, s), (0, 1, 0), (-s, 0, c))) if ax == "y" else Matrix(((c, -s, 0), (s, c, 0), (0, 0, 1)))

def blade(sh, pal, y0, length, width, thick, curve=0.0, glow=True, tip=.16):
    """剑身：菱形截面沿 y 伸出，可带弧度（向 +z 弯）。刃口在 ±z，剑面朝 ±x。"""
    n = 14; rings = []
    for k in range(n + 1):
        t = k / n; y = y0 + length * t
        taper = 1 if t < 1 - tip else max(.02, (1 - t) / tip)
        swell = 1 + .12 * math.sin(math.pi * min(1, t / (1 - tip)))
        w = width * taper * swell; th = thick * (.35 + .65 * taper)
        z = curve * (t * t)
        rings.append([(0, y, z + w), (th, y, z), (0, y, z - w), (-th, y, z)])
    sh.rings(pal["steel"], rings)
    if glow:                                          # 剑脊上的一道光槽
        for side in (1, -1):
            g = []
            for k in range(n + 1):
                t = k / n * (1 - tip * .8); y = y0 + .03 + length * t; z = curve * (t * t); w = width * .16
                x = side * (thick * 1.04)
                g.append([(x, y, z + w), (x + side * .002, y, z), (x, y, z - w)])
            sh.rings(pal["glow"], g, closed=False)

def sword(pal):
    sh = Shape()
    sh.lathe(pal["dark"], [(.0, -.135), (.014, -.13), (.0165, -.06), (.015, .0), (.0165, .06), (.014, .085)], seg=10)                      # 柄
    sh.lathe(pal["trim"], [(.0, -.185), (.022, -.175), (.027, -.155), (.02, -.135), (.012, -.13)], seg=12)                              # 柄首
    for y in (-.09, -.03, .03): sh.lathe(pal["trim"], [(.0175, y - .005), (.019, y), (.0175, y + .005)], seg=10)
    # 护手：两翼上翘
    for s in (1, -1):
        sh.rings(pal["trim"], [[(-.016, .082, 0), (.016, .082, 0), (.016, .112, 0), (-.016, .112, 0)],
                               [(-.013, .088, s * .06), (.013, .088, s * .06), (.013, .112, s * .06), (-.013, .112, s * .06)],
                               [(-.007, .112, s * .105), (.007, .112, s * .105), (.007, .128, s * .105), (-.007, .128, s * .105)],
                               [(-.002, .150, s * .125), (.002, .150, s * .125), (.002, .156, s * .125), (-.002, .156, s * .125)]])
    sh.lathe(pal["glow"], [(.0, .086), (.012, .09), (.014, .097), (.012, .104), (.0, .108)], axis_origin=(.017, 0, 0), seg=10, sz=1, sx=.5)  # 护手上的宝石
    sh.lathe(pal["glow"], [(.0, .086), (.012, .09), (.014, .097), (.012, .104), (.0, .108)], axis_origin=(-.017, 0, 0), seg=10, sz=1, sx=.5)
    blade(sh, pal, .112, .86, .034, .0075, curve=.0)
    return [sh.build("长剑", bevel=.0015)]

def saber(pal):
    sh = Shape()
    sh.lathe(pal["dark"], [(.0, -.20), (.015, -.195), (.017, -.08), (.0155, .0), (.017, .07), (.015, .085)], seg=10)
    sh.lathe(pal["trim"], [(.0, -.245), (.02, -.24), (.026, -.215), (.018, -.2)], seg=12)
    sh.lathe(pal["trim"], [(.0, .08), (.052, .084), (.056, .094), (.05, .104), (.0, .108)], seg=18, sx=.55)                               # 圆盘护手
    blade(sh, pal, .104, .98, .043, .008, curve=.11, tip=.22)
    # 刀背的环
    for y in (.38, .52, .66):
        t = (y - .104) / .98; z = .11 * t * t - .05
        sh.lathe(pal["trim"], [(.012, y - .004), (.016, y), (.012, y + .004)], axis_origin=(0, 0, z), seg=10, sx=.4)
    return [sh.build("长刀", bevel=.0015)]

def fist_blade(pal):
    """拳刃：包住手背的甲片，三道向前的刃。前臂方向是 +y，手背朝 +z。"""
    sh = Shape()
    # 手背甲：弧形壳
    for layer, (y0, y1, r, lift) in enumerate([(-.10, .0, .050, .0), (-.02, .075, .047, .004), (.05, .115, .043, .008)]):
        rings = []
        for k in range(7):
            a = math.radians(-78 + 26 * k)
            rings.append([(math.sin(a) * r, y0, math.cos(a) * r * .8 + lift - .012), (math.sin(a) * r * .94, y1, math.cos(a) * r * .74 + lift - .012)])
        strip = [[p[0] for p in rings], [p[1] for p in rings]]
        sh.rings(pal["steel"] if layer != 1 else pal["trim"], strip, closed=False)
    out = [sh.build("拳甲", bevel=.002, solid=.006)]
    sb = Shape()
    for x, length, z in ((-.024, .30, .030), (0, .36, .036), (.024, .30, .030)):
        n = 8; rings = []
        for k in range(n + 1):
            t = k / n; y = .09 + length * t; w = .011 * (1 - t) ** .7 + .0008; th = .0035 * (1 - t * .8)
            rings.append([(x, y, z + w - .02 * t * t), (x + th, y, z - .02 * t * t), (x, y, z - w - .02 * t * t), (x - th, y, z - .02 * t * t)])
        sb.rings(pal["steel"], rings)
        g = [[(x + .0042, .10 + length * .8 * k / n, z + .003 - .02 * (k / n * .8) ** 2), (x + .0046, .10 + length * .8 * k / n, z - .003 - .02 * (k / n * .8) ** 2)] for k in range(n + 1)]
        sb.rings(pal["glow"], [[p[0] for p in g], [p[1] for p in g]], closed=False)
    sb.lathe(pal["glow"], [(.0, 0), (.013, .004), (.015, .012), (.0, .02)], axis_origin=(0, .03, .046), seg=12)
    out.append(sb.build("刃", bevel=.001))
    return out

def plate(sh, m, edge, center, rx_, ry_, rz_, u0, u1, v0, v1, nu=10, nv=6, rot=None):
    """椭球面上的一块甲片，外圈一格用镶边材质。"""
    Rm = rot or Matrix.Identity(3); cx, cy, cz = center
    def P(i, j):
        u = math.radians(u0 + (u1 - u0) * i / nu); v = math.radians(v0 + (v1 - v0) * j / nv)
        p = Rm @ Vector((rx_ * math.cos(v) * math.sin(u), ry_ * math.sin(v), rz_ * math.cos(v) * math.cos(u)))
        return sh.bm.verts.new(B(cx + p.x, cy + p.y, cz + p.z))
    grid = [[P(i, j) for i in range(nu + 1)] for j in range(nv + 1)]
    sm, se = sh.slot(m), sh.slot(edge)
    for j in range(nv):
        for i in range(nu):
            f = sh.bm.faces.new((grid[j][i], grid[j][i + 1], grid[j + 1][i + 1], grid[j + 1][i])); f.smooth = True
            f.material_index = se if j == 0 or i == 0 or i == nu - 1 else sm

def pauldron(pal):
    """肩甲（右肩）：三层叠甲，原点在上臂根。x 向外。"""
    sh = Shape()
    for k, (dx, dy, s) in enumerate([(.0, .035, 1.0), (.035, .012, .92), (.066, -.016, .84)]):
        plate(sh, pal["steel"], pal["trim"], (.005 + dx, dy, 0), .085 * s, .075 * s, .092 * s, -80, 80, 5, 88, rot=R("z", -62 - 9 * k))
    out = [sh.build("肩甲", bevel=0, solid=.007, subdiv=1)]
    sp = Shape()                                        # 肩上竖起的一枚角
    rings = []
    for k in range(7):
        t = k / 6; w = .02 * (1 - t) + .002
        rings.append([(.02 + .05 * t, .09 + .13 * t - .04 * t * t, w), (.02 + .05 * t + w * .6, .09 + .13 * t - .04 * t * t, 0), (.02 + .05 * t, .09 + .13 * t - .04 * t * t, -w), (.02 + .05 * t - w * .6, .09 + .13 * t - .04 * t * t, 0)])
    sp.rings(pal["trim"], rings)
    sp.lathe(pal["glow"], [(.0, 0), (.014, .004), (.017, .014), (.0, .024)], axis_origin=(.03, .075, .06), seg=12)
    out.append(sp.build("肩角", bevel=.0015))
    return out

def bracer(pal):
    """护臂（右）：原点在前臂中段，+y 指向手。"""
    sh = Shape()
    prof = [(.047, -.105), (.052, -.10), (.050, -.02), (.045, .06), (.047, .10), (.043, .105)]
    seg = 16
    rings = [[(r * math.cos(2 * math.pi * k / seg), h, r * math.sin(2 * math.pi * k / seg) * .92) for k in range(seg)] for r, h in prof]
    sh.rings(pal["steel"], rings, cap_start=False, cap_end=False)
    for h, r in ((-.10, .054), (.10, .049)):
        sh.lathe(pal["trim"], [(r - .004, h - .008), (r, h - .004), (r, h + .004), (r - .004, h + .008)], seg=seg, sz=.92)
    out = [sh.build("护臂", bevel=0, solid=-.004)]
    fin = Shape()
    rings = []
    for k in range(6):
        t = k / 5; y = -.09 + .17 * t; z = .046 + .03 * math.sin(math.pi * t) ; w = .012 * math.sin(math.pi * (t * .8 + .1)) + .002
        rings.append([(w, y, .044), (0, y, z + .01), (-w, y, .044)])
    fin.rings(pal["trim"], rings, closed=False)
    fin.lathe(pal["glow"], [(.0, 0), (.011, .003), (.013, .01), (.0, .018)], axis_origin=(0, .0, .05), seg=10)
    out.append(fin.build("臂鳍", bevel=.001, solid=.004))
    return out

def waist(pal):
    """腰甲：腰带、带扣和四片垂甲。原点在髋。"""
    sh = Shape(); seg = 28; rx_, rz_ = .158, .118
    rings = [[((rx_ + d) * math.cos(2 * math.pi * k / seg), h, (rz_ + d) * math.sin(2 * math.pi * k / seg)) for k in range(seg)] for d, h in ((.0, .035), (.012, .04), (.014, .085), (.004, .095))]
    sh.rings(pal["dark"], rings, cap_start=False, cap_end=False)
    for h in (.04, .085): sh.lathe(pal["trim"], [(.0 + rx_ + .012, h - .006), (rx_ + .017, h), (rx_ + .012, h + .006)], seg=seg, sz=rz_ / rx_)
    out = [sh.build("腰带", bevel=0, solid=-.006)]
    bk = Shape()
    bk.lathe(pal["trim"], [(.0, 0), (.04, .004), (.046, .014), (.034, .024), (.0, .026)], axis_origin=(0, 0, 0), seg=8)
    b = bk.build("带扣", bevel=.002); b.matrix_world = Matrix.Translation(B(0, .0625, rz_ + .012)) @ Matrix.Rotation(math.radians(90), 4, "X").inverted() ; out.append(b)
    gem = Shape(); gem.lathe(pal["glow"], [(.0, 0), (.016, .003), (.02, .012), (.0, .022)], seg=12)
    g = gem.build("扣心", bevel=.001); g.matrix_world = Matrix.Translation(B(0, .0625, rz_ + .034)) @ Matrix.Rotation(math.radians(90), 4, "X").inverted(); out.append(g)
    tp = Shape()
    for ang, length, wide in ((62, .30, .105), (118, .30, .105), (-62, .27, .10), (-118, .27, .10), (180, .34, .12)):
        a = math.radians(ang); nx, nz = math.sin(a), math.cos(a)          # 0 度朝前
        tx, tz = math.cos(a), -math.sin(a)
        rows = []
        for k in range(6):
            t = k / 5; y = .04 - length * t; out_ = .012 + .11 * t + .02 * math.sin(math.pi * t)
            w = wide * (.5 - .5 * t * t * .9) + .004
            cx, cz = nx * (rx_ * abs(nx) + rz_ * abs(nz) + out_), nz * (rx_ * abs(nx) + rz_ * abs(nz) + out_)
            rows.append([(cx + tx * w * s, y, cz + tz * w * s) for s in (-1, -.5, 0, .5, 1)])
        sm, se = tp.slot(pal["steel"]), tp.slot(pal["trim"])
        vs = [[tp.bm.verts.new(B(*p)) for p in row] for row in rows]
        for j in range(5):
            for i in range(4):
                f = tp.bm.faces.new((vs[j][i], vs[j][i + 1], vs[j + 1][i + 1], vs[j + 1][i])); f.smooth = True; f.material_index = se if i in (0, 3) or j == 4 else sm
    out.append(tp.build("垂甲", bevel=0, solid=.006, subdiv=1))
    return out

def halo(pal):
    """背后的光轮：一圈细环和八枚刃羽。原点在胸椎，轮在背后偏上。"""
    sh = Shape(); c = (0, .22, -.20); seg = 48
    def ring(r, th, m):
        rings = []
        for k in range(seg + 1):
            a = 2 * math.pi * k / seg; x, y = math.cos(a), math.sin(a)
            rings.append([(c[0] + x * (r + th), c[1] + y * (r + th), c[2]), (c[0] + x * r, c[1] + y * r, c[2] + th), (c[0] + x * (r - th), c[1] + y * (r - th), c[2]), (c[0] + x * r, c[1] + y * r, c[2] - th)])
        sh.rings(m, rings, cap_start=False, cap_end=False)
    ring(.26, .007, pal["trim"]); ring(.215, .004, pal["glow"])
    for k in range(8):
        a = math.radians(90 + 45 * k + 22.5); dx, dy = math.cos(a), math.sin(a); px, py = -dy, dx
        long = .30 if k % 2 == 0 else .2
        rings = []
        for j in range(7):
            t = j / 6; r = .285 + long * t; w = .028 * math.sin(math.pi * (t * .85 + .12)) * (1.2 - t) + .001
            rings.append([(c[0] + dx * r + px * w, c[1] + dy * r + py * w, c[2]), (c[0] + dx * r, c[1] + dy * r, c[2] + .006 * (1 - t)), (c[0] + dx * r - px * w, c[1] + dy * r - py * w, c[2]), (c[0] + dx * r, c[1] + dy * r, c[2] - .006 * (1 - t))])
        sh.rings(pal["trim"] if k % 2 else pal["steel"], rings)
        g = [[(c[0] + dx * (.30 + long * .7 * j / 6) + px * .004, c[1] + dy * (.30 + long * .7 * j / 6) + py * .004, c[2] + .0075), (c[0] + dx * (.30 + long * .7 * j / 6) - px * .004, c[1] + dy * (.30 + long * .7 * j / 6) - py * .004, c[2] + .0075)] for j in range(7)]
        sh.rings(pal["glow"], [[p[0] for p in g], [p[1] for p in g]], closed=False)
    return [sh.build("光轮", bevel=.001)]

def crown(pal):
    """发冠：束在头顶后方的小冠和一支簪。原点在头骨（约在颈顶），按头高 0.2 米估。"""
    sh = Shape(); c = (0, .205, -.035)
    sh.lathe(pal["trim"], [(.0, 0), (.03, .0), (.034, .012), (.026, .05), (.03, .058), (.0, .062)], axis_origin=c, seg=12)
    sh.lathe(pal["glow"], [(.0, 0), (.01, .003), (.012, .01), (.0, .016)], axis_origin=(c[0], c[1] + .02, c[2] + .034), seg=10)
    rings = [[(-.13 + .26 * k / 6, c[1] + .03 + .01 * math.sin(k), c[2] + .004), (-.13 + .26 * k / 6, c[1] + .036 + .01 * math.sin(k), c[2]), (-.13 + .26 * k / 6, c[1] + .03 + .01 * math.sin(k), c[2] - .004), (-.13 + .26 * k / 6, c[1] + .024 + .01 * math.sin(k), c[2])] for k in range(7)]
    sh.rings(pal["trim"], rings)
    return [sh.build("发冠", bevel=.001)]

ITEMS = [
    dict(id="sword", name="长剑", slot="hand", side="r", make=sword, tone="azure", length=.97, tilt=32, grip=.0),
    dict(id="saber", name="长刀", slot="hand", side="r", make=saber, tone="ember", length=1.08, tilt=32, grip=.0),
    dict(id="fist_blade", name="拳刃", slot="hand", side="both", make=fist_blade, tone="ember", length=.40, tilt=0, grip=-.07),
    dict(id="pauldron", name="肩甲", slot="shoulder", side="both", make=pauldron, tone="ember"),
    dict(id="pauldron_single", name="单肩甲", slot="shoulder", side="l", make=pauldron, tone="azure"),
    dict(id="bracer", name="护臂", slot="forearm", side="both", make=bracer, tone="azure"),
    dict(id="waist", name="腰甲", slot="pelvis", side="", make=waist, tone="ember"),
    dict(id="waist_azure", name="青腰甲", slot="pelvis", side="", make=waist, tone="azure"),
    dict(id="halo", name="光轮", slot="chest", side="", make=halo, tone="azure"),
    dict(id="crown", name="发冠", slot="head", side="", make=crown, tone="azure"),
]

catalog = []
for item in ITEMS:
    for o in list(bpy.data.objects): bpy.data.objects.remove(o, do_unlink=True)
    objs = item["make"](palette(item["tone"]))
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    file = item["id"] + ".glb"
    bpy.ops.export_scene.gltf(filepath=str(OUT / file), use_selection=True, export_apply=True, export_format="GLB", export_yup=True, export_materials="EXPORT")
    catalog.append({k: v for k, v in item.items() if k not in ("make", "tone")} | dict(file=file))
(OUT / "gear.json").write_text(json.dumps(dict(items=catalog), ensure_ascii=False, indent=1), "utf-8")
print("装备", len(catalog), "件 →", OUT)
