"""用相同的 Einar / Sintel、摄影机和真实命中分别导出月刃、折雷及关闭效果的连续影片。"""
import json,os,runpy,shutil,subprocess,sys,tempfile
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont

root=Path(__file__).resolve().parents[3]
tool=Path(__file__).resolve().parent
out=Path(sys.argv[1]).resolve() if len(sys.argv)>1 else root/"Evidence/CombatStyle"
out.mkdir(parents=True,exist_ok=True)
qa=runpy.run_path(str(root/"Tools/Verification/PoseTiming/verify.py"))
v=qa["v"]
width,height=640,360
duration=56

def film():
    assets=root/"Assets/StreamingAssets";cast=[];actors=[]
    (out/"Models").mkdir(exist_ok=True);(out/"Motions").mkdir(exist_ok=True)
    for i,name in enumerate(("Einar","Sintel")):
        src=assets/"Casting"/name/(name+".glb")
        cfg=json.loads(src.with_suffix(".json").read_text("utf-8-sig"));cast.append(cfg)
        dst=out/"Models"/(cfg["asset"][8:]+".glb")
        if not dst.exists():shutil.copyfile(src,dst)
        actors.append(dict(id=name,name=name,asset=cfg["asset"],position=v((i-.5)*2,0,0),yaw=90 if i==0 else -90))
    bank=assets/"Examples/Motions"
    moves=json.loads((bank/"combat.json").read_text("utf-8-sig"))["moves"]
    clips=[next(entry["motion"] for entry in moves if entry["role"]==role) for role in ("cast","hit")]
    for m in clips:
        filename=m["asset"][4:]+".bvh";shutil.copyfile(bank/filename,out/"Motions"/filename)
    cue=dict(id="cast",start=2,launch=18,impact=44,recover=51,attacker="Einar",defender="Sintel",
             sourceClip=clips[0]["asset"],reactionClip=clips[1]["asset"],projectile=True,reach=2.65,radius=.11,arcHeight=.04)
    keys=[dict(frame=f,position=v(x,1.35,z),aim=v(0,1.08,0),focal=36,focus=3.40,aperture=11)
          for f,x,z in [(0,.14,3.58),(55,-.10,3.32)]]
    doc=dict(version=1,title="双人技能造型摄影台",fps=24,duration=duration,shutterAngle=90,
             importedCast=cast,actors=actors,importedMotions=clips,combatCues=[cue],
             stage=dict(set="Studio",weather="Clear",hour=15,intensity=.9),shots=[dict(id="camera",start=0,keys=keys)])
    path=out/"测试片场.director";path.write_text(json.dumps(doc,ensure_ascii=False),"utf8");return path


def decode(path):
    raw=subprocess.check_output(["ffmpeg","-v","error","-i",str(path),"-map","0:v:0","-f","rawvideo","-pix_fmt","rgb24","-"])
    return np.frombuffer(raw,np.uint8).reshape(duration,height,width,3)

def montage(samples,rows,method):
    W,H=240,135;img=Image.new("RGB",(5*W,2*(H+28)),(24,30,35));draw=ImageDraw.Draw(img)
    font=ImageFont.truetype("C:/Windows/Fonts/msyh.ttc",14)
    for j,study in enumerate(rows):
        launch,hit=study["launch"],study["impact"]
        for i,f in enumerate([launch-4,launch+2,(launch+hit)//2,hit+1,hit+4]):
            x,y=i*W,j*(H+28)
            img.paste(Image.fromarray(samples[study["style"]][f]).resize((W,H),Image.Resampling.LANCZOS),(x,y))
            draw.text((x+8,y+H+2),("月刃" if j==0 else "折雷")+"   "+["蓄力","释放","飞行","接触","扩散"][i]+"  f"+str(f),font=font,fill="white")
    img.save(out/(method+"技能造型.jpg"),quality=94)

def measure(samples,studies,method):
    base=samples["off"].astype("int16")
    result={}
    masks=[]
    for row in studies:
        changes=(np.abs(samples[row["style"]].astype("int16")-base).max(axis=3)>30)
        x0,x1=width//32,width-width//32
        region=changes[:,height//8:height-height//10,x0:x1]
        counts=region.sum(axis=(1,2));result[row["style"]]=dict(changedPixels=counts.tolist())
        assert counts[row["launch"]-3]>35 and counts[row["launch"]+3]>80 and counts[row["impact"]+1]>100,(method,row["style"],counts)
        f=(row["launch"]+row["impact"])//2
        weights=np.array([.2126,.7152,.0722])
        masks.append(np.abs((samples[row["style"]][f].astype(np.int16)-base[f])@weights)>15)
        if method=="实时":
            # 头骨附近半径 12 像素。统计实际出手和冲击时因效果而变动的占比，供检查面部遮挡。
            yy,xx=np.ogrid[:height,:width];rates=[]
            for f in range(row["launch"]-5,row["impact"]+5):
                masks=[]
                for k in range(2):
                    head=row["heads"][2*f+k];masks.append((xx-head["x"]*width)**2+(yy-(1-head["y"])*height)**2<=12**2)
                mask=masks[0]|masks[1];rates.append(round(float(changes[f][mask].mean()),4))
            result[row["style"]]["headDiscFraction"]=rates
    result["grayscaleDifferenceMaskIoU"]=round(float(np.logical_and(*masks).sum()/np.logical_or(*masks).sum()),4)
    return result

def main():
    if "--measure-only" not in sys.argv:
        with tempfile.TemporaryDirectory(prefix="CombatStyle-") as work:
            player=qa["private_player"](root/"Build/Windows/DirectorStudio.exe",Path(work),Path("D:/ProgramFiles/Unity6.2/Editor/Data"),tool/"CombatStyleProbe.cs")
            qa["command"](player,[film()],out/"测量.log",dict(os.environ,DIRECTOR_STYLE_QA=str(out)))
            if "--probe-only" in sys.argv:return
            for method,switch in [("实时","--render"),("路径追踪","--trace-movie")]:
                for style in ["crescent","storm","off"]:
                    log=out/(method+"-"+style+".log")
                    subprocess.run([str(player),"-batchmode","-force-d3d11","-logFile",str(log),switch,str(out/(style+".director")),
                        str(out/(method+"-"+style+".mp4")),"--width",str(width),"--height",str(height),"--samples","8","--bounces","2"],check=True,cwd=player.parent,timeout=900)
                    print(method,style,flush=True)
                rows=json.loads((out/"造型阶段.json").read_text("utf-8-sig"))["styles"]
                montage({sty:decode(out/(method+"-"+sty+".mp4")) for sty in ["crescent","storm"]},rows,method)
    report={}
    rows=json.loads((out/"造型阶段.json").read_text("utf-8-sig"))["styles"]
    for method in ["实时","路径追踪"]:
        samples={sty:decode(out/(method+"-"+sty+".mp4")) for sty in ["crescent","storm","off"]}
        montage(samples,rows,method);report[method]=measure(samples,rows,method)
    for row in rows:
        row.pop("heads")
        for stage in ["charge","flight","impact"]:row[stage+"Segments"]=row.pop(stage+"Faces")
    (out/"两种技能造型实测.json").write_text(json.dumps(dict(fps=24,frames=duration,stages=rows,film=report),indent=2,ensure_ascii=False),"utf8")

if __name__=="__main__":main()
