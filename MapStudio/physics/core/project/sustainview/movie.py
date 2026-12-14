"""Render the two real approaches and paired torso responses without a player."""
import argparse,os,subprocess,json,tempfile
from pathlib import Path
from functools import lru_cache
from PIL import ImageDraw,ImageFont
from source import Image,Pair,Raster,basis,fixed,np,digest,require,here


WIDTH,HEIGHT=1640,988
FG,DIM,MINT,PEACH,RED='#ecf5fc','#afc3d5','#68e0c4','#ffcb8a','#ff9483'
BG,PANEL,LINE='#0b1520','#142536','#2a4154'
W,H,NEAR=792,398,286


@lru_cache
def font(size):
    return ImageFont.truetype(str(Path(os.environ['WINDIR'])/'Fonts/msyh.ttc'),size)


def picture(clip,raster,camera,side,label,t):
    image=Image.new('RGB',(WIDTH,HEIGHT),BG)
    pen=ImageDraw.Draw(image)
    def text(x,y,s,px=17,c=FG,anchor='lm'):
        pen.text((x,y),s,font=font(px),fill=c,anchor=anchor)
    def rule(x,y,w,color=LINE):
        pen.line((x,y,x+w,y),fill=color,width=1)
    f=clip.focus[t]
    text(20,29,'山道推箱',25)
    text(148,30,label+'   /   '+('固定侧面' if side==1 else '对侧俯看'),19,MINT)
    text(820,30,'排练网格    ·    同一走位与节奏    ·    比较受力后的上身动作',17,DIM,'mm')
    text(1620,30,f'原速   {clip.fps} 帧/秒      F{t:03} / {clip.n-1}',20,FG,'rm')
    rule(20,54,1600)
    axes,_,scale=camera
    zoom=NEAR/1.04
    torso=(axes,f['pelvis']+[0,.31,0],zoom)
    guide=round(194+((f['head']-torso[1])@axes)[0]*zoom)
    for v,x in enumerate((20,828)):
        text(x,77,['前倾关闭','前倾开启'][v],20,[DIM,MINT][v])
        text(x+W,77,'固定全身',16,DIM,'rm')
        image.paste(raster.paint(t,v,camera,W,H),(x,100))
        left=20+404*v
        text(left,526,['关闭   /   肩部放大','开启   /   肩部放大'][v],17,[DIM,MINT][v])
        image.paste(raster.paint(t,v,torso,388,NEAR),(left,548))
        for y in range(553,548+NEAR-4,10):
            pen.line((left+guide,y,left+guide,y+4),fill='#f6dca8')
    text(828,526,'鞋边跟拍   /   两版腿部与箱轨一致',17)
    text(1358,526,'右鞋',16,RED,'rm')
    text(1298,526,'左鞋',16,'#83cff5','rm')
    shoe=(basis([.56,.4,-1] if side==1 else [-.82,.43,-.78]),f['foot']+[0,.17,.08],NEAR/.79)
    image.paste(raster.paint(t,1,shoe,530,NEAR),(828,548))
    pen.rounded_rectangle((1374,548,1620,833),10,fill=PANEL)
    row=clip.log[t*clip.steps]
    section=clip.log[max(0,(t-1)*clip.steps+1):t*clip.steps+1]
    pressure=sum(sum(item['impulse'].values()) for item in section)
    worst=min(section,key=lambda r:r['gapMM'])
    inside=max(0.,-worst['gapMM'])
    metrics=[('上身角度差',f'{clip.angles[t]:.2f}°',MINT),('头部位移',f'{clip.shifts[t]:.1f} mm',MINT),
             ('法向冲量',f'{pressure:.2f} N·s',PEACH if pressure else DIM),
             ('帧内最深穿箱',f'{inside:.2f} mm',RED if inside>0 else DIM)]
    for i,(key,val,col) in enumerate(metrics):
        y=574+i*45
        text(1388,y,key,15,DIM)
        text(1607,y,val,18,col,'rm')
        rule(1388,y+23,217)
    support='、'.join(s+'脚' for k,s in [('Left','左'),('Right','右')] if row['ground'][k].get('support'))
    text(1388,754,'承重窗',15,DIM);text(1607,754,support or '换步',17,FG,'rm')
    text(1388,795,'冲量与穿箱取本帧之前',15,DIM)
    text(1388,815,f'的 {clip.steps} 个求解子步，首帧除外。',15,DIM)
    text(20,861,'虚线对应关闭前倾时的头部中心。头部位移和上身角度差来自两版骨点。',16,DIM)
    text(1620,861,'小间隙请看网格测量。出现冲量时，鞋面与箱面仍可能分离。',16,PEACH,'rm')
    start,end=140,1619
    for y,title,attr,color in [(897,'有冲量','impulse',PEACH),(929,'入箱','gapMM',RED)]:
        text(20,y,title,16,color)
        pen.rectangle((start,y-6,end,y+6),fill=LINE)
        n=len(clip.log)
        for i,r in enumerate(clip.log):
            if (sum(r[attr].values())>1.e-7 if attr=='impulse' else r[attr]<0):
                a=start+int((end-start)*i/n)
                b=start+int((end-start)*(i+1)/n)
                pen.rectangle((a,y-6,max(a,b-1),y+6),fill=color)
    pos=round(start+(end-start)*t/(clip.n-1))
    pen.line((pos,882,pos,945),fill=FG,width=2)
    for i in range(0,clip.n,clip.fps):
        x=round(start+(end-start)*i/(clip.n-1))
        if x>end-96:continue
        text(x,959,'F'+str(i),14,DIM,'mm')
    text(20,960,'作品帧',15,DIM)
    text(end,959,f'{clip.n/clip.fps:.2f} 秒',15,DIM,'rm')
    return image


def export(folder,clip,side,camera,name,label,only):
    out=folder/(name+'.mp4')
    fps=clip.fps
    renderer=Raster(clip)
    dst=None
    if not only:
        dst=subprocess.Popen(['ffmpeg','-v','error','-nostdin','-n','-filter_threads','1','-threads','1',
            '-f','rawvideo','-pix_fmt','rgb24','-s',f'{WIDTH}x{HEIGHT}','-r',str(fps),'-i','pipe:0','-an',
            '-vf','scale=out_color_matrix=bt709:in_range=full:out_range=tv,format=yuv420p',
            '-c:v','libx264','-threads','1','-crf','16','-preset','veryfast','-movflags','+faststart',
            '-colorspace','bt709','-color_trc','bt709','-color_primaries','bt709','-color_range','tv',out],stdin=subprocess.PIPE)
    try:
        for tick in only or range(clip.n):
            image=picture(clip,renderer,camera,side,label,tick)
            if dst:dst.stdin.write(image.tobytes())
            else:image.save(folder/(name+f'-{tick}.png'))
    finally:
        renderer.close()
        if dst:
            dst.stdin.close()
            require(dst.wait()==0,'编码失败')
    if not dst:return
    info=json.loads(subprocess.check_output(['ffprobe','-v','error','-threads','1','-count_frames',
        '-show_entries','stream=avg_frame_rate,nb_read_frames,width,height,duration,color_space,color_range',
        '-of','json',out]))['streams'][0]
    require(info['avg_frame_rate']==str(fps)+'/1' and int(info['nb_read_frames'])==clip.n and
            abs(float(info['duration'])-clip.n/fps)<.0001 and info['color_space']=='bt709' and info['color_range']=='tv',
            '输出帧数、时长、帧率或色域不匹配')
    print(name,out.stat().st_size,flush=True)
    return dict(sha256=digest(out),stream=info,bytes=out.stat().st_size)


def run():
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument('audits',type=Path)
    cli.add_argument('out',type=Path)
    cli.add_argument('--pair',action='append',nargs=3,required=True,metavar=('走位','前倾前工程','前倾后工程'))
    cli.add_argument('--still',nargs='+',type=int)
    args=cli.parse_args()
    clips=[Pair(args.audits,Path(a),Path(b)) for _,a,b in args.pair]
    require(all(c.n==clips[0].n and c.fps==clips[0].fps and c.clock==clips[0].clock for c in clips),'对照时基不同')
    args.out.mkdir(parents=True,exist_ok=True)
    folder=Path(tempfile.mkdtemp(prefix='still-' if args.still else 'film-',dir=args.out))
    print(folder,flush=True)
    report=dict(sources=[],movies={},cameras={},code={n:digest(here/n) for n in ('movie.py','raster.mjs','source.py')})
    for i,(label,_,_) in enumerate(args.pair):
        c=clips[i]
        report['sources'].append(dict(label=label,inputs=c.proof,metrics=c.compare))
    for side,view in [(1,'side'),(-1,'other')]:
        camera=fixed(clips,side,W,H)
        report['cameras'][view]=[v.tolist() for v in camera]
        for i,c in enumerate(clips):
            name=f'{i}-{view}'
            report['movies'][name]=export(folder,c,side,camera,name,args.pair[i][0],args.still)
            if not args.still:
                peak=c.compare['peakTick']
                delta=np.subtract(c.after[peak]['joints']['Head'],c.before[peak]['joints']['Head'])
                shift=(delta@camera[0])[:2]
                report['movies'][name].update(peakTick=peak,headShiftPx=(shift*camera[2]).tolist(),
                                               detailShiftPx=(shift*NEAR/1.04).tolist())
    (folder/'film.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf8')


if __name__=='__main__':
    run()
