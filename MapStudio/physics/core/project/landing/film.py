"""Compare the full recorded interval and the measured first contact in two views."""
import argparse, json, os, struct, pathlib, subprocess, sys, zipfile, hashlib
from functools import lru_cache
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont
os.environ.update(OPENBLAS_NUM_THREADS="1",OMP_NUM_THREADS="1",MKL_NUM_THREADS="1")
import numpy as np
from scipy.spatial.transform import Rotation as Rot
from scipy.spatial import ConvexHull
root=Path.home()/"Documents/ZaojingReview/CinePhysics-1213/core/project"
def load(file):return json.loads(file.read_text("utf-8-sig"))
def verify(folder,trial,readback,origin,review,surface):
    stream=[]
    audit=[]
    for i in [0,1]:
        actual=readback/f"{i}.directorpack"
        digest=hashlib.sha256(actual.read_bytes()).hexdigest()
        assert digest==hashlib.sha256((review/f"{i}-avoid.directorpack").read_bytes()).hexdigest()
        baseline,candidate=[load(trial/f"{i}-{mode}.json") for mode in ["box","exact480"]]
        assert baseline["hash"]==digest
        doc=load(origin/f"{i}.original.take.json")
        m=next(iter(doc["systems"]["scene"]["scene"]["meshes"].values()))
        vertices=np.vstack([np.asarray(v["positions"]).reshape(-1,3) for v in m["primitives"]])
        states=load(readback/f"{i}.states.json")["states"]
        recorded=[]
        with (readback/f"{i}.bin").open("rb") as f:
            def integer():return struct.unpack("<i",f.read(4))[0]
            for t in range(len(states)):
                assert t==integer()
                for k in range(5):
                    parts=[]
                    for _ in range(integer()):
                        f.read(integer())
                        n=integer()
                        if k<4:f.seek(36*n,1)
                        else:parts.append(np.fromfile(f,dtype="<f4",count=n*9).reshape(-1,3))
                recorded.append(float(np.vstack(parts)[:,1].min()*1000))
            assert not f.read(1)
        errors=np.abs(np.array(recorded)-[v["gapMm"] for v in baseline["frames"]])
        if errors.max()>.02:raise ValueError(("Mesh and Player mismatch",errors.max()))
        stage=surface.parent/load(surface/"run.json")["stage"]
        checks=load(stage/"run.json")
        assert checks["nullGfx"] and checks["rewindChecked"]
        assert checks["inputs"][str(i)]==candidate["hash"]==hashlib.sha256((stage/f"{i}.directorpack").read_bytes()).hexdigest()
        readings=load(surface/f"{i}.json")
        assert [v["tick"] for v in readings]==list(range(len(states)))
        measured=[v["lowestY"]*1000 for v in readings]
        difference=max(abs(f["gapMm"]-p) for f,p in zip(candidate["frames"],measured,strict=True))
        assert difference<.02
        for f,a in zip(candidate["frames"],measured,strict=True):f["gapMm"]=a
        for f,a in zip(baseline["frames"],recorded,strict=True):f["gapMm"]=a
        with zipfile.ZipFile(trial/f"{i}-exact480.directorpack") as z:
            native=json.loads(z.read('project.director'))
        keys=next(p for p in native["props"] if p["id"]==candidate["id"])["motion"]
        readback_errors=[]
        for k in keys:
            t=k["frame"]
            if t<candidate["release"]:continue
            q=Rot.from_euler('YXZ',[k['rotation'][a] for a in 'yxz'],degrees=True)
            pts=q.apply(vertices*[-1,1,1]*[k["scale"][a] for a in 'xyz'])[:,1]+k["position"]["y"]
            readback_errors.append(float(abs(1000*pts.min()-candidate["frames"][t]["gapMm"])))
        assert max(readback_errors)<.001 and len(readback_errors)==len(states)-candidate["release"]
        stream.append((vertices,baseline,candidate))
        audit.append(dict(source=digest,maxHeightErrorMm=float(errors.max()),playerBottomMm=recorded,
            target=candidate["hash"],targetPlayerBottomMm=measured,targetHeightErrorMm=difference,
            maxExportHeightErrorMm=max(readback_errors),sampled=baseline["release"],free=len(readback_errors)))
    (folder/"height.json").write_text(json.dumps(audit,indent=2),"utf8")
    return stream

@lru_cache
def font(px,bold):return ImageFont.truetype(str(Path(os.environ['WINDIR'])/'Fonts'/('msyhbd.ttc' if bold else 'msyh.ttc')),px)

def image(block,raw,count,t,camera):
    vertex,*variants=block
    w,h=1208,734
    im=Image.new('RGB',(w,h),'#0b1420')
    draw=ImageDraw.Draw(im)
    white,muted,green,gold='#f0f6ff','#a5b8cd','#7ae2c6','#ffbf80'
    def label(x,y,s,ink=white,size=18,b=False):
        draw.text((x,y),s,font=font(size,b),fill=ink,anchor="lt")
    label(14,19,('罗盘','青釉杯')[count]+"   /   松手与落地",white,25,True)
    label(425,24,"正面机位" if not camera else "反面机位",muted,19)
    label(707,24,"无声    ·    原速 1×    ·    24 fps",muted)
    label(1050,20,f"F {t:02d}  /  51",white,23,True)
    for j,clip in enumerate(variants):
        pose=clip["frames"][t]
        shift=14+j*596;ink=green if j else gold
        draw.rounded_rectangle((shift,65,shift+583,653),9,fill='#152335')
        label(shift+15,80,'原版   ·   单盒  240 Hz' if not j else '修改版   ·   网格凸包  480 Hz',ink,20,True)
        label(shift+428,81,'首个撞地冲量' if pose["event"] else '持有中' if t<clip["release"] else '已松手',ink,17)
        n=584*336*4
        raw.seek(((count*52+t)*4+camera*2+j)*n)
        im.paste(Image.frombytes("RGBA",(584,336),raw.read(n)),(shift,113))
        label(shift+16,465,"帧末最低点距地",muted,16)
        gap=pose["gapMm"]
        label(shift+16,493,f"{gap:.2f} 毫米",ink if gap>=0 else "#ff8883",22,True)
        start=clip["first"]
        label(shift+16,549,"首次冲量步末    "+f"F{start['tick']}  ·  {start['step']}/{start['steps']}",muted,16)
        label(shift+16,577,f"{round(start['gapMm'],3)+0.:.3f} 毫米",ink,21,True)
        label(shift+272,463,"固定地面   /   侧向投影",muted,15)
        axis=626
        draw.line((shift+260,axis,shift+564,axis),fill=muted,width=2)
        label(shift+267,axis+4,"Y = 0",muted,13)
        p=Rot.from_quat(pose["rotation"]).apply(vertex*pose["scale"])
        xy=np.column_stack((shift+413+p[:,0]*(-625 if camera else 625),axis-(p[:,1]+pose["position"][1])*625))
        if xy[:,1].min()>490:
            hull=ConvexHull(xy)
            draw.polygon([tuple(xy[k]) for k in hull.vertices],fill="#475f7a",outline=ink)
            x,y=xy[xy[:,1].argmax()]
            draw.line((round(x),round(y),round(x),axis),fill=ink,width=2)
            draw.ellipse((x-3,y-3,x+3,y+3),fill=ink)
        else:label(shift+311,550,"尚未进入地面近景",muted,16)
    label(16,671,"两栏同步跟拍真实道具网格，手与身体为关节示意。下方显示最低点高度，负数表示进入地面。",muted,17)
    label(16,702,"帧末读数来自两版作品的 Unity 实采。首次冲量按离线求解子步记录，原片无音轨。",muted,17)
    return im

if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("trial")
    parser.add_argument("views")
    parser.add_argument("--readback",default="read-rn4f0hnv")
    parser.add_argument("--surface",default="surface-gocmwvpa")
    p=parser.parse_args()
    trial=root/"landing"/p.trial
    folder=trial/p.views
    os.environ.update(TEMP=str(folder),TMP=str(folder),MAP_DIST=str(folder))
    blocks=verify(folder,trial,root/"gripcheck"/p.readback,root/"intervals-DWUOFM",root/"review09",root/"gripcheck"/p.surface)
    with (folder/'angles.rgba').open('rb') as raw:
        for camera,name in enumerate(['front','reverse']):
            args=['ffmpeg','-n','-nostdin','-v','error','-threads','1','-filter_threads','1','-f','rawvideo',
                '-framerate','24','-pix_fmt','rgb24','-s','1208x734','-i','-','-an','-vf',
                'scale=in_range=full:out_range=tv:out_color_matrix=bt709,format=yuv420p','-colorspace','bt709',
                '-color_range','tv','-color_primaries','bt709','-color_trc','bt709','-threads','1','-c:v','libx264',
                '-preset','veryfast','-crf','15','-movflags','+faststart',folder/(name+'.mp4')]
            with subprocess.Popen(args,stdin=subprocess.PIPE,creationflags=subprocess.CREATE_NO_WINDOW) as f:
                for i,clip in enumerate(blocks):
                    for t in range(52):
                        im=image(clip,raw,i,t,camera)
                        if t in (48,51):im.save(folder/f"{i}-{name}-F{t}.png")
                        f.stdin.write(im.tobytes())
                f.stdin.close()
                if f.wait():raise RuntimeError("Encoder failed")
    print(folder)
