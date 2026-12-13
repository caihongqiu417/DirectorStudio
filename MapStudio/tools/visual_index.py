"""Local-only DINOv2 catalogue. Only --download uses the network.

Build once from tools/catalog-views.mjs. Serve one JSON request per line.
Images and their crops are never persisted by the search process.
"""
import argparse
import base64
import hashlib
import io
import json
import os
from pathlib import Path
import re
import sys
import tempfile
import time
import urllib.request
from collections import OrderedDict

import numpy as np
import onnxruntime as ort
from PIL import Image, ImageOps

MODEL = 'dinov2-small.onnx'
INDEX = 'catalog.npz'
REVISION = '08c606e3123472a388efa59181b677d428f69bbd'
URL = 'https://huggingface.co/onnx-community/dinov2-small-ONNX/resolve/' + REVISION + '/onnx/model.onnx?download=true'
DIGEST = '6266c3cd72db6953cecdcbfeab9422a9f783d96f1a4e296ba70ffbac43b54a18'
VERSION = DIGEST + '/rgb-224-cls-v1'
MEAN = np.array([.485, .456, .406], np.float32)
STD = np.array([.229, .224, .225], np.float32)
VALID_ID = re.compile(r'[a-zA-Z0-9_-]{1,96}')
Image.MAX_IMAGE_PIXELS = 4096**2


def require(test, msg='图片或范围无效，请换一张试试。'):
    if not test:
        raise ValueError(msg)


def verify(path):
    with path.open('rb') as f:
        require(hashlib.file_digest(f, 'sha256').hexdigest() == DIGEST, '图片检索模型校验失败。')


def download(home):
    home.mkdir(parents=True, exist_ok=True)
    target = home / MODEL
    if target.exists():
        return verify(target)
    with tempfile.TemporaryDirectory(dir=home) as tmp:
        staged = Path(tmp) / MODEL
        with urllib.request.urlopen(URL, timeout=90) as source, staged.open('xb') as f:
            while block := source.read(1024 * 1024):
                f.write(block)
                require(f.tell() <= 88513997, '模型大小不符。')
        verify(staged)
        staged.rename(target)


def picture(data, tile=False):
    with Image.open(io.BytesIO(data), formats=('PNG',) if tile else ('PNG', 'JPEG', 'WEBP')) as im:
        require(im.width * im.height <= Image.MAX_IMAGE_PIXELS and getattr(im, 'n_frames', 1) == 1)
        if tile:
            require(im.size == (224, 224))
        return ImageOps.exif_transpose(im).convert('RGBA')


def decode(url, tile=False):
    require(isinstance(url, str))
    head, _, data = url.partition(',')
    require(head in ('data:image/png;base64', 'data:image/jpeg;base64', 'data:image/webp;base64'))
    require(len(data) <= (512 * 1024 if tile else 24 * 1024**2))
    return base64.b64decode(data, validate=True)


def tensor(im):
    # Use the same framing as the four transparent catalogue views. Never
    # stretch an aspect ratio or discard the handles at the side of a crop.
    area = im.getbbox()
    require(area is not None, '图中没有可见内容。')
    im = ImageOps.contain(im.crop(area), (190, 190), Image.Resampling.BICUBIC)
    rgb = Image.new('RGB', (224, 224), (128, 128, 128))
    rgb.paste(im, ((224-im.width)//2, (224-im.height)//2), im.getchannel('A'))
    pixels = np.asarray(rgb, dtype=np.float32) / 255.
    return ((pixels - MEAN) / STD).transpose(2, 0, 1)


class Encoder:
    def __init__(self, home):
        path = home / MODEL
        verify(path)
        opts = ort.SessionOptions()
        opts.intra_op_num_threads = 4
        opts.inter_op_num_threads = 1
        opts.add_session_config_entry('session.intra_op.allow_spinning', '0')
        self.net = ort.InferenceSession(str(path), opts, providers=['CPUExecutionProvider'])

    def encode(self, images):
        batch = np.ascontiguousarray(np.stack([tensor(im) for im in images]))
        features, = self.net.run(['last_hidden_state'], {'pixel_values': batch})
        cls = features[:, 0]
        return cls / np.maximum(1.e-8, np.linalg.norm(cls, axis=-1, keepdims=True))


def build(home, folder):
    start = time.perf_counter()
    encoder = Encoder(home)
    data = json.loads((folder / 'items.json').read_text(encoding='utf-8-sig'))
    keys, vectors, seen = [], [], set()
    for item in data:
        key, variant, digest = item['id'], item['variant'], item['sha256']
        require(VALID_ID.fullmatch(key) and type(variant) is int and 0 <= variant < 4096)
        require((key, variant) not in seen and len(item['files']) == 4)
        seen.add((key, variant))
        source = Path(__file__).resolve().parents[1] / 'data' / 'models' / (key+'.glb')
        with source.open('rb') as f:
            require(hashlib.file_digest(f, 'sha256').hexdigest() == digest, '素材已变动，请重新拍摄。')
        files = [folder / name for name in item['files']]
        require(all(f.resolve().parent == folder.resolve() for f in files))
        keys.append((key, variant, digest))
        vectors.append(encoder.encode([picture(f.read_bytes(), True) for f in files]))
    require(len(vectors) > 0)
    with tempfile.TemporaryDirectory(dir=home) as tmp:
        path = Path(tmp) / INDEX
        np.savez(path, version=VERSION, keys=np.asarray(keys), vectors=np.stack(vectors))
        path.replace(home / INDEX)
    print(json.dumps(dict(variants=len(keys), photos=4*len(keys), sec=round(time.perf_counter()-start, 3))))


def regions(image, boxes):
    require(isinstance(boxes, list) and 1 <= len(boxes) <= 32)
    for box in boxes:
        require(isinstance(box, list) and len(box)==4 and all(type(n) is int for n in box))
        x, y, r, b = box
        require(0 <= x < r <= 999 and 0 <= y < b <= 999)
        w, h = image.size
        # Half-open pixel edges. The normalized maximum reaches the last pixel.
        yield image.crop((x*w//999, y*h//999, (r*w+998)//999, (b*h+998)//999))


class Search:
    def __init__(self, home):
        self.encoder = Encoder(home)
        with np.load(home / INDEX, allow_pickle=False) as catalog:
            require(str(catalog['version']) == VERSION, '请重新建立图片索引。')
            self.keys = [(key, int(variant), sha) for key, variant, sha in catalog['keys'].tolist()]
            self.vectors = catalog['vectors']
            require(self.vectors.shape == (len(self.keys), 4, 384) and np.isfinite(self.vectors).all())
        self.cache = OrderedDict()

    def lookup(self, request):
        start = time.perf_counter()
        image = picture(decode(request['image']))
        crops = regions(image, request.get('boxes', [[0, 0, 999, 999]]))
        # Encode one crop at a time so repeated large boxes don't multiply RAM.
        queries = np.stack([self.encoder.encode([im])[0] for im in crops])
        keys, vectors = self.keys.copy(), [self.vectors]
        taken = {key for key, _, _ in keys}
        custom = request.get('custom', [])
        require(isinstance(custom, list) and len(custom) <= 16)
        for item in custom:
            key, files = item['id'], item['files']
            require(VALID_ID.fullmatch(key) and key not in taken)
            require(isinstance(files, list) and len(files) == 4)
            taken.add(key)
            images = [decode(url, True) for url in files]
            digest = hashlib.sha256(b''.join(hashlib.sha256(buf).digest() for buf in images)).hexdigest()
            if digest not in self.cache:
                self.cache[digest] = self.encoder.encode([picture(buf, True) for buf in images])
                if len(self.cache) > 64:
                    self.cache.popitem(last=False)
            self.cache.move_to_end(digest)
            keys.append((key, 0, digest))
            vectors.append(self.cache[digest][None])
        # One score per placeable model. Several angles of one model must
        # never monopolise all suggestions in the user's library.
        scores = (queries @ np.concatenate(vectors).reshape(-1, 384).T).reshape(len(queries), -1, 4).max(axis=2)
        matches = []
        for row in scores:
            ranked = []
            for i in np.argsort(-row, kind='stable'):
                key, variant, digest = keys[i]
                ranked.append(dict(id=key, variant=variant, sha256=digest, score=round(float(row[i].clip(-1, 1)), 6)))
            matches.append(ranked)
        return dict(matches=matches, model='DINOv2 ViT-S/14 CPU', elapsedMs=round(1000*(time.perf_counter()-start), 2))


def serve(home):
    search = Search(home)
    for line in sys.stdin:
        try:
            result = search.lookup(json.loads(line))
        except Exception:
            result = {'error': '无法比对这些图片，请检查图片大小、内容和所选范围。'}
        print(json.dumps(result, allow_nan=False), flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--home', type=Path, default=Path(os.getenv('LOCALAPPDATA', Path.home()/'.local/share'))/'Zaojing/vision')
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument('--serve', action='store_true')
    group.add_argument('--download', action='store_true')
    group.add_argument('--build', type=Path)
    args = parser.parse_args()
    if args.download:
        download(args.home)
    elif args.build:
        build(args.home, args.build)
    else:
        serve(args.home)
