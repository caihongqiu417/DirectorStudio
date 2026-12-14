"""Three physical replays using the prior two camera tracks."""
from pathlib import Path
import argparse,json,tempfile,subprocess
from audit import np,read,archive,sha,need
from shots import (load,restore_camera,verify,Raster,Image,ImageDraw,font,
                   W,H,C,U,L,SHOTS,FG,BG,MUTE,PANEL,MINT,RED,LINE,AMBER,SKY,PEACH)


def study(paths,reference):
    views=[]
    records=[]
    for k,(p,a,d) in enumerate(zip(paths[::3],paths[1::3],paths[2::3])):
        v=load(p,a)
        summary=read(d/'summary.json')
        need(summary['source']==v.reference['source']and summary['proof']==v.reference['proof']
             and summary['trajectory']==v.reference['verification']['steps']
             and summary['actorAsset']==v.reference['actorAsset']
             and summary['rows']==sha(d/'rows.json.gz'),'占积记录或工程不一致')
        if not k:
            base=v
            need((base.n,base.fps,base.steps)==(186,24,8) and 'legvolume' not in base.take['metadata'],
                 '需要调整前的 186 帧排练')
            v.title='原排练'
        else:
            need((v.n,v.fps,v.steps,v.mesh)==(base.n,base.fps,base.steps,base.mesh)
                 and v.take['systems']==base.take['systems'] and np.array_equal(v.floor,base.floor)
                 and np.array_equal(v.topology,base.topology),'三列动力学、场景网格或时基不同')
            meta=v.take['metadata']['legvolume']
            need(meta['source']==base.reference['source'] and meta['proof']==base.reference['proof'] and
                 v.take['metadata']['grade']['supports']==base.take['metadata']['grade']['supports'],
                 '动作依据或支撑时段不同')
            changed={q['n']for plan in meta['plans']for q in plan['vectors']}
            need(all(f==base.take['frames'][i]for i,f in enumerate(v.take['frames'])if i not in changed),
                 '未选中的帧发生改动')
            need((len(meta['plans'])==1)==(k==1),'按单段、多段的顺序提供工程')
            need(all(not plan['stance']for plan in meta['plans']),'需要摆腿方案')
            names=['左腿' if q['side']=='Left'else'右腿' for q in meta['plans']]
            v.title='只调整'+names[0]+'摆动' if k==1 else '依次调整'+'、'.join(names)+'摆动'
        v.samples=archive(d/'rows.json.gz')
        v.stats=summary['windows'][0]
        need(len(v.samples)==len(v.rows)==summary['count'] and
             all(r['t']==q['timeFrame']and r['gapMM']==q['gapMM'] and abs(r['ns']-sum(q['impulse'].values()))<1.e-6
                 for r,q in zip(v.samples,v.rows)),'时序、穿入深度或冲量不符')
        v.delta=np.linalg.norm((v.box.mean(1)-base.box.mean(1))[:,::2],axis=1)*1000
        v.graph=np.zeros(C-30)
        for row in v.samples:
            x=round((len(v.graph)-1)*row['t']/(v.n-1))
            v.graph[x]=max(v.graph[x],row['cc'])
        views.append(v)
        records.append(dict(title=v.title,ref=v.reference,audit=sha(d/'summary.json'),windows=summary['windows'],
                     marks=summary['marks'],endDeltaMM=v.delta[-1],strictMS=v.strict['longestMS']))
    return views,records,restore_camera(reference,base,views)


def scene(vs,painter,cameras,view,t):
    full,close=cameras[view][0]
    near=close[0],close[1][t],close[2]
    pic=Image.new('RGB',(W,H),BG)
    d=ImageDraw.Draw(pic)
    def text(x,y,s,n=17,color=FG,anchor='lm'):
        d.text((x,y),s,font=font(n),fill=color,anchor=anchor)
    text(16,30,'双腿进入箱内的体积',23)
    text(270,31,'正面' if view=='front' else '反面',18,MINT)
    text(812,31,'浅蓝为右小腿，橙红为右大腿    /    体积单位为立方厘米',17,MUTE,'mm')
    text(W-16,31,f'原速 24 帧/秒     F{t:03d} / 185',18,FG,'rm')
    d.line((16,57,W-16,57),fill=LINE)
    scale=max(v.graph.max()for v in vs)
    for j,v in enumerate(vs):
        x=16+j*(C+16)
        text(x,81,v.title,20,FG if not j else MINT)
        text(x+C,81,'箱心水平变化 %.1f 毫米'%v.delta[t],16,MUTE,'rm')
        painter.clip=v
        pic.paste(painter.paint(t,0,full,C,U),(x,105))
        pic.paste(painter.paint(t,0,near,C,L),(x,480))
        r=v.samples[t*v.steps]
        text(x,743,'左腿 %.2f'%r['leftCC'],18,FG)
        text(x+153,743,'右腿 %.2f'%r['rightCC'],18,FG)
        text(x+C-5,743,'去重后 %.2f'%r['cc'],19,RED if r['cc']>0 else FG,'rm')
        d.rectangle((x,769,x+C-1,954),fill=PANEL)
        text(x+14,791,'峰值 %.2f    F%g'%(v.stats['cc'],v.stats['peak']),17,RED)
        text(x+C-13,791,'累计 %.2f 立方厘米·秒'%v.stats['sumCCSeconds'],16,MINT,'rm')
        def u(f):return x+15+round((len(v.graph)-1)*f/(v.n-1))
        d.line((u(0),874,u(v.n-1),874),fill=LINE)
        for i,q in enumerate(v.graph):
            if q>0:d.line((x+15+i,874,x+15+i,874-64*q/scale),fill=PEACH)
        for f in (130,150.375):
            d.line((u(f),811,u(f),880),fill=AMBER)
        d.line((u(t),806,u(t),881),fill=FG,width=2)
        text(x+14,898,'F130    %.2f'%v.samples[130*v.steps]['cc'],16,AMBER)
        text(x+C-14,898,'F150.375    %.2f'%v.samples[round(150.375*v.steps)]['cc'],16,AMBER,'rm')
        text(x+14,933,'全段最深 %.2f 毫米'%v.stats['depth'],16,RED)
        text(x+C-14,933,'F%g'%v.stats['deepest'],16,RED,'rm')
    text(16,976,'排练网格    /    上排固定全身，下排同轨近景    /    只计双侧大腿和小腿，扣除重叠部分',16,MUTE)
    text(W-16,976,'图表按 192 Hz 采样，白线为当前帧    /    三版仍有穿入',16,MUTE,'rm')
    return pic


def movie(folder,views,cameras,name):
    dest=folder/(name+'.mp4')
    painter=Raster(views[0])
    command=['ffmpeg','-v','error','-nostdin','-n','-threads','1','-filter_threads','1',
          '-f','rawvideo','-pix_fmt','rgb24','-s',f'{W}x{H}','-r',str(views[0].fps),'-i','pipe:0','-an',
          '-vf','scale=out_color_matrix=bt709:in_range=full:out_range=tv,format=yuv420p',
          '-c:v','libx264','-threads','1','-crf','16','-preset','veryfast','-movflags','+faststart',
          '-colorspace','bt709','-color_trc','bt709','-color_primaries','bt709','-color_range','tv',dest]
    ff=subprocess.Popen(command,stdin=subprocess.PIPE)
    stills={}
    try:
        for t in range(views[0].n):
            image=scene(views,painter,cameras,name,t)
            ff.stdin.write(image.tobytes())
            if t in (129,130,149,150,151,180,185):
                path=folder/(name+str(t)+'.png')
                image.save(path)
                stills[path.name]=sha(path)
    finally:
        ff.stdin.close()
        painter.close()
        need(ff.wait()==0,'视频未完成')
    stream=json.loads(subprocess.check_output(['ffprobe','-v','error','-threads','1','-count_frames',
        '-show_entries','stream=avg_frame_rate,nb_read_frames,width,height,duration,color_range,color_space',
        '-of','json',dest]))['streams'][0]
    need(int(stream['nb_read_frames'])==views[0].n and stream['avg_frame_rate']==str(views[0].fps)+'/1'
         and abs(float(stream['duration'])-views[0].n/views[0].fps)<.0001 and
         (stream['color_range'],stream['color_space'])==('tv','bt709'),'编码帧数、颜色或时基不符')
    return dict(stream=stream,sha=sha(dest),camera=cameras[name][1],stills=stills)


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('out',type=Path)
    p.add_argument('reference',type=Path)
    p.add_argument('cases',type=Path,nargs=9)
    p.add_argument('--watch',default='watch01')
    args=p.parse_args()
    stamp=sha(args.reference/'film.json')
    views,records,cameras=study(args.cases,args.reference)
    if (args.out/'film.json').exists():verify(args.out,records,cameras,args.watch,stamp)
    else:
        args.out.mkdir(parents=True,exist_ok=True)
        folder=Path(tempfile.mkdtemp(prefix='film-',dir=args.out))
        print(folder,flush=True)
        movies={name:movie(folder,views,cameras,name)for _,name in SHOTS}
        with (folder/'film.json').open('x',encoding='utf8')as f:
            json.dump(dict(cameraSource=stamp,records=records,movies=movies),f,allow_nan=False,ensure_ascii=False)
