"""Open the exported bytes in a fresh process and keep full forward skin captures."""
from probe import *
TOOLS=ROOT/'gripcheck/surface-qwmolubf'
def capture(machine,inputs,warmup=False):
    requests={}
    for k in read(inputs/'report.json'):
        d=doc(inputs/(k+'.directorpack'))
        c,=d['handoffs']
        requests[k]=[dict(tag='review',actor=c['giver'],side=c['giverHand'],ticks=list(range(d['duration'])))]
    return run(machine,requests,'mesh',inputs,warmup=warmup)
def tests(out):
    job=read(out/'run.json')
    assert job['kind']=='mesh' and job['nullGfx']
    for k,r in job['sources'].items():
        assert digest(out/(k+'.bin'))==r['vertices']
        assert digest(out/(k+'.states.json'))==r['states']
        n=len(read(out/(k+'.states.json'))['states'])
        for app,field,params in [
            ('Program','sweep',[out/(k+'.bin'),str(n)]),('Distance','distance',[out/k])]:
            result=subprocess.check_output(['dotnet',TOOLS/(app+'.dll'),*params],cwd=out)
            records=list(map(json.loads,result.splitlines()))
            write(out/(k+'.'+field+'.json'),records)
            if app=='Program':
                assert len(records)==n-1
                print(k,'events',[(a['tick'],len(a['rows'])) for a in records if a['rows']],flush=True)
            else:
                assert len(records)==n
                print(k,'held',records[0]['hands'][0]['skinMm'],flush=True)
if __name__=='__main__':
    tests(capture(local(sys.argv[1]),local(sys.argv[2]),'--warmup' in sys.argv))
