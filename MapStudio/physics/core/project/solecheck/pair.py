"""Read-only comparison of two validated terrain captures by actor and part ID."""
import argparse
import json
from pathlib import Path

import numpy as np

from check import digest, load, mm, require


def read(play, build, takes, label):
    prefix = play/label
    plan = build/(label+'.plan.json')
    info, names, joints, _, actor, boots, _, windows = load(prefix, plan, takes/(label+'.take.json'))
    parts = json.loads(prefix.with_suffix('.json').read_bytes())['parts']
    data = np.memmap(prefix.with_suffix('.bin'), dtype='<f4', mode='r').reshape(info['frames'], -1, 3)
    offset = len(names)
    meshes = {}
    for part in parts:
        require(part['id'] not in meshes, '网格名称重复')
        meshes[part['id']] = (part['triangles'], data[:, offset:offset+part['count']])
        offset += part['count']
    info.update(actorPoints=actor.shape[1], actorHash=digest(actor.tobytes()), jointHash=digest(joints.tobytes()),
                shoePoints={side: len(indices) for side, (indices, _, _) in boots.items()})
    return info, names, joints, meshes, windows


def delta(a, b):
    movement = mm(a.astype(float)-b.astype(float)).max(axis=1)
    return dict(peakMM=movement.max(), tick=int(movement.argmax()))


def compare(a, b):
    left, anames, ajoints, aparts, awindows = a
    right, bnames, bjoints, bparts, bwindows = b
    require(all(left[k] == right[k] for k in ('actor','fps','frames')) and anames == bnames,
            '演员或时间基准不符')
    result = dict(left=left, right=right, joints=delta(ajoints, bjoints), sameSupport=awindows == bwindows, parts={})
    for name in sorted(aparts.keys() | bparts.keys()):
        if name not in aparts or name not in bparts:
            item = dict(comparable=False, reason='missing')
        else:
            f1, m1 = aparts[name]
            f2, m2 = bparts[name]
            if f1 != f2 or m1.shape != m2.shape or (name == left['actor'] and left['glb'] != right['glb']):
                item = dict(comparable=False, reason='different mesh or actor asset')
            else:
                item = dict(comparable=True, **delta(m1, m2))
        result['parts'][name] = item
    return result


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    for k in ('play', 'build', 'takes'):
        parser.add_argument(k, type=Path)
    parser.add_argument('labels', nargs=2)
    args = parser.parse_args()
    pair = compare(*(read(args.play, args.build, args.takes, label) for label in args.labels))
    print(json.dumps(pair, indent=2, allow_nan=False))
