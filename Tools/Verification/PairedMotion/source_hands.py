"""在转换文件使用的坐标系测量双人 BVH 的腕和食指距离，单位厘米。"""
import argparse
import json
from io import StringIO
from pathlib import Path

import numpy as np
from scipy.spatial.transform import Rotation


def read_world_joints(path):
    hierarchy, motion = path.read_text('ascii').split('MOTION')
    frame_count, frame_time, data = motion.strip().split('\n', 2)
    values = np.loadtxt(StringIO(data))
    assert len(values) == int(frame_count.split(':')[1])
    parents, stack, offsets, channels = {}, [], {}, {}
    for line in hierarchy.splitlines():
        fields = line.split()
        if not fields:
            continue
        if fields[0] in ('ROOT', 'JOINT', 'End'):
            name = fields[1] if fields[0] != 'End' else stack[-1] + '_tip'
            parents[name] = stack[-1] if stack else None
        elif fields[0] == '{':
            stack.append(name)
        elif fields[0] == '}':
            stack.pop()
        elif fields[0] == 'OFFSET':
            offsets[stack[-1]] = np.array(fields[1:], dtype=float)
        elif fields[0] == 'CHANNELS':
            channels[stack[-1]] = fields[2:]

    cursor = 0
    positions, rotations = {}, {}
    for name, parent in parents.items():
        order = channels.get(name, [])
        offset = np.broadcast_to(offsets[name], (len(values), 3)).copy()
        angles, axes = [], []
        for channel in order:
            axis = channel[0]
            if channel.endswith('position'):
                offset[:, 'XYZ'.index(axis)] += values[:, cursor]
            else:
                axes.append(axis)
                angles.append(values[:, cursor])
            cursor += 1
        local = Rotation.from_euler(''.join(axes), np.column_stack(angles), degrees=True) if axes else Rotation.identity()
        rotations[name] = rotations[parent] * local if parent else local
        positions[name] = positions[parent] + rotations[parent].apply(offset) if parent else offset
    assert cursor == values.shape[1]
    return positions, float(frame_time.split(':')[1])


def compare(take, library, fps):
    tracks = []
    times = []
    for slot in ('a', 'b'):
        filename = take[slot]['asset'].removeprefix('bvh:') + '.bvh'
        tracks.append(read_world_joints(library / filename))
        positions, dt = tracks[-1]
        first = take['first' + slot.upper()]
        times.append((len(positions['Hips']) - first - 1) * dt)
    count = 1 + int(np.ceil(min(times) * fps - .0001))
    frames = np.arange(count)
    sampled = []
    for (joints, dt), slot in zip(tracks, ('a', 'b')):
        indices = take['first' + slot.upper()] + np.rint(frames / fps / dt).astype(int)
        indices = np.minimum(indices, len(joints['Hips']) - 1)
        sampled.append({name: points[indices] for name, points in joints.items()})
    to_cm = take['metersPerUnit'] * 100
    pairs = {}
    for side_a in ('Left', 'Right'):
        for side_b in ('Left', 'Right'):
            distances = {}
            for joint in ('Hand', 'HandIndex1', 'HandIndex1_tip'):
                separation = sampled[0][side_a + joint] - sampled[1][side_b + joint]
                distances[joint] = (np.linalg.norm(separation, axis=1) * to_cm).round(2).tolist()
            pairs[side_a + '-' + side_b] = distances
    return dict(take=take['name'], fps=fps, frames=count, centimetersPerUnit=to_cm,
                tracks=[take['a']['asset'], take['b']['asset']], distancesCM=pairs)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--take', default='拉扯 · 牵引与抵住')
    parser.add_argument('--fps', type=int, default=24)
    parser.add_argument('--output', type=Path, required=True)
    options = parser.parse_args()
    root = Path(__file__).resolve().parents[3]
    library = root / 'Assets/StreamingAssets/Examples/Motions'
    takes = json.loads((library / 'paired.json').read_text('utf-8'))['takes']
    take = next(t for t in takes if t['name'] == options.take)
    result = compare(take, library, options.fps)
    options.output.write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', 'utf-8')
    for pair, distances in result['distancesCM'].items():
        print(pair, 'minimum joint separation (cm):')
        for joint, centimeters in distances.items():
            print(joint, min(centimeters), 'at frame', int(np.argmin(centimeters)))
