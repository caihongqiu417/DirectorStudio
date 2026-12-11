using System;
using System.Collections.Generic;
using System.IO;
using System.Threading;
using System.Threading.Tasks;
using UnityEngine;
using UnityEngine.Playables;

public sealed partial class StagePlayback
{
    internal void InvalidateWalkingRoutes()
    {
        combatPaths.Clear();
        foreach(var view in actors.Values)view.terrainMocap.InvalidateRoute();
    }
    internal Task<SolvedWalk> BeginWalkSolve(CastActor actor,ActorRoutePlanner plan,int start,int end,int fps,
        IReadOnlyList<ProjectMotion> gait,CancellationToken token)
    {
        if(!actors.TryGetValue(actor.id,out var view) || view.retarget==null || !view.terrainFeet.Available)
            throw new InvalidOperationException("保存步态需要已映射双腿的演员。");
        var solve=view.terrainMocap.CaptureSolve(actor,view.retarget,plan,start,end,fps,view.terrainFeet.FootSupportRadius,gait,token);
        return Task.Run(solve,token);
    }
    internal void FitWalkRecording(DirectorProject scene,CastActor actor,SolvedWalk walk)
    {
        if(!actors.TryGetValue(actor.id,out var view))throw new InvalidOperationException("找不到用于求解落脚的演员。");
        view.terrainFeet.FitRecording(actor,view.retarget,walk,frame=>new StageWalkGround(scene.StageAt(frame),groundSet,frame));
    }
    public static string[] BvhRoles=>ActorMotionRetarget.Roles;
    internal ActorMotionRetarget.Binding BindRehearsal(CastActor actor,ProjectMotion motion)
    {
        return new ActorMotionRetarget.Binding(actors[actor.id].retarget,MotionBvhMedia.Get(motion.asset),motion.joints);
    }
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
        internal Vector3 leftSupportOffset,rightSupportOffset;
        internal Vector2 footSupportWeight;
        internal Vector2 footClearance;
        internal float footCaptureWeight;
        internal readonly TerrainMocapMatcher terrainMocap=new TerrainMocapMatcher();
        readonly List<WeightedAction> orderedSources=new List<WeightedAction>();
        static float CueWeight(ActionCue cue,int elapsed)
        {
            if(elapsed<0 || cue.length<1 || elapsed>=cue.length+Math.Max(0,cue.blend))return 0;
            if(cue.blend<=0)return 1;
            return elapsed<cue.length?Mathf.Clamp01((float)elapsed/cue.blend):1-Mathf.Clamp01((float)(elapsed-cue.length)/cue.blend);
        }
        bool HasNative(string key)=>externalRig!=null?Array.IndexOf(externalRig.clips,key)>=0:asset.FindClip(key)!=null;
        void SampleTimeline(CastActor actor,int frame,int fps,float speed)
        {
            if(!string.IsNullOrEmpty(previewFightId)){
                var move=FightLibrary.Find(previewFightId);
                if(move!=null){
                    try{
                        var clip=FightClipFor(move);
                        SampleNative(actor,frame,fps,0,false);
                        retarget.Begin();
                        clip.binding.Blend(actionPreviewTime,1f,ActionRegion.FullBody,0);
                        retarget.Write();
                    }catch(System.Exception){}
                    return;
                }
            }
            orderedSources.Clear();leftSupportOffset=rightSupportOffset=Vector3.zero;footSupportWeight=Vector2.zero;
            footClearance=Vector2.zero;footCaptureWeight=0;
            bool hasExternal=false,hasNative=false,manual=false;
            bool terrainBase=false;
            terrainMocap.ResetSelection();
            bool previewing=actionPreview!=null;
            if(!previewing){
                motionState=default;
                if(actor.motionMatching)terrainBase=terrainMocap.Select(actor,retarget,frame,fps,terrainFeet.FootSupportRadius,out motionState);
            }
            // 动作子轨被隐藏：不应用任何动作片段（走位与步态照常）。
            int actionCount=actor.IsSubTrackMuted("action")?0:actor.actions.Count;
            int cueCount=previewing?1:actionCount+combatActions.Count;
            for(int i=0;i<cueCount;i++){
                ActionCue cue;int elapsed;float weight;
                if(previewing){cue=actionPreview;elapsed=0;weight=1f;}
                else{
                    cue=i<actionCount?actor.actions[i]:combatActions[i-actionCount];
                    elapsed=frame-cue.start;weight=cue.Weight*CueWeight(cue,elapsed);
                    if(weight<=0)continue;
                }
                // 演员沿路径发生实际位移时，低速静态架势（如持剑待机）自动转为仅覆盖上半身，避免锁死双腿造成滑步
                var effectiveRegion=cue.Region;
                if(!previewing && speed>.035f && effectiveRegion==ActionRegion.FullBody && !combatActions.Contains(cue) && cue.speed<.45f)
                    effectiveRegion=ActionRegion.UpperBody;
                if(!Supports(effectiveRegion))continue;
                var sample=new WeightedAction{cue=cue,effectiveRegion=effectiveRegion,weight=weight,order=i,fromCombat=!previewing && i>=actor.actions.Count,time=previewing?actionPreviewTime:(float)ActionTiming.Seconds(cue,elapsed,fps)};
                if(MotionBvhMedia.IsReference(cue.clip)){
                    sample.external=retarget.Find(cue.clip);
                    if(!sample.external.available)continue;
                    if(cue.trimSourceEnd)sample.time=Mathf.Min(sample.time,cue.sourceEndSeconds);
                    hasExternal=true;manual|=effectiveRegion==ActionRegion.FullBody || effectiveRegion==ActionRegion.RootAndLegs;
                }else{
                    if(!HasNative(cue.clip))continue;
                    hasNative=true;manual|=effectiveRegion==ActionRegion.FullBody || effectiveRegion==ActionRegion.RootAndLegs;
                }
                orderedSources.Add(sample);
            }
            orderedSources.Sort(WeightedAction.Compare);
            if(!hasExternal && !terrainBase && fightPose==null){
                SampleNative(actor,frame,fps,speed,true);
                if(manual)motionState.manualOverride=true;
                return;
            }
            if(terrainBase)speed=0; // 导入演员先取中立待机，再混入实测步态。

            // 先得到这一帧走位/源模型带来的基础姿势。没有与 BVH 重叠的原生片段时只求值一次。
            SampleNative(actor,frame,fps,speed,false);
            retarget.Begin();
            if(terrainBase){
                terrainMocap.Apply(retarget);
                if(!actor.keepSourceFeet && terrainMocap.TryGetSupport(out var tl,out var tr,out var tw,out var tc)){
                    float legacy=terrainMocap.LegacyBlend;
                    leftSupportOffset=tl*legacy;rightSupportOffset=tr*legacy;footSupportWeight=tw*legacy;footClearance=tc*legacy;footCaptureWeight=terrainMocap.Weight;
                }
            }
            foreach(var sample in orderedSources){
                var region=sample.effectiveRegion!=ActionRegion.Legacy?sample.effectiveRegion:sample.cue.Region;
                if(!actor.keepSourceFeet && (region==ActionRegion.FullBody || region==ActionRegion.RootAndLegs || region==ActionRegion.Legs)){
                    Vector3 left=Vector3.zero,right=Vector3.zero;Vector2 weight=Vector2.zero;
                    Vector2 clearance=Vector2.zero;
                    bool measured=sample.external!=null && sample.external.SupportOffsets(sample.time,sample.cue.sourceYawDegrees,out left,out right,out weight,out clearance);
                    footClearance=Vector2.Lerp(footClearance,clearance,sample.weight);
                    footCaptureWeight=Mathf.Lerp(footCaptureWeight,measured?1:0,sample.weight);
                    footSupportWeight=Vector2.Lerp(footSupportWeight,weight,sample.weight);
                    leftSupportOffset=Vector3.Lerp(leftSupportOffset,left,sample.weight);
                    rightSupportOffset=Vector3.Lerp(rightSupportOffset,right,sample.weight);
                }
                if(sample.external!=null)sample.external.Blend(sample.time,sample.weight,region,sample.cue.sourceYawDegrees);
                else if(SampleSingleNative(sample.cue.clip,sample.time))retarget.BlendNative(sample.weight,region);
            }
            // 单独采样原生片段会触及脸、手指和服装。恢复完整的原生合成后，仅覆盖有 BVH 映射的身体骨。
            if(hasNative)SampleNative(actor,frame,fps,speed,true);
            if(fightPose!=null)ApplyFightPose();
            retarget.Write();
            if(terrainBase && terrainMocap.Weight>0f && !actor.keepSourceFeet){
                float weight=terrainMocap.Weight;
                foreach(var sample in orderedSources){
                    var region=sample.effectiveRegion!=ActionRegion.Legacy?sample.effectiveRegion:sample.cue.Region;
                    if(region==ActionRegion.FullBody || region==ActionRegion.RootAndLegs || region==ActionRegion.Legs)weight*=1-sample.weight;
                }
                terrainFeet.AlignWalkingSupport(weight,motionState.leftContact||motionState.rightContact);
            }
            if(manual)motionState.manualOverride=true;
        }
        bool SampleSingleNative(string name,float seconds)
        {
            if(externalRig!=null)return externalAnimation.SampleClip(name,seconds);
            var clip=asset.FindClip(name);if(clip==null)return false;
            BeginNativeLayers();body.Add(clip,seconds,1);EvaluateNativeLayers();return true;
        }
    }
}
