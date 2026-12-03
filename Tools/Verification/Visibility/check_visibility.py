"""复拍包内罗盘和铜饰的遮挡、部分出画和完全出画。由实际摄影视口输出深度监看。"""
import argparse,copy,hashlib,json,re,shutil,subprocess
from pathlib import Path
root=Path(__file__).resolve().parents[3]
p=argparse.ArgumentParser(description=__doc__);p.add_argument('player',type=Path);p.add_argument('out',type=Path);p.add_argument('--scene',type=Path,action='append',default=[])
args=p.parse_args();exe=args.player.resolve();out=args.out.resolve();out.mkdir(parents=True,exist_ok=True)
base=root/'Assets/StreamingAssets/Examples';results={}
def prepare(source,name,change=lambda d:None):
    d=json.loads(source.read_text('utf-8-sig'));change(d)
    text=json.dumps(d,ensure_ascii=False,indent=2)
    for typ,sha in set(re.findall(r'(glb|bvh):([0-9a-f]{64})',text)):
        rel=Path('Models' if typ=='glb' else 'Motions')/(sha+'.'+typ)
        (out/rel).parent.mkdir(exist_ok=True)
        if not (out/rel).exists():shutil.copyfile(source.parent/rel,out/rel)
    if (source.parent/'LookMedia').exists():
        for relative in re.findall(r'LookMedia/[^"\\]+',text):
            if (source.parent/relative).exists():
                (out/relative).parent.mkdir(exist_ok=True);shutil.copyfile(source.parent/relative,out/relative)
    path=out/(name+'.director');path.write_text(text,'utf8');return path
def run(doc,id,frame):
    name=doc.stem;img=out/(name+'.png');log=out/(name+'.log')
    before=hashlib.sha256(doc.read_bytes()).hexdigest()
    proc=subprocess.run([str(exe),'-batchmode','-force-d3d11','-logFile',str(log),'--prop-visibility',str(doc),str(img),'--prop',id,'--frame',str(frame)],cwd=exe.parent,timeout=90)
    if proc.returncode!=0:raise RuntimeError(log.read_text('utf8',errors='replace')[-1500:])
    assert hashlib.sha256(doc.read_bytes()).hexdigest()==before
    metrics=json.loads(img.with_suffix('.json').read_text('utf-8-sig'));assert metrics['frame']==frame and metrics['prop']==id
    assert 'restored=0' in log.read_text('utf8',errors='replace')
    results[name]=metrics;print(name,metrics['status'],metrics['projectedPixels'],metrics['visiblePixels'],flush=True)
    return metrics
def controls(kind):
    def change(doc):
        selection=doc['props'][0];selection['position']['x']=0
        doc['props']=[selection];doc['shots']=doc['shots'][:1]
        if kind in ('blocked','partial'):
            cover=copy.deepcopy(selection);cover['id']='occluder';cover['position'].update(z=.80,x=0 if kind=='blocked' else .40);doc['props'].append(cover)
        elif kind=='outside':selection['position']['x']=30
        elif kind=='edge':selection['position']['x']=.99
    return change
for mode in ['clear','partial','blocked','outside','edge']:
    run(prepare(base/'BrushedCopper.director',mode,controls(mode)),'horizontal',24)
for i,path in enumerate(args.scene or [base/'BvhExchange.director']):
    run(prepare(path,'take-'+str(i)+'-'+path.stem),'compass',82)
(out/'实拍汇总.json').write_text(json.dumps(results,ensure_ascii=False,indent=2),'utf8')
clear=results['clear'];partial=results['partial'];blocked=results['blocked'];outside=results['outside']
assert clear['visiblePixels']==clear['projectedPixels']>100
assert 0<partial['visiblePixels']<partial['projectedPixels']==clear['projectedPixels']
assert blocked['visiblePixels']==0 and blocked['projectedPixels']==clear['projectedPixels']
assert outside['projectedPixels']==0 and outside['entirelyOutside']
assert results['edge']['touchesLeft'] or results['edge']['touchesRight']
