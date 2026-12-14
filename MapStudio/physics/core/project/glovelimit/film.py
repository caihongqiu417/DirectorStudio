"""Projected knuckle close-ups and full-body context at the original 24 fps."""
import hashlib
import subprocess
from contextlib import nullcontext
from audit import validate, decode
from limit import (sys, Path, GLB, Skin, np, gzip, read, sha, need, read_clip, archive, triangles)
from solveglove import normal, vec
from skin import NAMES
from extract import Mesh, read_frame
from filmglove import root_view, text, Image, ImageDraw, rig, BG, BOARD, WHITE, AQUA, DIM, GOLD


def mark(image, mesh, joints, side, sign, pairs):
    # A circle locates the mean of two triangle centroids, not a depth or contact force.
    point = {j['name']: vec(j['position']) for j in joints}
    roots = np.stack([point[side+s+'1'] for s in NAMES[1:]])
    mids = np.stack([point[side+s+'2'] for s in NAMES[1:]])
    x = normal((roots[-1] - roots[0])*sign)
    z = normal(np.cross(x, normal((mids-roots).mean(0))))
    y = np.cross(z, x)
    center = roots.mean(0)*.63 + mids.mean(0)*.37
    draw = ImageDraw.Draw(image)
    for i, j in pairs:
        v = mesh.tri[[i, j]].mean((0, 1)) - center
        u, w = 224+3780*(v@x), 142-3780*(v@y)
        draw.ellipse((u-6, w-6, u+6, w+6), outline='#ff5684', width=2)


def draw(k, t, actors, side, hand, labels, measured, trial, row, sample, native):
    image = Image.new('RGB', (1408, 808), BG)
    d = ImageDraw.Draw(image)
    text(d, 20, 10, ('罗盘' if k == '0' else '青釉杯')+'   /   指根与手套', WHITE, 25)
    text(d, 752, 17, '同一手部坐标     正反面同步     24 帧 / 秒', DIM, 18)
    text(d, 1255, 10, f'F{t:02} / 51', AQUA, 25)
    name = '候选    /    播放器实采' if native else '候选    /    重新计算蒙皮'
    same = np.array_equal(measured.tri, trial.tri)
    rendered = {}
    for col, name in enumerate(['原动作    /    双人走位', '上一版    /    播放器实采', name]):
        left = 16+464*col
        d.rounded_rectangle((left, 54, left+448, 390), 10, fill=BOARD)
        d.rounded_rectangle((left, 402, left+448, 738), 10, fill=BOARD)
        text(d, left+14, 63, name, WHITE, 18)
        if not col:
            rig(d, actors, 1)
            continue
        mesh = measured if col == 1 else trial
        for sign, top in [(1, 96), (-1, 445)]:
            if same and sign in rendered:
                view = rendered[sign]
            else:
                view = root_view(mesh, hand, side, labels, sign, False)
                if sample:
                    mark(view, mesh, hand, side, sign, sample['prior' if col == 1 else 'now']['folds'])
                rendered[sign] = view
            image.paste(view, (left, top))
        text(d, left+14, 412, '反面', DIM, 17)
    text(d, 32, 417, '整帧相交面配对', WHITE, 20)
    text(d, 250, 418, '原版', GOLD)
    text(d, 359, 418, '实采' if native else '估算', AQUA)
    if sample:
        for i, (key, name) in enumerate([('folds', '同材质折叠'), ('cross', '不同手指'),
                                         ('palm', '掌缘与手指'), ('cuff', '同指收口与皮肤')]):
            y = 463 + 46*i
            text(d, 32, y, name, DIM, 18)
            for x, tag, color in [(251, 'prior', GOLD), (358, 'now', AQUA)]:
                value = sample[tag][key]
                text(d, x, y, str(len(value) if key == 'folds' else value), color, 18)
    else:
        text(d, 32, 472, '此帧保留原动作，未改动手指', DIM)
        text(d, 32, 518, '原手套仍有交叉', GOLD)
    slot = row['slot']
    text(d, 32, 655, f"掌垫至道具    {row['palmMm'][slot]:.2f} mm", WHITE)
    if 'patchMm' in row:
        p, q = row['patchMm']
        text(d, 32, 693, f'拇指与食指候选面    {p:.2f} / {q:.2f} mm', AQUA)
    text(d, 20, 758, '粉圈标记同材质折叠的面片位置。放大图隐藏道具。起末段仍有指间交叉，同指收口仍有重叠。', DIM, 18)
    return image


def run(root, fit, audit, host=None):
    movie = audit / 'preview.mp4'
    cmd = ['ffmpeg', '-nostdin', '-loglevel', 'error', '-n', '-filter_threads', '1', '-threads', '1',
           '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', '1408x808', '-r', '24', '-i', '-', '-an',
           '-c:v', 'libx264', '-threads', '1', '-crf', '16', '-preset', 'veryfast', '-pix_fmt', 'yuv420p',
           '-movflags', '+faststart', str(movie)]
    with subprocess.Popen(cmd, stdin=subprocess.PIPE) as writer:
        for k in '01':
            base, pair, native, asset, states, actor, slot, cue, report, labels, six, nine, check = read_clip(root, k)
            plan = read(fit / (k + '.target.json'))
            meta = read(fit / (k + '.plan.json'))
            log = read(audit / (k + '.audit.json'))
            validate(log)
            need(bool(host) == log['native'] and log['target'] == sha(fit / (k + '.target.json'))
                 and log['prior'] == check['target'], 'expected the corresponding preview')
            if host:
                need(sha(host / 'receipt.json') == log['receipt'], 'source capture mismatch')
            world = read(native / (k + '.world.json'))
            need(world['fps'] == 24 and len(states) == 52, 'fixture rate')
            samples = {s['tick']: s for s in log['samples']}
            worst = max(samples.values(), key=lambda s: len(s['prior']['folds']) - len(s['now']['folds'])
                        if log['window'][0] <= s['tick'] <= log['window'][1] and s['tick'] % 1 == 0 else -1)
            stream = gzip.open(host / (k + '.mesh.gz'), 'rb') if host else nullcontext()
            with gzip.open(native / (k + '.mesh.gz'), 'rb') as old, stream as real:
                for t, frame in archive(base, k, states, report):
                    if t == 0:
                        sk = Skin(GLB(asset), actor(t), cue['giverHand'], frame, slot)
                    meshes, observed = read_frame(old, t, hashlib.sha256())
                    need(observed == check['rows'][t]['geometry'], 'wrong geometry')
                    if real:
                        latest, current = read_frame(real, t, hashlib.sha256())
                        need(current == log['rows'][t]['geometry'], 'wrong new geometry')
                        trial = latest[slot]
                    else:
                        x, b = sk.pose(actor(t), triangles(frame, slot))
                        q = decode(plan['frames'][t], t, b, six, log['window'], meta['edge'])
                        h = sk.forward(x, b, q)[0][sk.indices].astype('<f4').astype(float)
                        trial = Mesh(h, meshes[slot].labels)
                    pic = draw(k, t, world['frames'][t], cue['giverHand'], actor(t)['joints'], labels,
                               meshes[slot], trial, dict(log['rows'][t], slot=slot), samples.get(t), bool(host))
                    if t == worst['tick']:
                        pic.save(audit / f'{k}-F{t}.png')
                    writer.stdin.write(pic.tobytes())
            print(k, '52 frames', flush=True)
    need(writer.returncode == 0, 'encoder')
    print(movie, sha(movie))


if __name__ == '__main__':
    run(*(Path(value).resolve(strict=True) for value in sys.argv[1:]))
