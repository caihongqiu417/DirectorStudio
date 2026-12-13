"""Caption the fixed-camera workbench pair. All numbers use the measured frame."""
from pathlib import Path
import json, math, sys
from functools import lru_cache
from itertools import product
from PIL import Image, ImageDraw, ImageFont

folder = Path(sys.argv[1])
camera = json.loads((folder / 'camera.json').read_text(encoding='utf-8'))
width, height, n, fps = (camera[k] for k in ('width', 'height', 'n', 'fps'))
shots = [s['stats'] for s in camera['shots']]
colors = ('#ffba69', '#b5a5ff', '#5ad8ff')
labels = ('推动挡板', '碰到挂布', '碰到箱子')
light, muted, actor = '#f2f7ff', '#a8bbca', '#7af1d7'
assert len(shots) == 2 and all(len(rows) == n for rows in shots)
assert (width, height) == (770, 500)
assert (folder / 'panels.rgba').stat().st_size == width * height * 4 * n * len(shots)

@lru_cache(None)
def font(size, bold):
    return ImageFont.truetype('C:/Windows/Fonts/msyh' + ('bd' if bold else '') + '.ttc', size)

def label(x, y, word, size=19, color=light, bold=False, anchor='lm'):
    pen.text((x, y), word, fill=color, font=font(size, bold), anchor=anchor)

def footprint(body):
    x, y, z, w = body['rotation']
    a, b, c = [s / 2 for s in body['shape']['size']]
    px, py, pz = body['position']
    pts = sorted(set(
        (px + u*(1-2*(y*y+z*z)) + v*2*(x*y-z*w) + t*2*(x*z+y*w),
         pz + u*2*(x*z-y*w) + v*2*(y*z+x*w) + t*(1-2*(x*x+y*y)))
        for u, v, t in product((-a, a), (-b, b), (-c, c))))
    def chain(points):
        hull = []
        for p in points:
            while len(hull) >= 2:
                l, r = hull[-2:]
                if (r[0]-l[0])*(p[1]-l[1]) > (p[0]-l[0])*(r[1]-l[1]):
                    break
                hull.pop()
            hull.append(p)
        return hull[:-1]
    return chain(pts) + chain(pts[::-1])

def xz(p):
    return p[0], p[2]

def traveled(rows, tick):
    return math.dist(xz(rows[0]['box']['position']), xz(rows[tick]['box']['position'])) * 100

points = [xz(row['pelvis']) for rows in shots for row in rows]
for rows in shots:
    for row in rows:
        points.extend([xz(p) for p in row['cloth']] + footprint(row['board']) + footprint(row['box']))
xs, zs = zip(*points)
cx, cz = (min(xs)+max(xs))/2, (min(zs)+max(zs))/2
scale = min(234/(max(xs)-min(xs)), 118/(max(zs)-min(zs)))

def plan(left, rows, tick):
    def xy(p):
        return round(left+136+scale*(p[0]-cx)), round(209+scale*(p[1]-cz))
    def dot(point, r, color):
        x, y = xy(xz(point))
        pen.ellipse((x-r, y-r, x+r, y+r), fill=color)
    row = rows[tick]
    pen.rounded_rectangle((left+8, 139, left+264, 280), 8, '#0c1620', '#344959')
    pen.line([xy(xz(r['pelvis'])) for r in rows], '#396560', 2)
    for key, col in [('box', colors[2]), ('board', colors[0])]:
        pen.polygon([xy(p) for p in footprint(rows[0][key])], outline='#687788')
        pen.polygon([xy(p) for p in footprint(row[key])], fill=col)
    dot(row['pivot'], 3, colors[0])
    pen.line([xy(xz(p)) for p in row['cloth']], colors[1], 4)
    dot(row['pelvis'], 5, actor)
    label(left+247, 157, '俯视', 15, muted, anchor='rm')

def ranges(rows, k):
    spans = []
    for i, r in enumerate(rows):
        if not r['tracks'][k]:
            continue
        if spans and spans[-1][1] == i-1:
            spans[-1][1] = i
        else:
            spans.append([i, i])
    return spans

def lane(left, y, k, rows, tick):
    x0, x1, col = left+123, left+647, colors[k]
    def px(i):
        return round(x0+(x1-x0)*i/n)
    label(left+21, y, labels[k], 19, col, True)
    pen.rounded_rectangle((x0, y-6, x1, y+6), 3, '#2a3c4c')
    for start, end in ranges(rows, k):
        pen.rounded_rectangle((px(start), y-6, px(end+1), y+6), 3, col)
    pos = px(tick+.5)
    pen.line((pos, y-12, pos, y+12), light, 3)
    active = rows[tick]['tracks'][k]
    label(left+745, y, '接触中' if active else '无接触', 18, col if active else muted, active, 'rm')

offset = shots[1][0]['pelvis'][2] - shots[0][0]['pelvis'][2]
with open(folder / 'panels.rgba', 'rb') as raw:
    for tick in range(n):
        im = Image.new('RGB', (1600, 860), '#09121b')
        pen = ImageDraw.Draw(im)
        label(29, 40, '浅滩通行', 32, light, True)
        label(201, 42, '同一段步态，改变演员走位', 22, muted)
        label(1567, 42, f'第 {tick:03d} / {n-1} 帧      {tick/fps:04.2f} 秒      {fps} 帧/秒', 22, light, anchor='rm')
        for i, rows in enumerate(shots):
            left = 20 + i*790
            row = rows[tick]
            pen.rounded_rectangle((left, 79, left+width-1, 797), 9, '#14232f')
            label(left+19, 103, '原走位' if not i else f'沿 Z 轴横移 {offset*100:.0f} 厘米', 23, light, True)
            label(left+748, 103, f'水面最大起伏  {row["peakMM"]:4.1f} 毫米', 18, muted, anchor='rm')
            im.paste(Image.frombytes('RGBA', (width, height), raw.read(width*height*4)).convert('RGB'), (left, 128))
            plan(left, rows, tick)
            label(left+742, 164, '挡板转角', 18, muted, anchor='rm')
            label(left+742, 199, f'{row["angle"]:.1f}°', 29, colors[0], True, 'rm')
            label(left+742, 245, '箱子水平位移', 18, muted, anchor='rm')
            label(left+742, 279, f'{traveled(rows, tick):.1f} 厘米', 24, colors[2], True, 'rm')
            for k in range(3):
                lane(left, 667+45*k, k, rows, tick)
        label(32, 826, '色条标记演员的实际接触时段，白线表示当前帧。', 18, muted)
        label(1568, 826, '造境原地形   /   同机位   /   物理代理预览', 18, muted, anchor='rm')
        im.save(folder / f'frame-{tick:03d}.png', compress_level=1)

report = {s['name']: {
    'sha256': s['digest'], 'frames': n, 'fps': fps,
    'contactsInclusive': {name: ranges(s['stats'], i) for i, name in enumerate(labels)},
    'gateFinalDeg': s['stats'][-1]['angle'], 'boxFinalXZcm': traveled(s['stats'], n-1),
    'peakMM': max(row['peakMM'] for row in s['stats'])} for s in camera['shots']}
(folder / 'shots.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
print(report)
