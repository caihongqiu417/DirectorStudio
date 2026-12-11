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
    readonly Quaternion targetFrame,worldToActor;
    readonly Vector3 pelvisUpLocal,pelvisRightLocal,pelvisForwardLocal;
    Vector3 previousHips,resultHips;
    bool wrote;
    DirectorProject project;

    internal ActorMotionRetarget(ActorPoseRig rig,Transform actor,ActionRegions regions)
    {
        this.regions=regions;worldToActor=Quaternion.Inverse(actor.rotation);
        for(int i=0;i<Roles.Length;i++){
            var bone=rig.Bone(Roles[i]);
            if(bone!=null)joints[i]=new Joint{bone=bone,position=bone.position,local=bone.localPosition,orientation=bone.rotation,rest=bone.localRotation};
        }
        Vector3 Difference(int a,int b)=>joints[a].bone!=null && joints[b].bone!=null?joints[a].position-joints[b].position:Vector3.zero;
        targetFrame=BodyFrame(Difference,actor.rotation);
        if(joints[0].bone!=null){
            var parent=joints[0].bone.parent;
            pelvisUpLocal=parent.InverseTransformVector(actor.up);
            pelvisRightLocal=parent.InverseTransformVector(actor.right);
            pelvisForwardLocal=parent.InverseTransformVector(actor.forward);
        }
        if(joints[0].bone!=null)PelvisRestHeight=joints[0].position.y-actor.position.y;
        if(joints[15].bone!=null && joints[18].bone!=null)AnkleRestHeight=(joints[15].position.y+joints[18].position.y)*.5f-actor.position.y;
    }
    Quaternion intoTargetFrame(Quaternion into,Quaternion heading,Quaternion world,Quaternion correction)=>into*heading*world*correction;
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
        bool upper=role>0 && role<13;
        if(region==ActionRegion.UpperBody)return upper;
        if(region==ActionRegion.RootAndLegs)return !upper;
        return regions.Contains(region,joints[role].bone);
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
        if((region==ActionRegion.FullBody || region==ActionRegion.RootAndLegs) && joints[0].bone!=null)resultHips=Vector3.Lerp(resultHips,joints[0].bone.localPosition,weight);
    }
    internal int WalkingPoseMask
    {
        get
        {
            int mask=0;
            for(int i=0;i<joints.Length;i++)if(joints[i].bone!=null)mask|=1<<i;
            return mask;
        }
    }
    internal Quaternion RestRotation(int role)=>joints[role].rest;
    internal void ApplyWalkingPose(SolvedWalkSample sample,float weight=1f)
    {
        for(int i=0;i<joints.Length;i++)
            if((sample.jointMask&(1<<i))!=0)SetLocal(i,weight>=1f?sample.rotations[i]:Quaternion.Slerp(result[i],sample.rotations[i],weight));
        resultHips=Vector3.Lerp(resultHips,sample.pelvis,weight);
    }
    internal Transform Bone(int role)=>joints[role].bone;
    // 这根骨头现在的朝向，换算成「绑定姿势时与演员同向」的坐标系：站着不动时就是演员的朝向
    internal Quaternion Canonical(int role)=>joints[role].bone.rotation*Quaternion.Inverse(joints[role].orientation)*Quaternion.Inverse(worldToActor);
    internal float PelvisRestHeight{get;private set;}
    internal float AnkleRestHeight{get;private set;}
    internal void SetLocal(int role,Quaternion local)
    {
        if(joints[role].bone==null)return;
        result[role]=local;affected[role]=true;
    }

    internal void BlendLocal(int role,Quaternion local,float weight)
    {
        if(joints[role].bone==null || weight<=0f)return;
        result[role]=weight>=1f?local:Quaternion.Slerp(result[role],local,weight);
        affected[role]=true;
    }

    internal void SetPelvis(Vector3 world,Quaternion rotation)
    {
        var bone=joints[0].bone;if(bone==null)return;
        result[0]=Quaternion.Inverse(bone.parent.rotation)*rotation;
        resultHips=bone.parent.InverseTransformPoint(world);affected[0]=true;
    }

    internal void BlendPelvis(Vector3 world,Quaternion rotation,float weight)
    {
        var bone=joints[0].bone;if(bone==null || weight<=0f)return;
        var targetRot=Quaternion.Inverse(bone.parent.rotation)*rotation;
        var targetPos=bone.parent.InverseTransformPoint(world);
        result[0]=weight>=1f?targetRot:Quaternion.Slerp(result[0],targetRot,weight);
        resultHips=weight>=1f?targetPos:Vector3.Lerp(resultHips,targetPos,weight);
        affected[0]=true;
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
        readonly Quaternion[] restCorrection=new Quaternion[Roles.Length],parentRest=new Quaternion[Roles.Length];
        Quaternion[] goal=new Quaternion[Roles.Length],local,world;
        Vector3[] translations;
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
            // 踩住的脚靠腿摆抵消骨盆位移。用两侧对应的大腿与小腿总长换算源距离，
            // 能使不同头身比的演员保留同一步幅比例；仅有上身映射时仍用头髋、胸髋或肩宽。
            float sourceSize=0,targetSize=0;
            for(int thigh=13;thigh<=16;thigh+=3){
                if(indices[thigh]<0 || indices[thigh+1]<0 || indices[thigh+2]<0)continue;
                for(int j=thigh;j<thigh+2;j++){
                    sourceSize+=Difference(j+1,j).magnitude;
                    targetSize+=Vector3.Distance(owner.joints[j+1].position,owner.joints[j].position);
                }
            }
            if(sourceSize<1e-6f){
                int top=4,bottom=0;
                if(Difference(top,bottom).sqrMagnitude<1e-10f)top=2;
                if(Difference(top,bottom).sqrMagnitude<1e-10f){top=10;bottom=6;}
                sourceSize=Difference(top,bottom).magnitude;
                targetSize=Vector3.Distance(owner.joints[top].position,owner.joints[bottom].position);
            }
            scale=sourceSize>1e-6f?targetSize/sourceSize:0;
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
        internal Binding ForWalkingSolve()
        {
            var copy=(Binding)MemberwiseClone();
            copy.goal=new Quaternion[goal.Length];copy.local=new Quaternion[local.Length];
            copy.world=new Quaternion[world.Length];copy.translations=new Vector3[translations.Length];
            return copy;
        }
        internal float Scale=>scale;
        internal bool Has(int role)=>indices[role]>=0;
        internal Vector3 RolePoint(Vector3[] positions,int role)=>indices[role]>=0?positions[indices[role]]*scale:Vector3.zero;
        internal float HeadingOf(Quaternion facing)=>Vector3.SignedAngle(facing*Vector3.forward,
            Vector3.ProjectOnPlane(sourceBody*Vector3.forward,Vector3.up),Vector3.up);
        // 求目标骨的局部旋转。pose[0] 是骨盆相对演员根的朝向，入点朝向已对到演员正前。
        internal void SamplePose(float seconds,float sourceYawDegrees,Quaternion[] pose)
        {
            source.Sample(seconds,local,translations);BuildWorld();
            var heading=Quaternion.AngleAxis(sourceYawDegrees,Vector3.up);
            for(int i=0;i<Roles.Length;i++)if(indices[i]>=0)goal[i]=target.intoTargetFrame(intoTarget,heading,world[indices[i]],restCorrection[i]);
            for(int i=0;i<Roles.Length;i++){
                if(indices[i]<0){pose[i]=Quaternion.identity;continue;}
                if(i==0){pose[0]=target.worldToActor*goal[0];continue;}
                int parent=targetAncestor[i];
                Quaternion parentGoal=parent<0?parentRest[i]:goal[parent]*Quaternion.Inverse(target.joints[parent].orientation)*parentRest[i];
                pose[i]=Quaternion.Inverse(parentGoal)*goal[i];
            }
        }
        internal bool DrivesArm(bool left)
        {
            int upper=left?6:10;
            return indices[upper]>=0 && indices[upper+1]>=0;
        }
        internal bool HasWalkingLegs=>indices[0]>=0 && indices[15]>=0 && indices[18]>=0 && indices[13]>=0 && indices[16]>=0;
        internal float Duration=>source.Duration;
        internal int FrameCount=>source.FrameCount;
        internal float FrameTime=>source.FrameTime;

        // 同一份重定向绑定测量原动捕根与两脚。源骨单位按两副骨架的对应骨段换成米。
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
        internal void FindWalkingMarkers(out int torso,out int leftToe,out int rightToe)
        {
            torso=indices[2]>=0?indices[2]:indices[1];
            int Toe(int ankle){
                for(int j=0;j<source.Names.Length;j++){
                    if(Normalize(source.Names[j]).IndexOf("toe",StringComparison.Ordinal)<0)continue;
                    for(int p=source.Parents[j];p>=0;p=source.Parents[p])if(p==ankle)return j;
                }
                return -1;
            }
            leftToe=Toe(indices[15]);rightToe=Toe(indices[18]);
        }

        float headingTime=-1,headingCorrection;
        Vector3 entryRoot;
        Quaternion entryFacing;
        Vector3[] entryPositions;
        internal float EntryHeading(float seconds)
        {
            if(seconds!=headingTime){
                if(entryPositions==null)entryPositions=new Vector3[SourceJointCount];
                MeasureGait(seconds,entryPositions,out entryRoot,out _,out _,out entryFacing);
                headingCorrection=Vector3.SignedAngle(entryFacing*Vector3.forward,
                    Vector3.ProjectOnPlane(sourceBody*Vector3.forward,Vector3.up),Vector3.up);
                headingTime=seconds;
            }
            return headingCorrection;
        }

        // 舞台上的路点是演员的锚点。这里量同一表演中髋相对入点挪了几米。
        internal Vector3 TravelFromEntry(float start,float seconds)
        {
            EntryHeading(start);
            MeasureGait(seconds,entryPositions,out var root,out _,out _,out _);
            return Quaternion.Inverse(entryFacing)*Vector3.ProjectOnPlane(root-entryRoot,Vector3.up);
        }

        // 出手层沿用片场已经排好的朝向。用与该层蒙皮相同的坐标基量髋的平面位移。
        internal Vector3[] CaptureCombatTravel(CombatCue cue,int fps,int last)
        {
            var positions=new Vector3[SourceJointCount];
            var route=new Vector3[last-cue.start+1];
            var basis=target.worldToActor*intoTarget;
            Vector3 entry=Vector3.zero;
            for(int i=0;i<route.Length;i++){
                var take=cue.attackTiming;
                float seconds=take!=null && take.enabled?
                    CombatPerformance.SourceTime(take,i,cue.recover-cue.start,fps,Duration,false):Mathf.Min(Duration,i/(float)fps);
                MeasureGait(seconds,positions,out var root,out _,out _,out _);
                if(i==0)entry=root;
                route[i]=Vector3.ProjectOnPlane(basis*(root-entry),Vector3.up);
            }
            return route;
        }

        // 为源动作的承重脚保留足踝的滚动。两副骨架的大腿与小腿比例不同，
        // 即使整条腿等长，同样的转角也会让目标鞋底在承重期间滑走。
        float SupportInterval=>Mathf.Max(1f/30f,source.FrameTime);
        Vector3[,] supportCorrection;
        float[,] supportWeight;
        Vector2[] recordedClearance;
        void BuildSupport()
        {
            float step=SupportInterval;
            int count=Mathf.Min(source.FrameCount,Mathf.CeilToInt(source.Duration/step)+1);
            supportCorrection=new Vector3[2,count];supportWeight=new float[2,count];
            var positions=new Vector3[SourceJointCount];
            var feet=new Vector3[2,count];var error=new Vector3[2,count];
            var soles=new Vector3[2,count];
            var footNodes=new List<int>[] {new List<int>(),new List<int>()};
            for(int j=0;j<source.Names.Length;j++){
                for(int p=j;p>=0;p=source.Parents[p]){
                    if(p==indices[15]){footNodes[0].Add(j);break;}
                    if(p==indices[18]){footNodes[1].Add(j);break;}
                }
            }

            for(int f=0;f<count;f++){
                MeasureGait(f*step,positions,out var pelvis,out var left,out var right,out _);
                for(int side=0;side<2;side++){
                    int thigh=side==0?13:16;
                    feet[side,f]=side==0?left:right;
                    Vector3 lowest=feet[side,f];
                    foreach(int joint in footNodes[side]){
                        Vector3 point=positions[joint]*scale;
                        var tip=point+world[joint]*source.EndOffsets[joint]*scale;
                        if(point.y<lowest.y)lowest=point;
                        if(tip.y<lowest.y)lowest=tip;
                    }
                    soles[side,f]=lowest;
                    Vector3 Segment(int a,int b){
                        var turn=intoTarget*world[indices[a]]*restCorrection[a]*Quaternion.Inverse(target.joints[a].orientation);
                        return turn*(target.joints[b].position-target.joints[a].position);
                    }
                    var targetFoot=Segment(0,thigh)+Segment(thigh,thigh+1)+Segment(thigh+1,thigh+2);
                    error[side,f]=Vector3.ProjectOnPlane(intoTarget*(feet[side,f]-pelvis)-targetFoot,Vector3.up);
                }
            }
            // 地面高度取录制中持续承重的低脚中位数。脚尖可作支点，此时踝骨仍会前移。
            var standing=new List<float>();
            for(int side=0;side<2;side++){
                int thigh=side==0?13:16;
                float leg=Vector3.Distance(target.joints[thigh].position,target.joints[thigh+1].position)+
                    Vector3.Distance(target.joints[thigh+1].position,target.joints[thigh+2].position);
                int plant=0;bool holding=false;Vector3 release=Vector3.zero;
                int quiet=0;
                for(int f=1;f<count;f++){
                    var foot=feet[side,f];
                    var sole=soles[side,f];
                    quiet=(sole-soles[side,f-1]).magnitude<step*leg*.25f && sole.y<=soles[1-side,f].y+.005f?quiet+1:0;
                    if(quiet*step>=.1f)standing.Add(sole.y);
                    // 低于另一只踝或与它等高且每秒移动少于四分之一腿长，视作承重。约 0.1 秒释放到原动作。
                    bool slow=(foot-feet[side,f-1]).magnitude<step*leg*.25f && foot.y<=feet[1-side,f].y+leg*.09f;
                    supportWeight[side,f]=Mathf.MoveTowards(supportWeight[side,f-1],slow?1:0,step/.09f);
                    if(slow){
                        if(!holding){plant=f-1;release=supportCorrection[side,plant];}
                        supportCorrection[side,f]=release+error[side,f]-error[side,plant];
                    }else{
                        if(holding){plant=f-1;release=supportCorrection[side,plant];}
                        supportCorrection[side,f]=release*(1-Mathf.SmoothStep(0,1,(f-plant)*step/.1f));
                    }
                    holding=slow;
                }
            }
            if(standing.Count>0){
                standing.Sort();
                float leg=Vector3.Distance(target.joints[13].position,target.joints[14].position)+Vector3.Distance(target.joints[14].position,target.joints[15].position);
                // 平地上脚尖滚动也有高度差。持续支撑点跨过超过腿长 8% 的高度，就让原有踏面求解接管。
                if(standing[standing.Count-1]-standing[0]>leg*.08f)return;
                float floor=standing[standing.Count/2];
                recordedClearance=new Vector2[count];
                for(int f=0;f<count;f++)recordedClearance[f]=new Vector2(Mathf.Max(0,soles[0,f].y-floor),Mathf.Max(0,soles[1,f].y-floor));
            }
        }
        internal bool SupportOffsets(float seconds,float yaw,out Vector3 left,out Vector3 right,out Vector2 weight,out Vector2 clearance)
        {
            left=right=Vector3.zero;weight=clearance=Vector2.zero;
            if(!HasWalkingLegs || indices[14]<0 || indices[17]<0)return false;
            if(supportCorrection==null)BuildSupport();
            float frame=Mathf.Clamp(seconds/SupportInterval,0,supportCorrection.GetLength(1)-1);
            int a=(int)frame,b=Mathf.Min(a+1,supportCorrection.GetLength(1)-1);
            if(recordedClearance!=null)clearance=Vector2.Lerp(recordedClearance[a],recordedClearance[b],frame-a);
            Quaternion turn=target.worldToActor*intoTarget*Quaternion.AngleAxis(yaw,Vector3.up)*Quaternion.Inverse(intoTarget);
            weight=new Vector2(Mathf.Lerp(supportWeight[0,a],supportWeight[0,b],frame-a),Mathf.Lerp(supportWeight[1,a],supportWeight[1,b],frame-a));
            left=turn*Vector3.Lerp(supportCorrection[0,a],supportCorrection[0,b],frame-a);
            right=turn*Vector3.Lerp(supportCorrection[1,a],supportCorrection[1,b],frame-a);
            return recordedClearance!=null;
        }

        internal void BlendWalking(float time,float weight,Quaternion facing,float floorRise)
        {
            var restForward=Vector3.ProjectOnPlane(sourceBody*Vector3.forward,Vector3.up);
            var alignment=Quaternion.LookRotation(restForward)*Quaternion.Inverse(facing);
            Blend(time,weight,ActionRegion.FullBody,alignment,floorRise);
        }
        internal void Blend(float seconds,float weight,ActionRegion region,float sourceYawDegrees=0)
            =>Blend(seconds,weight,region,Quaternion.AngleAxis(sourceYawDegrees,Vector3.up),0);

        internal Vector3[] CaptureTravel(float start,int frames,int fps,out float sourceYawDegrees)
            =>CaptureTravel(frames,frame=>start+frame/(float)fps,out sourceYawDegrees);

        internal Vector3[] CaptureTravel(ActionCue cue,int fps,out float sourceYawDegrees)
            =>CaptureTravel(cue.length,frame=>{
                float time=(float)ActionTiming.Seconds(cue,frame,fps);
                return cue.trimSourceEnd?Mathf.Min(cue.sourceEndSeconds,time):time;
            },out sourceYawDegrees);

        Vector3[] CaptureTravel(int frames,Func<int,float> sourceTime,out float sourceYawDegrees)
        {
            var positions=new Vector3[source.Names.Length];
            sourceYawDegrees=EntryHeading(sourceTime(0));
            var toLocal=Quaternion.Inverse(entryFacing);
            var travel=new Vector3[frames];
            for(int frame=1;frame<frames;frame++){
                MeasureGait(sourceTime(frame),positions,out var root,out _,out _,out _);
                // 地表高度仍由走位轨决定，竖直起伏已经写入重定向后的骨盆。
                travel[frame]=toLocal*Vector3.ProjectOnPlane(root-entryRoot,Vector3.up);
            }
            return travel;
        }
        internal Vector3 SampleWalkingPose(float seconds,Quaternion facing,Vector3 pelvisInSimulation,Quaternion[] pose)
        {
            var forward=Vector3.ProjectOnPlane(sourceBody*Vector3.forward,Vector3.up);
            SampleGoals(seconds,Quaternion.LookRotation(forward)*Quaternion.Inverse(facing));
            for(int i=0;i<Roles.Length;i++)pose[i]=indices[i]<0?target.RestRotation(i):LocalGoal(i);
            return target.joints[0].local+target.pelvisRightLocal*pelvisInSimulation.x+
                target.pelvisUpLocal*(pelvisInSimulation.y-target.PelvisRestHeight)+target.pelvisForwardLocal*pelvisInSimulation.z;
        }

        void SampleGoals(float seconds,Quaternion heading)
        {
            source.Sample(seconds,local,translations);BuildWorld();
            for(int i=0;i<Roles.Length;i++)if(indices[i]>=0)
                goal[i]=intoTarget*heading*world[indices[i]]*restCorrection[i];
        }

        Quaternion LocalGoal(int role)
        {
            int parent=targetAncestor[role];
            Quaternion parentGoal=parent<0?parentRest[role]:goal[parent]*Quaternion.Inverse(target.joints[parent].orientation)*parentRest[role];
            return Quaternion.Inverse(parentGoal)*goal[role];
        }

        void Blend(float seconds,float weight,ActionRegion region,Quaternion heading,float floorRise)
        {
            SampleGoals(seconds,heading);
            for(int i=0;i<Roles.Length;i++){
                if(indices[i]<0 || !target.Affects(region,i))continue;
                target.result[i]=Quaternion.Slerp(target.result[i],LocalGoal(i),weight);target.affected[i]=true;
            }
            if((region==ActionRegion.FullBody || region==ActionRegion.RootAndLegs) && indices[0]>=0){
                float rise=(HipHeight()-initialHeight)*scale-floorRise;
                target.resultHips=Vector3.Lerp(target.resultHips,target.joints[0].local+target.pelvisUpLocal*rise,weight);
            }
        }
    }
}
