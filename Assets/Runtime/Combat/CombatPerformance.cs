using System;
using System.Collections.Generic;
using UnityEngine;

[Serializable]
public sealed class CombatTakeTiming
{
    public bool enabled,upperBodyOnly;
    public int shoulderDelay;
    public float sourceIn,sourceOut;
    // 收势打点之后仍取原动捕，并在这段时间里渐交给演员的下一层动作。旧工程为零。
    public float settleSeconds;

    // 保留原始时间映射：只移动作品帧上的发出点，不改变该点对应的源姿势。
    public float releaseAnchor = -1f;
    public float authoredSpanSeconds;

    public List<ActionTimingPoint> timing=new List<ActionTimingPoint>();
}

public sealed partial class CombatCue
{
    public CombatTakeTiming attackTiming,reactionTiming;
    internal int PerformanceEnd(int fps)=>Math.Min(86399,recover+Math.Max(
        CombatPerformance.SettleFrames(attackTiming,sourceClip,fps),CombatPerformance.SettleFrames(reactionTiming,reactionClip,fps)));
}

public static class CombatPerformance
{
    internal static int SettleFrames(CombatTakeTiming take,string clip,int fps)=>
        take!=null && take.enabled && !string.IsNullOrEmpty(clip)?Mathf.RoundToInt(Mathf.Clamp(take.settleSeconds,0,86399f/fps)*fps):0;

    public static void SetStyle(CombatCue cue,string style)
    {
        bool storm=style=="storm";
        var attack=cue.attackTiming;var reaction=cue.reactionTiming;
        // 改演出节奏时仍拍导演已剪下的那一段实录。
        cue.attackTiming=new CombatTakeTiming{enabled=true,sourceIn=attack?.sourceIn??0,sourceOut=attack?.sourceOut??0,settleSeconds=attack?.settleSeconds??0,
            upperBodyOnly=attack?.upperBodyOnly??false,releaseAnchor=attack?.releaseAnchor??-1f,authoredSpanSeconds=attack?.authoredSpanSeconds??0f,
            shoulderDelay=storm?3:2,timing=new List<ActionTimingPoint>{
            new ActionTimingPoint(storm?.53f:.40f,storm?.19f:.24f),
            new ActionTimingPoint(storm?.70f:.59f,storm?.80f:.74f)}};
        cue.reactionTiming=new CombatTakeTiming{enabled=true,sourceIn=reaction?.sourceIn??0,sourceOut=reaction?.sourceOut??0,settleSeconds=reaction?.settleSeconds??0,
            upperBodyOnly=reaction?.upperBodyOnly??false,
            shoulderDelay=storm?2:1,timing=new List<ActionTimingPoint>{
            new ActionTimingPoint(.17f,storm?.42f:.34f),new ActionTimingPoint(.53f,storm?.84f:.74f)}};
    }

    internal static float Progress(CombatTakeTiming take,float t)
    {
        return take!=null && take.enabled?ActionTiming.SourceProgress(take.timing,t):Mathf.Clamp01(t);
    }

    internal static float SourceTime(CombatTakeTiming take, int elapsed, int span, int fps,
        float duration, bool shoulders, int releaseAt = -1)
    {
        float t = span > 0 ? Mathf.Clamp01(elapsed / (float)span) : 0f;
        float sourceSpan = span;

        if (take.releaseAnchor > 0f && take.releaseAnchor < 1f && releaseAt > 0 && releaseAt < span)
        {
            // 将新的出手时刻映回原片段的同一姿势，再应用原有节奏曲线。
            t = elapsed <= releaseAt
                ? take.releaseAnchor * Mathf.Clamp01(elapsed / (float)releaseAt)
                : Mathf.Lerp(take.releaseAnchor, 1f, (elapsed - releaseAt) / (float)(span - releaseAt));
            if (take.authoredSpanSeconds > 0f)
            {
                sourceSpan = take.authoredSpanSeconds * fps;
            }
        }

        if (shoulders && sourceSpan > 0f)
        {
            t -= Mathf.Min(.25f, Mathf.Max(0, take.shoulderDelay) / sourceSpan) * Mathf.Sin(t * Mathf.PI);
        }

        float from = Mathf.Clamp(take.sourceIn, 0, duration);
        float to = take.sourceOut > from ? Mathf.Min(take.sourceOut, duration) : Mathf.Min(duration, from + sourceSpan / fps);
        if (elapsed > span)
        {
            return Mathf.Min(duration, to + (elapsed - span) / (float)fps);
        }

        return Mathf.Lerp(from, to, Progress(take, t));
    }
}

public sealed partial class StagePlayback
{
    static float CombatClipDuration(ActorView view,string clip)
    {
        if(string.IsNullOrEmpty(clip))return 0;
        if(MotionBvhMedia.IsReference(clip)){
            var binding=view.retarget.Find(clip);return binding.available?binding.Duration:0;
        }
        return view.externalAnimation!=null?view.externalAnimation.Duration(clip):view.asset.FindClip(clip)?.length??0;
    }

    static void PerformTimedTake(List<ActionCue> clips,CombatTakeTiming take,string clip,int begin,int end,
        int displayedEnd,int sourceFrame,int fps,float duration,float weight,bool splitUpper,float sourceYaw=0,int releaseAt=-1)
    {
        void Add(ActionRegion region,bool delayed){
            clips.Add(new ActionCue{clip=clip,start=begin,length=displayedEnd-begin+1,blend=0,layerWeight=weight,
                region=region,speed=0,sourceYawDegrees=sourceYaw,sourceSeconds=CombatPerformance.SourceTime(take,sourceFrame-begin,end-begin,fps,duration,delayed,releaseAt)});
        }
        if(take.upperBodyOnly){Add(ActionRegion.UpperBody,take.shoulderDelay>0);return;}
        if(!splitUpper){Add(ActionRegion.FullBody,false);return;}
        // 同一动作的胸肩另取源时间，胸肩和腿各自与底层混合一次。
        Add(ActionRegion.RootAndLegs,false);
        Add(ActionRegion.UpperBody,true);
    }
}

