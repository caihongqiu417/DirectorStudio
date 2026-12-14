"""Search continuous, fixed-orientation wrist paths in measured hand space."""
import subprocess
from contextlib import contextmanager
from samples import (sys, struct, Path, HERE, controls, frames, translate, np, vec, save,
                     need, read, tempfile, sha)
from measure import tool, DOTNET

def build(where):
    env = tool(where)
    sdk = max([p for p in (DOTNET / 'sdk').glob('10.*') if '-' not in p.name],
              key=lambda p: tuple(map(int, p.name.split('.'))))
    subprocess.run([DOTNET/'dotnet.exe', sdk/'Roslyn/bincore/csc.dll', '-nologo',
                    '-noconfig', '-nostdlib+', '-optimize+', '-parallel-', '-main:Probe',
                    '-out:probe.dll', '@refs.rsp', HERE.parent/'sweep/Linear.cs', HERE/'Probe.cs'],
                   cwd=where, env=env, check=True)
    save(where/'probe.runtimeconfig.json', read(where/'measure.runtimeconfig.json'))
    return env


@contextmanager
def oracle(where, data, env):
    with subprocess.Popen([DOTNET/'dotnet.exe', where/'probe.dll'], env=env, cwd=where,
                          stdin=subprocess.PIPE, stdout=subprocess.PIPE) as p:
        try:
            p.stdin.write(struct.pack('<i', len(data)))
            for frame in data:
                p.stdin.write(struct.pack('<i', len(frame)))
                p.stdin.write(frame)
            def hits(index, a, b):
                # Offsets in millimetres within the optimiser.
                a, b = np.broadcast_arrays(np.asarray(a, float), np.asarray(b, float))
                rows = np.empty(len(a), dtype=[('t','<i4'), ('a','<f8',3), ('b','<f8',3)])
                rows['t'], rows['a'], rows['b'] = index, a*.001, b*.001
                if not len(rows):
                    return np.zeros(0, bool)
                p.stdin.write(struct.pack('<i', len(rows)) + rows.tobytes())
                p.stdin.flush()
                return np.frombuffer(p.stdout.read(len(rows)), dtype='u1').astype(bool)
            yield hits
            p.stdin.write(struct.pack('<i', 0))
            p.stdin.close()
            need(p.wait() == 0, 'probe failed')
        except BaseException:
            p.kill()
            raise


def segment(frames, slots):
    return [b''.join(f.raw[f.groups[i][0]:f.groups[i][1]] for i in slots) for f in frames]


def unit(p):
    return p / np.maximum(np.linalg.norm(p, axis=-1, keepdims=True), 1e-12)


def axes(rows, slots, cue):
    p = [vec(rows[cue['frame']]['hands'][s]['wrist']) for s in slots]
    a = unit(p[1] - p[0])
    b = unit(np.cross(a, [0, 0, 1] if abs(a[2]) < .9 else [0, 1, 0]))
    c = np.cross(a, b)
    return np.array([a, b, c])


def test_rays(rows, slots, cue, data, out, env, role, start):
    moving, obstacle = slots[role], slots[1-role]
    basis = axes(rows, slots, cue)
    directions = unit(np.array([[1, u, v] for u in [0.,-.65,.65] for v in [0.,-.65,.65]]) @ basis)
    if role == 0:
        directions *= -1.
    n = len(data)
    with oracle(out, segment(data, [moving, obstacle, 4]), env) as hits:
        index = np.arange(n-1)
        zero = np.zeros((n-1, 3))
        baseline = hits(index, zero, zero)
        print('affected', np.flatnonzero(baseline)+start, flush=True)
        for ray in directions:
            trials = np.outer(np.arange(0,121,4), ray)
            selected = []
            for t in index[baseline]:
                mask = hits(t, trials, trials)
                selected.append(int(np.flatnonzero(~mask)[0]*4) if not mask.all() else 150)
            print(ray.round(2), selected, flush=True)


if __name__ == '__main__':
    root = Path(sys.argv[1])
    out = Path(tempfile.mkdtemp(dir=root/'exchangefit', prefix='rays-'))
    print(out, flush=True)
    env = build(out)
    for k in '01':
        doc, cue, rows, slots, copy, binary = controls(root, k)
        h = cue['frame']
        data = {i:f for i,f in frames(root,k) if h-10<=i<=h+11}
        print(k, flush=True)
        for role, start, end in [(1,h-10,h),(0,h,h+11)]:
            test_rays(rows, slots, cue, [data[t] for t in range(start,end+1)], out, env, role, start)
