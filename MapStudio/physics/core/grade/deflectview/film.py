"""Side-by-side full speed comparison of leg and body reblocking."""
import argparse,json,tempfile,subprocess,os
from pathlib import Path
from functools import lru_cache
from tracks import Image,np,Raster,require,here,tools,digest,pair,camera,basis
from PIL import ImageDraw,ImageFont

WIDTH,HEIGHT=1600,964
W,H,N=772,360,268
BG,FG,MUTE,PANEL='#0a141f','#ebf3fb','#acbfd2','#162839'
MINT,RED,AMBER,LINE='#73ead0','#ff9380','#ffd28e','#2a4358'

@lru_cache
def font(n):
    return ImageFont.truetype(str(Path(os.environ['WINDIR'])/'Fonts/msyh.ttc'),n)

def frame(views,renderers,cam,side,title,i,offset):
    a,b=views
    im=Image.new('RGB',(WIDTH,HEIGHT),BG)
    d=ImageDraw.Draw(im)
    def label(x,y,s,n=18,c=FG,anchor='lm'):
        d.text((x,y),s,font=font(n),anchor=anchor,fill=c)
    label(20,28,'推箱排练',25)
    label(148,29,title+'    /    '+('主面' if side==1 else '反面'),20,MINT)
    label(800,29,'骨盆横移   当前 %.0f mm     全程最大 %.0f mm'%(offset[i],max(offset)),19,FG,'mm')
    label(1580,29,f'原速   {a.fps} 帧/秒     F{i:03} / {a.n-1}',20,FG,'rm')
    d.line((20,54,1580,54),fill=LINE)
    focus=(a.focus[i]+b.focus[i])*.5+[0,.19,.06]
    near=(basis([.84,.4,-.6] if side==1 else [-.47,1.04,.80]),focus,N/1.12)
    for col,v in enumerate(views):
        x=20+788*col
        label(x,75,'重排落脚后' if col else '原走位',19,MINT if col else MUTE)
        label(x+W,75,'固定全身    箱子净移 %.0f mm'%v.travel[i],17,MUTE,'rm')
        im.paste(renderers[col].paint(i,0,cam,W,H),(x,96))
        label(x,478,'腿脚近景',17)
        label(x+W,478,'右鞋橙红    左鞋浅蓝',16,MUTE,'rm')
        im.paste(renderers[col].paint(i,0,near,W,N),(x,500))
        section=v.rows[max(0,(i-1)*v.steps+1):i*v.steps+1]
        force=sum(sum(q['impulse'].values()) for q in section)
        depth=max(0,-min(q['gapMM'] for q in section))
        d.rectangle((x,768,x+W-1,818),fill=PANEL)
        label(x+16,792,f'法向冲量   {force:.2f} N·s',18,AMBER if force else MUTE)
        label(x+250,792,f'帧内最深入箱   {depth:.2f} mm',18,RED if depth else MUTE)
        support='、'.join(s+'脚' for k,s in [('Left','左'),('Right','右')] if section[-1]['ground'][k].get('support'))
        label(x+W-16,792,'承重   '+(support or '换步'),17,FG,'rm')
        label(x,843,'入箱 > 5 mm',15,RED)
        label(x,871,'联合 ≤ 1 mm',15,MINT)
        start=x+133
        stop=x+W-2
        def px(j):
            return round(start+j*(stop-start)/(len(v.rows)-1))
        for y in (843,871):
            d.rectangle((start,y-5,stop,y+5),fill=LINE)
        for j,q in enumerate(v.rows):
            if q['gapMM']< -5:
                d.rectangle((px(max(0,j-1)),838,px(j),848),fill=RED)
        for u,z in v.strict['ranges']:
            d.rectangle((px(round(u*v.steps)-1),866,px(round(z*v.steps)),876),fill=MINT)
        at=px(i*v.steps)
        d.line((at,832,at,882),fill=FG,width=2)
        label(x,904,'全段峰值   %.2f mm'%max(0,-v.metrics['peak']['gapMM']),17,FG)
        label(x+W,904,'连续联合达标   %.1f ms'%v.strict['longestMS'],17,MINT,'rm')
    d.line((20,923,1580,923),fill=LINE)
    label(20,942,'SDK 排练网格重建    ·    近景共用两版右脚中点    ·    冲量及入箱按当前作品帧之前的 8 个物理步统计',15,MUTE)
    label(1580,942,'绿色要求受力、可见接触、承重、双腿无交线与全身入箱不超 1 mm',15,MUTE,'rm')
    return im

def export(folder,name,title,views,side,still):
    a,b=views
    cam=camera(views,side,W,H)
    offset=np.linalg.norm((a.pelvis-b.pelvis)[:,::2],axis=1)*1000
    dest=folder/(name+'.mp4')
    dst=None
    renderers=[Raster(v) for v in views]
    if not still:
        dst=subprocess.Popen(['ffmpeg','-v','error','-nostdin','-n','-filter_threads','1','-threads','1',
            '-f','rawvideo','-pix_fmt','rgb24','-s',f'{WIDTH}x{HEIGHT}','-r',str(a.fps),'-i','pipe:0','-an',
            '-vf','scale=out_color_matrix=bt709:in_range=full:out_range=tv,format=yuv420p',
            '-c:v','libx264','-threads','1','-crf','16','-preset','veryfast','-movflags','+faststart',
            '-colorspace','bt709','-color_trc','bt709','-color_primaries','bt709','-color_range','tv',dest],
            stdin=subprocess.PIPE)
    try:
        for i in still or range(a.n):
            img=frame(views,renderers,cam,side,title,i,offset)
            if dst:dst.stdin.write(img.tobytes())
            else:img.save(folder/(name+'-'+str(i)+'.png'))
    finally:
        for r in renderers:r.close()
        if dst:
            dst.stdin.close()
            require(dst.wait()==0,'编码失败')
    if still:return None
    stream=json.loads(subprocess.check_output(['ffprobe','-v','error','-threads','1','-count_frames',
        '-show_entries','stream=avg_frame_rate,nb_read_frames,width,height,duration,color_space,color_range',
        '-of','json',dest]))['streams'][0]
    require(stream['avg_frame_rate']==str(a.fps)+'/1' and int(stream['nb_read_frames'])==a.n and
        abs(float(stream['duration'])-a.n/a.fps)<.0001 and stream['color_space']=='bt709','帧数、帧率或色域有误')
    print(dest.name,dest.stat().st_size,flush=True)
    return dict(sha256=digest(dest),stream=stream,bytes=dest.stat().st_size,camera=[x.tolist() for x in cam])

def run():
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument('base',type=Path)
    cli.add_argument('out',type=Path)
    cli.add_argument('--pair',nargs=4,action='append',required=True,metavar=('标题','改动目录','原片审核','改动审核'))
    cli.add_argument('--still',nargs='+',type=int)
    args=cli.parse_args()
    args.out.mkdir(parents=True,exist_ok=True)
    folder=Path(tempfile.mkdtemp(prefix='still-' if args.still else 'film-',dir=args.out))
    print(folder,flush=True)
    report=dict(movies={},sources=[],code={f.name:digest(f) for f in
        (here/'tracks.py',here/'film.py',tools/'sustainview'/'raster.mjs',tools/'sustainview'/'source.py')})
    for i,(title,trial,old,new) in enumerate(args.pair):
        views=pair(args.base,Path(trial),Path(old),Path(new))
        a,b=views
        shifts=np.linalg.norm((a.pelvis-b.pelvis)[:,::2],axis=1)*1000
        report['sources'].append(dict(label=title,inputs=[v.reference for v in views],
            metrics=dict(frames=a.n,before=a.reference['source'],after=b.reference['source'],
                         peakShiftMM=shifts.max(),endShiftMM=shifts[-1],
                         travelMM=[v.travel[-1] for v in views],strictMS=[v.strict['longestMS'] for v in views])))
        for side,key in ((1,'side'),(-1,'other')):
            name=f'{i}-{key}'
            report['movies'][name]=export(folder,name,title,views,side,args.still)
        (folder/'film.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf8')

if __name__=='__main__':run()
