from pathlib import Path
from PIL import Image,ImageDraw,ImageFont
import subprocess,sys,hashlib,json
base=Path(sys.argv[1]).resolve()
old=base/'分层对照';wide=base/'宽机位';out=base/'交付';out.mkdir(exist_ok=True)
font=ImageFont.truetype('C:/Windows/Fonts/msyh.ttc',19);rows=[]
def film(name,shots,count):
 w,h=640,360;label=Image.new('RGBA',(1280,count*(h+32)));p=ImageDraw.Draw(label);inputs=[]
 for i,(title,path) in enumerate(shots):
  x=i%2*w;y=i//2*(h+32);p.rectangle((x,y,x+w-1,y+31),fill=(28,29,32,255))
  p.text((x+10,y+2),title,font=font,fill='white');inputs+=['-framerate','24','-i',str(path)]
 labels=out/(name+'-字幕.png');label.save(labels)
 per=';'.join(f'[{i}:v]pad=iw:ih+32:0:32[v{i}]'for i in range(len(shots)))
 layout='[v0][v1]hstack[t]' if count==1 else '[v0][v1]hstack[top];[v2][v3]hstack[bot];[top][bot]vstack[t]'
 video=out/(name+'.mp4')
 cmd=['ffmpeg','-v','error','-y',*inputs,'-i',str(labels),'-filter_complex',per+';'+layout+f';[t][{len(shots)}:v]overlay[out]','-map','[out]','-frames:v','40','-c:v','libx264','-crf','17','-pix_fmt','yuv420p','-movflags','+faststart',str(video)]
 subprocess.run(cmd,check=True);subprocess.run(['ffmpeg','-v','error','-xerror','-i',str(video),'-f','null','-'],check=True)
 stats=json.loads(subprocess.check_output(['ffprobe','-v','error','-count_frames','-select_streams','v:0','-show_entries','stream=width,height,duration,avg_frame_rate,nb_read_frames','-of','json',str(video)]))['streams'][0]
 assert stats['nb_read_frames']=='40' and stats['avg_frame_rate']=='24/1'
 rows.append({'file':video.name,'sha256':hashlib.sha256(video.read_bytes()).hexdigest(),'stream':stats})
film('受力动作-同机位修改前后',[('改前 · Einar 接招',(old/'before-Einar'/'near1.0-%03d.png')),('改后 · 同一演员、动作与站位',(old/'after-Einar'/'near1.0-%03d.png'))],1)
film('受力动作-两位演员与落空',[('Einar 接招 · F9 格挡',wide/'Einar-near-%03d.png'),('同一片段 · 搭档移开',wide/'Einar-miss-%03d.png'),('交换演员 · Sintel 在 F10 受击',wide/'Sintel-near-%03d.png'),('交换演员 · 搭档移开',wide/'Sintel-miss-%03d.png')],2)
(out/'原速复拍.json').write_text(json.dumps(rows,ensure_ascii=False,indent=2),encoding='utf8')
