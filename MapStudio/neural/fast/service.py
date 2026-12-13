"""Single local preview worker, binary HTTP/1.1. Benchmark files are opt-in."""
import argparse
import base64
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import threading
import time
from urllib.parse import unquote, urlsplit
import sys

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
from accelerate import FastStream, cv2, np, ref, SHAPE

HOST = '127.0.0.1:48237'
ORIGIN = 'http://' + HOST
BYTES = 512 * 288 * 4


def decode(blob, mode):
    data = np.frombuffer(blob, np.uint8)
    if mode == 'rgba' and len(data) == BYTES:
        return cv2.cvtColor(data.reshape(288, 512, 4), cv2.COLOR_RGBA2BGR)
    if mode == 'jpeg' and len(data) < BYTES and blob[:3] == b'\xff\xd8\xff':
        frame = cv2.imdecode(data, cv2.IMREAD_COLOR)
        if frame is not None and frame.shape == SHAPE:
            return frame
    raise ValueError('需要 512×288 的 RGBA 或 JPEG')


class Channel:
    def __init__(self, weights, factory=FastStream):
        self.models = {kind: factory(weights/(kind+'.json')) for kind in ['surface', 'block']}
        if any(net.kind != kind for kind, net in self.models.items()):
            raise ValueError('权重与输入层不匹配')
        self.lock = threading.Lock()
        self.prev = None

    def frame(self, data, body):
        start = time.perf_counter()
        stream, i, rev = data['stream'], data['index'], data['revision']
        mode, kind, size = data['codec'], data['pass'], data['bytes']
        if (type(stream) != str or not 1 <= len(stream) <= 80 or
                any(type(n) != int or not 0 <= n < 2**53 for n in (i, rev, size)) or
                not 0 < size <= len(body) or kind not in self.models):
            raise ValueError('帧信息有误')
        net = self.models[kind]
        first = decode(body[size:], mode) if len(body) > size else None
        full = decode(body[:size], mode)
        key = (stream, rev, mode, kind)
        reset = self.prev != (key, i-1) or first is not None or data.get('reset') is True
        if reset:
            for m in self.models.values():
                m.reset()
        ready = time.perf_counter()
        out = net.step(full, first, calibrate=data.get('calibrate') is True)
        end = time.perf_counter()
        shot = getattr(net, 'readout', None) is not None
        if data.get('mapOnly') is True and shot and first is not None:
            result = b''
        elif mode == 'jpeg':
            ok, result = cv2.imencode('.jpg', out, [cv2.IMWRITE_JPEG_QUALITY, 94])
            if not ok:
                raise ValueError('编码失败')
        else:
            result = cv2.cvtColor(out, cv2.COLOR_BGR2RGBA)
        self.prev = (key, i)
        info = dict(index=i, reset=reset, palette=shot or net.palette is not None, shot=shot,
                    inferMs=(end-ready)*1000)
        if shot and first is not None:
            # The client can evaluate the same learned map locally from here.
            packed = net.hidden.tobytes() + net.readout.tobytes()
            info['shotMap'] = base64.b64encode(packed).decode('ascii')
        info['processMs'] = (time.perf_counter()-start)*1000
        return info, memoryview(result).cast('B')


class Handler(BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'
    disable_nagle_algorithm = True
    timeout = 15

    def log_message(self, *args):
        pass

    def send(self, body=b'', status=200, mime='application/octet-stream', info=None):
        self.send_response(status)
        self.send_header('Content-Type', mime)
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Cross-Origin-Resource-Policy', 'same-origin')
        self.send_header('Content-Security-Policy', "default-src 'self' blob: data: 'unsafe-inline'")
        if info:
            self.send_header('X-Frame', json.dumps(info, separators=(',', ':')))
        if self.close_connection:
            self.send_header('Connection', 'close')
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        channel = self.server.channel
        if (self.headers.get('Host') != HOST or self.headers.get('Origin') != ORIGIN or
                self.path != '/preview' or self.headers.get('Content-Type') != 'application/octet-stream' or
                'Transfer-Encoding' in self.headers):
            self.close_connection = True
            return self.send(status=403)
        if not channel.lock.acquire(blocking=False):
            self.close_connection = True
            return self.send(status=429)
        try:
            n = int(self.headers['Content-Length'])
            if not 0 < n <= 2*BYTES or len(self.headers['X-Frame']) > 512:
                raise ValueError('画面过大')
            data = json.loads(self.headers['X-Frame'])
            body = self.rfile.read(n)
            if len(body) != n:
                raise ValueError('数据不完整')
            info, result = channel.frame(data, memoryview(body))
            self.send(result, info=info)
        except (BrokenPipeError, ConnectionResetError):
            self.close_connection = True
        except Exception as error:
            channel.prev = None
            self.close_connection = True
            self.send(str(error)[:160].encode(), 400, 'text/plain;charset=utf-8')
        finally:
            channel.lock.release()

    def do_GET(self):
        folder = self.server.bench
        if self.headers.get('Host') != HOST or folder is None:
            return self.send(status=404)
        path = unquote(urlsplit(self.path).path)
        try:
            if path in ('/', '/bench.js', '/bench.css'):
                filename = 'index.html' if path == '/' else path[1:]
                mime = {'html':'text/html', 'css':'text/css', 'js':'text/javascript'}[filename.split('.')[-1]]
                return self.send((folder/filename).read_bytes(), mime=mime)
            if path.startswith('/data/'):
                root = (Path(__file__).resolve().parents[2]/'data').resolve()
                file = (root/path[6:]).resolve()
                if file.is_relative_to(root) and file.suffix.lower() in {'.png','.jpg','.webp','.hdr','.glb','.json'}:
                    return self.send(file.read_bytes())
        except (ValueError, OSError):
            pass
        self.send(status=404)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('weights', type=Path)
    parser.add_argument('--bench', type=Path, help='仅测试时提供页面与本机只读资源')
    modes = parser.add_mutually_exclusive_group()
    modes.add_argument('--reference', action='store_true')
    modes.add_argument('--shot', action='store_true', help='材质稿提供首帧并开启校色时，拟合整段共用的颜色映射')
    args = parser.parse_args()
    factory = ref.Stream if args.reference else FastStream
    if args.shot:
        from shot import ShotStream
        factory = ShotStream
    channel = Channel(args.weights, factory)
    with ThreadingHTTPServer(('127.0.0.1', 48237), Handler) as server:
        server.channel, server.bench = channel, args.bench
        print('ready', flush=True)
        server.serve_forever()
