import os, sys, math, json
from pathlib import Path
from functools import lru_cache
from PIL import Image, ImageDraw, ImageFont

folder=Path(sys.argv[1])
data=json.loads((folder/'camera.json').read_text('utf-8'))
w,h=data['width'],data['height']
white,soft,red,green,gold='#f4f8ff','#a7bbce','#ff9b7e','#6bdfca','#ffca80'

@lru_cache(None)
def font(px,strong):
    return ImageFont.truetype(str(Path(os.environ['WINDIR'])/'Fonts'/('msyhbd.ttc' if strong else 'msyh.ttc')),px)

def text(x,y,s,px=18,col=white,b=False,a='lm'):
    draw.text((x,y),s,font=font(px,b),fill=col,anchor=a)

def net(a,b):
    return 100*math.hypot(a[0]-b[0],a[2]-b[2])

def pairLine(x,y,row,label,key,col):
    value=-min(p[key] for p in row['feet'])
    text(x,y,label,18,soft)
    text(x+275,y,f'{max(value,0):.2f} 毫米',20,col if value>0 else green,True,'rm')

def badges(x,y,row):
    hit=row['impulse']>1e-7
    for i,(label,active,col) in enumerate([('推箱',hit,gold),('推门',row['gateHit'],green),('碰布',row['clothHits']>0,'#b6abff'),('涉水',row['wet'],'#69c7fa')]):
        left=x+i*75
        draw.rounded_rectangle((left,y-16,left+64,y+16),6,fill=col if active else '#243645')
        text(left+32,y,label,16,'#12212c' if active else '#a6b5c1',True,'mm')

def lane(x,y,rows,tick):
    px=lambda i:x+round(663*i/len(rows))
    for j,(name,col) in enumerate([('footImpulse',green),('shinImpulse',gold)]):
        top=y+j*12
        draw.rectangle((x,top,x+663,top+7),fill='#324757')
        for i,row in enumerate(rows):
            if any(p[name]>1e-7 for p in row['feet']):
                draw.rectangle((px(i),top,px(i+1)-1,top+7),fill=col)
    draw.line((px(tick+.5),y-5,px(tick+.5),y+24),white,3)

n=0
with (folder/'pair.rgb').open('rb') as raw:
    for k,route in enumerate(data['routes']):
        start=route['pair'][0]['start']
        dx,_,dz=[round(100*(v-ref)) for v,ref in zip(start,data['reference'])]
        for tick in range(route['count']):
            img=Image.new('RGB',(1480,824),'#09121b')
            draw=ImageDraw.Draw(img)
            text(24,37,'浅滩碰撞复核',28,white,True)
            text(251,38,f'走位 {k+1} / {len(data["routes"])}      X {dx:+d}   Z {dz:+d} 厘米',20,soft)
            text(1451,38,f'第 {tick:03d} / {route["count"]-1} 帧      24 帧/秒',20,white,False,'rm')
            for i,shot in enumerate(route['pair']):
                x=20+i*730
                rows=shot['rows']
                r=rows[tick]
                draw.rounded_rectangle((x,72,x+w-1,765),10,fill='#142432')
                text(x+20,100,('原脚跟球' if not i else '复合脚掌与小腿')+f'   {shot["hz"]} Hz',21,white,True)
                text(x+687,100,f'箱子水平位移    {net(r["center"],rows[0]["center"]):.1f} 厘米',18,gold,True,'rm')
                img.paste(Image.frombytes('RGB',(w,h),raw.read(w*h*3)),(x,128))
                badges(x+18,161,r)
                text(x+686,159,f'挡板   {math.degrees(r["gate"]):.1f}°',18,soft,False,'rm')
                text(x+686,190,f'水面起伏   {r["wave"]:.1f} 毫米',17,soft,False,'rm')
                text(x+21,559,'动画与箱体',17,white,True)
                text(x+371,559,'求解器接触冲量',17,white,True)
                pairLine(x+22,604,r,'脚掌进入', 'targetSole',red)
                pairLine(x+22,656,r,'小腿进入', 'targetShin',red)
                for j,(label,key,col) in enumerate([('脚掌','footImpulse',green),('小腿','shinImpulse',gold)]):
                    y=604+52*j
                    text(x+373,y,label,18,col)
                    impulse=sum(p[key] for p in r['feet'])
                    text(x+688,y,f'{impulse:.2f} 牛顿秒',20,col if impulse>0 else soft,True,'rm')
                lane(x+23,710,rows,tick)
            text(23,795,'上下两条色带分别记录脚掌和小腿推箱的时段。进入深度按动画骨点和近似碰撞体估算。',17,soft)
            text(1453,795,'原动作与场景位置保持一致',17,soft,False,'rm')
            img.save(folder/f'frame-{n:03d}.png',compress_level=1)
            n+=1
    assert not raw.read(1)
