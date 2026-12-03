"""检查源片、导演修订、固定镜头与骨骼。传入 --probe 可复用 PoseTiming 的私有探针。"""
import argparse,copy,hashlib,json,math,os,runpy,shutil,subprocess,tempfile
from pathlib import Path
import numpy as np
from PIL import Image,ImageDraw,ImageFont

def read(p):return json.loads(p.read_text("utf8"))
def save(p,d):p.write_text(json.dumps(d,ensure_ascii=False,indent=2),"utf8")
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def pixels(p):return np.frombuffer(subprocess.check_output(["ffmpeg","-loglevel","error","-i",str(p),"-f","rawvideo","-pix_fmt","rgb24","-"]),np.uint8).reshape(-1,480,640,3)
def angle(a,b):
    return np.rad2deg(2*np.arccos(np.clip(abs(np.sum(a*b,axis=1)),-1,1)))
def rotations(raw,role):
    target=[x["final"] for x in raw["samples"] if x["order"]=="forward" and x["joint"]==role]
    a=np.array([[q[k] for k in "xyzw"] for q in target]);return a/np.linalg.norm(a,axis=1)[:,None]

if __name__=="__main__":
    cli=argparse.ArgumentParser(description=__doc__);cli.add_argument("--repo",type=Path,required=True);cli.add_argument("--player",type=Path,required=True)
    cli.add_argument("--probe",type=Path);cli.add_argument("--out",type=Path)
    cli.add_argument("--editor-data",type=Path,default=Path("D:/ProgramFiles/Unity6.2/Editor/Data"))
    args=cli.parse_args();root=args.repo.resolve();out=(args.out or root/"Evidence/ActingReference08").resolve();stock=args.player.resolve()
    impl=runpy.run_path(str(root/"Tools/Verification/PoseTiming/verify.py"))
    probe=args.probe.resolve() if args.probe else impl["private_player"](stock,Path(tempfile.mkdtemp(prefix="director-mocap-bones-")),args.editor_data.resolve())
    m=read(out/"动捕.director");revision=read(out/"导演修订.director")
    without=copy.deepcopy(revision);removed=without["actors"][0].pop("poses")
    compare=copy.deepcopy(m);compare["actors"][0].pop("poses")
    assert compare==without and len(removed)==1 and len(removed[0]["joints"])==1 and removed[0]["joints"][0]["joint"]=="Head"
    assert len(m["shots"])==1 and len(m["shots"][0]["keys"])==1
    source=copy.deepcopy(m);source["actors"][0]["actions"]=[];save(out/"无动捕对照.director",source)
    roles=["Head","RightShoulder","RightUpperArm","RightForearm","RightHand"];data={}
    for title in ["动捕","导演修订","无动捕对照"]:
        dest=out/(title+"-骨样本.json");env=dict(os.environ,DIRECTOR_QA_TIMING_ROLES=",".join(roles),DIRECTOR_QA_TIMING_RESULT=str(dest))
        impl["command"](probe,[out/(title+".director")],out/(title+"-采样.log"),env)
        data[title]=read(dest)
    angles={}
    for role in roles:
        capture=rotations(data["动捕"],role)
        revised=rotations(data["导演修订"],role)
        rest=rotations(data["无动捕对照"],role)
        diff=angle(capture,revised)
        angles[role]=dict(motionVsIdleMaxDegrees=float(max(angle(rest,capture))),editMaxDegrees=float(max(diff)),editPeakFrame=int(np.argmax(diff)))
    assert angles["Head"]["editMaxDegrees"]>12 and all(angles[j]["editMaxDegrees"]<.01 for j in roles[1:]),angles
    assert angles["RightForearm"]["motionVsIdleMaxDegrees"]>20
    left=pixels(out/"动捕.mp4");right=pixels(out/"导演修订.mp4");face=pixels(out/"Ellie-眼睑与嘴角排演.mp4")
    assert len(left)==len(right)==96 and len(face)==72
    for name,frames in [("动捕",left),("导演修订",right)]:
        for n in (39,51):
            Image.fromarray(frames[n]).save(out/(name+"-"+str(n)+".png"))
        Image.fromarray(frames[39]).save(out/(name+"-mp4-检查.png"))
    Image.fromarray(face[37]).save(out/"Ellie-眼睑与嘴角排演-37.png")
    sheet=Image.new("RGB",(960,792),"#151c22");label=ImageDraw.Draw(sheet)
    font=ImageFont.truetype("C:/Windows/Fonts/msyh.ttc",15)
    for i,(name,frames,times) in enumerate([("CMU 握手",left,(0,37,79)),("同一动作加作者点头",right,(0,37,79)),("Ellie 面部排演",face,(0,13,37))]):
        for j,t in enumerate(times):
            sheet.paste(Image.fromarray(frames[t]).resize((320,240)),(j*320,i*264))
            label.text((j*320+7,i*264+241),name+" · "+str(t)+" 帧",font=font,fill="#f1f1ed")
    sheet.save(out/"实机表演对照.jpg",quality=94)
    subprocess.run(["ffmpeg","-loglevel","error","-y","-i",str(out/"动捕.mp4"),"-i",str(out/"导演修订.mp4"),"-filter_complex","[0:v][1:v]hstack[v]",
                    "-map","[v]","-an","-c:v","libx264","-crf","15","-pix_fmt","yuv420p","-movflags","+faststart",str(out/"握手-同镜对照.mp4")],check=True)
    changes={str(k):int(np.any(np.abs(left[k].astype(int)-right[k].astype(int))>8,axis=2).sum()) for k in (0,16,37,56,79)}
    actual=read(out/"原作者工程清点.json")
    summary=dict(player=sha(stock.parent/"DirectorStudio_Data/Managed/Assembly-CSharp.dll"),probe=sha(probe.parent/"DirectorStudio_Data/Managed/Assembly-CSharp.dll"),
                 take="79_06",captureFps=60,sourceRows=590,bvhSha=sha(out/"Sources/79_06.bvh"),bvhRows=591,bvhFrameSeconds=.0083333,
                 originalFrameAtStartZeroBased=222,projectFps=24,projectFrames=96,sourceTimeAtStartSeconds=m["actors"][0]["actions"][0]["sourceSeconds"],
                 playbackSpeed=m["actors"][0]["actions"][0]["speed"],roles=angles,decodedFrameDifferenceOver8=changes,
                 ellie=dict(sourceBlendSha=actual["sha256"],poseAssets=sum(x["poseAsset"] for x in actual["actions"]),
                            actionConstraints=len(actual["actionConstraintUses"]),actionBlocks=len(actual["actions"]),rigNla=actual["rigNla"],active=actual["rigActiveAction"],
                            glbSha=sha(next((out/"Models").glob("*.glb"))),frames=len(face)))
    save(out/"来源与实拍验收.json",summary);print(angles,changes)
