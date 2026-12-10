"""Play an MP4 on a private Windows desktop at its recorded rate; record end of playback."""
import argparse
import json
from pathlib import Path
import shutil
import subprocess
import time
import uuid

import pywintypes
import win32con,win32event,win32process,win32service


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("movie",type=Path);p.add_argument("out",type=Path);args=p.parse_args()
    movie=args.movie.resolve()
    seconds=float(subprocess.check_output(["ffprobe","-v","error","-show_entries","format=duration","-of","csv=p=0",str(movie)],text=True))
    executable=shutil.which("ffplay")
    if executable is None:raise FileNotFoundError("ffplay is required for the real-time playback check")
    name="DirectorPlayback-"+uuid.uuid4().hex[:10]
    desktop=win32service.CreateDesktop(name,0,win32con.MAXIMUM_ALLOWED,pywintypes.SECURITY_ATTRIBUTES())
    si=win32process.STARTUPINFO();si.lpDesktop="winsta0\\"+name
    cmd=[executable,"-autoexit","-sync","video","-noframedrop","-an","-loglevel","error","-nostats",str(movie)]
    start=time.monotonic()
    proc,thread,_,_=win32process.CreateProcess(executable,subprocess.list2cmdline(cmd),None,None,False,win32con.CREATE_NO_WINDOW,None,str(movie.parent),si)
    thread.Close()
    try:
        if win32event.WaitForSingleObject(proc,round((seconds+40)*1000))!=win32con.WAIT_OBJECT_0:
            raise TimeoutError("Playback did not finish")
        elapsed=time.monotonic()-start
        code=win32process.GetExitCodeProcess(proc)
        if code!=0 or elapsed < seconds-.25:raise RuntimeError(f"Unfinished real-time playback: {code}, {elapsed:.3f}s")
        args.out.write_text(json.dumps({"decoder":"ffplay","clock":"video","requestedSpeed":1,"frameDropping":False,
            "movie":movie.name,"mediaSeconds":seconds,"processWallSecondsIncludingStartup":round(elapsed,4),
            "privateDesktop":True,"exit":code},indent=2)+"\n",encoding="utf-8")
    finally:
        proc.Close();desktop.CloseDesktop()


if __name__=="__main__":main()
