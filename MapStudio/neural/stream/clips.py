"""Make original-speed CPU playblasts. Labels sit outside the rendered pixels."""
import argparse
from contextlib import contextmanager
import subprocess
import time
import hashlib
from PIL import Image, ImageDraw, ImageFont
from temporal import Stream, Path, cv2, json, np


def label(width, labels):
    panel = Image.new('RGB', (width*len(labels), 46), '#111d24')
    draw = ImageDraw.Draw(panel)
    font = ImageFont.truetype('msyh.ttc', 20)
    for i, title in enumerate(labels):
        draw.text((i*width+16, 9), title, fill=('#8ae8d1' if i==1 else '#e7ecef'), font=font)
    return cv2.cvtColor(np.asarray(panel), cv2.COLOR_RGB2BGR)


@contextmanager
def video(path, size, fps):
    command = ['ffmpeg','-nostdin','-n','-loglevel','error','-f','rawvideo','-pix_fmt','bgr24',
               '-video_size','%dx%d'%size,'-framerate',str(fps),'-i','-','-an','-c:v','libx264',
               '-threads','2','-preset','veryfast','-crf','15','-pix_fmt','yuv420p',
               '-movflags','+faststart',str(path)]
    with subprocess.Popen(command, stdin=subprocess.PIPE) as encoder:
        try:
            yield lambda bgr: encoder.stdin.write(bgr.tobytes())
        finally:
            encoder.stdin.close()
            if encoder.wait():
                raise RuntimeError('编码失败')


def proof(source):
    records = json.loads((source/'report.json').read_text(encoding='utf8'))
    report = records['report']
    h, w = report['shape']
    fps = round(report['fps'], 6)
    anchor = report.get('anchor')
    suffix = ' · 首帧校色' if anchor else ''
    title = label(w, ['白模', '白模时序试色'+suffix, '同机位成景'])
    bottom = label(w, ['材质稿', '材质时序试色'+suffix, '材质试色 · 关闭记忆'+suffix])
    with video(source/'compare.mp4', (3*w, 2*h+92), fps) as write:
        for i, row in enumerate(records['frames']):
            frame = source/f"{row['index']:04d}"
            def stack(keys):
                return cv2.hconcat([cv2.imread(str(frame/(k+'.png'))) for k in keys])
            both = cv2.vconcat([title,stack(['block','blockTime','beauty']),bottom,
                                stack(['surface','surfaceTime','surfaceStill'])])
            write(both)
            if i in (0, len(records['frames'])//5, len(records['frames'])//2):
                cv2.imwrite(str(source/f"compare-{row['index']:04d}.png"), both)


def infer(source, weights, dest, first, calibrate):
    if calibrate and not first:
        raise ValueError('首帧校色需要 --first')
    dest.mkdir(parents=True, exist_ok=False)
    cap = cv2.VideoCapture(str(source), cv2.CAP_FFMPEG, [cv2.CAP_PROP_N_THREADS, 1])
    if not cap.isOpened():
        raise ValueError(source)
    fps = cap.get(cv2.CAP_PROP_FPS)
    size = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)), int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    w = min(480, size[0]//2*2)
    h = round(w*size[1]/size[0]/2)*2
    net = Stream(weights)
    def shrink(img):
        if img.shape[1::-1] != size:
            raise ValueError('画面尺寸变化或首帧不匹配')
        return cv2.resize(img,(w,h),interpolation=cv2.INTER_AREA)
    seed = shrink(cv2.imread(str(first))) if first else None
    samples = []
    heading = label(w,['简模 · 输入', '时序试色 · 首帧校色' if calibrate else
                        '时序试色 · 有彩色首帧' if first else '时序试色 · 无彩色首帧'])
    tick = time.perf_counter()
    with video(dest/'compare.mp4', (w*2, h+46), fps) as show, video(dest/'output.mp4',(w,h),fps) as write:
        while True:
            ok, img = cap.read()
            if not ok:
                break
            bgr = shrink(img)
            before = time.perf_counter()
            out = net.step(bgr, seed if not samples else None, calibrate=calibrate)
            elapsed = (time.perf_counter()-before)*1000
            i = len(samples)
            samples.append(elapsed)
            write(out)
            pair = cv2.vconcat([heading,cv2.hconcat([bgr,out])])
            if i == 0 and first:
                pair[:46] = label(w,['简模 · 输入', '给定彩色首帧 · 未推理'])
            show(pair)
            if i in (0,1,2,5,10) or i%round(fps)==0:
                cv2.imwrite(str(dest/f'{i:04d}.png'),pair)
            if i % 120 == 0:
                print(i,flush=True)
    seconds = time.perf_counter()-tick
    assert len(samples)==int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
    cap.release()
    def record(path):
        return dict(path=str(path),sha256=hashlib.sha256(path.read_bytes()).hexdigest())
    measured = samples[1:] if first else samples
    report = dict(source=record(source),weights=record(weights),first=record(first) if first else None,
                  frames=len(samples),inputSize=size,size=[w,h],sourceFPS=fps,calibrate=calibrate,
                  firstInferredMs=measured[0],p50=float(np.median(measured[1:])),
                  p95=float(np.percentile(measured[1:],95)),steadyFPS=float(1000/np.mean(measured[1:])),
                  encodeAndInferSeconds=seconds)
    print(report)
    (dest/'clip.json').write_text(json.dumps(dict(report=report,ms=samples),indent=2),encoding='utf8')


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    sub = parser.add_subparsers(dest='cmd', required=True)
    sub.add_parser('proof').add_argument('source',type=Path)
    cli = sub.add_parser('infer')
    for name in ('source','weights','dest'):
        cli.add_argument(name,type=Path)
    cli.add_argument('--first',type=Path)
    cli.add_argument('--calibrate',action='store_true')
    args = parser.parse_args()
    if args.cmd == 'proof':
        proof(args.source)
    else:
        infer(args.source,args.weights,args.dest,args.first,args.calibrate)
