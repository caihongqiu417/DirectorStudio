from sample import setup,sample,local,sys,BASE,load
from dist import solve

if __name__=='__main__':
    plan=local(sys.argv[1])
    private=local(sys.argv[2]) if len(sys.argv)>2 else setup(True)
    assert load(private/'version.json')['soft']
    tests=[plan/r['name'] for r in load(plan/'plans.json') if r['weight']==.85]
    originals=sorted((BASE/'review09').glob('*-avoid.directorpack'))
    assert len(tests)==len(originals)
    solve(sample(private,originals+tests))
