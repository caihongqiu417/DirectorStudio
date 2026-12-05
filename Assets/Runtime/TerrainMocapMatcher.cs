using System;
using System.Collections.Generic;
using UnityEngine;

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
        public string group,name;
        public ActorMotionRetarget.Binding binding;
        public FootSample[] samples;
        public float End=>(samples.Length-1)/SamplesPerSecond;
        public int Index(float time)=>Mathf.Clamp(Mathf.RoundToInt(time*SamplesPerSecond),0,samples.Length-1);
        public void Apply(float time,float weight)
        {
            float f=Mathf.Clamp(time*SamplesPerSecond,0,samples.Length-1);
            int i=(int)f;var a=samples[i];var b=samples[Math.Min(i+1,samples.Length-1)];
            binding.BlendWalking(time,weight,Quaternion.Slerp(a.facing,b.facing,f-i),Mathf.Lerp(a.floor,b.floor,f-i)-samples[0].floor);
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

    internal void Prepare(DirectorProject doc,SetDesigner scenery)
    {
        project=doc;this.scenery=scenery;takes.Clear();history.Clear();indexed=false;active=default;
    }

    internal void InvalidateRoute()=>history.Clear();

    static Take Index(ProjectMotion motion,ActorMotionRetarget.Binding binding)
    {
        var take=new Take{group=motion.locomotion,name=motion.name,binding=binding};
        var positions=new Vector3[binding.SourceJointCount];
        var data=new FootSample[Mathf.FloorToInt(binding.Duration*SamplesPerSecond)+1];
        for(int i=0;i<data.Length;i++){
            ref var s=ref data[i];
            binding.MeasureGait(i/SamplesPerSecond,positions,out s.root,out s.left,out s.right,out s.facing);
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

    internal bool Select(CastActor actor,ActorMotionRetarget retarget,int frame,int fps,float footRadius,out MotionMatchState state)
    {
        if(!indexed){
            foreach(var motion in project.importedMotions){
                if(string.IsNullOrEmpty(motion.locomotion))continue;
                var binding=retarget.Find(motion.asset);
                if(binding.HasWalkingLegs && binding.Duration>.3f)takes.Add(Index(motion,binding));
            }
            indexed=true;
        }
        state=default;
        if(takes.Count==0)return false;
        frame=Math.Max(0,frame);
        while(history.Count<=frame)history.Add(Choose(actor,history.Count,fps,footRadius));
        active=history[frame];if(active.take==null)return false;
        var sample=active.take.samples[active.take.Index(active.time)];
        state=new MotionMatchState{clip=active.take.name,sourceFrame=Mathf.RoundToInt(active.time/active.take.binding.FrameTime),
            cost=active.cost,candidateCount=active.count,leftContact=sample.leftContact,rightContact=sample.rightContact};
        return true;
    }

    Pick Choose(CastActor actor,int frame,int fps,float footRadius)
    {
        var prior=frame>0?history[frame-1]:default;
        float dt=1f/fps;
        int ahead=Math.Max(1,Mathf.RoundToInt(fps/3f));
        StagePlayback.Route(actor,frame,out var p,out _);
        StagePlayback.Route(actor,frame+1,out var next,out _);
        StagePlayback.Route(actor,frame+ahead,out var future,out _);
        StagePlayback.Route(actor,frame+ahead+1,out var after,out _);
        float speed=Vector3.ProjectOnPlane(next-p,Vector3.up).magnitude*fps;
        float futureSpeed=Vector3.ProjectOnPlane(after-future,Vector3.up).magnitude*fps;
        if(speed<.035f && futureSpeed<.035f){
            prior.weight=Mathf.Max(0,prior.weight-dt/.16f);
            if(prior.take==null || prior.weight==0)return default;
            prior.time=Mathf.Min(prior.time+dt,prior.take.End);return prior;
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
        float predicted=prior.take==null?0:Mathf.Min(prior.time+dt,prior.take.End);
        bool same=prior.take!=null && prior.take.group==group;
        bool continuing=same && predicted<prior.take.End-.05f && (frame-prior.since)<Math.Max(1,Mathf.RoundToInt(.22f*fps));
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
    internal float Weight=>active.weight;
    internal void Apply()
    {
        if(active.from!=null)active.from.Apply(active.fromTime,active.weight);
        active.take.Apply(active.time,active.weight*(active.from==null?1:active.blend));
    }
}
