"""用独立 Player 验证跨镜头风格继承、局部覆盖及重新打开后的输出。"""
import argparse
import copy
import json
import os
import pathlib
import subprocess
import sys

from PIL import Image
import numpy as np

root = pathlib.Path(__file__).resolve().parents[1]
evidence = root / 'Evidence' / 'Looks'
evidence.mkdir(exist_ok=True)
exe = pathlib.Path(os.environ.get('DIRECTOR_TEST_PLAYER',root/'Build/Windows/DirectorStudio.exe'))

def color(r, g, b):
    return dict(r=r,g=g,b=b,a=1)

def look(warm=False):
    if warm:
        name='落日琥珀'
        dark, light, air = color(.28,.29,.47),color(.98,.56,.25),color(.68,.50,.36)
        values=[('Exposure',.02),('Contrast',.12),('Split',.4),('Saturation',.06)]
    else:
        name='海雾青灰'
        dark, light, air = color(.20,.41,.49),color(.81,.70,.50),color(.49,.55,.51)
        values=[('Exposure',.12),('Contrast',.10),('Saturation',-.20),('Split',.35)]
    return dict(name=name,protectSkin=.7,shadow=dark,highlight=light,airTint=air,
                atmosphere=.42,airDensity=.005 if warm else .008,environmentEV=.16 if warm else 0,
                nodes=[dict(kind=k,amount=v,enabled=True) for k,v in values])

def write(p, filename):
    path=evidence/(filename+'.director')
    path.write_text(json.dumps(p,ensure_ascii=False,indent=2),encoding='utf-8')
    return path

def documents():
    subprocess.run([sys.executable,str(root/'Tools'/'compare_stage.py')],check=True)
    p=json.loads((root/'Evidence'/'coastal-reference.director').read_text('utf-8'))
    p['title']='海港来信'
    p['actors'][0].update(name='领航员',asset='HarborPilot',yaw=156)
    for cam in p['shots'][1]['keys']:
        cam['aim']['y']=1.45
        cam['position']['y']=1.51
    p['actors'][1].update(name='海图绘师',asset='HarborScholar')
    p['shots'][2]['keys'][0]['aim']['y']=1.47
    # 三个镜头只变换机位，以相同光线检验从全景到特写的连续性。
    p['look']=look()
    cool=write(p,'海港来信')
    q=copy.deepcopy(p)
    q['shots'][1].update(overrideLook=True,look=look(warm=True))
    override=write(q,'单镜变暖')
    r=copy.deepcopy(p)
    r['look']=look(warm=True)
    warm=write(r,'全片变暖')
    return cool,override,warm

def render(path, frame, label, width, samples, dump=False):
    output=evidence/(label+'.png')
    log=output.with_suffix('.log')
    args=[str(exe),'-batchmode','-force-d3d11','-logFile',str(log),'--trace-still',
          str(path),str(output),'--frame',str(frame),'--width',str(width),
          '--bounces','5','--samples',str(samples)]
    if dump: args+=['--dump-hdr',str(root/'Evidence'/'portrait-hdr.f32')]
    p=subprocess.run(args,cwd=exe.parent,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
    if p.returncode or not output.exists():
        raise RuntimeError(log.read_text('utf-8',errors='replace')[-2600:])
    print(label,output.stat().st_size,flush=True)
    return np.asarray(Image.open(output).convert('RGB')).astype(np.float32)

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--portrait',action='store_true')
    parser.add_argument('--width',type=int,default=384)
    parser.add_argument('--samples',type=int,default=8)
    args=parser.parse_args()
    cool,override,warm=documents()
    if args.portrait:
        render(cool,64,'领航员-路径追踪',768,24,True)
    else:
        measures={}
        sheet=[]
        for frame in [0,64,95]:
            results=[render(path,frame,prefix+'-'+str(frame),args.width,args.samples)
                     for path,prefix in [(cool,'全片青灰'),(override,'仅第二镜暖'),(warm,'全片琥珀')]]
            def diff(a,b):return float(np.abs(a-b).mean())
            same,changed=(results[2],results[0]) if frame==64 else (results[0],results[2])
            measures[frame]={'expected_same_MAE':diff(results[1],same),'other_look_MAE':diff(results[1],changed)}
            sheet.append(results)
        (evidence/'继承检验.json').write_text(json.dumps(measures,indent=2),encoding='utf-8')
        print(measures,flush=True)
        if any(v['expected_same_MAE']>.02 or v['other_look_MAE']<.5 for v in measures.values()):
            raise RuntimeError('镜头风格继承与预期不符。')
        matrix=np.vstack([np.hstack([col[r] for col in sheet]) for r in range(3)]).astype('uint8')
        Image.fromarray(matrix).save(evidence/'跨镜头实测.png')
