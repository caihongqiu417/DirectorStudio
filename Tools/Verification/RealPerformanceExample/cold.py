"""用未插桩的发行程序从空缓存打开真实动捕练习。传入最终解压目录中的 exe。"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import tempfile
import time
import uuid

from PIL import Image
from window import close, click, out, root, start


def photo(win, folder, name):
    png = folder / (name + '.png')
    win.capture(png)
    with Image.open(png) as img:
        img.convert('RGB').save(folder / (name + '.jpg'), quality=91)


def check(stock, contact=False, output=out):
    output.mkdir(parents=True, exist_ok=True)
    example = 'MotionPartnerContact' if contact else 'MotionPartnerRehearsal'
    title = '牵引与抵住 · 手部接触' if contact else '牵引与抵住 · 双人同期动捕'
    company = 'PerfWin' + uuid.uuid4().hex[:8]
    cache = Path(os.environ['USERPROFILE']) / 'AppData/LocalLow' / company
    assert not cache.exists()
    with tempfile.TemporaryDirectory(prefix='PerfRelease-') as folder:
        temp = Path(folder)
        program = temp / 'Player'
        shutil.copytree(stock.parent, program)
        data = program / 'DirectorStudio_Data'
        cover = data / 'StreamingAssets/Examples/Previews' / (example + '.jpg')
        assert cover.is_file(), cover
        settings = data / 'globalgamemanagers'
        original = settings.read_bytes()
        assert original.count(b'Director Studio') == 1
        settings.write_bytes(original.replace(b'Director Studio', company.encode()))
        (data / 'app.info').write_text(company + '\n导演片场\n', 'utf8')
        source = temp / '空白起场.director'
        source.write_text(json.dumps(dict(version=1, title='空白起场', fps=24, duration=48, actors=[], shots=[])), 'utf8')
        exe = program / stock.name
        asm = Path('DirectorStudio_Data/Managed/Assembly-CSharp.dll')
        hashes = [hashlib.sha256((program / f).read_bytes()).hexdigest() for f in [stock.name, asm]]
        assert hashes == [hashlib.sha256((stock.parent / f).read_bytes()).hexdigest() for f in [stock.name, asm]]
        run, win = start(exe, source, output / '空缓存开场.log')
        try:
            photo(win, output, '空工程入口')
            click(win, 766, 514)
            click(win, 1066, 627)
            time.sleep(.7)
            photo(win, output, '正式版示例库')
            click(win, 900 if contact else 640, 530)
            for _ in range(180):
                draft = next(cache.rglob('当前草稿.director'), None)
                if draft:
                    doc = json.loads(draft.read_text('utf-8-sig'))
                    if doc['title'] == title:
                        break
                time.sleep(.3)
            else:
                photo(win, output, '开场未到达')
                raise RuntimeError('未看到练习写入工作草稿')
            assert len(doc['importedCast']) == len(doc['importedMotions']) == 2
            assert all(len(a['actions']) == 1 and a['terrainFollow'] for a in doc['actors'])
            assert len(doc['shots']) == 1 and doc['duration'] == 82 and doc['fps'] == 24
            if contact:
                cue, = doc['contacts']
                a, b = doc['actors']
                assert cue['actorTarget'] and cue['actor'] == a['id'] and cue['target'] == b['id']
                assert (cue['start'],cue['fadeIn'],cue['hold']) == (13,8,61)
                assert cue['orientToSurface']
            assert all((draft.parent / 'Motions' / (m['asset'].split(':')[-1] + '.bvh')).is_file() for m in doc['importedMotions'])
            click(win, 476, 652)
            time.sleep(.8)
            photo(win, output, '正式版冷开双人排练')
            result = dict(title=doc['title'], frames=doc['duration'], fps=doc['fps'], actors=[a['name'] for a in doc['actors']],
                          routes=[len(a['path']) for a in doc['actors']], takes=[m['name'] for m in doc['importedMotions']],
                          executable=hashes[0], assembly=hashes[1], cover=hashlib.sha256(cover.read_bytes()).hexdigest(),
                          source='独立空缓存，从示例开始打开，在本机新建一份可编辑草稿')
            if contact:
                result['contact'] = cue
            (output / '冷开记录.json').write_text(json.dumps(result, ensure_ascii=False, indent=2), 'utf8')
            print(json.dumps(result, ensure_ascii=False))
        finally:
            close(run, win)


if __name__ == '__main__':
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument('exe', type=Path, nargs='?', default=root / 'Build/Windows/DirectorStudio.exe')
    args.add_argument('--contact', action='store_true', help='打开同一场表演的手部接触复拍')
    opts = args.parse_args()
    check(opts.exe.resolve(), opts.contact, out / '掌面接触' if opts.contact else out)
