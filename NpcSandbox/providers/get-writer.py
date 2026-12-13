"""按固定版本下载中文编剧模型，支持中断后重试。安装目录独立于工程。"""
import argparse
import concurrent.futures as futures
from hashlib import sha256
from pathlib import Path
import os
import time
import urllib.request as http
from http.client import IncompleteRead

name = "Qwen3.5-9B-Q4_K_M.gguf"
url = "https://huggingface.co/unsloth/Qwen3.5-9B-GGUF/resolve/3885219b6810b007914f3a7950a8d1b469d598a5/" + name
size = 5680522464
digest = "03b74727a860a56338e042c4420bb3f04b2fec5734175f4cb9fa853daf52b7e8"
chunk = 32 * 1024 * 1024

def verify(dest):
    hasher = sha256()
    with dest.open("rb") as stream:
        for part in iter(lambda: stream.read(4*1024*1024), b""):
            hasher.update(part)
    if hasher.hexdigest() != digest:
        raise RuntimeError("SHA-256 mismatch: " + str(dest))

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--dir',type=Path,default=Path(os.getenv("LOCALAPPDATA",Path.home()))/"NpcStage"/"models")
    parser.add_argument('--workers',type=int,default=6)
    parser.add_argument('--small',action='store_true')
    args = parser.parse_args()
    dest=args.dir/name
    if dest.exists():
        verify(dest)
        print("OK",dest)
        return
    folder=args.dir/(name+".parts")
    folder.mkdir(exist_ok=True,parents=True)
    def download(start):
        end=min(start+chunk,size)-1
        filename=folder/str(start)
        if filename.exists() and filename.stat().st_size==end-start+1:
            return filename
        temp=filename.with_suffix('.part')
        first=temp.stat().st_size if temp.exists() else 0
        if first>end-start+1:
            raise ValueError("invalid partial chunk")
        pos=start+first
        attempt=0
        step=4*1024*1024 if getattr(args,'small',False) else chunk
        while pos<=end:
            last=min(pos+step-1,end)
            try:
                req=http.Request(url+('?download=true' if attempt%2 else ''),headers={"Range":f"bytes={pos}-{last}"})
                with http.urlopen(req,timeout=80) as res:
                    if res.headers.get("Content-Range")!=f"bytes {pos}-{last}/{size}":
                        raise ValueError(res.headers.get("Content-Range"))
                    with temp.open('ab') as out:
                        while pos<=last:
                            data=res.read(min(262144,last-pos+1))
                            if not data:
                                raise ValueError("incomplete range")
                            out.write(data)
                            pos+=len(data)
                attempt=0
            except (OSError,ValueError,IncompleteRead) as exc:
                attempt+=1
                step=max(step//2,1024*1024)
                if attempt>12:
                    raise
                print("Retry",pos,str(exc)[:80],flush=True)
                time.sleep(2+attempt)
        temp.replace(filename)
        return filename
    t=time.monotonic()
    with futures.ThreadPoolExecutor(max_workers=args.workers) as pool:
        tasks=[pool.submit(download,start) for start in range(0,size,chunk)]
        for i,task in enumerate(futures.as_completed(tasks),1):
            task.result()
            if i%8==0 or i==1: print(i,len(tasks),round(time.monotonic()-t,2),flush=True)
    temp=dest.with_suffix('.partial')
    with temp.open('wb') as out:
        for task in tasks:
            out.write(task.result().read_bytes())
    verify(temp)
    temp.rename(dest)
    for task in tasks:
        task.result().unlink()
    print("OK",dest,round(time.monotonic()-t,2))

if __name__=="__main__":
    main()
