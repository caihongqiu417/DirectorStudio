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
    public int Length=>Mathf.Max(0,fadeIn)+Mathf.Max(1,hold)+Mathf.Max(0,fadeOut);
    public float WeightAt(int frame)=>ActorPoseKey.Envelope(frame-start,fadeIn,hold,fadeOut,weight);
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
    // 导演指定的给出手握点（世界米）。接收手再叠加道具两个局部握点的间隔。
    public bool fixedPoint;
    public Vector3 worldPoint;
    public string giverGripPose="Keep",receiverGripPose="Keep";
    public float giverGripWeight=1,receiverGripWeight=1;
    public string giverThumbSocket="",giverIndexSocket="",receiverThumbSocket="",receiverIndexSocket="";
    public bool followHolderRotation;
}

public struct ContactReport
{
    public string description,owner;
    public Vector3 target,palm;
    public float error,weight;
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
    public void Solve(Vector3 target,float weight,Vector3 outside)=>SolveArm(target,weight,outside,false);
    internal void PlaceWrist(Vector3 target,Vector3 outside,float elbowDegrees)=>SolveArm(target,1,outside,true,elbowDegrees);
    public void TouchSurface(Vector3 target,Vector3 surfaceNormal,float weight,Vector3 outside)
    {
        if(weight<=0)return;
        var aim=Quaternion.FromToRotation(PalmNormal,-surfaceNormal.normalized)*hand.rotation;
        aim=Quaternion.Slerp(hand.rotation,aim,weight);
        var offset=Quaternion.Inverse(hand.rotation)*(Palm-hand.position);
        SolveArm(target-aim*offset,weight,outside,true);
        hand.rotation=aim;
    }
    void SolveArm(Vector3 target,float weight,Vector3 outside,bool targetWrist,float elbowDegrees=0)
    {
        if(weight<=0)return;
        Vector3 a=shoulder.position,b=elbow.position,c=targetWrist?hand.position:Palm,delta=target-a;
        float upper=Vector3.Distance(a,b),lower=Vector3.Distance(b,c),distance=delta.magnitude;
        if(upper<.0001f || lower<.0001f)return;
        Vector3 forward=distance>.0001f?delta/distance:(c-a).normalized;
        float clamped=Mathf.Clamp(distance,Mathf.Abs(upper-lower)+.00001f,upper+lower-.00001f);
        var pole=Vector3.ProjectOnPlane(b-a,forward);
        if(pole.sqrMagnitude<.000002f)pole=Vector3.ProjectOnPlane(outside,forward);
        if(pole.sqrMagnitude<.000002f)pole=Vector3.ProjectOnPlane(Vector3.up,forward);
        if(pole.sqrMagnitude<.000002f)pole=Vector3.ProjectOnPlane(Vector3.right,forward);
        if(elbowDegrees!=0)pole=Quaternion.AngleAxis(elbowDegrees,forward)*pole;
        float along=(upper*upper-lower*lower+clamped*clamped)/(2*clamped);
        var desiredElbow=a+forward*along+pole.normalized*Mathf.Sqrt(Mathf.Max(0,upper*upper-along*along));
        var desiredPalm=a+forward*clamped;
        var rawUpper=shoulder.localRotation;var rawLower=elbow.localRotation;
        shoulder.rotation=Quaternion.FromToRotation(b-a,desiredElbow-a)*shoulder.rotation;
        elbow.rotation=Quaternion.FromToRotation((targetWrist?hand.position:Palm)-elbow.position,desiredPalm-elbow.position)*elbow.rotation;
        var solvedUpper=shoulder.localRotation;var solvedLower=elbow.localRotation;
        shoulder.localRotation=Quaternion.Slerp(rawUpper,solvedUpper,weight);
        elbow.localRotation=Quaternion.Slerp(rawLower,solvedLower,weight);
    }
}

