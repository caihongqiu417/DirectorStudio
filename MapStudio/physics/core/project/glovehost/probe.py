"""Calibrate the private finger preview reader for coordinated base joints."""
from pathlib import Path
import tempfile,shutil,sys
HERE=Path(__file__).resolve().parent
sys.path.insert(0,str(HERE.parent))
from fingerhost import capture as reader

PAIR={f'{d}.{j}' for d in range(2) for j in range(3)}
NEIGHBOURS={f'{d}.0' for d in range(2,5)}
GROUPS=(set(),PAIR,NEIGHBOURS,PAIR|NEIGHBOURS)


def validate(plan):
    if plan.get('schema')!='cine/finger-target@1' or not plan.get('frames'):
        raise ValueError('Missing target')
    for tick,row in enumerate(plan['frames']):
        keys=row['joints']
        ids={k['id'] for k in keys}
        if row['tick']!=tick or len(ids)!=len(keys) or ids not in GROUPS:
            raise ValueError(('Incomplete or unknown rig',tick))


def adapt(source):
    guard='if(keys.Length!=6)throw new InvalidDataException("Expected two complete digits");'
    cond='d<0||d>=2||j<0||j>=3||'
    if source.count(guard)!=1 or source.count(cond)!=1:
        raise ValueError('Unrecognized source version')
    return source.replace(guard,'''bool two=keys.Length==6||keys.Length==9;
        bool neighbors=keys.Length==3||keys.Length==9;
        if(!two&&!neighbors)throw new InvalidDataException("Expected coordinated joint group");''').replace(
        cond,'d<0||d>=5||j<0||j>=3||(d<2?!two:(!neighbors||j!=0))||')


def run(play,trial):
    area=reader.BASE/'glovehost'
    area.mkdir(exist_ok=True)
    for i in [0,1]:
        validate(reader.read(trial/f'{i}.target.json'))
    # Keep the original reader and host sources intact. Only the isolated
    # compiler input receives this numeric joint-set extension.
    original,folder=reader.HERE,reader.AREA
    with tempfile.TemporaryDirectory(dir=area,prefix='compile-') as d:
        src=Path(d)/'glovehost'
        src.mkdir()
        base=Path(d)/'holdhost'
        base.mkdir()
        shutil.copyfile(original.parent/'holdhost/HoldReadback.cs',base/'HoldReadback.cs')
        code=adapt((original/'FingerProbe.cs').read_text('utf8'))
        (src/'FingerProbe.cs').write_text(code,'utf8')
        targets=Path(d)/trial.name
        targets.mkdir()
        for i in [0,1]:
            # The old capture reader uses only the target digest of .check.json.
            # The solver's plan is input provenance, never a collision verdict.
            plan=reader.read(trial/f'{i}.plan.json')
            baseline=reader.BASE/'fingertarget/taper-j445ixw2'/f'{i}.target.json'
            reader.require(plan['source']==reader.sha(baseline),'Wrong source gesture')
            shutil.copyfile(trial/f'{i}.target.json',targets/f'{i}.target.json')
            reader.write(targets/f'{i}.check.json',dict(target=plan['target']))
        try:
            reader.AREA=area
            reader.HERE=src
            reader.capture(play,targets)
        finally:
            reader.AREA,reader.HERE=folder,original


def targets(name,group='glovefit'):
    reader.require(group in ('glovefit','glovelimit'),'Unknown family of gestures')
    return reader.local(reader.BASE/group,name)


if __name__=='__main__':
    run(reader.local(reader.BASE/'terrain',sys.argv[1]),targets(*sys.argv[2:]))
