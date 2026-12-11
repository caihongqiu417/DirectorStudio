using System;
using System.Collections.Generic;
using UnityEngine;

/* 手和脚都写成普通的局部转角姿势。骨段使用演员实际映射，保留中间的辅助骨。 */
public sealed partial class ActorPoseRig
{
    internal bool HasLimb(string side,bool foot)
    {
        var upper=Bone(side+(foot?"Thigh":"UpperArm"));
        var lower=Bone(side+(foot?"Shin":"Forearm"));
        var end=Bone(side+(foot?"Foot":"Hand"));
        return upper!=null && lower!=null && end!=null && upper!=lower && lower!=end &&
            lower.IsChildOf(upper) && end.IsChildOf(lower);
    }
    internal void LimbPoints(string side,bool foot,out Vector3 root,out Vector3 bend,out Vector3 tip)
    {
        root=Bone(side+(foot?"Thigh":"UpperArm")).position;
        bend=Bone(side+(foot?"Shin":"Forearm")).position;
        tip=Bone(side+(foot?"Foot":"Hand")).position;
    }
    internal List<JointOffset> LimbOffsets(string side,bool foot,Vector3 target,Vector3 hint,float swivel)
    {
        string a=side+(foot?"Thigh":"UpperArm"),b=side+(foot?"Shin":"Forearm"),c=side+(foot?"Foot":"Hand");
        var upper=Bone(a);var lower=Bone(b);var end=Bone(c);
        var originalUpper=upper.localRotation;var originalLower=lower.localRotation;
        var originalTip=end.localRotation;var originalWorld=end.rotation;
        try{
            TwoBoneIK.Solve(upper,lower,end,Vector3.zero,target,hint,1,swivel,true);
            var changes=new List<JointOffset>{PoseDifference(a,originalUpper),PoseDifference(b,originalLower)};
            if(foot){
                // 抬脚时鞋底沿用拖动前的世界朝向，补偿大腿和小腿刚产生的旋转。
                end.rotation=originalWorld;changes.Add(PoseDifference(c,originalTip));
            }
            return changes;
        }finally{
            upper.localRotation=originalUpper;lower.localRotation=originalLower;end.localRotation=originalTip;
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
    internal ActorPoseRig PoseRigForActor(string id)=>actors.TryGetValue(id,out var actor)?actor.poseRig:null;
    internal Vector3 LimbHint(string id,string side,bool foot)=>foot?actors[id].root.transform.forward:Outside(id,side);
}

internal sealed class LimbPoseDraft
{
    internal DirectorProject project;
    internal CastActor actor;
    internal int frame,revision;
    internal string side;
    internal bool foot;
    internal Vector3 originalTip,root,bend,tip,target;
    internal float error,swivel;
    internal ActorPoseKey key;
    internal bool Reached=>error<=.008f;
}

public sealed partial class DirectorApp
{
    internal LimbPoseDraft BeginLimbPose(CastActor actor,string side,bool foot)
    {
        if(Exporting||Tracing)throw new InvalidOperationException("请等待输出完成后再摆姿势。");
        StopPlayback();
        var rig=Stage.PoseRigForActor(actor.id);
        if(rig==null || !rig.HasLimb(side,foot))
            throw new InvalidOperationException(foot?"请映射同一骨链的大腿、小腿和脚。":"请映射同一骨链的上臂、前臂和手。");
        rig.LimbPoints(side,foot,out var upper,out var bend,out var tip);
        if(Vector3.Distance(upper,bend)<.001f||Vector3.Distance(bend,tip)<.001f)
            throw new InvalidOperationException("骨长不足 1 毫米，请检查模型单位与关节映射。");
        // 已经在本帧实际控制同一只手的接触或交接优先。其他手、其他时段可照常编辑。
        if(!foot)foreach(var c in Project.contacts)
            if(c.actor==actor.id&&c.hand==side&&c.WeightAt(Frame)>0&&Stage.TryGetContact(c.id,out var state)&&state.hasPoint)
                throw new InvalidOperationException("这只手正在接触目标，请换帧或先调整接触区间。");
        if(!foot)foreach(var h in Project.handoffs)
            if(((h.giver==actor.id&&h.giverHand==side)||(h.receiver==actor.id&&h.receiverHand==side))&&
                Stage.TryGetContact(h.id,out var transfer)&&transfer.hasPoint&&transfer.weight>0)
                throw new InvalidOperationException("交接正在控制这只手，请换帧或调整交接时间。");
        return new LimbPoseDraft{project=Project,actor=actor,side=side,foot=foot,frame=Frame,revision=Revision,
            originalTip=tip,tip=tip,target=tip,bend=bend,root=upper};
    }
    internal bool CurrentLimbPose(LimbPoseDraft d)=>d!=null&&ReferenceEquals(d.project,Project)&&d.frame==Frame&&d.revision==Revision&&!Playing&&!Exporting&&!Tracing;
    internal void PreviewLimbPose(LimbPoseDraft d,Vector3 target,float swivel,RenderTexture picture)
    {
        if(!CurrentLimbPose(d))throw new InvalidOperationException("作品或播放头已改变，请重新选择手或脚。");
        if(float.IsNaN(target.sqrMagnitude)||float.IsInfinity(target.sqrMagnitude))throw new ArgumentException("末端目标无效。");
        var rig=Stage.PoseRigForActor(d.actor.id);
        if(rig==null)throw new InvalidOperationException("演员的骨架已经改变。");
        var pose=new ActorPoseKey{id=d.key==null?DirectorProject.Id():d.key.id,name=(d.side=="Left"?"左":"右")+(d.foot?"脚踝":"手腕")+"定姿"};
        // 当前帧即峰值，只局部调整四帧入、一帧保持、四帧出。普通姿势面板可继续改包络。
        pose.fadeIn=Math.Min(4,Frame);pose.start=Frame-pose.fadeIn;pose.hold=1;pose.fadeOut=Math.Min(4,Project.duration-Frame-1);
        pose.joints=rig.LimbOffsets(d.side,d.foot,target,Stage.LimbHint(d.actor.id,d.side,d.foot),swivel);
        var saved=d.actor.poses;
        var trial=saved==null?new List<ActorPoseKey>():new List<ActorPoseKey>(saved);
        trial.Add(pose);
        try{
            d.actor.poses=trial;
            EvaluateScene(Project,Frame);
            rig.LimbPoints(d.side,d.foot,out d.root,out d.bend,out d.tip);
            if(picture!=null)DrawWristCamera(Stage.FilmCamera,picture);
            d.key=pose;d.target=target;d.swivel=swivel;d.error=Vector3.Distance(target,d.tip);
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
    internal void ApplyLimbPose(LimbPoseDraft d)
    {
        if(!CurrentLimbPose(d))throw new InvalidOperationException("作品或播放头已改变，请重新选择手或脚。");
        if(d.key==null||(Vector3.Distance(d.originalTip,d.target)<.001f&&Mathf.Abs(d.swivel)<.5f))
            throw new InvalidOperationException("请先移动末端或调整弯曲方向。");
        if(!d.Reached)throw new InvalidOperationException("目标超过可达范围，或受其他表演约束；请收近目标。");
        Edit("写入"+d.key.name,()=>{
            if(d.actor.poses==null)d.actor.poses=new List<ActorPoseKey>();
            d.actor.poses.Add(d.key);
        });
    }
}
