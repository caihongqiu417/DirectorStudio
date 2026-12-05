"""以可见 Windows Player 的真实时钟验收原速与半速、声音、区间循环与整片导出。"""
import array
import hashlib
import json
import math
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import wave

tool=Path(__file__).resolve().parent
root=tool.parents[2]
sys.path.insert(0,str(tool.parent/"SceneBoards"))
from verify import fixture

out=root/"Evidence/ClipReview"
out.mkdir(exist_ok=True,parents=True)
with tempfile.TemporaryDirectory(prefix="DirectorReviewClock-") as temporary:
    work=Path(temporary)
    exe,source,_=fixture(work,tool/"ClipReviewProbe.cs")
    doc=json.loads(source.read_text("utf-8-sig"))
    doc["duration"]=120
    audio=work/"sync.wav"
    samples=array.array("h",(round(6000*math.sin(2*math.pi*441*i/48000)) for i in range(48000*5)))
    with wave.open(str(audio),"wb") as wav:
        wav.setparams((1,2,48000,0,"NONE",""));wav.writeframes(samples.tobytes())
    media="Media/"+hashlib.sha256(audio.read_bytes()).hexdigest()+".wav"
    (work/"Media").mkdir()
    shutil.copyfile(audio,work/media)
    cue=doc["dialogue"][0];cue.update(start=0,length=120,audio=media)
    doc["combatCues"]=[dict(id="review-pair",attacker="cast-a",defender="cast-b",start=40,launch=48,impact=59,
                           recover=74,sourceJoint="RightHand",targetJoint="Chest",guardJoint="LeftHand",reach=1.1,radius=.13,strength=1)]
    source.write_text(json.dumps(doc,ensure_ascii=False),"utf8")
    subprocess.run([str(exe),"-force-d3d11","-screen-fullscreen","0","-screen-width","960","-screen-height","640",
                    "-logFile",str(out/"Player.log"),str(source)],env=dict(os.environ,DIRECTOR_REVIEW_QA=str(work)),
                   cwd=exe.parent,timeout=150,check=True)
    summary=(work/"实时时钟.txt").read_text("utf-8-sig")
    probe=shutil.which("ffprobe")
    if not probe:raise RuntimeError("导出验收需要 PATH 中的 ffprobe")
    data=json.loads(subprocess.check_output([probe,"-v","error","-show_streams","-of","json",str(work/"完整导出.mp4")]))
    video=next(s for s in data["streams"] if s["codec_type"]=="video")
    audio=next(s for s in data["streams"] if s["codec_type"]=="audio")
    assert video["avg_frame_rate"]=="24/1" and int(video["nb_frames"])==120 and abs(float(video["duration"])-5)<.042
    assert abs(float(audio["duration"])-5)<.042 and audio["sample_rate"]=="48000"
    summary+="从半速、循环的 63–72 帧审片状态导出为 120 帧、24 fps、5 秒影片；音频 48 kHz、5 秒。\n"
    (out/"实时时钟.txt").write_text(summary,"utf8")
    shutil.copyfile(work/"完整导出.mp4",out/"完整导出.mp4")
    print(summary)
