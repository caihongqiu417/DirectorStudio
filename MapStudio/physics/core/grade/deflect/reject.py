"""Locate disagreements between the two existing face tests. No pass is issued."""
import json
import os
from pathlib import Path
import sys
from tempfile import mkdtemp

for name in ('OPENBLAS_NUM_THREADS','OMP_NUM_THREADS','UV_THREADPOOL_SIZE'):
    os.environ[name]='1'

tool=Path(__file__).resolve().parents[2]/'project'/'bedcheck'
sys.path.insert(0,str(tool))
from run import js,run

take=Path(sys.argv[1])
bundle=js(tool/'replay.mjs',take,'--bed','--forces')
report,rows,_=run(bundle['data'],json.loads(take.read_bytes()))
differences=[dict(time=r['timeFrame'],count=r['differentFaces'],part=r['bone'],gap=r['gapMM'])
             for r in rows if r['differentFaces']]
if not differences:
    raise ValueError('未复现两种相交算法的分歧，需重做完整核验')
directory=Path(mkdtemp(prefix='reject-',dir=sys.argv[2]))
record=dict(source=report['source'],proof=report['proof'],accepted=False,rows=differences)
with (directory/'rejected.json').open('x',encoding='utf8') as file:
    json.dump(record,file,allow_nan=False,ensure_ascii=False)
print(directory,differences)
