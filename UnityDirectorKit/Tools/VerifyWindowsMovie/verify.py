"""Generate oriented RGB sequences, drive the real Windows Player, decode and check every H.264 frame."""
import argparse, hashlib, json, math, shutil, subprocess,sys
from pathlib import Path
from PIL import Image,ImageDraw,ImageChops,ImageStat
here=Path(__file__).resolve().parent
root=here.parents[1]
p=argparse.ArgumentParser(description=__doc__);p.add_argument('--workspace',required=True,type=Path);p.add_argument('--unity',type=Path);p.add_argument('--film',type=Path,required=True);p.add_argument('--phase',choices=['all','prepare','run','read'],default='all');a=p.parse_args()
b=a.workspace.resolve();ev=b/'evidence';ev.mkdir(exist_ok=True,parents=True);app=b/'app/Director.exe'

def prepare():
    for height in [540,1080,2160]:
        width=height*16//9;folder=ev/str(height);folder.mkdir(exist_ok=True)
        for i in range(12):
            img=Image.new('RGB',(width,height));draw=ImageDraw.Draw(img)
            for x,y,color in [(0,0,(235,25,30)),(1,0,(25,210,60)),(0,1,(22,40,234)),(1,1,(238,199,21))]:
                draw.rectangle([x*width//2,y*height//2,(x+1)*width//2-1,(y+1)*height//2-1],fill=color)
            dx=width//16;draw.rectangle([dx*(i+1),height*45//100,dx*(i+2)-1,height*55//100],fill=(242,241,238))
            ext='jpg' if height==1080 else 'png';img.save(folder/f'{i:05}.{ext}',quality=92)
    film=ev/'film';film.mkdir(exist_ok=True)
    for f in sorted(a.film.glob('*.jpg')):shutil.copy2(f,film/f.name)
    assert len(list(film.glob('*.jpg')))>5
    for name,numbers in [('bad-size',[('540','00000',0),('2160','00001',1)]),('missing-frame',[('540','00000',0),('540','00002',2)])]:
        d=ev/name;d.mkdir(exist_ok=True)
        for size,frame,i in numbers:shutil.copy2(ev/size/(frame+'.png'),d/f'{i:05}.png')

def sourcehash():
    return {str(f.relative_to(ev)):hashlib.sha256(f.read_bytes()).hexdigest() for k in ('540','1080','2160','film','bad-size','missing-frame') for f in sorted((ev/k).glob('*')) if f.is_file()}

def run():
    before=sourcehash()
    subprocess.run([app,'-batchmode','-nographics','-movie-evidence',ev,'-logFile',b/'player.log'],check=True,timeout=300)
    assert before==sourcehash(),'Source frames were modified'
    assert (ev/'player.txt').is_file()

def read():
    rows=[]
    for name in ['540','1080','2160','film']:
        movie=ev/(name+'.mp4');seq=sorted((ev/name).glob('*'))
        probe=json.loads(subprocess.check_output(['ffprobe','-v','error','-show_streams','-show_frames','-show_format','-print_format','json',movie],encoding='utf8'))
        streams=probe['streams'];assert len(streams)==1 and streams[0]['codec_name']=='h264';stream=streams[0];frames=probe['frames'];assert len(frames)==len(seq)
        times=[float(f['best_effort_timestamp_time']) for f in frames];assert max(abs(t-i/24) for i,t in enumerate(times))<.00002
        assert abs(float(probe['format']['duration'])-len(frames)/24)<.002
        w,h=stream['width'],stream['height'];assert (w,h)==Image.open(seq[0]).size
        dec=subprocess.Popen(['ffmpeg','-v','error','-i',movie,'-f','rawvideo','-pix_fmt','rgb24','pipe:1'],stdout=subprocess.PIPE)
        means=[];mse=0;worst=0;worst_corner=0
        for i,image in enumerate(seq):
            buf=dec.stdout.read(w*h*3);assert len(buf)==w*h*3
            img=Image.frombytes('RGB',(w,h),buf);src=Image.open(image).convert('RGB')
            stat=ImageStat.Stat(ImageChops.difference(img,src));means.append(stat.mean);mse+=sum(x*x for x in stat.rms)/3
            if name!='film':
                for px,py in [(w//4,h//4),(3*w//4,h//4),(w//4,3*h//4),(3*w//4,3*h//4),((i+1)*(w//16)+w//32,h//2)]:
                    err=max(abs(a-b) for a,b in zip(img.getpixel((px,py)),src.getpixel((px,py))));worst_corner=max(worst_corner,err)
                assert worst_corner<9,(name,worst_corner)
        assert dec.wait()==0
        psnr=10*math.log10(255**2/(mse/len(seq)));assert psnr>25,(name,psnr)
        rows.append(dict(source=name,width=w,height=h,frames=len(frames),fps=stream['avg_frame_rate'],first=times[0],last=times[-1],duration=float(probe['format']['duration']),maxAbsTimestampError=max(abs(t-i/24) for i,t in enumerate(times)),meanRGB8Error=[sum(k)/len(means) for k in zip(*means)],worstColorMarkerError=(None if name=='film' else worst_corner),PSNR=psnr,range=stream.get('color_range'),matrix=stream.get('color_space'),profile=stream['profile'],encoderTag=stream.get('tags',{}).get('encoder'),size=movie.stat().st_size))
    (ev/'comparison.json').write_text(json.dumps({'sequences':rows,'normalPlayer':(ev/'player.txt').read_text(),'originalFramesPreserved':True,'systemEncoder':'Windows Media Foundation Sink Writer H.264'},ensure_ascii=False,indent=2),encoding='utf8')
    print(json.dumps(rows,indent=2),flush=True)
if a.phase in ['all','prepare']:prepare()
if a.phase=='all':
    host=b/'host';(host/'Assets').mkdir(exist_ok=True,parents=True);shutil.copy2(here/'MovieProbe.cs.txt',host/'Assets/MovieProbe.cs');subprocess.run([sys.executable,root/'Tools/build_client.py','--unity',a.unity,'--host',host,'--out',app],check=True)
if a.phase in ['all','run']:run()
if a.phase in ['all','read']:read()
