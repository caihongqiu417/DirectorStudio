"""Replay two late knee releases on the same cameras as the earlier leg clearance film."""
import argparse
import json
from pathlib import Path
import subprocess
import sys
import tempfile

here=Path(__file__).resolve().parent
sys.path.insert(0,str(here.parent/'legclearview'))
from replay import (load,require,retrieve,digest,np,Raster,Image,ImageDraw,font,gap_label,
                    W,H,C,U,L,SHOTS,FG,BG,MUTE,PANEL,MINT,RED,LINE,AMBER,SKY,PEACH)

MARKS=(180,185)


def restore_camera(reference,base,clips):
    film=retrieve(reference,'film')
    require(any(log['ref']==base.reference for log in film['records']),'参照机位没有对应工程')
    cameras={}
    for _,name in SHOTS:
        ref=film['movies'][name]
        require(ref['sha']==digest(reference/(name+'.mp4')),'参照片源已变')
        config=ref['camera']
        frames=[]
        for key in ('full','close'):
            axes,focus,scale=config[key]
            axes,focus=np.array(axes),np.array(focus)
            require(axes.shape==(3,3) and np.allclose(axes.T@axes,np.eye(3))
                    and focus.shape==((3,) if key=='full' else (base.n,3)) and
                    np.isfinite(focus).all() and np.isfinite(scale) and scale>0,'机位参数无效')
            frames.append((axes,focus,scale))
        axes,focus,scale=frames[0]
        for v in clips:
            for layer in [v.box,v.body[0]]:
                xy=np.abs((layer-focus)@axes)[:,:,:2]*scale
                require(np.all(xy.max(axis=(0,1))<[C/2,U/2]),'已有全身机位裁切演员或箱子')
        cameras[name]=(frames,config)
    return cameras


def study(paths,reference):
    require(len(paths)==6,'需要三对完整工程与审核目录')
    for p,a in zip(paths[2::2],paths[3::2]):
        # This also reconstructs each proposal, confirms and undoes it in an
        # isolated session and checks every solver step against its saved data.
        subprocess.run(['node','--v8-pool-size=1',here.parent/'legmargin/verify.mjs',
                        paths[0].parent,paths[1],p.parent,a],check=True,stdout=subprocess.DEVNULL)
    views=[load(p,a) for p,a in zip(paths[::2],paths[1::2])]
    base,large,small=views
    require(base.n==186 and base.fps==24 and base.steps==8 and
            'legclear' in base.take['metadata'] and 'legmargin' not in base.take['metadata'],'非预期的腿部复核原件')
    stance,=[w for w in base.take['metadata']['grade']['supports'] if w['end']==base.n-1]
    require(stance['side']=='Right' and stance['start']<=MARKS[0],'末段承重窗与右腿标记不符')
    records=[]
    for v in views:
        require((v.n,v.fps,v.steps,v.mesh)==(base.n,base.fps,base.steps,base.mesh)
                and v.take['systems']==base.take['systems'] and np.array_equal(v.floor,base.floor)
                and np.array_equal(v.topology,base.topology),'场景、三角面或时基不一致')
        require(all(x['joints'][k][::2]==y['joints'][k][::2] for k in ('Pelvis','LeftFoot','RightFoot')
                for x,y in zip(v.after,base.after)),'骨盆或脚印发生水平偏移')
        v.move=np.linalg.norm((base.knee-v.knee)[:,::2],axis=1)*1000
        v.delta=np.linalg.norm((v.box.mean(1)-base.box.mean(1))[:,::2],axis=1)*1000
        first=next((i for i in range(v.n) if v.after[i]['joints']!=base.after[i]['joints']),None)
        v.settings={}
        v.title='原排练  ·  持续承压调整'
        if v!=base:
            meta=v.take['metadata']['legmargin']
            plan=meta['plan']
            require(meta['source']==base.reference['source'] and meta['proof']==base.reference['proof']
                    and plan['start']==first and plan['side']=='Right' and plan['end']==v.n-1
                    and v.after[:first]==base.after[:first],'调整范围或原片不符')
            v.settings={k:plan[k] for k in ['start','end','side','pullMM','exponent','hold','axis']}
            v.title='回收 %g 毫米  ·  指数 %g'%(plan['pullMM'],plan['exponent'])
        support=[r for r in v.rows if r['timeFrame']>=stance['start']]
        v.tail=min(support,key=lambda r:r['gapMM'])
        v.last=max(r['timeFrame'] for r in support if sum(r['impulse'].values())>1e-6)
        v.impulse=sum(sum(r['impulse'].values()) for r in support)
        peak=min(v.rows,key=lambda r:r['gapMM'])
        require(all(v.peak[k]==peak[k] for k in ('timeFrame','gapMM','bone','face')),
                '全段峰值与逐步记录不符')
        require(v.peak==base.peak and v.peak['bone']=='RightShin' and v.peak['gapMM']<0,
                '这组对照需要相同的未解决右胫穿箱峰值')
        records.append(dict(ref=v.reference,mesh=v.mesh,settings=v.settings,first=first,title=v.title,
                    kneePeakMM=float(v.move.max()),endDeltaMM=float(v.delta[-1]),peak=v.peak,
                    stance=stance,tail={k:v.tail[k] for k in ('timeFrame','bone','gapMM')},
                    lastLoaded=v.last,impulseNs=v.impulse,strictMS=v.strict['longestMS'],
                    shinThighMM={str(t):v.gaps[t].tolist() for t in (129,130,*MARKS)}))
    require(large.settings['pullMM']>small.settings['pullMM']>0 and
            large.settings['start']==small.settings['start']>base.peak['timeFrame'],'候选顺序或起始帧不符')
    return views,records,restore_camera(reference,base,views)


def paint(views,painter,cameras,name,tick):
    base=views[0]
    full,close=cameras[name][0]
    near=close[0],close[1][tick],close[2]
    pic=Image.new('RGB',(W,H),BG)
    d=ImageDraw.Draw(pic)
    def text(x,y,msg,n=17,color=FG,anchor='lm'):
        d.text((x,y),msg,font=font(n),fill=color,anchor=anchor)
    text(16,30,'推箱收势',25)
    text(148,31,'正面' if name=='front' else '反面',19,MINT)
    start=views[1].settings['start']
    text(788,31,'F%d 起收膝    /    浅蓝为右胫，橙红为右大腿    /    距离单位为毫米'%start,17,MUTE,'mm')
    text(W-16,31,f'原速 {base.fps} 帧/秒     F{tick:03d} / {base.n-1}',18,FG,'rm')
    d.line((16,57,W-16,57),fill=LINE)
    for j,v in enumerate(views):
        x=16+j*(C+16)
        text(x,81,v.title,20,FG if not j else MINT)
        text(x+C,81,'右膝水平改动 %.1f'%v.move[tick],16,MUTE,'rm')
        # Re-use a picture only when all moving vertices and the shadow anchors match.
        if not j or not (np.array_equal(v.body[0][tick],base.body[0][tick]) and
                         np.array_equal(v.box[tick],base.box[tick]) and
                         v.after[tick]['joints']==base.after[tick]['joints']):
            painter.clip=v
            pictures=(painter.paint(tick,0,full,C,U),painter.paint(tick,0,near,C,L))
        else:
            pictures=original
        if not j:original=pictures
        pic.paste(pictures[0],(x,105))
        pic.paste(pictures[1],(x,480))
        for k,(label,color) in enumerate((('右胫',SKY),('右大腿',PEACH))):
            text(x+249*k,743,label,19,color)
            gap,c=gap_label(v.gaps[tick,k])
            text(x+249*k+70,743,gap,19,c)
        d.rectangle((x,769,x+C-1,954),fill=PANEL)
        text(x+12,791,'末段整帧',15,MUTE)
        text(x+251,791,'右胫',15,SKY,'rm')
        text(x+C-14,791,'右大腿',15,PEACH,'rm')
        for row,t in enumerate(MARKS):
            y=820+row*29
            if tick==t:d.rectangle((x+3,y-13,x+C-4,y+13),fill=LINE)
            text(x+13,y,f'F{t}',17)
            for k,end in enumerate((251,C-14)):
                gap,c=gap_label(v.gaps[t,k])
                text(x+end,y,gap,17,c,'rm')
        d.line((x+12,872,x+C-14,872),fill=LINE)
        text(x+13,895,'末段最深 %.2f    F%g'%(-v.tail['gapMM'],v.tail['timeFrame']),16,RED)
        text(x+C-14,895,'箱末位偏差 %.1f'%v.delta[-1],16,FG,'rm')
        text(x+13,929,'末段冲量 %.2f N·s'%v.impulse,16,AMBER)
        text(x+C-14,929,'末次受力 F%g'%v.last,16,MUTE,'rm')
    text(16,976,'三版仍未解决    F%g 右胫最深入箱 %.2f 毫米'%(base.peak['timeFrame'],-base.peak['gapMM']),17,RED)
    text(W-16,976,'SDK 排练网格    /    沿用固定全身和右膝近景    /    峰值含每秒 192 次物理采样',16,MUTE,'rm')
    return pic


def record(folder,views,cameras,name):
    dest=folder/(name+'.mp4')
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
            image=paint(views,painter,cameras,name,t)
            process.stdin.write(image.tobytes())
            if t in (129,130,*MARKS):
                path=folder/(name+str(t)+'.png')
                image.save(path)
                stills[path.name]=digest(path)
    finally:
        process.stdin.close()
        painter.close()
        require(process.wait()==0,'视频未完成')
    stream=json.loads(subprocess.check_output(['ffprobe','-v','error','-threads','1','-count_frames',
        '-show_entries','stream=avg_frame_rate,nb_read_frames,width,height,duration,color_range,color_space',
        '-of','json',dest]))['streams'][0]
    require(int(stream['nb_read_frames'])==views[0].n and stream['avg_frame_rate']==str(views[0].fps)+'/1'
            and abs(float(stream['duration'])-views[0].n/views[0].fps)<.0001 and
            (stream['color_range'],stream['color_space'])==('tv','bt709'),'编码帧数、颜色或时基有误')
    print(name,stream,flush=True)
    return dict(stream=stream,sha=digest(dest),camera=cameras[name][1],stills=stills)


def verify(folder,records,cameras,watch,stamp):
    film=retrieve(folder,'film')
    require(film['records']==records and film['cameraSource']==stamp,'工程记录或机位来源不同')
    played=retrieve(folder/watch,'report')
    require(played['completed'] and not played['network'] and not played['errors'],'离线重播失败')
    for _,name in SHOTS:
        data=film['movies'][name]
        require(data['camera']==cameras[name][1] and data['sha']==digest(folder/(name+'.mp4'))
                and all(digest(folder/f)==value for f,value in data['stills'].items()),'机位或片源不符')
        item,=[r for r in played['movies'] if r['file']==name+'.mp4']
        require(item['ended'] and item['rate']==1 and item['fps']==records[0]['ref']['fps']
                and item['count']==item['observed']==186 and not item['dropped'] and
                not item['lateFrames'] and not item['missedCallbacks'],'原速重播有漏帧或迟帧')
    print(played['summary'])


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('out',type=Path)
    parser.add_argument('reference',type=Path)
    parser.add_argument('paths',type=Path,nargs=6)
    parser.add_argument('--watch',default='watch01')
    args=parser.parse_args()
    stamp=digest(args.reference/'film.json')
    views,records,cameras=study(args.paths,args.reference)
    if (args.out/'film.json').exists():
        verify(args.out,records,cameras,args.watch,stamp)
    else:
        args.out.mkdir(parents=True,exist_ok=True)
        folder=Path(tempfile.mkdtemp(prefix='film-',dir=args.out))
        print(folder,flush=True)
        print([r['shinThighMM'] for r in records],flush=True)
        movies={name:record(folder,views,cameras,name) for _,name in SHOTS}
        with (folder/'film.json').open('x',encoding='utf8') as file:
            json.dump(dict(cameraSource=stamp,records=records,movies=movies),file,allow_nan=False,ensure_ascii=False)
