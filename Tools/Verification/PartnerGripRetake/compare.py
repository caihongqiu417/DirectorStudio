"""在同一固定机位逐帧比较复拍前后的靴底、肩部和背景。坐标由人工在改前帧标注。"""
import argparse
import json
import re
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont


def inputs(folder):
    files = {}
    for path in folder.glob('*.png'):
        number = re.search(r'(\d+)$', path.stem)
        if number:
            frame = int(number.group(1))
            if frame in files:
                raise ValueError(f'{folder} 有两个文件都标记第 {frame} 帧')
            files[frame] = path
    if not files:
        raise ValueError(f'{folder} 没有以帧号结尾的无损 PNG')
    return files


def load(path):
    return np.asarray(Image.open(path).convert('RGB'))


def box_at(keys, frame, width, height):
    frames = [key[0] for key in keys]
    bounds = [int(round(np.interp(frame, frames, [key[i] for key in keys]))) for i in range(1, 5)]
    x0, y0, x1, y1 = bounds
    if not (0 <= x0 < x1 <= width and 0 <= y0 < y1 <= height):
        raise ValueError(f'第 {frame} 帧矩形无效 {bounds}')
    return bounds


def feature_motion(before, after, bounds):
    # 同一时刻的两张图往返跟踪。前后不一致的角点不能用来估位移。
    x0, y0, x1, y1 = bounds
    h, w = before.shape
    x, y = max(0, x0 - 14), max(0, y0 - 14)
    crop = np.s_[y:min(h, y1 + 14), x:min(w, x1 + 14)]
    a, b = before[crop], after[crop]
    mask = np.zeros(a.shape, np.uint8)
    mask[y0-y:y1-y, x0-x:x1-x] = 255
    p = cv2.goodFeaturesToTrack(a, 32, .025, 3, mask=mask)
    if p is None or len(p) < 3:
        return dict(features=0, medianPx=None, p90Px=None)
    if np.array_equal(before[y0:y1, x0:x1], after[y0:y1, x0:x1]):
        return dict(features=len(p), medianPx=0, p90Px=0)
    params = dict(winSize=(13, 13), maxLevel=2)
    q, out, _ = cv2.calcOpticalFlowPyrLK(a, b, p, None, **params)
    back, inc, _ = cv2.calcOpticalFlowPyrLK(b, a, q, None, **params)
    keep = (out[:, 0] != 0) & (inc[:, 0] != 0) & (np.linalg.norm((p-back)[:, 0], axis=1) < .75)
    displacement = np.linalg.norm((q-p)[keep, 0], axis=1)
    if len(displacement) < 3:
        return dict(features=len(displacement), medianPx=None, p90Px=None)
    return dict(features=len(displacement), medianPx=float(np.median(displacement)), p90Px=float(np.percentile(displacement, 90)))


def overlay(a, b):
    # 亮度轮廓重合为灰，旧帧独有边缘为红，新帧独有边缘为青。
    old = cv2.cvtColor(a, cv2.COLOR_RGB2GRAY)
    new = cv2.cvtColor(b, cv2.COLOR_RGB2GRAY)
    return Image.fromarray(np.stack((old, new, new), axis=-1))


def compare(old, new, annotation, dest, frame_offset=0):
    before, after = inputs(old), inputs(new)
    if before.keys() != after.keys():
        raise ValueError('前后帧号不同，请对照原始作品帧导出')
    regions = annotation['regions']
    results = {region['name']: [] for region in regions}
    worst = {}
    thumbnails = []
    frames = sorted(before)
    font = ImageFont.truetype('C:/Windows/Fonts/msyh.ttc', 16)
    dest.mkdir(parents=True, exist_ok=True)
    for file_frame in frames:
        frame = file_frame + frame_offset
        a, b = load(before[file_frame]), load(after[file_frame])
        if a.shape != b.shape:
            raise ValueError(f'第 {frame} 帧前后分辨率不同')
        h, w = a.shape[:2]
        ag = cv2.cvtColor(a, cv2.COLOR_RGB2GRAY)
        bg = cv2.cvtColor(b, cv2.COLOR_RGB2GRAY)
        whole = np.max(cv2.absdiff(a, b), axis=2)
        marked = Image.fromarray(a)
        draws = ImageDraw.Draw(marked)
        for region in regions:
            keys = region['boxes']
            if frame < keys[0][0] or frame > keys[-1][0]:
                continue
            bounds = box_at(keys, frame, w, h)
            x0, y0, x1, y1 = bounds
            patch = whole[y0:y1, x0:x1]
            row = dict(frame=frame, box=bounds, pixels=int(patch.size), changed=int(np.count_nonzero(patch)),
                       above8=int(np.count_nonzero(patch > 8)), peakChannel=int(np.max(patch)),
                       motion=feature_motion(ag, bg, bounds))
            name = region['name']
            results[name].append(row)
            score = (row['above8']/patch.size, row['changed']/patch.size, row['peakChannel'])
            if name not in worst or score > worst[name][0]:
                worst[name] = (score, frame, a[y0:y1, x0:x1].copy(), b[y0:y1, x0:x1].copy())
            draws.rectangle(bounds, outline=(95, 229, 220), width=2)
            draws.text((x0, max(0, y0-20)), name, font=font, fill='white', stroke_width=2, stroke_fill=(22, 30, 31))
        if file_frame in (frames[0], frames[len(frames)//2], frames[-1]):
            marked.thumbnail((600, 360))
            thumbnails.append(marked.copy())
    summary = {}
    sheet = Image.new('RGB', (850, len(worst)*135), (29, 32, 36))
    draw = ImageDraw.Draw(sheet)
    for i, region in enumerate(regions):
        name = region['name']
        rows = results[name]
        if not rows:
            raise ValueError(f'{name} 的标注与实拍帧号没有重合')
        _, frame, a, b = worst[name]
        ratio = lambda key: max(row[key]/row['pixels'] for row in rows)
        shifts = [r for r in rows if r['motion']['p90Px'] is not None]
        max_shift = max(shifts, key=lambda r:r['motion']['p90Px']) if shifts else None
        summary[name] = dict(measuredFrames=len(rows), identicalFrames=sum(r['changed']==0 for r in rows),
            framesWithDeltaAbove8=[r['frame'] for r in rows if r['above8']>0],
            maxChangedPct=100*ratio('changed'), maxAbove8Pct=100*ratio('above8'), peakDiffFrame=frame,
            featureObservedFrames=len(shifts), maxFrameP90ShiftPx=max_shift['motion']['p90Px'] if shifts else None,
            maxFrameP90ShiftAt=max_shift['frame'] if shifts else None)
        y = i*135
        draw.text((8, y+4), f'{name}    第 {frame} 帧    改前 / 改后 / 双色叠加', font=font, fill=(236, 240, 242))
        for j, img in enumerate((Image.fromarray(a), Image.fromarray(b), overlay(a, b))):
            scale = min(264/img.width, 100/img.height)
            img = img.resize((max(1,round(img.width*scale)),max(1,round(img.height*scale))), Image.Resampling.NEAREST)
            sheet.paste(img, (j*280+8, y+30))
    sheet.save(dest/'同帧局部.png')
    if thumbnails:
        atlas = Image.new('RGB', (sum(im.width for im in thumbnails), max(im.height for im in thumbnails)), (29,32,36))
        x = 0
        for im in thumbnails:
            atlas.paste(im,(x,0))
            x += im.width
        atlas.save(dest/'观察区域.png')
    report = dict(width=w,height=h,first=frames[0]+frame_offset,last=frames[-1]+frame_offset,
                  frames=len(frames),regions=regions,summary=summary,perFrame=results)
    (dest/'像素复核.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),'utf-8')
    return report


if __name__ == '__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('before',type=Path)
    parser.add_argument('after',type=Path)
    parser.add_argument('annotations',type=Path,help='regions 列表，每项包含 name 与 boxes；每个 box 为 [作品帧,左,上,右,下]，两帧间线性插值。')
    parser.add_argument('out',type=Path)
    parser.add_argument('--frame-offset',type=int,default=0,help='作品帧减 PNG 文件帧号')
    args=parser.parse_args()
    report=compare(args.before,args.after,json.loads(args.annotations.read_text('utf-8-sig')),args.out,args.frame_offset)
    print(json.dumps(report['summary'],ensure_ascii=False,indent=2))
