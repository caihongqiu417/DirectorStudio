"""Check the held arm, prop and transfer time before rendering each side."""
from pathlib import Path
import sys,subprocess,tempfile
here=Path(__file__).resolve().parent
sys.path.insert(0,str(here.parent))
from casttrial.film import record,film,save,need,read
import run

def render(host,target):
    prior=read(host/'selection.json')
    build=target/prior['build']
    rows=read(build/'selection.json')
    source=target.parent/'casttrial'
    series=source/'series-_w0s6fh0'
    baseline=series/read(series/'series.json')['report']
    controls=target.parent/'castinput'
    old=controls/'series-b8n580o5'
    original=old/read(old/'series.json')['report']
    audit=run.process(host,target,[str(i) for i in range(len(rows))],None,None,None,False)
    report=audit/read(audit/'series.json')['report']
    out=Path(tempfile.mkdtemp(prefix='film-',dir=audit))
    print(out,flush=True)
    env=film.compile_view(out)
    manifest=[]
    for i,row in enumerate(rows):
        parent,previous=(controls,original) if row['base']=='castinput' else (source,baseline)
        view=record(parent/row['host'],previous,host,report,str(i),out,env)
        check=read(out/f'{i}.compare.json')['details']
        need(not check['ownerChanged'] and not check['propChanged'] and
             check['peak']['targetErrorMm']['value']<.01,'Missed key or moved prop')
        print('additional differences',check['unexpectedHands'],check['outside'],flush=True)
        manifest.append(view)
    save(out/'film.json',manifest)
    subprocess.run(['node',here.parent/'exchangecheck/check.mjs',out],check=True)

if __name__=='__main__':render(*[Path(s).resolve(strict=True) for s in sys.argv[1:]])
