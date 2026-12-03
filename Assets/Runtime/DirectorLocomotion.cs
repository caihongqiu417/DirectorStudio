using System;
using System.Collections.Generic;
using UnityEngine;

[Serializable]
public struct MotionCandidate
{
    public int clipIndex,sourceFrame,next;
    public Vector3 left,right,leftVelocity,rightVelocity;
    public bool leftContact,rightContact,stopping;
    public Vector2 near,far;
    public float turn,speed;
}

public struct MotionMatchState
{
    public string clip;
    public int sourceFrame,candidateCount;
    public float cost;
    public bool leftContact,rightContact,manualOverride;
    internal int fromClip,fromFrame;
    internal float blend;
}

/* 走位轨每帧选出一个真实动作源帧。已算到的帧以工程时间缓存，倒拖读取相同选择。 */
public sealed class DirectorLocomotion
{
    struct Choice { public int index,from,start; public float cost; }
    readonly List<Choice> frames=new List<Choice>();
    readonly List<MoveKey> path=new List<MoveKey>();
    Vector3 origin;
    float startYaw;
    int rate;
    bool RouteChanged(CastActor actor,int fps)
    {
        if(rate!=fps || origin!=actor.position || startYaw!=actor.yaw || path.Count!=actor.path.Count)return true;
        for(int i=0;i<path.Count;i++){
            var a=path[i];var b=actor.path[i];
            if(a.frame!=b.frame || a.position!=b.position || a.yaw!=b.yaw || a.ease!=b.ease)return true;
        }
        return false;
    }
    public MotionMatchState At(CastActor actor,CastActorAsset entry,int frame,int fps)
    {
        if(RouteChanged(actor,fps)){
            rate=fps;origin=actor.position;startYaw=actor.yaw;frames.Clear();path.Clear();
            foreach(var k in actor.path)path.Add(new MoveKey{frame=k.frame,position=k.position,yaw=k.yaw,ease=k.ease});
        }
        frame=Math.Max(0,frame);
        while(frames.Count<=frame)frames.Add(Choose(actor,entry.locomotion,frames.Count,fps));
        var choice=frames[frame];var item=entry.locomotion[choice.index];
        var from=choice.from>=0?entry.locomotion[choice.from]:item;
        return new MotionMatchState{clip=entry.clips[item.clipIndex].name,sourceFrame=item.sourceFrame,cost=choice.cost,
            candidateCount=entry.locomotion.Length,leftContact=item.leftContact,rightContact=item.rightContact,
            fromClip=from.clipIndex,fromFrame=from.sourceFrame,blend=choice.from<0?1:Mathf.Clamp01((frame-choice.start+1)/Mathf.Max(1,fps*.10f))};
    }
    static Vector2 Ground(Vector3 v){return new Vector2(v.x,v.z);}
    Choice Choose(CastActor actor,MotionCandidate[] bank,int frame,int fps)
    {
        int quarter=Math.Max(1,Mathf.RoundToInt(fps*.25f)),half=Math.Max(1,Mathf.RoundToInt(fps*.5f));
        StagePlayback.Route(actor,frame,out var p,out float yaw);
        StagePlayback.Route(actor,frame+1,out var next,out _);
        StagePlayback.Route(actor,frame+quarter,out var near,out _);
        StagePlayback.Route(actor,frame+half,out var far,out _);
        StagePlayback.Route(actor,frame+half+1,out var after,out _);
        var intoActor=Quaternion.Euler(0,-yaw,0);
        var qNear=Ground(intoActor*(near-p));var qFar=Ground(intoActor*(far-p));
        var current=Ground(next-p);var future=Ground(after-far);
        float turn=current.sqrMagnitude>1e-8f && future.sqrMagnitude>1e-8f?
            -Vector2.SignedAngle(current,future):0;
        int previous=frame==0?-1:frames[frame-1].index,predicted=previous,elapsed=0;
        if(previous>=0){
            elapsed=frame*24/fps-(frame-1)*24/fps;
            for(int step=0;step<elapsed;step++)predicted=bank[predicted].next;
        }
        float speed=current.magnitude*fps;
        bool braking=speed<.05f || future.magnitude*fps<speed*.85f;
        var best=new Choice{cost=float.PositiveInfinity,from=-1};
        for(int i=0;i<bank.Length;i++){
            var c=bank[i];
            if(!braking && (c.stopping || c.speed<=.001f))continue;
            // 位移按 .14/.25 米、转向按 35 度归一，双脚按 18 厘米与 1.7 米/秒归一。
            float score=(c.near-qNear).sqrMagnitude/(.14f*.14f)+(c.far-qFar).sqrMagnitude/(.25f*.25f);
            float speedError=(c.speed-speed)/.48f;score+=speedError*speedError;
            float angle=(c.turn-turn)/35;score+=.65f*angle*angle;
            if(predicted>=0){
                var desired=bank[predicted];
                score+=.15f*((c.left-desired.left).sqrMagnitude+(c.right-desired.right).sqrMagnitude)/(.18f*.18f);
                score+=.04f*((c.leftVelocity-desired.leftVelocity).sqrMagnitude+(c.rightVelocity-desired.rightVelocity).sqrMagnitude)/(1.7f*1.7f);
                if(c.leftContact!=desired.leftContact)score+=.14f;
                if(c.rightContact!=desired.rightContact)score+=.14f;
                if(i!=predicted)score+=.15f;
            }
            if(score<best.cost){best.index=i;best.cost=score;}
        }
        if(previous>=0 && bank[best.index].clipIndex!=bank[previous].clipIndex){
            best.from=predicted;best.start=frame;
        }else if(frame>0 && frames[frame-1].from>=0 && frame-frames[frame-1].start<fps*.10f){
            best.from=frames[frame-1].from;best.start=frames[frame-1].start;
            for(int i=0;i<elapsed;i++)best.from=bank[best.from].next;
        }
        return best;
    }
}

