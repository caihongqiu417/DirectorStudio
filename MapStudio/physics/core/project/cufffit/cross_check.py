"""Compare the independent CPU vertex counts to the material-level arm scan."""
from probe import Path, sys, tempfile, read, save, need, sha
import gzip
import json
sys.path.insert(0,str(Path(__file__).resolve().parent.parent))
from armcover.summary import summarize, compare


def compare_scan(surface,verify,k):
    index, = [r for r in read(surface/'summary.json') if r['case']==k]
    case = surface/(k+'.cuff.json')
    need(index['sha']==sha(case),'changed result')
    audit = read(case)
    result = dict(case=k,surface=index['sha'])
    captures = []
    for tag,label,receipt,cap in [('previous','ex3','ex3','source'),('trial','measured','actual','arms')]:
        file = verify/(k+'-'+tag+'.json.gz')
        raw = json.loads(gzip.decompress(file.read_bytes()))
        need(raw['receipt']==audit[receipt] and raw['caps']['sha']==audit[cap]['sha'],'scan inputs')
        captures.append(raw)
        report,_ = summarize(raw)
        for item in audit['channels']:
            a = item['slot']
            for frame,row in zip(raw['samples'],item['frames'],strict=True):
                pair, = [v for v in frame['pairs'] if (v['a'],v['b'])==(a,a+4)]
                groups = {r['left']+'|'+r['right']:r['count'] for r in pair['contacts']}
                need(frame['tick']==row['tick'] and row[label]==groups,'different material counts')
        result[tag] = dict(sha=sha(file),checks=report['checks'])
    result['added'] = compare(*captures)
    print(k,'added',result['added'],'unresolved',result['trial']['checks']['wristJoin']['unresolved'])
    return result


if __name__=='__main__':
    surface,verify = [Path(p).resolve(strict=True) for p in sys.argv[1:]]
    out = Path(tempfile.mkdtemp(prefix='cross-',dir=surface.parent))
    print(out)
    save(out/'checks.json',[compare_scan(surface,verify,k) for k in '01'])
