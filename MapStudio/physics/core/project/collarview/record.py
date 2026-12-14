"""Follow the preceding EX2 right column with the same EX2 on the left and EX3 on the right."""
import argparse
from collections import Counter
import gzip
import json
from pathlib import Path
import subprocess
import sys
import tempfile

here=Path(__file__).resolve().parent
sys.path.insert(0,str(here.parent))
from sleeveview.film import (compile_camera,read,save,sha,sample,need,layout,DOTNET,
                             W,H,SW,TOP,BOTTOM,stride,Image,ImageDraw,font,
                             GOLD,BLUE,GREEN,RED,LIGHT,MUTED)
from clavicle.comparehost import intervention
from swivel.checkpose import intervention as parent_track

LABELS=['移肘缓转','肩带跟随']


def compile_columns(folder):
    env=compile_camera(folder)
    sdk=max((p for p in (DOTNET/'sdk').glob('10.*') if '-' not in p.name),
            key=lambda p:tuple(map(int,p.name.split('.'))))
    subprocess.run([DOTNET/'dotnet.exe',sdk/'Roslyn/bincore/csc.dll','-nologo','-noconfig',
        '-nostdlib+','-optimize+','-parallel-','-out:Columns.dll','@refs.rsp',here/'Columns.cs'],
        env=env,cwd=folder,check=True)
    save(folder/'Columns.runtimeconfig.json',read(folder/'Sleeve.runtimeconfig.json'))
    return env


def previous(args,k):
    ref=args.reference
    info=read(ref/(k+'.record.json'))
    path=ref/(k+'.views.json')
    need(info['key']==k and sha(path)==info['viewsHash'],'Earlier views mismatch')
    for side in ('front','reverse'):
        name=k+'-'+side
        png=name+'-F'+str(info['peak'])+'.png'
        mp4=name+'.mp4'
        need(sha(ref/mp4)==info['files'][mp4]['sha'] and sha(ref/png)==info['files'][png],'Earlier images changed')
    return info,read(path)


def collect(args,k,folder,env):
    info,prior=previous(args,k)
    a,b,c=[sample(dir,k) for dir in (args.anchor,args.left,args.right)]
    parent_track(a[0],a[1],b[1])
    track=intervention(b[0],b[1],c[1])
    changed=[r['tick'] for r in track['keys']]
    cue,order,roles=layout(b[1])
    g=roles['giver']
    first,last=info['first'],info['last']
    ticks=list(range(first,last+1))
    need(changed and set(changed)<=set(ticks) and changed==sorted(set(changed)),'Shoulder keys missing')
    need(info['fps']==b[1]['fps']==c[1]['fps'] and info['frame']==cue['frame'] and
         info['peak'] in ticks and info['side']==cue['giverHand'],'Different handover')
    need(len(prior)==4*len(ticks) and all(layout(x[1])[1:]==(order,roles) for x in (a,c)),'Unmatched sample')
    rim,glove=info['rim'],info['glove']
    axis=info['axis']
    spec=dict(target=g,dx=axis[0],dz=axis[2],first=first,last=last,rim=rim,glove=glove)
    counts=[[] for _ in ticks]
    sources=[]
    base=None
    for tag,side,home,source,receipt,report in (
        ('anchor','parent/',args.left,args.anchor,a[0],None),
        ('former','',args.left,args.left,b[0],None),
        ('left','parent/',args.right,args.left,b[0],'previous'),
        ('right','',args.right,args.right,c[0],'trial')):
        name=side+k+'.arms.gz'
        arm=home/name
        caps,=[d for d in read(home/'covers.json') if d['file']==name]
        item=dict(arms=caps,receipt=receipt)
        spec[tag]=str(source/k)
        spec[tag+'Arm']=str(arm)
        need(sha(arm)==caps['sha'] and (caps['first'],caps['last'])==(first,last),'Arm file or time changed')
        if report is None:
            need(item==info['sources'][int(tag=='former')],'Wrong original camera inputs')
            continue
        if tag=='left':
            need(dict(item,arms=dict(caps,file=k+'.arms.gz'))==info['sources'][1],'Different EX2 control')
        sources.append(item)
        path=args.report/(k+'-'+report+'.json.gz')
        d=json.loads(gzip.decompress(path.read_bytes()))
        need(d['caps']==caps and d['receipt']==receipt and not d['skipped'] and
             max(d['jointMM'],d['jointDeg'],d['markMM'])<=.001,'Different or incomplete arm review')
        if tag=='left':base=d['model']
        need(base==d['model'] and [r['tick'] for r in d['samples']]==ticks,'Different renderer or frame range')
        for i,row in enumerate(d['samples']):
            wrist,=[p for p in row['pairs'] if (p['a'],p['b'])==(g,g+4)]
            contacts=Counter({(x['left'],x['right']):x['count'] for x in wrist['contacts']})
            counts[i].append(contacts[rim,glove])
    need([x for x,_ in counts]==[x for _,x in info['counts']] and any(x for x,_ in counts),
         'Previous right column contacts missing')
    print(k,first,last,info['peak'],changed,flush=True)
    path=folder/(k+'.views.json')
    proof=folder/(k+'.match.json')
    raw=subprocess.run([DOTNET/'dotnet.exe','Columns.dll',path,proof],cwd=folder,env=env,
          input=json.dumps(spec).encode(),stdout=subprocess.PIPE,check=True).stdout
    rows=read(path)
    matches=read(proof)
    need(len(rows)==len(prior)==2*len(matches) and len(raw)==len(rows)*stride,'Incomplete rendering')
    different=[]
    for i,r in enumerate(rows):
        tick=ticks[i//4]
        side=(1,-1)[i//2%2]
        value=r['view']
        need((r['tick'],r['side'],int(r['trial']),value['pairs'])==(tick,side,i%2,counts[i//4][i%2])
            and not value['uncovered'],'New surface record mismatch')
        if i%2==0:
            need(dict(r,trial=True)==prior[i+1] and matches[i//2]['tick']==tick and
                 matches[i//2]['side']==side,'Previous EX2 and actual left column disagree')
        elif value!=rows[i-1]['view']:
            need(tick in changed,'Unrequested sleeve change')
            different.append(tick)
    record=dict(key=k,title=info['title'],fps=info['fps'],frame=info['frame'],first=first,last=last,
        peak=info['peak'],focusFrom=sha(args.reference/(k+'.record.json')),counts=counts,
        rim=rim,glove=glove,side=info['side'],sources=sources,viewsHash=sha(path),axis=axis,files={},
        columns=LABELS,changed=changed,changedViews=sorted(set(different)),
        oldRightMatches=len(matches),matchHash=sha(proof))
    return raw,rows,record


def panel(raw,rows,info,index,side):
    pic=Image.new('RGB',(W,H),'#0b141e')
    d=ImageDraw.Draw(pic)
    def text(x,y,msg,c=LIGHT,s=18):
        d.text((x,y),msg,fill=c,font=font(s))
    tick=info['first']+index
    frame=info['frame']
    peak=info['peak']
    changed=info['changed']
    hand='右' if info['side']=='Right' else '左'
    text(21,10,info['title']+'   /   递出方'+hand+'腕袖边',s=26)
    text(365,16,'正面' if side==0 else '反面',GREEN,20)
    text(438,17,'原速  '+str(info['fps'])+' 帧 / 秒',MUTED)
    text(605,17,f'采样  F{info["first"]} – F{info["last"]}',MUTED)
    text(796,17,f'交接  F{frame}',GOLD)
    text(930,17,f'同帧复核  F{peak}',RED)
    text(1090,17,'肩带跟随中' if tick in changed else '肩带未调整',GREEN if tick in changed else MUTED)
    text(1251,8,f'F{tick:02}',RED if tick==peak else LIGHT,30)
    for trial in (0,1):
        x=20+trial*(SW+24)
        i=4*index+side*2+trial
        r=rows[i]['view']
        d.rounded_rectangle((x,59,x+SW,763),10,fill='#162737')
        text(x+14,65,LABELS[trial],GREEN if trial else LIGHT,21)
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
    text(413,774,'上方固定机位，下方沿用原腕部机位。交线长度不表示穿入深度。',MUTED,17)
    text(1090,774,f'肩带调整  F{changed[0]} – F{changed[-1]}',GREEN,17)
    def xf(t):return round(20+(W-40)*(t-info['first'])/(info['last']-info['first']))
    d.line((20,812,W-20,812),fill='#2b465b',width=4)
    d.line((20,812,xf(tick),812),fill=GREEN,width=4)
    for t,color in ((frame,GOLD),(peak,RED)):
        if info['first']<=t<=info['last']:d.line((xf(t),805,xf(t),819),fill=color,width=3)
    d.ellipse((xf(tick)-5,807,xf(tick)+5,817),fill=LIGHT)
    return pic


def encode(args,k,out,env):
    raw,rows,s=collect(args,k,out,env)
    n=s['last']-s['first']+1
    for side,label in enumerate(('front','reverse')):
        name=k+'-'+label
        video=out/(name+'.mp4')
        frames=bytearray()
        for i in range(n):
            pic=panel(raw,rows,s,i,side)
            if i+s['first']==s['peak']:
                picture=out/(name+f'-F{s["peak"]}.png')
                with Image.open(args.reference/picture.name) as old:
                    for y,h in ((103,TOP),(331,BOTTOM)):
                        need(pic.crop((20,y,20+SW,y+h)).tobytes()==old.crop((684,y,684+SW,y+h)).tobytes(),
                             'Old right PNG differs from new left PNG')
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
    save(out/(k+'.record.json'),s)


if __name__=='__main__':
    cli=argparse.ArgumentParser(description=__doc__)
    for name in ('left','right','report','target'):cli.add_argument(name,type=lambda x:Path(x).resolve())
    cli.add_argument('--anchor',type=lambda x:Path(x).resolve(),required=True)
    cli.add_argument('--reference',type=lambda x:Path(x).resolve(),required=True)
    cli.add_argument('--keys',nargs='+',default=['0','1'])
    args=cli.parse_args()
    out=Path(tempfile.mkdtemp(prefix='film-',dir=args.target))
    print(out,flush=True)
    env=compile_columns(out)
    for key in args.keys:
        need(key.isdigit(),'Expected numeric capture name')
        encode(args,key,out,env)
