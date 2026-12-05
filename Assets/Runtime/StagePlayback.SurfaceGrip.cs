using System;
using System.Collections.Generic;
using UnityEngine;

public struct SurfaceGripReport
{
    public bool applied,skinCalibrated;
    public int fingers;
    public string detail;
    public Vector3 palmPoint,palmNormal,palmTangent,propPoint,propNormal,propTangent;
    public float gap;
}

public sealed partial class StagePlayback
{
    readonly Dictionary<string,SurfaceGripReport> surfaceReports=new Dictionary<string,SurfaceGripReport>();
    readonly Dictionary<(string,string),StageProp> surfaceOwners=new Dictionary<(string,string),StageProp>();
    public bool TrySurfaceGrip(string propId,out SurfaceGripReport report)=>surfaceReports.TryGetValue(propId??"",out report);

    sealed partial class ActorView
    {
        internal readonly Dictionary<string,PalmSurface> palmSurfaces=new Dictionary<string,PalmSurface>();
        internal PalmSurface Surface(string joint)
        {
            if(palmSurfaces.TryGetValue(joint,out var surface))return surface;
            var wrist=poseRig.Bone(joint);if(wrist==null)return null;
            bool left=joint=="LeftHand";poseRig.arms.TryGetValue(left?"Left":"Right",out var arm);
            surface=new PalmSurface(wrist,arm,root.transform,left);palmSurfaces[joint]=surface;return surface;
        }
    }
    void BeginSurfaceWear(DirectorProject project,int frame)
    {
        surfaceReports.Clear();surfaceOwners.Clear();
        foreach(var p in project.props){
            var v=PropWear.At(p,frame);if(v==null||!v.surfaceGrip||HandoffControls(p.id))continue;
            var key=(v.actor,v.joint);
            if(!surfaceOwners.TryGetValue(key,out var previous)){surfaceOwners.Add(key,p);continue;}
            var other=PropWear.At(previous,frame);
            if(v.start>other.start||(v.start==other.start&&string.CompareOrdinal(v.id,other.id)>0))surfaceOwners[key]=p;
        }
    }
    bool HandInTransfer(PropWear wear,int frame)
    {
        string side=wear.joint=="LeftHand"?"Left":"Right";
        foreach(var handoff in activeTransfers.Values){
            bool received=exchanges[handoff].valid&&frame>=handoff.frame;
            if(wear.actor==handoff.giver&&side==handoff.giverHand&&(!received||frame<handoff.frame+handoff.release))return true;
            if(wear.actor==handoff.receiver&&side==handoff.receiverHand&&exchanges[handoff].valid&&(received||frame>handoff.frame-handoff.approach))return true;
        }return false;
    }
    void PlaceSurfaceWear(StageProp prop,PropWear cue,Transform root,int frame,bool final)
    {
        void Skip(string reason){if(final)surfaceReports[prop.id]=new SurfaceGripReport{detail=reason};}
        if(HandoffControls(prop.id)||HandInTransfer(cue,frame)){Skip("这段由道具交接控制。");return;}
        if(!surfaceOwners.TryGetValue((cue.actor,cue.joint),out var owner)||owner!=prop){Skip("当前手已握住另一件道具。");return;}
        if(cue.joint!="LeftHand"&&cue.joint!="RightHand"){Skip("表面持握需要选左手或右手。");return;}
        if(root==null||!actors.TryGetValue(cue.actor??"",out var actor)){Skip("演员或道具已移除。");return;}
        var palm=actor.Surface(cue.joint);if(palm==null){Skip("未映射所选腕骨。");return;}
        if(Mathf.Abs(root.localToWorldMatrix.determinant)<1e-12f){Skip("道具缩放为零，无法确定表面方向。");return;}
        if(!PropWear.ValidFrame(cue.gripNormal,cue.gripTangent)){Skip("表面法线和切向需要两个不同方向。");return;}
        string side=cue.joint=="LeftHand"?"Left":"Right";
        actor.grips.TryGetValue(side,out var hand);
        palm.Read(out var point,out var normal,out var tangent);
        // 非均匀缩放下法线与切向使用不同的矩阵。先旋转已有物面，再把抓点平移到掌垫前。
        Vector3 SurfaceNormal()=>root.worldToLocalMatrix.transpose.MultiplyVector(cue.gripNormal).normalized;
        Vector3 SurfaceTangent(Vector3 n)=>Vector3.ProjectOnPlane(root.localToWorldMatrix.MultiplyVector(cue.gripTangent),n).normalized;
        var oldNormal=SurfaceNormal();var oldTangent=SurfaceTangent(oldNormal);
        if(tangent.sqrMagnitude<.5f||oldTangent.sqrMagnitude<.5f){Skip("缺少可用的掌面方向或道具切向。");return;}
        var face=-normal;var edge=Quaternion.AngleAxis(cue.gripRoll,face)*tangent;
        var delta=Quaternion.LookRotation(edge,face)*Quaternion.Inverse(Quaternion.LookRotation(oldTangent,oldNormal));
        root.rotation=delta*root.rotation;
        root.position+=point+Mathf.Max(0,cue.palmGap)*normal-root.TransformPoint(cue.gripPoint);
        if(!final)return;
        int stopped=0;
        if(hand!=null && cue.gripPose!="Keep"){
            hand.Apply(cue.gripPose,cue.gripWeight);
            stopped=hand.StopAtSurface(root);
        }
        var placed=root.TransformPoint(cue.gripPoint);var placedNormal=SurfaceNormal();int digits=hand?.count??0;
        string detail=palm.Calibrated?"蒙皮掌面 · "+palm.Material:"骨架参照 · 未标定蒙皮掌面";
        if(stopped>0)detail+=" · "+stopped+" 指遇表面停止闭合";
        if(digits==0)detail+=" · 无可驱动指骨";
        else if(cue.gripPose=="Pinch"&&!hand.Tips(out _,out _))detail+=" · 缺拇指或食指，保留原手";
        surfaceReports[prop.id]=new SurfaceGripReport{applied=true,skinCalibrated=palm.Calibrated,fingers=digits,detail=detail,
            palmPoint=point,palmNormal=normal,palmTangent=tangent,propPoint=placed,propNormal=placedNormal,
            propTangent=SurfaceTangent(placedNormal),gap=Vector3.Dot(placed-point,normal)};
    }
}

public sealed partial class DirectorApp
{
    internal bool AddSurfaceWear(StageProp p,string actor,string joint,Vector3 point,Vector3 normal,Vector3 tangent,int first,int last,out string issue)
    {
        var cue=new PropWear{surfaceGrip=true,actor=actor,joint=joint,gripPoint=point,gripNormal=normal,
            gripTangent=tangent,start=first,end=last};
        return SetSurfaceWear(p,"",cue,out issue);
    }
    internal bool SetSurfaceWear(StageProp p,string existingId,PropWear draft,out string issue)
    {
        issue="";
        if(p==null||!Project.props.Contains(p)||draft==null){issue="道具或持握区间已移除。";return false;}
        if(draft.start<0||draft.end<draft.start||draft.end>=Project.duration){issue="持握起止须在作品帧范围内。";return false;}
        if(draft.joint!="LeftHand"&&draft.joint!="RightHand"||!Stage.TryWearAnchor(draft.actor,draft.joint,out _)){issue="演员缺少所选腕骨。";return false;}
        if(!PropWear.ValidFrame(draft.gripNormal,draft.gripTangent)){issue="重新选择表面和沿握处方向。";return false;}
        if(!PropWear.Finite(draft.gripPoint.sqrMagnitude)||!PropWear.Finite(draft.palmGap)||draft.palmGap<0||
           !PropWear.Finite(draft.gripRoll)||!PropWear.Finite(draft.gripWeight)||draft.gripWeight<0||draft.gripWeight>1){issue="请检查抓点、净距、转角和强度。";return false;}
        if(draft.gripPose!="Keep"&&draft.gripPose!="Hold"&&draft.gripPose!="Pinch"){issue="请选择一种已有握型。";return false;}
        bool replace=!string.IsNullOrEmpty(existingId);int index=replace?(p.wear?.FindIndex(v=>v.id==existingId)??-1):-1;
        if(replace&&index<0){issue="原持握区间已被移除。";return false;}
        if(PropWear.Overlaps(p,draft.start,draft.end,existingId)){issue="同一道具已有重叠穿戴区间。";return false;}
        foreach(var other in GripsOnOtherProps(p,draft.actor,draft.joint))
            if(other.start<=draft.end&&other.end>=draft.start){issue="这只手在该区间已握住另一件道具。";return false;}
        // 面板持有的是预览草稿。确认后克隆一次，后续预览才不会改写已保存的区间。
        var saved=JsonUtility.FromJson<PropWear>(JsonUtility.ToJson(draft));saved.surfaceGrip=true;
        saved.gripNormal.Normalize();saved.gripTangent=Vector3.ProjectOnPlane(saved.gripTangent,saved.gripNormal).normalized;
        saved.id=replace?existingId:DirectorProject.Id();
        Edit(replace?"更新表面持握":"添加表面持握",()=>{if(replace)p.wear[index]=saved;else(p.wear??(p.wear=new List<PropWear>())).Add(saved);});
        return true;
    }
}
