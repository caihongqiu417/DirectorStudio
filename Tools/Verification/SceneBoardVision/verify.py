"""Run in a Windows checkout with a built Player and a running vision-capable chat endpoint."""
import argparse
import base64
import hashlib
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
import threading
import urllib.request
import json
import os
from pathlib import Path
import runpy
import subprocess
import tempfile

from PIL import Image, ImageDraw

here=Path(__file__).resolve().parent
root=here.parents[2]
out=root/"Evidence/SceneBoardModel"
out.mkdir(parents=True,exist_ok=True)

def inputs():
    for i,color in enumerate(["#e9382d","#1e57d4"]):
        im=Image.new("RGB",(432,280),"#d4e3dc")
        draw=ImageDraw.Draw(im)
        draw.rectangle((0,172,432,280),fill="#50696d")
        draw.line((216,128,216,222),fill="#1d292e",width=5)
        draw.arc((215,211,236,234),0,180,fill="#1d292e",width=5)
        draw.pieslice((100,55,332,215),180,360,fill=color)
        for x in range(100,332,58):
            draw.pieslice((x,125,x+58,146),0,180,fill=color)
        im.save(out/("source"+str(i)+".png"))
    for i,src in enumerate(["Einar/海港近景.jpg","Sintel/旅行装微笑-路径追踪.png"]):
        with Image.open(root/"Tools/Verification/FilmCasting"/src) as im:
            im.convert("RGB").save(out/("source"+str(i+2)+".png"))

    # 原图上排中幅为同镜位全身，分别裁出两位演员（保留靴底）。
    with Image.open(root/"Tools/Verification/FilmCasting/Sintel/双人同灯位.jpg") as im:
        im.crop((480,45,730,315)).save(out/"source4.png")
        im.crop((730,45,960,315)).save(out/"source5.png")

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("endpoint")
    parser.add_argument("--unity",type=Path,default=Path("D:/ProgramFiles/Unity6.2/Editor/Data"))
    args=parser.parse_args()
    inputs()
    lib=runpy.run_path(str(root/"Tools/Verification/PoseTiming/verify.py"))
    with tempfile.TemporaryDirectory(prefix="DirectorVisionProbe-") as tmp:
        temp=Path(tmp)
        exe=lib["private_player"](root/"Build/Windows/DirectorStudio.exe",temp,args.unity,here/"SceneBoardVisionProbe.cs")
        source=json.loads((root/"Assets/StreamingAssets/Examples/LayerRehearsal.director").read_text("utf-8-sig"))
        import copy
        a,b=source["actors"][0],copy.deepcopy(source["actors"][0])
        a["name"],b["name"]="岚易","伊禾"
        a["id"],b["id"]="d398f38311b14b70894ec67ed045dcdf","b3ba1d517f3a40ffa651566b84319fca"
        b["position"]["x"]+=2
        source["actors"]=[a,b]
        path=temp/"blank.director";path.write_text(json.dumps(source,ensure_ascii=False),"utf-8")
        log=out/"player.log"
        calls=[]
        class Relay(BaseHTTPRequestHandler):
            def do_POST(self):
                body=self.rfile.read(int(self.headers["content-length"]))
                request=json.loads(body)
                images=[]
                for message in request["messages"]:
                    for part in message["content"]:
                        assert set(part)==({"type","image_url"} if part["type"]=="image_url" else {"type","text"})
                        if part["type"]=="image_url":
                            hdr,data=part["image_url"]["url"].split(",",1)
                            raw=base64.b64decode(data,validate=True)
                            images.append(dict(format=hdr,bytes=len(raw),sha256=hashlib.sha256(raw).hexdigest()))
                req=urllib.request.Request(args.endpoint,body,headers={"Content-Type":"application/json"},method="POST")
                with urllib.request.urlopen(req,timeout=90) as reply:
                    data=reply.read()
                answer=json.loads(data)
                calls.append(dict(images=images,model=answer["model"],reply=json.loads(answer["choices"][0]["message"]["content"])))
                (out/"wire.json").write_text(json.dumps(calls,ensure_ascii=False,indent=2),"utf-8")
                self.send_response(200);self.send_header("Content-type","application/json")
                self.send_header("Content-Length",str(len(data)));self.end_headers();self.wfile.write(data)
        with ThreadingHTTPServer(("127.0.0.1",0),Relay) as proxy:
            thread=threading.Thread(target=proxy.serve_forever,daemon=True);thread.start()
            env=dict(os.environ,DIRECTOR_SCENE_MODEL=f"http://127.0.0.1:{proxy.server_port}/v1/chat/completions",DIRECTOR_SCENE_RESULT=str(out))
            try:
                result=subprocess.run([str(exe),"-batchmode","-force-d3d11","-logFile",str(log),str(path)],cwd=exe.parent,env=env,timeout=245)
            finally:
                proxy.shutdown();thread.join()
        content=log.read_text("utf-8-sig")
        assert result.returncode==0 and "SCENE_MODEL_PASS" in content,content[-9000:]
    print(out/"review.txt")

if __name__=="__main__":
    main()
