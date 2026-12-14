"""Verify replay identity, exact visible GLB dimensions and all audit windows."""
import json
from pathlib import Path
from hashlib import sha256
import sys
import subprocess

from inspect_box import bed, check_box, need, tool
from catalog import inspect


def read(file):
    return json.loads(file.read_bytes())


def digest(file):
    return sha256(file.read_bytes()).hexdigest()


def confirm(take, review):
    meta = read(review/'bounds.json')
    need(take.name.endswith('.take.json'), '需要可编辑工程')
    proof = take.with_name(take.name.removesuffix('.take.json')+'.json')
    need(meta['complete'] and not meta['visibleMismatch'], '受检面不一致或验收未完成')
    row = inspect(review)
    for key, path in [('source',take), ('proof',proof)]:
        need(meta[key] == row[key] == digest(path), '原件与复核结果不对应')
    nominal = read(proof)['frames'][0]['box']['size']
    # The original independent observer uses the same exported GLB block.
    uri = (tool.parent/'terrain'/'geometry.mjs').as_uri()
    source = ("import {block} from "+json.dumps(uri)+";"
              "const raw=block('Box',JSON.parse(process.argv[1]),[.5,.5,.5]);"
              "process.stdout.write(Buffer.from(raw).toString('base64'))")
    encoded = subprocess.check_output(['node','--v8-pool-size=1','--input-type=module',
                                      '-e',source,json.dumps(nominal)])
    glb = bed.GLB(encoded)
    need(sha256(glb.raw).hexdigest() == meta['glb'], '复查网格已变化')
    need(check_box(glb, nominal).tolist() == meta['half'], '箱体可见边界不符')
    need(row['samples'] == meta['samples'] and row['peak']['gapMM'] == meta['visibleMinMM'],
         '复核次数或最深间隙不符')
    return dict(name=take.parent.name, review=review.name, source=meta['source'],
                proof=meta['proof'], glb=meta['glb'], samples=meta['samples'],
                mismatches=[v['time'] for v in meta['nominalMismatch']],
                after=len(meta['visibleMismatch']), peak=row['peak'],
                strictMS=row['strictMS'], loadedMS=row['longestMS']['loaded'],
                separated=row['separated'], driftMM=row['maxDriftMM'],
                supportMM=row['maxSupportMM'], minGapMM=row['minGapMM'],
                crossings=row['crossings'])


if __name__ == '__main__':
    args = [Path(path) for path in sys.argv[1:]]
    need(bool(args) and len(args)%2 == 0, '需要成对的工程和复核目录')
    print(json.dumps([confirm(take, review) for take, review in zip(args[::2], args[1::2])],
                     ensure_ascii=False, allow_nan=False, separators=(',',':')))
