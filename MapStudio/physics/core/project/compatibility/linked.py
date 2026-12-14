"""Read two linked-arm bundles with the stock private CPU player from audit.py."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import tempfile
import time
from audit import launch, player, read_pack


def load(path):
    return json.loads(path.read_text('utf8'))


def verify(original, work):
    run=load(work/'run.json')
    assert run['nullGfx'] and run['unchanged']
    assert run['assembly']==load(original/'run.json')['assembly']
    items=[]
    for i in ('0','1'):
        source=work/(i+'-linked.directorpack')
        resaved=work/(i+'-linked-resaved.directorpack')
        base=original/(i+'-base.directorpack')
        incoming=read_pack(source)
        doc=json.loads(incoming['project.director'])
        arm=doc.pop('cineArm')
        assert arm['schema']=='cine/linked-arm@1'
        assert arm['clip']['copy']==player.sha(base)
        assert doc==json.loads(read_pack(base)['project.director'])
        outgoing=read_pack(resaved)
        assert 'cineArm' not in json.loads(outgoing['project.director'])
        other=read_pack(original/(i+'-base-resaved.directorpack'))
        assert outgoing==other
        baseline=load(original/(i+'-base.json'))
        linked=load(work/(i+'-linked.json'))
        renewed=load(work/(i+'-linked-resaved.json'))
        assert baseline==linked==renewed
        assert len(baseline['rows'])==doc['duration']==52
        items.append(dict(index=i,frames=len(baseline['rows']),fps=baseline['fps'],
            input=player.sha(source),resaved=player.sha(resaved),base=player.sha(base),
            extension=arm['schema'],resavedHasExtension=False,allDecodedEntriesMatchResavedBase=True,
            measuredRowsMatch=True,changedTicks=[],observedDescendants=len(baseline['descendants']),
            documentSHA256=hashlib.sha256(outgoing['project.director']).hexdigest()))
    report=dict(assembly=run['assembly'],cases=items)
    path=work/'linked.json'
    if path.exists():
        assert load(path)==report
    else:
        player.write(path,report)
    print(path,flush=True)


def main():
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument('audit',type=Path)
    cli.add_argument('folder',type=Path)
    cli.add_argument('--verify-only',action='store_true')
    opt=cli.parse_args()
    original=opt.audit.resolve(strict=True)
    if opt.verify_only:
        verify(original,opt.folder.resolve(strict=True))
        return
    compiled=original/'player'
    assembly=compiled/'DirectorStudio_Data/Managed/Assembly-CSharp.dll'
    assert player.sha(assembly)==load(original/'run.json')['assembly']
    if sum(p.stat().st_size for p in original.parent.rglob('*') if p.is_file())>1_230_000_000:
        raise RuntimeError('The private output folder lacks room for two expanded actor packs.')
    work=Path(tempfile.mkdtemp(dir=original.parent,prefix='linked-'))
    print(work,flush=True)
    os.environ.update(TMP=str(work),TEMP=str(work),MAP_DIST=str(work),DIRECTOR_CPU_READBACK=str(work),
        CUDA_VISIBLE_DEVICES='-1',APPDATA=str(work/'AppData'),LOCALAPPDATA=str(work/'LocalAppData'))
    hashes={str(assembly):player.sha(assembly)}
    jobs=[]
    for i in ('0','1'):
        src=(opt.folder/(i+'.directorpack')).resolve(strict=True)
        assert src.stat().st_size<200_000
        hashes[str(src)]=player.sha(src)
        name=i+'-linked'
        shutil.copyfile(src,work/(name+'.directorpack'))
        jobs.append(dict(name=name,expected=True,probe=False))
    player.write(work/'jobs.json',dict(jobs=jobs))
    player.write(work/'checksums.json',hashes)
    launch(work,compiled,time.monotonic())
    verify(original,work)


if __name__=='__main__':
    main()
