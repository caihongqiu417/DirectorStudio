using System;
using System.Collections.Generic;
using UnityEngine;

/* 摆手腕产生可回放的普通姿势键。求解用模型本身的肩、肘、腕层级，关节轴沿用该演员的绑定姿势。 */
public sealed partial class ActorPoseRig
{
    internal bool WristPoints(string side,out Vector3 shoulder,out Vector3 elbow,out Vector3 wrist)
    {
        shoulder=elbow=wrist=default;
        if(!arms.TryGetValue(side,out var arm))return false;
        shoulder=arm.shoulder.position;
        elbow=arm.elbow.position;
        wrist=arm.hand.position;
        return true;
    }
    internal List<JointOffset> WristOffsets(string side,Vector3 target,Vector3 outside,float swivel)
    {
        var arm=arms[side];
        var beforeUpper=arm.shoulder.localRotation;
        var beforeLower=arm.elbow.localRotation;
        try{
            arm.PlaceWrist(target,outside,swivel);
            return new List<JointOffset>{
                PoseDifference(side+"UpperArm",beforeUpper),
                PoseDifference(side+"Forearm",beforeLower)
            };
        }finally{
            arm.shoulder.localRotation=beforeUpper;
            arm.elbow.localRotation=beforeLower;
        }
    }
    JointOffset PoseDifference(string name,Quaternion before)
    {
        var j=joints[name];
        // 回放为 before × axis × delta × axis⁻¹。反解 delta，使导入模型自身的关节轴可重用。
        var delta=Quaternion.Inverse(j.axis)*Quaternion.Inverse(before)*j.bone.localRotation*j.axis;
        var v=delta.eulerAngles;
        return new JointOffset{joint=name,degrees=new Vector3(Mathf.DeltaAngle(0,v.x),Mathf.DeltaAngle(0,v.y),Mathf.DeltaAngle(0,v.z))};
    }
}

public sealed partial class StagePlayback
{
    internal ActorPoseRig WristRig(string id)=>actors.TryGetValue(id,out var actor)?actor.poseRig:null;
    internal Vector3 WristOutward(string id,string side)=>Outside(id,side);
}

internal sealed class WristPoseDraft
{
    internal DirectorProject project;
    internal CastActor actor;
    internal int frame,revision;
    internal string side;
    internal Vector3 originalWrist,shoulder,elbow,wrist,target;
    internal float error,swivel;
    internal ActorPoseKey key;
    internal bool Reached=>error<=.008f;
}

public sealed partial class DirectorApp
{
    internal WristPoseDraft BeginWristPose(CastActor actor,string side)
    {
        if(Exporting||Tracing)throw new InvalidOperationException("请等待输出完成后再摆姿势。");
        StopPlayback();
        var rig=Stage.WristRig(actor.id);
        if(rig==null||!rig.WristPoints(side,out var upper,out var elbow,out var wrist))
            throw new InvalidOperationException("这只手需要同一骨架链上的上臂、前臂和手腕。可先检查演员映射。");
        if(Vector3.Distance(upper,elbow)<.001f||Vector3.Distance(elbow,wrist)<.001f)
            throw new InvalidOperationException("这只手的骨长不足 1 毫米，请检查模型单位与关节映射。");
        // 已经在本帧实际控制同一只手的接触或交接优先。其他手、其他时段可照常编辑。
        foreach(var c in Project.contacts)
            if(c.actor==actor.id&&c.hand==side&&c.WeightAt(Frame)>0&&Stage.TryGetContact(c.id,out var state)&&state.hasPoint)
                throw new InvalidOperationException("这只手正在接触目标，请换帧或先调整接触区间。");
        foreach(var h in Project.handoffs)
            if(((h.giver==actor.id&&h.giverHand==side)||(h.receiver==actor.id&&h.receiverHand==side))&&
                Stage.TryGetContact(h.id,out var transfer)&&transfer.hasPoint&&transfer.weight>0)
                throw new InvalidOperationException("交接正在控制这只手，请换帧或调整交接时间。");
        return new WristPoseDraft{project=Project,actor=actor,side=side,frame=Frame,revision=Revision,
            originalWrist=wrist,wrist=wrist,target=wrist,elbow=elbow,shoulder=upper};
    }
    internal bool CurrentWristPose(WristPoseDraft d)=>d!=null&&ReferenceEquals(d.project,Project)&&d.frame==Frame&&d.revision==Revision&&!Playing&&!Exporting&&!Tracing;
    internal void PreviewWristPose(WristPoseDraft d,Vector3 target,float swivel,RenderTexture picture)
    {
        if(!CurrentWristPose(d))throw new InvalidOperationException("作品或播放头已改变，请重新选手。");
        if(float.IsNaN(target.sqrMagnitude)||float.IsInfinity(target.sqrMagnitude))throw new ArgumentException("手腕目标无效。");
        var rig=Stage.WristRig(d.actor.id);
        if(rig==null)throw new InvalidOperationException("演员的骨架已经改变。");
        var pose=new ActorPoseKey{id=d.key==null?DirectorProject.Id():d.key.id,name=d.side=="Left"?"左手腕定姿":"右手腕定姿"};
        // 当前帧即峰值，只局部调整四帧入、一帧保持、四帧出。普通姿势面板可继续改包络。
        pose.fadeIn=Math.Min(4,Frame);pose.start=Frame-pose.fadeIn;pose.hold=1;pose.fadeOut=Math.Min(4,Project.duration-Frame-1);
        pose.joints=rig.WristOffsets(d.side,target,Stage.WristOutward(d.actor.id,d.side),swivel);
        var saved=d.actor.poses;
        var trial=saved==null?new List<ActorPoseKey>():new List<ActorPoseKey>(saved);
        trial.Add(pose);
        try{
            d.actor.poses=trial;
            EvaluateScene(Project,Frame);
            if(!rig.WristPoints(d.side,out d.shoulder,out d.elbow,out d.wrist))throw new InvalidOperationException("预览时无法读取手腕。");
            if(picture!=null)DrawWristCamera(Stage.FilmCamera,picture);
            d.key=pose;d.target=target;d.swivel=swivel;d.error=Vector3.Distance(target,d.wrist);
        }finally{
            d.actor.poses=saved;
            EvaluateScene(Project,Frame);
        }
    }
    static void DrawWristCamera(Camera camera,RenderTexture picture)
    {
        var before=camera.targetTexture;var active=RenderTexture.active;var rect=camera.rect;
        try{camera.targetTexture=picture;camera.rect=new Rect(0,0,1,1);camera.Render();}
        finally{camera.targetTexture=before;camera.rect=rect;RenderTexture.active=active;}
    }
    internal void ApplyWristPose(WristPoseDraft d)
    {
        if(!CurrentWristPose(d))throw new InvalidOperationException("作品或播放头已改变，请重新选手。");
        if(d.key==null||(Vector3.Distance(d.originalWrist,d.target)<.001f&&Mathf.Abs(d.swivel)<.5f))
            throw new InvalidOperationException("请先移动手腕或调整肘弯。");
        if(!d.Reached)throw new InvalidOperationException("目标超过可达范围，或受其他表演约束；请向肩部收近。");
        Edit("写入"+d.key.name,()=>{
            if(d.actor.poses==null)d.actor.poses=new List<ActorPoseKey>();
            d.actor.poses.Add(d.key);
        });
    }
}
