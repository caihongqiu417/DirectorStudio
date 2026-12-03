"""Original silk/brocade scans approximations for the archive keeper's wardrobe and brow coverage."""
from pathlib import Path
import json
import numpy as np
from PIL import Image,ImageFilter
folder=Path(__file__).parent/'HarborScholar'
meta=folder/'surfaces.json';model=json.loads(meta.read_text())
def layer(name):return next(m for m in model['materials'] if m['name']==name)
y,x=np.mgrid[:256,:512];edge=np.minimum(y,255-y);weft=np.sin(2*np.pi*(x+(y//3)%2)/4)+.66*np.cos(2*np.pi*y/5)
tile=np.abs((x%128)-64)/43+np.abs((y%128)-64)/33
lines=np.cos((x+y)*np.pi/32)*np.cos((x-y)*np.pi/32)
for name,base in [('Scholar_Brocade',[123,60,44]),('Scholar_WovenJade',[65,41,57]),('Scholar_TealMantle',[166,145,115])]:
    color=np.ones((256,512,3))*base
    if name.endswith('Brocade'):
        border=((edge>8)&(edge<13))|((edge>21)&(edge<24))|(abs(tile-1)<.055)
        color[border]=[187,153,85];color[abs(tile-.33)<.05]=[101,118,106]
    else:
        pattern=np.clip((lines-.88)*18,0,1)*1.8
        color+=pattern[:,:,None]*[2,1.2,.8]
    color+=(weft*3.4+lines*2.5)[:,:,None]
    Image.fromarray(np.clip(color,0,255).astype('uint8')).save(folder/(name+'_Base.png'))
    layer(name).update(doubleSided=True,normal='Scholar_Weave_Normal.png',normalStrength=.30)
dy,dx=np.gradient(weft*.12+lines*.12);n=np.dstack((-dx,-dy,np.ones_like(dx)));n/=np.linalg.norm(n,axis=2)[:,:,None]
Image.fromarray(((n*.5+.5)*255).astype('uint8')).save(folder/'Scholar_Weave_Normal.png')
for name,col in [('Scholar_BurnishedBrass',(170,122,66)),('Scholar_GreenJade',(39,103,87))]:
    Image.new('RGB',(8,8),col).save(folder/(name+'_Base.png'))
# Tint the source sleeve weave to the same warm palette as the skirt and binding.
sleeve=folder/'Scholar_IndigoWool_Base.png';cloth=np.asarray(Image.open(sleeve).convert('RGB'),dtype=float)
lum=cloth@np.array([.30,.59,.11]);cloth=np.array([44,37,43])+lum[:,:,None]*[.41,.25,.22]
Image.fromarray(np.clip(cloth,0,255).astype('uint8')).save(sleeve)
# Blend edge texels towards the base skin colour so small brow hairs retain their soft coverage in cutout raster and tracing passes.
brow=folder/'Scholar_Brows_Base.png';a=np.array(Image.open(brow).convert('RGBA'),dtype=float)
coverage=a[...,3:]/255; a[...,:3]=a[...,:3]*coverage**.75+np.array([214,165,138])*(1-coverage**.75)
Image.fromarray(a.astype('uint8'),'RGBA').save(brow)
skin=Image.open(folder/'Scholar_Skin_Base.png').convert('L')
grey=np.asarray(skin,dtype=float);high=grey-np.asarray(skin.filter(ImageFilter.GaussianBlur(2)),dtype=float)
dy,dx=np.gradient(np.clip(high*.026,-.38,.38));n=np.dstack((-dx,-dy,np.ones_like(dx)));n/=np.linalg.norm(n,axis=2)[:,:,None]
Image.fromarray(((n*.5+.5)*255).astype('uint8')).save(folder/'Scholar_Skin_Normal.png')
layer('Scholar_Skin').update(normal='Scholar_Skin_Normal.png',normalStrength=.38)
meta.write_text(json.dumps(model))

