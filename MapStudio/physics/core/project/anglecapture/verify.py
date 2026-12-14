"""Recheck the isolated Player output and export measured SDK actors without launching Unity."""
from pathlib import Path
import argparse
import hashlib
import json

from capture import ASSEMBLY, fixtures, read, require, save, sha, local, HERE

DIGITS = ('Thumb', 'Index', 'Middle', 'Ring', 'Little')
SLOTS = [f'{finger}.{segment}' for finger in range(5) for segment in range(3)]


def vector(p):
    return [-p['x'], p['y'], p['z']]


def rotation(q):
    return [q['x'], -q['y'], -q['z'], q['w']]


def persist(file, value):
    if file.exists():
        require(read(file) == value, f'Output mismatch at {file}')
    else:
        save(file, value)
    return sha(file)


def digest(data):
    return hashlib.sha256(json.dumps(data, ensure_ascii=False, separators=(',', ':'),
                                     allow_nan=False, sort_keys=True).encode('utf8')).hexdigest()


def convert(frame, state, template):
    actors, fingers = [], []
    require([a['id'] for a in frame['actors']] == [a['id'] for a in template], 'Unexpected actor order')
    for actor, ref in zip(frame['actors'], template):
        bones = {p['name']: p for p in actor['joints']}
        require(list(bones) == list(ref['joints']) and len(bones) == len(actor['joints']), 'Joint names differ')
        points = {name: vector(joint['position']) for name, joint in bones.items()}
        hands, digit_rows = {}, {}
        for index, hand in enumerate(state['row']['hands']):
            if hand['actor'] != actor['id']:
                continue
            side = hand['hand']
            key = side.lower()
            require(key not in hands and side in ('Left', 'Right'), 'Invalid hand id')
            require(bones[side+'Hand']['position'] == hand['wrist'] and
                    bones[side+'Hand']['rotation'] == hand['rotation'] and
                    bones[side+'Forearm']['position'] == state['elbows'][index] and
                    bones[side+'Forearm']['rotation'] == hand['forearm'] and
                    bones[side+'UpperArm']['position'] == state['shoulders'][index], 'Arm binding changed')
            rows, chains = [], {}
            for digit in DIGITS:
                names = [side+digit+str(k) for k in range(1, 4)]
                group = [points.get(name) for name in names]
                rows.extend(group)
                if any(group):
                    require(all(group), 'Partial finger chain')
                    chains[digit.lower()] = group
            require(list(chains) == list(ref['hands'][key]['fingers']), 'Unexpected digit set')
            hands[key] = dict(palm=vector(hand['palm']), wrist=vector(hand['wrist']),
                              rotation=rotation(hand['rotation']), fingers=chains)
            digit_rows[key] = rows
        require(list(hands) == list(ref['hands']), 'Missing hand')
        actors.append(dict(id=actor['id'], hands=hands, joints=points))
        fingers.append(dict(id=actor['id'], hands=digit_rows))
    return actors, fingers


def verify(job):
    root = job.parent.parent
    require(job.parent.name == 'anglecapture' and job.name.startswith('run-'), 'Use a private capture directory')
    build = read(job/'build.json')
    require(build['assembly'] == sha(job/ASSEMBLY) and build['world'] == sha(HERE/'World.cs') and
            build['originalAssembly'] == sha(local(root/'combined', build['original'])/ASSEMBLY), 'Player digest')
    log = (job/'player.log').read_text('utf8')
    require(sha(job/'player.log') == read(job/'capture.json')['playerLog'] and 'NullGfxDevice' in log and
            'READBACK_COMPLETE' in log and not list(job.glob('*.combined.json')), 'Invalid capture')
    result = []
    for label, audit, mesh, package in fixtures(root):
        report = read(audit)
        base = label+'.states.json'
        reference = read(mesh/base)['states']
        measured = read(job/base)['states']
        world = read(job/(label+'.world.json'))
        layout = read(root/'combined/check-16'/(label+'.take.json'))['frames'][24]['actors']
        count = len(report['rows'])
        require(sha(job/package.name) == report['copy'] and
                sha(job/(label+'.plan.json')) == sha(mesh/(label+'.plan.json')), 'Wrong input')
        require(count == len(measured) == len(reference) == world['duration'] ==
                world['checkedReverse'] == len(world['frames']) and world['fps'] == report['fps'], 'Duration')
        frames, digits, signatures = [], [], []
        for tick, (state, prior, samples) in enumerate(zip(measured, reference, world['frames'])):
            require(samples['tick'] == state['row']['tick'] == report['rows'][tick]['tick'] == tick, 'Order')
            require(len(state['geometry']) == 64 and state['geometry'] == prior['geometry'], f'Geometry F{tick}')
            require(state == prior, f'Pose F{tick}')
            actors, rows = convert(samples, state, layout)
            frames.append(dict(tick=tick, actors=actors))
            digits.append(dict(tick=tick, actors=rows))
            signatures.append(dict(tick=tick, geometry=state['geometry'], state=digest(state),
                                   world=digest(samples), actors=digest(actors)))
        require(sha(job/base) == sha(mesh/base), 'Player file bytes differ')
        meta = dict(copy=report['copy'], fps=world['fps'], duration=count)
        actors_sha = persist(job/(label+'.actors.json'), dict(**meta, frames=frames))
        digit_sha = persist(job/(label+'.digits.json'), dict(**meta, order=SLOTS, frames=digits))
        missing = {a['id']: {s: [k for k, p in zip(SLOTS, row) if p is None]
                             for s, row in a['hands'].items()} for a in digits[0]['actors']}
        result.append(dict(label=label, **meta, audit=audit.parent.name, mesh=mesh.name, reverse=count,
                           rig={a['id']: len(a['joints']) for a in frames[0]['actors']}, missing=missing,
                           states=sha(job/base), reference=sha(mesh/base), world=sha(job/(label+'.world.json')),
                           actors=actors_sha, digits=digit_sha, frames=signatures))
        print(label, count, 'frames, states and geometry identical, SDK actors:', actors_sha)
    persist(job/'verified.json', result)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('run', type=Path)
    verify(parser.parse_args().run.resolve(strict=True))
