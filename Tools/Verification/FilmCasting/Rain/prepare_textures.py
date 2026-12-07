"""Blender Studio Rain v2: prepare ZIP textures for a single self-contained GLB."""
from pathlib import Path
from PIL import Image
import sys

source, target = map(Path, sys.argv[1:])
target.mkdir(exist_ok=True, parents=True)
for role in ('head', 'body', 'hands', 'eyes', 'hair', 'jeans', 'shoes'):
    with Image.open(source / f'TEX-rain_{role}_diffuse.png') as image:
        image = image.convert('RGB')
        image.thumbnail((2048, 2048), Image.Resampling.LANCZOS)
        image.save(target / (role + '.jpg'), quality=94, subsampling=0, optimize=True)
