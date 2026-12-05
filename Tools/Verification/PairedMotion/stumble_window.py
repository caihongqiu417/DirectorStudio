"""经实际片库菜单排入 22_12/23_12，冷重开工程所带的双 BVH。"""
import hashlib
import json
import os
from pathlib import Path
import runpy
import shutil
import tempfile
import time

from PIL import Image

tool=Path(__file__).resolve().parent;root=tool.parents[2]
lib=runpy.run_path(str(tool.parent/'RealPerformanceExample/window.py'))
out=root/'Evidence/PairedMotion/失足';out.mkdir(parents=True,exist_ok=True)
Desk,start,close,click=[lib[k] for k in ('Desk','start','close','click')]
take='失足 · 撞向同伴'

def read(path):return json.loads(path.read_text('utf-8-sig'))

def main():
    with tempfile.TemporaryDirectory(prefix='DirectorStumble-') as tmp:
        work=Path(tmp);exe=lib['launch'](work);target=work/'双人失足.director'
        target.write_text(json.dumps(dict(version=1,title='失足与同伴',fps=24,duration=48,actors=[],shots=[],stage=dict(set='Studio',weather='Clear',hour=14)),ensure_ascii=False),'utf8')
        report=out/'排演.json';os.environ['DIRECTOR_EXAMPLE_WINDOW']=str(report)
        run,win=start(exe,target,out/'排入.log');d=Desk(win,report)
        try:
            lib['stage'](d,work,take,'失足双人编排')
            for _ in range(240):
                saved=read(target)
                if len(saved.get('importedMotions',[]))==2:break
                time.sleep(.25)
            original=d.doc();assert len(original['actors'])==2 and original['duration']==62
            installed=read(root/'Assets/StreamingAssets/Examples/Motions/paired.json')['takes']
            selected=next(t for t in installed if t['name']==take);keys=[selected[k]['asset'] for k in 'ab']
            assert [a['actions'][0]['clip'] for a in saved['actors']]==keys
            for a in saved['actors']:
                q=a['actions'][0];assert q['start']==0 and q['length']==62 and len(a['path'])>2
            for key in keys:
                source=target.parent/'Motions'/(key[4:]+'.bvh');assert hashlib.sha256(source.read_bytes()).hexdigest()==key[4:]
            click(win,int(292+700*36.5/62),653);time.sleep(.4)
            png=out/'工作台.png';win.capture(png)
            with Image.open(png) as img:img.convert('RGB').save(tool/'同期失足工作台.jpg',quality=91)
        finally:close(run,win)
        # 新公司目录确保模型和动作缓存均为空；重开只带走普通工作台保存的作品和附件。
        data=exe.parent/'DirectorStudio_Data';cfg=data/'globalgamemanagers';raw=cfg.read_bytes()
        company=(data/'app.info').read_text('utf8').splitlines()[0];new=('Fresh'+company[5:]).encode()
        assert len(new)==len(company) and raw.count(company.encode())==1
        cfg.write_bytes(raw.replace(company.encode(),new));(data/'app.info').write_text(new.decode()+'\n导演片场\n','utf8')
        attached=work/'送来的作品';attached.mkdir();shutil.copy2(target,attached/target.name)
        for name in ['Models','Motions']:shutil.copytree(work/name,attached/name)
        # 删去此测试副本的内置 BVH，以便中途漏带附件时复开就会失败。
        for key in keys:(data/'StreamingAssets/Examples/Motions'/(key[4:]+'.bvh')).unlink()
        report=out/'复开.json';os.environ['DIRECTOR_EXAMPLE_WINDOW']=str(report)
        run,win=start(exe,attached/target.name,out/'冷重开.log');d=Desk(win,report)
        try:d.await_doc(lambda p:p==original)
        finally:close(run,win)
        result=dict(take=take,source=['22_12','23_12'],actors=[a['name'] for a in saved['actors']],motions=keys,
                    sourceFrames=[305,305],sourceHz=120,startSamples=[selected['firstA'],selected['firstB']],fps=24,
                    duration=saved['duration'],routeKeys=[len(a['path']) for a in saved['actors']],coldReopenedProjectIdentical=True)
        (tool/'同期失足回执.json').write_text(json.dumps(result,ensure_ascii=False,indent=2),'utf8');print(result)

if __name__=='__main__':main()
