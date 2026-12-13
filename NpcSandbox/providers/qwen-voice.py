"""一个进程加载一次 Qwen3-TTS 0.6B CustomVoice，逐句合成以限制显存占用。"""
import json
import os
from pathlib import Path
import struct
import sys
import threading
import time


def offline(event, args):
    if event in ('socket.connect', 'socket.getaddrinfo'):
        raise RuntimeError('本地语音进程禁止网络访问')


def watch_parent():
    """父进程取消或断开即退出。只终止本次合成，避免遍历或操作其他 Python 进程。"""
    try:
        if os.name == "nt":
            # A blocking CRT read on stdin can hold its descriptor lock while
            # PyTorch loads DLLs. Check the pipe without holding that lock.
            import ctypes
            import msvcrt
            from ctypes import wintypes
            peek = ctypes.WinDLL("kernel32", use_last_error=True).PeekNamedPipe
            peek.restype = wintypes.BOOL
            handle = wintypes.HANDLE(msvcrt.get_osfhandle(0))
            waiting = wintypes.DWORD()
            while peek(handle, None, 0, None, ctypes.byref(waiting), None) and not waiting.value:
                time.sleep(.2)
        else:
            os.read(0, 1)
    except OSError:
        pass
    os._exit(130)


def render(np, wav, rate):
    """去掉首尾过长的静音，保留短呼吸，并限制过强的峰值。"""
    samples = np.asarray(wav, dtype=np.float32).reshape(-1)
    if rate != 24000 or not 0 < len(samples) <= 40 * rate or not np.isfinite(samples).all():
        raise ValueError('预置语音格式或长度超限')
    active = np.flatnonzero(np.abs(samples) > .004)
    if not active.size:
        raise ValueError('预置语音为空')
    samples = samples[max(0, active[0] - 960):active[-1] + 2881].copy()
    gain = min(.85 / np.abs(samples).max(), .083 / np.sqrt(np.mean(samples ** 2)), 4.)
    samples *= gain
    fade = np.linspace(0., 1., min(120, len(samples) // 2))
    if len(fade):
        samples[:len(fade)] *= fade
        samples[-len(fade):] *= fade[::-1]
    return np.rint(samples * 32767).astype('<i2').tobytes()


def main():
    # 第三方库有时会打印启动信息，标准输出仅保留给二进制音频。
    output = sys.stdout.buffer
    sys.stdout = sys.stderr
    start = time.monotonic()
    model_dir, device = sys.argv[1:]
    config = json.loads((Path(model_dir) / 'config.json').read_text(encoding='utf8'))
    if config.get('tts_model_type') != 'custom_voice' or config.get('tts_model_size') != '0b6':
        raise ValueError('需要 Qwen3-TTS-12Hz-0.6B-CustomVoice 本地目录')
    lines = json.loads(sys.stdin.readline())
    threading.Thread(target=watch_parent, daemon=True).start()
    os.environ.update(HF_HUB_OFFLINE='1', TRANSFORMERS_OFFLINE='1', HF_HUB_DISABLE_TELEMETRY='1',
                      TOKENIZERS_PARALLELISM='false', GRADIO_ANALYTICS_ENABLED='False',
                      OMP_NUM_THREADS='4', OPENBLAS_NUM_THREADS='4', MKL_NUM_THREADS='4')
    sys.addaudithook(offline)
    import torch
    import numpy as np
    from qwen_tts import Qwen3TTSModel

    torch.set_num_threads(4)
    torch.set_num_interop_threads(1)
    gpu = device.startswith('cuda:')
    if gpu:
        torch.cuda.set_device(device)
    dtype = torch.bfloat16 if gpu and torch.cuda.is_bf16_supported() else torch.float16 if gpu else torch.float32
    tts = Qwen3TTSModel.from_pretrained(model_dir, device_map=device, dtype=dtype,
                                       attn_implementation='sdpa', local_files_only=True)
    loaded = time.monotonic()
    times = []
    with torch.inference_mode():
        for line in lines:
            if line['speaker'] not in ('Vivian', 'Dylan', 'Serena', 'Uncle_Fu'):
                raise ValueError('需要预置声线')
            since = time.monotonic()
            torch.manual_seed(72)
            wavs, rate = tts.generate_custom_voice(text=line['text'], language='Chinese',
                                                   speaker=line['speaker'], non_streaming_mode=True,
                                                   max_new_tokens=480)
            pcm = render(np, wavs[0], rate)
            output.write(struct.pack('<I', len(pcm)))
            output.write(pcm)
            output.flush()
            times.append(round((time.monotonic() - since) * 1000))
    report = dict(loadMs=round((loaded - start) * 1000), linesMs=times,
                  peakMiB=round(torch.cuda.max_memory_reserved() / 1048576) if gpu else None)
    print('npc-voice ' + json.dumps(report), file=sys.stderr)


if __name__ == '__main__':
    main()
