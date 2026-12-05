"""同一 24 fps 时钟展示源骨、演员、接地、修正前后。源列只投影 BVH 数据。"""
import json
import subprocess
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
from measure import measure

root = Path(__file__).resolve().parents[3]
tool = Path(__file__).resolve().parent
runs = root / 'Evidence/MocapBody'
font = ImageFont.truetype('C:/Windows/Fonts/msyh.ttc', 17)
small = ImageFont.truetype('C:/Windows/Fonts/msyh.ttc', 14)
actors = ['Einar', 'Sintel']
sides = {'trunk': [(0,1),(1,2),(2,3),(3,4),(0,13),(0,16),(2,5),(2,9)],
         'left': [(5,6),(6,7),(7,8),(13,14),(14,15)],
         'right':[(9,10),(10,11),(11,12),(16,17),(17,18)]}
colours={'trunk':(234,230,222),'left':(114,207,222),'right':(243,167,118)}

def read(folder,actor,mode):
    return json.loads((runs/folder/(actor+'-'+mode)/'pose.json').read_text('utf-8-sig'))

def skeleton(row):
    img=Image.new('RGB',(448,448),(41,50,58));draw=ImageDraw.Draw(img)
    for y in range(44,448,45):draw.line((0,y,448,y),fill=(50,61,70))
    for x in range(44,448,45):draw.line((x,0,x,448),fill=(50,61,70))
    xy=[(round(v['x']*448),round((1-v['y'])*448)) for v in row['screen']]
    for name,segments in sides.items():
        for a,b in segments:draw.line((xy[a],xy[b]),fill=colours[name],width=4)
    for x,y in xy:draw.ellipse((x-3,y-3,x+3,y+3),fill=(238,230,219))
    draw.text((13,421),'左侧 / 青     右侧 / 橙',font=small,fill=(219,222,221))
    return img

def video(name,columns,headers):
    data={actor:read('final-pull',actor,'raw') for actor in actors}
    h=478;w=448;size=(len(columns)*w,len(actors)*h+32)
    args=['ffmpeg','-hide_banner','-loglevel','error','-y','-f','rawvideo','-pix_fmt','rgb24','-s',f'{size[0]}x{size[1]}',
          '-r','24','-i','pipe:0','-an','-c:v','libx264','-preset','fast','-crf','17','-pix_fmt','yuv420p','-movflags','+faststart',str(tool/(name+'.mp4'))]
    with subprocess.Popen(args,stdin=subprocess.PIPE) as mux:
        for f in range(len(data[actors[0]]['frames'])):
            sheet=Image.new('RGB',size,(26,28,31));draw=ImageDraw.Draw(sheet)
            for i,actor in enumerate(actors):
                for j,case in enumerate(columns):
                    if case=='source':image=skeleton(data[actor]['frames'][f])
                    else:
                        folder,mode=case.split('/')
                        with Image.open(runs/folder/(actor+'-'+mode)/f'{f:03}.png') as source:image=source.convert('RGB')
                    sheet.paste(image,(j*w,i*h+30))
                    draw.text((j*w+12,i*h+3),actor+'     '+headers[j],font=font,fill=(239,239,236))
            draw.text((14,2*h+3),f'CMU 18_04   /   120 Hz 实录   ·   24 fps 原速   ·   作品帧 {f:02} / 71',font=font,fill=(235,235,229))
            mux.stdin.write(sheet.tobytes())
            if f==19:sheet.save(runs/(name+'.jpg'),quality=90)
        mux.stdin.close()
        if mux.wait():raise RuntimeError('编码失败')

def evidence():
    cases={'pull/before':'base-pull','pull/raw':'final-pull','pull/after':'sole-pull','talk/before':'before-talk','talk/raw':'leg-talk','talk/horizontal':'final-talk','talk/after':'sole-talk'}
    details={}
    for key,folder in cases.items():
        details[key]={path.parent.name:measure(path) for path in (runs/folder).glob('*/pose.json')}
    for take in ('pull','talk'):
        for actor in actors:
            raw=details[take+'/raw'][actor+'-raw']
            test=details[take+'/after'][actor+'-supported']
            old=details[take+'/before'][actor+'-raw']
            window=max(old['footplants'],key=lambda p:p['targetDriftCM'])
            index=old['footplants'].index(window)
            assert test['rewindMM']<.1
            assert test['footplants'][index]['targetDriftCM']<raw['footplants'][index]['targetDriftCM']<window['targetDriftCM']
    details['inputs']={'fps':24,'pull':{'capture':'CMU 18_04','firstSeconds':0.18,'frames':72},'talk':{'capture':'CMU 18_08','firstSeconds':0.60,'frames':96},
        'formula':'Footplant: source ankle speed < 0.16 m/s and height below source ankle tenth percentile + 0.045 m for 4+ adjacent frames. Drift: max XZ displacement from interval entry in cm.'}
    (tool/'实测.json').write_text(json.dumps(details,ensure_ascii=False,indent=2),'utf-8')

def projects():
    import hashlib
    import zipfile
    for actor in actors:
        folder=runs/'sole-pull'
        doc=json.loads((folder/(actor+'-supported.director')).read_text('utf-8-sig'))
        # 模板利用客户端随附的电影选角，作品包仅随附自身的动捕与走位，避免重复发行两个大模型。
        doc['title']=actor+' · 同期拉拽承重排练'
        doc['publication']['description']='72 帧，24 fps。可改动作、走位、双脚贴地及机位。'
        doc['actors'][0]['asset']='casting:'+actor;doc['importedCast']=[]
        motion=doc['importedMotions'][0]
        name='Motions/'+motion['asset'][4:]+'.bvh'
        credit=(root/'Assets/StreamingAssets/Licenses/CMUStagePerformance.txt').read_bytes()
        contents={'project.director':json.dumps(doc,ensure_ascii=False,indent=2).encode(),
            name:(folder/name).read_bytes(),'Credits/CMU.txt':credit,
            '作品说明.txt':(doc['publication']['description']+' 模型使用客户端随附的 '+actor+'。\n'+doc['publication']['credits']).encode()}
        contents['package.sha256']=''.join(hashlib.sha256(data).hexdigest()+'  '+path+'\n' for path,data in contents.items()).encode()
        with zipfile.ZipFile(tool/(actor+'-承重排练.directorpack'),'w',zipfile.ZIP_DEFLATED) as writer:
            for path,data in contents.items():writer.writestr(path,data)

if __name__=='__main__':
    import argparse
    p=argparse.ArgumentParser();p.add_argument('target',choices=['source','before','measure','projects','all']);t=p.parse_args().target
    if t in ('source','all'): video('源骨架与双演员-原速',['source','final-pull/raw','sole-pull/supported'],['源动捕骨架','裸重定向','承重修正'])
    if t in ('before','all'): video('脚底修正前后-原速',['base-pull/raw','sole-pull/supported'],['调整前','调整后'])
    if t in ('measure','all'): evidence()
    if t in ('projects','all'): projects()
