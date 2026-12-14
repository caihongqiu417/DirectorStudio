"""Exercise real source pairings and reject a swapped walk, clock or audit."""
import argparse,json
from source import Path,read,match,compare


def check(audits,prior,final):
    folder=Path(audits)
    known={}
    for file in folder.glob('audit-*/summary.json'):
        known[json.loads(file.read_bytes())['source']]=file.parent
    def checked(t):
        from source import digest
        p=known[digest(t)]
        return read(t,p),p
    before,_=checked(Path(prior))
    after,p=checked(Path(final))
    result=compare(before,after)
    assert result['sameBox'] and result['sameContacts'] and result['maxLowerMM']==0
    assert match(Path(final),p)>0
    return before,after,p


def reject(operation):
    try:
        operation()
    except (AssertionError,ValueError) as err:
        return str(err)
    raise RuntimeError('不匹配的证据被接受')


if __name__=='__main__':
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument('--pair',action='append',required=True,nargs=3,metavar=('复核根目录','前倾前工程','前倾后工程'))
    opts=cli.parse_args()
    inputs=[check(*case) for case in opts.pair]
    if len({b[2]['source'] for a,b,d in inputs})!=len(inputs) or len(inputs)<2:
        raise ValueError('请提供两份或更多不同工程')
    errors=[]
    for i,(one,two,p) in enumerate(inputs):
        for k,(before,after,q) in enumerate(inputs):
            if i==k:continue
            final=Path(opts.pair[i][2])
            errors.append(dict(take=two[2]['source'],other=after[2]['source'],
                audit=reject(lambda:read(final,q)),activity=reject(lambda:match(final,q)),
                driver=reject(lambda:compare(before,two))))
    print(json.dumps(errors,ensure_ascii=False))
