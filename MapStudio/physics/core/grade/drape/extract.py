"""Pack the measured hand/actor positions and the actual indexed mesh for a private replay."""
import sys,json,tempfile
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[2]/'project/terrain'))
from verify import Shot,read,sha,require
import numpy as np


def extract(folder,label,dest):
    shot=Shot(folder,label)
    check=shot.verify()
    plan=shot.plan
    actor=plan['actor']
    model=shot.models[actor]
    names=plan['names']
    base=folder.parent/read(folder/'run.json')['build']
    record=next(item for item in read(base/'report.json') if item['label']==label)
    require((model.joints[model.faces]==model.joints[model.faces[:,:1]]).all(),'Only single-bone rehearsal faces')
    item=dict(actor=actor,source=record['digest'],package=sha(folder/(label+'.directorpack')),
              fps=shot.fps,frames=shot.frames,names=names,joints=model.joints.tolist(),
              triangles=model.faces.tolist(),errors=check)
    directory=Path(tempfile.mkdtemp(prefix='mesh-',dir=dest))
    model.actual.astype('<f4').tofile(directory/'actor.bin')
    item['binary']=sha(directory/'actor.bin')
    (directory/'actor.json').write_text(json.dumps(item,ensure_ascii=False),'utf8')
    print(directory,actor,shot.frames,model.actual.shape,check['skinMM'])


if __name__=='__main__':
    extract(Path(sys.argv[1]).resolve(strict=True),sys.argv[2],Path(sys.argv[3]).resolve(strict=True))
