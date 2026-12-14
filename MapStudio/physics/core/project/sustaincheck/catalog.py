"""Recheck recorded intervals and print one small comparison without writing files."""
import argparse
import json
from pathlib import Path
from assess import retrieve, audit, require, effect
from windows import measures, joint_windows


def inspect(folder):
    report,rows,events,ctl,cells,result=(retrieve(folder,k) for k in
        ('summary','rows','events','control','cells','sustain'))
    require(report['source']==ctl['source']==result['source'] and report['proof']==result['proof'],'摘要不一致')
    require(audit(folder,report,rows,events)==retrieve(folder,'detail'),'整面复核不一致')
    hz,fps=report['hz'],report['fps']
    profiles,points=measures(rows,events,hz,fps,ctl['mass'],ctl['gravity'])
    require(profiles==result['windows'],'冲量区间不一致')
    physical=effect(ctl,points,profiles,hz,fps)
    require(points==cells and physical==result['effect'],'配对对照不一致')
    strict=joint_windows(cells,rows,hz,fps,profiles['cutoffNs'])
    require(strict==retrieve(folder,'strict'),'多项联合复核不一致')
    detail=retrieve(folder,'detail')
    feet=list(report['soles'].values())
    return dict(folder=folder.name,source=report['source'],proof=report['proof'],
        samples=len(rows),frames=detail['frames'],separated=report['impulses']['directSeparatedSteps'],
        peak=detail['allPeak'],byJoint=detail['byJoint'],minGapMM=[v['minGap']['mm'] for v in feet],
        maxSupportMM=max(v['maxSupportGap']['mm'] for v in feet),maxDriftMM=max(v['maxDrift']['mm'] for v in feet),
        crossings={k:len(v) for k,v in report['crossings'].items()},
        longestMS={k:p['longestMS'] for k,p in profiles['all'].items()},
        strictMS={k:v['longestMS'] for k,v in strict.items() if k!='failed'},
        strict5=strict['5']['ranges'],deltaMM=physical['deltaMM'],resistance=physical['byJoint'])


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('folders',nargs='+',type=Path)
    parser.add_argument('--json',action='store_true')
    args=parser.parse_args()
    records=[inspect(d) for d in args.folders]
    if args.json:
        print(json.dumps(records,allow_nan=False,ensure_ascii=False))
    else:
        print('目录 | 最长受力 ms | 同时满足各项 5 mm / 3 mm / 1 mm 的最长时间 ms | 离箱步数 | 最深间隙 mm | 支撑离地 mm | 滑移 mm | 箱心对照差 mm')
        for r in records:
            values=[r['longestMS']['loaded'],*[r['strictMS'][k] for k in ('5','3','1')],r['separated'],
                    r['peak']['gapMM'],r['maxSupportMM'],r['maxDriftMM'],r['deltaMM']]
            print(r['folder'],*[round(x,3) for x in values],sep=' | ')
