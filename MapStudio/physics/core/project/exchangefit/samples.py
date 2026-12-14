"""Read matched, unedited handoff controls without copying the mesh archive."""
import sys
import struct
import gzip
from pathlib import Path
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / 'holdmeasure'))
from measure import Frame, read, sha, need, np, vec, save, json, zipfile, tempfile


def controls(root, k):
    source = root / 'player/surface-926t7nsc'
    control = root / 'holdtrack/host-4c36_65q'
    pack = control / ('plain-' + k + '.directorpack')
    original = source / (k + '-author.directorpack')
    need(sha(pack) == sha(original), 'not the original control')
    with zipfile.ZipFile(pack) as z:
        doc = json.loads(z.read('project.director'))
    cue, = doc['handoffs']
    clip = read(source / (k + '-author.json'))
    other = read(control / ('plain-' + k + '-read.json'))
    rows = clip['forward']
    need(not cue['missOnPurpose'] and not clip['miss'] and not other['miss'], 'intent mismatch')
    need(len(rows) == doc['duration'] and rows == clip['backward'][::-1] ==
         other['forward'] == other['backward'][::-1], 'control motion changed')
    slots = []
    for role in ['giver', 'receiver']:
        slot, = [i for i, h in enumerate(rows[0]['hands'])
                 if h['actor'] == cue[role] and h['hand'] == cue[role + 'Hand']]
        slots.append(slot)
    for t, row in enumerate(rows):
        need(row['tick'] == t and row['owner'] == cue['giver' if t < cue['frame'] else 'receiver'],
             'wrong handover')
    return doc, cue, rows, slots, sha(pack), source / (k + '-author.bin')


class OldFrame:
    def __init__(self, reader):
        self.reader = reader
        self.pads = None

    def read(self, size):
        data = self.reader.read(size)
        if self.pads is None:
            need(size == 4, 'frame layout')
            self.pads = struct.unpack('<2f', self.reader.read(8))
        return data


def frames(root, k, host=None, checked_copy=None):
    doc, cue, rows, slots, copy, binary = controls(root, k)
    if host is not None:
        name = k + '.'
        need(sha(host / (name+'directorpack')) == (checked_copy or copy), 'capture source changed')
        states = read(host / (name+'states.json'))['states']
        need(len(rows) == len(states), 'native length')
    with (gzip.open(host / (name+'mesh.gz'), 'rb') if host else binary.open('rb')) as raw:
        for t, row in enumerate(rows):
            f = Frame(raw if host else OldFrame(raw), t)
            if host:
                need(f.sha == states[t]['geometry'] and states[t]['row']['tick'] == t, 'native stream')
            yield t, f
        need(not raw.read(1), 'extra mesh bytes')


def translate(f, slot, delta):
    for name, count, start in f.groups[slot][2]:
        points = np.frombuffer(f.raw, '<f4', count=count*9, offset=start).reshape(-1, 3)
        points[:] = points.astype(float) + delta
