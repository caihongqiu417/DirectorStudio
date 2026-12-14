"""Matched orthographic close-ups, rendered from the two arm and hand readbacks."""
import argparse
from collections import Counter
from functools import lru_cache
import gzip
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
from PIL import Image, ImageDraw, ImageFont

here=Path(__file__).resolve().parent
sys.path.insert(0,str(here.parent/'exchangecheck'))
from scan import DOTNET,read,save,sha,need,sample,layout,vec,np

W,H=1344,832
SW,TOP,BOTTOM=640,224,400
stride=3*SW*(TOP+BOTTOM)
GOLD='#ffbf82'
BLUE='#80d4ff'
GREEN='#74dfc8'
RED='#ff6281'
LIGHT='#f0f3f9'
MUTED='#a6bdd0'


def compile_camera(out):
    def current(root):
        return max((p for p in root.glob('10.*') if '-' not in p.name),key=lambda p:tuple(map(int,p.name.split('.'))))
    runtime=current(DOTNET/'shared/Microsoft.NETCore.App')
    sdk=current(DOTNET/'sdk')
    env={**os.environ,'DOTNET_CLI_HOME':str(out),'DOTNET_PROCESSOR_COUNT':'1','CUDA_VISIBLE_DEVICES':'-1',
         'TEMP':str(out),'TMP':str(out),'MAP_DIST':str(out),'DOTNET_CLI_TELEMETRY_OPTOUT':'1',
         'DOTNET_SKIP_FIRST_TIME_EXPERIENCE':'1'}
    refs=[f'-r:"{f}"' for f in sorted(runtime.glob('*.dll')) if
          f.name.startswith(('System.','mscorlib.','netstandard.')) and 'Native' not in f.name]
    with (out/'refs.rsp').open('x',encoding='utf8') as f:f.write('\n'.join(refs))
    subprocess.run([DOTNET/'dotnet.exe',sdk/'Roslyn/bincore/csc.dll','-nologo','-noconfig',
        '-nostdlib+','-optimize+','-parallel-','-main:Sleeve','-out:Sleeve.dll','@refs.rsp',
        here.parent/'sweep/Linear.cs',here.parent/'gripcheck/Distance.cs',here.parent/'palmcheck/Palm.cs',here/'Sleeve.cs'],
        cwd=out,env=env,check=True)
    save(out/'Sleeve.runtimeconfig.json',dict(runtimeOptions=dict(tfm='net10.0',
        framework=dict(name='Microsoft.NETCore.App',version=runtime.name))))
    return env


def seam_focus(counters,ticks,key,source,side,reference=None):
    """Choose a seam on the first pass, or retain the reference shot's selection."""
    def counts_for(pair):
        return [[c[t][pair] for c in counters] for t in ticks]

    def max_increase(counts):
        return ticks[max(range(len(ticks)),key=lambda i:counts[i][1]-counts[i][0])]

    if reference is None:
        increases=sum((counters[1][t]-counters[0][t] for t in ticks),Counter())
        need(increases,'No worsening mixed-material wrist seam. Use --reference to revisit an earlier seam.')
        pair=increases.most_common(1)[0][0]
        counts=counts_for(pair)
        return pair,counts,max_increase(counts),{}

    raw=(reference/(key+'.record.json')).read_bytes()
    prior=json.loads(raw)
    need(prior['key']==key and prior['sources'][0]==source and prior['side']==side,
         'Different reference shot or giver hand')
    receipt=source['receipt']
    need((prior['first'],prior['last'],prior['frame'],prior['fps'])==
         (ticks[0],ticks[-1],receipt['frame'],receipt['fps']),'Reference timing changed')
    pair=prior['rim'],prior['glove']
    counts=counts_for(pair)
    need(any(pair in c for c in counters[0].values()) and
         [a for a,b in prior['counts']]==[a for a,b in counts],'Reference wrist material counts changed')
    peak=prior['peak']
    need(type(peak) is int and peak in ticks and
         ('focusFrom' in prior or peak==max_increase(prior['counts'])),'Invalid reference frame')
    return pair,counts,peak,dict(focusFrom=hashlib.sha256(raw).hexdigest())


def prepare(args,key,out,env):
    old,trial=[sample(d,key) for d in (args.before,args.after)]
    labels=['previous','trial']
    loaded=[json.loads(gzip.decompress((args.report/(key+'-'+tag+'.json.gz')).read_bytes())) for tag in labels]
    cue,_,roles=layout(old[1]);giver=roles['giver']
    need(layout(trial[1])[1:]==layout(old[1])[1:] and trial[1]['fps']==old[1]['fps'],'Mismatched handover')
    def hips(actor):
        person,=[a for a in old[3]['frames'][0]['actors'] if a['id']==actor]
        return vec(next(j for j in person['joints'] if j['name']=='Pelvis')['position'])
    axis=hips(cue['receiver'])-hips(cue['giver'])
    axis[1]=0
    axis/=np.linalg.norm(axis)
    armPaths=[]
    counters=[]
    caps=read(args.after/'covers.json')
    for i,data in enumerate(loaded):
        need(data['receipt']==[old,trial][i][0] and data['caps'] in caps,'Input does not match arm report')
        path=args.after/('parent' if i==0 else '')/(key+'.arms.gz')
        need(sha(path)==data['caps']['sha'] and not data['skipped'],'Mismatched arm capture')
        armPaths.append(path)
        series={}
        for row in data['samples']:
            pair,=[p for p in row['pairs'] if p['a']==giver and p['b']==giver+4]
            series[row['tick']]=Counter({(item['left'],item['right']):item['count'] for item in pair['contacts']
                                       if item['left'].split(':',1)[1]!=item['right']})
        counters.append(series)
    first,last=loaded[0]['caps']['first'],loaded[0]['caps']['last']
    ticks=list(range(first,last+1))
    need(all(list(c)==ticks for c in counters),'Mismatched capture intervals')
    sources=[dict(arms=d['caps'],receipt=d['receipt']) for d in loaded]
    (rim,glove),counts,peak,focus=seam_focus(counters,ticks,key,sources[0],cue['giverHand'],args.reference)
    spec=dict(target=giver,receiver=roles['receiver'],dx=axis[0],dz=axis[2],rim=rim,glove=glove,
              old=str(args.before/key),trial=str(args.after/key),oldArm=str(armPaths[0]),trialArm=str(armPaths[1]))
    dest=out/(key+'.views.json')
    print(key,first,last,peak,rim,glove,flush=True)
    raw=subprocess.run([DOTNET/'dotnet.exe','Sleeve.dll','-',dest],input=json.dumps(spec).encode(),
                       stdout=subprocess.PIPE,cwd=out,env=env,check=True).stdout
    rows=read(dest)
    need(len(rows)==4*len(ticks) and len(raw)==len(rows)*stride,'Incomplete render')
    for i,r in enumerate(rows):
        v=r['view']
        need((r['tick'],r['side'],int(r['trial']),v['pairs'])==
             (ticks[i//4],(1,-1)[i//2%2],i%2,counts[i//4][i%2]),'Intersection mismatch')
    info=dict(key=key,title=old[1]['title'].split('·')[0].strip(),fps=old[1]['fps'],frame=cue['frame'],
              first=first,last=last,peak=peak,**focus,counts=counts,rim=rim,glove=glove,side=cue['giverHand'],
              sources=sources,
              viewsHash=sha(dest),axis=axis.tolist(),files={})
    return raw,rows,info


@lru_cache(None)
def font(size):
    return ImageFont.truetype(str(Path(os.environ['WINDIR'])/'Fonts/msyh.ttc'),size)


def panel(raw,rows,info,index,side):
    pic=Image.new('RGB',(W,H),'#0b141e')
    d=ImageDraw.Draw(pic)
    def text(x,y,msg,c=LIGHT,s=18):
        d.text((x,y),msg,fill=c,font=font(s))
    tick=info['first']+index
    frame=info['frame']
    peak=info['peak']
    hand='右' if info['side']=='Right' else '左'
    text(21,10,info['title']+'   /   递出方'+hand+'腕袖边',s=26)
    text(462,16,'正面' if side==0 else '反面',GREEN,20)
    text(544,17,'原速  '+str(info['fps'])+' 帧 / 秒',MUTED)
    text(727,17,f'采样  F{info["first"]} – F{info["last"]}',MUTED)
    text(933,17,f'交接  F{frame}',GOLD)
    focus='同帧复核' if 'focusFrom' in info else '局部增幅最大'
    text(1067,17,f'{focus}  F{peak}',RED)
    text(1251,8,f'F{tick:02}',RED if tick==peak else LIGHT,30)
    for trial in (0,1):
        x=20+trial*(SW+24)
        i=4*index+side*2+trial
        r=rows[i]['view']
        d.rounded_rectangle((x,59,x+SW,763),10,fill='#162737')
        text(x+14,65,'拧肘试拍' if trial else '第三版',GREEN if trial else LIGHT,21)
        text(x+178,68,'袖边与手套相交',MUTED,17)
        text(x+321,64,f'{r["pairs"]} 对',LIGHT,21)
        text(x+433,68,'可见约',MUTED,17)
        text(x+504,64,f'{r["visibleMm"]:.1f} mm',RED,21)
        start=i*stride
        view=Image.frombytes('RGB',(SW,TOP+BOTTOM),raw[start:start+stride])
        pic.paste(view.crop((0,0,SW,TOP)),(x,103))
        pic.paste(view.crop((0,TOP,SW,TOP+BOTTOM)),(x,331))
        text(x+13,735,'橙  递出方',GOLD,16)
        text(x+144,735,'青  接收方',GREEN,16)
        text(x+277,735,'交线全长约 %.1f mm'%r['totalMm'],MUTED,16)
        text(x+511,735,'蒙皮三角面',MUTED,16)
    d.line((22,787,63,787),fill=RED,width=4)
    text(75,774,'可见交线',LIGHT,17)
    for x in range(185,230,12):d.line((x,787,x+6,787),fill=BLUE,width=3)
    text(243,774,'被挡住的交线',LIGHT,17)
    text(413,774,'上方固定机位，下方跟随第三版袖口。交线长度不表示穿入深度。',MUTED,17)
    def xf(t):return round(20+(W-40)*(t-info['first'])/(info['last']-info['first']))
    d.line((20,812,W-20,812),fill='#2b465b',width=4)
    d.line((20,812,xf(tick),812),fill=GREEN,width=4)
    for t,color in ((frame,GOLD),(peak,RED)):
        if info['first']<=t<=info['last']:d.line((xf(t),805,xf(t),819),fill=color,width=3)
    d.ellipse((xf(tick)-5,807,xf(tick)+5,817),fill=LIGHT)
    return pic


def movie(args,key,out,env):
    raw,rows,s=prepare(args,key,out,env)
    n=s['last']-s['first']+1
    for side,label in enumerate(('front','reverse')):
        name=key+'-'+label
        video=out/(name+'.mp4')
        frames=bytearray()
        for i in range(n):
            pic=panel(raw,rows,s,i,side)
            if i+s['first']==s['peak']:
                picture=out/(name+f'-F{s["peak"]}.png')
                pic.save(picture)
                s['files'][picture.name]=sha(picture)
            frames.extend(pic.tobytes())
        subprocess.run(['ffmpeg','-nostdin','-n','-loglevel','error','-filter_threads','1','-threads','1',
            '-f','rawvideo','-pix_fmt','rgb24','-s',f'{W}x{H}','-r',str(s['fps']),'-i','-',
            '-vf','scale=in_range=full:out_range=tv:out_color_matrix=bt709,format=yuv420p','-an',
            '-c:v','libx264','-threads','1','-preset','veryfast','-crf','15','-color_range','tv',
            '-colorspace','bt709','-color_trc','bt709','-color_primaries','bt709','-movflags','+faststart',video],
            input=frames,check=True)
        del frames
        probe=json.loads(subprocess.check_output(['ffprobe','-v','error','-threads','1','-count_frames',
            '-show_entries','stream=nb_read_frames,avg_frame_rate,duration,color_range,color_space,width,height',
            '-of','json',video]))['streams'][0]
        need(int(probe['nb_read_frames'])==n and probe['avg_frame_rate']==str(s['fps'])+'/1'
             and abs(float(probe['duration'])-n/s['fps'])<1e-5 and probe['color_range']=='tv'
             and probe['color_space']=='bt709' and (probe['width'],probe['height'])==(W,H),'Encoding mismatch')
        s['files'][video.name]=dict(sha=sha(video),**probe)
        print(video.name,probe['nb_read_frames'],probe['duration'],flush=True)
    save(out/(key+'.record.json'),s)


if __name__=='__main__':
    cli=argparse.ArgumentParser(description=__doc__)
    for name in ('before','after','report','target'):cli.add_argument(name,type=lambda x:Path(x).resolve())
    cli.add_argument('--keys',nargs='+',default=['0','1'])
    cli.add_argument('--reference',type=Path,metavar='DIR',
                     help='复用先前审片目录中同一作品的袖口材质组合和复核帧')
    args=cli.parse_args()
    out=Path(tempfile.mkdtemp(prefix='film-',dir=args.target))
    print(out,flush=True)
    env=compile_camera(out)
    for key in args.keys:
        need(key.isdigit(),'Expected numeric capture name')
        movie(args,key,out,env)
