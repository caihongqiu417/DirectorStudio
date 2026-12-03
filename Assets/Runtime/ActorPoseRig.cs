using System;
using System.Collections.Generic;
using UnityEngine;

[Serializable]
public class PoseWeightPoint
{
    public float time,weight;
    public bool linear;
    public PoseWeightPoint(float time,float weight){this.time=time;this.weight=weight;}
}

[Serializable]
public class JointOffset
{
    public string joint="Spine";
    public Vector3 degrees;
    public int delayFrames;
    public List<PoseWeightPoint> curve;
}

[Serializable]
public class ActorPoseKey
{
    public string id="",name="姿势";
    public int start,fadeIn=4,hold=12,fadeOut=5;
    public float weight=1;
    public List<JointOffset> joints=new List<JointOffset>();
    public int EnvelopeFrames => Mathf.Max(0,fadeIn)+Mathf.Max(1,hold)+Mathf.Max(0,fadeOut);
    public int LastJointDelay {
        get {
            int delay=0;
            if(joints!=null)foreach(var j in joints)delay=Mathf.Max(delay,j.delayFrames);
            return delay;
        }
    }
    public int Length => EnvelopeFrames+LastJointDelay;
    public float WeightAt(int frame)
        =>Envelope(frame-start,fadeIn,hold,fadeOut,weight);
    public float JointWeight(JointOffset joint,int frame)
    {
        int local=frame-start-Mathf.Max(0,joint.delayFrames);
        if(local<0 || local>=EnvelopeFrames)return 0;
        if(joint.curve==null || joint.curve.Count==0)return Envelope(local,fadeIn,hold,fadeOut,weight);
        float t=local/(float)Mathf.Max(1,EnvelopeFrames-1);
        var previous=joint.curve[0];
        foreach(var p in joint.curve){
            if(t<=p.time){
                float u=Mathf.InverseLerp(previous.time,p.time,t);
                if(!p.linear)u=Mathf.SmoothStep(0,1,u);
                return Mathf.Clamp01(weight)*Mathf.Lerp(previous.weight,p.weight,u);
            }
            previous=p;
        }
        return Mathf.Clamp01(weight)*previous.weight;
    }
    public List<PoseWeightPoint> CopyEnvelope()
    {
        var points=new List<PoseWeightPoint>();
        void Add(int frame){
            float time=frame/(float)Mathf.Max(1,EnvelopeFrames-1);
            if(points.Count==0 || points[points.Count-1].time!=time)
                points.Add(new PoseWeightPoint(time,Envelope(frame,fadeIn,hold,fadeOut,1)));
        }
        Add(0);Add(fadeIn);Add(fadeIn+hold-1);Add(EnvelopeFrames-1);
        return points;
    }
    public static float Envelope(int t,int fadeIn,int hold,int fadeOut,float weight)
    {
        int into=Mathf.Max(0,fadeIn),stay=Mathf.Max(1,hold);
        if(t<0 || t>=into+stay+Mathf.Max(0,fadeOut))return 0;
        float a=1;
        if(t<into)a=Mathf.SmoothStep(0,1,t/(float)into);
        if(t>=into+stay)a=1-Mathf.SmoothStep(0,1,(t-into-stay+1f)/Mathf.Max(1,fadeOut));
        return Mathf.Clamp01(weight)*a;
    }
}

/* 给演员已有的骨架播放叠加局部姿势。仅列出模型真有的骨骼，绑定轴以角色解剖朝向校准。 */
public sealed partial class ActorPoseRig
{
    sealed class Joint
    {
        public Transform bone;
        public Quaternion axis,baseRotation;
    }
    readonly Dictionary<string,Joint> joints=new Dictionary<string,Joint>();
    public readonly string[] names;
    public readonly Dictionary<string,ContactArm> arms=new Dictionary<string,ContactArm>();
    bool sampled;
    public ActorPoseRig(Transform actor,Transform[] source):this(actor,source,null){}
    internal ActorPoseRig(Transform actor,Transform[] source,ImportedActorRig imported)
    {
        var available=new Dictionary<string,Transform>(StringComparer.OrdinalIgnoreCase);
        foreach(var b in source)if(!available.ContainsKey(b.name))available.Add(b.name,b);
        void Map(string id,params string[] aliases){
            if(imported!=null){
                var mapped=imported.Resolve(id,aliases);
                if(mapped!=null)joints[id]=new Joint{bone=mapped,axis=Quaternion.Inverse(mapped.rotation)*actor.rotation};
                return;
            }
            foreach(string alias in aliases)if(available.TryGetValue(alias,out var bone)){
                joints[id]=new Joint{bone=bone,axis=Quaternion.Inverse(bone.rotation)*actor.rotation};return;
            }
        }
        Map("Pelvis","J_Bip_C_Hips","hips","root");
        Map("Spine","J_Bip_C_Spine","spine","spine03");
        Map("Chest","J_Bip_C_Chest","chest","spine01");
        Map("Neck","J_Bip_C_Neck","neck","neck01");Map("Head","J_Bip_C_Head","head");
        foreach(var s in new[]{"Left","Right"}){
            string k=s=="Left"?"L":"R",v="J_Bip_"+k+"_";
            Map(s+"Shoulder",v+"Shoulder","clavicle."+k,"shoulder."+k);
            Map(s+"UpperArm",v+"UpperArm","upperarm."+k,"upperarm01."+k);
            Map(s+"Forearm",v+"LowerArm","lowerarm."+k,"lowerarm01."+k);
            Map(s+"Hand",v+"Hand","wrist."+k);
            Map(s+"Thigh",v+"UpperLeg","upperleg."+k,"upperleg01."+k);
            Map(s+"Foot",v+"Foot","foot."+k,"foot01."+k);
            Map(s+"Shin",v+"LowerLeg","lowerleg."+k,"lowerleg01."+k);
            if(joints.TryGetValue(s+"UpperArm",out var upper) && joints.TryGetValue(s+"Forearm",out var lower) && joints.TryGetValue(s+"Hand",out var hand) &&
                lower.bone!=upper.bone && hand.bone!=lower.bone && lower.bone.IsChildOf(upper.bone) && hand.bone.IsChildOf(lower.bone)){
                // 人工可以把手腕改绑到别处，掌面仅使用当前手腕下的指根。
                Transform Proximal(string digit){
                    var bone=imported?.VrmBone(s+digit+"Proximal");
                    return bone!=null && bone.IsChildOf(hand.bone)?bone:null;
                }
                Transform finger=Proximal("Middle"),index=Proximal("Index"),little=Proximal("Little");
                foreach(var b in hand.bone.GetComponentsInChildren<Transform>(true)){
                    var label=b.name.ToLowerInvariant();
                    if(finger==null && (label.Contains("middle1") || label.Contains("middleproximal") || label.StartsWith("finger3-1") || label.EndsWith("middle01")))finger=b;
                    if(index==null && (label.Contains("index1") || label.Contains("indexproximal") || label.StartsWith("finger2-1")))index=b;
                    if(little==null && (label.Contains("little1") || label.Contains("littleproximal") || label.StartsWith("finger5-1")))little=b;
                }
                var inward=(actor.position-hand.bone.position);inward=Vector3.Project(inward,actor.right).normalized-actor.up*.55f;
                arms[s]=new ContactArm(upper.bone,lower.bone,hand.bone,finger,index,little,inward);
            }
        }
        names=new List<string>(joints.Keys).ToArray();
    }
    public void Restore(){
        if(sampled)foreach(var j in joints.Values)j.bone.localRotation=j.baseRotation;
    }
    public void Apply(List<ActorPoseKey> poses,int frame)
    {
        // 每次先保存本帧动作的实际局部旋转。下一次跳帧从动作开始，不从叠加完的结果开始。
        foreach(var j in joints.Values)j.baseRotation=j.bone.localRotation;
        sampled=true;
        if(poses==null)return;
        foreach(var key in poses){
            if(key.joints==null || frame<key.start || frame>=key.start+key.Length)continue;
            foreach(var offset in key.joints)if(joints.TryGetValue(offset.joint??"",out var j)){
                float weight=key.JointWeight(offset,frame);
                if(weight==0)continue;
                var delta=Quaternion.SlerpUnclamped(Quaternion.identity,Quaternion.Euler(offset.degrees),weight);
                j.bone.localRotation=j.bone.localRotation*j.axis*delta*Quaternion.Inverse(j.axis);
            }
        }
    }
    public bool GetWorld(string joint,out Vector3 position,out Quaternion rotation)
    {
        if(joints.TryGetValue(joint??"",out var j)){position=j.bone.position;rotation=j.bone.rotation;return true;}
        position=Vector3.zero;rotation=Quaternion.identity;return false;
    }
    internal Transform Bone(string joint)=>joints.TryGetValue(joint,out var j)?j.bone:null;

    // 道具的局部轴来自绑定姿势时的角色朝向。手有掌心数据时以掌心为原点。
    internal bool WearAnchor(string id,out Pose anchor)
    {
        anchor=default;
        if(!joints.TryGetValue(id??"",out var joint))return false;
        Vector3 p=joint.bone.position;
        string side=id=="LeftHand"?"Left":id=="RightHand"?"Right":null;
        if(side!=null && arms.TryGetValue(side,out var arm))p=arm.Palm;
        anchor=new Pose(p,joint.bone.rotation*joint.axis);
        return true;
    }
}

