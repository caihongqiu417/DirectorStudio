using System;
using System.Collections.Generic;
using UnityEngine;

/* 根据演员实际的指节、掌面与指尖距离摆出手型。只覆写指骨局部旋转，腕骨和道具握点由手部 IK 控制。 */
internal sealed partial class ActorHandGrip
{
    readonly Transform wrist;
    readonly Finger[] fingers=new Finger[5];
    readonly Vector3 pinchLocal;
    internal readonly int count;
    bool applied;

    sealed class Finger
    {
        internal Transform[] joints;
        internal Quaternion[] rest,raw;
        internal Vector3[] axes;
        internal Vector3 spreadAxis;
        internal float[] flex;
        internal Quaternion[] beforeFit;
        internal Vector3 endLocal;
        internal float length;
        internal Vector3 Tip=>joints[joints.Length-1].TransformPoint(endLocal);
    }
    static int Identify(string label)
    {
        string n=label.ToLowerInvariant();
        if(n.Contains("thumb")||n.Contains("finger1-"))return 0;
        if(n.Contains("index")||n.Contains("finger2-"))return 1;
        if(n.Contains("middle")||n.Contains("finger3-"))return 2;
        if(n.Contains("ring")||n.Contains("finger4-"))return 3;
        if(n.Contains("little")||n.Contains("pinky")||n.Contains("finger5-"))return 4;
        return -1;
    }
    internal ActorHandGrip(ContactArm arm,Animator animator,string side,Dictionary<string,Transform> vrm,HashSet<Transform> skinBones,SkinnedMeshRenderer[] skins)
    {
        wrist=arm.hand;this.skins=skins;
        var nearby=wrist.GetComponentsInChildren<Transform>(true);
        string[] labels={"Thumb","Index","Middle","Ring","Little"};
        var fingerBones=new List<Transform>[5];
        for(int f=0;f<5;f++){
            var bones=fingerBones[f]=new List<Transform>();
            string[] segments={"Proximal","Intermediate","Distal"};
            for(int k=0;k<3;k++){
                Transform found=null;
                string role=side+labels[f]+segments[k];
                if(vrm!=null)vrm.TryGetValue(role,out found);
                if(found==null && animator!=null && animator.isHuman && Enum.TryParse(role,out HumanBodyBones human))found=animator.GetBoneTransform(human);
                if(found!=null && found.IsChildOf(wrist))bones.Add(found);
            }
            if(bones.Count==0){
                foreach(var t in nearby){
                    string n=t.name.ToLowerInvariant();
                    if(!skinBones.Contains(t)||Identify(n)!=f||n.Contains("end")||n.Contains("tip")||n.Contains("metacarp")||n.Contains("helper")||n.Contains("twist"))continue;
                    if(bones.Count==0 || t.IsChildOf(bones[bones.Count-1]))bones.Add(t);
                }
                if(bones.Count>3)bones.RemoveRange(0,bones.Count-3);
            }
        }
        Vector3 normal=arm.PalmNormal;
        for(int f=0;f<5;f++){
            var list=fingerBones[f];if(list.Count==0)continue;
            var last=list[list.Count-1];Vector3 end;
            if(last.childCount>0)end=last.GetChild(0).position;
            else if(list.Count>=2)end=last.position+(last.position-list[list.Count-2].position)*.8f;
            else continue;
            if((end-last.position).sqrMagnitude<1e-10f)continue;
            var finger=new Finger{joints=list.ToArray(),rest=new Quaternion[list.Count],raw=new Quaternion[list.Count],beforeFit=new Quaternion[list.Count],flex=new float[list.Count],
                axes=new Vector3[list.Count],endLocal=last.InverseTransformPoint(end)};
            for(int k=0;k<list.Count;k++){
                var bone=list[k];var segment=(k+1<list.Count?list[k+1].position:end)-bone.position;
                Vector3 toward=normal;
                if(f==0 && fingerBones[1].Count>0)toward=(fingerBones[1][0].position-bone.position).normalized+normal*.8f;
                finger.axes[k]=bone.InverseTransformDirection(Vector3.Cross(segment,toward).normalized);
                if(k==0)finger.spreadAxis=bone.InverseTransformDirection(Vector3.ProjectOnPlane(toward,segment).normalized);
                finger.rest[k]=bone.localRotation;finger.length+=segment.magnitude;
            }
            fingers[f]=finger;count++;
        }
        if(fingers[0]!=null && fingers[1]!=null){
            var thumb=fingers[0];var index=fingers[1];float size=Mathf.Min(thumb.length,index.length);
            Vector3 forward=(index.joints[0].position-wrist.position).normalized;
            Vector3 point=Vector3.Lerp(thumb.joints[0].position,index.joints[0].position,.54f)+size*(forward*.47f+normal*.40f);
            // 两条链都留一点弯曲空间，可调权重让导演在半捏与合拢之间选择。
            for(int i=0;i<4;i++){
                point=thumb.joints[0].position+Vector3.ClampMagnitude(point-thumb.joints[0].position,thumb.length*.93f);
                point=index.joints[0].position+Vector3.ClampMagnitude(point-index.joints[0].position,index.length*.93f);
            }
            pinchLocal=wrist.InverseTransformPoint(point);
        }
    }
    internal void Restore()
    {
        if(!applied)return;
        foreach(var finger in fingers)if(finger!=null)
            for(int k=0;k<finger.joints.Length;k++)finger.joints[k].localRotation=finger.raw[k];
        applied=false;
    }
    internal void Apply(string pose,float weight)
    {
        Restore();weight=Mathf.Clamp01(weight);
        bool pinch=pose=="Pinch";
        if(weight<=0 || (!pinch && pose!="Hold"))return;
        if(pinch && (fingers[0]==null || fingers[1]==null))return;
        Remember();
        for(int f=0;f<5;f++){
            var finger=fingers[f];if(finger==null)continue;
            for(int k=0;k<finger.joints.Length;k++){
                var joint=finger.joints[k];
                float degrees=HoldAngle(f,k);
                if(pinch)degrees*=f<=1?.65f:.36f;
                joint.localRotation=finger.rest[k]*Quaternion.AngleAxis(degrees,finger.axes[k]);
            }
        }
        if(pinch && fingers[0]!=null && fingers[1]!=null){
            Vector3 target=wrist.TransformPoint(pinchLocal);
            AimTip(fingers[0],target);AimTip(fingers[1],target);
        }
        foreach(var finger in fingers)if(finger!=null)
            for(int k=0;k<finger.joints.Length;k++){var t=finger.joints[k];t.localRotation=Quaternion.Slerp(finger.raw[k],t.localRotation,weight);}
    }
    static float HoldAngle(int digit,int joint)
    {
        // 掌指、近侧和远侧指间关节的握物姿态角度（度）。拇指屈曲较浅，闭合轴朝食指方向。
        float angle=joint==0?44:joint==1?66:43;
        return digit==0?angle*.66f:angle;
    }
    void Remember()
    {
        if(applied)return;
        foreach(var f in fingers)if(f!=null)for(int i=0;i<f.joints.Length;i++)f.raw[i]=f.joints[i].localRotation;
        applied=true;
    }
    static void AimTip(Finger f,Vector3 target)
    {
        for(int iteration=0;iteration<10;iteration++){
            if((target-f.Tip).sqrMagnitude<f.length*f.length*.000004f)break;
            for(int k=f.joints.Length-1;k>=0;k--){
                var joint=f.joints[k];var toTip=f.Tip-joint.position;var toTarget=target-joint.position;
                if(toTip.sqrMagnitude<1e-10f || toTarget.sqrMagnitude<1e-10f)continue;
                var turn=Quaternion.FromToRotation(toTip,toTarget);joint.rotation=Quaternion.RotateTowards(Quaternion.identity,turn,18f)*joint.rotation;
            }
        }
    }
    internal bool Thumb(out Vector3 tip)
    {
        var thumb=fingers[0];tip=thumb==null?wrist.position:thumb.Tip;return thumb!=null;
    }
    internal void MakeThumbRoom(Vector3 pad,Vector3 away,float weight)
    {
        var thumb=fingers[0];if(thumb==null)return;
        var baseJoint=thumb.joints[0];var delta=thumb.Tip-baseJoint.position;
        // 掌面相向时为两侧拇指留出指腹厚度。只动拇指根部，禁用接触后恢复原来的指形。
        float recess=thumb.length*.24f-Vector3.Dot(thumb.Tip-pad,away);
        if(recess<=0 || delta.sqrMagnitude<1e-8f)return;
        var turn=Quaternion.FromToRotation(delta,delta+away*recess);
        Remember();baseJoint.rotation=Quaternion.RotateTowards(Quaternion.identity,turn,38f*weight)*baseJoint.rotation;
    }
    internal Vector3 TipPoint(int digit)=>fingers[digit].Tip;
    internal Vector3 HandForward(Vector3 fallback)
        =>fingers[2]!=null?(fingers[2].joints[0].position-wrist.position).normalized:fallback;

    internal bool GripWeb(out Vector3 web,out Vector3 across)
    {
        var thumb=fingers[0];var index=fingers[1];var little=fingers[4];
        web=across=Vector3.zero;
        if(thumb==null || index==null || little==null)return false;
        // 虎口取拇指近节末端与食指根之间，掌宽方向从食指根指向小指根。
        var thumbJoint=thumb.joints[Mathf.Min(1,thumb.joints.Length-1)];
        web=(thumbJoint.position+index.joints[0].position)*.5f;
        across=little.joints[0].position-index.joints[0].position;
        return across.sqrMagnitude>1e-8f;
    }

    internal bool Tips(out Vector3 thumb,out Vector3 index)
    {
        thumb=index=Vector3.zero;
        if(fingers[0]==null || fingers[1]==null)return false;
        thumb=fingers[0].Tip;index=fingers[1].Tip;return true;
    }

    static float Twist(Quaternion q,Vector3 axis)
        =>Mathf.DeltaAngle(0,2*Mathf.Atan2(Vector3.Dot(new Vector3(q.x,q.y,q.z),axis),q.w)*Mathf.Rad2Deg);
    static float HingeStep(Vector3 axis,Vector3 tip,Vector3 destination)
    {
        var a=Vector3.ProjectOnPlane(tip,axis);var b=Vector3.ProjectOnPlane(destination,axis);
        return a.sqrMagnitude>1e-10f&&b.sqrMagnitude>1e-10f?Mathf.Clamp(Vector3.SignedAngle(a,b,axis),-30,30):0;
    }
    // 各节依自身解剖屈曲轴转动；掌指关节额外允许侧摆。范围是工具的通用手型限制，可达性由实际末端误差报告。
    internal bool Fit(int digit,Vector3 target,float weight,out Vector3 tip)
    {
        tip=Vector3.zero;var f=fingers[digit];if(f==null)return false;
        if(weight<=0){tip=f.Tip;return true;}
        Remember();
        float spreadLimit=digit==0?70f:27f;
        float spread=Mathf.Clamp(Twist(Quaternion.Inverse(f.rest[0])*f.joints[0].localRotation,f.spreadAxis),-spreadLimit,spreadLimit);
        Quaternion Side()=>Quaternion.AngleAxis(spread,f.spreadAxis);
        void Write(int k){f.joints[k].localRotation=f.rest[k]*(k==0?Side():Quaternion.identity)*Quaternion.AngleAxis(f.flex[k],f.axes[k]);}
        for(int k=0;k<f.joints.Length;k++){
            f.beforeFit[k]=f.joints[k].localRotation;
            var delta=Quaternion.Inverse(f.rest[k])*f.beforeFit[k];
            if(k==0)delta=Quaternion.Inverse(Side())*delta;
            f.flex[k]=Mathf.Clamp(Twist(delta,f.axes[k]),k==0?-28:-12,k==0?92:105);Write(k);
        }
        for(int loop=0;loop<26;loop++){
            if((f.Tip-target).sqrMagnitude<.00000004f)break;
            for(int k=f.joints.Length-1;k>=0;k--){
                var joint=f.joints[k];var toTarget=target-joint.position;
                float step=HingeStep(joint.TransformDirection(f.axes[k]),f.Tip-joint.position,toTarget);
                f.flex[k]=Mathf.Clamp(f.flex[k]+step,k==0?-28:-12,k==0?92:105);Write(k);
                if(k==0){
                    Vector3 axis=joint.parent.rotation*f.rest[k]*f.spreadAxis;
                    spread=Mathf.Clamp(spread+HingeStep(axis,f.Tip-joint.position,toTarget),-spreadLimit,spreadLimit);Write(k);
                }
            }
        }
        for(int k=0;k<f.joints.Length;k++)f.joints[k].localRotation=Quaternion.Slerp(f.beforeFit[k],f.joints[k].localRotation,weight);
        tip=f.Tip;return true;
    }
}
