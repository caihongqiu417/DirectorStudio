import json, os, sys
from functools import lru_cache
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

folder = Path(sys.argv[1])
meta = json.loads((folder/'camera.json').read_text('utf-8'))
trace = json.loads((folder.parent/'trace.json').read_text('utf-8'))
rows = [r for r in trace if r['side']==meta['side']]
w,h = meta['width'], meta['height']
dw,dh = meta['detail']
assert len(rows)==meta['frames']
side = '右' if meta['side']=='Right' else '左'
slate, muted, white, warm, cool = '#142532','#aac0ce','#eff7ff','#ff9f7c','#6be5cd'

@lru_cache(None)
def font(size,bold):
    name = 'msyhbd.ttc' if bold else 'msyh.ttc'
    return ImageFont.truetype(str(Path(os.environ['WINDIR'])/'Fonts'/name),size)

def text(x,y,s,size=18,color=white,bold=False,anchor='lm'):
    pen.text((x,y),s,font=font(size,bold),fill=color,anchor=anchor)

with (folder/'pair.rgba').open('rb') as raw:
    for i,row in enumerate(rows):
        image=Image.new('RGB',(1536,860),'#09131b')
        pen=ImageDraw.Draw(image)
        text(25,37,'浅滩推箱',31,white,True)
        text(189,39,'同一走位 · 脚掌避让试算',21,muted)
        text(1507,39,f'第 {i:03d} / {len(rows)-1} 帧     {i/24:.2f} 秒     24 帧/秒',20,white,False,'rm')
        for k,name in enumerate(['before','after']):
            x=18+k*758
            pen.rounded_rectangle((x,72,x+w-1,799),8,slate)
            text(x+20,98,'物理求解后的原轨' if not k else '视觉修正预览',21,white,True)
            text(x+w-20,98,side+'脚'+('支撑期' if row['stance'] else '摆动期'),18,muted,False,'rm')
            for width,height,left,top in [(w,h,x,122),(dw,dh,x+18,550)]:
                panel=Image.frombytes('RGBA',(width,height),raw.read(width*height*4))
                image.paste(panel.convert('RGB'),(left,top))
            text(x+20,768,'反面近景 · 仅演员与箱子',16,muted)
            data=row[name]
            dist=row['proxyBefore' if not k else 'proxyAfter']
            for r,(title,v) in enumerate([('脚尖距箱',data['toeBox']),('脚掌距箱',data['soleBox']),
                                          ('小腿距箱',data['shinBox']),('脚跟与刚体偏差',dist)]):
                y=569+r*57
                color=(warm if v<0 else cool) if r<3 else white
                label=(f'{v:+.2f}' if r<3 else f'{v:.2f}')+' 毫米'
                text(x+401,y,title,18,muted)
                text(x+w-18,y,label,20,color,True,'rm')
        text(23,828,'负数表示进入箱体。两版使用同一套物理数据，改动只影响视觉骨架。',18,muted)
        text(1510,828,'小腿仍有相交，保留离线预览',18,warm,True,'rm')
        image.save(folder/f'f-{i:03d}.png',compress_level=1)
    assert not raw.read(1)
