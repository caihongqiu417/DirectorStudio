"""Independent check of the archive baseline, camera response, and movie frames."""
import json
import subprocess
import sys
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFont

out=Path(sys.argv[1])
read=lambda path:json.loads(path.read_text(encoding='utf8'))
report=read(out/'sightline-comparison.json')
prior=Path(report['original'])
route=read(out/'path-comparison.json')
img=lambda d,name:np.asarray(Image.open(d/name).convert('RGB'))
def coverage(folder,stem):
    before=img(folder,stem+'-before.png')/255
    first=img(folder,stem+'-before-mask.png')
    second=img(folder,stem+'-after-mask.png')
    y=np.where(before<=.04045,before/12.92,((before+.055)/1.055)**2.4) @ [.2126,.7152,.0722]
    distant=(first[:,:,0]==0)&(first[:,:,1]==255)&(y>=.72)
    return distant,distant&(second[:,:,1]==0)

diffs=[]
for camera in range(3):
    stem='gallery-'+str(camera)+'-before'
    for ext in ['.png','-mask.png']:
        a,b=img(prior,stem+ext),img(out,stem+ext)
        diffs.append({'camera':camera,'plane':ext,'differentPixels':int(np.any(a!=b,axis=2).sum())})
for key in ['expectedHidden','expectedSubject']:
    assert all(s[key]==s[key.replace('expected','measured')] for s in route['sampled'])
assert not any(item['differentPixels'] for item in diffs),'原版像素或选区不匹配'
segments=[]
for name in ['previous-to-revised.mp4','unlit-to-revised.mp4']:
    probe=subprocess.check_output(['ffprobe','-v','error','-show_entries','stream=width,height,avg_frame_rate,nb_frames,duration','-of','json',str(out/name)])
    segments.append({'file':name,**json.loads(probe)['streams'][0]})
    assert segments[-1]['nb_frames']==str(len(route['shots']))
    subprocess.run(['ffmpeg','-loglevel','error','-y','-i',str(out/name),'-vf','fps=2,scale=600:-1,tile=2x3',
                    '-frames:v','1',str(out/(name.removesuffix('.mp4')+'-frames.jpg'))],check=True)
results={}
for key,rows in route['measurements'].items():
    if not rows:continue
    results[key]={prop:max(rows,key=lambda r:r[prop] or 0) for prop in ['subjectCoveredFraction','brightCoveredFraction']}
    results[key]['framesWithAnyBrightCoverage']=sum(r['brightCovered']>0 for r in rows)
    results[key]['framesWithAnySubjectCoverage']=sum(r['covered']>0 for r in rows)
data={'unchangedBaseline':diffs,'previousSampledFramesReproduced':len(route['sampled']),'path':results,'movies':segments}
(out/'verification.json').write_text(json.dumps(data,ensure_ascii=False,indent=2),encoding='utf-8')

font=ImageFont.truetype('C:/Windows/Fonts/msyh.ttc',24)
title=ImageFont.truetype('C:/Windows/Fonts/msyhbd.ttc',38)
small=ImageFont.truetype('C:/Windows/Fonts/msyh.ttc',20)
sheet=Image.new('RGB',(1536,954),'#232724');draw=ImageDraw.Draw(sheet)
draw.text((26,19),'石廊 · 同一笔局部布光复拍',font=title,fill='#f3efe8')
draw.text((28,81),'原版三机位颜色、对象和远景掩模逐像素一致。两列使用同一台相机。',font=small,fill='#c4c8bf')
panels=[(prior,'gallery-1-after.png','上一轮 · 走近石像'),(out,'gallery-1-after.png','本轮 · 走近石像')]
for i,(folder,name,label) in enumerate(panels):
    far,covered=coverage(folder,'gallery-1')
    image=Image.open(folder/name).convert('RGB')
    x=26+756*i;y=134
    draw.text((x,y),label,font=font,fill='#ebdec8')
    image.thumbnail((726,563));sheet.paste(image,(x,y+42))
    draw.text((x,y+620),f'近物挡住亮背景 {covered.sum():,} / {far.sum():,} 像素',font=font,fill='#efede7')
for i,key in enumerate(['previous','gallery-lit']):
    worst=results[key]['brightCoveredFraction'];count=results[key]['framesWithAnyBrightCoverage']
    x=26+756*i
    draw.text((x,827),f'72 帧轨迹中，{count} 帧出现亮背景遮挡。',font=small,fill='#c4c8bf')
    if worst['brightCovered']:
        draw.text((x,867),f'最大比例在第 {worst["frame"]} 帧（{worst["seconds"]:.2f} 秒），{100*worst["brightCoveredFraction"]:.1f}%。',font=small,fill='#c4c8bf')
sheet.save(out/'sightlines.jpg',quality=94)
print(out/'verification.json')
