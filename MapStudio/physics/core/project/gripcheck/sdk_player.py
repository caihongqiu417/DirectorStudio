from sample import setup,local,sys,sample,BASE,load
from dist import solve
if __name__=='__main__':
    originals=sorted((BASE/'review09').glob('*-avoid.directorpack'))
    engine=local(sys.argv[1]) if len(sys.argv)>1 else setup(True)
    assert load(engine/'version.json')['soft']
    track=local(sys.argv[2]) if len(sys.argv)>2 else None
    out=sample(engine,originals,track)
    if track:solve(out)
