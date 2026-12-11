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

public sealed partial class DirectorWorkbench
{
    string reviewJump="";
    int reviewShownFrame=-1;

    void OpenClipReview()
    {
        m_App.BeginClipReview();
        if(m_App.Reviewing){m_Bare=true;reviewShownFrame=-1;GUI.FocusControl(null);}
    }

    void OpenTimelineReview()
    {
        OpenClipReview();
        if(!m_App.Reviewing || m_App.InCombatRehearsal)return;

        // 成片常在出手时切近景。选中过招再点审片，应当能从起势一路看到收势后的反应。
        if(m_View==View.Combat){
            var cue=P.combatCues.Find(item=>item.id==combatSelection);
            if(cue!=null){
                int lead=Mathf.Max(1,P.fps/2);
                m_App.SetReviewRange(cue.start-lead,cue.PerformanceEnd(P.fps)+lead);
                m_App.Seek(m_App.ReviewIn);
            }
            return;
        }
        if(m_View!=View.Cast || Actor==null)return;

        // 导演选中的表演可以跨过切点。动作、牵引和交接都从准备看到收势。
        int first,last;
        string partner=null;
        if(m_Tab=="表演" && m_Action>=0 && m_Action<Actor.actions.Count){
            var action=Actor.actions[m_Action];
            first=action.start;last=first+action.length-1;
        }else if(m_Tab=="接触" && m_ContactMode=="手部接触"){
            var touch=P.contacts?.Find(q=>q.actor==Actor.id && q.id==m_ContactId);
            if(touch==null)return;
            first=touch.start;last=first+touch.Length-1;
            if(touch.actorTarget)partner=touch.target;
        }else if(m_Tab=="接触" && m_ContactMode=="道具交接"){
            var exchange=P.handoffs?.Find(q=>q.id==m_TransferId && (q.giver==Actor.id || q.receiver==Actor.id));
            if(exchange==null)return;
            first=exchange.frame-exchange.approach;last=exchange.frame+exchange.release;
            partner=Actor.id==exchange.giver?exchange.receiver:exchange.giver;
        }else return;

        DirectorApp.BodyReviewRange(P,Actor.id,partner,ref first,ref last);
        m_App.SetReviewRange(first,last);
        m_App.Seek(m_App.ReviewIn);
    }

    void LeaveClipReview(){m_App.EndClipReview();m_Bare=false;}

    void ClipReviewControls()
    {
        var area=new Rect(0,m_Height-96,m_Width,96);Surface(area);
        float w=Mathf.Min(940,m_Width-32),x=(m_Width-w)/2;
        var header=new Rect(0,area.y-35,m_Width,35);Surface(header);
        float y0=header.y+3;
        if(m_App.PlayblastBusy){
            Text(new Rect(x,y0,w-100,29),m_App.PlayblastProgress,m_Skin.Detail);
            if(B(new Rect(x+w-95,y0,92,27),"取消"))m_App.CancelPlayblast();
            Text(new Rect(x,area.y+18,w,36),"正在按作品帧生成；切入与切出的画格均会保留。",m_Skin.Center);
            return;
        }
        if(B(new Rect(x,y0,135,27),"逐帧生成预演",tip:"按作品帧缓存当前机位，最长边 960 像素，保留选段原声。"))m_App.CacheClipReview();
        float next=x+142;
        if(m_App.PlayblastReady){
            string toggle=m_App.ReviewingSuggestion?(m_App.WatchingPlayblast?"看原表演":"看建议"):(m_App.WatchingPlayblast?"看实时":"看预演");
            if(B(new Rect(next,y0,87,27),toggle,m_App.WatchingPlayblast))
                m_App.SwitchPlayblast(!m_App.WatchingPlayblast);
            if(B(new Rect(next+91,y0,108,27),"保存本段 MP4"))m_App.ChoosePlayblastMovie();
            next+=205;
            if(m_App.WatchingPlayblast){
                if(B(new Rect(next,y0,128,27),"逐格审看 · 静音",m_App.ReviewEveryFrame,
                    tip:"屏幕跟不上作品帧率时，每次仍只前进一个画格。"))m_App.SetReviewEveryFrame(!m_App.ReviewEveryFrame);
                next+=135;
            }
        }
        string context=m_App.WatchingPlayblast?(m_App.ReviewingSuggestion?"改演建议　":"缓存 ")+m_App.CachedFrames+" 帧":"实时视口";
        Text(new Rect(next,y0,Mathf.Max(1,x+w-next),29),m_App.PlayblastIssue.Length==0?
            context+"　·　本轮播放跳过 "+m_App.ReviewSkipped+" 帧":m_App.PlayblastIssue,m_Skin.Detail);
        float y=area.y+7;
        var row=new Rect(x,y,w,30);
        const float nameWidth=198;
        Text(new Rect(x,y,nameWidth,row.height),"选段 "+m_App.ReviewIn+"–"+m_App.ReviewOut+" f　"+P.fps+" fps",m_Skin.Detail);
        if(B(new Rect(x+nameWidth,y,72,30),"整片"))m_App.SetReviewRange(0,Last);
        if(B(new Rect(x+nameWidth+76,y,78,30),"当前镜头"))m_App.UseReviewShot();
        if(B(new Rect(x+nameWidth+158,y,80,30),"设为入点"))m_App.SetReviewRange(Frame,Mathf.Max(Frame,m_App.ReviewOut));
        if(B(new Rect(x+nameWidth+242,y,80,30),"设为出点"))m_App.SetReviewRange(Mathf.Min(Frame,m_App.ReviewIn),Frame);
        var scrub=new Rect(x+nameWidth+332,y+5,w-nameWidth-333,20);
        int f=Mathf.RoundToInt(GUI.HorizontalSlider(scrub,Frame,0,Mathf.Max(1,Last)));
        if(f!=Frame)m_App.Seek(f);
        float lo=Mathf.Lerp(scrub.x+4,scrub.xMax-4,m_App.ReviewIn/(float)Mathf.Max(1,Last));
        float hi=Mathf.Lerp(scrub.x+4,scrub.xMax-4,m_App.ReviewOut/(float)Mathf.Max(1,Last));
        Fill(new Rect(lo,scrub.yMax+1,Mathf.Max(1,hi-lo),2),DirectorWorkbenchSkin.Accent);
        var actions=new Rect(x,y+38,w,34);
        if(B(Part(actions,0,8),"上一帧"))m_App.ReviewStep(-1);
        if(B(Part(actions,1,8),"下一帧"))m_App.ReviewStep(1);
        if(B(Part(actions,2,8),m_App.Playing?"暂停":"播放选段",false,true))m_App.TogglePlay();
        if(B(Part(actions,3,8),"原速",!m_App.ReviewHalf))m_App.SetReviewHalf(false);
        if(B(Part(actions,4,8),"半速",m_App.ReviewHalf))m_App.SetReviewHalf(true);
        if(B(Part(actions,5,8),"循环",m_App.ReviewLoop))m_App.ReviewLoop=!m_App.ReviewLoop;
        const string field="reviewExactFrame";
        var jump=Part(actions,6,8);
        if(GUI.GetNameOfFocusedControl()!=field&&reviewShownFrame!=Frame){reviewJump=Frame.ToString();reviewShownFrame=Frame;}
        GUI.SetNextControlName(field);
        reviewJump=GUI.TextField(new Rect(jump.x,jump.y,jump.width-42,jump.height),reviewJump,m_Skin.Field);
        bool enter=GUI.GetNameOfFocusedControl()==field&&Event.current.type==EventType.KeyDown&&
            (Event.current.keyCode==KeyCode.Return||Event.current.keyCode==KeyCode.KeypadEnter);
        if(B(new Rect(jump.xMax-40,jump.y,40,jump.height),"到帧")||enter){
            if(int.TryParse(reviewJump,out int destination))m_App.Seek(destination);
            if(enter)Event.current.Use();
            GUI.FocusControl(null);reviewShownFrame=-1;
        }
        if(B(Part(actions,7,8),"返回时间线"))LeaveClipReview();
    }
}
