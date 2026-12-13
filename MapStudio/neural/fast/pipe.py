"""Compatibility entry for the existing local JSON worker contract."""
import base64
import json
from pathlib import Path
import sys
from time import perf_counter

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
started = perf_counter()
from service import Channel


def run():
    channel = Channel(Path(sys.argv[1]))
    startup = (perf_counter()-started)*1000
    prev_steps = None
    for line in sys.stdin:
        try:
            start = perf_counter()
            meta = json.loads(line)
            image = base64.b64decode(meta['image'], validate=True)
            first = base64.b64decode(meta['first'], validate=True) if 'first' in meta else b''
            isolated = not meta['stream']
            meta.update(codec='jpeg', bytes=len(image),
                        reset=not meta['stream'] or meta.get('reset') or meta['steps'] != prev_steps,
                        stream=meta['stream'] or 'isolated')
            info, result = channel.frame(meta, memoryview(image+first))
            prev_steps = None if isolated else meta['steps']
            kind = meta['pass']
            info.update(image=base64.b64encode(result).decode('ascii'),
                        model=channel.models[kind].version+' / '+kind, reference=bool(first),
                        device='CPU', graph=False, cuda='', torch='', peakMiB=0,
                        startupMs=startup, processMs=(perf_counter()-start)*1000)
        except Exception as error:
            channel.prev = None
            info = dict(error=str(error)[:160])
        print(json.dumps(info,separators=(',',':')),flush=True)


if __name__ == '__main__':
    run()
