"""Two projections of the measured arm. No unmeasured body or surface animation."""
from fit import *
import subprocess
from PIL import Image,ImageDraw,ImageFont
from functools import lru_cache
@lru_cache
def font(size):
    return ImageFont.truetype('C:/Windows/Fonts/msyh.ttc',size)

def frames(audit,slow):
    for i,name in enumerate(['罗盘','青釉杯']):
        _,doc,cue,rows,arm=inputs(i)
        data=load(audit/f'{i}.json')
        states=load(ROOT/data['source']/f'{i}.states.json')['states']
        window={s['row']['tick']:s for s in states}
        c=xyz(rows[cue['frame']]['shoulders'][arm])
        center=c+np.array([.22,-.15,-.03])
        for t,before in enumerate(rows):
            if slow and t not in window:continue
            pic=Image.new('RGB',(1024,730),'#0c1621')
            d=ImageDraw.Draw(pic)
            dim='#a7bcd2'
            def text(x,y,s,col='#ecf2fb',size=17):
                d.text((x,y),s,font=font(size),fill=col,anchor='lt')
            text(20,16,name+'   /   递出手臂',size=25)
            text(383,20,'局部 0.25×' if slow else '原速 1×    24 fps',dim)
            text(834,18,f'F {t:02d} / {len(rows)-1}',size=22)
            for col,state in enumerate([before,window.get(t,before)]):
                x=18+504*col
                color=['#efad74','#64e1c1'][col]
                h=state['row']['hands'][arm]
                text(x,61,['交付落空版','保持肩腕，调整肘弯'][col],color,20)
                text(x+310,61,f"腕弯 {h['bend']:.1f}°",color,20)
                a,b,w,p=[xyz(v) for v in [state['shoulders'][arm],state['elbows'][arm],h['wrist'],h['palm']]]
                obj=xyz(state['row']['position'])
                for j,(title,u,v) in enumerate([('斜前方',unit(np.array([1.,0.,.25])),np.array([0.,1.,0.])),
                        ('俯视',np.array([1.,0.,0.]),np.array([0.,0.,1.]))]):
                    top=97+262*j
                    layer=Image.new('RGB',(484,252),'#142334')
                    pen=ImageDraw.Draw(layer)
                    def at(z):return (215+425*(z-center)@u,130-425*(z-center)@v)
                    for k in range(-12,13):
                        pen.line((215+k*42.5,0,215+k*42.5,252),fill='#1f3044')
                        pen.line((0,130+k*42.5,484,130+k*42.5),fill='#1f3044')
                    if col and t in window:
                        pen.line([at(a),at(xyz(before['elbows'][arm])),at(w)],fill='#835d46',width=4)
                    pen.line([at(a),at(b),at(w)],fill=color,width=6,joint='curve')
                    pen.line([at(w),at(p)],fill='white',width=5)
                    for point,r,tint in [(a,6,color),(b,9,color),(w,6,'white'),(obj,5,'#76a3fa')]:
                        q,r0=at(point)
                        pen.ellipse((q-r,r0-r,q+r,r0+r),fill=tint)
                    pic.paste(layer,(x,top))
                    text(x+12,top+12,title,dim,15)
                prev=rows[max(0,t-1)] if not col else window.get(t-1,rows[max(0,t-1)])
                step=mm(prev['elbows'][arm],state['elbows'][arm])
                rel=degrees(prev['row']['hands'][arm]['relative'],h['relative'])
                text(x,631,f'肘位移   {step:.1f} mm       相对前臂转角   {rel:.1f}°',color)
            text(18,681,'圆点为关节，白线为腕到掌心，蓝点为道具中心。右列仅叠加实采修正区间，其他帧沿用原轨。',dim)
            for _ in range(4 if slow else 1):yield pic
if __name__=='__main__':
    audit=(ROOT/sys.argv[1]).resolve(strict=True)
    assert audit.parent==ROOT
    out=create('film')
    for tag,slow in [('speed',False),('slow',True)]:
        args=['ffmpeg','-v','error','-threads','1','-filter_threads','1','-f','rawvideo','-s','1024x730','-pix_fmt','rgb24','-r','24',
          '-i','-','-c:v','libx264','-crf','16','-threads','1','-pix_fmt','yuv420p','-movflags','+faststart',str(out/f'{tag}.mp4')]
        with subprocess.Popen(args,stdin=subprocess.PIPE,creationflags=subprocess.CREATE_NO_WINDOW) as f:
            for p in frames(audit,slow):f.stdin.write(p.tobytes())
            f.stdin.close()
            assert f.wait()==0
