using System;
using System.Linq;
using UnityEngine;

public sealed partial class DirectorApp
{
    DirectorProject reviewOwner;
    internal bool Reviewing=>reviewOwner!=null&&Project==reviewOwner;
    internal int ReviewIn{get;private set;}
    internal int ReviewOut{get;private set;}
    internal bool ReviewLoop{get;set;}
    internal bool ReviewHalf{get;private set;}
    float PlayRate=>Reviewing&&ReviewHalf?.5f:1f;

    internal void BeginClipReview()
    {
        if(Exporting||Tracing||RouteRehearsing)return;
        StopPlayback();reviewOwner=Project;ReviewHalf=ReviewLoop=false;PlayblastIssue="";
        if(InCombatRehearsal)SetReviewRange(rehearsalCue.start,rehearsalEnd);
        else UseReviewShot();
    }

    internal void SetReviewRange(int first,int last)
    {
        if(PlayblastBusy)return;
        StopPlayback();
        if(first!=ReviewIn||last!=ReviewOut)DiscardPlayblast();
        ReviewIn=Mathf.Clamp(first,0,Project.duration-1);
        ReviewOut=Mathf.Clamp(last,ReviewIn,Project.duration-1);
        Seek(Mathf.Clamp(Frame,ReviewIn,ReviewOut));
    }

    internal void UseReviewShot()
    {
        var shot=Project.ShotAt(Frame);
        int cut=shot?.start??0;
        int end=Project.shots.Where(s=>s.start>Frame).Select(s=>s.start-1).DefaultIfEmpty(Project.duration-1).Min();
        SetReviewRange(cut,end);
    }

    internal void SetReviewHalf(bool half)
    {
        if(!Reviewing||half==ReviewHalf)return;
        ReviewHalf=half;
        if(Playing){audioPlayer.Stop();AlignPlaybackClock();Evaluate();}
    }

    internal void ReviewStep(int frames)=>Seek(Mathf.Clamp(Frame+frames,ReviewIn,ReviewOut));

    // 接触可能只占两人全身动作中的几帧。审片也包括相交的原动作片段，以及两端半秒的余量。
    internal static void BodyReviewRange(DirectorProject project,string actor,string partner,ref int first,ref int last)
    {
        int start=first,end=last;
        foreach(var performer in project.actors){
            if(performer.id!=actor && performer.id!=partner)continue;
            foreach(var clip in performer.actions){
                int finish=clip.start+clip.length-1;
                if(clip.Region!=ActionRegion.FullBody || clip.start>end || finish<start)continue;
                first=Mathf.Min(first,clip.start);last=Mathf.Max(last,finish);
            }
        }
        int handles=Mathf.Max(1,project.fps/2);
        first=Mathf.Max(0,first-handles);last=Mathf.Min(project.duration-1,last+handles);
    }

    internal void EndClipReview()
    {
        if(!Reviewing)return;
        StopPlayback();
        if(PlayblastBusy)Frame=playblastReturn;
        DiscardPlayblast();reviewOwner=null;
        if(InCombatRehearsal)EndCombatRehearsal();
        Evaluate();
    }

    void AlignPlaybackClock()=>playStart=Time.realtimeSinceStartupAsDouble-Frame/(Project.fps*(double)PlayRate);

    void AdvancePlayback()
    {
        double now=Time.realtimeSinceStartupAsDouble,rate=Project.fps*(double)PlayRate;
        double sourceFrame=(now-playStart)*rate;
        int next=(int)sourceFrame;
        if(WatchingPlayblast&&ReviewEveryFrame&&next>Frame+1){
            // 逐格审看允许慢于墙上时钟；每次呈现只向前走一个作品帧，避免越过接触。
            next=Frame+1;
            sourceFrame=next+(sourceFrame-Math.Floor(sourceFrame));
            playStart=now-sourceFrame/rate;
        }
        bool reviewing=Reviewing||RouteRehearsing;
        int last=RouteRehearsing?routePlayblast.end:Reviewing?ReviewOut:combatPlayEnd>=0?Math.Min(combatPlayEnd,Project.duration-1):Project.duration-1;
        if(reviewing){
            int advancing=Reviewing&&ReviewLoop?next:Math.Min(next,last);
            ReviewSkipped+=Math.Max(0,advancing-Frame-1);
        }
        bool wrap=false;
        if(Reviewing&&next>last&&ReviewLoop){
            // 入、出点均可见。保留帧内余量，长时间循环的回绕不积累掉帧误差。
            double wrapped=ReviewIn+(sourceFrame-ReviewIn)%(last-ReviewIn+1);
            next=(int)wrapped;playStart=now-wrapped/rate;
            audioPlayer.Stop();wrap=true;
        }else if(reviewing?next>last:next>=last){
            // 即使掉帧跨过出点，步态预演也先呈现到达帧，再停止。
            if(!RouteRehearsing||Frame==last)StopPlayback();
            next=last;
        }
        if(next==Frame&&!wrap)return;
        Frame=next;Evaluate();
    }
}

