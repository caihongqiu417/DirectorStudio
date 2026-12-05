"""用《潮台》的真实命中事件复查低呈现帧率、逐帧缓存、同期声音及选段 MP4。"""
import hashlib
from datetime import datetime
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import wave
from zipfile import ZipFile

import numpy as np
from PIL import Image

tool=Path(__file__).resolve().parent
root=tool.parents[2]
sys.path.insert(0,str(tool.parent/"SceneBoards"))
from verify import fixture

out=root/"Evidence/ClipPlayblast"/datetime.now().strftime("%Y%m%d-%H%M%S-%f")
out.mkdir(exist_ok=True,parents=True)
with tempfile.TemporaryDirectory(prefix="DirectorPlayblast-") as tmp:
    work=Path(tmp)
    exe,_,_=fixture(work,tool/"PlayblastProbe.cs")
    project=work/"film"
    with ZipFile(root/"Tools/Guide/练习作品/潮台·双人战斗.directorpack") as z:z.extractall(project)
    source=project/"project.director"
    doc=json.loads(source.read_text("utf-8-sig"))
    fps=doc["fps"];rate=48000
    t=np.arange(round(rate*doc["duration"]/fps))/rate
    # 前四秒 220 Hz，实际命中约第六秒，此时音调应为 880 Hz。
    samples=(6000*np.sin(2*np.pi*np.where(t<4,220,880)*t)).astype("<i2")
    wavfile=work/"test.wav"
    with wave.open(str(wavfile),"wb") as wav:
        wav.setparams((1,2,rate,0,"NONE",""));wav.writeframes(samples.tobytes())
    media="Media/"+hashlib.sha256(wavfile.read_bytes()).hexdigest()+".wav"
    (project/"Media").mkdir(exist_ok=True);shutil.copyfile(wavfile,project/media)
    doc["dialogue"]=[dict(id="range-audio",actor="",text="命中段同期声",audio=media,start=0,length=doc["duration"]),
                     dict(id="old-caption",actor="",text="前场字幕",audio="",start=0,length=24)]
    source.write_text(json.dumps(doc,ensure_ascii=False),"utf8")
    subprocess.run([str(exe),"-force-d3d11","-screen-fullscreen","0","-screen-width","960","-screen-height","640",
                    "-logFile",str(out/"Player.log"),str(source)],env=dict(os.environ,DIRECTOR_PLAYBLAST_QA=str(out)),
                   cwd=exe.parent,timeout=600,check=True)
    first,impact,last=map(int,(out/"range.txt").read_text().split())
    pairs=[(f"实拍-{f}.png",f"缓存-{f}.png") for f in (first,impact,last)]+[("全身实拍.png","全身缓存.png")]
    errors=[]
    for live,cached in pairs:
        a=np.asarray(Image.open(out/live).convert("RGB"),dtype=float)
        b=np.asarray(Image.open(out/cached).convert("RGB"),dtype=float)
        assert a.shape==b.shape,(a.shape,b.shape)
        error=float(np.abs(a-b).mean());errors.append(error)
        assert error<10,(live,cached,error)
    movie=out/"选段.mp4"
    data=json.loads(subprocess.check_output(["ffprobe","-v","quiet","-show_streams","-of","json",str(movie)]))
    video=next(s for s in data["streams"] if s["codec_type"]=="video")
    audio=next(s for s in data["streams"] if s["codec_type"]=="audio")
    assert int(video["nb_frames"])==last-first+1 and video["avg_frame_rate"]==f"{fps}/1"
    assert abs(float(audio["duration"])-(last-first+1)/fps)<.035 and audio["sample_rate"]=="48000"
    raw=subprocess.check_output(["ffmpeg","-v","error","-i",str(movie),"-map","0:v:0","-pix_fmt","rgb24","-f","rawvideo","-"])
    rgb=np.frombuffer(raw,"u1").reshape(-1,int(video["height"]),int(video["width"]),3)
    for f in (first,impact,last):
        expected=np.asarray(Image.open(out/f"缓存-{f}.png").convert("RGB"),dtype=float)
        assert np.abs(rgb[f-first].astype(float)-expected).mean()<8,f
    pcm=subprocess.check_output(["ffmpeg","-v","error","-i",str(movie),"-map","0:a:0","-ac","1","-ar",str(rate),"-f","f32le","-"])
    sound=np.frombuffer(pcm,"<f4")[2048:-2048]
    freq=np.fft.rfftfreq(sound.size,1/rate)[np.abs(np.fft.rfft(sound*np.hanning(sound.size))).argmax()]
    assert abs(freq-880)<5,freq
    subtitles=(out/"选段.srt").read_text("utf-8-sig")
    assert "前场字幕" not in subtitles and "00:00:00,000" in subtitles and "命中段同期声" in subtitles
    message=(out/"校验.txt").read_text("utf-8-sig")
    message+=f"摄影机首／触碰／末帧、全身素排触碰帧直接渲染和缓存的 RGB 平均绝对差 {errors}（0–255）。\n"
    message+=f"逐帧预演 MP4 共 {last-first+1} 帧，{fps} fps，实测音调 {freq:.1f} Hz，取自原片选段。字幕从本段 0 开始。\n"
    (out/"报告.txt").write_text(message,"utf8");print(message)
