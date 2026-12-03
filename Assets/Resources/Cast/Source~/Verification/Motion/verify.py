from pathlib import Path
import csv,json
from PIL import Image,ImageDraw,ImageFont
import numpy as np
p=Path(__file__).resolve().parent
def diff(a,b):
    l=np.asarray(Image.open(p/(a+'.png')).convert('RGB')).astype(int);r=np.asarray(Image.open(p/(b+'.png')).convert('RGB')).astype(int)
    d=np.abs(l-r);return {'pixels':int((d!=0).any(axis=2).sum()),'maxChannel8bit':int(d.max())}
with (p/'candidates.tsv').open() as f: rows=list(csv.DictReader(f,delimiter='\t'))
routes=['straight','left','right','stop'];results={}
for n in routes:
    frame=next(r for r in rows if r['route']==n and r['frame']=='23')
    results[n]={'clip':frame['clip'],'sourceFrame24':int(frame['sourceFrame24']),'candidates':int(frame['candidates']),'reverse':diff(n+'-23',n+'-reverse'),'reopen':diff(n+'-23',n+'-reopen')}
assert [r['clip'] for r in results.values()]==['Walking_A','Walking_TurnLeft','Walking_TurnRight','Walking_Stop']
assert diff('manual','manual-matching-off')['pixels']==0
assert all(r[k]['pixels']<16 and r[k]['maxChannel8bit']<=5 for r in results.values() for k in ['reverse','reopen'])
out={'frame':23,'speedMetresPerSecondThroughFrame23':1.35,'resolution':[440,360],'routes':results,'fullBodyManualOverride':diff('manual','manual-matching-off'),'leftVsRight':diff('left-23','right-23')}
(p/'checks.json').write_text(json.dumps(out,indent=2))
font=ImageFont.truetype('C:/Windows/Fonts/msyh.ttc',18);mono=ImageFont.truetype('C:/Windows/Fonts/consola.ttf',14)
sheet=Image.new('RGB',(880,810),(28,34,45))
for i,(n,lbl) in enumerate(zip(routes,['直行','即将左转','即将右转','即将停车'])):
    x=i%2*440;y=i//2*405
    sheet.paste(Image.open(p/(n+'-23.png')),(x,y));d=ImageDraw.Draw(sheet);d.text((x+12,y+363),lbl,font=font,fill=(235,235,238))
    d.text((x+113,y+368),results[n]['clip']+'   source '+str(results[n]['sourceFrame24']),font=mono,fill=(210,221,237))
sheet.save(p/'same-speed.png')

