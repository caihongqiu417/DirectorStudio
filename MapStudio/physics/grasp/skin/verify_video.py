"""Run a local, paced software decode and save a per-frame checksum trail."""
from setup_skin import OUT, save
from film import FF
from time import perf_counter
from pathlib import Path
import json,subprocess


def play(path):
    data=json.loads(subprocess.check_output(["ffprobe","-v","error","-select_streams","v",
        "-show_entries","stream=width,height,avg_frame_rate,nb_frames,duration","-of","json",path]))
    stream,=data["streams"]
    assert stream["width"]==1280 and stream["height"]==720 and stream["avg_frame_rate"]=="24/1"
    checksum=path.with_suffix(".framemd5")
    start=perf_counter()
    subprocess.run(FF+["-y","-i",path,"-an","-vf","realtime","-threads","1","-f","framemd5",checksum],check=True)
    elapsed=perf_counter()-start
    lines=[line for line in checksum.read_text("utf8").splitlines() if line and not line.startswith("#")]
    assert int(stream["nb_frames"])==len(lines)==(76 if "half" in path.name else 104)
    assert [int(s.split(",")[2]) for s in lines]==list(range(len(lines)))
    print(path.name,len(lines),round(elapsed,2),flush=True)
    return dict(name=path.name,stream=stream,pacedDecodeSeconds=elapsed)


if __name__=="__main__":
    folder=OUT/"swept"
    order=["arms-24fps","review-24fps","changes-24fps","reverse-24fps","contact-half"]
    save("swept/video.json",[play(folder/(name+".mp4")) for name in order])
