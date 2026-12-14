"""Local rehearsal with an unchanged rig, synchronized cameras and measured gaps."""
from pathlib import Path
import sys,os,json,tempfile,subprocess
from types import FunctionType

here=Path(__file__).resolve().parent
sys.path.insert(0,str(here.parent/'routeview'))
from render import (Clip,require,retrieve,camera,digest,np,Raster,Image,ImageDraw,
                    font,FG,BG,MUTE,PANEL,MINT,RED,LINE,AMBER,basis)

W,H,C,U,L=1600,1000,512,369,236
SKY='#8ce2ff'
PEACH='#ffb095'
PARTS=('RightShin','RightThigh')
TITLES=('原动作','持续受阻时调整膝点','同时调整短促碰撞')
SHOTS=((1,'front'),(-1,'reverse'))


def pigment(name):
    if name=='RightShin': return 7
    if name=='RightThigh': return 8
    if name=='RightFoot': return 9
    if name.endswith(('Thigh','Shin','Pelvis','Foot')): return 4
    if name.endswith(('Forearm','Neck')): return 5
    if name.endswith(('Head','Hand')): return 6
    return 3


def load(take,audit):
    # Use the existing SDK replay independently for every take. This
    # private constructor changes only the colour index of rendered faces.
    ctor=Clip.__init__
    v=Clip.__new__(Clip)
    make=FunctionType(ctor.__code__,dict(ctor.__globals__,pigment=pigment))
    make(v,take,audit)
    scan,info=[retrieve(audit,key) for key in ('bounds','summary')]
    require(scan['complete'] and not scan['visibleMismatch'] and
            scan['source']==v.reference['source'] and scan['proof']==v.reference['proof'] and
            scan['samples']==len(v.rows) and scan['visibleMinMM']==info['sampled']['closest']['gapMM'],
            '实际网格未通过一致性检查')
    v.gaps=np.array([[r['bones'][k] for k in PARTS] for r in v.rows[::v.steps]])
    v.knee=np.array([f['joints']['RightShin'] for f in v.after])
    v.head=np.array([f['joints']['Head'] for f in v.after])
    v.off=sum(p['impulse'] for p in info['impulses']['directSeparations'])
    v.mesh=scan['glb']
    v.peak=info['sampled']['closest']
    v.cross=len(info['crossings'].get('LeftThigh-RightThigh',[]))
    return v


def study(paths):
    require(len(paths)==6,'需要三对完整工程与审核目录')
    views=[load(take,audit) for take,audit in zip(paths[::2],paths[1::2])]
    a,b,c=views
    require(a.n==186 and a.fps==24 and a.steps==8,'请提供 186 帧原速排练')
    require('legclear' not in a.take['metadata'] and not b.take['metadata']['legclear']['options'].get('shortGain')
            and c.take['metadata']['legclear']['options']['shortGain']>0,'原片和两种调整顺序错误')
    records=[]
    for v in views:
        if v!=a:
            meta=v.take['metadata']['legclear']
            require(meta['source']==a.reference['source'] and meta['proof']==a.reference['proof'],'调整依据不符')
        require(v.n==a.n and v.fps==a.fps and v.steps==a.steps and
                v.take['systems']==a.take['systems'] and np.array_equal(v.topology,a.topology) and
                np.array_equal(v.floor,a.floor) and a.mesh==v.mesh,'机位对照的物理条件或时基不同')
        for bone in ('Pelvis','LeftFoot','RightFoot'):
            require(all(x['joints'][bone][::2]==y['joints'][bone][::2] for x,y in zip(a.after,v.after)),
                    '骨盆或脚印水平位置改变')
        v.delta=np.linalg.norm((a.box.mean(1)-v.box.mean(1))[:,::2],axis=1)*1000
        v.move=np.linalg.norm((a.knee-v.knee)[:,::2],axis=1)*1000
        v.first=next((i for i in range(v.n) if v.after[i]['joints']!=a.after[i]['joints']),None)
        records.append(dict(ref=v.reference,mesh=v.mesh,peak=v.peak,first=v.first,
                            kneePeakMM=max(v.move),endDeltaMM=v.delta[-1],contactAwayNs=v.off,
                            thighCrossing=v.cross,strictMS=v.strict['longestMS'],
                            shinThighMM={str(i):v.gaps[i].tolist() for i in (129,130,185)}))
    require(all(v.strict['longestMS']==a.strict['longestMS'] for v in views),'三版联合时段数值不同')
    return views,records


def near(views,side):
    # Smooth one common reference point in world space. Neither camera
    # follows a corrected limb or a different crate in the other columns.
    knee=views[0].knee
    smooth=np.pad(knee,((2,2),(0,0)),mode='edge')
    centres=sum(a*smooth[k:k+len(knee)] for k,a in enumerate((1,2,3,2,1)))/9
    centres+=np.array([-.035,-.025,.055])
    return basis([-.92,.30,-.5] if side==1 else [.92,.51,.50]),centres,L/.74


def gap_label(value):
    if value<0:
        return '入箱 %.2f'%(-value),RED
    return '间隙 %.2f'%value,MINT if value<8 else FG


def paint(views,painter,full,close,side,i):
    image=Image.new('RGB',(W,H),BG)
    d=ImageDraw.Draw(image)
    def text(x,y,s,n=17,color=FG,anchor='lm'):
        d.text((x,y),s,font=font(n),fill=color,anchor=anchor)
    text(16,30,'承重推箱',25)
    text(145,31,'主面' if side==1 else '反面',19,MINT)
    text(800,31,'骨盆与双脚保留水平路线    /    浅蓝为右胫，橙红为右大腿    /    距离单位为毫米',17,MUTE,'mm')
    text(W-16,31,f'原速 24 帧/秒     F{i:03d} / 185',18,FG,'rm')
    d.line((16,57,W-16,57),fill=LINE)
    closeup=(close[0],close[1][i],close[2])
    for col,v in enumerate(views):
        x=16+col*(C+16)
        text(x,81,TITLES[col],20,FG if not col else MINT)
        text(x+C,81,'右膝水平改动 %.1f'%v.move[i],16,MUTE,'rm')
        painter.clip=v
        image.paste(painter.paint(i,0,full,C,U),(x,105))
        image.paste(painter.paint(i,0,closeup,C,L),(x,480))
        for k,(name,c) in enumerate([('右胫',SKY),('右大腿',PEACH)]):
            x0=x+k*249
            text(x0,743,name,19,c)
            label,color=gap_label(v.gaps[i,k])
            text(x0+70,743,label,19,color)
        d.rectangle((x,769,x+C-1,954),fill=PANEL)
        text(x+12,791,'定位帧',15,MUTE)
        text(x+251,791,'右胫',15,SKY,'rm')
        text(x+C-14,791,'右大腿',15,PEACH,'rm')
        for row,t in enumerate([129,185]):
            y=820+row*29
            if i==t:
                d.rectangle((x+3,y-13,x+C-4,y+13),fill=LINE)
            text(x+13,y,f'F{t}',17)
            for k,end in enumerate((251,C-14)):
                label,color=gap_label(v.gaps[t,k])
                text(x+end,y,label,17,color,'rm')
        d.line((x+12,872,x+C-14,872),fill=LINE)
        text(x+13,895,'全程最深 %.2f    F%g'%(-v.peak['gapMM'],v.peak['timeFrame']),16,RED)
        text(x+C-14,895,'箱末位偏差 %.1f'%v.delta[-1],16,FG,'rm')
        text(x+13,929,'离箱冲量 %.2f N·s'%v.off,16,AMBER)
        text(x+C-14,929,'大腿交线 %d 次采样'%v.cross,16,MUTE,'rm')
    text(16,976,'SDK 排练网格    ·    上排固定全身，下排共用原动作右膝近景    ·    动态数值取作品帧，峰值含每秒 192 次物理采样',16,MUTE)
    text(W-16,976,'三版严格 1 毫米连续时长均为 %.1f 毫秒'%views[0].strict['longestMS'],16,MINT,'rm')
    return image


def setup(views,side):
    full=camera(views,-side,C,U)
    close=near(views,side)
    return full,close,dict(full=[v.tolist() for v in full],
                           close=[v.tolist() if hasattr(v,'tolist') else v for v in close])


def record(folder,views,side,name):
    dest=folder/(name+'.mp4')
    full,close,config=setup(views,side)
    painter=Raster(views[0])
    args=['ffmpeg','-v','error','-nostdin','-n','-threads','1','-filter_threads','1',
          '-f','rawvideo','-pix_fmt','rgb24','-s',f'{W}x{H}','-r',str(views[0].fps),'-i','pipe:0','-an',
          '-vf','scale=out_color_matrix=bt709:in_range=full:out_range=tv,format=yuv420p',
          '-c:v','libx264','-threads','1','-crf','16','-preset','veryfast','-movflags','+faststart',
          '-colorspace','bt709','-color_trc','bt709','-color_primaries','bt709','-color_range','tv',dest]
    process=subprocess.Popen(args,stdin=subprocess.PIPE)
    try:
        for i in range(views[0].n):
            image=paint(views,painter,full,close,side,i)
            process.stdin.write(image.tobytes())
            if i in (129,130,185):
                image.save(folder/(name+str(i)+'.png'))
    finally:
        process.stdin.close()
        painter.close()
        require(process.wait()==0,'视频未完成')
    stream=json.loads(subprocess.check_output(['ffprobe','-v','error','-threads','1','-count_frames',
        '-show_entries','stream=avg_frame_rate,nb_read_frames,width,height,duration','-of','json',dest]))['streams'][0]
    require(int(stream['nb_read_frames'])==views[0].n and stream['avg_frame_rate']==str(views[0].fps)+'/1'
            and abs(float(stream['duration'])-views[0].n/views[0].fps)<.0001,'帧数或时基有误')
    print(name,stream,flush=True)
    return dict(stream=stream,sha=digest(dest),camera=config)


def verify(folder,views,records,watch):
    film=retrieve(folder,'film')
    require(film['records']==records and film['titles']==list(TITLES),'工程、统计或列名已变')
    played=retrieve(folder/watch,'report')
    require(played['completed'] and not played['network'] and not played['errors'],'离线重播失败')
    for side,name in SHOTS:
        data=film['movies'][name]
        require(data['camera']==setup(views,side)[2] and data['sha']==digest(folder/(name+'.mp4')),
                '机位或影片不符')
        log,=[m for m in played['movies'] if m['file']==name+'.mp4']
        require(log['ended'] and log['rate']==1 and log['fps']==views[0].fps and
                log['count']==log['observed']==views[0].n and not log['dropped'] and not log['lateFrames'],
                '原速重播未完成或有漏帧、迟帧')
    print(played['summary'])


if __name__=='__main__':
    out,*paths=map(Path,sys.argv[1:8])
    if (out/'film.json').exists():
        verify(out,*study(paths),sys.argv[8] if len(sys.argv)>8 else 'watch01')
    else:
        out.mkdir(exist_ok=True,parents=True)
        folder=Path(tempfile.mkdtemp(prefix='film-',dir=out))
        print(folder,flush=True)
        views,records=study(paths)
        print([entry['shinThighMM'] for entry in records],flush=True)
        movies={name:record(folder,views,side,name) for side,name in SHOTS}
        (folder/'film.json').write_text(json.dumps(dict(records=records,titles=TITLES,movies=movies),
            allow_nan=False,ensure_ascii=False),encoding='utf8')
