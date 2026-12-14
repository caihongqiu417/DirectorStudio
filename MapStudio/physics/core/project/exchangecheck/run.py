"""One invocation per take pair, never writes into a capture directory."""
import argparse
from pathlib import Path
import subprocess
import tempfile
from scan import sample,run as scan,save,here,need,read,sha
from report import run as report
from witness import witness
from compare import compare
from delta import delta


def process(job,target,keys,control=None,plain=None,archive=None,movies=False):
    need(all(k.isascii() and k.isdigit() for k in keys) and len(set(keys))==len(keys),'Capture labels')
    need(not(control and (plain or archive)),'Do not compare a candidate as an original')
    need(not movies or control,'Choose the audited original before making comparison clips')
    target.mkdir(parents=True,exist_ok=True)
    out=Path(tempfile.mkdtemp(prefix='series-',dir=target))
    print(out,flush=True)
    if control:
        previous,reference=control
        for k in keys:
            a,b=sample(previous,k),sample(job,k)
            result=compare(a,b)
            need(read(reference/(k+'.json'))['receipt']==result['original'],'Wrong baseline report')
            save(out/(k+'.compare.json'),result)
            vertices=delta(previous,job,k,a,b,result)
            save(out/(k+'.delta.json'),vertices)
            print(k,'key checks',result['peak'],'inactive peak mm',vertices['maxInactiveMm'],flush=True)
    pairs=scan(job,out,keys,plain,archive)
    measured=report(job,pairs,out,keys)
    index=dict(pairs=pairs.name,report=measured.name,records={})
    for k in keys:
        evidence=witness(job,k,pairs)
        save(out/(k+'.cross.json'),evidence)
        result=read(measured/(k+'.json'))
        need(result['pairDigest']==evidence['pairDigest'],'Measurement changed during verification')
        index['records'][k]=dict(copy=result['receipt']['copy'],pairs=result['pairDigest'],
            report=sha(measured/(k+'.json')),probeCount=len(evidence['proof']))
        if control:
            index['records'][k].update(delta=sha(out/(k+'.delta.json')),compare=sha(out/(k+'.compare.json')))
    if movies:
        from film import record,compile_view
        views=Path(tempfile.mkdtemp(prefix='film-',dir=out))
        print(views,flush=True)
        env=compile_view(views)
        clips=[record(previous,reference,job,measured,k,views,env,None,None) for k in keys]
        save(views/'film.json',clips)
        subprocess.run(['node','--v8-pool-size=1',here/'check.mjs',views],check=True)
        index['film']=views.name
    save(out/'series.json',index)
    print(out/'series.json')
    return out


if __name__=='__main__':
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument('job',type=Path)
    cli.add_argument('target',type=Path)
    cli.add_argument('--plain',type=Path)
    cli.add_argument('--archive',type=Path)
    cli.add_argument('--before',type=Path,nargs=2,metavar=('SOURCE','REPORT'))
    cli.add_argument('--keys',nargs='+',default=['0','1'])
    cli.add_argument('--film',action='store_true')
    a=cli.parse_args()
    process(a.job.resolve(),a.target.resolve(),a.keys,a.before,a.plain,a.archive,a.film)
