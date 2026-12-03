using System;
using System.Collections.Generic;
using System.IO;
using UnityEngine;
using UnityEngine.Playables;

public sealed partial class StagePlayback
{
    public static string[] BvhRoles=>ActorMotionRetarget.Roles;
    public string[] BvhSourcePaths(string key)=>ActorMotionRetarget.Paths(MotionBvhMedia.Get(key));
    public bool CanUseBvh(string actorId,string key,out string summary)
    {
        if(!actors.TryGetValue(actorId??"",out var view)){summary="请先在场内选一位演员。";return false;}
        try{
            var binding=view.retarget.Find(key);summary=binding.summary;return binding.available;
        }catch(Exception e) when(e is IOException || e is InvalidDataException){
            summary="无法读取动作："+e.Message;return false;
        }
    }

    sealed partial class ActorView
    {
        internal readonly ActorMotionRetarget retarget;
        struct SourceCue
        {
            internal ActionCue cue;
            internal float weight,time;
            internal ActorMotionRetarget.Binding external;
            internal int order;
        }
        readonly List<SourceCue> orderedSources=new List<SourceCue>();
        static int SourceOrder(SourceCue a,SourceCue b)
        {
            int layer=a.cue.upperBody.CompareTo(b.cue.upperBody);
            if(layer!=0)return layer;
            int start=a.cue.start.CompareTo(b.cue.start);
            return start!=0?start:a.order.CompareTo(b.order);
        }
        static float CueWeight(ActionCue cue,int elapsed)
        {
            if(elapsed<0 || cue.length<1 || elapsed>=cue.length+Math.Max(0,cue.blend))return 0;
            if(cue.blend<=0)return 1;
            return elapsed<cue.length?Mathf.Clamp01((float)elapsed/cue.blend):1-Mathf.Clamp01((float)(elapsed-cue.length)/cue.blend);
        }
        bool HasNative(string key)=>externalRig!=null?Array.IndexOf(externalRig.clips,key)>=0:asset.FindClip(key)!=null;
        void SampleTimeline(CastActor actor,int frame,int fps,float speed)
        {
            orderedSources.Clear();
            bool hasExternal=false,hasNative=false,manual=false;
            for(int i=0;i<actor.actions.Count;i++){
                var cue=actor.actions[i];int elapsed=frame-cue.start;float weight=CueWeight(cue,elapsed);
                if(weight<=0)continue;
                var sample=new SourceCue{cue=cue,weight=weight,order=i,time=(float)ActionTiming.Seconds(cue,elapsed,fps)};
                if(MotionBvhMedia.IsReference(cue.clip)){
                    sample.external=retarget.Find(cue.clip);
                    if(!sample.external.available)continue;
                    if(cue.trimSourceEnd)sample.time=Mathf.Min(sample.time,cue.sourceEndSeconds);
                    hasExternal=true;manual|=!cue.upperBody;
                }else{
                    if(!HasNative(cue.clip))continue;
                    hasNative=true;
                }
                orderedSources.Add(sample);
            }
            if(!hasExternal){SampleNative(actor,frame,fps,speed,true);return;}

            // 先得到这一帧走位/源模型带来的基础姿势。没有与 BVH 重叠的原生片段时只求值一次。
            SampleNative(actor,frame,fps,speed,false);
            retarget.Begin();
            orderedSources.Sort(SourceOrder);
            foreach(var sample in orderedSources){
                if(sample.external!=null)sample.external.Blend(sample.time,sample.weight,sample.cue.upperBody);
                else if(SampleSingleNative(sample.cue.clip,sample.time))retarget.BlendNative(sample.weight,sample.cue.upperBody);
            }
            // 单独采样原生片段会触及脸、手指和服装。恢复完整的原生合成后，仅覆盖有 BVH 映射的身体骨。
            if(hasNative)SampleNative(actor,frame,fps,speed,true);
            retarget.Write();
            if(manual)motionState.manualOverride=true;
        }
        bool SampleSingleNative(string name,float seconds)
        {
            if(externalRig!=null)return externalAnimation.SampleClip(name,seconds);
            var clip=asset.FindClip(name);if(clip==null)return false;
            body.Begin();upper.Begin();body.Add(clip,seconds,1);body.End(false);upper.End(true);
            layers.SetInputWeight(1,0);graph.Evaluate(0);return true;
        }
    }
}
