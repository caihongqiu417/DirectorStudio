using System;
using System.Collections.Generic;
using UnityEngine;

[Serializable]
public class JointOffset
{
    public string joint="Spine";
    public Vector3 degrees;
}

[Serializable]
public class ActorPoseKey
{
    public string id="",name="姿势";
    public int start,fadeIn=4,hold=12,fadeOut=5;
    public float weight=1;
    public List<JointOffset> joints=new List<JointOffset>();
    public int Length => Mathf.Max(0,fadeIn)+Mathf.Max(1,hold)+Mathf.Max(0,fadeOut);
    public float WeightAt(int frame)
    {
        int t=frame-start,into=Mathf.Max(0,fadeIn),stay=Mathf.Max(1,hold);
        if(t<0 || t>=Length)return 0;
        float a=1;
        if(t<into)a=Mathf.SmoothStep(0,1,t/(float)into);
        if(t>=into+stay)a=1-Mathf.SmoothStep(0,1,(t-into-stay+1f)/Mathf.Max(1,fadeOut));
        return Mathf.Clamp01(weight)*a;
    }
}

/* 给演员已有的骨架播放叠加局部姿势。仅列出模型真有的骨骼，绑定轴以角色解剖朝向校准。 */
public sealed class ActorPoseRig
{
    sealed class Joint
    {
        public Transform bone;
        public Quaternion axis,baseRotation;
    }
    readonly Dictionary<string,Joint> joints=new Dictionary<string,Joint>();
    public readonly string[] names;
    bool sampled;
    public ActorPoseRig(Transform actor,Transform[] source)
    {
        var available=new Dictionary<string,Transform>(StringComparer.OrdinalIgnoreCase);
        foreach(var b in source)if(!available.ContainsKey(b.name))available.Add(b.name,b);
        void Map(string id,params string[] aliases){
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
            Map(s+"Shin",v+"LowerLeg","lowerleg."+k,"lowerleg01."+k);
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
            float weight=key.WeightAt(frame);
            if(weight<=0 || key.joints==null)continue;
            foreach(var offset in key.joints)if(joints.TryGetValue(offset.joint??"",out var j)){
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
}

