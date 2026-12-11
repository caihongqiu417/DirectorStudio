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

public sealed partial class DirectorWorkbench
{
    bool combatTimingExpanded,combatTimingReaction;

    void CombatPerformanceInspector(DirectorDeskColumn c,CombatCue cue)
    {
        if(cue.useActorPerformance){
            Small(c,"双方沿用演员动作轨。");
            foreach(var actor in P.actors)if(actor.id==cue.attacker || actor.id==cue.defender){
                if(B(c.Row(28),"编辑 "+actor.name+" 的表演")){Select(View.Cast,actor.id);m_Tab="表演";return;}
            }
            return;
        }
        if(B(c.Row(29),"表演打点 · 动捕与收势",combatTimingExpanded))combatTimingExpanded=!combatTimingExpanded;
        if(!combatTimingExpanded)return;
        var row=c.Row(28);
        if(B(Part(row,0,2),"出手",!combatTimingReaction)){combatTimingReaction=false;m_TimingPoint=-1;m_Drafts.Clear();}
        if(B(Part(row,1,2),"接招",combatTimingReaction)){combatTimingReaction=true;m_TimingPoint=-1;m_Drafts.Clear();}
        bool reaction=combatTimingReaction;
        var take=reaction?cue.reactionTiming:cue.attackTiming;
        if(reaction && !string.IsNullOrEmpty(cue.reactionClip) &&
           B(c.Row(28),cue.defenseFromStart?"主动防守 · 从起势帧开始":"接触反应 · 从实际接触开始",cue.defenseFromStart))
            Commit("更改接招的起演时刻",()=>cue.defenseFromStart=!cue.defenseFromStart);
        bool on=take!=null && take.enabled;
        if(B(c.Row(28),on?"曲线打点 · 已开启":"原动作时机 · 启用打点",on)){
            Commit("切换表演打点",()=>{
                if(take==null){
                    take=new CombatTakeTiming{timing=new List<ActionTimingPoint>{
                        new ActionTimingPoint(.4f,.4f),new ActionTimingPoint(.7f,.7f)}};
                    if(reaction)cue.reactionTiming=take;else cue.attackTiming=take;
                }
                take.enabled=!on;
            });return;
        }
        if(!on)return;
        int begin=cue.start;
        if(reaction && !cue.defenseFromStart){
            bool resolved=m_App.Stage.TryGetCombat(cue.id,out var hit) && (hit.kind=="Hit" || hit.kind=="Block");
            begin=resolved?hit.impact:cue.impact;
            Small(c,resolved?"接招从第 "+begin+" 帧接触时开始":"接招在实际命中或格挡时起演");
        }
        TimingCurveControls(c,take.timing,keys=>take.timing=keys,begin,cue.recover-begin+1);
        if(string.IsNullOrEmpty(reaction?cue.reactionClip:cue.sourceClip)){
            Small(c,"曲线控制程序表演。选入动捕后可编辑源区间与肩臂时差。");return;
        }
        row=c.Row(45);Num(Part(row,0,2),"combatTakeIn","源起点 / 秒",take.sourceIn);
        Num(Part(row,1,2),"combatTakeOut","源终点 / 秒",take.sourceOut);
        Small(c,"源终点填 0 时按本片段时长取样。");
        Int(c.Row(45),"combatTakeDelay","肩臂滞后（帧）",take.shoulderDelay);
        Num(c.Row(45),"combatSettle","收势后续演（秒）",take.settleSeconds);
        Small(c,"沿原动捕继续播放，逐渐交回底层表演。填 0 沿用片段内淡出。");
        Apply(c,"更新取样与肩臂时差",()=>{
            float start=F("combatTakeIn",take.sourceIn,0,36000),end=F("combatTakeOut",take.sourceOut,0,36000);
            if(end>0 && end<=start)throw new ArgumentException("源终点应晚于起点，或填 0 由片段决定。");
            take.sourceIn=start;take.sourceOut=end;take.shoulderDelay=I("combatTakeDelay",take.shoulderDelay,0,12);
            take.settleSeconds=F("combatSettle",take.settleSeconds,0,(86399-cue.recover)/(float)P.fps);
            P.duration=Math.Max(P.duration,cue.PerformanceEnd(P.fps)+1);
        });
        if(B(c.Row(26),"只覆盖上身 · 保留底层步态",take.upperBodyOnly))
            Commit("切换表演影响范围",()=>take.upperBodyOnly=!take.upperBodyOnly);
    }
}
