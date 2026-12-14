"""Make contact sheets and compare the actual decoded pixels in paired views."""
import os
os.environ.update(OPENBLAS_NUM_THREADS='1',OMP_NUM_THREADS='1')
from PIL import Image,ImageDraw,ImageFont
from hashlib import sha256
from pathlib import Path
from tempfile import mkdtemp
import json,subprocess,sys
import numpy as np


def sheet(folder,report,key,out):
    movie=report['movies'][key]
    f=folder/(key+'.mp4')
    if sha256(f.read_bytes()).hexdigest()!=movie['sha256']:
        raise ValueError('影片已改变')
    rec=report['sources'][int(key.split('-')[0])]['metrics']
    n=rec['frames']
    a,b,t=rec['supportStart'],rec['supportEnd'],rec['peakTick']
    times=sorted({0,max(0,a-1),a,min(t,a+6),t-3,t,min(n-1,t+4),b,
                  min(n-1,b+6),rec['responseEnd'],n-1})
    stats=[]
    view=Image.new('RGB',(1220,len(times)*169),'#0b1520')
    pen=ImageDraw.Draw(view)
    font=ImageFont.truetype(str(Path(os.environ['WINDIR'])/'Fonts/msyh.ttc'),18)
    width,height=movie['stream']['width'],movie['stream']['height']
    reader=subprocess.Popen(['ffmpeg','-v','error','-nostdin','-filter_threads','1','-threads','1',
        '-hwaccel','none','-i',f,'-f','rawvideo','-pix_fmt','rgb24','-threads','1','pipe:1'],stdout=subprocess.PIPE)
    def delta(left,right):
        d=np.abs(np.asarray(left,dtype=np.int16)-np.asarray(right,dtype=np.int16))
        return int(np.count_nonzero(d.max(axis=2)>=30))
    for i in range(n):
        data=reader.stdout.read(width*height*3)
        if len(data)!=width*height*3:
            raise ValueError('视频帧不完整')
        image=Image.frombytes('RGB',(width,height),data)
        wide=[image.crop((x,100,x+792,498)) for x in (20,828)]
        shoulder=[image.crop((x,548,x+388,834)) for x in (20,424)]
        stats.append(dict(tick=i,full=delta(*wide),shoulder=delta(*shoulder)))
        if i in times:
            y=169*times.index(i)
            pen.text((5,y+80),f'F{i:03}',font=font,fill='#64dbc0',anchor='lm')
            for x,w,src in [(66,316,wide[1]),(388,212,shoulder[0]),(604,212,shoulder[1]),
                            (822,292,image.crop((828,548,1358,834))),(1118,98,image.crop((1374,548,1620,834)))]:
                view.paste(src.resize((w,158),Image.Resampling.LANCZOS),(x,y+4))
    if reader.stdout.read(1) or reader.wait():
        raise ValueError('帧数或解码不符')
    view.save(out/(key+'.jpg'),quality=91,subsampling=0)
    return dict(movie=movie['sha256'],frames=stats,observed=times)


if __name__=='__main__':
    folder=Path(sys.argv[1])
    report=json.loads((folder/'film.json').read_bytes())
    out=Path(mkdtemp(prefix='seen-',dir=folder))
    print(out,flush=True)
    seen={key:sheet(folder,report,key,out) for key in report['movies']}
    (out/'observed.json').write_text(json.dumps(seen),encoding='utf8')
