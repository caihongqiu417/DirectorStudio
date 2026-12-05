"""从正式 Player 的私有副本读取三维蒙皮，验证罗盘、薄壁杯与倒拖后的接触。"""
from pathlib import Path
import json
import os
import shutil
import subprocess
import sys
import tempfile
from zipfile import ZipFile

import igl
import numpy as np
from igl.copyleft.cgal import intersect_other
import measure

TOOL=Path(__file__).resolve().parent
ROOT=TOOL.parents[2]
sys.path.insert(0,str(ROOT/'Tools/Verification/PoseTiming'))
from verify import private_player,command

def write(file,data):
    file.write_text(json.dumps(data,ensure_ascii=False,indent=2,default=lambda x:x.item()),'utf8')

def cases(out):
    examples=ROOT/'Assets/StreamingAssets/Examples'
    source=examples/'BvhExchange.director'
    old=subprocess.check_output(['git','show','93fcf77:'+source.relative_to(ROOT).as_posix()],cwd=ROOT)
    (out/'旧罗盘.director').write_bytes(old)
    shutil.copyfile(source,out/'罗盘.director')
    doc=json.loads(source.read_text('utf-8-sig'))
    model_dir=out/'Models';model_dir.mkdir(exist_ok=True)
    for folder in ('Motions','Models'):
        target=out/folder;target.mkdir(exist_ok=True)
        for f in (examples/folder).iterdir():
            if f.stem in str(doc):shutil.copyfile(f,target/f.name)
    with ZipFile(ROOT/'Tools/Guide/练习作品/自选握点·青釉杯.directorpack') as package:
        asset=json.loads(package.read('project.director').decode('utf-8-sig'))['props'][0]['asset']
        member='Models/'+asset.split(':')[1]+'.glb'
        (out/member).write_bytes(package.read(member))
    cue=doc['handoffs'][0];cup=next(p for p in doc['props'] if p['id']==cue['prop'])
    cup['asset']=asset;cup['scale']=dict(x=1.15,y=.82,z=1.41)
    for k in cup['motion']:k['scale']=cup['scale']
    # Unity 左手坐标：杯把最外缘位于负 X，另一只手贴对侧杯壁。
    for who,x in [('giver',-.071),('receiver',.040)]:
        p=dict(x=x,y=.051,z=0);cue['gripLocal' if who=='giver' else 'receiverGripLocal']=p
        socket=next(s for s in cup['sockets'] if s['id']==cue[who+'PalmSocket'])
        socket['position']=p
        cue[who+'ThumbSocket']=cue[who+'IndexSocket']=''
    write(out/'青釉杯.director',doc)
    return ['旧罗盘','罗盘','青釉杯']

def report(path):
    data=measure.metres(json.loads(path.read_text('utf-8-sig')))
    shells=measure.shapes(data['prop']);hands=[];report=[]
    for h in data['hands']:
        part=next(p for p in h['parts'] if 'skin' in p['material'].lower())
        v=measure.vec(part['positions']);f=np.array(part['indices']).reshape(-1,3)
        hands.append((v,f));geometry=measure.measure(h,shells,.0015)
        # 双向顶点至对方三角面的距离是最近皮面间隙的上界。
        gap=min(min(igl.point_mesh_squared_distance(v,sv,sf)[0].min(),
                    igl.point_mesh_squared_distance(sv,v,f)[0].min()) for sv,sf,_ in shells)
        report.append({k:geometry[k] for k in ('closedCrossingTriangles','openCrossingTriangles','insideAreaCm2','deepestSampleMm')})
        report[-1]['gapUpperBoundMm']=round(1000*np.sqrt(gap),3)
    return dict(frame=data['frame'],owner=data['owner'],handCrossings=len(intersect_other(*hands[0],*hands[1],True)[0]),hands=report)

def main():
    stock,out=map(lambda a:Path(a).resolve(),sys.argv[1:3])
    out.mkdir(parents=True,exist_ok=True);names=cases(out);listing=out/'cases.txt'
    listing.write_text('\n'.join(str(out/(n+'.director')) for n in names),'utf8')
    with tempfile.TemporaryDirectory(prefix='ExchangeQA-') as tmp:
        work=Path(tmp);combined=work/'SurfaceGripProbe.cs';using=[];body=[]
        for file in ['GripProbe.cs','GripChecks.cs']:
            for line in (TOOL/file).read_text('utf-8-sig').splitlines():
                if line.startswith('using '):
                    if line not in using:using.append(line)
                else:body.append(line)
        combined.write_text('\n'.join(using+body),'utf8')
        player=private_player(stock,work,Path('D:/ProgramFiles/Unity6.2/Editor/Data'),combined)
        command(player,[],out/'player.log',dict(os.environ,GRIP_EXCHANGE_CASES=str(listing),GRIP_EVIDENCE=str(out)))
    for name in names:
        before=json.loads((out/name/'mesh-63.json').read_text('utf-8-sig'))
        after=json.loads((out/name/'rewind.json').read_text('utf-8-sig'))
        error=max(np.linalg.norm(measure.vec(p['positions'])-measure.vec(q['positions']),axis=1).max()
                  for a,b in zip(before['hands'],after['hands']) for p,q in zip(a['parts'],b['parts']))
        print(name,'rewind mm',1000*error,flush=True)
        assert error<.0001,(name,error)
    results={n:[report(p) for p in sorted((out/n).glob('mesh-*.json'))] for n in names}
    write(out/'交接表皮复测.json',results)
    for name in names[1:]:
        for row in results[name]:
            assert row['owner']==('giver' if row['frame']<63 else 'receiver'),(name,row)
            if row['frame'] in (61,62,63,64,65):
                assert row['handCrossings']==0 and all(h['closedCrossingTriangles']+h['openCrossingTriangles']==0 for h in row['hands']),(name,row)
            if row['frame']==63:assert all(h['gapUpperBoundMm']<=3 for h in row['hands']),(name,row)
    print(out/'交接表皮复测.json')

if __name__=='__main__':main()
