using System;
using UnityEngine;

[Serializable]
public class HandContactKey
{
    public string id="",actor="",hand="Right",target="",socket="Tabletop",targetHand="Left";
    public bool actorTarget;
    public bool orientToSurface=true;
    public int start,fadeIn=5,hold=18,fadeOut=5;
    public float weight=1;
    // 握力从 0 到 1，分别属于伸手演员与目标演员。0 保留原有手指表演。
    public float partnerGrip,targetGrip;
    // 沿对手掌面法线调整相握时的腕向，单位为度。零度沿用自动选出的握向。
    public float gripRoll;
    // 身体参与量，正值拉近对手，负值推开。延迟从本次接触的开始帧算起。
    public float partnerLoad;
    public int loadDelay;
    public int Length=>Mathf.Max(0,fadeIn)+Mathf.Max(1,hold)+Mathf.Max(0,fadeOut);
    public float WeightAt(int frame)=>ActorPoseKey.Envelope(frame-start,fadeIn,hold,fadeOut,weight);

    public float LoadWeightAt(int frame)
    {
        int reach=Mathf.Max(0,fadeIn), release=reach+Mathf.Max(1,hold);
        int delay=Mathf.Clamp(loadDelay,0,release-1);
        // 晚发力仍在同一帧松手。保持段太短时，缩短起力过程并保留一帧峰值。
        int rise=Mathf.Min(reach,release-delay-1);
        return ActorPoseKey.Envelope(frame-start-delay,rise,release-delay-rise,fadeOut,weight);
    }
}

[Serializable]
public class PropHandoff
{
    public string id="",prop="",giver="",giverHand="Right",receiver="",receiverHand="Left";
    public int carryStart,frame=24,carryEnd=-1,approach=8,release=8;
    public float tolerance=.015f;
    // 道具自身坐标中的握持点。按模型缩放换算到世界米。
    public Vector3 gripLocal;
    public bool separateGrips;
    public Vector3 receiverGripLocal;
    // 道具局部坐标的外法向；没有选取表面时沿用演员的手腕姿势。
    public Vector3 giverGripNormal,receiverGripNormal;
    // 导演指定的给出手握点（世界米）。接收手再叠加道具两个局部握点的间隔。
    public bool fixedPoint;
    public Vector3 worldPoint;
    public string giverGripPose="Keep",receiverGripPose="Keep";
    public float giverGripWeight=1,receiverGripWeight=1;
    // 可选的道具掌面接点。换演员后用该演员的蒙皮掌垫对齐。
    public string giverPalmSocket="",receiverPalmSocket="";
    public string giverThumbSocket="",giverIndexSocket="",receiverThumbSocket="",receiverIndexSocket="";
    public bool followHolderRotation;
    // 0 沿用原身体动作；1 让两人用全幅重心转移完成这次交接。
    public float bodyWeight;
    public bool stepToReach,missOnPurpose;
}

public struct ContactReport
{
    public string description,owner;
    public Vector3 target,palm;
    public float error,weight,reachShortfall;
    public bool reachable,hasPoint;
}

public delegate bool ContactAnchorResolver(string propId,string socket,out Vector3 point);

/* 在当帧肩、肘和掌心的位置上做解析两骨 IK，旋转骨骼，保留原骨长与手腕姿势。 */
public sealed class ContactArm
{
    public readonly Transform shoulder,elbow,hand;
    readonly Vector3 localPalm,localNormal;
    public ContactArm(Transform upper,Transform lower,Transform wrist,Transform finger,Transform index,Transform little,Vector3 inward){
        shoulder=upper;elbow=lower;hand=wrist;
        Vector3 p=finger!=null?Vector3.Lerp(wrist.position,finger.position,.55f):
            wrist.position+(wrist.position-lower.position).normalized*Mathf.Min(.065f,Vector3.Distance(wrist.position,lower.position)*.22f);
        localPalm=wrist.InverseTransformPoint(p);
        var forward=(p-wrist.position).normalized;
        var normal=index!=null && little!=null?Vector3.Cross(forward,little.position-index.position):
            Vector3.ProjectOnPlane(inward,forward);
        if(normal.sqrMagnitude<.0000001f)normal=inward;
        if(Vector3.Dot(normal,inward)<0)normal=-normal;
        localNormal=wrist.InverseTransformDirection(normal.normalized);
    }
    public Vector3 Palm=>hand.TransformPoint(localPalm);
    public Vector3 PalmNormal=>hand.TransformDirection(localNormal).normalized;
    public float Reach=>Vector3.Distance(shoulder.position,elbow.position)+Vector3.Distance(elbow.position,Palm);
    public bool CanReach(Vector3 target){
        float a=Vector3.Distance(shoulder.position,elbow.position),b=Vector3.Distance(elbow.position,Palm),d=Vector3.Distance(shoulder.position,target);
        return d<=a+b+.0005f && d>=Mathf.Abs(a-b)-.0005f;
    }
    public void Solve(Vector3 target,float weight,Vector3 outside)=>TwoBoneIK.Solve(shoulder,elbow,hand,localPalm,target,outside,weight);
    // 先让腕随伸出的前臂抬起来，再把掌面贴向物体。直接旋转垂臂时的掌向会把手腕折下去。
    public Quaternion TransferWrist(Vector3 target,Vector3 normal,Vector3 outside,out Vector3 palmOffset)
    {
        var upper=shoulder.localRotation;var lower=elbow.localRotation;
        Solve(target,1,outside);
        var align=Quaternion.FromToRotation(PalmNormal,-normal);
        var rotation=align*hand.rotation;
        palmOffset=align*(Palm-hand.position);
        shoulder.localRotation=upper;elbow.localRotation=lower;
        return rotation;
    }
    public void TouchSurface(Vector3 target,Vector3 surfaceNormal,float weight,Vector3 outside)
    {
        if(weight<=0)return;
        var aim=Quaternion.FromToRotation(PalmNormal,-surfaceNormal.normalized)*hand.rotation;
        aim=Quaternion.Slerp(hand.rotation,aim,weight);
        var offset=Quaternion.Inverse(hand.rotation)*(Palm-hand.position);
        TwoBoneIK.Solve(shoulder,elbow,hand,Vector3.zero,target-aim*offset,outside,weight);
        hand.rotation=aim;
    }
}
