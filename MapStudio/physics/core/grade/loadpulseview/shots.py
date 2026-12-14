"""Synchronous full-speed clips with signed distances and substep timelines."""
import argparse
import json
import sys
import tempfile
import subprocess
from pathlib import Path

from section import render
from probe import np,read,archive,sha,need
sys.path.insert(0,str(Path(__file__).resolve().parent.parent/'legmarginview'))
from record import restore_camera,verify
from replay import (load,Raster,Image,ImageDraw,font,gap_label,W,H,C,U,L,SHOTS,
                    FG,BG,MUTE,PANEL,MINT,RED,LINE,AMBER,SKY,PEACH)


def ranges(times,steps):
    out=[]
    for t in times:
        if not out or (t-out[-1][1])*steps>1:
            out.append([t,t,1])
        else:
            out[-1][1]=t
            out[-1][2]+=1
    return out


def study(paths,reference):
    cases=list(zip(paths[::3],paths[1::3],paths[2::3]))
    views=[load(take,audit) for take,audit,folder in cases]
    base=views[0]
    need((base.n,base.fps,base.steps)==(186,24,8) and
         'loadpulse' not in base.take['metadata'],'需要调整前的原排练')
    records=[]
    for k,(v,(take,audit,folder)) in enumerate(zip(views,cases)):
        need((v.n,v.fps,v.steps,v.mesh)==(base.n,base.fps,base.steps,base.mesh)
             and v.take['systems']==base.take['systems'] and np.array_equal(v.floor,base.floor)
             and np.array_equal(v.topology,base.topology),'动力学、场景网格或时基不同')
        need(v.take['metadata']['grade']['supports']==base.take['metadata']['grade']['supports'],
             '承重时段发生改动')
        a=read(folder/'report.json')
        need(a['source']==v.reference['source'] and a['proof']==v.reference['proof']
             and a['actorAsset']==read(audit/'summary.json')['actorAsset']
             and a['trajectory']==sha(take.with_name(take.name.replace('.take.json','.steps.json')))
             and all(a[key]==sha(folder/(key+'.json.gz')) for key in ('actors','trace')),
             '半帧数据与工程、审核或实际子步流不同')
        need((a['first'],a['last'],a['fps'],a['hz'])==(123,134,24,192),'快速段时间不符')
        v.title='原排练'
        options={}
        if k:
            meta=v.take['metadata']['loadpulse']
            need(meta['source']==base.reference['source'] and meta['proof']==base.reference['proof']
                 and meta['plan']['peak']['w']==dict(side='Right',start=a['first'],end=a['last']),
                 '原件、左右或作用时间不符')
            options=meta['plan']['options']
            need((options.get('minAdvance',0)>0)==(k==2),'右列需要限制膝部反转的方案')
            v.title='提前缓冲' if k==1 else '提前缓冲，限制膝部后退'
        v.move=np.linalg.norm((base.knee-v.knee)[:,::2],axis=1)*1000
        delta=np.linalg.norm((v.box.mean(1)-base.box.mean(1))[:,::2],axis=1)*1000
        v.trace=archive(folder/'trace.json.gz')
        need(len(v.trace)==(a['last']-a['first'])*v.steps+1,'子步缺失')
        v.cut=read(audit/'sustain.json')['windows']['cutoffNs']
        need(base.cut==v.cut and v.cut>0,'冲量门槛不同')
        for i,r in enumerate(v.trace):
            q=v.rows[a['first']*v.steps+i]
            r['ns']=sum(q['impulse'].values())
            need(r['time']==q['timeFrame'] and r['gapMM']==q['gapMM']
                 and abs(r['ns']-sum(x['impulse'] for x in r['contacts']))<1.e-6,
                 '子步时间、冲量或箱面距离不同')
        v.runs=ranges((r['time'] for r in v.trace if r['ns']>=v.cut),v.steps)
        v.focus=next(r for r in v.trace if r['time']==129.5)
        v.worst=min(v.trace,key=lambda r:r['gapMM'])
        need(min(r['gapMM'] for r in v.rows)==v.peak['gapMM'],'整段穿入峰值不一致')
        records.append(dict(ref=v.reference,settings=options,title=v.title,mesh=v.mesh,
             probe=sha(folder/'report.json'),endDeltaMM=float(delta[-1]),peak=v.peak,
             fullRuns=ranges((r['timeFrame'] for r in v.rows if sum(r['impulse'].values())>=v.cut),v.steps),
             cutoffNs=v.cut,runs=v.runs,sumNs=sum(q['ns'] for q in v.trace),
             focusMM=v.focus['sides']['RightShin']['gapMM'],
             midPeak={key:v.worst[key]for key in ('gapMM','bone','time')},
             loadedApart={key:q['loadedApart']for key,q in a['summary'].items()}))
    return views,records,restore_camera(reference,base,views)


def paint(views,painter,cameras,name,tick,scales):
    full,close=cameras[name][0]
    near=close[0],close[1][tick],close[2]
    pic=Image.new('RGB',(W,H),BG)
    d=ImageDraw.Draw(pic)
    def text(x,y,s,n=17,color=FG,anchor='lm'):
        d.text((x,y),s,font=font(n),fill=color,anchor=anchor)
    text(16,30,'推箱时的膝部接触',24)
    text(246,31,'正面' if name=='front' else '反面',18,MINT)
    text(810,31,'浅蓝为右小腿，橙红为右大腿    /    距离单位为毫米    /    三版均有穿入',17,MUTE,'mm')
    text(W-16,31,f'原速 24 帧/秒     F{tick:03d} / 185',18,FG,'rm')
    d.line((16,57,W-16,57),fill=LINE)
    for j,v in enumerate(views):
        x=16+j*(C+16)
        text(x,81,v.title,20,FG if not j else MINT)
        text(x+C,81,'右膝水平改动 %.1f'%v.move[tick],16,MUTE,'rm')
        painter.clip=v
        pic.paste(painter.paint(tick,0,full,C,U),(x,105))
        pic.paste(painter.paint(tick,0,near,C,L),(x,480))
        for k,(label,color) in enumerate((('右小腿',SKY),('右大腿',PEACH))):
            text(x+249*k,743,label,19,color)
            gap,c=gap_label(v.gaps[tick,k])
            text(x+249*k+80,743,gap,19,c)
        d.rectangle((x,769,x+C-1,954),fill=PANEL)
        text(x+14,791,'F129.5 右小腿入箱 %.2f'%(-v.focus['sides']['RightShin']['gapMM']),17,SKY)
        text(x+C-13,791,'连续受力 %d 步'%max(r[2] for r in v.runs),16,MINT,'rm')
        def u(t):return x+16+(C-32)*(t-123)/11
        for t in range(123,135):
            d.line((u(t),811,u(t),883),fill=LINE)
        for r in v.trace:
            f=u(r['time'])
            y=847-32*r['ns']/scales[0]
            z=847+32*max(0,-r['gapMM'])/scales[1]
            if y<847:d.line((f,y,f,847),fill=MINT,width=4)
            if z>847:d.line((f,847,f,z),fill=RED,width=4)
        d.line((u(123),847,u(134),847),fill=LINE)
        d.line((u(129.5),808,u(129.5),884),fill=AMBER,width=2)
        if 123<=tick<=134:d.line((u(tick),808,u(tick),884),fill=FG,width=2)
        text(x+14,902,'F123–134 最深 %.2f'%(-v.worst['gapMM']),16)
        text(x+C-14,902,'F%g'%v.worst['time'],16,MUTE,'rm')
        text(x+14,933,'全段最深 %.2f'%(-v.peak['gapMM']),16,RED)
        text(x+C-14,933,'F%g'%v.peak['timeFrame'],16,RED,'rm')
    text(16,976,'SDK 排练网格    /    图表仅看 F123–134，按 192 Hz 采样',16,MUTE)
    text(625,976,'向上为冲量（最高 %.1f N·s）'%scales[0],16,MINT)
    text(904,976,'向下为入箱（最深 %.1f mm）'%scales[1],16,RED)
    text(W-16,976,'黄线 F129.5    /    白线为当前帧',16,AMBER,'rm')
    return pic


def record(folder,views,cameras,name):
    dest=folder/(name+'.mp4')
    rows=[r for v in views for r in v.trace]
    scales=max(r['ns']for r in rows),-min(r['gapMM']for r in rows)
    painter=Raster(views[0])
    args=['ffmpeg','-v','error','-nostdin','-n','-threads','1','-filter_threads','1',
          '-f','rawvideo','-pix_fmt','rgb24','-s',f'{W}x{H}','-r',str(views[0].fps),'-i','pipe:0','-an',
          '-vf','scale=out_color_matrix=bt709:in_range=full:out_range=tv,format=yuv420p',
          '-c:v','libx264','-threads','1','-crf','16','-preset','veryfast','-movflags','+faststart',
          '-colorspace','bt709','-color_trc','bt709','-color_primaries','bt709','-color_range','tv',dest]
    process=subprocess.Popen(args,stdin=subprocess.PIPE)
    stills={}
    try:
        for t in range(views[0].n):
            image=paint(views,painter,cameras,name,t,scales)
            process.stdin.write(image.tobytes())
            if t in (126,127,129,130,150,185):
                path=folder/(name+str(t)+'.png')
                image.save(path)
                stills[path.name]=sha(path)
    finally:
        process.stdin.close()
        painter.close()
        need(process.wait()==0,'视频未完成')
    stream=json.loads(subprocess.check_output(['ffprobe','-v','error','-threads','1','-count_frames',
        '-show_entries','stream=avg_frame_rate,nb_read_frames,width,height,duration,color_range,color_space',
        '-of','json',dest]))['streams'][0]
    need(int(stream['nb_read_frames'])==views[0].n and stream['avg_frame_rate']==str(views[0].fps)+'/1'
         and abs(float(stream['duration'])-views[0].n/views[0].fps)<.0001 and
         (stream['color_range'],stream['color_space'])==('tv','bt709'),'编码帧数、颜色或时基有误')
    return dict(stream=stream,sha=sha(dest),camera=cameras[name][1],stills=stills)


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('out',type=Path)
    parser.add_argument('reference',type=Path)
    parser.add_argument('paths',type=Path,nargs=9)
    parser.add_argument('--watch',default='watch01')
    args=parser.parse_args()
    stamp=sha(args.reference/'film.json')
    views,records,cameras=study(args.paths,args.reference)
    if (args.out/'film.json').exists():
        need(sha(args.out/'half.png')==read(args.out/'film.json')['half'],'半帧剖面已变')
        verify(args.out,records,cameras,args.watch,stamp)
    else:
        args.out.mkdir(parents=True,exist_ok=True)
        folder=Path(tempfile.mkdtemp(prefix='film-',dir=args.out))
        print(folder,flush=True)
        render(folder/'half.png',129.5,[(v.title,take,probe)for v,take,probe in
                                      zip(views,args.paths[::3],args.paths[2::3])])
        movies={name:record(folder,views,cameras,name)for _,name in SHOTS}
        with (folder/'film.json').open('x',encoding='utf8')as f:
            json.dump(dict(cameraSource=stamp,records=records,movies=movies,half=sha(folder/'half.png')),
                      f,allow_nan=False,ensure_ascii=False)
