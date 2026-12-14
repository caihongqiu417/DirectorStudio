"""Two matched full-body and hand views of actual Player readbacks."""
import argparse
from contextlib import ExitStack
from functools import lru_cache
import gzip
import io
import json
import os
from pathlib import Path
import struct
import subprocess
import tempfile
from PIL import Image,ImageDraw,ImageFont
from scan import Frame,DOTNET,tool,sample,layout,control,here,need,read,save,sha,vec,np,Rotation
from compare import compare

W,H=672,342
WIDTH,HEIGHT=1408,908
GOLD='#ffb775'
TEAL='#69e4d4'
TEXT='#e7eef6'
MUTED='#afc4d8'
ALERT='#ff977e'


def compile_view(out):
    env=tool(out)
    def version(p):return tuple(map(int,p.name.split('.')))
    sdk=max((p for p in (DOTNET/'sdk').glob('10.*') if '-' not in p.name),key=version)
    subprocess.run([DOTNET/'dotnet.exe',sdk/'Roslyn/bincore/csc.dll','-nologo','-noconfig','-nostdlib+',
        '-optimize+','-parallel-','-out:View.dll','@refs.rsp',here/'View.cs'],env=env,cwd=out,check=True)
    save(out/'View.runtimeconfig.json',read(out/'measure.runtimeconfig.json'))
    return env


def bodies(world,cue):
    people={a['id']:{j['name']:vec(j['position']) for j in a['joints']} for a in world['actors']}
    links=[]
    for group,key in enumerate(('giver','receiver')):
        p=people[cue[key]]
        unit=np.linalg.norm(p['Head']-p['Pelvis'])/.67
        def line(a,b,r,light):
            links.append((p[a],p[b],r*unit,group,light))
        for a,b,r in [('Head','Head',.092),('Head','Neck',.036),('Neck','Chest',.045),
                      ('Chest','Spine',.079),('Spine','Pelvis',.068),('LeftThigh','RightThigh',.053),
                      ('LeftShoulder','RightShoulder',.059)]:
            line(a,b,r,.94)
        for side in ('Left','Right'):
            for (a,b,r) in [('Shoulder','UpperArm',.037),('UpperArm','Forearm',.031),
                            ('Forearm','Hand',.023),('Thigh','Shin',.044),
                            ('Shin','Foot',.033),('Foot','Toes',.026)]:
                line(side+a,side+b,r,1.)
                line(side+a,side+a,r*1.25,1.14)
        line('Pelvis','Pelvis',.076,1.05)
    return links,people[cue['receiver']]['Pelvis']-people[cue['giver']]['Pelvis']


def setup(clips):
    links=[]
    for _,doc,_,world in clips:
        cue=doc['handoffs'][0]
        links.append([bodies(w,cue) for w in world['frames']])
    axis=links[0][0][1].copy()
    axis[1]=0
    need(np.linalg.norm(axis)>.05,'No stable horizontal axis')
    axis/=np.linalg.norm(axis)
    pts=np.array([p for columns in links for skeleton,_ in columns for a,b,*_ in skeleton for p in (a,b)])
    wide=(pts.min(0)+pts.max(0))*.5
    facing=np.cross([0,1,0],axis)
    span=np.max(np.abs((pts-wide)@axis))
    height=np.max(np.abs(pts[:,1]-wide[1])+.15*np.abs((pts-wide)@facing))
    scale=min(W/(span+.19),H/(height+.17))
    return links,wide,axis,scale


def close_camera(frame,states):
    points=np.concatenate([np.frombuffer(frame.raw,'<f4',9*n,off).reshape(-1,3)
                            for _,n,off in frame.groups[4][2] if n]).astype(float)
    def pose(s):
        row=s['row']
        q=Rotation.from_quat([row['rotation'][k] for k in 'xyzw'])
        return vec(row['position']),q,vec(row['scale'])
    p,q,scale=pose(states[0])
    local=q.inv().apply(points-p)/scale
    center=(local.min(0)+local.max(0))*.5
    travel=[p+q.apply(size*center) for p,q,size in map(pose,states)]
    radius=np.linalg.norm((local-center)*scale,axis=1).max()
    return travel,2*H/max(.35,3.*radius)


def raster(process,t,frame,links,wide,center,axis,scale,close_scale):
    process.stdin.write(struct.pack('<i11fi',t,*wide,*center,*axis,scale,close_scale,len(links)))
    process.stdin.write(b''.join(struct.pack('<7fif',*a,*b,r,g,c) for a,b,r,g,c in links))
    process.stdin.write(frame.raw)
    process.stdin.flush()
    return [Image.frombytes('RGB',(W,H),process.stdout.read(3*W*H)) for _ in range(4)]


@lru_cache(None)
def font(size):
    return ImageFont.truetype(str(Path(os.environ['WINDIR'])/'Fonts/msyh.ttc'),size)


def panel(doc,t,clips,views,metrics,side,old):
    pic=Image.new('RGB',(WIDTH,HEIGHT),'#0c151e')
    d=ImageDraw.Draw(pic)
    def text(x,y,s,c=TEXT,n=18):
        d.text((x,y),s,font=font(n),fill=c)
    cue=doc['handoffs'][0]
    caption=doc['title'].split('·')[0].strip()
    text(24,9,caption+'   /   双人交接',TEXT,27)
    text(514,16,'递出方',GOLD)
    text(615,16,'接收方',TEAL)
    text(738,16,'正面' if side==0 else '反面')
    text(833,16,'固定全身骨架   +   实采手部近景',MUTED)
    text(1130,16,str(doc['fps'])+' 帧 / 秒',MUTED)
    text(1264,12,f'F{t:02} / {doc["duration"]-1:02}',TEAL,24)
    for i,(column,report) in enumerate(zip(views,metrics)):
        x=22+i*(W+20)
        r=report['rows'][t]
        owner={cue['giver']:'递出方持有',cue['receiver']:'接收方持有'}.get(r['owner'],'未持有')
        d.rounded_rectangle((x,56,x+W,844),12,'#172533')
        title=(['原始采样','同一作品复采'][i] if old else ['原动作','调整后'][i])
        text(x+15,63,title,TEXT,21)
        text(x+205,66,owner,GOLD if r['owner']==cue['giver'] else TEAL)
        hits=sum(hit['cross'] for hit in r['hits'].values())
        unresolved=sum(hit['uncertain'] for hit in r['hits'].values())
        note=f'相交 {hits} 对' if hits else '边界未决' if unresolved else '整帧未检出相交'
        text(x+W-165,66,note,ALERT if hits or unresolved else MUTED)
        pic.paste(column[2*side],(x,103))
        pic.paste(column[2*side+1],(x,103+H+3))
        d.line((x,103+H,x+W,103+H),fill='#425464')
        gv,rv=[report['summary']['roles'][k] for k in ('giver','receiver')]
        text(x+15,124,'掌垫到物面',MUTED,16)
        text(x+15,153,'递  %.2f mm'%r['hands'][gv]['padMm'],GOLD,16)
        text(x+15,180,'接  %.2f mm'%r['hands'][rv]['padMm'],TEAL,16)
        text(x+W-128,124,'道具帧间变化',MUTED,16)
        text(x+W-128,153,'%.2f mm'%r['positionMm'],TEXT,16)
        text(x+W-128,180,'%.2f°'%r['rotationDeg'],TEXT,16)
        entries=[('递出手与物',r['giveMm'],GOLD),('接收手与物',r['takeMm'],TEAL),
                 ('双手',r['betweenHandsMm'],TEXT)]
        for j,(label,value,color) in enumerate(entries):
            text(x+[14,247,482][j],802,label+'  '+format(value,'.2f')+' mm',color,17)
    text(24,862,'同片复采核对构图，未修改作品' if old else
         '两列同机位同步播放，近景跟随原道具。颜色区分演员，数据来自四手和道具的三角面。',MUTED,17)
    x0,x1=978,1384
    d.line((x0,875,x1,875),fill='#31475d',width=4)
    x=lambda v:round(x0+(x1-x0)*v/(doc['duration']-1))
    d.line((x0,875,x(t),875),fill=TEAL,width=4)
    d.line((x(cue['frame']),864,x(cue['frame']),886),fill=GOLD,width=2)
    d.ellipse((x(t)-4,871,x(t)+4,879),fill=TEXT)
    text(865,862,'交接 F'+str(cue['frame']),GOLD,17)
    return pic


def encode(target,fps):
    return subprocess.Popen(['ffmpeg','-nostdin','-n','-loglevel','error','-filter_threads','1','-threads','1',
        '-f','rawvideo','-pix_fmt','rgb24','-s',f'{WIDTH}x{HEIGHT}','-r',str(fps),'-i','-',
        '-vf','scale=in_range=full:out_range=tv:out_color_matrix=bt709,format=yuv420p','-an',
        '-c:v','libx264','-threads','1','-preset','veryfast','-crf','16','-color_range','tv',
        '-colorspace','bt709','-color_trc','bt709','-color_primaries','bt709','-movflags','+faststart',target],
        stdin=subprocess.PIPE)


def record(before,reports,after,updated,k,out,env,archive,stills):
    old=archive is not None
    need(old or (after and updated),'Candidate and report required')
    originals=sample(before,k)
    clips=[originals,originals if old else sample(after,k)]
    metrics=[read(p/(k+'.json')) for p in (reports,reports if old else updated)]
    info,doc,states,_=originals
    if old:control(archive/(k+'-author'),info,states,'.json')
    else:
        result=compare(*clips)
        need(not result['ownerChanged'] and not result['propChanged'],'Not the same transfer')
        save(out/(k+'.compare.json'),result)
    for (header,project,poses,_),report in zip(clips,metrics):
        need(header==report['receipt'] and len(poses)==len(report['rows']),'Mismatched measurement')
        need(layout(project)[1:]==layout(doc)[1:] and project['fps']==doc['fps'] and
             len(poses)==len(states) and project['props']==doc['props'],'Mismatched scene or timing')
        for s,r in zip(poses,report['rows'],strict=True):
            need(s['row']['owner']==r['owner'] and s['row']['tick']==r['tick'],'Invalid report order')
    links,wide,axis,scale=setup(clips)
    names=[k+'-front',k+'-reverse']
    with ExitStack() as stack:
        source=stack.enter_context(gzip.open(before/(k+'.mesh.gz'),'rb'))
        alternate=stack.enter_context((archive/(k+'-author.bin')).open('rb') if old else
                                      gzip.open(after/(k+'.mesh.gz'),'rb'))
        proc=stack.enter_context(subprocess.Popen([DOTNET/'dotnet.exe',out/'View.dll'],stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,cwd=out,env=env))
        writers=[] if stills else [stack.enter_context(encode(out/(n+'.mp4'),doc['fps'])) for n in names]
        for t,s in enumerate(states):
            a=Frame(source,t)
            if old:
                head=alternate.read(12)
                b=Frame(io.BytesIO(head[:4]+alternate.read(len(a.raw)-4)),t)
            else:b=Frame(alternate,t)
            need(a.sha==s['geometry'] and b.sha==clips[1][2][t]['geometry'],'Geometry binding')
            if t==0:travel,zoom=close_camera(a,states)
            if stills and t not in stills:continue
            near=travel[t]
            views=[raster(proc,t,a,links[0][t][0],wide,near,axis,scale,zoom)]
            views.append(views[0] if old else raster(proc,t,b,links[1][t][0],wide,near,axis,scale,zoom))
            for i,name in enumerate(names):
                pic=panel(doc,t,clips,views,metrics,i,old)
                if stills or t==doc['handoffs'][0]['frame']:pic.save(out/(name+f'-{t}.png'))
                if writers:writers[i].stdin.write(pic.tobytes())
        need(not source.read(1) and not alternate.read(1),'Trailing frame')
        proc.stdin.write(struct.pack('<i',-1))
        proc.stdin.close()
        need(proc.wait()==0,'CPU renderer failed')
        for writer in writers:
            writer.stdin.close()
            need(writer.wait()==0,'Encoding failed')
    return dict(label=k,original=info,candidate=clips[1][0],sameInput=old,
                views={name:sha(out/(name+'.mp4')) for name in names if not stills})


if __name__=='__main__':
    cli=argparse.ArgumentParser(description=__doc__)
    for name in ('before','reports','target'):cli.add_argument(name,type=Path)
    cli.add_argument('--after',type=Path)
    cli.add_argument('--updated',type=Path)
    cli.add_argument('--archive',type=Path)
    cli.add_argument('--stills',nargs='+',type=int)
    cli.add_argument('--keys',nargs='+',default=['0','1'])
    a=cli.parse_args()
    need(bool(a.archive)!=bool(a.after or a.updated) and all(k.isascii() and k.isdigit() for k in a.keys),
         'Choose either the old capture or the new replay')
    out=Path(tempfile.mkdtemp(prefix='view-' if a.stills else 'film-',dir=a.target.resolve()))
    print(out,flush=True)
    env=compile_view(out)
    manifest=[]
    for key in a.keys:
        manifest.append(record(a.before,a.reports,a.after,a.updated,key,out,env,a.archive,a.stills))
        print(key,flush=True)
    save(out/'film.json',manifest)
