"""用两个导演角色的完整动捕回放检查推、拉、延后承重、走远和逆向拖动。"""
import json
import os
from pathlib import Path
import runpy
import subprocess
import tempfile

import numpy as np

tool = Path(__file__).resolve().parent
root = tool.parents[2]
out = root / 'Evidence/PartnerLoad'
source = root / 'Assets/StreamingAssets/Examples/MotionPartnerContact.director'
qa = runpy.run_path(str(tool.parent / 'PoseTiming/verify.py'))


def vec(row):
    return np.array([row[k] for k in 'xyz'])


def main():
    out.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='DirectorPartnerLoad-') as tmp:
        exe = qa['private_player'](root / 'Build/Windows/DirectorStudio.exe', Path(tmp),
                                   Path('D:/ProgramFiles/Unity6.2/Editor/Data'), tool / 'PartnerLoadProbe.cs')
        subprocess.run([exe, '-batchmode', '-force-d3d11', '-logFile', out / 'player.log', source],
                       cwd=exe.parent, env=dict(os.environ, DIRECTOR_LOAD_ROWS=str(out / 'rows.json')),
                       timeout=600, check=True)
    rows = json.loads((out / 'rows.json').read_text('utf-8'))['rows']
    index = {(r['mode'], r['frame'], r['reverse']): r for r in rows}
    frames = len(rows)//12
    assert len(index) == 12*frames and frames == json.loads(source.read_text('utf-8-sig'))['duration']
    metrics = {}
    for mode in ('pull','push','delayed','far-pull'):
        base = 'far-source' if mode=='far-pull' else 'source'
        strength, feet, reverse, idle = [], [], [], []
        for frame in range(frames):
            r=index[mode,frame,False]
            pair=index[base,frame,False]
            movement=[]
            for who in ('active','partner'):
                delta=vec(r[who]['hip'])-vec(pair[who]['hip'])
                movement.append(float(np.dot(delta,vec(r['away']))))
                if r['weight']==0:idle.append(np.linalg.norm(delta))
                for leg in ('left','right'):
                    feet.append(np.linalg.norm(vec(r[who][leg])-vec(pair[who][leg])))
                for joint in ('hip','left','right'):
                    reverse.append(np.linalg.norm(vec(r[who][joint])-vec(index[mode,frame,True][who][joint])))
            strength.append(movement)
        peak=np.max(np.abs(strength),axis=0) if mode=='far-pull' else np.max(np.array(strength)*(-1 if mode=='push' else 1),axis=0)
        metrics[mode]=dict(peakDirectionalHipMM=(peak*1000).tolist(),maxAddedAnkleDriftMM=1000*max(feet),
                           maxScrubDeltaMM=1000*max(reverse),maxHipOffsetOutsideLoadMM=1000*max(idle))
        if mode=='far-pull':assert max(peak)*1000<.2,metrics[mode]
        else:assert min(peak)*1000>12,metrics[mode]
        assert max(feet)*1000<1 and max(reverse)*1000<.5 and max(idle)*1000<.25,metrics[mode]
    for f in range(14,29):assert index['delayed',f,False]['weight']==0
    assert index['delayed',45,False]['weight']==index['pull',45,False]['weight']==1
    report=dict(fps=24,frames=frames,measures=metrics)
    (out/'summary.json').write_text(json.dumps(report,indent=2),'utf-8')
    print(json.dumps(report,indent=2))


if __name__=='__main__':main()
