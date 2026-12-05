"""复制指定的 Windows Player，在临时副本烘焙、回拖并比对 GPU 路径追踪与光栅画面。"""
import json
import os
from pathlib import Path
import sys
import tempfile

import numpy as np
from PIL import Image

ROOT=Path(__file__).resolve().parents[3]
sys.path.insert(0,str(ROOT/'Tools/Verification/PoseTiming'))
from verify import private_player,command


def main():
    stock,out=map(lambda arg:Path(arg).resolve(),sys.argv[1:3]);out.mkdir(parents=True,exist_ok=True)
    examples=ROOT/'Assets/StreamingAssets/Examples'
    doc=json.loads((examples/'PropPhysics.director').read_text('utf-8-sig'))
    # 保留落箱、运动与障碍的原始设置，只将验证摄影机转向木桌上的实际接点。
    shot=doc['shots'][0]['keys'][0]
    shot.update(position=dict(x=-1.24,y=1.35,z=2.22),aim=dict(x=-.08,y=.92,z=.06),focal=46,focus=2.4,aperture=16)
    with tempfile.TemporaryDirectory(prefix='DirectorSparks-') as name:
        work=Path(name);src=work/'impact.director';src.write_text(json.dumps(doc,ensure_ascii=False),'utf-8')
        exe=private_player(stock,work,Path('D:/ProgramFiles/Unity6.2/Editor/Data'),Path(__file__).with_name('ImpactProbe.cs'))
        command(exe,[src],out/'bake.log',dict(os.environ,SPARK_CASE=str(out)))
        result=json.loads((out/'checks.json').read_text('utf-8-sig'))
        for mode in ('on','off'):
            command(exe,['--trace-still',out/(mode+'.director'),out/('path-'+mode+'.png'),'--frame',str(result['sample']),
                         '--width','720','--height','404','--samples','24','--bounces','3','--no-denoise'],out/('path-'+mode+'.log'))
        for path in ('path','preview'):
            def img(mode):return np.asarray(Image.open(out/(path+'-'+mode+'.png')).convert('RGB')).astype('int16')
            delta=(img('on')-img('off')).max(axis=-1)
            pixels=int((delta>50).sum());result[path+'ChangedPixels']=pixels
            assert pixels>25,(path,pixels)
        (out/'report.json').write_text(json.dumps(result,ensure_ascii=False,indent=2),'utf-8')
        print(json.dumps(result,ensure_ascii=False,indent=2))


if __name__=='__main__':main()
