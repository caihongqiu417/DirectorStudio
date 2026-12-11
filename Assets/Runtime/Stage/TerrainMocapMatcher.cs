using System;
using System.Collections.Generic;
using System.IO;
using System.Threading;
using UnityEngine;

[Serializable]
public sealed class SolvedWalk
{
    internal const int RootMotionVersion=1;
    public int version, start, fps;
    public string actorAsset;
    public bool continuousRoute, terrainFollow;
    public MoveKey[] route;
    public SolvedWalkSample[] samples;
    public SolvedWalkSample[] recovery;

    internal static bool TryRecovery(CastActor actor,int frame,int rate,out SolvedWalkSample sample)
    {
        sample=default;
        if(!actor.motionMatching || actor.solvedWalks==null)return false;
        int nearest=int.MaxValue;
        foreach(var walk in actor.solvedWalks){
            if(walk?.recovery==null || walk.samples==null || !walk.Matches(actor,rate))continue;
            int last=walk.start+walk.samples.Length-1,elapsed=frame-last;
            if(elapsed<=0 || elapsed>=nearest)continue;
            // 后续人工走位、转身或新录制片段仍由作者接管，不让已收步的姿势盖住它们。
            var end=walk.samples[walk.samples.Length-1];
            StagePlayback.Route(actor,frame,out var p,out float yaw);
            if(!p.Equals(end.root) || Mathf.Abs(Mathf.DeltaAngle(yaw,end.yaw))>.001f)continue;
            if(walk.recovery.Length==0)continue;
            var next=walk.recovery[Math.Min(elapsed,walk.recovery.Length)-1];
            if(next.rotations?.Length!=ActorMotionRetarget.Roles.Length || (next.jointMask&1)==0)continue;
            sample=next;nearest=elapsed;
        }
        return nearest!=int.MaxValue;
    }

    internal static bool TrySample(CastActor actor,int frame,int rate,out SolvedWalkSample sample)
        =>TrySample(actor,frame,rate,out sample,out _);

    internal static bool TrySample(CastActor actor,int frame,int rate,out SolvedWalkSample sample,out int start)
    {
        if(actor.motionMatching && actor.solvedWalks!=null)foreach(var walk in actor.solvedWalks){
            if(walk?.samples==null || frame<walk.start || frame-walk.start>=walk.samples.Length || !walk.Matches(actor,rate))continue;
            sample=walk.samples[frame-walk.start];
            if(sample.rotations?.Length!=ActorMotionRetarget.Roles.Length || (sample.jointMask&1)==0)continue;
            start=walk.start;return true;
        }
        sample=default;start=0;return false;
    }

    internal static bool TryTail(CastActor actor,int frame,int rate,int window,out SolvedWalkSample sample,out int distance)
    {
        sample=default;distance=window;
        if(!actor.motionMatching || actor.solvedWalks==null)return false;
        foreach(var walk in actor.solvedWalks){
            if(walk?.samples==null || walk.samples.Length==0)continue;
            int elapsed=frame-(walk.start+walk.samples.Length-1);
            if(elapsed<=0 || elapsed>=distance || !walk.Matches(actor,rate))continue;
            var last=walk.samples[walk.samples.Length-1];
            if(last.rotations?.Length!=ActorMotionRetarget.Roles.Length || (last.jointMask&1)==0)continue;
            sample=last;distance=elapsed;
        }
        return distance<window;
    }

    internal bool Matches(CastActor actor,int rate)
    {
        if(version!=RootMotionVersion || rate!=fps || actor.asset!=actorAsset || actor.continuousRoute!=continuousRoute || actor.terrainFollow!=terrainFollow ||
            samples==null || samples.Length==0 || route==null || route.Length==0)return false;
        int i=0,end=start+samples.Length-1;
        foreach(var key in actor.path){
            if(key.frame<start || key.frame>end)continue;
            if(i>=route.Length)return false;
            var saved=route[i++];
            if(key.frame!=saved.frame || key.position!=saved.position || key.yaw!=saved.yaw || key.ease!=saved.ease)return false;
        }
        return i==route.Length;
    }
}

[Serializable]
public struct SolvedWalkSample
{
    public string take, previous;
    public float time, previousTime, blend, weight;
    public Vector3 root, pelvis;
    public float yaw;
    public Quaternion[] rotations;
    public int jointMask;
    public bool leftContact, rightContact, fittedFeet;
}

/* 每位外部演员按自己的重定向比例量动捕。路点和随工程保存的地形共同决定基础步态。 */
internal sealed class TerrainMocapMatcher
{
    const float SamplesPerSecond=24f;
    struct FootSample
    {
        public Vector3 root,left,right,leftLocal,rightLocal;
        public Quaternion facing;
        public float speed,rise,floor;
        public bool leftContact,rightContact;
    }
    sealed class Take
    {
        public string group,name,key;
        public float firstTime;
        public ActorMotionRetarget.Binding binding;
        public FootSample[] samples;
        public float End=>(samples.Length-1)/SamplesPerSecond;
        public int Index(float time)=>Mathf.Clamp(Mathf.RoundToInt(time*SamplesPerSecond),0,samples.Length-1);
        public void Apply(float time,float weight)
        {
            float f=Mathf.Clamp(time*SamplesPerSecond,0,samples.Length-1);
            int i=(int)f;var a=samples[i];var b=samples[Math.Min(i+1,samples.Length-1)];
            binding.BlendWalking(firstTime+time,weight,Quaternion.Slerp(a.facing,b.facing,f-i),Mathf.Lerp(a.floor,b.floor,f-i)-samples[0].floor);
        }
    }
    struct Pick
    {
        public Take take,from;
        public float time,fromTime,blend,weight,cost;
        public int since,count;
    }

    readonly List<Take> takes=new List<Take>();
    readonly List<Pick> history=new List<Pick>();
    DirectorProject project;
    SetDesigner scenery;
    bool indexed;
    Pick active;
    Take idleTake;float idleTime;
    SolvedWalkSample savedSample,tailSample;
    internal bool UsingSavedWalk{get;private set;}
    internal float LegacyBlend{get;private set;}=1f;

    internal void Prepare(DirectorProject doc,SetDesigner scenery)
    {
        project=doc;this.scenery=scenery;takes.Clear();indexed=false;active=default;InvalidateRoute();
    }

    internal void InvalidateRoute(){history.Clear();ResetSelection();}
    internal void ResetSelection(){UsingSavedWalk=false;LegacyBlend=1f;tailSample=default;}

    static Take Index(ProjectMotion motion,ActorMotionRetarget.Binding binding)
    {
        int first=Mathf.Clamp(motion.locomotionFirstFrame,0,binding.FrameCount-1);
        int last=motion.locomotionLastFrame>first?Mathf.Min(motion.locomotionLastFrame,binding.FrameCount-1):binding.FrameCount-1;
        var take=new Take{group=motion.locomotion,name=motion.name,key=motion.asset,binding=binding,firstTime=first*binding.FrameTime};
        var positions=new Vector3[binding.SourceJointCount];
        var data=new FootSample[Mathf.FloorToInt((last-first)*binding.FrameTime*SamplesPerSecond)+1];
        for(int i=0;i<data.Length;i++){
            ref var s=ref data[i];
            binding.MeasureGait(take.firstTime+i/SamplesPerSecond,positions,out s.root,out s.left,out s.right,out s.facing);
            var facing=Quaternion.Inverse(s.facing);
            s.leftLocal=facing*(s.left-s.root);s.rightLocal=facing*(s.right-s.root);
            s.floor=Mathf.Min(s.left.y,s.right.y);
        }
        for(int i=0;i<data.Length;i++){
            ref var s=ref data[i];
            int lo=Math.Max(0,i-3),hi=Math.Min(data.Length-1,i+3);
            float rate=SamplesPerSecond/Math.Max(1,hi-lo);
            var travel=Vector3.ProjectOnPlane(data[hi].root-data[lo].root,Vector3.up);
            s.speed=travel.magnitude*rate;
            // 约三分之一秒的支撑面高差用于选上坡还是下坡的源帧。
            s.rise=data[Math.Min(i+8,data.Length-1)].floor-s.floor;
            s.leftContact=(data[hi].left-data[lo].left).magnitude*rate<.35f;
            s.rightContact=(data[hi].right-data[lo].right).magnitude*rate<.35f;
        }
        take.samples=data;return take;
    }

    void EnsureIndex(ActorMotionRetarget retarget)
    {
        if(!indexed){
            var gait=project.importedMotions.FindAll(m=>!string.IsNullOrEmpty(m.locomotion));
            if(gait.Count==0){
                // 空工程也有安装库的稳定站姿：先确保缓存里有原字节，再按同一份骨骼映射建索引。
                var library=LocomotionLibrary.Installed;
                foreach(var entry in library.motions){
                    if(!MotionBvhMedia.IsLoaded(entry.asset)){
                        var loaded=MotionBvhMedia.Read(Path.Combine(LocomotionLibrary.Folder,entry.file));
                        if(loaded.key!=entry.asset)throw new InvalidDataException("安装步态文件内容校验失败："+entry.name);
                        MotionBvhMedia.Accept(loaded);
                    }
                    var draft=library.DraftMotion(entry,null);
                    var binding=new ActorMotionRetarget.Binding(retarget,MotionBvhMedia.Get(entry.asset),draft.joints);
                    if(binding.HasWalkingLegs && binding.Duration>.3f)takes.Add(Index(draft,binding));
                }
            }else foreach(var motion in gait){
                var binding=retarget.Find(motion.asset);
                if(binding.HasWalkingLegs && binding.Duration>.3f)takes.Add(Index(motion,binding));
            }
            // 用库里双脚支撑、根速度最小的源帧作通用站立基底，不依赖模型是否自带 Idle 片段。
            float lowest=float.PositiveInfinity;
            foreach(var take in takes)for(int i=0;i<take.samples.Length;i++){
                var s=take.samples[i];
                if(!s.leftContact || !s.rightContact || s.speed>=lowest)continue;
                lowest=s.speed;idleTake=take;idleTime=i/SamplesPerSecond;
            }
            indexed=true;
        }
    }

    internal Func<SolvedWalk> CaptureSolve(CastActor actor,ActorMotionRetarget retarget,ActorRoutePlanner planner,int start,int end,int fps,
        float footRadius,IReadOnlyList<ProjectMotion> gait,CancellationToken token)
    {
        token.ThrowIfCancellationRequested();
        var motions=new List<(ProjectMotion motion,ActorMotionRetarget.Binding binding)>();
        foreach(var source in gait){
            if(string.IsNullOrEmpty(source.locomotion))continue;
            var binding=new ActorMotionRetarget.Binding(retarget,MotionBvhMedia.Get(source.asset),source.joints);
            if(!binding.HasWalkingLegs || binding.Duration<2*SearchPeriod)continue;
            var motion=new ProjectMotion{asset=source.asset,name=source.name,locomotion=source.locomotion,
                locomotionFirstFrame=source.locomotionFirstFrame,locomotionLastFrame=source.locomotionLastFrame};
            motions.Add((motion,binding.ForWalkingSolve()));
        }
        StagePlayback.RecordedRoute(actor,start,fps,out _,out float yaw);
        int mask=retarget.WalkingPoseMask;float ankleHeight=retarget.AnkleRestHeight;
        var snapshot=actor.CopyForNewRouteKeys();
        snapshot.path=snapshot.path.ConvertAll(k=>new MoveKey{frame=k.frame,position=k.position,yaw=k.yaw,ease=k.ease});
        return ()=>Solve(snapshot,planner,start,end,fps,footRadius,yaw,mask,ankleHeight,motions,token);
    }

    static SolvedWalk Solve(CastActor actor,ActorRoutePlanner planner,int start,int end,int fps,float footRadius,float yaw,int jointMask,
        float ankleHeight,List<(ProjectMotion motion,ActorMotionRetarget.Binding binding)> motions,CancellationToken token)
    {
        var keys=planner.keys;
        var input=actor.CopyForNewRouteKeys();
        input.path.RemoveAll(k=>k.frame>=start && k.frame<=end);
        input.path.AddRange(keys);input.path.Sort((a,b)=>a.frame.CompareTo(b.frame));
        var track=new SolvedWalk{start=start,fps=fps,actorAsset=actor.asset,continuousRoute=actor.continuousRoute,
            terrainFollow=actor.terrainFollow,route=keys.ConvertAll(k=>new MoveKey{frame=k.frame,position=k.position,yaw=k.yaw,ease=k.ease,smartWalk=k.smartWalk,smartEnd=k.smartEnd}).ToArray(),
            samples=new SolvedWalkSample[end-start+1]};
        track.version=SolvedWalk.RootMotionVersion;
        var candidates=new List<WalkCandidate>();var index=BuildWalkIndex(motions,candidates,ankleHeight,token);
        var goal=keys[keys.Count-1].position;
        var best=track.samples;
        var failure=RecordWalk(input,track,footRadius,planner,index,candidates,yaw,jointMask,0,token);
        int window=Mathf.Max(1,Mathf.RoundToInt(SearchLookAhead*fps/(float)ReferenceFps));
        int count=track.samples.Length-1;
        float distancePerFrame=planner.length/count;
        float Score()
        {
            var last=track.samples[count];
            return ArrivalCost(last.root,goal,Horizontal(last.root-track.samples[count-1].root)*fps,
                last.leftContact,last.rightContact,distancePerFrame);
        }
        float bestCost=failure==null?Score():float.PositiveInfinity;
        // 提前引导为收步留时间，择优保存实际走出的完整轨迹。
        for(int advance=window;advance<=3*window && advance<count && bestCost>distancePerFrame*distancePerFrame;advance+=window){
            track.samples=new SolvedWalkSample[count+1];
            var attempt=RecordWalk(input,track,footRadius,planner,index,candidates,yaw,jointMask,advance,token);
            if(attempt!=null)continue;
            float cost=Score();
            if(cost<bestCost){bestCost=cost;best=track.samples;}
        }
        if(float.IsPositiveInfinity(bestCost))throw new InvalidOperationException(failure);
        track.samples=best;
        BuildRecovery(track,candidates);
        return track;
    }

    static void BuildRecovery(SolvedWalk track,List<WalkCandidate> candidates)
    {
        var end=track.samples[track.samples.Length-1];
        var previous=track.samples[track.samples.Length-2];
        float dt=1f/track.fps,window=SearchLookAhead/(float)ReferenceFps;
        var pose=new Quaternion[end.rotations.Length];var target=new Quaternion[pose.Length];
        WalkCandidate best=default;float score=float.PositiveInfinity;
        foreach(var candidate in candidates){
            var clip=candidate.clip;float t=candidate.Time;
            if(t+window>clip.End)continue;
            var a=clip.At(t);var b=clip.At(t+window);
            if(!a.leftContact || !a.rightContact || !b.leftContact || !b.rightContact)continue;
            var drift=(a.leftToe-b.leftToe).sqrMagnitude+(a.rightToe-b.rightToe).sqrMagnitude+(a.root-b.root).sqrMagnitude;
            if(drift>Mathf.Pow(window*ContactSpeed,2f))continue;
            clip.Pose(t,pose);
            float angle=0f;
            for(int j=0;j<pose.Length;j++)if((end.jointMask&(1<<j))!=0){
                var r=RotationVector(end.rotations[j]*Quaternion.Inverse(pose[j]));
                angle+=r.sqrMagnitude;
            }
            if(angle<score){score=angle;best=candidate;}
        }
        if(best.clip==null){track.recovery=new[]{end};return;}
        float until=best.Time+window;
        var aPose=best.clip.Pose(best.Time,pose);
        var bPose=best.clip.Pose(best.Time+dt,target);
        var pelvis=new WalkOffset{position=end.pelvis-aPose,velocity=(end.pelvis-previous.pelvis-bPose+aPose)/dt};
        var offsets=new WalkOffset[pose.Length];
        for(int j=0;j<pose.Length;j++)if((end.jointMask&(1<<j))!=0){
            offsets[j]=new WalkOffset{position=RotationVector(end.rotations[j]*Quaternion.Inverse(pose[j])),
                velocity=(RotationVector(end.rotations[j]*Quaternion.Inverse(previous.rotations[j]))-
                    RotationVector(target[j]*Quaternion.Inverse(pose[j])))/dt};
        }
        track.recovery=new SolvedWalkSample[Mathf.Max(1,Mathf.CeilToInt(window*track.fps))];
        for(int i=0;i<track.recovery.Length;i++){
            float time=Mathf.Min(until,best.Time+(i+1)*dt);
            var sample=end;sample.take=best.clip.take.key;sample.time=time;sample.previous=null;sample.blend=1;
            sample.rotations=new Quaternion[pose.Length];
            sample.pelvis=best.clip.Pose(time,sample.rotations)+pelvis.Advance(dt);
            for(int j=0;j<pose.Length;j++)if((end.jointMask&(1<<j))!=0)
                sample.rotations[j]=RotationFromVector(offsets[j].Advance(dt))*sample.rotations[j];
            var phase=best.clip.At(time);sample.leftContact=phase.leftContact;sample.rightContact=phase.rightContact;
            track.recovery[i]=sample;
        }
    }

    // Holden's classic controller and BVH database builder use a 60 Hz reference, 20/40/60 frame look-ahead,
    // a 20-frame re-entry exclusion, a 0.1 s search period, and 0.1 s inertialization half-life.
    const int ReferenceFps=60, SearchLookAhead=20;
    const float SearchPeriod=.1f, BlendHalfLife=.1f;
    const float ContactSpeed=.15f; // toe speed in m/s in resources/generate_database.py
    const float PositionAdjustmentHalfLife=.1f, RotationAdjustmentHalfLife=.2f, AdjustmentRatio=.5f;
    static readonly int[] FeatureWidths={3,3,3,3,3,6,6,3};
    static readonly float[] FeatureWeights={.75f,.75f,1,1,1,1,1.5f,1};

    struct WalkFrame
    {
        internal Vector3 root, hips, left, right, leftToe, rightToe;
        internal Quaternion facing;
        internal float floor;
        internal bool leftContact,rightContact;
    }
    sealed class WalkClip
    {
        internal Take take;
        internal WalkFrame[] frames;
        internal int offset;
        internal float End=>(frames.Length-1f)/ReferenceFps;
        internal WalkFrame At(float time)
        {
            float x=Mathf.Clamp(time*ReferenceFps,0,frames.Length-1);
            int i=(int)x;var a=frames[i];var b=frames[Math.Min(i+1,frames.Length-1)];float t=x-i;
            a.root=Vector3.LerpUnclamped(a.root,b.root,t);a.hips=Vector3.LerpUnclamped(a.hips,b.hips,t);
            a.left=Vector3.LerpUnclamped(a.left,b.left,t);a.right=Vector3.LerpUnclamped(a.right,b.right,t);
            a.facing=Quaternion.SlerpUnclamped(a.facing,b.facing,t);a.floor=Mathf.LerpUnclamped(a.floor,b.floor,t);
            a.leftToe=Vector3.LerpUnclamped(a.leftToe,b.leftToe,t);a.rightToe=Vector3.LerpUnclamped(a.rightToe,b.rightToe,t);
            if(t>=.5f){a.leftContact=b.leftContact;a.rightContact=b.rightContact;}
            return a;
        }
        internal Vector3 Pose(float time,Quaternion[] rotations)
        {
            var frame=At(time);
            var relative=Quaternion.Inverse(frame.facing)*(frame.hips-frame.root);
            relative.y=frame.hips.y-frame.floor;
            return take.binding.SampleWalkingPose(take.firstTime+time,frame.facing,relative,rotations);
        }
    }
    readonly struct WalkCandidate
    {
        internal readonly WalkClip clip;
        internal readonly int index;
        internal float Time=>index/(float)ReferenceFps;
        internal WalkCandidate(WalkClip clip,int index){this.clip=clip;this.index=index;}
    }
    struct WalkOffset
    {
        internal Vector3 position,velocity;
        internal Vector3 Advance(float dt)
        {
            float decay=2*Mathf.Log(2)/BlendHalfLife;
            var j=velocity+position*decay;
            float exponent=Mathf.Exp(-decay*dt);
            position=(position+j*dt)*exponent;
            velocity=(velocity-decay*j*dt)*exponent;
            return position;
        }
    }

    static Vector3 Horizontal(Vector3 v)=>new Vector3(v.x,0,v.z);
    static float ArrivalCost(Vector3 root,Vector3 goal,Vector3 velocity,bool left,bool right,float stepDistance)
    {
        // 把末速换算成惯性消散期间的行距，与到达误差使用相同的米制尺度。
        float settle=2*BlendHalfLife;
        float support=(left?0:stepDistance)+(right?0:stepDistance);
        return Horizontal(root-goal).sqrMagnitude+(velocity*settle).sqrMagnitude+support*support;
    }
    static float Yaw(Quaternion rotation)=>rotation.eulerAngles.y;
    static Vector3 RotationVector(Quaternion q)
    {
        if(q.w<0)q=new Quaternion(-q.x,-q.y,-q.z,-q.w);
        var v=new Vector3(q.x,q.y,q.z);float s=v.magnitude;
        return s>0?v*(2*Mathf.Atan2(s,q.w)/s):Vector3.zero;
    }
    static Quaternion RotationFromVector(Vector3 v)
    {
        float angle=v.magnitude;
        return angle>0?Quaternion.AngleAxis(angle*Mathf.Rad2Deg,v/angle):Quaternion.identity;
    }

    static WalkClip BuildWalkClip(Take take,float ankleHeight,int offset,CancellationToken token)
    {
        int count=Mathf.FloorToInt(take.End*ReferenceFps)+1;
        var frames=new WalkFrame[count];var roots=new Vector3[count];var directions=new Vector3[count];
        var positions=new Vector3[take.binding.SourceJointCount];
        take.binding.FindWalkingMarkers(out int chest,out int leftToe,out int rightToe);
        for(int i=0;i<count;i++){
            if((i&255)==0)token.ThrowIfCancellationRequested();
            ref var s=ref frames[i];
            take.binding.MeasureGait(take.firstTime+i/(float)ReferenceFps,positions,out s.hips,out s.left,out s.right,out var facing);
            roots[i]=Horizontal(chest>=0?positions[chest]*take.binding.Scale:s.hips);
            directions[i]=facing*Vector3.forward;
            s.leftToe=leftToe>=0?positions[leftToe]*take.binding.Scale:s.left-Vector3.up*ankleHeight;
            s.rightToe=rightToe>=0?positions[rightToe]*take.binding.Scale:s.right-Vector3.up*ankleHeight;
        }
        roots=WalkSignal.Smooth(roots,31);directions=WalkSignal.Smooth(directions,61);
        var left=new bool[count];var right=new bool[count];
        const int ContactWindow=6;
        for(int i=0;i<count;i++){
            int l=Math.Max(0,i-1),r=Math.Min(count-1,i+1);
            float step=(r-l)/(float)ReferenceFps;
            left[i]=Vector3.Distance(frames[l].leftToe,frames[r].leftToe)<step*ContactSpeed;
            right[i]=Vector3.Distance(frames[l].rightToe,frames[r].rightToe)<step*ContactSpeed;
        }
        bool Contact(bool[] values,int i)
        {
            int hits=0;
            for(int j=0;j<ContactWindow;j++)if(values[Mathf.Clamp(i+j-ContactWindow/2,0,count-1)])hits++;
            return hits>=ContactWindow/2;
        }
        int last=-1;
        var floor=new Vector3[count];
        for(int i=0;i<count;i++){
            ref var s=ref frames[i];s.root=roots[i];
            var direction=Horizontal(directions[i]);
            s.facing=direction.sqrMagnitude>0?Quaternion.LookRotation(direction):i>0?frames[i-1].facing:Quaternion.identity;
            s.leftContact=Contact(left,i);s.rightContact=Contact(right,i);
            if(!s.leftContact && !s.rightContact)continue;
            float y=s.leftContact && s.rightContact?Mathf.Min(s.leftToe.y,s.rightToe.y):s.leftContact?s.leftToe.y:s.rightToe.y;
            floor[i].y=y;
            for(int k=last+1;k<i;k++)floor[k].y=last<0?y:Mathf.Lerp(floor[last].y,y,(k-last)/(float)(i-last));
            last=i;
        }
        for(int i=last+1;i<count;i++)floor[i].y=last>=0?floor[last].y:Mathf.Min(frames[i].leftToe.y,frames[i].rightToe.y);
        floor=WalkSignal.Smooth(floor,31);
        for(int i=0;i<count;i++)frames[i].floor=floor[i].y;
        return new WalkClip{take=take,frames=frames,offset=offset};
    }

    static void SetXZ(float[] features,int offset,Vector3 v){features[offset]=v.x;features[offset+1]=v.z;}
    static void SetXYZ(float[] features,int offset,Vector3 v){features[offset]=v.x;features[offset+1]=v.y;features[offset+2]=v.z;}
    static float[] WalkFeatures(WalkClip clip,float time)
    {
        var result=new float[30];var a=clip.At(time);var inverse=Quaternion.Inverse(a.facing);
        float lo=Mathf.Max(0,time-1f/ReferenceFps),hi=Mathf.Min(clip.End,time+1f/ReferenceFps);
        var before=clip.At(lo);var after=clip.At(hi);float rate=hi>lo?1/(hi-lo):0;
        SetXYZ(result,0,inverse*(a.left-a.root-Vector3.up*a.floor));
        SetXYZ(result,3,inverse*(a.right-a.root-Vector3.up*a.floor));
        SetXYZ(result,6,inverse*(after.left-before.left)*rate);
        SetXYZ(result,9,inverse*(after.right-before.right)*rate);
        SetXYZ(result,12,inverse*(after.hips-before.hips)*rate);
        for(int n=0;n<3;n++){
            var b=clip.At(time+(n+1)*SearchLookAhead/(float)ReferenceFps);
            SetXZ(result,15+n*2,inverse*(b.root-a.root));
            SetXZ(result,21+n*2,inverse*(b.facing*Vector3.forward));
            result[27+n]=b.floor-a.floor;
        }
        return result;
    }

    static ClassicWalkIndex BuildWalkIndex(List<(ProjectMotion motion,ActorMotionRetarget.Binding binding)> motions,
        List<WalkCandidate> candidates,float ankleHeight,CancellationToken token)
    {
        var bank=new List<float[]>();
        foreach(var entry in motions){
            token.ThrowIfCancellationRequested();
            var clip=BuildWalkClip(Index(entry.motion,entry.binding),ankleHeight,candidates.Count,token);
            for(int p=0;p<clip.frames.Length;p++){
                if((p&255)==0)token.ThrowIfCancellationRequested();
                var c=new WalkCandidate(clip,p);candidates.Add(c);bank.Add(WalkFeatures(clip,c.Time));
            }
        }
        if(bank.Count==0)throw new InvalidOperationException("请先载入与演员骨架兼容的步态素材。");
        return new ClassicWalkIndex(bank.ToArray(),FeatureWidths,FeatureWeights);
    }

    static string RecordWalk(CastActor input,SolvedWalk track,float footRadius,ActorRoutePlanner planner,
        ClassicWalkIndex index,List<WalkCandidate> candidates,float yaw,int jointMask,int advance,CancellationToken token)
    {
        float dt=1f/track.fps, period=0;
        StagePlayback.Route(input,track.start,out var position,out float guideYaw);
        var rootVelocity=Vector3.zero;float yawVelocity=0;
        var lastPose=new Quaternion[ActorMotionRetarget.Roles.Length];var poseVelocity=new Vector3[lastPose.Length];
        var offsets=new WalkOffset[lastPose.Length];
        var startPose=new Quaternion[lastPose.Length];var nextPose=new Quaternion[lastPose.Length];
        WalkOffset pelvisOffset=default,rootOffset=default,yawOffset=default;
        Vector3 lastPelvis=default,pelvisVelocity=default;
        WalkClip clipActive=null;
        float time=0;
        string previous=null;float previousTime=0;
        float BaseY(Vector3 root)=>track.terrainFollow?root.y+planner.MotionGroundHeight(root.x,root.z,footRadius):root.y;
        Vector2 XZ(Vector3 v)=>new Vector2(v.x,v.z);
        float pGain=1-Mathf.Pow(.5f,dt/PositionAdjustmentHalfLife);
        float rGain=1-Mathf.Pow(.5f,dt/RotationAdjustmentHalfLife);
        void Step(WalkFrame a,WalkFrame b,Vector3 at,float heading,Vector3 target,float targetYaw,
            ref WalkOffset move,ref WalkOffset rotation,out Vector3 next,out float nextYaw)
        {
            var delta=Horizontal(Quaternion.Euler(0,heading,0)*(Quaternion.Inverse(a.facing)*(b.root-a.root)));
            float turn=Mathf.DeltaAngle(Yaw(a.facing),Yaw(b.facing));
            var offsetBefore=move.position;float turnBefore=rotation.position.x;
            var inertial=at+delta+move.Advance(dt)-offsetBefore;
            float inertialYaw=heading+turn+rotation.Advance(dt).x-turnBefore;
            next=inertial+Vector3.ClampMagnitude(Horizontal(target-inertial)*pGain,delta.magnitude*AdjustmentRatio);
            next.y=target.y;
            float correction=Mathf.Abs(turn)*AdjustmentRatio;
            nextYaw=inertialYaw+Mathf.Clamp(Mathf.DeltaAngle(inertialYaw,targetYaw)*rGain,-correction,correction);
        }
        var guides=new Vector3[track.samples.Length];var headings=new float[guides.Length];
        for(int i=0;i<guides.Length;i++){
            int last=guides.Length-1;
            float at=Mathf.Min(last,i*last/(float)(last-advance));
            int lo=(int)at,hi=Math.Min(last,lo+1);
            StagePlayback.Route(input,track.start+lo,out var a,out float ah);
            StagePlayback.Route(input,track.start+hi,out var b,out float bh);
            guides[i]=Vector3.Lerp(a,b,at-lo);headings[i]=Mathf.LerpAngle(ah,bh,at-lo);
        }
        int lookahead=Mathf.CeilToInt(SearchLookAhead*track.fps/(float)ReferenceFps);
        int settleSteps=2*lookahead;
        float stepDistance=planner.length/(guides.Length-1);
        var predicted=new Vector2[Math.Min(settleSteps,guides.Length-1)];
        bool CanAdvance(WalkClip clip,float from,int sample,int checks,WalkOffset move,WalkOffset rotation,bool checkClearance,
            out int failedAt,out float endCost)
        {
            failedAt=-1;endCost=0f;
            var next=position;float heading=yaw;
            var a=clip.At(from);Vector3 velocity=rootVelocity;
            for(int step=0;step<checks;step++){
                int target=sample+step;
                var b=clip.At(from+(step+1)*dt);
                var old=next;
                Step(a,b,next,heading,guides[target],headings[target],ref move,ref rotation,out next,out heading);
                predicted[step]=XZ(next);
                if(checkClearance && !planner.Clear(XZ(old),predicted[step])){failedAt=step;return false;}
                velocity=Horizontal(next-old)/dt;
                a=b;
            }
            if(sample+checks==guides.Length)
                endCost=ArrivalCost(next,guides[guides.Length-1],velocity,a.leftContact,a.rightContact,stepDistance);
            return true;
        }
        for(int i=0;i<track.samples.Length;i++){
            token.ThrowIfCancellationRequested();
            int frame=track.start+i;
            var guide=guides[i];guideYaw=headings[i];
            int firstStep=Math.Max(1,i);
            int remaining=guides.Length-firstStep;
            bool settling=remaining<=settleSteps;
            int checks=settling?remaining:lookahead;
            var orientation=Quaternion.Euler(0,yaw,0);
            bool blocked=clipActive!=null && !CanAdvance(clipActive,time,firstStep,checks,rootOffset,yawOffset,true,out _,out _);
            if(clipActive==null || period<=0 || time+dt>clipActive.End || blocked || remaining==settleSteps){
                var query=clipActive==null?new float[30]:WalkFeatures(clipActive,time);
                if(clipActive==null){
                    int entry=candidates.FindIndex(c=>c.clip.take.group=="idle" && c.index==0);
                    if(entry>=0)Array.Copy(WalkFeatures(candidates[entry].clip,0f),query,15);
                }
                var inverse=Quaternion.Inverse(orientation);float groundY=BaseY(position);
                for(int n=0;n<3;n++){
                    int f=frame+Mathf.RoundToInt((n+1)*SearchLookAhead*track.fps/(float)ReferenceFps);
                    int target=Math.Min(guides.Length-1,f-track.start);
                    var desired=guides[target];float desiredYaw=headings[target];
                    SetXZ(query,15+n*2,inverse*(desired-position));
                    SetXZ(query,21+n*2,Quaternion.Euler(0,desiredYaw-yaw,0)*Vector3.forward);
                    query[27+n]=BaseY(desired)-groundY;
                }
                int current=clipActive==null?-1:clipActive.offset+Mathf.RoundToInt(time*ReferenceFps);
                int shortClip=0,reentry=0,blockedFirst=0,blockedLater=0;
                // Test a candidate's own displacement in the stage before selecting it. The end of a take can
                // continue if already playing, but it cannot start a new segment with no useful look-ahead.
                float ProjectCandidate(int k)
                {
                    return PredictCandidate(k,false,out float cost)?cost:float.PositiveInfinity;
                }
                bool Eligible(int k)
                {
                    if(!settling)return PredictCandidate(k,true,out _);
                    var at=XZ(position);
                    for(int step=0;step<checks;step++){
                        if(!planner.Clear(at,predicted[step])){if(step==0)blockedFirst++;else blockedLater++;return false;}
                        at=predicted[step];
                    }
                    return true;
                }
                bool PredictCandidate(int k,bool checkClearance,out float endCost)
                {
                    endCost=0f;
                    var c=candidates[k];
                    bool continuing=k==current;
                    if(!settling && !continuing && c.index+SearchLookAhead>=c.clip.frames.Length){shortClip++;return false;}
                    if(!continuing && c.clip==clipActive && Math.Abs(k-current)<SearchLookAhead){reentry++;return false;}
                    float from=continuing?time:c.Time;
                    var a=c.clip.At(from);var b=c.clip.At(from+dt);
                    var move=continuing?rootOffset:new WalkOffset{velocity=rootVelocity-
                        orientation*(Quaternion.Inverse(a.facing)*(b.root-a.root))/dt};
                    var rotation=continuing?yawOffset:new WalkOffset{velocity=new Vector3(yawVelocity-
                        Mathf.DeltaAngle(Yaw(a.facing),Yaw(b.facing))/dt,0,0)};
                    if(i==0){move=default;rotation=default;}
                    if(from+checks*dt>c.clip.End){shortClip++;return false;}
                    if(CanAdvance(c.clip,from,firstStep,checks,move,rotation,checkClearance,out int failedAt,out endCost))return true;
                    if(failedAt==0)blockedFirst++;else blockedLater++;
                    return false;
                }
                int chosen=settling?index.Search(query,current,Eligible,k=>ProjectCandidate(k),stepDistance*stepDistance,15):index.Search(query,current,Eligible);
                if(chosen<0){
                    var guideNext=guides[Math.Min(i+1,guides.Length-1)];
                    var drift=position+rootVelocity*dt;
                    Debug.LogWarning($"走位诊断 frame={frame} root={position:F3} v={rootVelocity:F3} yaw={yaw:F1} yawRate={yawVelocity:F1} " +
                        $"guide={guide:F3} guideDirection={(guideNext-guide):F3} guideYaw={guideYaw:F1} " +
                        $"rootClear={planner.Clear(XZ(position),XZ(position))} guideClear={planner.Clear(XZ(guide),XZ(guideNext))} " +
                        $"driftClear={planner.Clear(XZ(position),XZ(drift))} connectorClear={planner.Clear(XZ(position),XZ(guide))} " +
                        $"tooShort={shortClip} reentry={reentry} blockedFirst={blockedFirst} blockedLater={blockedLater} " +
                        $"take={clipActive?.take.name} sourceTime={time:F3}");
                    return $"第 {frame} 帧找不到可通行且能继续播放的步态。请调整路线或到达时间。";
                }
                if(chosen!=current){
                    var selected=candidates[chosen];
                    previous=clipActive?.take.key;previousTime=time;
                    clipActive=selected.clip;time=selected.Time;
                    var a=clipActive.At(time);var b=clipActive.At(time+dt);
                    var inv=Quaternion.Inverse(a.facing);
                    var nextVelocity=orientation*(inv*(b.root-a.root))/dt;
                    var nextYawVelocity=Mathf.DeltaAngle(Yaw(a.facing),Yaw(b.facing))/dt;
                    var aPelvis=clipActive.Pose(time,startPose);var bPelvis=clipActive.Pose(time+dt,nextPose);
                    if(i>0){
                        for(int j=0;j<offsets.Length;j++)if((jointMask&(1<<j))!=0){
                            offsets[j]=new WalkOffset{position=RotationVector(lastPose[j]*Quaternion.Inverse(startPose[j])),
                                velocity=poseVelocity[j]-RotationVector(nextPose[j]*Quaternion.Inverse(startPose[j]))/dt};
                        }
                        pelvisOffset=new WalkOffset{position=lastPelvis-aPelvis,velocity=pelvisVelocity-(bPelvis-aPelvis)/dt};
                        rootOffset=new WalkOffset{velocity=rootVelocity-nextVelocity};
                        yawOffset=new WalkOffset{velocity=new Vector3(yawVelocity-nextYawVelocity,0,0)};
                    }
                }
                period=SearchPeriod;
            }

            var raw=clipActive.At(time);
            if(i>0){
                var next=clipActive.At(time+dt);
                Step(raw,next,position,yaw,guide,guideYaw,ref rootOffset,ref yawOffset,out var adjusted,out float adjustedYaw);
                if(!planner.Clear(XZ(position),XZ(adjusted)))
                    return $"第 {frame} 帧的动作位移超出可行走区域。请修改路线或补充地形动作。";
                rootVelocity=Horizontal(adjusted-position)/dt;position=adjusted;
                yawVelocity=Mathf.DeltaAngle(yaw,adjustedYaw)/dt;yaw=adjustedYaw;
                time+=dt;raw=next;
            }
            var rotations=new Quaternion[lastPose.Length];var pelvis=clipActive.Pose(time,rotations);
            for(int j=0;j<rotations.Length;j++)if((jointMask&(1<<j))!=0){
                if(i>0){
                    rotations[j]=RotationFromVector(offsets[j].Advance(dt))*rotations[j];
                    poseVelocity[j]=RotationVector(rotations[j]*Quaternion.Inverse(lastPose[j]))/dt;
                }
                lastPose[j]=rotations[j];
            }
            if(i>0){pelvis+=pelvisOffset.Advance(dt);pelvisVelocity=(pelvis-lastPelvis)/dt;}
            lastPelvis=pelvis;
            track.samples[i]=new SolvedWalkSample{take=clipActive.take.key,time=time,weight=1,blend=previous==null?1:0,
                previous=previous,previousTime=previousTime,root=position,yaw=yaw,pelvis=pelvis,rotations=rotations,jointMask=jointMask,
                leftContact=raw.leftContact,rightContact=raw.rightContact};
            previous=null;period-=dt;
        }
        return null;
    }

    internal bool Select(CastActor actor,ActorMotionRetarget retarget,int frame,int fps,float footRadius,out MotionMatchState state)
    {
        state=default;
        int handoff=Mathf.Max(2,Mathf.CeilToInt(2*BlendHalfLife*fps));
        UsingSavedWalk=SolvedWalk.TrySample(actor,frame,fps,out savedSample,out int start);
        if(!UsingSavedWalk && SolvedWalk.TryRecovery(actor,frame,fps,out savedSample)){
            UsingSavedWalk=true;start=0;
        }
        if(UsingSavedWalk){
            var motion=MotionBvhMedia.Settings(project,savedSample.take);
            if(motion!=null){
                var binding=retarget.Find(motion.asset);
                state=new MotionMatchState{clip=motion.name,sourceFrame=Mathf.RoundToInt(motion.locomotionFirstFrame+savedSample.time/binding.FrameTime),
                    candidateCount=1,leftContact=savedSample.leftContact,rightContact=savedSample.rightContact};
            }
            if(start==0 || frame-start>=handoff){LegacyBlend=0f;return true;}
            LegacyBlend=1f-Mathf.SmoothStep(0f,1f,(frame-start)/(float)handoff);
        }else if(SolvedWalk.TryTail(actor,frame,fps,handoff,out tailSample,out int elapsed)){
            LegacyBlend=Mathf.SmoothStep(0f,1f,elapsed/(float)handoff);
        }
        EnsureIndex(retarget);
        if(takes.Count==0)return UsingSavedWalk;
        frame=Math.Max(0,frame);
        while(history.Count<=frame)history.Add(Choose(actor,history.Count,fps,footRadius,history.Count>0?history[history.Count-1]:default));
        active=history[frame];
        if(UsingSavedWalk)return true;
        if(active.take==null)return false;
        var sample=active.take.samples[active.take.Index(active.time)];
        state=new MotionMatchState{clip=active.take.name,sourceFrame=Mathf.RoundToInt((active.take.firstTime+active.time)/active.take.binding.FrameTime),
            cost=active.cost,candidateCount=active.count,leftContact=sample.leftContact,rightContact=sample.rightContact};
        return true;
    }

    Pick Choose(CastActor actor,int frame,int fps,float footRadius,Pick prior)
    {
        float dt=1f/fps;
        int ahead=Math.Max(1,Mathf.RoundToInt(fps/3f));
        StagePlayback.RecordedRoute(actor,frame,fps,out var p,out float yawNow);
        StagePlayback.RecordedRoute(actor,frame+1,fps,out var next,out float yawNext);
        StagePlayback.RecordedRoute(actor,frame+ahead,fps,out var future,out _);
        StagePlayback.RecordedRoute(actor,frame+ahead+1,fps,out var after,out _);
        float speed=Vector3.ProjectOnPlane(next-p,Vector3.up).magnitude*fps;
        float futureSpeed=Vector3.ProjectOnPlane(after-future,Vector3.up).magnitude*fps;
        float yawRate=Mathf.Abs(Mathf.DeltaAngle(yawNow,yawNext))*fps;
        if(speed<.035f && futureSpeed<.035f && yawRate>18f){
            speed=Mathf.Clamp(yawRate*.0085f,.26f,.72f);
        }
        if(speed<.035f && futureSpeed<.035f){
            var poseTake=idleTake??(takes.Count>0?takes[0]:null);
            float poseTime=idleTake!=null?idleTime:0f;
            if(prior.take==poseTake && Mathf.Abs(prior.time-poseTime)<1e-5f){
                prior.weight=1f;return prior;
            }
            return new Pick{take=poseTake,time=poseTime,weight=1f,since=frame,count=1};
        }

        float rise=future.y-p.y;
        float crossSlope=0;
        var grid=new StageWalkGround(project.StageAt(frame),scenery,frame);
        var futureGround=new StageWalkGround(project.StageAt(frame+ahead),scenery,frame+ahead);
        if(actor.terrainFollow && grid.Active && grid.Support(p.x,p.z,footRadius,out var y,out var currentNormal) && futureGround.Support(future.x,future.z,footRadius,out var y2,out _)){
            rise+=y2-y;
            if(grid.HasModules && frame>0){
                // 髋已越过台阶时，后脚还在上一层。继续选择阶梯步态，直到这半步也走完。
                int behind=Mathf.Max(0,frame-ahead);
                StagePlayback.Route(actor,behind,out var previous,out _);
                var pastGround=new StageWalkGround(project.StageAt(behind),scenery,behind);
                if(pastGround.Support(previous.x,previous.z,footRadius,out var past,out var pastNormal) &&
                        (currentNormal!=Vector3.zero || pastNormal!=Vector3.zero)){
                    float lastRise=p.y-previous.y+y-past;
                    if(Mathf.Abs(lastRise)>Mathf.Abs(rise))rise=lastRise;
                }
            }
            var side=Vector3.Cross(Vector3.up,(future-p).normalized)*.14f;
            if(grid.Support(p.x+side.x,p.z+side.z,footRadius,out float l,out _) && grid.Support(p.x-side.x,p.z-side.z,footRadius,out float r,out _)) crossSlope=Mathf.Abs(l-r);
        }
        float travel=Vector3.ProjectOnPlane(future-p,Vector3.up).magnitude;
        float grade=Mathf.Abs(rise)/Mathf.Max(.12f,travel);
        // 支撑区高差接近 10 厘米并且纵坡超过 26% 时，使用能明显抬膝的阶梯样本。
        string group=grade>.26f && Mathf.Abs(rise)>.10f?"steps":grade>.07f || crossSlope>.025f?"rough":
            speed>1.9f || (futureSpeed<speed*.78f && speed>.3f)?"stop":"walk";
        float strideRate=1f;
        if(prior.take!=null){
            float refSpeed=Mathf.Max(.38f,prior.take.samples[prior.take.Index(prior.time)].speed);
            strideRate=Mathf.Clamp(speed/refSpeed,.58f,1.62f);
        }
        float predicted=prior.take==null?0:Mathf.Min(prior.time+dt*strideRate,prior.take.End);
        bool same=prior.take!=null && prior.take.group==group;
        bool continuing=same && predicted<prior.take.End-.08f && (frame-prior.since)<Math.Max(1,Mathf.RoundToInt(.24f*fps));
        var best=prior;
        if(continuing){
            best.time=predicted;
        }else{
            var source=prior.take!=null?prior.take.samples[prior.take.Index(predicted)]:default;
            best=new Pick{cost=float.PositiveInfinity,since=frame};
            bool hasGroup=takes.Exists(t=>t.group==group);
            foreach(var take in takes){
                if(hasGroup && take.group!=group)continue;
                // 留出后续采样空间，避免把片尾的静止姿势当成循环步态。
                int limit=Math.Max(1,take.samples.Length-5);
                best.count+=limit;
                for(int i=0;i<limit;i++){
                    var s=take.samples[i];float t=i/SamplesPerSecond;
                    float speedError=(s.speed-speed)/.65f,riseError=(s.rise-rise)/.12f;
                    float cost=speedError*speedError+riseError*riseError;
                    if(prior.take!=null){
                        cost+=((s.leftLocal-source.leftLocal).sqrMagnitude+(s.rightLocal-source.rightLocal).sqrMagnitude)/(.13f*.13f);
                        if(s.leftContact!=source.leftContact)cost+=.5f;
                        if(s.rightContact!=source.rightContact)cost+=.5f;
                        if(take!=prior.take || Mathf.Abs(t-predicted)>.085f)cost+=.9f;
                    }
                    if(cost<best.cost){best.take=take;best.time=t;best.cost=cost;}
                }
            }
            bool cut=prior.take!=null && (best.take!=prior.take || Mathf.Abs(best.time-predicted)>.085f);
            if(cut){best.from=prior.take;best.fromTime=predicted;best.blend=0;}
        }
        if(best.from!=null){
            if(continuing)best.fromTime=Mathf.Min(best.fromTime+dt,best.from.End);
            best.blend=Mathf.Min(1,best.blend+dt/.14f);
            if(best.blend>=1)best.from=null;
        }
        best.weight=Mathf.Min(1,prior.weight+dt/.14f);
        return best;
    }
    internal bool FittedWalkingFeet=>UsingSavedWalk && savedSample.fittedFeet && LegacyBlend<=0f;
    internal float Weight=>active.weight*LegacyBlend;
    internal void Apply(ActorMotionRetarget retarget)
    {
        if(UsingSavedWalk && (LegacyBlend<=0f || active.take==null)){
            retarget.ApplyWalkingPose(savedSample);return;
        }
        if(active.from!=null)active.from.Apply(active.fromTime,active.weight);
        active.take.Apply(active.time,active.weight*(active.from==null?1:active.blend));
        float weight=1f-LegacyBlend;
        if(weight>0f)retarget.ApplyWalkingPose(UsingSavedWalk?savedSample:tailSample,weight);
    }
    internal bool TryGetSupport(out Vector3 left,out Vector3 right,out Vector2 weight,out Vector2 clearance)
    {
        left=right=Vector3.zero;weight=clearance=Vector2.zero;
        if(active.take==null || Weight<=0f)return false;
        var s=active.take.samples[active.take.Index(active.time)];
        float heading=active.take.binding.HeadingOf(s.facing);
        return active.take.binding.SupportOffsets(active.take.firstTime+active.time,heading,out left,out right,out weight,out clearance);
    }
}
