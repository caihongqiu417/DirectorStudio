"""Sequential full verification of a directory produced by the recoupling runner."""
import argparse
import json
from pathlib import Path
import re
import subprocess
import sys
from tempfile import mkdtemp

from compare import load


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source',type=Path)
    parser.add_argument('out',type=Path)
    args=parser.parse_args()
    source=args.source.resolve()
    expected=json.loads((source/'report.json').read_bytes())['results']
    args.out.mkdir(parents=True,exist_ok=True)
    directory=Path(mkdtemp(prefix='compare-',dir=args.out.resolve()))
    print(directory,flush=True)
    result={}
    for name in sorted(expected,key=lambda k:(k!='response',k!='reverse',k)):
        if not re.fullmatch(r'[a-zA-Z0-9_-]+',name):
            raise ValueError('试拍名称不合法')
        cmd=[sys.executable,'-B',str(Path(__file__).with_name('review.py')),
             str(source/(name+'.take.json')),str(directory),'--proof',str(source/(name+'.json'))]
        line=subprocess.check_output(cmd,encoding='utf8').splitlines()[0]
        folder=Path(line).resolve()
        if folder.parent!=directory:
            raise ValueError('核验目录不匹配')
        reduced=load(folder)
        if any(reduced[k]!=expected[name][k] for k in ('source','proof')):
            raise ValueError('交付摘要不匹配 '+name)
        result[name]=reduced
        with (directory/(name+'.json')).open('xb') as out:
            out.write((folder/'summary.json').read_bytes())
        print(name,folder.name,reduced['allPeak'],flush=True)
    with (directory/'index.json').open('x',encoding='utf8') as out:
        json.dump(result,out,indent=2,ensure_ascii=False,allow_nan=False)


if __name__=='__main__':
    main()
