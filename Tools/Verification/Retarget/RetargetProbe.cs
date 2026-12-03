using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using UnityEngine;

/* 只编入独立验收 Player 的托管程序集。读取真实渲染演员的关节和现场接触报告。 */
public sealed class RetargetProbe:MonoBehaviour
{
    [Serializable] sealed class Entry {public string actor,test,note;public float value,threshold;public bool pass;}
    [Serializable] sealed class ExchangeFrame
    {
        public string name,owner,description;public float error;public bool reachable;
        public Vector3 giverPalm,receiverPalm,giverPoint,receiverPoint,giverShoulder,receiverShoulder;
    }
    [Serializable] sealed class CompassTips {public string name;public Vector3 giverThumb,giverIndex,receiverThumb,receiverIndex,giverThumbLocal,giverIndexLocal,receiverThumbLocal,receiverIndexLocal;public float giverThumbToMesh,giverIndexToMesh,receiverThumbToMesh,receiverIndexToMesh;}
    [Serializable] sealed class TipFrame{public int frame;public string digit;public float weight,error;public Vector3 target,tip;}
    [Serializable] sealed class Report {public List<Entry> checks=new List<Entry>();public List<ExchangeFrame> exchange=new List<ExchangeFrame>();public List<CompassTips> propTips=new List<CompassTips>();public List<TipFrame> tipFrames=new List<TipFrame>();public string failure;}
    readonly Report result=new Report();
    DirectorApp app;string current;
    struct Snapshot {public Vector3 shoulder,elbow,hand,hips,foot,root;public Quaternion lower;}
    void Check(string name,float value,float threshold,bool max=true,string note="")
    {
        result.checks.Add(new Entry{actor=current,test=name,value=value,threshold=threshold,pass=max?value<=threshold:value>=threshold,note=note});
    }
    Snapshot At(int frame)
    {
        app.Seek(frame);
        Vector3 P(string role){if(!app.Stage.TryGetPoseJoint(current,role,out var p,out _))throw new Exception(current+" 缺 "+role);return p;}
        Quaternion R(string role){app.Stage.TryGetPoseJoint(current,role,out _,out var q);return q;}
        app.Stage.GetActorPosition(current,out var root);
        return new Snapshot{shoulder=P("RightUpperArm"),elbow=P("RightForearm"),hand=P("RightHand"),hips=P("Pelvis"),
            foot=P("LeftFoot"),root=root,lower=Quaternion.Inverse(R("RightUpperArm"))*R("RightForearm")};
    }
    static float Arm(Snapshot p)=>Vector3.Distance(p.shoulder,p.elbow);
    static float Lower(Snapshot p)=>Vector3.Distance(p.elbow,p.hand);
    static Vector3 RelativeHand(Snapshot p)=>p.hand-p.shoulder;
    struct GripSample {public Vector3 palm,thumb,index,otherIndex;public float bend;}
    GripSample FingerAt(int frame,string side)
    {
        app.Seek(frame);var s=new GripSample();app.Stage.TryGetHandPoint(current,side,out s.palm);
        if(!app.Stage.TryGetPinchTips(current,side,out s.thumb,out s.index))throw new Exception(current+" 没找到拇指／食指");
        app.Stage.TryGetPinchTips(current,side=="Right"?"Left":"Right",out _,out s.otherIndex);
        s.bend=app.Stage.QaIndexBend(current,side);return s;
    }
    void FingerPhoto(string dir,string mode,GripSample hand)
    {
        var camera=app.Stage.FilmCamera;app.Stage.TryGetPalmNormal(current,"Right",out var normal);
        app.Stage.TryGetPoseJoint(current,"RightHand",out var wrist,out _);
        Vector3 forward=(hand.palm-wrist).normalized,lateral=Vector3.Cross(normal,forward).normalized;
        Vector3 focus=hand.palm+forward*.033f,position=focus+normal*.38f+lateral*.19f+forward*.04f;
        camera.transform.SetPositionAndRotation(position,Quaternion.LookRotation(focus-position,Vector3.up));
        camera.focalLength=43;camera.aperture=30;camera.focusDistance=Vector3.Distance(focus,position);
        var dof=camera.GetComponent<StageFocus>();dof.enabled=false;
        try{Photo(Path.Combine(dir,"外部VRM-"+mode+".png"));}finally{dof.enabled=true;}
    }
    void CompassPhoto(string directory,string name,PropHandoff q)
    {
        app.Seek(63);
        app.Stage.TryGetHandPoint(q.giver,q.giverHand,out var g);app.Stage.TryGetHandPoint(q.receiver,q.receiverHand,out var r);
        var camera=app.Stage.FilmCamera;Vector3 center=(g+r)*.5f,front=(camera.transform.position-center).normalized;
        var tips=new CompassTips{name=name};app.Stage.TryGetPinchTips(q.giver,q.giverHand,out tips.giverThumb,out tips.giverIndex);
        app.Stage.TryGetPinchTips(q.receiver,q.receiverHand,out tips.receiverThumb,out tips.receiverIndex);
        var propRoot=app.GetComponent<SetDesigner>().PropTransform(q.prop);var meshes=propRoot.GetComponentsInChildren<MeshFilter>();
        float Nearest(Vector3 p,out Vector3 bestLocal){
            float best=float.PositiveInfinity;Vector3 nearest=Vector3.zero;
            Vector3 Segment(Vector3 a,Vector3 b){Vector3 d=b-a;return a+Mathf.Clamp01(Vector3.Dot(p-a,d)/Mathf.Max(d.sqrMagnitude,1e-12f))*d;}
            foreach(var filter in meshes){
                var mesh=filter.sharedMesh;if(mesh==null||!mesh.isReadable)continue;
                var vertices=mesh.vertices;for(int i=0;i<vertices.Length;i++)vertices[i]=filter.transform.TransformPoint(vertices[i]);
                var tri=mesh.triangles;for(int i=0;i<tri.Length;i+=3){
                    var a=vertices[tri[i]];var b=vertices[tri[i+1]];var c=vertices[tri[i+2]];var n=Vector3.Cross(b-a,c-a);
                    if(n.sqrMagnitude<1e-16f)continue;
                    bool inside=Vector3.Dot(Vector3.Cross(b-a,p-a),n)>=0&&Vector3.Dot(Vector3.Cross(c-b,p-b),n)>=0&&Vector3.Dot(Vector3.Cross(a-c,p-c),n)>=0;
                    Vector3 point=p-Vector3.Project(p-a,n);
                    if(!inside){point=Segment(a,b);var bc=Segment(b,c);var ca=Segment(c,a);if((bc-p).sqrMagnitude<(point-p).sqrMagnitude)point=bc;if((ca-p).sqrMagnitude<(point-p).sqrMagnitude)point=ca;}
                    float dist=Vector3.Distance(point,p);if(dist<best){best=dist;nearest=point;}
                }
            }bestLocal=propRoot.InverseTransformPoint(nearest);return best;
        }
        tips.giverThumbToMesh=Nearest(tips.giverThumb,out tips.giverThumbLocal);tips.giverIndexToMesh=Nearest(tips.giverIndex,out tips.giverIndexLocal);
        tips.receiverThumbToMesh=Nearest(tips.receiverThumb,out tips.receiverThumbLocal);tips.receiverIndexToMesh=Nearest(tips.receiverIndex,out tips.receiverIndexLocal);result.propTips.Add(tips);
        var look=center+Vector3.up*.012f;Vector3 eye=look+front*.46f+Vector3.up*.10f;
        camera.transform.SetPositionAndRotation(eye,Quaternion.LookRotation(look-eye,Vector3.up));
        camera.focalLength=38;camera.aperture=32;camera.focusDistance=Vector3.Distance(eye,look);
        var dof=camera.GetComponent<StageFocus>();dof.enabled=false;
        try{Photo(Path.Combine(directory,"交接近看-"+name+".png"));}finally{dof.enabled=true;}
    }
    void AuditionWrists(string directory,PropHandoff h)
    {
        if(!string.IsNullOrEmpty(h.giverThumbSocket)||!string.IsNullOrEmpty(h.receiverThumbSocket))return;
        app.Seek(h.frame);
        var cloud=new List<Vector3>();
        foreach(var filter in app.GetComponent<SetDesigner>().PropTransform(h.prop).GetComponentsInChildren<MeshFilter>()){
            var mesh=filter.sharedMesh;if(mesh!=null&&mesh.isReadable)foreach(var v in mesh.vertices)cloud.Add(filter.transform.TransformPoint(v));
        }
        float Dist(Vector3 x){float best=9;foreach(var v in cloud)best=Mathf.Min(best,(v-x).sqrMagnitude);return Mathf.Sqrt(best);}
        var poses=new List<(CastActor actor,ActorPoseKey pose)>();
        foreach(bool giving in new[]{true,false}){
            var a=app.Project.actors.Find(x=>x.id==(giving?h.giver:h.receiver));string side=giving?h.giverHand:h.receiverHand;
            var rot=new JointOffset{joint=side+"Hand"};var pose=new ActorPoseKey{start=h.frame-11,fadeIn=8,hold=12,fadeOut=9,joints=new List<JointOffset>{rot}};
            a.poses.Add(pose);poses.Add((a,pose));
            float Score(Vector3 angle){
                rot.degrees=angle;app.Seek(h.frame);app.Stage.TryGetPinchTips(a.id,side,out var thumb,out var index);
                return Dist(thumb)+Dist(index)+.00004f*angle.magnitude;
            }
            var chosen=Vector3.zero;float bestScore=Score(chosen);
            foreach(float step in new[]{25f,12.5f,6.25f})for(int axis=0;axis<3;axis++){
                Vector3 old=chosen;
                for(int mult=-2;mult<=2;mult++){
                    Vector3 v=old;v[axis]+=step*mult;if(v.magnitude>78)continue;
                    float score=Score(v);if(score<bestScore){chosen=v;bestScore=score;}
                }
            }
            rot.degrees=chosen;Debug.Log("GRIP_WRIST "+a.id+" "+side+" Euler="+chosen.ToString("F2")+" cost="+bestScore);
        }
        CompassPhoto(directory,"腕转角试摆",h);
        foreach(var entry in poses)entry.actor.poses.Remove(entry.pose);
    }
    void SurfaceCheck(string directory,PropHandoff h)
    {
        var p=app.Project;var prop=p.props.Find(q=>q.id==h.prop);
        string[] ids={"giveThumb","giveIndex","takeThumb","takeIndex"};
        bool localTrial=string.IsNullOrEmpty(h.giverThumbSocket)&&string.IsNullOrEmpty(h.receiverThumbSocket);
        if(localTrial){
            var points=new[]{new Vector3(.03968574f,.00262892f,-.007f),new Vector3(.05386894f,-.01859128f,.0115f),new Vector3(-.01981675f,.056633f,-.007f),new Vector3(-.05504795f,-.01449883f,.0115f)};
            for(int i=0;i<4;i++)PropSockets.Set(prop,new PropSocket(ids[i],ids[i],points[i],i%2==0?Vector3.back:Vector3.forward));
            h.giverThumbSocket=ids[0];h.giverIndexSocket=ids[1];h.receiverThumbSocket=ids[2];h.receiverIndexSocket=ids[3];
            for(int i=0;i<2;i++)p.actors.Find(a=>a.id==(i==0?h.giver:h.receiver)).poses.Add(new ActorPoseKey{start=h.frame-11,fadeIn=8,hold=12,fadeOut=9,
                joints=new List<JointOffset>{new JointOffset{joint=i==0?"RightHand":"LeftHand",degrees=i==0?new Vector3(-50,50,31.25f):new Vector3(-12.5f,-12.5f,-62.5f)}}});
        }
        current="罗盘表面";app.Seek(63);var first=new Vector3[4];
        for(int i=0;i<4;i++){
            bool found=app.Stage.TryFingerContact(h.id,i<2,i%2,out var r)&&r.found;
            Check("第63帧 "+ids[i]+" 指尖距真实网格接点 / m",found&&r.weight>.999f?r.error:9,.003f,true,localTrial?"本机试摆":"示例保存配置");
            first[i]=r.tip;
        }
        CompassPhoto(directory,"指尖对准表面",h);
        foreach(int frame in new[]{50,58,61,62,63,64,65,69,75,82}){
            app.Seek(frame);for(int i=0;i<4;i++)if(app.Stage.TryFingerContact(h.id,i<2,i%2,out var r))
                result.tipFrames.Add(new TipFrame{frame=frame,digit=ids[i],weight=r.weight,error=r.error,target=r.target,tip=r.tip});
            if(frame==58||frame==63||frame==65||frame==75)Photo(Path.Combine(directory,"作品-第"+frame+"帧.png"));
            if(frame==82)Photo(Path.Combine(directory,"尾镜-第82帧原画幅.png"),app.Project.canvasWidth,app.Project.canvasHeight);
        }
        app.Seek(85);app.Seek(63);
        for(int i=0;i<4;i++){
            app.Stage.TryFingerContact(h.id,i<2,i%2,out var r);
            Check("倒拖 "+ids[i]+" 指尖位置 / m",Vector3.Distance(first[i],r.tip),.00001f);
        }
        app.Seek(82);app.Stage.TryFingerContact(h.id,false,1,out var held);
        Check("手持运动后接点随罗盘移动 / m",Vector3.Distance(held.target,app.GetComponent<SetDesigner>().PropTransform(h.prop).TransformPoint(prop.sockets.Find(x=>x.id==h.receiverIndexSocket).position)),.00001f);
        if(h.followHolderRotation){
            var rig=app.GetComponent<SetDesigner>().PropTransform(h.prop);var savedRot=rig.rotation;
            Check("随持有手转动，第82帧收方食指仍贴面点 / m",held.error,.003f);
            h.followHolderRotation=false;app.Seek(82);app.Stage.TryFingerContact(h.id,false,1,out var worldFixed);
            // 此样例收手时演员翻转罗盘。1 厘米足以让指尖明显脱离原有面点。
            Check("本例收手后锁世界朝向比随手旋转至少多 1 厘米 / m",worldFixed.error-held.error,.01f,false,
                "锁世界 "+(worldFixed.error*1000).ToString("F3")+" mm；随手 "+(held.error*1000).ToString("F3")+" mm");
            h.followHolderRotation=true;app.Seek(48);app.Seek(92);app.Seek(82);
            Check("跨交接倒拖后道具朝向 / 度",Quaternion.Angle(savedRot,rig.rotation),.04f);
        }
        string oldId=h.receiverIndexSocket;h.receiverIndexSocket="missing-test";app.Seek(63);app.Stage.TryFingerContact(h.id,false,1,out var absent);
        Check("删除或缺接点有反馈",!absent.found&&!string.IsNullOrEmpty(absent.problem)?1:0,1,false);h.receiverIndexSocket=oldId;
        var bad=prop.sockets.Find(x=>x.id==h.receiverIndexSocket);var original=bad;bad.position+=Vector3.up;PropSockets.Set(prop,bad);
        app.Seek(63);app.Stage.TryFingerContact(h.id,false,1,out var unreachable);
        Check("超出指长的接点留下真实误差 / m",unreachable.error,.50f,false);PropSockets.Set(prop,original);
    }
    void Photo(string path,int width=800,int height=360)
    {
        var cam=app.Stage.FilmCamera;var active=RenderTexture.active;var output=cam.targetTexture;var rect=cam.rect;
        var rt=RenderTexture.GetTemporary(width,height,24,RenderTextureFormat.ARGB32,RenderTextureReadWrite.sRGB);
        var image=new Texture2D(rt.width,rt.height,TextureFormat.RGB24,false);
        try{
            cam.targetTexture=rt;cam.rect=new Rect(0,0,1,1);cam.Render();RenderTexture.active=rt;
            image.ReadPixels(new Rect(0,0,rt.width,rt.height),0,0);image.Apply();File.WriteAllBytes(path,image.EncodeToPNG());
        }finally{cam.targetTexture=output;cam.rect=rect;RenderTexture.active=active;RenderTexture.ReleaseTemporary(rt);Destroy(image);}
    }
    float[] Shapes()
    {
        var weights=new List<float>();
        foreach(var skin in app.Stage.transform.Find(current).GetComponentsInChildren<SkinnedMeshRenderer>())
            for(int i=0;i<skin.sharedMesh.blendShapeCount;i++)weights.Add(skin.GetBlendShapeWeight(i));
        return weights.ToArray();
    }
    IEnumerator Start()
    {
        yield return null;
        app=FindFirstObjectByType<DirectorApp>();string f=Environment.GetEnvironmentVariable("DIRECTOR_RETARGET_RESULT");
        try{
            if(app.Project.importedMotions.Count!=4)throw new Exception("未载入四份独立BVH "+app.Status);
            string clip=app.Project.importedMotions[0].asset;
            var outgoing=app.Project.actors.Select(x=>x.actions[0]).ToArray();string directory=Path.GetDirectoryName(f);
            foreach(var person in app.Project.actors)if(person.id!="vrm")person.yaw=180;
            foreach(var person in app.Project.actors)person.actions.Clear();app.Seek(0);Photo(Path.Combine(directory,"原生待机.png"));
            for(int i=0;i<outgoing.Length;i++)app.Project.actors[i].actions.Add(outgoing[i]);
            app.Seek(0);Photo(Path.Combine(directory,"BVH水平姿势.png"));app.Seek(12);Photo(Path.Combine(directory,"BVH抬臂姿势.png"));
            foreach(var person in app.Project.actors)person.yaw=0;
            foreach(var a in app.Project.actors){
                current=a.id;var cue=a.actions[0];var p=app.Project;
                foreach(var motion in p.importedMotions){
                    bool ok=app.Stage.CanUseBvh(a.id,motion.asset,out var description);
                    Check("识别 "+motion.name,ok?1:0,1,false,description);
                }
                var anatomy=app.Stage.QaRest(p,a,out var importedBindAngle);
                var bind=At(0);var peak=At(12);
                Check("目标零姿上臂离水平角（记录） / 度",importedBindAngle,180);
                var level=anatomy*Vector3.right;var up=anatomy*Vector3.up;
                Check("源水平上臂对目标肘方向误差 / 度",Vector3.Angle(level,bind.elbow-bind.shoulder),1.1f);
                Vector3 Lift(float deg)=>level*Mathf.Cos(deg*Mathf.Deg2Rad)+up*Mathf.Sin(deg*Mathf.Deg2Rad);
                Check("源抬臂43度对目标肘方向误差 / 度",Vector3.Angle(Lift(43),peak.elbow-peak.shoulder),1.1f);
                Check("源前臂79度对目标腕方向误差 / 度",Vector3.Angle(Lift(79),peak.hand-peak.elbow),1.1f);
                Check("抬起右手 / m",peak.hand.y-bind.hand.y,0.12f,false);
                Check("目标上臂长度变化 / m",Mathf.Abs(Arm(peak)-Arm(bind)),.0001f);
                Check("目标前臂长度变化 / m",Mathf.Abs(Lower(peak)-Lower(bind)),.0001f);
                Check("源水平根运动对演员走位的影响 / m",Vector3.Distance(peak.root,bind.root),.00001f);
                Check("源髋水平位移泄漏 / m",new Vector2(peak.hips.x-bind.hips.x,peak.hips.z-bind.hips.z).magnitude,.0001f);
                Check("按人物比例传入髋部升高 / m",peak.hips.y-bind.hips.y,.04f,false);
                Check("肘关节相对上臂的角度增量 / 度",Mathf.Abs(36-Quaternion.Angle(bind.lower,peak.lower)),.15f);
                At(24);Check("倒拖手腕误差 / m",Vector3.Distance(At(12).hand,peak.hand),.00001f);
                cue.speed=2;Check("双速第6帧对原速第12帧 / m",Vector3.Distance(At(6).hand,peak.hand),.00001f);
                cue.speed=0;cue.sourceSeconds=.5f;Check("源偏移半秒 / m",Vector3.Distance(At(0).hand,peak.hand),.00001f);
                cue.speed=-1;cue.sourceSeconds=1;Check("反向起播 / m",Vector3.Distance(At(12).hand,peak.hand),.00001f);
                cue.speed=2;cue.sourceSeconds=0;cue.trimSourceEnd=true;cue.sourceEndSeconds=.5f;
                Check("裁掉范围以外的源尾 / m",Vector3.Distance(At(18).hand,peak.hand),.00001f);cue.trimSourceEnd=false;

                cue.speed=1;cue.sourceSeconds=0;
                cue.timing=new List<ActionTimingPoint>{new ActionTimingPoint(.25f,.5f)};
                Check("非线性速度关键点 / m",Vector3.Distance(At(6).hand,peak.hand),.00001f);cue.timing.Clear();
                a.actions.Clear();var native=At(6);
                cue.upperBody=true;cue.speed=0;cue.sourceSeconds=.5f;a.actions.Add(cue);var upper=At(6);
                Check("上身蒙版保留原生脚 / m",Vector3.Distance(upper.foot,native.foot),.00001f);
                cue.upperBody=false;var full=At(6);
                cue.blend=12;var half=At(6);
                Check("半权重前臂四元数 / 度",Quaternion.Angle(Quaternion.Slerp(native.lower,full.lower,.5f),half.lower),.18f);
                cue.blend=0;cue.speed=1;cue.sourceSeconds=0;
                var full12=At(12);
                a.poses.Add(new ActorPoseKey{start=12,fadeIn=0,hold=1,fadeOut=0,joints=new List<JointOffset>{new JointOffset{joint="RightForearm",degrees=new Vector3(0,0,9)}}});
                Check("后置手绘姿势叠加9度 / 度",Mathf.Abs(9-Quaternion.Angle(At(12).lower,full12.lower)),.2f);
                a.poses.Clear();
                At(12);var quiet=Shapes();a.face.Add(new FaceKey{frame=0,driveMappedFaces=true,smile=.72f});At(12);
                var smile=Shapes();Check("BVH 后的微笑形态增量 / 权重百分点",smile.Zip(quiet,(x,y)=>Mathf.Abs(x-y)).DefaultIfEmpty().Max(),10,false);
                p.dialogue.Add(new DialogueCue{id="lip",actor=current,start=0,length=60,lips=new DialogueLipTrack{segments=new List<LipSegment>{new LipSegment{id="v",shape="D",start=0,end=1,weight=.86f}}}});
                At(12);var mouth=Shapes();Check("对白口型相对微笑的形态增量 / 权重百分点",mouth.Zip(smile,(x,y)=>Mathf.Abs(x-y)).DefaultIfEmpty().Max(),10,false);
                p.dialogue.Clear();a.face.Clear();
                var raised=At(12);app.Stage.TryGetHandPoint(current,"Right",out var palm);
                Vector3 target=Vector3.MoveTowards(palm,raised.shoulder,.045f);
                app.Edit("放入真实桌面接点",()=>{
                    p.props.Add(new StageProp{id="table",asset="Table",position=target-new Vector3(0,.78f,-.30f)});
                    p.contacts.Add(new HandContactKey{id="ik",actor=current,target="table",socket="Tabletop",start=0,hold=30,fadeIn=0,fadeOut=0,orientToSurface=false});
                });
                At(12);bool touched=app.Stage.TryGetContact("ik",out var contact)&&contact.hasPoint;
                Check("后置桌面手部接触误差 / m",touched?contact.error:99,.008f);
                app.Edit("移走接点",()=>{p.props.Clear();p.contacts.Clear();});
                var partner=p.actors.Find(v=>v!=a);
                var handCue=new PropHandoff{id="finger",giver=a.id,receiver=partner.id,giverHand="Right",receiverHand="Left",prop="gripProp",carryStart=3,frame=23,carryEnd=30,approach=2,release=3};
                app.Edit("加入可编辑握型",()=>{p.props.Add(new StageProp{id="gripProp",asset="Compass"});p.handoffs.Add(handCue);});
                Check("识别真实右手手指链",app.Stage.GripFingerCount(a.id,"Right"),5,false);
                var before=FingerAt(12,"Right");if(a.id=="vrm")FingerPhoto(directory,"原手",before);
                handCue.giverGripPose="Hold";var grasp=FingerAt(12,"Right");if(a.id=="vrm")FingerPhoto(directory,"自然握持",grasp);
                Check("自然握持食指屈曲增量 / 度",grasp.bend-before.bend,18,false);
                handCue.giverGripPose="Pinch";var pinched=FingerAt(12,"Right");if(a.id=="vrm")FingerPhoto(directory,"拇食指捏取",pinched);
                Check("捏取的实际指尖间距 / m",Vector3.Distance(pinched.thumb,pinched.index),.016f);
                Check("拇食指实际收拢 / m",Vector3.Distance(before.thumb,before.index)-Vector3.Distance(pinched.thumb,pinched.index),.010f,false);
                Check("变握型后掌心位移 / m",Vector3.Distance(before.palm,pinched.palm),.00001f);
                Check("另一只手食指位移 / m",Vector3.Distance(before.otherIndex,pinched.otherIndex),.00001f);
                app.Seek(35);Check("脫离交接后再倒拖 / m",Vector3.Distance(FingerAt(12,"Right").index,pinched.index),.00001f);
                handCue.giverGripWeight=.5f;var halfGrip=FingerAt(12,"Right");
                Check("半权重实际指尖处于部分收拢",Vector3.Distance(halfGrip.thumb,halfGrip.index)>Vector3.Distance(pinched.thumb,pinched.index)?1:0,1,false);
                handCue.giverGripWeight=0;var zero=FingerAt(12,"Right");Check("握型强度归零恢复源动作 / m",Vector3.Distance(before.index,zero.index),.00001f);
                handCue.giverGripWeight=1;var outside=FingerAt(33,"Right");
                app.Edit("移走握型",()=>{p.handoffs.Clear();p.props.Clear();});
                Check("交接结束后还原原生动画手指 / m",Vector3.Distance(outside.index,FingerAt(33,"Right").index),.00001f);

                string own=app.Stage.ClipsFor(a.asset).FirstOrDefault(n=>n=="Interact");
                if(own!=null){
                    var scene=new ActionCue{clip=own,start=4,length=40,blend=0};
                    a.actions.Add(scene);var after=At(12);a.actions.Remove(cue);var alone=At(12);
                    Check("后设原生全身动作完整接管 / m",Vector3.Distance(after.hand,alone.hand),.0001f);
                    scene.start=0;cue.start=1;a.actions.Add(cue);var later=At(13);a.actions.Remove(scene);var only=At(13);
                    Check("后设 BVH 完整接管 / m",Vector3.Distance(later.hand,only.hand),.0001f);cue.start=0;
                }
                cue.clip=p.importedMotions[1].asset;cue.length=90;var cmuA=At(0);var cmuB=At(36);
                Check("CMU 实采动作跨 1.5 秒相对腕位变化 / m",Vector3.Distance(RelativeHand(cmuA),RelativeHand(cmuB)),.005f,false);
                At(47);Check("CMU 倒拖误差 / m",Vector3.Distance(At(36).hand,cmuB.hand),.00001f);
                cue.clip=p.importedMotions[3].asset;cue.sourceSeconds=327*MotionBvhMedia.Get(cue.clip).FrameTime;
                var styleA=At(0);var styleB=At(18);
                Check("100STYLE 实采上肢变化 / m",Vector3.Distance(RelativeHand(styleA),RelativeHand(styleB)),.005f,false);
                var config=p.importedMotions[3];
                foreach(string role in StagePlayback.BvhRoles)config.joints.Add(new ActorChannelBinding{semantic=role,source="(none)"});
                app.Stage.Prepare(p);
                Check("全数手动禁用有反馈",app.Stage.CanUseBvh(a.id,config.asset,out var disabled)?1:0,0,true,disabled);
                config.joints.Clear();app.Stage.Prepare(p);
            }
            current="vrm";var original=At(18);string copy=Path.Combine(Path.GetDirectoryName(app.ProjectPath),"复开.director");
            app.SavePath(copy);app.OpenPath(copy);
            Check("保存重开复位到同一源时刻 / m",Vector3.Distance(At(18).hand,original.hand),.00001f);
            app.OpenPath(Path.Combine(Path.GetDirectoryName(copy),"原生混排.director"));
            var mixed=app.Project.actors[0];current=mixed.id;var bvh=mixed.actions[0];var dragPose=At(12);
            var ownCue=new ActionCue{clip="源前臂",start=6,length=32,blend=0,speed=0,sourceSeconds=.5f};
            mixed.actions.Clear();mixed.actions.Add(ownCue);var nativeOnly=At(12);
            mixed.actions.Insert(0,bvh);var over=At(12);
            Check("动态VRM原生动作完整覆盖BVH / m",Vector3.Distance(over.hand,nativeOnly.hand),.00001f);
            ownCue.blend=12;var halfNative=At(12);
            Check("动态VRM原生与BVH半混 / 度",Quaternion.Angle(Quaternion.Slerp(dragPose.lower,nativeOnly.lower,.5f),halfNative.lower),.15f);
            Check("动态VRM两份动作前臂差 / 度",Quaternion.Angle(dragPose.lower,nativeOnly.lower),15,false);
            app.OpenPath(Environment.GetEnvironmentVariable("DIRECTOR_RETARGET_EXCHANGE"));
            current="BvhExchange";var handoff=app.Project.handoffs.Find(h=>h.id=="pass");
            if(handoff==null)throw new Exception("交接范例未成功载入："+app.Status);
            if(Environment.GetEnvironmentVariable("DIRECTOR_TEST_CLOSER")=="1")handoff.worldPoint=new Vector3(-.01f,1.23f,-.18f);
            if(Environment.GetEnvironmentVariable("DIRECTOR_TEST_FOLLOW")=="1")handoff.followHolderRotation=true;
            var item=app.Project.props.Find(x=>x.id==handoff.prop);
            app.Seek(43);bool tableContact=app.Stage.TryGetContact("touch",out var touch)&&touch.hasPoint;
            Check("正式示例第43帧触桌 nearEdge / m",tableContact?touch.error:99,.015f,true,touch.description+" / "+touch.target);
            if(tableContact && touch.error>.015f){
                var table=app.Project.props.Find(x=>x.id=="table");var socket=table.sockets[0];var originalSocket=socket;
                app.Stage.TryGetPoseJoint("giver","LeftUpperArm",out var sh,out _);
                Debug.Log("NEAREDGE shoulder="+sh.ToString("F4")+" palm="+touch.palm.ToString("F4"));
                Vector3 origin=table.position;
                foreach(float lift in new[]{0f,.08f,.14f,.20f}){
                    table.position=origin+Vector3.up*lift;float err=9;Vector3 best=Vector3.zero,bestWorld=Vector3.zero;
                    for(int ix=0;ix<5;ix++)for(int iz=0;iz<5;iz++){
                        socket.position=new Vector3(.32f+ix*.08f,.78f,-.36f+iz*.16f);table.sockets[0]=socket;
                        app.Seek(43);app.Stage.TryGetContact("touch",out var candidate);
                        if(candidate.error<err){err=candidate.error;best=socket.position;bestWorld=candidate.target;}
                    }
                    Debug.Log("NEAREDGE lift="+lift+" bestLocal="+best.ToString("F3")+" world="+bestWorld.ToString("F3")+" error="+err);
                }
                table.sockets[0]=originalSocket;table.position=origin;
            }
            ExchangeFrame Read(string name){
                app.Seek(63);if(!app.Stage.TryGetContact("pass",out var state))throw new Exception("丢失交接状态");
                var e=new ExchangeFrame{name=name,owner=state.owner,error=state.error,description=state.description,reachable=state.reachable,
                    giverPoint=handoff.worldPoint,receiverPoint=handoff.worldPoint+Quaternion.Euler(item.rotation)*Vector3.Scale(handoff.receiverGripLocal-handoff.gripLocal,item.scale)};
                app.Stage.TryGetHandPoint(handoff.giver,handoff.giverHand,out e.giverPalm);app.Stage.TryGetHandPoint(handoff.receiver,handoff.receiverHand,out e.receiverPalm);
                app.Stage.TryGetPoseJoint(handoff.giver,"RightUpperArm",out e.giverShoulder,out _);app.Stage.TryGetPoseJoint(handoff.receiver,"LeftUpperArm",out e.receiverShoulder,out _);
                result.exchange.Add(e);return e;
            }
            var on=Read("交接帧");Check("正式双人示例接收方持有",on.owner==handoff.receiver?1:0,1,false,on.description);
            Check("给方掌心与世界目标 / m",Vector3.Distance(on.giverPalm,on.giverPoint),handoff.tolerance);
            Check("收方掌心与第二握点 / m",Vector3.Distance(on.receiverPalm,on.receiverPoint),handoff.tolerance);
            app.Seek(85);var reversed=Read("85 倒回 63");
            Check("交接帧倒拖双手最大误差 / m",Mathf.Max(Vector3.Distance(on.giverPalm,reversed.giverPalm),Vector3.Distance(on.receiverPalm,reversed.receiverPalm)),.00001f);
            Vector3 authored=handoff.worldPoint;handoff.worldPoint+=Vector3.up*2;var high=Read("目标抬高两米");
            Check("不可达时仍由给方持有",high.owner==handoff.giver&&!high.reachable?1:0,1,false,high.description);
            handoff.worldPoint=authored;var restored=Read("恢复手选点");
            Check("恢复交接点后转移持有人",restored.owner==handoff.receiver?1:0,1,false);
            float gw=handoff.giverGripWeight,rw=handoff.receiverGripWeight;
            app.Seek(63);Photo(Path.Combine(directory,"第63帧作品原机位.png"));
            var gt=handoff.giverThumbSocket;var gi=handoff.giverIndexSocket;var rt=handoff.receiverThumbSocket;var ri=handoff.receiverIndexSocket;
            handoff.giverThumbSocket=handoff.giverIndexSocket=handoff.receiverThumbSocket=handoff.receiverIndexSocket="";
            CompassPhoto(directory,"作品权重",handoff);
            handoff.giverGripWeight=handoff.receiverGripWeight=0;CompassPhoto(directory,"保持原手",handoff);
            handoff.giverGripWeight=handoff.receiverGripWeight=1;CompassPhoto(directory,"完整握型",handoff);
            handoff.giverGripWeight=gw;handoff.receiverGripWeight=rw;
            if(string.IsNullOrEmpty(gt)&&string.IsNullOrEmpty(rt))AuditionWrists(directory,handoff);
            current=handoff.receiver;
            float Gap(int frame){var hand=FingerAt(frame,"Left");return Vector3.Distance(hand.thumb,hand.index);}
            handoff.receiverGripPose="Keep";float earlyRaw=Gap(40),halfRaw=Gap(56),keptRaw=Gap(82);
            handoff.giverGripPose="Hold";handoff.giverGripWeight=1;handoff.receiverGripPose="Pinch";handoff.receiverGripWeight=1;
            Check("收方接近之前手型保留 / m",Mathf.Abs(earlyRaw-Gap(40)),.00001f);
            float halfway=Gap(56),atCut=Gap(63),holding=Gap(82);
            Check("收方按接近包络合拢",halfway<halfRaw && halfway>atCut?1:0,1,false);
            Check("收方持有时继续捏住 / m",holding,.016f);
            handoff.worldPoint+=Vector3.up*2;Check("交接失败时收方恢复自身手型 / m",Mathf.Abs(keptRaw-Gap(82)),.00001f);handoff.worldPoint=authored;
            current=handoff.giver;var given=FingerAt(82,"Right");handoff.giverGripPose="Keep";var bare=FingerAt(82,"Right");
            Check("给方交接完成后恢复自身手型 / m",Vector3.Distance(bare.index,given.index),.00001f);
            handoff.giverGripPose="Hold";handoff.receiverGripPose="Pinch";handoff.giverGripWeight=gw;handoff.receiverGripWeight=rw;
            handoff.giverThumbSocket=gt;handoff.giverIndexSocket=gi;handoff.receiverThumbSocket=rt;handoff.receiverIndexSocket=ri;
            SurfaceCheck(directory,handoff);
            string exampleDir=Path.GetDirectoryName(app.ProjectPath);
            app.OpenPath(Path.Combine(exampleDir,"JointShapeStudy.director"));current="arm";
            Check("仅三段陶塑手臂不会出现手指握型",app.Stage.GripFingerCount(current,"Right"),0);
            app.OpenPath(Path.Combine(exampleDir,"TwoHands.director"));current="TwoHands";
            var old=app.Project.handoffs[0];app.Seek(old.frame);
            Check("旧工程缺省握型保持原手",string.IsNullOrEmpty(old.giverGripPose)||old.giverGripPose=="Keep"?1:0,1,false);
        }catch(Exception e){result.failure=e.ToString();}
        File.WriteAllText(f,JsonUtility.ToJson(result,true));int failed=result.checks.Count(x=>!x.pass);
        Debug.Log("RETARGET_PROBE checks="+result.checks.Count+" failed="+failed+" "+result.failure);
        Application.Quit(failed==0&&string.IsNullOrEmpty(result.failure)?0:3);
    }
}

// 用新的源演员实例读取模型原始零姿。既不取重定向器的矩阵，也不取已写入的姿态。
public sealed partial class StagePlayback
{
    internal float QaIndexBend(string id,string side)
    {
        var hand=actors[id].poseRig.Bone(side+"Hand");
        var t=hand.GetComponentsInChildren<Transform>().First(n=>n.name.ToLowerInvariant().Contains("index")||n.name.ToLowerInvariant().Contains("finger2-1"));
        var mid=t.GetChild(0);var end=mid.GetChild(0);
        return Vector3.Angle(mid.position-t.position,end.position-mid.position);
    }
    internal Quaternion QaRest(DirectorProject p,CastActor a,out float angle)
    {
        var cfg=p.importedCast.Find(c=>c.asset==a.asset);
        var entry=cfg==null?actors[a.id].asset:ScriptableObject.CreateInstance<CastActorAsset>();
        if(cfg!=null)entry.actorKey=cfg.asset;
        var temp=new ActorView(entry,transform,"QA 零姿",cfg);
        try{
            Vector3 P(string id)=>temp.poseRig.Bone(id).position;
            Vector3 up=P("Head")-P("Pelvis"),right=P("RightUpperArm")-P("LeftUpperArm");
            Quaternion basis=Quaternion.LookRotation(Vector3.Cross(right,up),up);
            angle=Vector3.Angle(basis*Vector3.right,P("RightForearm")-P("RightUpperArm"));
            return basis;
        }finally{temp.Dispose();}
    }
}
