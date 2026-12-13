"""Read real world joints of both complete candidate and baseline sets."""
from experiment import local,folder,load,run,command,write,sha,EARLY,os,sys,shutil


def capture(validation):
    out=folder("replay")
    print(out,flush=True)
    engine=local(load(validation/"run.json")["engine"])
    jobs=[]
    for source in sorted(validation.glob("early*-*.directorpack")):
        name=source.stem.removeprefix("early")
        file=shutil.copyfile(source,out/(name+".directorpack"))
        assert sha(source)==sha(file)
        jobs.append(dict(label=name,file=str(file),skeleton=True))
    write(out/"input.json",dict(jobs=jobs))
    os.environ["DIRECTOR_CPU_READBACK"]=str(out)
    exe=engine/"player/DirectorStudio.exe"
    log=out/"player.log"
    command([exe,"-batchmode","-nographics","-disable-gpu-skinning","-noaudio","-job-worker-count","1",
             "-logFile",log],exe.parent,out/"stdout.log",720)
    logs=log.read_text("utf8",errors="replace")
    assert "NullGfxDevice" in logs and "READBACK_COMPLETE" in logs
    for job in jobs:
        name=job["label"]
        readback=load(out/(name+".unity.json"))
        source=load(validation/("early"+name+".states.json"))["states"]
        data=dict(fps=readback["fps"],duration=readback["duration"],packageSHA256=sha(out/(name+".directorpack")),
                  coordinates="right-handed, Y up, metres",frames=[],bindings={})
        for actor in readback["actors"]:
            data["bindings"][actor["id"]]=dict(zip(actor["joint"],actor["source"],strict=True))
        for t in range(data["duration"]):
            frame=dict(tick=t,actors=[])
            for actor in readback["actors"]:
                n=len(actor["joint"])
                joints={k:[-p["x"],p["y"],p["z"]] for k,p in zip(actor["joint"],actor["points"][n*t:n*(t+1)],strict=True)}
                for h in source[t]["row"]["hands"]:
                    if h["actor"]!=actor["id"]:continue
                    p=h["wrist"]
                    assert joints[h["hand"]+"Hand"]==[-p["x"],p["y"],p["z"]]
                frame["actors"].append(dict(id=actor["id"],joints=joints))
            data["frames"].append(frame)
        write(out/(name+".json"),data)
    write(out/"source.json",dict(validation=validation.name,rewindExact=True))


if __name__=="__main__":
    capture(local(sys.argv[1]))
