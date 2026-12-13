"""Composite measured diagnostics with the unmodified workbench viewports."""
import json
import os
import sys
from pathlib import Path
from functools import lru_cache
from itertools import product
from PIL import Image, ImageDraw, ImageFont

root = Path(sys.argv[1])
data = json.loads((root / 'camera.json').read_text(encoding='utf-8'))
shots = data['shots']
w, h, count, fps = (data[k] for k in ('width', 'height', 'count', 'fps'))
assert (w, h, fps) == (770, 436, 24)
iw, ih = data['inset']['width'], data['inset']['height']
assert (root / 'pair.rgba').stat().st_size == (w*h+iw*ih)*4*count*2
white, soft, dark = '#f1f7fe', '#a3b9cc', '#0b141d'
colors = {'Left': '#63e6c5', 'Right': '#bdb3ff'}
coral, amber = '#ff9277', '#ffca77'

@lru_cache(None)
def font(px, strong):
    path = Path(os.environ['WINDIR']) / 'Fonts' / ('msyhbd.ttc' if strong else 'msyh.ttc')
    return ImageFont.truetype(str(path), px)

def label(x, y, text, px=18, fill=white, strong=False, anchor='lm'):
    draw.text((x,y), text, fill=fill, font=font(px, strong), anchor=anchor)

# Convex projection of all eight corners. Even after the box tips over,
# the top-down inset uses its actual rotation and collider centre.
def outline(row):
    x, y, z, w = row['rotation']
    sx, sy, sz = [v/2 for v in row['size']]
    cx, _, cz = row['boxCenter']
    pts = sorted(set(
        (cx+(1-2*(y*y+z*z))*a+2*(x*y-z*w)*b+2*(x*z+y*w)*c,
         cz+2*(x*z-y*w)*a+2*(y*z+x*w)*b+(1-2*(x*x+y*y))*c)
        for a,b,c in product((-sx,sx),(-sy,sy),(-sz,sz))))
    def chain(points):
        edge = []
        for p in points:
            while len(edge) >= 2:
                a, b = edge[-2:]
                if (b[0]-a[0])*(p[1]-a[1]) > (b[1]-a[1])*(p[0]-a[0]):
                    break
                edge.pop()
            edge.append(p)
        return edge[:-1]
    return chain(pts)+chain(reversed(pts))

def xz(p):
    return p[0], p[2]

def bounds(i):
    pts = [xz(foot[k]['point']) for shot in shots for foot in shot['rows'][i]['feet'].values()
           for k in ('heel','toe','proxy')]
    x, z = zip(*pts)
    return ((min(x)+max(x))/2, (min(z)+max(z))/2, max(x)-min(x), max(z)-min(z))

centres = [bounds(i) for i in range(count)]
zoom = min(282/(max(b[2] for b in centres)+.16), 194/(max(b[3] for b in centres)+.14))

def inset(shot, tick):
    board = Image.new('RGB', (2*282,2*194), '#0b1721')
    pen = ImageDraw.Draw(board)
    row = shot['rows'][tick]
    cx, cz = centres[tick][:2]
    def screen(p):
        return (round(282+(p[0]-cx)*zoom*2), round(194+(p[1]-cz)*zoom*2))
    def circle(p, radius, fill, stroke=None):
        x,y = screen(xz(p))
        r = max(4, round(2*radius*zoom))
        pen.ellipse((x-r,y-r,x+r,y+r),fill=fill,outline=stroke,width=3)
    pen.polygon([screen(p) for p in outline(row)], fill='#795336', outline=amber, width=3)
    for side,feet in row['feet'].items():
        col = colors[side]
        pen.line([screen(xz(feet[k]['point'])) for k in ('heel','toe')],col,width=6)
        for key in ('heel','toe'):
            pad = feet[key]
            circle(pad['point'],shot['rig'][key],coral if pad['boxMM']<0 else col, col)
        circle(feet['proxy']['point'],shot['rig']['heel'],None,white)
    return board.resize((282,194),Image.Resampling.LANCZOS)

def table(x,row):
    label(x+335,601,'测量值 · 毫米',17,soft)
    for side,px in [('Left',x+584),('Right',x+739)]:
        f = row['feet'][side]
        title = '左脚' if side=='Left' else '右脚'
        label(px,601,title+('  支撑' if f['stance'] else '  摆动'),18,colors[side],True,'rm')
    draw.line((x+335,626,x+741,626),'#354858',1)
    for y,key,name in [(655,None,'脚跟偏差'),(707,'heel','脚跟入箱'),(759,'toe','脚尖入箱')]:
        label(x+335,y,name,19,white)
        for side,px in [('Left',x+584),('Right',x+739)]:
            f = row['feet'][side]
            value = -f[key]['boxMM'] if key else f['followMM']
            text = f'{value:.2f}' if value>0 else '—'
            color = (coral if key else amber) if value>0 else soft
            label(px,y,text,23,color,True,'rm')

def timeline(x,shot,tick):
    x0,x1,y=x+108,x+740,846
    px=lambda i: round(x0+i*(x1-x0)/count)
    label(x+22,y,'碰箱',18,amber,True)
    draw.rounded_rectangle((x0,y-6,x1,y+6),3,'#273b4b')
    for i,row in enumerate(shot['rows']):
        if row['hits']['box']:
            draw.rectangle((px(i),y-6,px(i+1),y+6),amber)
    for i in data['focus']:
        draw.line((px(i+.5),y+9,px(i+.5),y+16),soft,1)
        label(px(i+.5),y+28,str(i),13,soft,anchor='mm')
    draw.line((px(tick+.5),y-15,px(tick+.5),y+13),white,3)

with (root / 'pair.rgba').open('rb') as raw:
    for tick in range(count):
        img = Image.new('RGB',(1600,960),dark)
        draw = ImageDraw.Draw(img)
        label(25,38,'浅滩推箱',32,white,True)
        label(198,40,'同机位走位复核',22,soft)
        label(1570,40,f'第 {tick:03d} / {count-1} 帧     {tick/fps:.2f} 秒     {fps} 帧/秒',21,white,anchor='rm')
        for i,shot in enumerate(shots):
            x = 20 + i*790
            row = shot['rows'][tick]
            draw.rounded_rectangle((x,74,x+w-1,899),10,'#152532')
            label(x+21,101,'参考走位' if i==0 else '候选走位',22,white,True)
            label(x+148,102,f'X {shot["xCM"]:+.0f}   Z {shot["zCM"]:+.0f} 厘米',18,soft)
            label(x+742,102,f'箱子水平位移   {row["boxCM"]:.1f} 厘米',18,amber,True,'rm')
            img.paste(Image.frombytes('RGBA',(w,h),raw.read(w*h*4)).convert('RGB'),(x,128))
            img.paste(Image.frombytes('RGBA',(iw,ih),raw.read(iw*ih*4)).convert('RGB'),(x+19,141))
            draw.rectangle((x+19,141,x+19+iw,141+ih),outline='#3a5262')
            label(x+364,164,'反面近景',17,white,True)
            label(x+364,192,'仅演员与箱子',15,soft)
            label(x+742,165,'正在碰箱' if row['hits']['box'] else '未碰箱',18,amber if row['hits']['box'] else soft,True,'rm')
            label(x+742,201,f'水面起伏   {row["waveMM"]:.1f} 毫米',17,soft,False,'rm')
            img.paste(inset(shot,tick),(x+20,589))
            table(x,row)
            timeline(x,shot,tick)
        label(26,929,'俯视图中白圈为刚体脚跟，红色表示动画骨点的碰撞球进入箱体。',18,soft)
        label(1572,929,'脚跟偏差为动画目标与刚体球心的距离。',18,soft,anchor='rm')
        img.save(root/f'frame-{tick:03d}.png',compress_level=1)
