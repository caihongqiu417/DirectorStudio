"""用发行示例生成分离眼神、俯仰和微笑的真实演员输入，并由正式 Player 导出摄影机帧。"""
import argparse, json, re, shutil, subprocess
from pathlib import Path
root=Path(__file__).resolve().parents[3]
p=argparse.ArgumentParser()
p.add_argument("--source",type=Path,help="可固定前/后同一份 .director 以免示例同时改灯或机位");p.add_argument("output",type=Path);p.add_argument("--player",type=Path);p.add_argument("--tag",default="");p.add_argument("variants",nargs="*")
args=p.parse_intermixed_args();out=args.output.resolve();out.mkdir(parents=True,exist_ok=True)
examples=root/"Assets/StreamingAssets/Examples"
source=(args.source or examples/"BvhExchange.director").resolve()
original=source.read_text("utf-8-sig")
for kind,sha in set(re.findall(r"(glb|bvh):([0-9a-f]{64})",original)):
    file=Path("Models" if kind=="glb" else "Motions")/(sha+"."+kind)
    (out/file).parent.mkdir(exist_ok=True)
    if not (out/file).exists():shutil.copyfile(source.parent/file,out/file)
for mode in args.variants or ["authored","neutral","target","pitch","smile"]:
    d=json.loads(original)
    for a in d["actors"]:
        for k in a["face"]:
            if mode=="neutral":
                k.update(lookAt="",eyeYaw=0,eyePitch=0,smile=0,brow=0,blink=0,mouth=0)
            elif mode=="target":
                k.update(eyeYaw=0,eyePitch=0,smile=0,brow=0,blink=0,mouth=0)
            elif mode=="pitch":
                k.update(lookAt="",eyeYaw=0,smile=0,brow=0,blink=0,mouth=0)
            elif mode=="smile":
                k.update(lookAt="",eyeYaw=0,eyePitch=0,brow=0,blink=0,mouth=0)
            elif mode=="left":k.update(lookAt="",eyeYaw=-16,eyePitch=0,smile=0,brow=0,blink=0,mouth=0)
            elif mode=="right":k.update(lookAt="",eyeYaw=16,eyePitch=0,smile=0,brow=0,blink=0,mouth=0)
            elif mode!="authored":raise ValueError(mode)
    f=out/(mode+".director");f.write_text(json.dumps(d,ensure_ascii=False,indent=2),"utf8")
    if not args.player:continue
    exe=args.player.resolve();prefix=out/(args.tag+mode);video=prefix.with_suffix(".mp4")
    subprocess.run([str(exe),"-batchmode","-force-d3d11","-logFile",str(prefix.with_suffix(".log")),"--render",str(f),str(video),"--width","960","--height","540"],cwd=exe.parent,check=True,timeout=200)
    for frame in [31,63]:
        subprocess.run([shutil.which("ffmpeg"),"-loglevel","error","-y","-i",str(video),"-vf",f"select=eq(n\\,{frame})","-frames:v","1",str(out/f"{args.tag}{mode}-{frame}.png")],check=True)
    print(mode,flush=True)
