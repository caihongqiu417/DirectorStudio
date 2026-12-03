from pathlib import Path
import numpy as np, json
from PIL import Image, ImageDraw
d=Path(__file__).parent
def load(name):
 return np.asarray(Image.open(d/name).convert('RGB')).astype(np.int16)
delta=[]; counts=[]; boxes=[]
for i in range(13):
 v=load(f'optics{i:02}.png')-load(f'plain{i:02}.png')
 delta.append(v)
 y,x=np.where(np.abs(v).max(2)>3)
 counts.append(int(len(x)));boxes.append([int(x.min()),int(y.min()),int(x.max()),int(y.max())])
x0=min(r[0] for r in boxes);y0=min(r[1] for r in boxes);x1=max(r[2] for r in boxes)+1;y1=max(r[3] for r in boxes)+1
res=np.stack(delta)[:,y0:y1,x0:x1,:].astype(float)
skin=load('skin-detail.png')-load('skin-flat.png')
out=dict(renderer='Windows Player, D3D11, raster 600x400, same lights and camera',yawDegrees=list(np.arange(-9.,10.,1.5)),eyeChangeOver3of255=counts,eyeAABBs=boxes,eyeTemporalComparisonROI=[x0,y0,x1,y1],eyeResidualSuccessiveMean8bit=np.abs(np.diff(res,axis=0)).mean((1,2,3)).round(3).tolist(),skinChangeOver3of255=int((abs(skin).max(2)>3).sum()),skinMeanAbsolute8bit=float(abs(skin).mean()),note='Temporal difference includes eye movement through the fixed pixel ROI. This measures output over this motion, not a flicker-free guarantee.')
(d/'measurements.json').write_text(json.dumps(out,indent=2),encoding='utf8')
canvas=Image.new('RGB',(660,252),'#1c2127');draw=ImageDraw.Draw(canvas)
for r,p in enumerate(['plain','optics']):
 for c,f in enumerate([0,6,12]):
  im=Image.open(d/f'{p}{f:02}.png').crop((185,137,418,192)).resize((214,64),Image.Resampling.LANCZOS)
  canvas.paste(im,(c*220,r*116+34));draw.text((c*220+4,r*116+10),p+'  yaw '+str(-9+f*1.5)+' deg',fill='white')
canvas.save(d/'eye-comparison.png')
print(counts[6],out['skinChangeOver3of255'],out['eyeResidualSuccessiveMean8bit'])
