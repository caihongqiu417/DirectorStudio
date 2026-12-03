"""生成原创反射棚 HDR。经纬全景上的长条柔光箱为抛光物件提供有形状的倒影。"""
from pathlib import Path
import numpy as np,struct
root=Path(__file__).resolve().parents[1]
def write_hdr(file,linear):
    h,w,_=linear.shape
    peak=linear.max(axis=2);mant,exponent=np.frexp(peak)
    multiplier=np.divide(mant*256,peak,out=np.zeros_like(peak),where=peak>0)
    rgbe=np.zeros((h,w,4),np.uint8);rgbe[:,:,:3]=(linear*multiplier[:,:,None]).clip(0,255).astype(np.uint8)
    rgbe[:,:,3]=np.where(peak>0,exponent+128,0).astype(np.uint8)
    file.parent.mkdir(parents=True,exist_ok=True)
    with file.open('wb') as f:
        f.write(('#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y %d +X %d\n'%(h,w)).encode())
        for scan in rgbe:
            f.write(bytes((2,2,w>>8,w&255)))
            for channel in scan.T:
                # 混合重复和原文段。高光梯度附近保留原始 RGBE 精度。
                i=0
                while i<w:
                    j=i+1
                    while j<w and channel[j]==channel[i] and j-i<127:j+=1
                    if j-i>=4:f.write(bytes((128+j-i,channel[i])));i=j;continue
                    end=min(w,i+127);j=i+1
                    while j<end:
                        if j+3<w and channel[j]==channel[j+1]==channel[j+2]==channel[j+3]:break
                        j+=1
                    f.write(bytes((j-i,)));f.write(channel[i:j].tobytes());i=j
if __name__=='__main__':
    w,h=2048,1024
    az=((np.arange(w)+.5)/w-.5)*360;el=(.5-(np.arange(h)+.5)/h)*180
    A,E=np.meshgrid(az,el)
    sky=np.full((h,w,3),.016,dtype=np.float32)
    sky+=np.exp(-((E-38)/41)**2)[:,:,None]*np.array([.055,.063,.073])
    def softbox(x,y,dx,dy,edge,color):
        a=(A-x+180)%360-180
        u=np.clip((dx-np.abs(a))/edge,0,1);v=np.clip((dy-np.abs(E-y))/edge,0,1)
        sky[:]+=(u*u*(3-2*u)*v*v*(3-2*v))[:,:,None]*np.asarray(color)
    softbox(-74,24,19,36,5,(7.2,5.6,4.0))
    softbox(96,15,8,38,3,(3.6,4.8,6.3))
    softbox(170,57,43,8,3,(2.9,3.2,3.4))
    softbox(18,-5,18,20,11,(.26,.26,.24))
    write_hdr(root/'Assets/StreamingAssets/Studio/Softboxes.hdr',sky)
