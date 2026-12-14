from solver import *

def refine(scan,k):
    groups=rows(scan,k)
    model=estimate(groups,k,read(scan/'seed.json')['delta'])
    source=read(scan/(k+'.plan.json'))['trials'][0]
    plans=[source]
    for n in range(4):
        for margin in [.2,.45,.8,1.15]:
            trial=fit(model,n,margin,refine=True)
            trial['other']=source['other']+trial['other']
            plans.append(trial)
    return plans
if __name__=='__main__':
    scan=local(sys.argv[1])
    tests={k:refine(scan,k) for k in REFERENCE}
    out=run(local(read(scan/'run.json')['engine']),tests,'refined')
    write(out/'scores.json',{k:scores(out,k) for k in tests})
