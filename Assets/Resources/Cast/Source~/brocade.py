"""Create original indigo/copper jacquard for the belt and shoulder sash."""
from pathlib import Path
import json
import numpy as np
from PIL import Image,ImageDraw,ImageFilter

folder = Path(__file__).parent / 'HarborPilot'
y, x = np.mgrid[:256, :512]
weave = np.sin(2*np.pi*(x + (y//3)%2)/4) + .68*np.cos(2*np.pi*y/5)
band = np.minimum(y,255-y)
diamonds = np.abs((x % 128)-64) / 42 + np.abs(y-128)/56
gold = ((band>8)&(band<13)) | ((band>20)&(band<23)) | (np.abs(diamonds-1)<.065)
red = (band>35) & (band<40) | ((diamonds<.38)&(diamonds>.26))
cloth = np.ones((256,512,3))*[57,39,48]
cloth[gold]=[173,134,67];cloth[red]=[132,73,54]
cloth += weave[:,:,None]*4
Image.fromarray(np.clip(cloth,0,255).astype('uint8')).save(folder/'Pilot_Brocade_Base.png')
h = weave*.12 + gold*.35 + red*.18
dy, dx = np.gradient(h);n=np.dstack((-dx,-dy,np.ones_like(h)));n/=np.linalg.norm(n,axis=2)[:,:,None]
Image.fromarray(((n*.5+.5)*255).astype('uint8')).save(folder/'Pilot_Brocade_Normal.png')
source=folder/'surfaces.json';m=json.loads(source.read_text());belt=next(v for v in m['materials'] if v['name']=='Pilot_Brocade')
belt.update(doubleSided=True,normal='Pilot_Brocade_Normal.png',normalStrength=.32)
for name,colors,repeat in [('Pilot_WovenJade',[32,61,65],2),('Pilot_TealMantle',[27,53,59],1)]:
    layer=next(v for v in m['materials'] if v['name']==name)
    weave2=1.25*np.sin(x*2*np.pi/5)+2.2*np.sin((y-.8*np.sin(x*2*np.pi/128))*2*np.pi/5)
    lattice=np.cos((x*repeat-y)*np.pi/32)*np.cos((x*repeat+y)*np.pi/32)
    fabric=np.ones((256,512,3))*colors+(weave2+3.3*lattice)[:,:,None]
    Image.fromarray(np.clip(fabric,0,255).astype('uint8')).save(folder/(name+'_Base.png'))
    layer.update(doubleSided=True,normal='Pilot_Brocade_Normal.png',normalStrength=.47)
# Distribute short beard hairs through an anatomical mask rasterized on the original face UV.
v=np.load(folder.parent/'pilot_anatomy.npz');p=v['vertices'];uv=v['uv'].copy();uv[:,1]=1-uv[:,1]
skin=Image.open(folder/'Pilot_Skin_Base.png').convert('RGB');w,ht=skin.size
a=p[:,0];b=p[:,1];z=p[:,2]-v['eye'][2];side=np.abs(a)
sig=lambda a:np.clip(a,0,1)
cheek=sig((-.037+(.043*(side/.085)**1.8)-z)/.014)*sig((z+.169)/.023)*sig((-.022-b)/.033)
lip=sig((.024-side)/.008)*sig((-.040-z)/.009)*sig((z+.076)/.01)*sig((-.112-b)/.009)
no_lip=1-sig((.037-side)/.009)*sig((-.059-z)/.004)*sig((z+.084)/.004)
mask=np.maximum(cheek*.93,lip)*no_lip;faceMask=Image.new('L',(w,ht));pen=ImageDraw.Draw(faceMask)
for q,u in zip(v['faces'],v['fuv']):
    amount=float(mask[q].mean())
    if amount>.005:pen.polygon([tuple(x) for x in (uv[u]*[w,ht]).astype(int)],fill=round(255*amount))
masks=np.asarray(faceMask.filter(ImageFilter.GaussianBlur(2)),dtype=float)/255
rng=np.random.default_rng(220817);pores=rng.random((ht,w));grain=rng.random((ht,w))
stubble=(pores>.84)*rng.uniform(8,55,(ht,w));addition=(5+stubble+3*grain)*masks
rgb=np.asarray(skin,dtype=float)-addition[:,:,None]*[1,.87,.73]
Image.fromarray(np.clip(rgb,0,255).astype('uint8')).save(folder/'Pilot_Skin_Base.png')
grey=np.asarray(skin.convert('L'),dtype=float)
high=grey-np.asarray(skin.convert('L').filter(ImageFilter.GaussianBlur(2)),dtype=float)
dy,dx=np.gradient(np.clip(high*.024,-.40,.40)-stubble*masks*.004);norm=np.dstack((-dx,-dy,np.ones_like(dx)))
norm/=np.linalg.norm(norm,axis=2)[:,:,None]
Image.fromarray(((norm*.5+.5)*255).astype('uint8')).save(folder/'Pilot_Skin_Normal.png')
layer=next(v for v in m['materials'] if v['name']=='Pilot_Skin')
layer.update(normal='Pilot_Skin_Normal.png',normalStrength=.45,roughness=.67)
source.write_text(json.dumps(m))
