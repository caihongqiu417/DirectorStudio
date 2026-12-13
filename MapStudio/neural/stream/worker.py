"""Local stdin / stdout worker, same image format as server/video.mjs."""
import sys
import time
import base64
from pathlib import Path

started = time.perf_counter()
sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
from temporal import Stream, cv2, np, json


def decode(text):
    buf = np.frombuffer(base64.b64decode(text, validate=True), np.uint8)
    bgr = cv2.imdecode(buf, cv2.IMREAD_COLOR)
    if bgr is None or bgr.shape != (288, 512, 3):
        raise ValueError('需要 512 × 288 的 JPEG 图像')
    return bgr


def run(folder):
    models = {key: Stream(folder/(key+'.json')) for key in ('block', 'surface')}
    if any(model.kind != kind for kind, model in models.items()):
        raise ValueError('白模与材质权重不符')
    startup = (time.perf_counter()-started)*1000
    last = None
    seq = -1
    for line in sys.stdin:
        try:
            tick = time.perf_counter()
            data = json.loads(line)
            kind = data['pass']
            key = (kind, data['stream'], data['revision'], data['steps'])
            model = models[kind]
            reset = key != last or data['index'] != seq+1 or data.get('reset', False)
            if reset:
                for net in models.values():
                    net.reset()
            image = decode(data['image'])
            first = decode(data['first']) if 'first' in data else None
            ready = time.perf_counter()
            result = model.step(image, first, calibrate=data.get('calibrate', False))
            end = time.perf_counter()
            ok, jpg = cv2.imencode('.jpg', result, [cv2.IMWRITE_JPEG_QUALITY, 94])
            if not ok:
                raise ValueError('预览编码失败')
            last, seq = key, data['index']
            reply = dict(image=base64.b64encode(jpg).decode('ascii'), model=model.version+' / '+kind,
                         device='CPU', graph=False, cuda='', torch='', peakMiB=0, startupMs=startup,
                         inferMs=(end-ready)*1000, processMs=(time.perf_counter()-tick)*1000,
                         index=seq, reset=reset, reference=first is not None, palette=model.palette is not None)
        except Exception as error:
            last = None
            reply = dict(error=str(error)[:160])
        print(json.dumps(reply, separators=(',', ':')), flush=True)


if __name__ == '__main__':
    run(Path(sys.argv[1]))
