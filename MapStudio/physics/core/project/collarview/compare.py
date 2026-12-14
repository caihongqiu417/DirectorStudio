"""Verify saved EX2 continuity and extract a changed frame separately from the requested focus."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile


def need(ok):
    if not ok:raise ValueError('对照片源、样本、相机或播放记录不一致')


def digest(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def load(path):
    return json.loads(path.read_bytes())


def record(dir,k):
    info=load(dir/(k+'.record.json'))
    path=dir/(k+'.views.json')
    need(info['key']==k and digest(path)==info['viewsHash'])
    for file,item in info['files'].items():
        need(Path(file).name==file and digest(dir/file)==(item if isinstance(item,str) else item['sha']))
    return info,load(path)


def audit(old,current,watch,out,k):
    a,before=record(old,k)
    b,now=record(current,k)
    for field in ('first','last','fps','frame','peak','rim','glove','side','axis'):need(a[field]==b[field])
    need(b['focusFrom']==digest(old/(k+'.record.json')))
    original=a['sources'][1]
    kept=b['sources'][0]
    need(kept==dict(original,arms=dict(original['arms'],file='parent/'+original['arms']['file'])))
    proof=current/(k+'.match.json')
    need(digest(proof)==b['matchHash'])
    matches=load(proof)
    n=a['last']-a['first']+1
    need(len(matches)==2*n==b['oldRightMatches'] and len(before)==len(now)==n*4)
    for i,match in enumerate(matches):
        row=now[2*i]
        need(before[2*i+1]==dict(row,trial=True) and row['trial']==False and
             row['tick']==match['tick']==a['first']+i//2 and row['side']==match['side']==(1,-1)[i%2]
             and len(bytes.fromhex(match['sha']))==32)
    changes=[]
    for t in b['changed']:
        j=4*(t-a['first'])
        front,other,reverse,back=[r['view']for r in now[j:j+4]]
        fields=dict(tick=t,pairs=[front['pairs'],other['pairs']],totalMM=[front['totalMm'],other['totalMm']],
                    frontMM=[front['visibleMm'],other['visibleMm']],reverseMM=[reverse['visibleMm'],back['visibleMm']])
        changes.append(fields)
    example=max(changes,key=lambda r:abs(r['frontMM'][1]-r['frontMM'][0]))['tick']
    for side in ('front','reverse'):
        name=k+'-'+side
        video=current/(name+'.mp4')
        entry,=[r for r in watch['movies']if r['file']==video.name]
        need(entry['fps']==a['fps'] and entry['rate']==1 and entry['ended'] and
            entry['count']==entry['observed']==n and not entry['dropped'] and
            not entry['lateFrames'] and not entry['missedCallbacks'])
        subprocess.run(['ffmpeg','-v','error','-nostdin','-n','-threads','1','-filter_threads','1','-i',video,
             '-vf',f"select=eq(n\\,{example-a['first']}),scale=in_color_matrix=bt709:in_range=tv:out_range=full,format=rgb24",
             '-frames:v','1','-threads','1',out/(name+f'-F{example}.png')],check=True)
        need((out/(name+f'-F{example}.png')).is_file())
    return dict(key=k,focus=a['peak'],sameColumns=2*n,extraFrame=example,changes=changes)


if __name__=='__main__':
    old,current,folder=map(Path,sys.argv[1:])
    watch=load(folder/'report.json')
    need(watch['completed'] and not watch['network'] and not watch['errors'])
    out=Path(tempfile.mkdtemp(prefix='compare-',dir=current))
    print(out)
    checks=[audit(old,current,watch,out,k) for k in ('0','1')]
    with (out/'comparison.json').open('x',encoding='utf8') as f:json.dump(checks,f,allow_nan=False,indent=2)
    print([(d['key'],d['sameColumns'],d['focus'],d['extraFrame']) for d in checks])
