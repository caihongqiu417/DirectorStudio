import json, math, os, sys, zlib
from functools import lru_cache
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

out = Path(sys.argv[1])
data = json.loads((out/'movie.json').read_text('utf8'))
w,h,ih = (data[k] for k in ('w','h','ih'))
soft,bright,alert,teal = '#b7cbda','#f0f7ff','#ffad8e','#70e7c9'

@lru_cache(None)
def font(px):
    return ImageFont.truetype(str(Path(os.environ['WINDIR'])/'Fonts'/'msyh.ttc'),px)

def panel(height):
    length = int.from_bytes(src.read(4), 'little')
    return Image.frombytes('RGBA',(w,height),zlib.decompress(src.read(length))).convert('RGB')

def label(x,y,text,px=18,fill=bright,anchor='lm'):
    pen.text((x,y),text,font=font(px),fill=fill,anchor=anchor)

total=len(data['parts'][0]['rows'])
with (out/'panels.bin').open('rb') as src:
    for tick in range(total):
        page=Image.new('RGB',(1776,884),'#08131f')
        pen=ImageDraw.Draw(page)
        label(20,34,'造境山道   /   物理试拍',27)
        label(380,34,'原路面与地形     ·     试摆挡板、挂布、积水、箱子',20,soft)
        label(1756,34,f'第 {tick:03d} 帧     /     每秒 24 帧',20,bright,'rm')
        for k,part in enumerate(data['parts']):
            rows=part['rows']
            row=rows[tick]
            assert row['tick']==tick
            x=20+584*k
            pen.rounded_rectangle((x,70,x+w,828),10,'#162a39')
            label(x+13,98,part['title'],20)
            a,b=row['center'],rows[0]['center']
            travel=100*math.hypot(a[0]-b[0],a[2]-b[2])
            label(x+w-13,98,f'箱子平移 {travel:.1f} 厘米',17,soft,'rm')
            page.paste(panel(h),(x,124))
            page.paste(panel(ih),(x,520))
            feet=row['feet']
            indicators=[('碰门',row['gateHit']),('碰布',row['clothHits']),('涉水',row['wet']),
                        ('脚掌推箱',any(f['footImpulse']>1e-7 for f in feet)),
                        ('小腿推箱',any(f['shinImpulse']>1e-7 for f in feet)),('箱子沾水',row['boxWet'])]
            for j,(item,active) in enumerate(indicators):
                label(x+[14,91,168,242,351,460][j],757,item,18,teal if active else '#8198a7')
            for j,(item,key) in enumerate([('脚掌入箱','targetSole'),('小腿入箱','targetShin')]):
                value=max(max(0,-f[key]) for f in feet)
                label(x+15+280*j,796,item,18,soft)
                label(x+252+280*j,796,f'{value:.2f} 毫米',19,alert if value>1 else bright,'rm')
        label(20,856,'同机位原速对照。下方从反面跟拍双脚和箱子，隐去门架、挂布与远景。',18,soft)
        label(1756,856,'亮绿表示本帧发生接触，入箱量按骨架目标估算。',18,soft,'rm')
        page.save(out/f'frame-{tick:03d}.png',compress_level=1)
    assert not src.read(1)
print(total)
