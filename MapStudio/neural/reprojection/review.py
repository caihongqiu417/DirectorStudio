"""离线读真实捕获或解析几何样本。只把几何、相机、候选 RGB 送进被测 TypeScript。"""
import argparse
import hashlib
import json
import os
import platform
import struct
import subprocess
import sys
import time
from collections import OrderedDict
from pathlib import Path

for key in ('OPENBLAS_NUM_THREADS', 'OMP_NUM_THREADS', 'MKL_NUM_THREADS'):
    os.environ[key] = '1'
sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path.insert(0, str(ROOT / 'tools'))
# 复用已有的独立 NumPy 评分口径。不会调用训练、推理及权重读写
import learn_preview as ref
from learn_preview import cv2, np
from PIL import Image, ImageDraw, ImageFont

METHODS = ('source', 'raw', 'screen', 'guarded')
COLORS = np.array([[39, 128, 120], [42, 49, 61], [87, 101, 125], [244, 200, 112],
                   [242, 124, 84], [122, 149, 235], [183, 161, 223], [245, 94, 150],
                   [87, 101, 125], [203, 172, 90]], np.uint8)


def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def read(path):
    return json.loads(path.read_text('utf-8-sig'))


def write(path, obj):
    path.write_text(json.dumps(obj, ensure_ascii=False, indent=2, allow_nan=False), 'utf-8')


def pack(a):
    if a.ndim == 3:
        return cv2.cvtColor(a, cv2.COLOR_RGB2RGBA).tobytes()
    if a.dtype.kind == 'f':
        a = np.rint(a * 1000)
    if a.min() < 0 or a.max() >= 2**24:
        raise ValueError('深度或 ID 超出 RGB24')
    return (a.astype('<u4') | 0xff000000).tobytes()


def run_frame(proc, item, options):
    f, meta = item
    head = json.dumps(dict(**meta, options=options), ensure_ascii=False).encode()
    proc.stdin.write(struct.pack('<I', len(head)) + head)
    for key in ('id', 'depth', 'normal', 'raw'):
        proc.stdin.write(pack(f[key]))
    proc.stdin.flush()
    size = proc.stdout.read(4)
    if len(size) != 4:
        raise RuntimeError('重投影进程提前退出，请检查前一条错误')
    result = json.loads(proc.stdout.read(struct.unpack('<I', size)[0]))
    h, w = f['id'].shape
    f['guarded'] = np.frombuffer(proc.stdout.read(h*w*4), np.uint8).reshape(h,w,4)[:,:,:3].copy()
    f['mask'] = np.frombuffer(proc.stdout.read(h*w), np.uint8).reshape(h,w)
    return result


def capture(args):
    root, name = args.root, args.candidate
    path = root/'sequence.json'
    seq = read(path)
    if seq['format'] != 'zaojing/reference@1':
        raise ValueError('需要 zaojing/reference@1')
    track = seq['track']
    fps = args.fps or round(1/float(np.median(np.diff([t['time'] for t in track]))), 6)
    info = dict(path=str(root), world=seq['world'], projectSHA256=seq['sha256'],
                sequenceSHA256=sha(path), candidate=str(name), fps=fps, source=args.source)
    monitor = root/'monitor.json'
    series = None
    if args.series:
        # 兼容独立评测进程的逐帧目录，只读已经完成的图像和报告。对照逐帧摘要检查对齐
        series = read(args.series/'report.json')
        info['series'] = dict(path=str(args.series), reportSHA256=sha(args.series/'report.json'),
                              weightsSHA256=series['report'].get('weights'), flip=series['report'].get('flip'))
        indices = [r['index'] for r in series['frames']]
        if not indices or indices[0]<0 or indices!=list(range(indices[0],indices[-1]+1)):
            raise ValueError('已有结果的帧号必须连续')
    elif monitor.exists():
        log = read(monitor)
        if log['sha256'] != seq['sha256']:
            raise ValueError('已有计时与工程不匹配')
        stats = log['stats'].get(name)
        if stats:
            if len(stats['timings']) != len(track):
                raise ValueError('帧数与已有计时不匹配')
            info['priorMeasurement'] = dict(path=str(monitor), sha256=sha(monitor),
                firstMs=stats['timings'][0]['totalMs'], warmFps=stats['fps'],
                timing=stats['summaries']['totalMs'], stats=stats['timings'][0]['stats'])

    def images():
        for j,i in enumerate(indices if series else range(len(track))):
            t = track[i]
            folder = root/'frames'/f'{i:04}'
            cam = read(folder/'camera.json')
            if t['time'] != cam['time'] or cam['view'] != t['view']:
                raise ValueError(f'相机与轨迹不匹配 {i}')
            size = cam['height'], cam['width']
            f = ref.load(root, i, size, surface=True)
            f['source'] = f[args.source]
            directory = root/name
            if series:
                if f['hash'] != series['frames'][j]['sha256']:
                    raise ValueError(f'第 {i} 帧与模型运行时的捕获不匹配')
                directory = args.series/f'{i:04}'
                files = [directory/(name+'.png')]
                source = cv2.cvtColor(cv2.imread(str(directory/(args.source+'.png'))),cv2.COLOR_BGR2RGB)
                if not np.array_equal(source,f['source']):
                    raise ValueError(f'第 {i} 帧原始输入不一致')
            else:
                files = [p for p in (directory/f'{i:04}.png', directory/f'{i:04}.jpg') if p.is_file()]
            if len(files) != 1:
                raise ValueError(f'第 {i} 帧需要唯一的增强结果')
            f['raw'] = cv2.cvtColor(cv2.imread(str(files[0])), cv2.COLOR_BGR2RGB)
            if f['raw'].shape != f['source'].shape:
                raise ValueError(f'增强结果与几何分辨率不一致 {i}')
            f['candidateSHA256'] = sha(files[0])
            submitted = directory/f'{i:04}-input.jpg'
            if submitted.is_file():
                original = cv2.cvtColor(cv2.imread(str(submitted)), cv2.COLOR_BGR2RGB)
                f['sourceMAE'] = ref.mae(original.astype(np.float32)-f['source'])
                if f['sourceMAE'] > 12:
                    raise ValueError(f'推理输入与指定视图不匹配 {i}')
            if 'priorMeasurement' in info:
                f['priorTotalMs'] = stats['timings'][i]['totalMs']
            sample = dict(frame=i, scope=seq['sha256']+'/'+name, cut=i in args.cut)
            yield f, dict(sample=sample, keys=seq['keys'], seconds=t['time'], revision=0,
                          **{k:cam[k] for k in ('width','height','projection','cameraToWorld')})

    return info, images()


class Film:
    def __init__(self, out, w, h, fps, args):
        font = os.environ.get('REVIEW_FONT', 'C:/Windows/Fonts/msyh.ttc')
        self.font = ImageFont.truetype(font, 17 if w>=440 else 14)
        self.w, self.h = w, h
        self.title = args.title or args.candidate
        self.labels = ['白模输入' if args.source=='block' else '材质输入',
                       '本帧输出  ·  无历史', '重投影  ·  有效处融合',
                       '同机位参考', '直接叠帧  ·  对照', '历史判定  ·  绿为使用']
        self.proc = subprocess.Popen(['ffmpeg','-hide_banner','-loglevel','error','-nostdin',
            '-f','rawvideo','-pix_fmt','rgb24','-s',f'{3*w}x{2*h+144}','-r',str(fps),'-i','-',
            '-an','-threads','2','-c:v','libx264','-preset','veryfast','-crf','15','-pix_fmt','yuv420p',
            '-movflags','+faststart',str(out/'compare.mp4')],stdin=subprocess.PIPE)

    def add(self, f, row):
        w,h = self.w,self.h
        img = Image.new('RGB',(3*w,2*h+144),'#101923')
        draw = ImageDraw.Draw(img)
        def label(x,y,text,ink='#d5e3eb'):
            draw.text((x,y),text,font=self.font,fill=ink)
        label(12,8,self.title+'    /    CPU 离线复测', '#8bddcc')
        label(2*w+10,8,f"第 {row['index']:03} 帧     {row['seconds']:.2f} 秒")
        for j,plane in enumerate([f['source'],f['raw'],f['guarded'],f['beauty'],f['screen'],COLORS[f['mask']]]):
            x,y = (j%3)*w, 40+(j//3)*(h+32)
            label(x+11,y+3,self.labels[j], '#8bddcc' if j==2 else '#d5e3eb')
            img.paste(Image.fromarray(plane),(x,y+30))
        reset = dict(first='开头',scope='换版本',cut='切镜',gap='跳帧',size='改尺寸',
                     revision='全局修改',turn='转向过大',overlap='重叠过少',lens='换镜头')
        note = reset.get(row['reset'],f"历史可用 {row['reasons']['used']/(w*h):.1%}")
        label(12,2*h+111,note, '#8bddcc')
        label(w+11,2*h+111,'橙色为遮挡，粉色为编辑，金色为色差')
        if row.get('event'):
            label(2*w+10,2*h+111,row['event'],'#f7c98d')
        self.proc.stdin.write(img.tobytes())

    def close(self):
        self.proc.stdin.close()
        if self.proc.wait():
            raise RuntimeError('视频编码失败')


def measure(f, meta, previous, paired, row):
    target = f['beauty'].astype(np.float32)
    row.update(ref.scores(f, METHODS))
    if previous is not None and row['reset'] not in ('cut','gap','size','scope','turn','lens'):
        prev = previous
        visible,reveal,mx,my = ref.reproject(f,prev)
        if 'oracle' in f:
            # 解析场景直接沿旧机位的连续射线求交，不用被测算法的通过区域定义真值
            reveal = f['oracle']
            visible &= ~reveal
        edited = f.get('editMask',np.zeros_like(visible))
        visible &= ~edited
        repeated = reveal & ref.reproject(f,paired)[0] if paired is not None else np.zeros_like(visible)
        reject = reveal | edited
        changed = np.any(f['guarded'] != f['raw'],axis=2)
        screen_changed = np.any(f['screen'] != f['raw'],axis=2)
        motion = row['motion'] = dict(visible=int(visible.sum()), revealed=int(reveal.sum()),
            reappeared=int(repeated.sum()), edited=int(edited.sum()), requiredFresh=int(reject.sum()),
            acceptedFresh=int(((f['mask']==0)&reject).sum()), changedFresh=int((changed&reject).sum()),
            screenChangedFresh=int((screen_changed&reject).sum()))
        def delta(name):
            return f[name].astype(np.float32) - cv2.remap(prev[name],mx,my,cv2.INTER_LINEAR)
        truth = delta('beauty')
        for key in METHODS:
            err = f[key].astype(np.float32)-target
            motion[key] = dict(warpResidual=ref.mae(delta(key)-truth,visible),
                revealedMAE=ref.mae(err,reveal),reappearedMAE=ref.mae(err,repeated))
    if paired is not None:
        truth = target - paired['beauty']
        row['return'] = {k:ref.mae(f[k].astype(np.float32)-paired[k]-truth) for k in METHODS}
        row['paired'] = paired['index']
    if row['reset']:
        row['resetMismatch'] = int(np.any(f['raw']!=f['guarded'],axis=2).sum())


def summarize(rows):
    times = [r['ms'] for r in rows if not r['reset']]
    motions = [r['motion'] for r in rows if 'motion' in r]
    back = [r['return'] for r in rows if 'return' in r]
    flags = ['edited','requiredFresh','acceptedFresh','changedFresh','screenChangedFresh']
    return dict(scores=ref.summary(rows,METHODS), motion=ref.temporal_summary(motions,METHODS),
        resets={str(r['index']):r['reset'] for r in rows if r['reset']},
        resetMismatch=sum(r.get('resetMismatch',0) for r in rows),
        fresh={k:sum(m[k] for m in motions) for k in flags}, returnPairs=len(back),
        roundTrip={k:float(np.mean([r[k] for r in back])) for k in METHODS} if back else {},
        firstMs=rows[0]['ms'], steadyMs=dict(zip(('p50','p95'),np.percentile(times,[50,95]).tolist())) if times else None,
        kernelFps=len(rows)*1000/sum(r['ms'] for r in rows))


def main(args):
    out = args.out.resolve()
    if out.is_relative_to(ROOT.parent):
        raise ValueError('请将复测结果放到工程外')
    out.mkdir(parents=True,exist_ok=False)
    if args.synthetic:
        from fixtures import cases
        info, images = cases(args)
    else:
        info, images = capture(args)
    options = dict(fps=info['fps'],history=args.history, colorLimit=args.color_limit)
    rows, film, prev, seen = [], None, None, OrderedDict()
    start = time.perf_counter()
    with subprocess.Popen(['node','--import','tsx',str(HERE/'worker.ts')], cwd=ROOT,
                          stdin=subprocess.PIPE, stdout=subprocess.PIPE) as child:
        try:
            for i,(f,meta) in enumerate(images):
                f['index'] = meta['sample']['frame'] if args.series else i
                if film is None and not args.no_video:
                    film = Film(out,meta['width'],meta['height'],info['fps'],args)
                result = run_frame(child, (f,meta), options)
                row = dict(index=f['index'], seconds=meta['seconds'], sample=meta['sample'], revision=meta['revision'], **result)
                row.update({k:f[k] for k in ('hash','candidateSHA256','sourceMAE','priorTotalMs','event') if k in f})
                # 对照故意在相同屏幕坐标混合，跨切镜也不清除
                f['screen'] = cv2.addWeighted(f['raw'],1-args.history,prev['screen'],args.history,0) if prev else f['raw']
                key = (meta['revision'],meta['sample']['scope'],*np.round(meta['cameraToWorld']+meta['projection'],6))
                paired = seen.get(key)
                if paired is None:
                    seen[key] = {k:f[k] for k in (*METHODS,'beauty','depth','id','projection','cameraToWorld','index')}
                    if len(seen)>64:
                        seen.popitem(last=False)
                measure(f,meta,prev,paired,row)
                if film:
                    film.add(f,row)
                if args.keep:
                    save = out/'frames'/f'{i:04}'
                    save.mkdir(parents=True)
                    for name in ('guarded','screen'):
                        cv2.imwrite(str(save/(name+'.png')),cv2.cvtColor(f[name],cv2.COLOR_RGB2BGR))
                    cv2.imwrite(str(save/'reason.png'),f['mask'])
                rows.append(row)
                prev = f
        finally:
            child.stdin.close()
            if film:
                film.close()
        if child.wait():
            raise RuntimeError('重投影进程失败')
    info.update(cpu=platform.processor(), os=platform.platform(), python=platform.python_version(),
                numpy=np.__version__, opencv=cv2.__version__, node=subprocess.check_output(['node','-v'],text=True).strip(),
                gpu=False, width=meta['width'], height=meta['height'], kernelSHA256=sha(HERE/'history.ts'),
                scoringSHA256=sha(ROOT/'tools'/'learn_preview.py'), options=options,
                offlineSeconds=time.perf_counter()-start)
    report = dict(input=info,allFrames=summarize(rows),start=args.start,selected=summarize(rows[args.start:]))
    write(out/'frames.json',rows)
    write(out/'report.json',report)
    print(json.dumps(report['selected'],ensure_ascii=False))


if __name__=='__main__':
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('root',type=Path)
    cli.add_argument('candidate',help='增强图片目录名，或合成测试的变体名')
    cli.add_argument('out',type=Path)
    cli.add_argument('--title')
    cli.add_argument('--series',type=Path,help='指定已有 report.json 和分帧目录的模型结果根目录')
    cli.add_argument('--source',choices=('block','surface'),default='block')
    cli.add_argument('--fps',type=float)
    cli.add_argument('--start',type=int,default=0)
    cli.add_argument('--cut',type=int,nargs='*',default=[])
    cli.add_argument('--history',type=float,default=.6)
    cli.add_argument('--color-limit',type=float,default=48)
    cli.add_argument('--synthetic',action='store_true')
    cli.add_argument('--no-video',action='store_true')
    cli.add_argument('--keep',action='store_true')
    main(cli.parse_args())
