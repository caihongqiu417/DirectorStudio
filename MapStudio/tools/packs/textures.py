"""Build the three embedded maps per material in a private output directory.
Optional --download wood board ... reconstructs the library inputs from pinned CC0 originals.
"""
import argparse
from hashlib import sha256
from pathlib import Path
import json
import sys
import subprocess
from urllib.parse import urlsplit
from PIL import Image, ImageOps

ROOT = Path(__file__).resolve().parents[2]
read = lambda p: json.loads(p.read_bytes())
pins = read(ROOT / 'data/packs/textures.json')
credits = {e['id']: e for e in read(ROOT / 'data/credits.json') if e['kind']=='textures'}
codes = read(ROOT / 'tools/sources.json')['textures']

def checked(path, expected):
    if sha256(path.read_bytes()).hexdigest() != expected:
        raise ValueError(f"SHA-256 mismatch: {path}")
    return path

def acquire(spec, cache):
    uri = urlsplit(spec['url'])
    if uri.scheme!='https' or uri.netloc!='dl.polyhaven.org' or not uri.path.startswith('/file/ph-assets/Textures/'):
        raise ValueError(uri.netloc)
    path = cache / spec['sha256']
    if not path.exists():
        tmp = path.with_suffix('.part')
        subprocess.run(['curl.exe' if sys.platform=='win32' else 'curl','-fsS','--max-time','50',
                        '--retry','2','-A','Zaojing-Parts/1.0',spec['url'],'-o',str(tmp)],check=True)
        checked(tmp,spec['sha256']).replace(path)
    return Image.open(checked(path,spec['sha256'])).convert('RGB')

def prepare(out, download):
    cache = out/'cache'
    cache.mkdir(exist_ok=True, parents=True)
    result = {}
    for name, spec in pins.items():
        credit = credits[name]
        if credit['license']!='CC0-1.0' or not credit['authors'] or credit['source']!='https://polyhaven.com/a/'+codes[name]:
            raise ValueError(f"Missing provenance for {name}")
        if name in download:
            raw = {k:acquire(v, cache) for k,v in spec.items()}
            normal = raw['normal']
            gray = lambda k: ImageOps.grayscale(raw[k]).resize(normal.size)
            ao = gray('ao') if 'ao' in raw else Image.new('L',normal.size,255)
            orm = Image.merge('RGB',(ao,gray('rough'),Image.new('L',normal.size,255)))
            maps = [raw['base'], normal, orm]
        else:
            paths = ['textures/'+name+s+'.jpg' for s in ('','-n','-orm')]
            maps = [Image.open(checked(ROOT/'data'/p,credit['sha256'][p])) for p in paths]
        result[name] = {**credit, 'input':'cdn' if name in download else 'library',
                        'originals':spec, 'embedded':{}}
        for suffix, img in zip(('','-n','-orm'),maps):
            filename = name+suffix+'.jpg'
            original = img.size
            img.thumbnail((512,512), Image.Resampling.LANCZOS)
            img.save(cache/filename,'JPEG',quality=89,subsampling=0)
            result[name]['embedded'][filename] = dict(original=original, pixels=img.size,
                sha256=sha256((cache/filename).read_bytes()).hexdigest())
    (cache/'materials.json').write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf8')
    print(f'{len(result)} verified texture sets. Download mode: {download}')

if __name__=='__main__':
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('out', type=Path)
    cli.add_argument('--download', nargs='*', choices=list(pins), default=None)
    args = cli.parse_args()
    prepare(args.out, list(pins) if args.download==[] else args.download or [])
