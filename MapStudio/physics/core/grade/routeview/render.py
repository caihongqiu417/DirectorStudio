"""Compare three independently replayed takes at their own authored duration."""
import json,os,sys,subprocess,tempfile,math
from pathlib import Path
here=Path(__file__).resolve().parent
sys.path.insert(0,str(here.parent/'deflectview'))
from tracks import Clip,np,Image,digest,require,camera,basis,Raster,retrieve
from film import font,ImageDraw,BG,FG,MUTE,PANEL,MINT,RED,AMBER,LINE

W,H=1600,940
C,U,L=512,390,210
titles=['原走位','只调整接触节奏','同一节奏，加膝部受力']

def study(spec):
    films=[]
    reports=[]
    for take,review in spec:
        v=Clip(take,review)
        films.append(v)
        a=retrieve(review,'summary')
        m=a['impulses']
        v.gaps=m['directSeparations']
        v.phase=list(range(v.n))
        v.peak=a['sampled']['closest']
        v.share=sum(x['impulse'] for x in v.gaps)/m['scalarImpulse']
        require(not a['quick'] and len(v.gaps)==m['directSeparatedSteps'],'缺少逐步核查')
        reports.append(dict(ref=v.reference,frames=v.n,peak=v.peak,detached=len(v.gaps),
            loaded=m['proxySteps'],share=v.share,strict=v.strict['longestMS']))
    a,b,c=films
    for v in [b,c]:
        m=v.take['metadata']['routebound']
        require(m['source']==a.reference['source'] and m['proof']==a.reference['proof'] and m['shiftMM']==0,'不同原件或移动过走位')
        require(v.fps==a.fps and v.steps==a.steps and np.array_equal(a.floor,v.floor)
            and a.take['systems']['rigid']['bodies']==v.take['systems']['rigid']['bodies'],'不同地面、箱子或时基')
        v.phase=m['time']['phase']
        require(len(v.phase)==v.n and v.phase[0]==0 and v.phase[-1]==a.n-1 and
            all(0<y-x<=1+1e-6 for x,y in zip(v.phase,v.phase[1:])),'源动作有遗漏或停格')
    require(a.take['systems']==b.take['systems'] and b.take['frames']==c.take['frames'] and
            b.phase==c.phase and b.n>a.n and c.take['metadata']['routebound']['mannequin']['knee'],'未隔离改时与膝部作用')
    return films,reports

def paint(views,painters,cam,side,i,labels=titles):
    image=Image.new('RGB',(W,H),BG)
    d=ImageDraw.Draw(image)
    def label(x,y,s,n=17,color=FG,anchor='lm'):
        d.text((x,y),s,font=font(n),fill=color,anchor=anchor)
    fps=views[0].fps
    extra=views[1].n-views[0].n
    label(18,32,'保留路线的代价' if extra else '改动碰撞形状',24)
    label(250,33,'主面' if side==1 else '反面',18,MINT)
    note='右两版延长 %.3f 秒'%(extra/fps) if extra else '同帧同姿势，第三版还改变腿部受力分配'
    label(805,32,'三版从同一时刻开始    ·    每秒 %d 帧    ·    '%fps+note,17,MUTE,'mm')
    label(W-18,32,'%.2f 秒    F%03d'%(i/fps,i),20,FG,'rm')
    d.line((16,59,W-16,59),fill=LINE)
    for j,(v,r) in enumerate(zip(views,painters)):
        x=16+j*(C+16)
        last=min(i,v.n-1)
        label(x,83,labels[j],19,MINT if j else FG)
        label(x+C,83,'对应原动作 F%.2f'%v.phase[last] if i<v.n else '原片已结束',16,MUTE,'rm')
        if i<v.n:
            image.paste(r.paint(i,0,cam,C,U),(x,106))
            close=(basis([.78,.35,-.64] if side==1 else [-.64,.61,.76]),v.focus[i]+[0,.24,.05],L/1.16)
            image.paste(r.paint(i,0,close,C,L),(x,502))
            part=v.rows[max(0,(i-1)*v.steps+1):i*v.steps+1]
            depth=max(0,-min(q['gapMM'] for q in part))
            off=sum(t['impulse'] for t in v.gaps if i-1<t['timeFrame']<=i)
            label(x,735,'帧内入箱 %.2f mm'%depth,17,RED if depth else FG)
            label(x+C,735,'离箱冲量 %.2f N·s'%off,17,AMBER if off else MUTE,'rm')
        else:
            d.rectangle((x,106,x+C,712),fill=PANEL)
            label(x+C/2,371,'原片在 F%d 收势'%(v.n-1),22,FG,'mm')
            label(x+C/2,413,'右两列继续按各自原速播放',16,MUTE,'mm')
        d.rectangle((x,760,x+C-1,891),fill=PANEL)
        label(x+14,786,'全段最深入箱   %.2f mm'%(-v.peak['gapMM']),17,RED)
        label(x+C-14,786,'F%g'%v.peak['timeFrame'],16,MUTE,'rm')
        label(x+14,823,'离箱冲量占比   %.1f%%'%(100*v.share),17,AMBER)
        label(x+C-14,823,'箱子净移 %.0f mm'%v.travel[last],16,MUTE,'rm')
        label(x+14,860,'连续联合达标   %.1f ms'%v.strict['longestMS'],17,MINT)
        label(x+C-14,860,'%d 帧'%v.n,16,MUTE,'rm')
    label(16,918,'SDK 网格重放    ·    上排共用固定机位，下排跟随各版右脚    ·    离箱冲量按受力部位在子步两端均未贴箱统计，联合检查采用 1 毫米阈值',16,MUTE)
    return image

def render(folder,views,side,name,labels=titles):
    dest=folder/(name+'.mp4')
    n=max(v.n for v in views)
    fps=views[0].fps
    cam=camera(views,side,C,U)
    painters=[Raster(v) for v in views]
    dst=subprocess.Popen(['ffmpeg','-v','error','-nostdin','-n','-filter_threads','1','-threads','1',
        '-f','rawvideo','-pix_fmt','rgb24','-s',f'{W}x{H}','-r',str(fps),'-i','pipe:0','-an',
        '-vf','scale=out_color_matrix=bt709:in_range=full:out_range=tv,format=yuv420p',
        '-c:v','libx264','-threads','1','-crf','16','-preset','veryfast','-movflags','+faststart',
        '-colorspace','bt709','-color_trc','bt709','-color_primaries','bt709','-color_range','tv',dest],stdin=subprocess.PIPE)
    try:
        keyframes={math.ceil(v.peak['timeFrame']) for v in views}
        for i in range(n):
            im=paint(views,painters,cam,side,i,labels)
            dst.stdin.write(im.tobytes())
            if i in keyframes:im.save(folder/(name+str(i)+'.png'))
    finally:
        dst.stdin.close()
        for r in painters:r.close()
        require(dst.wait()==0,'帧未写完')
    stream=json.loads(subprocess.check_output(['ffprobe','-v','error','-threads','1','-count_frames',
        '-show_entries','stream=avg_frame_rate,nb_read_frames,width,height,duration','-of','json',dest]))['streams'][0]
    require(int(stream['nb_read_frames'])==n and stream['avg_frame_rate']==str(fps)+'/1'
        and abs(float(stream['duration'])-n/fps)<.0001,'帧数或帧率有误')
    print(name,stream,flush=True)
    return dict(stream=stream,sha=digest(dest),camera=[x.tolist() for x in cam])

if __name__=='__main__':
    target,*paths=map(Path,sys.argv[1:])
    require(len(paths)==6,'需要三个工程及各自复核目录')
    target.mkdir(parents=True,exist_ok=True)
    folder=Path(tempfile.mkdtemp(prefix='film-',dir=target))
    print(folder,flush=True)
    views,records=study(zip(paths[::2],paths[1::2]))
    print([x['share'] for x in records],flush=True)
    movies={name:render(folder,views,side,name) for side,name in [(1,'front'),(-1,'reverse')]}
    (folder/'film.json').write_text(json.dumps(dict(movies=movies,records=records),ensure_ascii=False),encoding='utf8')
