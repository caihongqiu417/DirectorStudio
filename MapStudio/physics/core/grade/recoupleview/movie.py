"""Render three signed takes at work rate. No player, GPU or disk frame cache."""
import os
import sys
import json
import subprocess
from pathlib import Path
from tempfile import mkdtemp
from functools import lru_cache
from PIL import Image, ImageDraw, ImageFont

home = Path(__file__).resolve().parent
series, swing, checks, extra, output = map(Path, sys.argv[1:6])
ticks = sys.argv[6] if len(sys.argv)>6 else ''
output.mkdir(parents=True,exist_ok=True)
out = Path(mkdtemp(prefix='look-' if ticks else 'reel-',dir=output))
print(out,flush=True)
render = ['node','--v8-pool-size=1',str(home/'render.mjs'),*[str(x) for x in (series,swing,checks,extra)]]
if ticks:
    render.append(ticks)
W,H = 1740,900
bg='#0c1824'
text='#f4fbfe'
soft='#b6cbd6'
green='#81efce'
red='#ff8469'
blue='#76caff'
gold='#ffc486'
titles=['原版','侧移后重新推箱','按受力调整摆脚']
modes=['固定全身','鞋箱近景','背面全身']
bone={'Foot':'鞋','Shin':'小腿','Thigh':'大腿','Hand':'手','Forearm':'前臂'}

@lru_cache(None)
def font(size,bold=False):
    return ImageFont.truetype(str(Path(os.environ['WINDIR'])/'Fonts'/('msyhbd.ttc' if bold else 'msyh.ttc')),size)

def label(pen,x,y,s,size=20,color=text,anchor='lm',bold=False):
    pen.text((x,y),s,font=font(size,bold),fill=color,anchor=anchor)

def joint(name):
    for side,label in [('Right','右'),('Left','左')]:
        if name.startswith(side):
            return label+bone.get(name[len(side):],'侧')
    return '身体'

def image_page(meta,frame,pipe):
    w,h=meta['w'],meta['h']
    t,m=frame['tick'],frame['mode']
    img=Image.new('RGB',(W,H),bg)
    p=ImageDraw.Draw(img)
    label(p,22,34,'同场推箱',29,bold=True)
    label(p,184,35,f'{m+1} / 3    {modes[m]}',23,green,bold=True)
    label(p,440,35,'三版同步   ·   原速 24 帧 / 秒   ·   物理 192 次 / 秒',19,soft)
    label(p,W-20,34,f'F{t:03d}   /   F123',27,text,'rm',True)
    for i,part in enumerate(meta['parts']):
        x=20+(w+10)*i
        entry=part['chart'][t]
        p.rounded_rectangle((x,70,x+w-1,826),radius=10,fill='#172c3d')
        label(p,x+16,97,titles[i],23,[text,blue,green][i],bold=True)
        label(p,x+w-16,97,f"箱移 {entry['travel']/10:.1f} 厘米",20,soft,'rm')
        data=pipe.read(w*h*3)
        if len(data)!=w*h*3:
            raise RuntimeError('渲染中途缺帧')
        panel=Image.frombytes('RGB',(w,h),data)
        dot=frame['points'][i]
        if dot:
            a,b=dot
            if not 0<=a<w or not 0<=b<h:
                raise RuntimeError('穿箱位置不在画面内')
            d=ImageDraw.Draw(panel)
            for radius,col,stroke in [(16,'#481b1a',5),(16,'#ff684d',3),(4,'#fff9e2',3)]:
                d.ellipse((a-radius,b-radius,a+radius,b+radius),outline=col,width=stroke)
        img.paste(panel,(x,124))
        hit=entry['peak']>0
        label(p,x+16,736,
              f"{joint(entry['bone'])}穿箱  {entry['peak']:.2f} 毫米" if hit else '未测到穿箱',
              20,red if hit else soft,bold=hit)
        label(p,x+w-16,736,f"冲量 {entry['impulse']:.1f} 牛秒",19,
              green if entry['impulse']>0 else soft,'rm')
        label(p,x+16,775,f"全段最深  {max(row['peak'] for row in part['chart']):.1f} 毫米",17,soft)
        label(p,x+w-16,775,f"净移  {part['chart'][-1]['travel']/10:.1f} 厘米",17,soft,'rm')
        a,b=x+16,x+w-16
        line=lambda k:a+round((b-a)*k/(len(part['chart'])-1))
        p.rounded_rectangle((a,800,b,807),4,fill='#476273')
        for k,row in enumerate(part['chart']):
            if row['peak']>0:
                p.rectangle((line(k)-2,799,line(k)+2,808),fill=red)
        p.line((line(t),794,line(t),813),fill=text,width=3)
    label(p,22,849,'红圈标出当前整帧最深穿箱点，遮挡时也显示。数值为本帧区间峰值，红条标出发生穿箱的帧。',18,soft)
    label(p,22,880,'按排练角色蒙皮、箱轨与实测坡面重建。隐藏水面、布帘和远景，仅供动作复核。',17,soft)
    label(p,W-22,864,'离线重建    /    预览',20,gold,'rm',True)
    return img

with subprocess.Popen(render,stdout=subprocess.PIPE) as node:
    meta=json.loads(node.stdout.readline())
    assert (meta['w'],meta['h'])==(560,586)
    (out/'shot.json').write_text(json.dumps(meta,ensure_ascii=False),encoding='utf8')
    video=out/'compare.mp4'
    enc=None
    if not ticks:
        enc=subprocess.Popen(['ffmpeg','-hide_banner','-loglevel','error','-n','-f','rawvideo','-pix_fmt','rgb24',
            '-s',f'{W}x{H}','-framerate','24','-i','pipe:0','-filter_threads','1','-an','-c:v','libx264',
            '-threads','1','-pix_fmt','yuv420p','-preset','veryfast','-crf','17','-movflags','+faststart',str(video)],stdin=subprocess.PIPE)
    try:
        for angle in range(3):
            for t in meta['ticks']:
                frame=json.loads(node.stdout.readline())
                assert frame['tick']==t and frame['mode']==angle
                page=image_page(meta,frame,node.stdout)
                if enc:
                    enc.stdin.write(page.tobytes())
                else:
                    page.save(out/f'{angle}-{t}.jpg',quality=93)
        assert node.wait()==0
    finally:
        if enc:
            enc.stdin.close()
            assert enc.wait()==0

if not ticks:
    inspect=subprocess.check_output(['ffprobe','-v','error','-count_frames','-threads','1','-select_streams','v:0',
        '-show_entries','stream=nb_read_frames,avg_frame_rate,width,height,duration','-of','json',str(video)])
    stream=json.loads(inspect)['streams'][0]
    assert stream['avg_frame_rate']=='24/1' and int(stream['nb_read_frames'])==372
    assert (stream['width'],stream['height'],float(stream['duration']))==(W,H,15.5)
    (out/'decode.json').write_bytes(inspect)
    print(stream)
