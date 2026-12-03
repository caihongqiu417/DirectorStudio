"""生成片场原创、可随作品再分发的排练手势。角度均为源骨局部角度，采样 30 Hz。"""
import hashlib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
EXAMPLES = ROOT / "Assets/StreamingAssets/Examples"


def joint(name, offset, *children):
    return name, offset, children


def arm(side, sign):
    def x(length):
        return (sign * length, 0, 0)

    return joint(side+"Shoulder", (sign*5, 7, 0),
                 joint(side+"Arm", x(11), joint(side+"ForeArm", x(29), joint(side+"Hand", x(24)))))


def leg(side, sign):
    return joint(side+"UpLeg", (sign*10, -5, 0),
                 joint(side+"Leg", (0,-43,1), joint(side+"Foot", (0,-42,-1), joint(side+"ToeBase", (0,-5,13)))))


def smooth(keys, frame):
    if frame <= keys[0][0]:
        return keys[0][1]
    for (a, x), (b, y) in zip(keys, keys[1:]):
        if frame <= b:
            t = (frame-a)/(b-a)
            return x+(y-x)*t*t*(3-2*t)
    return keys[-1][1]


def motion():
    skeleton = joint("Hips", (0,0,0),
                     joint("Spine", (0,12,0), joint("Spine1", (0,13,0),
                           joint("Neck", (0,15,0), joint("Head", (0,9,0))), arm("Left",1), arm("Right",-1))),
                     leg("Left",1), leg("Right",-1))
    lines, names = ["HIERARCHY"], []

    def write(node, depth):
        name, off, children = node
        names.append(name)
        prefix = "\t"*depth
        lines.extend([prefix+("ROOT " if depth == 0 else "JOINT ")+"mixamorig:"+name, prefix+"{",
                      prefix+"\tOFFSET "+" ".join(map(str,off)),
                      prefix+"\tCHANNELS "+("6 Xposition Yposition Zposition " if depth == 0 else "3 ")+
                      "Zrotation Xrotation Yrotation"])
        for child in children:
            write(child, depth+1)
        if not children:
            end = (0,12,0) if name == "Head" else ((7 if name.startswith("Left") else -7,0,0) if name.endswith("Hand") else (0,0,6))
            lines.extend([prefix+"\tEnd Site",prefix+"\t{",prefix+"\t\tOFFSET "+" ".join(map(str,end)),prefix+"\t}"])
        lines.append(prefix+"}")

    write(skeleton, 0)
    # 先向身体收腕，肩部转向对手。肘部稍后伸出，手腕最后落稳。
    lines.extend(["MOTION","Frames: 61","Frame Time: 0.0333333333"])
    for f in range(61):
        reach = smooth([(0,0),(10,-.17),(31,1),(39,.91),(60,.92)],f)
        follow = smooth([(0,0),(15,-.10),(36,1),(46,.94),(60,.94)],f)
        wrist = smooth([(0,0),(20,-.25),(40,1),(50,.89),(60,.89)],f)
        weight = smooth([(0,0),(11,-1),(35,1),(57,.7)],f)
        joints = {"Hips":(2*weight,1.2*weight,4*reach),
                  "Spine":(-2*weight,2*reach,5*reach),
                  "Spine1":(-3*weight,3*reach,8*reach),
                  "Neck":(0,-2*weight,-8*reach),
                  "Head":(2*weight,-3*reach,-6*reach),
                  "RightShoulder":(-1-4*reach,2*reach,6*reach),
                  "RightArm":(69-11*reach,-4*reach,10+23*reach),
                  "RightForeArm":(1,-5*follow,17+8*follow),
                  "RightHand":(4-10*wrist,0,5*wrist),
                  "LeftArm":(-69+2*weight,0,-8-4*reach),
                  "LeftForeArm":(-5,0,-14),
                  "LeftUpLeg":(1,3+2*weight,0),"LeftLeg":(0,-6-3*weight,0),
                  "RightUpLeg":(-1,2-weight,0),"RightLeg":(0,-4+weight,0)}
        values = [0,96+.6*weight,1.5*reach]
        for name in names:
            values.extend(joints.get(name,(0,0,0)))
        lines.append(" ".join(f"{v:.4f}" for v in values))
    return ("\n".join(lines)+"\n").encode("ascii")


def v(x,y,z):
    return dict(x=x,y=y,z=z)


def shot(name, start, position, aim, focal, focus):
    return dict(id="s"+str(start),name=name,start=start,target="",keys=[
        dict(frame=start,position=v(*position),aim=v(*aim),focal=focal,focus=focus,aperture=8,roll=0)])


def main():
    data = motion()
    sha = hashlib.sha256(data).hexdigest()
    motions = EXAMPLES/"Motions"
    motions.mkdir(exist_ok=True)
    (motions/(sha+".bvh")).write_bytes(data)

    project = json.loads((EXAMPLES/"WearStudy.director").read_text("utf-8-sig"))
    project.update(title="渡口的罗盘 · 给演员换动作",duration=87,canvasWidth=1280,canvasHeight=720)
    harbor=json.loads((EXAMPLES/"PairedCast.director").read_text("utf-8-sig"))
    project["stage"]=harbor["stage"]
    project["look"]=harbor["look"]
    for node in project["look"]["nodes"]:
        if node["kind"]=="Exposure":node["amount"]=-.25
        if node["kind"]=="Split":node["amount"]=.2
    project["lamps"][0]["intensity"]=1.1
    project["props"]=project["props"][:2]
    compass=project["props"][1]
    compass["wear"]=[]
    points=[("giveThumb","给方拇指",.03968574,.00262892,-.007),("giveIndex","给方食指",.05386894,-.01859128,.0115),
            ("takeThumb","收方拇指",-.01981675,.05663300,-.007),("takeIndex","收方食指",-.05504795,-.01449883,.0115)]
    compass["sockets"]=[dict(id=key,label=label,position=v(x,y,z),forward=v(0,0,-1 if z<0 else 1),join=False)
                        for key,label,x,y,z in points]
    project["actors"][0].update(asset="Sakurada",name="旅人")
    project["actors"][1].update(asset="Shino",name="守渡人",path=[],poses=[])
    # 旋转整个排练空间，摄影机朝向海面。道具和人物各自留在可编辑的轨上。
    for item in project["actors"]+project["props"]+project.get("lamps",[]):
        p=item["position"];p["x"]=-p["x"];p["z"]=-p["z"]
        if "yaw" in item:item["yaw"]=(item["yaw"]+360)%360-180
        if "rotation" in item:item["rotation"]["y"]+=180
    table=project["props"][0]
    table.update(position=v(.91,.31,-.30),scale=v(.66,1,.68),
                 sockets=[dict(id="nearEdge",label="旅人身边的桌角",position=v(.64,.78,-.20),forward=v(0,1,0))])
    project["actors"][0]["position"]=v(.30,0,0)
    project["actors"][1]["position"]=v(-.34,0,.08)
    clip = "bvh:"+sha
    project["importedMotions"] = [dict(asset=clip,name="递出 · 肩肘腕跟随",
        credit="导演片场原创分段关键姿势，30 Hz 采样。允许复制、修改和随作品再分发。",joints=[])]
    project["actors"][0]["actions"] = [dict(clip=clip,start=0,length=47,blend=5,speed=1,sourceSeconds=0,upperBody=False),
                                       dict(clip="Idle",start=43,length=44,blend=4,speed=0,sourceSeconds=.28)]
    project["actors"][1]["actions"][0]["length"] = 87
    for actor,side,angles,hold in [(project["actors"][0],"Right",(-50,50,31.25),3),
                                   (project["actors"][1],"Left",(-12.5,-12.5,-62.5),24)]:
        actor["poses"]=[dict(id="align"+side,name="手腕贴向盘面",start=49,fadeIn=14,hold=hold,fadeOut=8,weight=1,
                             joints=[dict(joint=side+"Hand",degrees=v(*angles))])]
    receiver=project["actors"][1]
    receiver["poses"].append(dict(id="studyCompass",name="接住后收至腰前",start=64,fadeIn=8,hold=15,fadeOut=0,weight=1,
        joints=[dict(joint=bone,degrees=v(*angle)) for bone,angle in [
            ("LeftUpperArm",(-32,8,1)),("LeftForearm",(-24,-5,65)),("LeftHand",(5,-51,44)),("Head",(19,0,-3))]]))
    project["actors"][0]["face"]=[dict(frame=f,lookAt="receiver",eyesOnly=True,eyePitch=p,smile=s,blink=b) for f,p,s,b in
                                [(0,-3,.04,0),(18,-5,.06,0),(36,-9,.1,0),(48,-10,.11,.05),(65,-16,.1,0),(86,-3,.18,0)]]
    project["actors"][1]["face"]=[dict(frame=f,lookAt="giver",eyesOnly=True,eyePitch=p,smile=s,blink=b) for f,p,s,b in
                                [(0,2,.04,0),(25,1,.05,0),(38,-4,.05,.02),(40,-6,.05,.85),
                                 (43,-10,.09,0),(63,-16,.13,0),(73,-24,.15,0),(86,-27,.23,0)]]
    for key in receiver["face"]:
        if key["frame"]>=73:key["lookAt"]=""
    project["contacts"][0].update(start=37,hand="Left",socket="nearEdge",fadeIn=6,hold=4,fadeOut=4)
    project["handoffs"][0].update(carryStart=0,frame=63,carryEnd=-1,approach=14,release=14,
                                   fixedPoint=True,worldPoint=v(-.01,1.23,-.18),giverGripPose="Hold",giverGripWeight=.52,
                                   receiverGripPose="Pinch",receiverGripWeight=.62,giverThumbSocket="giveThumb",
                                   giverIndexSocket="giveIndex",receiverThumbSocket="takeThumb",receiverIndexSocket="takeIndex",
                                   followHolderRotation=True)
    project["shots"] = [
        shot("渡口 · 两人",0,(-.32,1.52,-3.35),(0,1.23,0),44,3.35),
        shot("递出 · 看向对方",19,(.54,1.65,-2.12),(.14,1.47,.02),40,2.2),
        shot("罗盘 · 双手合上",46,(-.28,1.52,-1.48),(-.015,1.26,-.12),57,1.43)]
    tail=project["shots"][-1]["keys"]
    tail.append(dict(tail[0],frame=63,ease=True))
    tail.append(dict(frame=82,position=v(-.42,1.44,-1.86),aim=v(-.27,1.29,-.10),focal=47,
                     focus=1.83,aperture=8,roll=0,ease=True))
    (EXAMPLES/"BvhExchange.director").write_text(json.dumps(project,ensure_ascii=False,indent=2)+"\n","utf-8")
    print(sha, len(data))


if __name__=="__main__":
    main()
