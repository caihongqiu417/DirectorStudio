"""Read only the measured geometry of reopened native packages."""
import subprocess as sp
from functools import lru_cache
from pathlib import Path
import json, os, sys, tempfile
from PIL import Image, ImageDraw, ImageFont
from verify import Shot, require, read, sha

W,H = 644,354
VIEW = (W*2+36,H*2+152)
BG,WHITE,SOFT,MINT = '#0e1923','#ebf2fa','#abc3d3','#64dec1'


@lru_cache(None)
def font(n):
    return ImageFont.truetype(str(Path(os.environ['WINDIR'])/'Fonts/msyh.ttc'),n)


def make(out,n,frames,folder):
    actions = {'action':'避让前后，演员横移 8 厘米'} if n=='4' else read(
        out.parents[2]/'grade/portui/run-BkltDR/results.json')['tests'][int(n)]
    shots = [Shot(out,n+'-'+v) for v in ['before','after']]
    require(shots[0].doc['shots']==shots[1].doc['shots'],'Camera mismatch')
    checks = [s.verify() for s in shots]
    fps,length = shots[0].fps,shots[0].frames
    target = folder/(n+'.mp4')
    args = ['node',str(Path(__file__).with_name('draw.mjs')),str(out),n,str(W),str(H),*frames]
    src = sp.Popen(args,stdout=sp.PIPE)
    dst = None
    if not frames:
        dst = sp.Popen(['ffmpeg','-v','error','-nostdin','-n','-f','rawvideo','-pix_fmt','rgb24',
            '-s',f'{VIEW[0]}x{VIEW[1]}','-r',str(fps),'-i','-','-an','-c:v','libx264','-crf','16',
            '-preset','veryfast','-threads','2','-pix_fmt','yuv420p','-movflags','+faststart',target],stdin=sp.PIPE)
    for t in map(int,frames or range(length)):
        image = Image.new('RGB',VIEW,BG)
        pen = ImageDraw.Draw(image)
        def text(x,y,s,px=16,c=WHITE,anchor='lm'):
            pen.text((x,y),s,fill=c,anchor=anchor,font=font(px))
        text(16,26,'山道排练    /    '+actions['action'],22)
        text(VIEW[0]-16,26,f'第 {t:03} 帧    /    {fps} 帧每秒    /    {length} 帧',17,SOFT,'rm')
        for i,shot in enumerate(shots):
            text(14+(W+12)*i,66,['原版','确认后'][i],18,[SOFT,MINT][i])
        for i in range(4):
            data = src.stdout.read(W*H*3)
            require(len(data)==W*H*3,'Incomplete picture')
            left,top = 12+(i%2)*(W+12),88+(i//2)*(H+10)
            image.paste(Image.frombytes('RGB',(W,H),data),(left,top))
            pen.rounded_rectangle((left+10,top+10,left+104,top+39),radius=5,fill=BG)
            text(left+57,top+24,'固定全身' if i<2 else '反面俯看',15,WHITE,'mm')
        y=VIEW[1]-34
        text(14,y,'播放器重开后逐帧采样    ·    蒙皮、道具、挂布和水面    ·    软件绘制',15,SOFT)
        text(VIEW[0]-14,y,f'{t/fps:04.2f} 秒',16,MINT,'rm')
        pen.rectangle((14,y+19,VIEW[0]-14,y+22),fill='#2b4253')
        pen.rectangle((14,y+19,14+int((VIEW[0]-28)*(t+1)/length),y+22),fill=MINT)
        if dst:
            dst.stdin.write(image.tobytes())
        if frames or t in [0,13,26,35,43,69,81,123]:
            image.save(folder/(n+f'-{t}.png'))
    require(src.wait()==0,'Rasterizer error')
    if dst:
        dst.stdin.close()
        require(dst.wait()==0,'Encoding failed')
        stats = json.loads(sp.check_output(['ffprobe','-v','error','-count_frames','-show_entries',
            'stream=avg_frame_rate,nb_read_frames,duration','-of','json',target]))['streams'][0]
        require(stats['avg_frame_rate']==str(fps)+'/1' and int(stats['nb_read_frames'])==length,'Time base')
        summary = dict(source=out.name,stats=stats,hash=sha(target),checks=checks)
        (folder/(n+'.json')).write_text(json.dumps(summary,ensure_ascii=False,indent=2),'utf8')


if __name__=='__main__':
    out=Path(sys.argv[1]).resolve(strict=True)
    folder=Path(tempfile.mkdtemp(prefix='movie-',dir=out))
    print(folder,flush=True)
    for n in sys.argv[2].split(','):
        make(out,n,sys.argv[3:],folder)
