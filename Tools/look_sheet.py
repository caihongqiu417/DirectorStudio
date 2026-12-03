"""给打包客户端输出的逐镜 PNG 添加相同的图注。"""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

root=Path(__file__).resolve().parents[1]/'Evidence'/'Looks'
font_file=Path('C:/Windows/Fonts/msyh.ttc')
title=ImageFont.truetype(str(font_file),24)
label=ImageFont.truetype(str(font_file),18)
small=ImageFont.truetype(str(font_file),13)
w,h=384,216
x0,y0,sp=130,81,8
out=Image.new('RGB',(x0+3*(w+sp)+10,y0+3*(h+sp)+29),(19,24,28))
draw=ImageDraw.Draw(out)
draw.text((18,10),'海港来信  /  三镜风格对照',fill='#f3f1e9',font=title)
for i,shot in enumerate(['岸边的两人','领航员开口','绘师回望']):
    draw.text((x0+i*(w+sp),51),shot,fill='#cfdad8',font=label)
for r,(prefix,lines) in enumerate([('全片青灰',['全片','海雾青灰']),('仅第二镜暖',['只改第二镜','落日琥珀']),('全片琥珀',['全片','落日琥珀'])]):
    y=y0+r*(h+sp)
    draw.text((16,y+78),lines[0],fill='#eae6dd',font=label)
    draw.text((16,y+107),lines[1],fill='#d5b891',font=label)
    for i,frame in enumerate([0,64,95]):
        path=root/(prefix+'-'+str(frame)+'.png')
        with Image.open(path) as film:out.paste(film,(x0+i*(w+sp),y))
draw.text((x0,out.height-27),'Windows 独立客户端出图    384 × 216 / 镜    6 采样 / 像素    5 次反弹    OIDN 去噪',fill='#acb6b4',font=small)
out.save(root/'三镜风格实测.png')
