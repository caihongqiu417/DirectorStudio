"""Compare captured and feedback audits without treating a fixed box path as success."""
import argparse
import json
from pathlib import Path


def load(folder, name):
    return json.loads((folder/(name+'.json')).read_bytes())


def compare(source, *trials):
    reference = load(source,'report')
    if reference['candidate'] is not None:
        raise ValueError('首份报告需要未调骨的原片')
    expected = load(source, 'loaded')
    reports = {}
    for folder in (source, *trials):
        data = load(folder,'report')
        if any(data[k] != reference[k] for k in ('source','id','boxId','trajectory','fps','hz')):
            raise ValueError('原作、轨道或时间基准不同')
        if folder != source and not data.get('sameBoxTrack'):
            raise ValueError('候选箱轨未验证')
        events = load(folder,'loaded')
        signature = lambda e: (e['joint'],e['timeFrame'],e['impulse'])
        if list(map(signature,events))!=list(map(signature,expected)):
            raise ValueError('冲量时刻或数值不匹配')
        frames = load(folder,'frames')
        between = load(folder,'intermediate')
        if len(frames) != data['frames']['samples'] or len(frames)+len(between) != data['sampled']['samples']:
            raise ValueError('采样数与报告不符')
        if any(r.get('differentFaces',0) for r in frames+between):
            raise ValueError('相交网格复核有差异')
        detached = [e for e in events if e['smallerGapMM']>0]
        risks = []
        if data['sampled']['inside']:
            risks.append('可见演员进入箱体')
        if detached:
            risks.append('有冲量的子步两端均见间隙')
        if not events:
            risks.append('未记录推箱冲量')
        reports[folder.name] = dict(candidate=data['candidate'], frameHits=data['frames']['inside'],
            sampledHits=data['sampled']['inside'],sampledClosest=data['sampled']['closest'],
            loaded=len(events),detached=len(detached),risks=risks,
            worstLoadedGapMM=max((e['smallerGapMM'] for e in detached),default=None))
    return dict(source=reference['source'],trajectory=reference['trajectory'],reports=reports)


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('reference',type=Path)
    p.add_argument('trials',type=Path,nargs='+')
    args=p.parse_args()
    print(json.dumps(compare(args.reference,*args.trials), indent=2, ensure_ascii=False))
