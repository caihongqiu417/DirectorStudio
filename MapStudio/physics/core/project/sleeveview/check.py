"""Decode each written frame without a player. Verify counts, geometry records and matching stills."""
from pathlib import Path
import argparse
import os
import subprocess
import tempfile

for k in ('OMP_NUM_THREADS','MKL_NUM_THREADS','OPENBLAS_NUM_THREADS'):
    os.environ[k]='1'
from PIL import Image
from film import W,H,read,save,sha,need,np


def review(folder,record,out):
    info=read(record)
    frames=info['last']+1-info['first']
    ticks=[info['first'],info['frame'],info['peak'],info['last']]
    view=folder/(info['key']+'.views.json')
    need(sha(view)==info['viewsHash'],'Changed review')
    rows=read(view)
    need(len(rows)==frames*4,'Incomplete geometry evidence')
    checked=[]
    for side,label in enumerate(('front','reverse')):
        name=info['key']+'-'+label
        movie=folder/(name+'.mp4')
        still=folder/(name+'-F'+str(info['peak'])+'.png')
        need(sha(movie)==info['files'][movie.name]['sha'] and sha(still)==info['files'][still.name],'Changed movie')
        raw=subprocess.check_output(['ffmpeg','-loglevel','error','-xerror','-nostdin','-threads','1','-filter_threads','1',
            '-i',movie,'-vf','scale=in_color_matrix=bt709:in_range=tv:out_range=full,format=rgb24','-fps_mode','passthrough',
            '-threads','1','-f','rawvideo','-'])
        size=W*H*3
        need(len(raw)==size*frames,'Wrong decoded duration')
        sheet=Image.new('RGB',(W,H))
        prior=None
        for i in range(frames):
            tick=info['first']+i
            image=Image.frombytes('RGB',(W,H),raw[size*i:size*(i+1)])
            need(image.tobytes()!=prior,'Duplicate decoded screen')
            prior=image.tobytes()
            if tick==info['peak']:
                with Image.open(still) as ref:
                    err=float(np.abs(np.asarray(ref,dtype='i2')-np.asarray(image,dtype='i2')).mean())
                need(err<6.,'Wrong peak still')
            if tick in ticks:
                j=ticks.index(tick)
                sheet.paste(image.resize((W//2,H//2),Image.Resampling.LANCZOS),(W//2*(j%2),H//2*(j//2)))
            for trial in range(2):
                r=rows[i*4+2*side+trial]
                need((r['tick'],r['side'],int(r['trial']))==(tick,1-2*side,trial),'Out of order')
                a=r['view']
                need(a['uncovered']==0 and 0<=a['visible']<=a['n'] and
                     0<=a['visibleMm']<=a['totalMm']+1e-6 and a['pairs']==info['counts'][i][trial],
                     'Invalid intersection samples')
        sheet.save(out/(name+'.jpg'),quality=92)
        probes=sum(r['view']['n'] for r in rows if r['side']==1-2*side)
        result=dict(name=name,frames=frames,fps=info['fps'],duration=frames/info['fps'],ticks=ticks,
                    peakRgbMeanError=round(err,3),probes=probes)
        checked.append(result)
        print(result,flush=True)
    return checked


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('folder',type=Path)
    a=parser.parse_args()
    out=Path(tempfile.mkdtemp(dir=a.folder,prefix='review-'))
    print(out,flush=True)
    checks=[]
    for record in sorted(a.folder.glob('*.record.json')):
        checks.extend(review(a.folder,record,out))
    need(len(checks)>0,'No movies')
    save(out/'readback.json',checks)
