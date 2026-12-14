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

titles={'original':'原走位','guard':'仅横移避让','distance':'优先保留箱移','clearance':'优先减少穿入'}
total=len(data['parts'][0]['rows'])
with (out/'panels.bin').open('rb') as src:
    for tick in range(total):
        page=Image.new('RGB',(1720,798),'#08131f')
        pen=ImageDraw.Draw(page)
        label(20,34,'山道推箱    /    四路同机位试拍',26)
        label(506,34,'原动作与地面   ·   挡板、布、积水和箱子全段重算',19,soft)
        label(1698,34,f'第 {tick:03d} 帧     /     每秒 24 帧',20,bright,'rm')
        for k,part in enumerate(data['parts']):
            rows=part['rows']
            row=rows[tick]
            assert row['tick']==tick
            x=19+424*k
            pen.rounded_rectangle((x,66,x+w,741),10,'#162a39')
            label(x+13,94,titles[part['title']],20,bright if k<2 else teal)
            a,b=row['center'],rows[0]['center']
            travel=100*math.hypot(a[0]-b[0],a[2]-b[2])
            label(x+w-13,94,f'箱移 {travel:.1f} 厘米',18,soft,'rm')
            page.paste(panel(h),(x,120))
            page.paste(panel(ih),(x,444))
            feet=row['feet']
            indicators=[('涉水',row['wet']),('脚掌推箱',any(f['footImpulse']>1e-7 for f in feet)),
                        ('小腿推箱',any(f['shinImpulse']>1e-7 for f in feet)),('箱子沾水',row['boxWet'])]
            for j,(item,active) in enumerate(indicators):
                label(x+[14,92,196,306][j],666,item,18,teal if active else '#8198a7')
            for j,(item,key) in enumerate([('脚掌','targetSole'),('小腿','targetShin')]):
                value=max(max(0,-f[key]) for f in feet)
                label(x+14+202*j,709,item,18,soft)
                label(x+188+202*j,709,f'{value:.2f} 毫米',19,alert if value>1 else bright,'rm')
        label(20,769,'下方反面跟拍双脚和箱子，隐藏门架与远景。亮绿表示本帧发生接触。',18,soft)
        label(1698,769,'入箱量按骨架目标估算。请比较触箱、脱离和最后落点。',18,soft,'rm')
        page.save(out/f'frame-{tick:03d}.png',compress_level=3)
    assert not src.read(1)
print(total)
