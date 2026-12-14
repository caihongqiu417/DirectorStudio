import json,sys,os,math
from pathlib import Path
from functools import lru_cache
from PIL import Image,ImageDraw,ImageFont

d=Path(sys.argv[1])
data=json.loads((d/'view.json').read_text('utf8'))
w,h,iw,ih,side=(data[k] for k in ('w','h','iw','ih','side'))
soft,bright,coral='#b1c1d2','#f1f6ff','#ff9d81'
@lru_cache(None)
def font(px):
    return ImageFont.truetype(str(Path(os.environ['WINDIR'])/'Fonts'/'msyh.ttc'),px)

def text(x,y,s,size=18,color=bright,anchor='lm'):
    pen.text((x,y),s,font=font(size),fill=color,anchor=anchor)

with (d/'panels.rgba').open('rb') as raw,(d/'video.rgb').open('wb') as out:
    for i in range(len(data['pair'][0])):
        image=Image.new('RGB',(1380,756),'#0a141e')
        pen=ImageDraw.Draw(image)
        text(21,37,'小腿接触复核',28)
        text(241,37,('右' if side=='Right' else '左')+'腿   /   同一走位与刚体步长',20,soft)
        text(1357,37,f'第 {i:03d} 帧     24 帧/秒',20,bright,'rm')
        for k,rows in enumerate(data['pair']):
            r=rows[i]
            f=next(p for p in r['feet'] if p['side']==side)
            x=18+680*k
            pen.rounded_rectangle((x,72,x+w,696),9,'#172736')
            text(x+14,98,'上一版' if not k else '力矩重分配与快速恢复',20)
            a,b=r['center'],rows[0]['center']
            text(x+w-19,98,f'箱移 {100*math.hypot(a[0]-b[0],a[2]-b[2]):.1f} 厘米',17,soft,'rm')
            for dx,dy,left,top in [(w,h,x,125),(iw,ih,x+15,507)]:
                image.paste(Image.frombytes('RGBA',(dx,dy),raw.read(dx*dy*4)).convert('RGB'),(left,top))
            for j,(name,key) in enumerate([('膝端误差','kneeError'),('踝端误差','ankleError'),('小腿入箱','targetShin'),('刚体入箱','actualShin')]):
                value=f[key] if j<2 else max(0,-f[key])
                text(x+361,526+45*j,name,18,soft)
                text(x+w-15,526+45*j,f'{value:.2f} 毫米',20,coral if value>.001 and j>=2 else bright,'rm')
        text(20,726,'小腿入箱按动画骨点估算，刚体入箱按物理解算后的胶囊测量。',17,soft)
        text(1355,726,'反面近景仅显示演员与箱子',17,soft,'rm')
        out.write(image.tobytes())
    assert not raw.read(1)
