"""Single-frame diffusion baseline for the optional local viewport monitor.

The worker only reads a JPEG and an appearance setting. Geometry and picking
stay in the browser. No generated image is fed back into the next frame.
"""
import argparse
import base64
import json
import os
from pathlib import Path
import sys
import time

os.environ.update(HF_HUB_OFFLINE="1", TRANSFORMERS_OFFLINE="1", TOKENIZERS_PARALLELISM="false",
                  OPENCV_IO_MAX_IMAGE_PIXELS=str(1024 * 1024))
import cv2
import numpy as np
import torch
from diffusers import AutoencoderTiny, UNet2DConditionModel, EulerDiscreteScheduler
from transformers import CLIPTextModel, CLIPTokenizer

DEFAULT = ("cinematic landscape photography, natural weathered materials, atmospheric perspective, "
           "rich colors, directional light, fine detail, realistic environment")
SIZE = (512, 288)
clock = time.perf_counter


class Draft:
    """Use the final Euler step. Fix noise in screen space for reproducibility.

    At t, input x = encoded + sigma(t) * noise. SD-Turbo predicts epsilon
    from x/sqrt(1+sigma²). The last Euler step ends at sigma = 0.
    """
    @torch.inference_mode()
    def __init__(self, home, prompt=DEFAULT, seed=347, graph=True):
        if not torch.cuda.is_available():
            raise RuntimeError("需要支持 CUDA 的本机显卡")
        self.home = Path(home)
        sd = self.home / 'sd-turbo'
        local = dict(local_files_only=True)
        params = dict(**local, use_safetensors=True, torch_dtype=torch.float16)
        self.device = torch.device('cuda')
        self.generator = torch.Generator(device='cuda').manual_seed(seed)
        tok = CLIPTokenizer.from_pretrained(sd / 'tokenizer', **local)
        text = CLIPTextModel.from_pretrained(sd / 'text_encoder', variant='fp16', **params).eval().cuda()
        ids = tok(prompt, return_tensors='pt', truncation=True, padding='max_length', max_length=tok.model_max_length)
        self.context = text(ids.input_ids.cuda())[0]
        del tok, text
        torch.cuda.empty_cache()
        self.vae = AutoencoderTiny.from_pretrained(self.home / 'taesd', **params)
        self.net = UNet2DConditionModel.from_pretrained(sd / 'unet', variant='fp16', **params)
        for module in (self.net, self.vae):
            module.eval().to(device='cuda', memory_format=torch.channels_last)
        scheduler = EulerDiscreteScheduler.from_pretrained(sd / 'scheduler', **local)
        if scheduler.config.prediction_type != 'epsilon':
            raise ValueError("Expected an epsilon predictor")
        # Integer steps with the checkpoint's trailing timestep spacing.
        # For two steps, the second timestamp is 499. For three, it is 332.
        self.levels = {}
        for steps in [2, 3, 4]:
            scheduler.set_timesteps(steps)
            self.levels[steps] = (scheduler.timesteps[-1:].cuda(), scheduler.sigmas[-2].cuda().half())
        w, h = SIZE
        self.rgb = torch.zeros(1, h, w, 3, device='cuda', dtype=torch.uint8)
        self.t, self.sigma = (x.clone() for x in self.levels[2])
        self.noise = torch.randn((1, 4, h//8, w//8), device='cuda', generator=self.generator, dtype=torch.float16)
        self.graph = None
        if graph:
            stream = torch.cuda.Stream()
            stream.wait_stream(torch.cuda.current_stream())
            with torch.cuda.stream(stream):
                for _ in range(3):
                    self.forward()
            torch.cuda.current_stream().wait_stream(stream)
            self.graph = torch.cuda.CUDAGraph()
            with torch.cuda.graph(self.graph):
                self.result = self.forward()
        torch.cuda.synchronize()

    def forward(self):
        pixels = self.rgb.permute(0, 3, 1, 2).half().div(127.5).sub(1)
        z = self.vae.encode(pixels).latents
        noisy = z + self.sigma * self.noise
        residual = self.net(noisy * torch.rsqrt(1 + self.sigma.square()), self.t, self.context, return_dict=False)[0]
        pred = self.vae.decode(noisy - self.sigma * residual, return_dict=False)[0]
        return pred[0].permute(1, 2, 0).add(1).mul(127.5).clamp_(0, 255).round_().byte().contiguous()

    @torch.inference_mode()
    def process(self, rgb, steps):
        if rgb.shape != (SIZE[1], SIZE[0], 3) or steps not in self.levels:
            raise ValueError("预览尺寸或强度不正确")
        t, sigma = self.levels[steps]
        self.t.copy_(t)
        self.sigma.copy_(sigma)
        self.rgb[0].copy_(torch.from_numpy(rgb))
        if self.graph is not None:
            self.graph.replay()
            return self.result.cpu().numpy()
        return self.forward().cpu().numpy()


def run(args):
    started = clock()
    model = Draft(args.home, args.prompt, graph=not args.eager)
    info = dict(model='SD-Turbo + TAESD', device=torch.cuda.get_device_name(), cuda=torch.version.cuda,
                torch=torch.__version__, startupMs=(clock()-started)*1000, graph=model.graph is not None)
    for line in sys.stdin:
        try:
            t = clock()
            data = json.loads(line)
            jpeg = base64.b64decode(data['image'], validate=True)
            bgr = cv2.imdecode(np.frombuffer(jpeg, np.uint8), cv2.IMREAD_COLOR)
            if bgr is None:
                raise ValueError('无法读取输入画面')
            rgb = cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)
            ready = clock()
            predicted = model.process(rgb, data['steps'])
            done = clock()
            ok, out = cv2.imencode('.jpg', cv2.cvtColor(predicted, cv2.COLOR_RGB2BGR),
                                    [int(cv2.IMWRITE_JPEG_QUALITY), 94])
            if not ok:
                raise ValueError("无法写出预览")
            reply = dict(**info, image=base64.b64encode(out).decode('ascii'), inferMs=(done-ready)*1000,
                         processMs=(clock()-t)*1000, peakMiB=torch.cuda.max_memory_allocated()/2**20)
        except Exception as error:
            reply = dict(error=str(error)[:200])
        print(json.dumps(reply, separators=(',', ':')), flush=True)


if __name__ == '__main__':
    cli = argparse.ArgumentParser()
    cli.add_argument('home', type=Path)
    cli.add_argument('--prompt', default=os.environ.get('ZAOJING_VIDEO_PROMPT') or DEFAULT)
    cli.add_argument('--eager', action='store_true')
    run(cli.parse_args())
