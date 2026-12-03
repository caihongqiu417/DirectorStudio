"""把独立 Player 实测的道具投影和写出的 MoveKey 画在同一个米制坐标系。"""
from pathlib import Path
import json, math
from PIL import Image, ImageDraw, ImageFont
root=Path(__file__).resolve().parents[2]/'Evidence/Route'
r=json.loads((root/'player.json').read_text(encoding='utf-8-sig'))
assert r['result']=='PASS'
scale=2
im=Image.new('RGB',(840*scale,650*scale),'#f7f7f1');draw=ImageDraw.Draw(im)
def font(n):return ImageFont.truetype('C:/Windows/Fonts/msyh.ttc',n*scale)
def xy(x,z):return ((340+x*65)*scale,(345-z*65)*scale)
def text(x,y,s,n=16,color='#243831'):
    draw.text((x*scale,y*scale),s,font=font(n),fill=color)
text(28,20,'演员绕开旋转桌与墙',29)
text(30,68,'独立 Windows Player 回读 · 世界 X / Z（米）',15)
for x in range(-4,5):
    draw.line([xy(x,-3.4),xy(x,3.5)],fill='#d9dfd6',width=scale)
    px,py=xy(x,-3.4);text(px/scale-5,py/scale+5,str(x),12)
for z in range(-3,4):
    draw.line([xy(-4,z),xy(4,z)],fill='#d9dfd6',width=scale)
    px,py=xy(-4,z);text(px/scale-22,py/scale-9,str(z),12)
for item in r['footprints']:
    pts=[xy(v['x'],v['y']) for v in item['hull']]
    draw.polygon(pts,fill='#d9c09e')
    draw.line(pts+[pts[0]],fill='#9a704b',width=3*scale,joint='curve')
for i in range(20):
    draw.line([xy(0,-3+i*.30),xy(0,-3+i*.30+.15)],fill='#a54f48',width=2*scale)
keys=r['route'];points=[xy(k['position']['x'],k['position']['z']) for k in keys]
draw.line(points,fill='#166b59',width=4*scale,joint='curve')
for p,k in zip(points,keys):
    x,y=p;rad=5*scale;draw.ellipse((x-rad,y-rad,x+rad,y+rad),fill='#185c4d',outline='white',width=scale)
    text(x/scale+8,y/scale-14,f"{k['frame']} f",15)
x,y=points[1];radius=.30*65*scale
draw.ellipse((x-radius,y-radius,x+radius,y+radius),outline='#397f6b',width=scale)
text(620,184,'已写入走位',18);text(620,221,f"{r['routeMetres']:.2f} 米",24,'#166b59')
text(620,280,'原始直达',16);text(620,310,'6.00 米',21,'#a54f48')
text(620,366,'演员半径',16);text(620,396,'0.30 米',21)
text(620,451,'中心至阻挡最近',15);text(620,481,f"{r['minimumRotatedClearance']:.3f} 米",21)
text(30,601,'棕色为实测旋转包围盒投影。绿线连接工程中的三个走位键，绿圈表示演员半径。',15)
im.resize((840,650),Image.Resampling.LANCZOS).save(root/'绕障实测.png')
