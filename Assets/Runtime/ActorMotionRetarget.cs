using System;
using System.Collections.Generic;
using UnityEngine;

/* 关节名是导演可改的对应关系。绑定时用两副骨架的肩线和骨段求出解剖轴，
   回放时只写目标骨的转角与髋部升降，目标手臂长度和演员的世界走位仍由目标演员持有。 */
internal sealed class ActorMotionRetarget
{
    internal static readonly string[] Roles={"Pelvis","Spine","Chest","Neck","Head",
        "LeftShoulder","LeftUpperArm","LeftForearm","LeftHand","RightShoulder","RightUpperArm","RightForearm","RightHand",
        "LeftThigh","LeftShin","LeftFoot","RightThigh","RightShin","RightFoot"};
    static readonly int[] Child={1,2,3,4,-1,6,7,8,-1,10,11,12,-1,14,15,-1,17,18,-1};
    static readonly string[][] Aliases={
        new[]{"Hips","Pelvis","Hip","J_Bip_C_Hips","HipsPelvis","Root"},
        new[]{"Spine","LowerBack","Abdomen","Spine0","J_Bip_C_Spine"},
        new[]{"Chest4","Chest3","Chest2","Chest","Spine2","Spine1","UpperBack","Thorax","J_Bip_C_Chest"},
        new[]{"Neck","Neck1","LowerNeck","J_Bip_C_Neck"},new[]{"Head","J_Bip_C_Head"},
        new[]{"LeftCollar","LClavicle","LCollar","LeftShoulder","J_Bip_L_Shoulder"},new[]{"LeftArm","LeftUpperArm","LeftUpArm","LShldr","LUpperArm","lhumerus","J_Bip_L_UpperArm"},
        new[]{"LeftForeArm","LeftLowerArm","LeftLowArm","LeftElbow","LForeArm","LElbow","lradius","J_Bip_L_LowerArm"},new[]{"LeftHand","LeftWrist","LWrist","LHand","J_Bip_L_Hand"},
        new[]{"RightCollar","RClavicle","RCollar","RightShoulder","J_Bip_R_Shoulder"},new[]{"RightArm","RightUpperArm","RightUpArm","RShldr","RUpperArm","rhumerus","J_Bip_R_UpperArm"},
        new[]{"RightForeArm","RightLowerArm","RightLowArm","RightElbow","RForeArm","RElbow","rradius","J_Bip_R_LowerArm"},new[]{"RightHand","RightWrist","RWrist","RHand","J_Bip_R_Hand"},
        new[]{"LeftUpLeg","LeftThigh","LeftHip","LThigh","lfemur","LHipJoint","J_Bip_L_UpperLeg"},new[]{"LeftLeg","LeftShin","LeftLowLeg","LeftKnee","LShin","LKnee","ltibia","J_Bip_L_LowerLeg"},
        new[]{"LeftFoot","LeftAnkle","LFoot","LAnkle","J_Bip_L_Foot"},new[]{"RightUpLeg","RightThigh","RightHip","RThigh","rfemur","RHipJoint","J_Bip_R_UpperLeg"},
        new[]{"RightLeg","RightShin","RightLowLeg","RightKnee","RShin","RKnee","rtibia","J_Bip_R_LowerLeg"},new[]{"RightFoot","RightAnkle","RFoot","RAnkle","J_Bip_R_Foot"}};

    struct Joint { internal Transform bone; internal Vector3 position,local; internal Quaternion orientation,rest; }
    readonly Joint[] joints=new Joint[Roles.Length];
    readonly Quaternion[] result=new Quaternion[Roles.Length],previous=new Quaternion[Roles.Length];
    readonly bool[] affected=new bool[Roles.Length];
    readonly Dictionary<string,Binding> bindings=new Dictionary<string,Binding>();
    readonly ActionRegions regions;
    readonly Quaternion targetFrame;
    readonly Vector3 pelvisUpLocal;
    Vector3 previousHips,resultHips;
    bool wrote;
    DirectorProject project;

    internal ActorMotionRetarget(ActorPoseRig rig,Transform actor,ActionRegions regions)
    {
        this.regions=regions;
        for(int i=0;i<Roles.Length;i++){
            var bone=rig.Bone(Roles[i]);
            if(bone!=null)joints[i]=new Joint{bone=bone,position=bone.position,local=bone.localPosition,orientation=bone.rotation,rest=bone.localRotation};
        }
        Vector3 Difference(int a,int b)=>joints[a].bone!=null && joints[b].bone!=null?joints[a].position-joints[b].position:Vector3.zero;
        targetFrame=BodyFrame(Difference,actor.rotation);
        if(joints[0].bone!=null)pelvisUpLocal=joints[0].bone.parent.InverseTransformVector(actor.up);
    }
    internal void Prepare(DirectorProject doc){project=doc;bindings.Clear();}
    internal Binding Find(string key)
    {
        if(!bindings.TryGetValue(key,out var binding)){
            binding=new Binding(this,MotionBvhMedia.Get(key),MotionBvhMedia.Settings(project,key)?.joints);
            bindings.Add(key,binding);
        }
        return binding;
    }
    internal static string[] Paths(BvhClip clip)
    {
        var names=new string[clip.Names.Length];
        for(int i=0;i<names.Length;i++)names[i]=clip.Parents[i]<0?clip.Names[i]:names[clip.Parents[i]]+"/"+clip.Names[i];
        return names;
    }
    static string Normalize(string name)
    {
        int colon=name.LastIndexOf(':');if(colon>=0)name=name.Substring(colon+1);
        var b=new System.Text.StringBuilder();
        foreach(char c in name)if(char.IsLetterOrDigit(c))b.Append(char.ToLowerInvariant(c));
        string value=b.ToString();return value.StartsWith("mixamorig",StringComparison.Ordinal)?value.Substring(9):value;
    }
    static Vector3 First(Vector3 a,Vector3 b)=>a.sqrMagnitude>1e-10f?a:b;
    static Quaternion BodyFrame(Func<int,int,Vector3> diff,Quaternion fallback)
    {
        Vector3 up=First(diff(4,0),First(diff(2,0),fallback*Vector3.up)).normalized;
        Vector3 right=First(diff(10,6),First(diff(16,13),fallback*Vector3.right));
        Vector3 front=Vector3.Cross(right,up);
        return front.sqrMagnitude>1e-10f?Quaternion.LookRotation(front,up):fallback;
    }
    static Quaternion BoneFrame(Quaternion body,Vector3 direction)
    {
        if(direction.sqrMagnitude<1e-10f)return body;
        Vector3 aim=direction.normalized;
        Vector3 up=Vector3.ProjectOnPlane(body*Vector3.forward,aim);
        if(up.sqrMagnitude<.01f)up=Vector3.ProjectOnPlane(body*Vector3.up,aim);
        return Quaternion.LookRotation(aim,up);
    }
    bool Affects(ActionRegion region,int role)
    {
        // 旧 BVH 上身重定向使用标准躯干、头和双臂编号，包括缺少脊柱根的骨架。
        return region==ActionRegion.UpperBody?role>0 && role<13:regions.Contains(region,joints[role].bone);
    }
    internal void Restore()
    {
        if(!wrote)return;
        for(int i=0;i<joints.Length;i++)if(affected[i])joints[i].bone.localRotation=previous[i];
        if(affected[0])joints[0].bone.localPosition=previousHips;
        wrote=false;
    }
    internal void Begin()
    {
        Array.Clear(affected,0,affected.Length);
        for(int i=0;i<joints.Length;i++)if(joints[i].bone!=null)result[i]=joints[i].bone.localRotation;
        if(joints[0].bone!=null)resultHips=joints[0].bone.localPosition;
    }
    // 在本帧混排 BVH 与模型自带片段时，原生片段仍能按其时间顺序覆盖前一片段。
    internal void BlendNative(float weight,ActionRegion region)
    {
        for(int i=0;i<joints.Length;i++)if(joints[i].bone!=null && Affects(region,i))
            result[i]=Quaternion.Slerp(result[i],joints[i].bone.localRotation,weight);
        if(region==ActionRegion.FullBody && joints[0].bone!=null)resultHips=Vector3.Lerp(resultHips,joints[0].bone.localPosition,weight);
    }
    internal void Write()
    {
        for(int i=0;i<joints.Length;i++)if(affected[i]){
            previous[i]=joints[i].bone.localRotation;joints[i].bone.localRotation=result[i];wrote=true;
        }
        if(affected[0]){previousHips=joints[0].bone.localPosition;joints[0].bone.localPosition=resultHips;}
    }

    internal sealed class Binding
    {
        readonly ActorMotionRetarget target;
        readonly BvhClip source;
        readonly int[] indices=new int[Roles.Length],targetAncestor=new int[Roles.Length];
        readonly Quaternion[] restCorrection=new Quaternion[Roles.Length],parentRest=new Quaternion[Roles.Length],goal=new Quaternion[Roles.Length],local,world;
        readonly Vector3[] translations;
        readonly Quaternion intoTarget,sourceBody;
        readonly float scale,initialHeight;
        internal readonly bool available;
        internal readonly string summary;
        internal Binding(ActorMotionRetarget owner,BvhClip clip,List<ActorChannelBinding> overrides)
        {
            target=owner;source=clip;
            var paths=Paths(clip);var flat=Array.ConvertAll(clip.Names,Normalize);
            var positions=new Vector3[flat.Length];var used=new HashSet<int>();
            var usedTarget=new HashSet<Transform>();
            local=new Quaternion[flat.Length];world=new Quaternion[flat.Length];translations=new Vector3[flat.Length];
            for(int j=0;j<flat.Length;j++)positions[j]=(clip.Parents[j]<0?Vector3.zero:positions[clip.Parents[j]])+clip.Offsets[j];
            var missing=new List<string>();int count=0;
            for(int i=0;i<indices.Length;i++)indices[i]=-1;
            // 导演手选的源骨先占用。同一骨不会再被名称匹配分给另一个身体部位。
            for(int pass=0;pass<2;pass++)for(int i=0;i<Roles.Length;i++){
                string chosen=ImportedActorSettings.Get(overrides,Roles[i]);
                if(string.IsNullOrEmpty(chosen)!=(pass==1) || chosen==ImportedActorSettings.Disabled)continue;
                int j=string.IsNullOrEmpty(chosen)?Guess(flat,Aliases[i]):Array.IndexOf(paths,chosen);
                if(j<0 && string.IsNullOrEmpty(chosen)){
                    if(i==1 && Array.IndexOf(flat,"chest2")>=0)j=Guess(flat,new[]{"Chest"});
                    if(i==6 || i==10){
                        // 100STYLE 以 Collar→Shoulder→Elbow 命名锁骨、上臂和前臂。
                        string side=i==6?"left":"right";
                        int collar=Array.IndexOf(flat,side+"collar"),shoulder=Array.IndexOf(flat,side+"shoulder");
                        if(collar>=0 && shoulder>=0 && clip.Parents[shoulder]==collar)j=shoulder;
                    }
                }
                if(j<0 && !string.IsNullOrEmpty(chosen) && Array.IndexOf(clip.Names,chosen)==Array.LastIndexOf(clip.Names,chosen))j=Array.IndexOf(clip.Names,chosen);
                if(j>=0 && owner.joints[i].bone!=null && !used.Contains(j) && usedTarget.Add(owner.joints[i].bone)){
                    used.Add(j);indices[i]=j;count++;
                }
            }
            for(int i=0;i<indices.Length;i++)if(indices[i]<0)missing.Add(Roles[i]);
            Vector3 Difference(int a,int b)=>indices[a]>=0&&indices[b]>=0?positions[indices[a]]-positions[indices[b]]:Vector3.zero;
            var body=BodyFrame(Difference,Quaternion.identity);
            sourceBody=body;intoTarget=owner.targetFrame*Quaternion.Inverse(body);
            // 两侧使用同一对关节量尺寸。缺头的半身动作也不会将“胸到髋”当作目标演员的全高。
            int top=4,bottom=0;
            if(Difference(top,bottom).sqrMagnitude<1e-10f)top=2;
            if(Difference(top,bottom).sqrMagnitude<1e-10f){top=10;bottom=6;}
            float sourceSize=Difference(top,bottom).magnitude;
            scale=sourceSize>1e-6f?Vector3.Distance(owner.joints[top].position,owner.joints[bottom].position)/sourceSize:0;
            for(int i=0;i<Roles.Length;i++){
                int j=indices[i];if(j<0)continue;
                targetAncestor[i]=-1;
                for(Transform p=owner.joints[i].bone.parent;p!=null && targetAncestor[i]<0;p=p.parent)
                    for(int k=0;k<Roles.Length;k++)if(indices[k]>=0 && owner.joints[k].bone==p){targetAncestor[i]=k;break;}
                parentRest[i]=owner.joints[i].orientation*Quaternion.Inverse(owner.joints[i].rest);
                int next=Child[i];
                Vector3 s=Vector3.zero,t=Vector3.zero;
                // CMU 的 root 与 lowerback 同点。沿链找到两副骨架都能量方向的骨段。
                while(next>=0){
                    if(indices[next]>=0){
                        s=positions[indices[next]]-positions[j];t=owner.joints[next].position-owner.joints[i].position;
                        if(s.sqrMagnitude>1e-8f && t.sqrMagnitude>1e-8f)break;
                    }
                    next=Child[next];
                }
                if(next<0 && (i==8||i==12||i==15||i==18)){
                    // 手、脚末端两侧都借用前一骨段的参考轴，避免模型有无手指改变腕关节的扭转方向。
                    if(indices[i-1]>=0){s=positions[j]-positions[indices[i-1]];t=owner.joints[i].position-owner.joints[i-1].position;}
                }
                restCorrection[i]=BoneFrame(body,s)*Quaternion.Inverse(BoneFrame(owner.targetFrame,t))*owner.joints[i].orientation;
            }
            source.Sample(0,local,translations);BuildWorld();
            initialHeight=HipHeight();
            available=count>0;
            summary="可驱动 "+count+" / "+Roles.Length+" 个身体关节"+(missing.Count==0?"。":"。未对应："+string.Join("、",missing)+"。");
        }
        static int Guess(string[] names,string[] aliases)
        {
            foreach(string alias in aliases){var n=Normalize(alias);int found=Array.IndexOf(names,n);
                if(found>=0 && found==Array.LastIndexOf(names,n))return found;}
            return -1;
        }
        void BuildWorld()
        {
            for(int j=0;j<world.Length;j++)world[j]=source.Parents[j]<0?local[j]:world[source.Parents[j]]*local[j];
        }
        float HipHeight()
        {
            Vector3 displacement=Vector3.zero;
            for(int j=indices[0];j>=0;j=source.Parents[j]){
                int parent=source.Parents[j];displacement+=parent<0?translations[j]:world[parent]*translations[j];
            }
            return displacement.y;
        }
        internal bool HasWalkingLegs=>indices[0]>=0 && indices[15]>=0 && indices[18]>=0 && indices[13]>=0 && indices[16]>=0;
        internal float Duration=>source.Duration;
        internal float FrameTime=>source.FrameTime;

        // 同一份重定向绑定测量原动捕根与两脚。源骨单位按演员躯干比例换成米。
        internal void MeasureGait(float seconds,Vector3[] positions,out Vector3 root,out Vector3 left,out Vector3 right,out Quaternion facing)
        {
            source.Sample(seconds,local,translations);BuildWorld();
            for(int j=0;j<world.Length;j++){
                int parent=source.Parents[j];var offset=source.Offsets[j]+translations[j];
                positions[j]=parent<0?offset:positions[parent]+world[parent]*offset;
            }
            root=positions[indices[0]]*scale;left=positions[indices[15]]*scale;right=positions[indices[18]]*scale;
            var across=positions[indices[16]]-positions[indices[13]];
            Vector3 front=Vector3.Cross(across,Vector3.up).normalized;
            facing=front.sqrMagnitude>.001f?Quaternion.LookRotation(front):sourceBody;
        }
        internal int SourceJointCount=>source.Names.Length;

        internal void BlendWalking(float time,float weight,Quaternion facing,float floorRise)
        {
            var restForward=Vector3.ProjectOnPlane(sourceBody*Vector3.forward,Vector3.up);
            var alignment=Quaternion.LookRotation(restForward)*Quaternion.Inverse(facing);
            Blend(time,weight,ActionRegion.FullBody,alignment,floorRise);
        }
        internal void Blend(float seconds,float weight,ActionRegion region,float sourceYawDegrees=0)
            =>Blend(seconds,weight,region,Quaternion.AngleAxis(sourceYawDegrees,Vector3.up),0);

        internal Vector3[] CaptureTravel(float start,int frames,int fps,out float sourceYawDegrees)
        {
            var positions=new Vector3[source.Names.Length];
            MeasureGait(start,positions,out var origin,out _,out _,out var facing);
            sourceYawDegrees=Vector3.SignedAngle(facing*Vector3.forward,
                Vector3.ProjectOnPlane(sourceBody*Vector3.forward,Vector3.up),Vector3.up);
            var toLocal=Quaternion.Inverse(facing);
            var travel=new Vector3[frames];
            for(int frame=1;frame<frames;frame++){
                MeasureGait(start+frame/(float)fps,positions,out var root,out _,out _,out _);
                // 地表高度仍由走位轨决定，竖直起伏已经写入重定向后的骨盆。
                travel[frame]=toLocal*Vector3.ProjectOnPlane(root-origin,Vector3.up);
            }
            return travel;
        }
        void Blend(float seconds,float weight,ActionRegion region,Quaternion heading,float floorRise)
        {
            source.Sample(seconds,local,translations);BuildWorld();
            // 先求目标骨的完整朝向。源 T 字的水平上臂会抬起目标 A 字的上臂，
            // 而父骨与源骨之间未命名的旋转也通过 world[j] 参与求值。
            for(int i=0;i<Roles.Length;i++)if(indices[i]>=0)
                goal[i]=intoTarget*heading*world[indices[i]]*restCorrection[i];
            for(int i=0;i<Roles.Length;i++){
                int j=indices[i];if(j<0 || !target.Affects(region,i))continue;
                int parent=targetAncestor[i];
                Quaternion parentGoal=parent<0?parentRest[i]:goal[parent]*Quaternion.Inverse(target.joints[parent].orientation)*parentRest[i];
                Quaternion rotation=Quaternion.Inverse(parentGoal)*goal[i];
                target.result[i]=Quaternion.Slerp(target.result[i],rotation,weight);target.affected[i]=true;
            }
            if(region==ActionRegion.FullBody && indices[0]>=0){
                float rise=(HipHeight()-initialHeight)*scale-floorRise;
                target.resultHips=Vector3.Lerp(target.resultHips,target.joints[0].local+target.pelvisUpLocal*rise,weight);
            }
        }
    }
}
