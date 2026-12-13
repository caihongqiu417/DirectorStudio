"""python -B tests/test_visual_index.py. The decoder tests need no weights."""
import base64
import io
import sys
from pathlib import Path
import unittest
import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools'))
from visual_index import decode, picture, tensor, regions, Search


def encoded(fmt, size=(97, 48)):
    data = io.BytesIO()
    Image.new('RGB', size, (226, 50, 127)).save(data, fmt)
    return 'data:image/' + fmt.lower() + ';base64,' + base64.b64encode(data.getvalue()).decode()


class Fixture:
    def encode(self, batch):
        return np.ones((len(batch), 384), np.float32) / np.sqrt(384.)


class Tests(unittest.TestCase):
    def test_static_inputs(self):
        for fmt in ('PNG', 'JPEG', 'WEBP'):
            with self.subTest(fmt=fmt):
                im = picture(decode(encoded(fmt)))
                self.assertEqual(im.size, (97, 48))
                self.assertEqual(tensor(im).shape, (3, 224, 224))
                self.assertEqual(tensor(im).dtype, np.float32)
                full, edge = list(regions(im, [[0, 0, 999, 999], [998, 998, 999, 999]]))
                self.assertEqual(im.tobytes(), full.tobytes())
                self.assertEqual(edge.size, (1, 1))

    def test_bad_inputs(self):
        im = Image.new('RGBA', (2, 3))
        with self.assertRaises(ValueError):
            tensor(im)
        for row in ([], [[0, 0, 1, 0]], [[0, 1, 1000, 1]], [[False, 0, 3, 3]], [[0, 0, 2, 2]]*33):
            with self.assertRaises(ValueError):
                list(regions(im, row))
        with self.assertRaises(ValueError):
            picture(decode(encoded('PNG')), True)
        with self.assertRaises(ValueError):
            decode('https://example.invalid/private.png')
        buffer = io.BytesIO()
        im.save(buffer, 'PNG', save_all=True, append_images=[Image.new('RGBA', (2, 3), 'blue')])
        with self.assertRaises(ValueError):
            picture(buffer.getvalue())

    def test_project_models_never_leak_into_next_session(self):
        service = Search.__new__(Search)
        from collections import OrderedDict
        service.cache, service.keys, service.encoder = OrderedDict(), [('builtin', 0, 'a'*64)], Fixture()
        service.vectors = np.zeros((1, 4, 384), np.float32)
        url = encoded('JPEG')
        item = dict(id='private', files=[encoded('PNG', (224, 224))]*4)
        for name in ('private', 'other'):
            item['id'] = name
            row, = service.lookup(dict(image=url, custom=[item]))['matches']
            self.assertEqual([m['id'] for m in row], [name, 'builtin'])
            self.assertEqual(len(service.cache), 1)
        self.assertEqual(len(service.lookup(dict(image=url))['matches'][0]), 1)
        item['id'] = 'builtin'
        with self.assertRaises(ValueError):
            service.lookup(dict(image=url, custom=[item]))


if __name__ == '__main__':
    unittest.main()
