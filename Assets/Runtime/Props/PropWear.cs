using System;
using System.Collections.Generic;
using UnityEngine;

/* 道具拥有穿戴区间。骨点坐标中的位置以米计，旋转以欧拉角度计；道具的尺寸仍由原轨道控制。 */
[Serializable]
public sealed class PropWear
{
    public string id="",actor="",joint="Chest";
    public int start,end;
    public Vector3 offset,rotation;
    // 只有导演显式创建表面持握时启用。点、外法线和切向取道具局部坐标。
    public bool surfaceGrip;
    public Vector3 gripPoint,gripNormal=Vector3.up,gripTangent=Vector3.forward;
    public float palmGap=.002f,gripRoll,gripWeight=1;
    public string gripPose="Keep";
    // 可选的提物导向：同一套偏移和旋转在演员根空间解释，起持从原道具位置过渡。
    public bool guidedCarry;
    public int carryBlendFrames;

    public bool Contains(int frame)=>frame>=start && frame<=end;
    internal static bool Finite(float x)=>!float.IsNaN(x)&&!float.IsInfinity(x);
    internal static bool ValidFrame(Vector3 normal,Vector3 tangent)=>Finite(normal.sqrMagnitude)&&Finite(tangent.sqrMagnitude)&&
        normal.sqrMagnitude>1e-10f && tangent.sqrMagnitude>1e-10f && Vector3.Cross(normal.normalized,tangent.normalized).sqrMagnitude>1e-5f;

    internal static PropWear At(StageProp prop,int frame)
    {
        if(prop.wear==null)return null;
        PropWear found=null;
        foreach(var cue in prop.wear)
            if(cue.Contains(frame) && (found==null || cue.start>found.start ||
                (cue.start==found.start && string.CompareOrdinal(cue.id,found.id)>0)))found=cue;
        return found;
    }

    internal static bool Overlaps(StageProp p,int first,int last,string except=null)
        =>p.wear!=null && p.wear.Exists(w=>w.id!=except && w.start<=last && w.end>=first);
}

public sealed partial class StagePlayback
{
    public static readonly string[] WearJoints={"Head","Chest","LeftHand","RightHand"};

    public bool TryWearAnchor(string actor,string joint,out Pose pose)
    {
        pose=default;
        return actors.TryGetValue(actor??"",out var view) && view.poseRig.WearAnchor(joint,out pose);
    }

    internal bool HandoffControls(string prop)=>activeTransfers.ContainsKey(prop);

    void PlaceWearables(DirectorProject project,int frame,Func<string,Transform> roots,bool final=false)
    {
        if(!final)BeginSurfaceWear(project,frame);
        foreach(var prop in project.props){
            var cue=PropWear.At(prop,frame);
            if(cue==null)continue;
            if(cue.surfaceGrip){PlaceSurfaceWear(prop,cue,roots(prop.id),frame,final);continue;}
            if(HandoffControls(prop.id) || !TryWearAnchor(cue.actor,cue.joint,out var anchor))continue;
            var root=roots(prop.id);
            if(root!=null)root.SetPositionAndRotation(anchor.position+anchor.rotation*cue.offset,
                                                      anchor.rotation*Quaternion.Euler(cue.rotation));
        }
    }
}

public sealed partial class DirectorApp
{
    // 读当前屏幕上真实的骨点和道具，而非道具初始变换。事务提交后 Bind 输出可按帧重放。
    internal bool CaptureWear(StageProp p,string actor,string joint,bool keepPlacement,out Vector3 offset,out Vector3 rotation)
    {
        offset=rotation=Vector3.zero;
        if(!Stage.TryWearAnchor(actor,joint,out var anchor))return false;
        var root=scenery.PropTransform(p.id);
        if(root==null)return false;
        if(keepPlacement){
            Quaternion inverse=Quaternion.Inverse(anchor.rotation);
            offset=inverse*(root.position-anchor.position);
            rotation=(inverse*root.rotation).eulerAngles;
        }
        return true;
    }

    internal bool CaptureCarryGuide(StageProp prop,PropWear wear,out Vector3 point,out Vector3 rotation)
    {
        point=rotation=Vector3.zero;
        if(!Stage.GetActorPosition(wear.actor,out var origin) || !Stage.GetActorFacing(wear.actor,out var forward,out _))return false;
        var root=scenery.PropTransform(prop.id);
        if(root==null)return false;
        var inverse=Quaternion.Inverse(Quaternion.LookRotation(forward));
        point=inverse*(root.TransformPoint(wear.gripPoint)-origin);
        rotation=(inverse*root.rotation).eulerAngles;
        return true;
    }

    internal bool AddWear(StageProp p,string actor,string joint,bool keep,int first,int last,out string issue)
    {
        issue="";
        if(first<0 || last<first || last>=Project.duration){issue="穿戴起止须在作品帧范围内。";return false;}
        if(PropWear.Overlaps(p,first,last)){issue="这段时间已有穿戴区间。请先缩短或选择另一段。";return false;}
        if(!CaptureWear(p,actor,joint,keep,out var offset,out var rotation)){issue="演员缺少该挂点或道具已被移除。";return false;}
        var cue=new PropWear{id=DirectorProject.Id(),actor=actor,joint=joint,start=first,end=last,offset=offset,rotation=rotation};
        Edit("添加道具穿戴区间",()=>{
            if(p.wear==null)p.wear=new List<PropWear>();
            p.wear.Add(cue);
        });
        return true;
    }
}
