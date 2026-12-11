using System;
using System.Collections.Generic;
using UnityEngine;

/* 从当前动作的双脚姿势，求它们在真实地形网格上的高度和坡向。双腿共用一次骨盆调整。 */
internal sealed class ActorTerrainFeet
{
    readonly Transform pelvis,actor;
    readonly Leg[] legs;
    Vector3 originalPelvis;
    bool movedPelvis,savedLegRotations;
    readonly Quaternion[] savedThigh=new Quaternion[2],savedKnee=new Quaternion[2],savedAnkle=new Quaternion[2];
    int lastAntiSkateFrame=-999;
    readonly Vector3[] pinWorldXZ=new Vector3[2],prevLocalAnkle=new Vector3[2];
    readonly float[] pinWeight=new float[2],skateDelta=new float[2];
    readonly bool[] plantedState=new bool[2],fullLockState=new bool[2];
    readonly int[] swingFrames=new int[2];

    internal Vector2 PinWeights=>new Vector2(fullLockState[0]?1f:pinWeight[0]*.8f,fullLockState[1]?1f:pinWeight[1]*.8f);
    internal Vector2 LastStanceSkate=>new Vector2(skateDelta[0],skateDelta[1]);
    internal Vector3 LeftAnkleWorld=>legs!=null?legs[0].ankle.position:actor.position;
    internal Vector3 RightAnkleWorld=>legs!=null?legs[1].ankle.position:actor.position;

    // 只保存足部主导的顶点。脚趾能独立转动，鞋尖的位置须按实际蒙皮权重计算。
    sealed class ShoeSurface
    {
        readonly Vector3[] points;
        readonly BoneWeight[] weights;
        readonly Transform[] bones;
        readonly Matrix4x4[] bind;
        readonly int[] used;
        readonly Vector4[] heights;
        readonly Matrix4x4[] toWorld;
        const int PatchSize=64; // 每组最多 64 个蒙皮点，组大小只影响剔除开销。
        readonly KeyValuePair<int,Bounds>[][] patches;

        internal ShoeSurface(Vector3[] vertices,BoneWeight[] source,List<int> indices,Transform[] bones,Matrix4x4[] bind)
        {
            this.bones=bones;this.bind=bind;
            // UV 缝两侧可能重复同一蒙皮点。权重也相同才能复用它到地表的距离。
            var shared=new HashSet<(Vector3,BoneWeight)>();
            indices=indices.FindAll(index=>shared.Add((vertices[index],source[index])));
            indices.Sort((a,b)=>{
                int order=source[a].boneIndex0.CompareTo(source[b].boneIndex0);
                return order!=0?order:vertices[a].y.CompareTo(vertices[b].y);
            });
            points=new Vector3[indices.Count];weights=new BoneWeight[indices.Count];
            var usedBones=new HashSet<int>();
            for(int i=0;i<indices.Count;i++){
                var w=source[indices[i]];points[i]=vertices[indices[i]];weights[i]=w;
                usedBones.Add(w.boneIndex0);
                if(w.weight1>0)usedBones.Add(w.boneIndex1);
                if(w.weight2>0)usedBones.Add(w.boneIndex2);
                if(w.weight3>0)usedBones.Add(w.boneIndex3);
            }
            used=new int[usedBones.Count];usedBones.CopyTo(used);
            heights=new Vector4[bones.Length];
            toWorld=new Matrix4x4[bones.Length];
            patches=new KeyValuePair<int,Bounds>[(points.Length+PatchSize-1)/PatchSize][];
            for(int j=0;j<patches.Length;j++){
                var boxes=new Dictionary<int,Bounds>();
                for(int i=j*PatchSize;i<Mathf.Min((j+1)*PatchSize,points.Length);i++){
                    var p=points[i];var w=weights[i];
                    void Include(int bone){
                        if(boxes.TryGetValue(bone,out var box))box.Encapsulate(p);
                        else box=new Bounds(p,Vector3.zero);
                        boxes[bone]=box;
                    }
                    Include(w.boneIndex0);
                    if(w.weight1>0)Include(w.boneIndex1);
                    if(w.weight2>0)Include(w.boneIndex2);
                    if(w.weight3>0)Include(w.boneIndex3);
                }
                patches[j]=new List<KeyValuePair<int,Bounds>>(boxes).ToArray();
            }
        }

        internal float Clearance(Vector3 surface,Vector3 normal,float limit)
        {
            // 投影一次骨骼矩阵，顶点只需求足底到踏面的垂直净距。
            var plane=new Vector4(normal.x,normal.y,normal.z,-Vector3.Dot(normal,surface))/normal.y;
            foreach(int i in used)heights[i]=(bones[i].localToWorldMatrix*bind[i]).transpose*plane;
            float lowest=float.PositiveInfinity;
            for(int i=0;i<points.Length;i++){
                var v=points[i];var p=new Vector4(v.x,v.y,v.z,1);var w=weights[i];
                float y=Vector4.Dot(p,heights[w.boneIndex0])*w.weight0;
                if(w.weight1>0)y+=Vector4.Dot(p,heights[w.boneIndex1])*w.weight1;
                if(w.weight2>0)y+=Vector4.Dot(p,heights[w.boneIndex2])*w.weight2;
                if(w.weight3>0)y+=Vector4.Dot(p,heights[w.boneIndex3])*w.weight3;
                lowest=Mathf.Min(lowest,y);
                if(lowest<=limit)break;
            }
            return lowest;
        }

        bool CouldLower(int patch,StageTerrainGrid terrain,float gap)
        {
            float lowY=float.PositiveInfinity,x0=lowY,z0=lowY,x1=-lowY,z1=-lowY;
            // 蒙皮点是各骨骼所变换位置的加权平均。只会排除整体高于当前最低点的分块。
            foreach(var part in patches[patch]){
                var m=toWorld[part.Key];var e=part.Value.extents;
                var c=m.MultiplyPoint3x4(part.Value.center);
                lowY=Mathf.Min(lowY,c.y-Mathf.Abs(m.m10)*e.x-Mathf.Abs(m.m11)*e.y-Mathf.Abs(m.m12)*e.z);
                if(terrain==null)continue;
                float dx=Mathf.Abs(m.m00)*e.x+Mathf.Abs(m.m01)*e.y+Mathf.Abs(m.m02)*e.z;
                float dz=Mathf.Abs(m.m20)*e.x+Mathf.Abs(m.m21)*e.y+Mathf.Abs(m.m22)*e.z;
                x0=Mathf.Min(x0,c.x-dx);x1=Mathf.Max(x1,c.x+dx);
                z0=Mathf.Min(z0,c.z-dz);z1=Mathf.Max(z1,c.z+dz);
            }
            float high=terrain!=null?terrain.HighestVertex(x0,z0,x1,z1):0;
            return lowY-high<=gap+.00001f;
        }

        internal float GroundClearance(StageWalkGround grid,float gap,Vector3 offset=default)
        {
            foreach(int i in used)toWorld[i]=bones[i].localToWorldMatrix*bind[i];
            var terrain=grid.HeightField;
            for(int j=0;j<patches.Length;j++){
                if(offset==Vector3.zero && !grid.HasModules && !CouldLower(j,terrain,gap))continue;
                int end=Mathf.Min((j+1)*PatchSize,points.Length);
                for(int i=j*PatchSize;i<end;i++){
                    var p=points[i];var w=weights[i];
                    Vector3 v=toWorld[w.boneIndex0].MultiplyPoint3x4(p)*w.weight0;
                    if(w.weight1>0)v+=toWorld[w.boneIndex1].MultiplyPoint3x4(p)*w.weight1;
                    if(w.weight2>0)v+=toWorld[w.boneIndex2].MultiplyPoint3x4(p)*w.weight2;
                    if(w.weight3>0)v+=toWorld[w.boneIndex3].MultiplyPoint3x4(p)*w.weight3;
                    v+=offset;
                    if(grid.Sample(v.x,v.z,out float y,out _))gap=Mathf.Min(gap,v.y-y);
                }
            }
            return gap;
        }
    }

    sealed class Leg
    {
        internal readonly Transform thigh,knee,ankle;
        internal readonly Vector3 sole;
        internal readonly List<Vector3> shoeSole=new List<Vector3>();
        readonly List<ShoeSurface> surfaces=new List<ShoeSurface>();
        Vector3 surfacePoint,surfaceNormal;
        internal readonly float length;
        internal float shoeRadius;
        internal Vector3 goal,pole;
        internal Quaternion rotation;
        internal bool changed,sampled;
        internal float sourceClearance,soleGap;

        internal Leg(Transform actor,Transform thigh,Transform knee,Transform ankle){
            this.thigh=thigh;this.knee=knee;this.ankle=ankle;
            length=Vector3.Distance(thigh.position,knee.position)+Vector3.Distance(knee.position,ankle.position);
            // 根节点平面是素材的落脚基准。把踝下参考点存为踝局部坐标，抬脚时跟随原动作。
            var point=ankle.position;point.y=actor.position.y;sole=ankle.InverseTransformPoint(point);
        }
        internal void MeasureShoe(GameObject model,Transform actor)
        {
            // 只取该脚及脚趾主导的网格。九个方向的支撑点保留靴跟、鞋尖与内外缘；
            // 此后每帧从这些局部点找最低处，脚掌滚动时接点可沿鞋底移动。
            var directions=new Vector3[9];var nearest=new float[9];var local=new Vector3[9];
            for(int i=0;i<9;i++){
                directions[i]=actor.up+actor.right*((i%3-1)*.55f)+actor.forward*((i/3-1)*.55f);
                nearest[i]=float.PositiveInfinity;
            }
            foreach(var skin in model.GetComponentsInChildren<SkinnedMeshRenderer>(true)){
                var mesh=skin.sharedMesh;if(!skin.enabled || !mesh || !mesh.isReadable)continue;
                var bones=skin.bones;var footBones=new bool[bones.Length];bool usesFoot=false;
                for(int i=0;i<bones.Length;i++)if(bones[i] && (bones[i]==ankle || bones[i].IsChildOf(ankle))){footBones[i]=true;usesFoot=true;}
                if(!usesFoot)continue;
                var weights=mesh.boneWeights;var points=mesh.vertices;var bind=mesh.bindposes;var indices=new List<int>();
                for(int j=0;j<weights.Length;j++){
                    var w=weights[j];
                    float footWeight=(footBones[w.boneIndex0]?w.weight0:0)+(footBones[w.boneIndex1]?w.weight1:0)
                        +(footBones[w.boneIndex2]?w.weight2:0)+(footBones[w.boneIndex3]?w.weight3:0);
                    if(footWeight>=.5f || (w.weight0>=.45f && footBones[w.boneIndex0]))indices.Add(j);
                    if(w.weight0<.45f || !footBones[w.boneIndex0])continue;
                    var v=bones[w.boneIndex0].TransformPoint(bind[w.boneIndex0].MultiplyPoint3x4(points[j]));
                    for(int k=0;k<9;k++){
                        float distance=Vector3.Dot(v-ankle.position,directions[k]);
                        if(distance<nearest[k]){nearest[k]=distance;local[k]=ankle.InverseTransformPoint(v);}
                    }
                }
                if(indices.Count>0)surfaces.Add(new ShoeSurface(points,weights,indices,bones,bind));
            }
            for(int k=0;k<9;k++)if(!float.IsInfinity(nearest[k]) && !shoeSole.Contains(local[k]))shoeSole.Add(local[k]);
            foreach(var p in shoeSole)shoeRadius=Mathf.Max(shoeRadius,ankle.TransformVector(p).magnitude);
        }
        internal float ShoeGap(StageWalkGround grid,Vector3 offset,float gap)
        {
            if(surfaces.Count>0){foreach(var surface in surfaces)gap=surface.GroundClearance(grid,gap,offset);return gap;}
            var foot=ankle.TransformPoint(sole)+offset;
            return grid.Sample(foot.x,foot.z,out float height,out _)?Mathf.Min(gap,foot.y-height):gap;
        }
        internal float FitShoe(float weight,float clearance)
        {
            if(!sampled || weight<=0 || shoeSole.Count==0)return 0;
            float gap=float.PositiveInfinity;
            var turn=rotation*Quaternion.Inverse(ankle.rotation);
            foreach(var local in shoeSole){
                var point=goal+turn*(ankle.TransformPoint(local)-ankle.position);
                gap=Mathf.Min(gap,Vector3.Dot(point-surfacePoint,surfaceNormal)/surfaceNormal.y);
            }
            return weight*Mathf.Clamp(clearance-gap,-length*.25f,length*.25f);
        }
        internal float AvailableDrop(float target)
        {
            if(!sampled || surfaces.Count==0)return 0;
            float gap=float.PositiveInfinity;
            foreach(var surface in surfaces){
                gap=Mathf.Min(gap,surface.Clearance(surfacePoint,surfaceNormal,target));
                if(gap<=target)return 0;
            }
            return gap-target;
        }

        internal void LiftShoe(StageWalkGround grid,float floor,float weight,float swing,Transform actor)
        {
            if(!sampled || surfaces.Count==0 || weight<=0)return;
            // 摆动靴在离目标净距 8% 腿长时开始过渡。恰到目标时最多多抬 2% 腿长，支撑脚归零。
            float margin=length*.08f*swing;
            float gap=floor+margin;
            foreach(var surface in surfaces)gap=surface.GroundClearance(grid,gap);
            if(gap>=floor+margin)return;
            float lift=floor-gap;
            if(lift<margin)lift=(lift+margin)*(lift+margin)/(4*margin);

            // 摆动脚也可能在重定向后穿入踏面。只屈这一条腿，保留骨盆、支撑脚和脚掌的滚动。
            Capture(actor);
            goal.y+=lift*weight;
            Solve(actor.forward);
        }

        internal void Capture(Transform actor){
            goal=ankle.position;rotation=ankle.rotation;
            var ray=(ankle.position-thigh.position).normalized;
            pole=Vector3.ProjectOnPlane(knee.position-thigh.position,ray);
            if(pole.sqrMagnitude<length*length*.000016f)pole=actor.forward;
        }
        internal void Plan(StageWalkGround grid,float ground,Transform actor,bool rootOnModule,Vector3 stride){
            Capture(actor);changed=false;sampled=false;

            var point=ankle.TransformPoint(sole);
            if(!grid.Support(point.x,point.z,length*.035f,out float y,out var faceNormal))return;
            float actualSurface=y;sampled=true;sourceClearance=point.y-actor.position.y;soleGap=point.y-y;
            // 在一只脚的支撑范围取四个高度，避免踩到三角面边界时踝关节突然改变方向。
            float r=length*.075f;
            Vector3 normal=faceNormal==Vector3.zero?Vector3.up:faceNormal;
            // 在独立的阶面上取面法线，不让鞋底朝相邻台阶的立面倾斜。
            if(faceNormal==Vector3.zero && grid.TerrainSample(point.x+r,point.z,out float east) && grid.TerrainSample(point.x-r,point.z,out float west) &&
               grid.TerrainSample(point.x,point.z+r,out float north) && grid.TerrainSample(point.x,point.z-r,out float south))
                normal=new Vector3(west-east,2*r,south-north).normalized;
            surfacePoint=new Vector3(point.x,actualSurface,point.z);surfaceNormal=normal;
            if(stride.sqrMagnitude>.00001f){
                // 上台阶前先收起摆动腿，下台阶后再送到低面。采样窗口沿实际走位，横走也会预先抬脚。
                float ahead=y,behind=y;
                bool hasStep=faceNormal!=Vector3.zero;
                for(int i=1;i<=4;i++){
                    var offset=stride*(i*.25f);
                    float Floor(Vector3 p){
                        if(!grid.Support(p.x,p.z,length*.035f,out float height,out var n))return y;
                        hasStep|=n!=Vector3.zero;return height;
                    }
                    ahead+=Floor(point+offset);behind+=Floor(point-offset);
                }
                if(hasStep)y=Mathf.Max(y,Mathf.Max(ahead,behind)/5);
            }
            float delta=y-ground;
            if(Mathf.Abs(delta)<.00001f && normal.y>.999999f)return;
            // 离地时逐渐减弱坡向修正，仍保留源步态的抬脚幅度和脚掌滚动。
            float clearance=point.y-actor.position.y;
            float stance=1-Mathf.SmoothStep(0,1,Mathf.InverseLerp(length*.04f,length*.22f,clearance));
            // 离开踏面后恢复原动作的抬脚弧。只在脚底即将入面时抬高，避免腾空脚跨过阶边时突然加上整级高度。
            if(rootOnModule || faceNormal!=Vector3.zero)delta=Mathf.Lerp(Mathf.Max(0,y-point.y),delta,stance);
            var tilt=Quaternion.Slerp(Quaternion.identity,Quaternion.FromToRotation(Vector3.up,normal),stance);
            goal=point+Vector3.up*delta-tilt*(point-ankle.position);
            rotation=tilt*ankle.rotation;changed=true;soleGap=point.y+delta-actualSurface;
        }
        internal float NeededDrop(){
            var delta=goal-thigh.position;
            float reach=Vector3.Distance(thigh.position,knee.position)+Vector3.Distance(knee.position,ankle.position);
            float horizontal=delta.x*delta.x+delta.z*delta.z;
            return Mathf.Max(0,-delta.y-Mathf.Sqrt(Mathf.Max(0,reach*reach-horizontal)));
        }
        internal void Solve(Vector3 forwardAxis){
            var hip=thigh.position;var delta=goal-hip;
            float a=Vector3.Distance(hip,knee.position),b=Vector3.Distance(knee.position,ankle.position);
            if(a<=.00001f || b<=.00001f || delta.sqrMagnitude<1e-10f)return;
            var direction=delta.normalized;
            float d=Mathf.Clamp(delta.magnitude,Mathf.Abs(a-b)+.00001f,a+b-.00001f);
            var bend=Vector3.ProjectOnPlane(pole,direction);
            if(bend.sqrMagnitude<1e-10f)bend=Vector3.ProjectOnPlane(forwardAxis,direction);
            float along=(a*a+d*d-b*b)/(2*d);
            var targetKnee=hip+direction*along+bend.normalized*Mathf.Sqrt(Mathf.Max(0,a*a-along*along));
            thigh.rotation=Quaternion.FromToRotation(knee.position-hip,targetKnee-hip)*thigh.rotation;
            knee.rotation=Quaternion.FromToRotation(ankle.position-knee.position,goal-knee.position)*knee.rotation;
            ankle.rotation=rotation;
        }
    }

    internal ActorTerrainFeet(Transform actor,ActorPoseRig rig,GameObject model){
        this.actor=actor;pelvis=rig.Bone("Pelvis");
        if(!pelvis)return;
        var mapped=new Leg[2];
        for(int i=0;i<mapped.Length;i++){
            string side=i==0?"Left":"Right";
            var thigh=rig.Bone(side+"Thigh");var knee=rig.Bone(side+"Shin");var ankle=rig.Bone(side+"Foot");
            if(!thigh || !knee || !ankle || !thigh.IsChildOf(pelvis) || !knee.IsChildOf(thigh) || !ankle.IsChildOf(knee))return;
            mapped[i]=new Leg(actor,thigh,knee,ankle);
        }
        legs=mapped;foreach(var leg in legs)leg.MeasureShoe(model,actor);
    }
    internal bool Available=>legs!=null;
    internal float FootSupportRadius=>legs==null?.035f:Mathf.Min(legs[0].length,legs[1].length)*.035f;

    struct WalkFoot
    {
        internal Vector3 ankle,sole,target;
        internal float gap;
        internal bool contact;
    }

    // 求解一次完整的旅行和收步。踏面属于一个支撑区间，不随鞋尖在相邻台阶之间逐帧重选。
    internal void FitRecording(CastActor role,ActorMotionRetarget retarget,SolvedWalk walk,Func<int,StageWalkGround> sceneGround)
    {
        if(legs==null || role.keepSourceFeet || !role.terrainFollow)return;
        int travel=walk.samples.Length,total=travel+(walk.recovery?.Length??0);
        var frames=new WalkFoot[2][] {new WalkFoot[total],new WalkFoot[total]};
        var ground=new StageWalkGround[total];
        var oldPosition=actor.position;var oldRotation=actor.rotation;var oldScale=actor.localScale;
        var original=new Quaternion[ActorMotionRetarget.Roles.Length];
        var hips=retarget.Bone(0);var oldPelvis=hips.localPosition;
        for(int j=0;j<original.Length;j++)if(retarget.Bone(j)!=null)original[j]=retarget.Bone(j).localRotation;
        ref SolvedWalkSample Sample(int i){if(i<travel)return ref walk.samples[i];return ref walk.recovery[i-travel];}
        void Pose(int i)
        {
            var sample=Sample(i);
            var world=sample.root;
            world.y+=ground[i].RootHeight(role,walk.fps,world,FootSupportRadius,out _);
            actor.localScale=Vector3.one*role.Scale;
            actor.SetPositionAndRotation(world,Quaternion.Euler(0,sample.yaw,0));
            hips.localPosition=sample.pelvis;
            for(int j=0;j<sample.rotations.Length;j++)if((sample.jointMask&(1<<j))!=0)retarget.Bone(j).localRotation=sample.rotations[j];
        }
        try{
            for(int i=0;i<total;i++){
                ground[i]=sceneGround(walk.start+i);Pose(i);
                for(int s=0;s<2;s++){
                    var leg=legs[s];var foot=leg.ankle.TransformPoint(leg.sole);
                    float gap=leg.ShoeGap(ground[i],Vector3.zero,float.PositiveInfinity);
                    var sample=Sample(i);
                    frames[s][i]=new WalkFoot{ankle=leg.ankle.position,sole=foot,target=leg.ankle.position,
                        gap=gap,contact=s==0?sample.leftContact:sample.rightContact};
                }
            }
            for(int s=0;s<2;s++){
                var foot=frames[s];var leg=legs[s];
                var contacts=new List<(int start,int end)>();
                for(int start=0;start<total;){
                    if(!foot[start].contact){start++;continue;}
                    int end=start;
                    while(end+1<total && foot[end+1].contact)end++;
                    var center=Vector3.zero;
                    for(int i=start;i<=end;i++)center+=foot[i].sole;
                    center/=end-start+1;
                    int best=start;float cost=float.PositiveInfinity;
                    for(int i=start;i<=end;i++){
                        var f=foot[i];var delta=f.sole-center;delta.y=0f;
                        float v=delta.sqrMagnitude+f.gap*f.gap;
                        if(v<cost){cost=v;best=i;}
                    }
                    var point=foot[best].sole;
                    for(int i=start;i<=end;i++){
                        ref var f=ref foot[i];Pose(i);
                        var horizontal=new Vector3(point.x-f.sole.x,0f,point.z-f.sole.z);
                        float gap=leg.ShoeGap(ground[i],horizontal,float.PositiveInfinity);
                        if(!float.IsInfinity(gap))f.target=f.ankle+horizontal-Vector3.up*gap;
                    }
                    contacts.Add((start,end));start=end+1;
                }
                for(int k=0;k<=contacts.Count;k++){
                    int left=k==0?-1:contacts[k-1].end,right=k==contacts.Count?total:contacts[k].start;
                    if(right<=left+1)continue;
                    var a=left<0?Vector3.zero:foot[left].target-foot[left].ankle;
                    var b=right>=total?Vector3.zero:foot[right].target-foot[right].ankle;
                    var lift=new float[right-left-1];
                    for(int i=left+1;i<right;i++){
                        ref var f=ref foot[i];float t=Mathf.SmoothStep(0f,1f,(i-left)/(float)(right-left));
                        var offset=Vector3.Lerp(a,b,t);f.target=f.ankle+offset;
                        Pose(i);
                        lift[i-left-1]=Mathf.Max(0f,-leg.ShoeGap(ground[i],offset,0f));
                    }
                    // 用整段摆脚的净空约束生成上包络，在撞上阶鼻前起脚；不在播放帧临时把脚弹上去。
                    var curve=new List<int>{-1};
                    float Height(int x)=>x<0||x==lift.Length?0f:lift[x];
                    for(int i=0;i<=lift.Length;i++){
                        while(curve.Count>=2){
                            int q=curve[curve.Count-1],p=curve[curve.Count-2];
                            if((Height(q)-Height(p))*(i-q)>(Height(i)-Height(q))*(q-p))break;
                            curve.RemoveAt(curve.Count-1);
                        }
                        curve.Add(i);
                    }
                    for(int i=1;i<curve.Count;i++){
                        int p=curve[i-1],q=curve[i];
                        for(int x=p+1;x<=q && x<lift.Length;x++)
                            foot[left+1+x].target.y+=Mathf.Lerp(Height(p),Height(q),(x-p)/(float)(q-p));
                    }
                }
            }
            for(int i=0;i<total;i++){
                Pose(i);
                for(int s=0;s<2;s++){
                    var leg=legs[s];leg.Capture(actor);leg.goal=frames[s][i].target;
                }
                // 用原始膝弯和脚掌方向解腿；必要的髋高只做几何可达性修正，而不是重新选支撑脚。
                float drop=Mathf.Max(legs[0].NeededDrop(),legs[1].NeededDrop());
                hips.position-=Vector3.up*drop;
                foreach(var leg in legs)leg.Solve(actor.forward);
                ref var sample=ref Sample(i);
                sample.pelvis=hips.localPosition;
                for(int j=13;j<sample.rotations.Length;j++)if((sample.jointMask&(1<<j))!=0)sample.rotations[j]=retarget.Bone(j).localRotation;
                sample.fittedFeet=true;
            }
        }finally{
            actor.localScale=oldScale;actor.SetPositionAndRotation(oldPosition,oldRotation);hips.localPosition=oldPelvis;
            for(int j=0;j<original.Length;j++)if(retarget.Bone(j)!=null)retarget.Bone(j).localRotation=original[j];
        }
    }

    internal void Restore(){
        if(savedLegRotations && legs!=null){
            for(int i=0;i<2;i++){
                legs[i].thigh.localRotation=savedThigh[i];
                legs[i].knee.localRotation=savedKnee[i];
                legs[i].ankle.localRotation=savedAnkle[i];
            }
            savedLegRotations=false;
        }
        if(!movedPelvis)return;
        pelvis.localPosition=originalPelvis;movedPelvis=false;
    }
    void SaveLegRotations(){
        if(savedLegRotations || legs==null)return;
        for(int i=0;i<2;i++){
            savedThigh[i]=legs[i].thigh.localRotation;
            savedKnee[i]=legs[i].knee.localRotation;
            savedAnkle[i]=legs[i].ankle.localRotation;
        }
        savedLegRotations=true;
    }
    internal void AlignWalkingSupport(float weight,bool planted)
    {
        if(legs==null || weight<=0)return;
        // 重定向后腿长和鞋底厚度不同。用两只目标脚的实际落脚基准补上髋高差，腾空阶段只修入地。
        float sole=Mathf.Min(legs[0].ankle.TransformPoint(legs[0].sole).y,legs[1].ankle.TransformPoint(legs[1].sole).y);
        float delta=actor.position.y-sole;
        if(!planted && delta<0)return;
        float limit=.25f*Mathf.Min(legs[0].length,legs[1].length);
        MovePelvis(Vector3.up*(Mathf.Clamp(delta,-limit,limit)*weight));
    }
    void MovePelvis(Vector3 offset)
    {
        if(!movedPelvis){originalPelvis=pelvis.localPosition;movedPelvis=true;}
        pelvis.position+=offset;
    }
    // 搭档拉住或推开时，保留这一帧原动作的两个踝点。沿受力方向量支撑范围，避免换脚时突然换到另一条腿上。
    internal void LeanOnFeet(Vector3 direction,float weight)
    {
        if(legs==null)return;
        var left=legs[0];var right=legs[1];
        left.Capture(actor);right.Capture(actor);
        float length=Mathf.Min(left.length,right.length);
        float stance=Mathf.Max(Vector3.Dot(left.goal-pelvis.position,direction),
                               Vector3.Dot(right.goal-pelvis.position,direction));
        // 踝点前留出约半个脚掌的支撑余量，满幅时骨盆最多移十分之一腿长。
        float travel=Mathf.Clamp(stance+.12f*length,0,.10f*length);
        MovePelvis((direction*travel-Vector3.up*(length*.022f))*weight);
        float drop=Mathf.Max(left.NeededDrop(),right.NeededDrop());
        if(drop>0)MovePelvis(Vector3.down*drop);
        left.Solve(actor.forward);right.Solve(actor.forward);
    }

    // 重心移向承重脚，另一只脚按需要迈半步。目标从本帧的源动作取，拖回任意帧都能重算。
    internal void TransferSupport(Vector3 direction,bool rightHand,float load,float advance,float stepPhase,StageWalkGround ground)
    {
        if(legs==null)return;
        foreach(var leg in legs)leg.Capture(actor);
        var left=legs[0];var right=legs[1];
        float ahead=Vector3.Dot(right.goal-left.goal,direction);
        var front=(Mathf.Abs(ahead)<.08f*Mathf.Min(left.length,right.length)?rightHand:ahead>0)?right:left;
        // 一步最多跨六成腿长，超过这次补步的目标仍交给交接距离检查。
        float stride=Mathf.Min(advance,front.length*.60f);
        var step=direction*(stride*stepPhase);
        Vector3 sole=front.ankle.TransformPoint(front.sole);
        if(ground.Active && ground.Support(sole.x,sole.z,FootSupportRadius,out float startY,out _) &&
                ground.Support(sole.x+step.x,sole.z+step.z,FootSupportRadius,out float endY,out _))step.y=endY-startY;
        // 正弦弧在迈出和收回时均抬脚，落定后脚底保持贴地。
        front.goal+=step+Vector3.up*(Mathf.Sin(Mathf.PI*stepPhase)*stride*.18f);

        var supportPoint=front.goal;
        if(stride>0){
            // 前脚腾空时由留在地面的脚承重。落到新接点后，骨盆才继续跟过去。
            var planted=front==left?right:left;
            supportPoint=Vector3.Lerp(planted.goal,front.goal,Mathf.SmoothStep(0,1,Mathf.InverseLerp(.52f,1,stepPhase)));
        }
        var support=Vector3.ProjectOnPlane(supportPoint-pelvis.position,Vector3.up);
        float length=Mathf.Min(left.length,right.length);
        var shift=Vector3.ClampMagnitude(support,length*.12f)*load+direction*(length*.045f*load+stride*stepPhase*.55f);
        MovePelvis(shift-Vector3.up*(length*.025f*load));
        float drop=Mathf.Max(left.NeededDrop(),right.NeededDrop());
        if(drop>0)MovePelvis(Vector3.down*(drop+.0001f));
        left.Solve(actor.forward);right.Solve(actor.forward);
    }
    internal void Apply(StageWalkGround grid,float ground,bool rootOnModule,Vector3 stride,Vector3 leftOffset,Vector3 rightOffset,
        Vector2 footWeight,float captureWeight,Vector2 clearance,float recordedWeight=0f){
        if(legs!=null && grid.HasModules && recordedWeight>0)SaveLegRotations();
        if(legs==null || (!grid.Active && leftOffset==Vector3.zero && rightOffset==Vector3.zero && footWeight==Vector2.zero && captureWeight<=0))return;
        float drop=0;
        for(int i=0;i<legs.Length;i++){
            var leg=legs[i];leg.Plan(grid,ground,actor,rootOnModule,stride);
            var offset=actor.rotation*(i==0?leftOffset:rightOffset);
            if(leg.sampled && offset.sqrMagnitude>1e-10f){leg.goal+=offset;leg.changed=true;}
        }
        if(grid.HasModules && stride.sqrMagnitude>.00001f && legs[0].sampled && legs[1].sampled){
            // 窄阶可能同时进入两脚的前视范围。留下离真实踏面较近的脚承重，源动作原有的腾空量仍可保留。
            float sourceGap=Mathf.Max(0,Mathf.Min(legs[0].sourceClearance,legs[1].sourceClearance));
            var support=legs[0].soleGap<=legs[1].soleGap?legs[0]:legs[1];
            float correction=support.soleGap-sourceGap;
            if(correction>.0001f){support.goal-=Vector3.up*correction;support.changed=true;}
        }
        float authorY=captureWeight>0?actor.position.y-ground:0;
        float l=legs[0].FitShoe(footWeight.x,authorY),r=legs[1].FitShoe(footWeight.y,authorY);
        if(footWeight.sqrMagnitude>0){
            // 承重鞋决定髋高。腾空脚随髋一起升降，保留原片的抬脚弧和屈膝量。
            float sum=footWeight.x+footWeight.y;
            float shift=(l*footWeight.x+r*footWeight.y)/sum;
            MovePelvis(Vector3.up*shift);
            legs[0].goal.y+=l+shift*(1-footWeight.x);legs[1].goal.y+=r+shift*(1-footWeight.y);
            legs[0].changed=legs[1].changed=true;
        }
        foreach(var leg in legs)if(leg.changed)drop=Mathf.Max(drop,leg.NeededDrop());
        if(drop>0){
            // 下沉上限取短腿长度的四分之一。更大的高差需要改变步态或路径。
            MovePelvis(Vector3.down*Mathf.Min(drop,.25f*Mathf.Min(legs[0].length,legs[1].length)));
        }
        if(legs[0].changed || legs[1].changed || movedPelvis)SaveLegRotations();
        foreach(var leg in legs)if(leg.changed || movedPelvis)leg.Solve(actor.forward);

        // 原脚锁、地形与腿部 IK 先完成。双靴都高过录制时较低的脚，才整体下移剩余净距。
        float supplement=captureWeight*(1-Mathf.Max(footWeight.x,footWeight.y));
        if(supplement>0){
            float target=Mathf.Min(clearance.x,clearance.y)/captureWeight+authorY;
            float extra=legs[0].AvailableDrop(target);
            if(extra>0)extra=Mathf.Min(extra,legs[1].AvailableDrop(target));
            if(extra>0)MovePelvis(Vector3.down*(Mathf.Min(extra,.25f*Mathf.Min(legs[0].length,legs[1].length))*supplement));
        }
        if(captureWeight>0){
            // 连续地形保留源片摆腿净距；模块化踏面上的录制姿态另测可见鞋底是否入面。
            float continuous=grid.ContinuousWeight(legs[0].ankle.position,legs[1].ankle.position,stride,
                Mathf.Max(legs[0].shoeRadius,legs[1].shoeRadius),Mathf.Min(legs[0].length,legs[1].length));
            for(int i=0;i<legs.Length;i++){
                float swing=footWeight.sqrMagnitude>0?1-footWeight[i]:0;
                legs[i].LiftShoe(grid,authorY+clearance[i]*swing/captureWeight,captureWeight*continuous,swing,actor);
            }
        }
        if(grid.HasModules && recordedWeight>0){
            foreach(var leg in legs)leg.LiftShoe(grid,0f,recordedWeight,0f,actor);
        }
    }

    internal void ClearAntiSkate()
    {
        lastAntiSkateFrame=-999;
        for(int i=0;i<2;i++){
            pinWeight[i]=0f;skateDelta[i]=0f;
            plantedState[i]=false;fullLockState[i]=false;swingFrames[i]=0;
        }
    }

    /// <summary>
    /// 全角色通用世界空间支撑脚防滑步求解器（平地与地形均生效）。
    /// 在支撑相（Stance）将承重脚水平锚定在触地世界坐标，迈步摆动相（Swing）平滑释放，消除走位与步频差异引起的滑步。
    /// </summary>
    internal void ApplyAntiSkate(int frame,int fps,StageWalkGround grid,float groundY,float speed,
        bool leftContactHint,bool rightContactHint,float manualLegWeight=0f)
    {
        if(legs==null || manualLegWeight>=.99f)return;
        SaveLegRotations();
        legs[0].Capture(actor);
        legs[1].Capture(actor);

        float dt=1f/Mathf.Max(1,fps);
        bool sequential=frame==lastAntiSkateFrame+1;
        lastAntiSkateFrame=frame;

        float[] soleHeights=new float[2];
        float[] floorHeights=new float[2];
        Vector3[] animAnkles=new Vector3[2];
        Vector3[] localAnkles=new Vector3[2];
        Vector3[] localVels=new Vector3[2];

        for(int i=0;i<2;i++){
            var leg=legs[i];
            animAnkles[i]=leg.ankle.position;
            localAnkles[i]=actor.InverseTransformPoint(animAnkles[i]);
            float fy=groundY;
            if(grid.Active && grid.Support(animAnkles[i].x,animAnkles[i].z,FootSupportRadius,out float sampledY,out _))fy=sampledY;
            floorHeights[i]=fy;
            float soleY=leg.ankle.TransformPoint(leg.sole).y;
            soleHeights[i]=Mathf.Max(0f,soleY-fy);
            localVels[i]=sequential?(localAnkles[i]-prevLocalAnkle[i])/dt:Vector3.zero;
            prevLocalAnkle[i]=localAnkles[i];
        }

        bool[] wantPlant=new bool[2];
        for(int i=0;i<2;i++){
            bool hint=i==0?leftContactHint:rightContactHint;
            float legLen=legs[i].length;
            if(!sequential){
                wantPlant[i]=hint || soleHeights[i]<legLen*.045f;
                plantedState[i]=wantPlant[i];
                fullLockState[i]=wantPlant[i];
                swingFrames[i]=0;
                pinWorldXZ[i]=animAnkles[i];
                pinWeight[i]=wantPlant[i]?1f:0f;
                skateDelta[i]=0f;
                continue;
            }
            float reachDrift=Vector2.Distance(new Vector2(animAnkles[i].x,animAnkles[i].z),new Vector2(pinWorldXZ[i].x,pinWorldXZ[i].z));
            if(plantedState[i]){
                // 已处于支撑锁定期：除非脚掌明显抬起前摆或超出一步最大跨度，否则保持锁定不中途跳锚点
                bool liftSwing=localVels[i].z>.24f || soleHeights[i]>legLen*.072f || reachDrift>legLen*.30f;
                wantPlant[i]=!liftSwing;
            }else{
                // 已处于迈步摆动期：至少摆动 3 帧且旧锁权重释放完后，在脚掌落回地面时新锚定
                swingFrames[i]++;
                bool canReplant=swingFrames[i]>=3 && pinWeight[i]<=.05f;
                bool touchingDown=hint || (localVels[i].z<=.10f && soleHeights[i]<legLen*.055f);
                wantPlant[i]=canReplant && touchingDown;
            }
        }

        // 行走期间至少保证较低的一只脚处于支撑态，防止双脚同时悬空滑移
        if(sequential && speed>=.04f && !wantPlant[0] && !wantPlant[1]){
            int lower=soleHeights[0]<=soleHeights[1]?0:1;
            if(!plantedState[lower] && pinWeight[lower]<=.05f){
                pinWorldXZ[lower]=animAnkles[lower];
            }
            wantPlant[lower]=true;
        }

        float blendMask=Mathf.Clamp01(1f-manualLegWeight);
        for(int i=0;i<2;i++){
            bool wasFullLock=fullLockState[i];
            if(sequential){
                if(wantPlant[i]){
                    if(!plantedState[i]){
                        pinWorldXZ[i]=animAnkles[i];
                        plantedState[i]=true;
                        swingFrames[i]=0;
                    }
                    pinWeight[i]=Mathf.MoveTowards(pinWeight[i],1f,dt/.04f);
                }else{
                    plantedState[i]=false;
                    pinWeight[i]=Mathf.MoveTowards(pinWeight[i],0f,dt/.075f);
                }
            }

            float w=Mathf.SmoothStep(0f,1f,pinWeight[i])*blendMask;
            fullLockState[i]=plantedState[i] && w>=.98f;
            Vector3 lockedPos=new Vector3(pinWorldXZ[i].x,animAnkles[i].y,pinWorldXZ[i].z);
            legs[i].goal=Vector3.Lerp(animAnkles[i],lockedPos,w);

            // 修平鞋底高度：支撑期紧贴地面，摆动期禁止穿入地面以下
            float soleY=legs[i].ankle.TransformPoint(legs[i].sole).y;
            float ankleToSole=animAnkles[i].y-soleY;
            float groundAnkleY=floorHeights[i]+ankleToSole;
            float targetY=Mathf.Lerp(Mathf.Max(animAnkles[i].y,groundAnkleY),groundAnkleY,w);
            legs[i].goal.y=Mathf.Lerp(animAnkles[i].y,targetY,blendMask);
            legs[i].changed=true;

            skateDelta[i]=(wasFullLock && fullLockState[i])
                ?Vector2.Distance(new Vector2(legs[i].goal.x,legs[i].goal.z),new Vector2(pinWorldXZ[i].x,pinWorldXZ[i].z))
                :0f;
        }

        float neededDrop=Mathf.Max(legs[0].NeededDrop(),legs[1].NeededDrop());
        if(neededDrop>0f){
            float maxDrop=.22f*Mathf.Min(legs[0].length,legs[1].length);
            MovePelvis(Vector3.down*Mathf.Min(neededDrop,maxDrop)*blendMask);
        }
        legs[0].Solve(actor.forward);
        legs[1].Solve(actor.forward);
    }
}
