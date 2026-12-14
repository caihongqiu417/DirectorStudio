import json, math, os, sys, zlib
from functools import lru_cache
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

out = Path(sys.argv[1])
data = json.loads((out/'movie.json').read_text('utf8'))
w,h,iw,ih = (data[k] for k in ('w','h','iw','ih'))
soft,bright,alert,teal = '#abc2d4','#f0f7ff','#ffad8e','#70e7c9'
names = ['X +8 厘米，Z +69 厘米','Z +75 厘米','原走位，穿过门帘']

@lru_cache(None)
def font(px):
    return ImageFont.truetype(str(Path(os.environ['WINDIR'])/'Fonts'/'msyh.ttc'),px)

def panel(size):
    length = int.from_bytes(src.read(4), 'little')
    return Image.frombytes('RGBA',size,zlib.decompress(src.read(length))).convert('RGB')

def label(x,y,text,px=18,fill=bright,anchor='lm'):
    pen.text((x,y),text,font=font(px),fill=fill,anchor=anchor)

count=0
with (out/'panels.bin').open('rb') as src:
    for part in data['parts']:
        side=part['side']
        heading=names[part['index']]
        strength=part['strength']
        for tick in range(len(part['pair'][0])):
            page=Image.new('RGB',(1380,768),'#08131f')
            pen=ImageDraw.Draw(page)
            label(20,36,'贴坡走位复核',27)
            label(226,36,heading,21,soft)
            label(1358,36,f'第 {tick:03d} 帧     /     每秒 24 帧',20,bright,'rm')
            for k,rows in enumerate(part['pair']):
                row=rows[tick]
                x=18+680*k
                pen.rounded_rectangle((x,71,x+w,707),10,'#162a39')
                title='上一版驱动' if k==0 else ('膝盖调整 '+str(round(100*strength))+'% 后重算' if strength else '没有碰箱，保持原动作')
                if data.get('sync'):
                    title='推箱重算' if k==0 else '同一次重算，开启画面修正'
                label(x+14,98,title,20,bright if k==0 else teal)
                a,b=row['center'],rows[0]['center']
                travel=100*math.hypot(a[0]-b[0],a[2]-b[2])
                label(x+w-15,98,f'箱子移动 {travel:.1f} 厘米',17,soft,'rm')
                page.paste(panel((w,h)),(x,124))
                page.paste(panel((iw,ih)),(x+14,512))
                for j,(item,key) in enumerate([('小腿入箱','targetShin'),('脚掌入箱','targetSole'),('膝端偏差','kneeError')]):
                    feet=row['feet']
                    value=max(max(0,-f[key]) if j<2 else f[key] for f in feet)
                    label(x+359,528+43*j,item,18,soft)
                    label(x+w-15,528+43*j,f'{value:.2f} 毫米',20,alert if value>1 else bright,'rm')
                for j,(item,active) in enumerate([('碰箱',row['impulse']>1e-7),('触水',row['wet']),('碰门',row['gateHit']),('碰布',row['clothHits'])]):
                    label(x+360+78*j,665,item,18,teal if active else '#7990a0')
            note='按骨架外形估算双腿最大入箱量。膝端偏差取动画与刚体之间的距离。'
            if data.get('sync'):
                note='只调整显示的膝盖。两侧脚步、道具与水面完全相同。入箱量按双腿骨架估算。'
            label(20,738,note,17,soft)
            label(1358,738,'下方反面近景跟随'+('右' if side=='Right' else '左')+'小腿',17,soft,'rm')
            page.save(out/f'frame-{count:03d}.png',compress_level=1)
            count+=1
    assert not src.read(1)
print(count)
