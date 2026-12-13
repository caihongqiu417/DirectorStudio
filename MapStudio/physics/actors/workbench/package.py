"""Assemble only reviewed, local deliverables. No source clips or browser profiles."""
from pathlib import Path
from hashlib import sha256
from zipfile import ZipFile, ZIP_DEFLATED
import json
import os

here = Path(__file__).resolve().parent
root = Path(os.environ['ACTOR_HOME'])/'production'
report = Path(os.environ['ACTOR_REPORTS'])
out = root/'ActorStudio.zip'
entries = {'ActorStudio.html': root/'ActorStudio.html', 'GUIDE.md': here/'GUIDE.md'}
for name in ['High.actor.json', 'High.take.json', 'High.audit.json', 'High.bvh', 'check.json', 'preview.png']:
    entries['browser/'+name] = root/'browser'/name
for path in (report/'projects').glob('*.json'):
    entries['projects/'+path.name] = path
assert len([s for s in entries if s.startswith('projects/')]) == 9
for name in ['tests.txt', 'stress.json', 'replay.json', 'exports.txt']:
    entries['reports/'+name] = report/name
for folder, suffix in [('independent', '*.json'), ('bvh', '*.report.json')]:
    for path in (report/folder).glob(suffix):
        entries['reports/'+folder+'/'+path.name] = path
for clip, count in [('edit',524), ('reverse',524), ('back',524), ('stride',425), ('jump',62), ('response',425)]:
    proof = report/(clip+'.play.json')
    data = json.loads(proof.read_text())
    assert (data['decoded'], data['fps']) == (count, 30)
    entries['reports/'+proof.name] = proof
    entries['replay/'+clip+'.mp4'] = report/(clip+'.mp4')
verified = json.loads((report/'bvh'/'browser.report.json').read_text())
assert sha256((root/'browser'/'High.bvh').read_bytes()).hexdigest() == verified['bvhSha256']
assert verified['largestDelta'] < 1e-9 and verified['three']['allMm']['max'] < .001
assert (report/'projects'/'original.actor.json').read_bytes() == (report/'projects'/'undo.actor.json').read_bytes()
assert not json.loads((root/'browser'/'check.json').read_text())['errors']
digests = {}
with ZipFile(out, 'x', compression=ZIP_DEFLATED, compresslevel=3) as z:
    for name, path in sorted(entries.items()):
        content = path.read_bytes()
        assert content
        digests[name] = sha256(content).hexdigest()
        z.writestr(name, content)
    z.writestr('SHA256SUMS.txt', ''.join(f'{digest}  {name}\n' for name,digest in digests.items()))
with ZipFile(out) as z:
    for name, digest in digests.items():
        assert sha256(z.read(name)).hexdigest() == digest
print(out, len(entries), out.stat().st_size, sha256(out.read_bytes()).hexdigest())
