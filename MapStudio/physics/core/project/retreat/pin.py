"""Control trial: retain the shoulder orientation and test distal channels alone."""
from solver import *
def distal(sample,k):
    model=estimate(rows(sample,k),k)
    model[-1][:,:,:3]=0
    tests=[dict(tag='raw',ticks=model[1].tolist(),other=[],keys=[])]
    for n in range(4):
        for margin in [.55,1.3,2.25]:
            test=fit(model,n,margin)
            assert not any(j['joint'].endswith('Shoulder') for p in test['other'] for j in p['joints'])
            tests.append(test)
    return tests
if __name__=='__main__':
    src=local(sys.argv[1])
    tests={k:distal(src,k) for k in REFERENCE}
    out=run(local(read(src/'run.json')['engine']),tests,'distal')
    write(out/'scores.json',{k:scores(out,k) for k in tests})
