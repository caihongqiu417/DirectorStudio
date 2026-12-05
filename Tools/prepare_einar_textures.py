"""Convert the official Einar TIFFs to runtime PNG maps. Run with Python and Pillow."""
from pathlib import Path
import sys
from PIL import Image

source, output = (Path(value) for value in sys.argv[1:])
output.mkdir(parents=True, exist_ok=True)
for name, file, size in [
    ('skin', 'face/einar_skin.albedo.tif', 2048),
    ('eyes', 'face/eyes.albedo.tif', 1024),
    ('clothing', 'einar.clothing.color_base.tif', 2048),
    ('clothing-normal', 'einar.clothing.normal_base.tif', 2048),
    ('fingers-normal', 'einar.fingers.normal.tif', 512),
    ('sign', 'road_sign.color.tif', 512),
]:
    image = Image.open(source / file).convert('RGB')
    image.thumbnail((size, size), Image.Resampling.LANCZOS)
    image.save(output / (name + '.png'))
# The first three mechanical-arm UDIMs have authored normal maps. Tile 1004 is neutral.
atlas = Image.new('RGB', (2048, 2048), (128, 128, 255))
for tile in range(3):
    with Image.open(source / f'einar.robot_arm.normal_base.{1001+tile}.tif') as image:
        atlas.paste(image.convert('RGB').resize((1024, 1024), Image.Resampling.LANCZOS),
                    (tile % 2 * 1024, (1 - tile // 2) * 1024))
atlas.save(output / 'arm-normal.png')
