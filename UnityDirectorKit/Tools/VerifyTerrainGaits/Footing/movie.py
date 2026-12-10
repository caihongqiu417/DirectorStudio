"""Synchronise the two original Player recordings to the test's 24-fps work clock."""
from pathlib import Path
import os,subprocess,sys,json
from PIL import Image,ImageDraw,ImageFont
root=Path(sys.argv[1]);report=json.loads((root/'result.json').read_text('utf8'))
font=ImageFont.truetype(str(Path(os.environ['WINDIR'])/'Fonts/msyh.ttc'),17)
cmd=['ffmpeg','-v','error','-y','-f','rawvideo','-s','1280x770','-pix_fmt','rgb24','-framerate','24','-i','pipe:0',
     '-c:v','libx264','-pix_fmt','yuv420p','-crf','16','-movflags','+faststart',
     '-metadata','artist=Blender Foundation / CMU Graphics Lab',
     '-metadata','comment=Einar Rig (CC BY 4.0), Blender Foundation. CMU Graphics Lab (NSF EIA-0196217). Quaternius (CC0).',
     str(root/'Footing-24fps.mp4')]
process=subprocess.Popen(cmd,stdin=subprocess.PIPE)
final='both' if (root/'both').is_dir() else 'after'
for i in range(97):
    frame=Image.new('RGB',(1280,770),'#15232b');draw=ImageDraw.Draw(frame)
    for n,mode in enumerate(('before',final)):
        src=Image.open(root/mode/f'{i:04d}.png').convert('RGB');frame.paste(src,(640*n,0))
        close=Image.open(root/(mode+'-detail')/f'{i:04d}.png').convert('RGB');frame.paste(close,(640*n,410))
        index = 194*(2 if mode=='both' else n)+2*i
        a,b=report['rows'][index:index+2]
        label='原步态' if not n else ('落脚与停步朝向' if mode=='both' else '按落脚调整')
        draw.text((n*640+12,368),f'{label}　{100*a["gap"]:+.1f} / {100*b["gap"]:+.1f} cm　左 / 右靴底至地面',font=font,fill='white')
    draw.text((1150,368),f'{i:02d} 帧 / 24 fps',font=font,fill='white')
    if i in (1,76):frame.save(root/f'pose-{i:02d}.jpg',quality=93)
    process.stdin.write(frame.tobytes())
process.stdin.close();assert process.wait()==0
