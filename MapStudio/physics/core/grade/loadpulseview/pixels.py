"""Check the uncompressed reference crops and the decoded samples of both shots."""
from pathlib import Path
import json
import sys
import subprocess
from PIL import Image
from probe import np,read,need,sha


def compare(reference,film):
    previous,now=[read(folder/'film.json') for folder in (reference,film)]
    col,=[i for i,r in enumerate(previous['records'])if r['ref']==now['records'][0]['ref']]
    need(sha(reference/'film.json')==now['cameraSource'],'机位参照摘要不符')
    checked=[]
    differences=[]
    for angle in ('front','reverse'):
        old=previous['movies'][angle];new=now['movies'][angle]
        movie=film/(angle+'.mp4')
        need(sha(movie)==new['sha'] and old['camera']==new['camera'],'机位或片源不同')
        refs=sorted(set(new['stills']).intersection(old['stills']))
        need(refs,'缺少同帧图像')
        for name in refs:
            need(sha(reference/name)==old['stills'][name],'原对照片已变')
            with Image.open(reference/name)as p,Image.open(film/name)as q:
                for y,h in ((105,369),(480,236)):
                    def crop(im,index):
                        x=16+index*528
                        return im.crop((x,y,x+512,y+h)).tobytes()
                    need(crop(p,col)==crop(q,0),'同帧动态网格或投影发生变化')
                    checked.append([name,y])
        marks={int(Path(f).stem[len(angle):]):f for f in new['stills']}
        select='+'.join('eq(n\\,%d)'%n for n in sorted(marks))
        rgb=subprocess.check_output(['ffmpeg','-nostdin','-v','error','-threads','1','-filter_threads','1',
            '-i',movie,'-vf','select='+select+',scale=in_color_matrix=bt709:in_range=tv:out_range=full',
            '-fps_mode','passthrough','-c:v','rawvideo','-pix_fmt','rgb24','-threads','1','-f','rawvideo','pipe:1'])
        decoded=np.frombuffer(rgb,np.uint8).reshape(len(marks),1000,1600,3)
        for image,n in zip(decoded,sorted(marks)):
            f=marks[n]
            need(sha(film/f)==new['stills'][f],'源帧内容已变')
            with Image.open(film/f)as raw:
                delta=np.abs(image.astype(np.int16)-np.asarray(raw))
            # Allow RGB <-> YUV 4:2:0 and lossy H.264 coding differences.
            need(delta.mean()<3,'解码画面与未压缩样张不符')
            differences.append([f,float(delta.mean())])
    return dict(areas=checked,meanAbsRGB=differences)


if __name__=='__main__':
    old,film=map(Path,sys.argv[1:])
    data=compare(old,film)
    with (film/'pixels.json').open('x',encoding='utf8')as f:json.dump(data,f,indent=2)
    print(len(data['areas']),max(q[1] for q in data['meanAbsRGB']))
