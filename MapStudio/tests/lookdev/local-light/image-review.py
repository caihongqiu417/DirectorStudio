"""Measure visible object, rest of frame, distant highlights and new fixture occlusion.

Transfer to display-linear RGB before Rec.709 luminance. Object IDs are the
frontmost rendered triangles at each shot, not rectangular bounds on screen.
Only corresponding visible pixels contribute to the object's gain.
"""
from pathlib import Path
import json
import subprocess
import sys
import numpy as np
from PIL import Image, ImageDraw, ImageFont

root = Path(sys.argv[1])
def image(stem):
    return np.asarray(Image.open(root / (stem + '.png')).convert('RGB'))

def linear(rgb):
    c = rgb.astype(float) / 255
    return np.where(c <= .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4)

rows = []
for path in sorted(root.glob('*-before-mask.png')):
    stem = path.name.removesuffix('-before-mask.png')
    a, b = image(stem + '-before'), image(stem + '-after')
    first, second = image(stem + '-before-mask'), image(stem + '-after-mask')
    selected = first[:, :, 0] == 255
    both = selected & (second[:, :, 0] == 255)
    outside = ~selected
    rgb0, rgb1 = linear(a), linear(b)
    y0, y1 = rgb0 @ [0.2126, 0.7152, 0.0722], rgb1 @ [0.2126, 0.7152, 0.0722]
    high = (first[:, :, 1] == 255) & (y0 >= .72) & outside
    high_remains = high & (second[:, :, 1] == 255)
    d = y1 - y0
    ev = float(np.log2(y1[both].mean() / max(1e-8, y0[both].mean()))) if both.any() else None
    rows.append({'shot':stem, 'targetPixels':int(selected.sum()), 'commonVisible':int(both.sum()),
                 'pixelsHiddenByFixture':int((selected & ~both).sum()), 'targetEV':ev,
                 'targetRedMinusBlueChange':float(((rgb1-rgb0)[:, :, 0]-(rgb1-rgb0)[:, :, 2])[both].mean()) if both.any() else None,
                 'outsidePixels':int(outside.sum()), 'outsideMAE':float(abs(d[outside]).mean()),
                 'outsideChangedOver01':float((abs(d[outside])>.01).mean()),
                 'brightSkyOrBeyond8mPixels':int(high.sum()),
                 'brightMaxChange':float(abs(d[high]).max()) if high.any() else None,
                 'brightCoveredByNearGeometry':int((high & ~high_remains).sum()),
                 'uncoveredBrightMaxChange':float(abs(d[high_remains]).max()) if high_remains.any() else None,
                 'brightNewChannelClips':int(((b.max(2)>=254)&(a.max(2)<254)&high).sum())})
(root/'pixel-report.json').write_text(json.dumps(rows,ensure_ascii=False,indent=2),encoding='utf-8')
for row in rows:
    print(row['shot'], row['targetEV'], row['outsideMAE'], row['brightMaxChange'], row['pixelsHiddenByFixture'])
if '--pixels-only' in sys.argv[2:]:
    sys.exit(0)

font = ImageFont.truetype('C:/Windows/Fonts/msyh.ttc', 25)
title = ImageFont.truetype('C:/Windows/Fonts/msyhbd.ttc', 36)
small = ImageFont.truetype('C:/Windows/Fonts/msyh.ttc', 19)
panels = [('01-blank','空白工程'), ('02-gallery','搭建完毕 · 尚未布灯'), ('03-painted','在视口画出受光面'),
          ('gallery-0-before','展廊原版'), ('gallery-0-after','同机位的布光候选'), ('gallery-1-after','走近石像'),
          ('dock-0-before','旧工程 · 收发台'), ('dock-0-after','同机位的布光候选'), ('10-dock-reopened','保存后重新打开')]
sheet=Image.new('RGB',(1864,1488),'#202423')
draw=ImageDraw.Draw(sheet)
draw.text((26,18),'局部布光实机复测',font=title,fill='#f5f1e8')
draw.text((27,75),'同机位原版与候选取自造境的 Three.js 视口。每盏灯均保存为工程对象。',font=small,fill='#bfcabf')
for i,(name,label) in enumerate(panels):
    x=26+(i%3)*613;y=124+(i//3)*451
    tile=Image.open(root/(name+'.png')).convert('RGB')
    tile.thumbnail((586,387),Image.Resampling.LANCZOS)
    draw.rectangle((x,y,x+585,y+386), fill='#141917')
    sheet.paste(tile,(x+(586-tile.width)//2,y+(387-tile.height)//2))
    draw.text((x,y+396),label,font=font,fill='#e3d5bf')
sheet.save(root/'process.jpg',quality=95)

media=[]
for path in sorted(root.glob('*-edit.mp4')):
    data=json.loads(subprocess.check_output(['ffprobe','-v','error','-show_streams','-show_format','-of','json',str(path)]))
    stream=data['streams'][0]
    source=json.loads((root/(path.stem+'-time.json')).read_text())
    media.append({'file':path.name,'size':[stream['width'],stream['height']],'rate':stream['avg_frame_rate'],
                  'frames':int(stream['nb_frames']),'durationSeconds':float(data['format']['duration']),
                  'captureSeconds':source['duration'],'sourceFrames':len(source['frames']),'sourceHz':source['sourceHz']})
    # Sample throughout BOTH original-speed captures including long held frames.
    subprocess.run(['ffmpeg','-hide_banner','-loglevel','error','-y','-i',str(path),'-vf',
                    'fps=10/'+str(max(1,int(source['duration'])))+',scale=346:-1,tile=5x2','-frames:v','1',str(root/(path.stem+'-review.jpg'))], check=True)
(root/'media-report.json').write_text(json.dumps(media,indent=2),encoding='utf-8')
