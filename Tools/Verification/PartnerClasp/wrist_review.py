"""在 Windows Player 的同一条双右手接触轨上，比较两档腕向与原动捕的完整关节运动。"""
import argparse
import json
import os
from pathlib import Path
import runpy
import subprocess
import tempfile

import numpy as np

TOOL=Path(__file__).resolve().parent
ROOT=TOOL.parents[2]


def rotation_angle(q,p):
    a=np.array([q[k] for k in 'xyzw'])
    b=np.array([p[k] for k in 'xyzw'])
    dot=abs(a@b)/(np.linalg.norm(a)*np.linalg.norm(b))
    return float(np.degrees(2*np.arccos(np.clip(dot,0,1))))


def summarize(rows,project):
    cue=project['contacts'][0]
    first=cue['start']
    held=first+cue['fadeIn']
    release=held+cue['hold']
    end=min(release+cue['fadeOut'],project['duration'])
    phases={'entry':range(max(first,1),held+1),'hold':range(max(held,1),release),'release':range(max(release,1),end)}
    readings={(r['mode'],r['actor'],r['f']):r for r in rows}
    modes=list(dict.fromkeys(r['mode'] for r in rows))
    summary={}
    for actor in project['actors']:
        name=actor['name']
        for mode in modes:
            result={}
            for phase,frames in phases.items():
                values={}
                for frame in frames:
                    current=readings[mode,name,frame]
                    last=readings[mode,name,frame-1]
                    measurements={
                        'worldStepDeg':rotation_angle(current['world'],last['world']),
                        'relativeStepDeg':rotation_angle(current['relative'],last['relative']),
                        'wristBendDeg':current['bend'],'elbowAngleDeg':current['elbow'],
                    }
                    if 'source' in modes:
                        source=readings['source',name,frame]
                        measurements['relativeToSourceDeg']=rotation_angle(current['relative'],source['relative'])
                    for key,value in measurements.items():
                        values.setdefault(key,[]).append((value,frame))
                result[phase]={k:{'median':round(float(np.median([v for v,f in data])),3),
                                  'max':round(max(data)[0],3),'atFrame':max(data)[1]}
                               for k,data in values.items()}
            summary[name+'/'+mode]=result
    return dict(fps=project['fps'],duration=project['duration'],contact=cue,phases={k:list(v)[::max(1,len(v)-1)] for k,v in phases.items()},actors=summary)


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--project',required=True,type=Path)
    parser.add_argument('--out',required=True,type=Path)
    parser.add_argument('--rows',type=Path,help='从本次 Player 先前写出的完整测量重新生成统计')
    parser.add_argument('--rolls',type=int,nargs='+',default=[90,120],help='要从头播放的附加握面角（度）')
    args=parser.parse_args()
    project=json.loads(args.project.read_text('utf-8-sig'))
    out=args.out.resolve()
    out.mkdir(parents=True,exist_ok=True)
    rows=args.rows or out/'wrist-rows.json'
    if args.rows is None:
        qa=runpy.run_path(str(TOOL.parent/'PoseTiming/verify.py'))
        grip=(TOOL.parent/'SurfaceGrip/GripProbe.cs').read_text('utf-8-sig')
        # 沿用蒙皮探针的真实指节识别，把当前手腕到中指根作为手掌纵向。
        grip=grip[:grip.index('// 独立 Player')]
        probe=(TOOL/'WristStudy.cs').read_text('utf8')
        with tempfile.TemporaryDirectory(prefix='DirectorWristStudy-') as scratch:
            work=Path(scratch)
            source=work/'WristStudy.cs'
            source.write_text(grip+probe[probe.index('public class WristStudy'):],'utf8')
            exe=qa['private_player'](ROOT/'Build/Windows/DirectorStudio.exe',work,
                                     Path('D:/ProgramFiles/Unity6.2/Editor/Data'),source)
            subprocess.run([exe,'-batchmode','-nographics','-logFile',out/'wrists-player.log',args.project.resolve()],
                           cwd=exe.parent,env=dict(os.environ,WRIST_ROWS=str(rows),WRIST_ROLLS=','.join(map(str,args.rolls))),timeout=1200,check=True)
    data=json.loads(rows.read_text('utf8'))['data']
    assert len(data)==len(project['actors'])*project['duration']*len({r['mode'] for r in data})
    result=summarize(data,project)
    (out/'wrist-summary.json').write_text(json.dumps(result,ensure_ascii=False,indent=2),'utf8')


if __name__=='__main__':
    main()
