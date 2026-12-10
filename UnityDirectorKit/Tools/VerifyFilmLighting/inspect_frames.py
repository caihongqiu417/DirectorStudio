from pathlib import Path
from PIL import Image,ImageDraw,ImageChops
import numpy as np, json,subprocess
import sys
folder = Path(sys.argv[1]).resolve()
def pixels(name):
 return np.asarray(Image.open(folder/(name+'.png')).convert('RGB'),dtype=np.float32)
def diff(a,b):
 d=np.abs(a-b)
 return dict(mae=float(d.mean()),p95=float(np.quantile(d,.95)),p99=float(np.quantile(d,.99)),changedOver8=float(np.mean(d.max(axis=2)>8)))
a,b,c=map(pixels,['raster','spp01','spp32']);noglass=pixels('noGlass32')
report=json.loads((folder/'probe.json').read_text())
assert report['rayShaders'] and report['assetRT'] and report['pipelineRT'] and not report.get('error')
frames=[pixels(f'motion/{i:04d}') for i in range(24)]
assert all(np.ptp(frame)>20 for frame in [a,b,c,noglass,*frames])
arr=np.mean(c,axis=2)
# Report all well-lit low-gradient tiles of the converged image; don't select them by improvement.
tiles=[]
for y in range(8,c.shape[0]-12,12):
 for x in range(8,c.shape[1]-12,12):
  t=arr[y:y+12,x:x+12]
  if t.mean()>32 and t.mean()<225 and np.mean(np.abs(np.diff(t,axis=0)))<6 and np.mean(np.abs(np.diff(t,axis=1)))<6:
   tiles.append((x,y))
def noise(frame):
 lum=frame.mean(axis=2); vals=[]
 for x,y in tiles:
  t=lum[y:y+12,x:x+12];vals.append(np.mean(np.abs((t[1:-1,1:-1]*4-t[:-2,1:-1]-t[2:,1:-1]-t[1:-1,:-2]-t[1:-1,2:])/4)))
 return float(np.median(vals))
metric=dict(rasterVs32=diff(a,c),oneVs32=diff(b,c),glassVsDisabled=diff(c,noglass),startVsReturn=diff(frames[0],pixels('repeat00')),
   movingStartVsQuarter=diff(frames[0],frames[6]),tiles=len(tiles),singleSampleHighFrequency=noise(b),samples32HighFrequency=noise(c),
   motionSubframes=[[x['firstIteration'],x['lastIteration'],x['renderedSubframes']] for x in report['frames'] if x['image'].startswith('motion/')])
(folder/'pixels.json').write_text(json.dumps(metric,indent=2))
panels=[('Raster',a),('Path 1 spp',b),('Path 32 spp',c)]
sheet=Image.new('RGB',(a.shape[1]*3,a.shape[0]+26),(21,22,28));dr=ImageDraw.Draw(sheet)
for i,(label,im) in enumerate(panels):
 sheet.paste(Image.fromarray(im.astype('uint8')),(i*a.shape[1],26));dr.text((i*a.shape[1]+8,7),label,fill='white')
sheet.save(folder/'Compare.jpg',quality=94)
subprocess.run(['ffmpeg','-hide_banner','-loglevel','error','-y','-framerate','24','-i',str(folder/'motion/%04d.png'),'-frames:v','24','-c:v','libx264','-crf','15','-pix_fmt','yuv420p',str(folder/'Motion24.mp4')],check=True)
print(json.dumps({k:v for k,v in metric.items() if k!='motionSubframes'}));assert metric['rasterVs32']['mae']>1 and metric['glassVsDisabled']['changedOver8']>.001
assert metric['startVsReturn']['mae']<2 and metric['movingStartVsQuarter']['mae']>metric['startVsReturn']['mae']+.2
assert len(metric['motionSubframes'])==24 and all(s==[1,8,8] for s in metric['motionSubframes'])
