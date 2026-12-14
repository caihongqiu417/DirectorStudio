"""Re-run the original author stream through the existing ten-pair sweep."""
from samples import (HERE, sys, Path, controls, frames, need, tempfile, struct, json, save)
from measure import DOTNET, subprocess
sys.path.insert(0, str(HERE.parent/'holdfit'))
from audit import build


def baseline(root, out, k):
    doc, cue, rows, slots, copy, binary = controls(root,k)
    with subprocess.Popen([DOTNET/'dotnet.exe','check.dll',str(len(rows))],cwd=out,
                          stdin=subprocess.PIPE,stdout=subprocess.PIPE) as p:
        records = []
        for t,f in frames(root,k):
            p.stdin.write(struct.pack('<i',len(f.raw))+f.raw)
            p.stdin.flush()
            if not t:
                continue
            v = json.loads(p.stdout.readline())
            counts = {}
            for item in v['rows']:
                c = counts.setdefault(str(item['a'])+str(item['b']),[0,0,0])
                c[0] += int(item['start']>0)
                c[1] += int(item['between']>0)
                c[2] += int(item['between']<0)
            records.append(dict(tick=t-1,counts=counts))
            if t == len(rows)-1:
                need(not any(item['end'] for item in v['rows']), 'review the terminal frame separately')
        p.stdin.close()
        need(p.wait()==0,'sweep')
        save(out/(k+'.json'),records)


if __name__=='__main__':
    root = Path(sys.argv[1]).resolve(strict=True)
    out = Path(tempfile.mkdtemp(dir=root/'exchangefit',prefix='baseline-'))
    print(out,flush=True)
    build(out)
    for k in '01':
        baseline(root,out,k)
