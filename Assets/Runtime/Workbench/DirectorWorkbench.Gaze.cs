using System;
using System.Collections.Generic;
using System.Linq;
using UnityEngine;

public sealed partial class DirectorWorkbench
{
    CastActor gazeActor;
    GazeCue gazeDraft;
    string gazeOriginalId,gazeIssue;
    bool gazePicking,gazeList;
    int gazeRevision,gazeSample=-1,gazeLast,gazeFirst;
    float gazeClock;
    DirectorProject gazeTrial;
    RenderTexture gazePicture;
    Vector2 gazeTargetsScroll,gazeCuesScroll;

    bool GazeActive=>gazeDraft!=null&&m_View==View.Cast&&m_Tab=="表情"&&Actor==gazeActor;
    bool GazeSelected(CastActor actor,GazeCue cue)=>GazeActive&&actor==gazeActor&&cue!=null&&cue.id==gazeOriginalId;

    // 表情页新建与时间线选中已排视线都经过这个入口。草稿在确认前独立于演员。
    void OpenGaze(CastActor actor,GazeCue cue)
    {
        if(actor==null)return;
        CloseGaze();CloseCapture();Select(View.Cast,actor.id);m_Tab="表情";castSource=false;
        m_App.Seek(cue?.frame??Frame);
        gazeActor=actor;gazeOriginalId=cue?.id;gazeRevision=m_App.Revision;
        gazeDraft=cue==null?new GazeCue{id=DirectorProject.Id(),frame=Frame,
            target=P.actors.FirstOrDefault(a=>a!=actor)?.id??StagePlayback.CameraGazeTarget}:
            JsonUtility.FromJson<GazeCue>(JsonUtility.ToJson(cue));
        gazeIssue="";
    }

    void CloseGaze()
    {
        gazeTrial=null;gazeSample=-1;
        if(gazePicture!=null){RenderTexture.ReleaseTemporary(gazePicture);gazePicture=null;}
        gazeActor=null;gazeDraft=null;gazeOriginalId=null;gazeIssue="";
        gazePicking=gazeList=false;gazeTargetsScroll=gazeCuesScroll=Vector2.zero;
    }

    string GazeName(string id)
    {
        if(string.IsNullOrEmpty(id))return "面向前方";
        if(id==StagePlayback.CameraGazeTarget)return "摄影机";
        return P.actors.Find(a=>a.id==id)?.name??P.props.Find(p=>p.id==id)?.name??"目标已移除";
    }

    void SelectGazeTarget(string id,Vector3 point)
    {
        gazeTrial=null;gazeDraft.target=id;gazeDraft.localPoint=point;
        gazePicking=gazeList=false;gazeIssue="";
    }

    void GazeTargets(DirectorDeskColumn c,CastActor actor)
    {
        var row=c.Row(28);
        if(B(Part(row,0,2),"从列表选目标",gazeList)){gazeList=!gazeList;gazePicking=false;gazeTargetsScroll=Vector2.zero;}
        if(B(Part(row,1,2),gazePicking?"取消画面点选":"在拍摄画面点选",gazePicking)){
            gazePicking=!gazePicking;gazeList=false;gazeTrial=null;gazeIssue="";
            if(gazePicking){m_ShowTrace=false;storyboardView=0;}
        }
        if(gazePicking)MotionMessage(c,"点另一个演员，或点道具表面的具体位置。");
        if(!gazeList)return;
        int n=P.actors.Count-1+P.props.Count+2;
        var list=StartScroll(c.Row(Math.Min(n*27+8,142)),ref gazeTargetsScroll,n*27+8);
        bool Pick(string id,string label)=>B(list.Row(25,2),label,gazeDraft.target==id);
        if(Pick("","面向前方"))SelectGazeTarget("",Vector3.zero);
        if(Pick(StagePlayback.CameraGazeTarget,"摄影机"))SelectGazeTarget(StagePlayback.CameraGazeTarget,Vector3.zero);
        foreach(var other in P.actors)
            if(other!=actor&&Pick(other.id,"演员 · "+other.name))SelectGazeTarget(other.id,Vector3.zero);
        foreach(var prop in P.props)
            if(Pick(prop.id,"道具 · "+prop.name)){
                if(m_App.TryDefaultGazePoint(prop.id,out var center))SelectGazeTarget(prop.id,center);
                else gazeIssue="暂时取不到道具中心，请到拍摄画面点选可见表面。";
            }
        GUI.EndScrollView();
    }

    bool GazeTimes(out string issue)
    {
        bool Value(string key,int fallback,out int value)=>int.TryParse(S(key,fallback.ToString(CI)),out value)&&value>=0;
        if(!Value("gaze-start",gazeDraft.frame,out int frame)||!Value("gaze-shift",gazeDraft.shiftFrames,out int shift)||
           !Value("gaze-delay",gazeDraft.headDelayFrames,out int delay)||!Value("gaze-head",gazeDraft.headFrames,out int head)){
            issue="请填写非负的整数帧数。";return false;
        }
        if(frame+Math.Max((long)shift,(long)delay+head)>=86400){issue="这次转向超出作品第 86399 帧。";return false;}
        if(gazeDraft.frame!=frame||gazeDraft.shiftFrames!=shift||gazeDraft.headDelayFrames!=delay||gazeDraft.headFrames!=head)
            gazeTrial=null;
        gazeDraft.frame=frame;gazeDraft.shiftFrames=shift;gazeDraft.headDelayFrames=delay;gazeDraft.headFrames=head;
        if(gazeActor.gaze!=null&&gazeActor.gaze.Exists(x=>x.id!=gazeOriginalId&&x.frame==frame)){
            issue="这一帧已有视线。请选中原项修改，或另选开始帧。";return false;
        }
        if(gazeDraft.target!=StagePlayback.CameraGazeTarget&&!string.IsNullOrEmpty(gazeDraft.target)&&
            !P.actors.Exists(a=>a!=gazeActor&&a.id==gazeDraft.target)&&!P.props.Exists(p=>p.id==gazeDraft.target)){
            issue="原目标已移除，请重新选择。";return false;
        }
        issue="";return true;
    }

    void GazeBars(DirectorDeskColumn c,bool hasEyes)
    {
        int end=Math.Max(1,gazeDraft.SettleFrames);
        void Bar(string label,int start,int duration,Color color){
            var row=c.Row(20,1);Text(new Rect(row.x,row.y,53,20),label,m_Skin.Small);
            var track=new Rect(row.x+56,row.y+7,row.width-116,6);
            Fill(track,DirectorWorkbenchSkin.Line);
            float x=track.x+track.width*start/end;
            Fill(new Rect(Math.Min(x,track.xMax-2),track.y,Mathf.Max(2,track.width*duration/end),track.height),color);
            Text(new Rect(track.xMax+5,row.y,55,20),"+"+(start+duration)+" 帧",m_Skin.Small);
        }
        if(hasEyes)Bar("眼睛",0,gazeDraft.shiftFrames,MoveColor);
        Bar(gazeDraft.eyesOnly?"头回位":"头跟随",gazeDraft.headDelayFrames,gazeDraft.headFrames,ActColor);
    }

    static void WriteGaze(CastActor actor,GazeCue cue)
    {
        if(actor.gaze==null)actor.gaze=new List<GazeCue>();
        actor.gaze.RemoveAll(x=>x.id==cue.id);
        actor.gaze.Add(JsonUtility.FromJson<GazeCue>(JsonUtility.ToJson(cue)));
        actor.gaze.Sort((a,b)=>a.frame.CompareTo(b.frame));
    }

    void GazeInspector(DirectorDeskColumn c,CastActor actor)
    {
        var title=c.Row(29);
        Text(Part(title,0,2),"排视线",m_Skin.Heading);
        if(B(Part(title,1,2),"返回表情")){CloseGaze();m_RightScroll=Vector2.zero;return;}
        bool rig=m_App.Stage.HasGaze(actor.id,out bool eyes);
        Small(c,"看向　"+GazeName(gazeDraft.target));
        GazeTargets(c,actor);
        var range=c.Row(41);Int(Part(range,0,2),"gaze-start","作品开始帧",gazeDraft.frame);
        bool active=GUI.enabled;GUI.enabled=active&&eyes;
        Int(Part(range,1,2),"gaze-shift","双眼转向 / 帧",gazeDraft.shiftFrames);GUI.enabled=active;
        var follow=c.Row(41);Int(Part(follow,0,2),"gaze-delay","头跟随延迟 / 帧",gazeDraft.headDelayFrames);
        Int(Part(follow,1,2),"gaze-head","头转向 / 帧",gazeDraft.headFrames);
        if(eyes){
            if(B(c.Row(26),gazeDraft.eyesOnly?"仅眼睛 · 已开":"仅眼睛",gazeDraft.eyesOnly)){
                gazeDraft.eyesOnly=!gazeDraft.eyesOnly;gazeTrial=null;
            }
        }else{
            MotionMessage(c,rig?"这个演员使用头骨转向。没有可独立转动的眼骨。":"未找到可驱动的头部或眼骨，请到演员素材检查绑定。");
            if(rig&&gazeDraft.eyesOnly&&B(c.Row(26),"改为头部跟随"))gazeDraft.eyesOnly=false;
        }

        bool valid=GazeTimes(out string issue);
        if(valid)GazeBars(c,eyes);else MotionMessage(c,issue);
        if(!string.IsNullOrEmpty(gazeIssue))MotionMessage(c,gazeIssue);
        var act=c.Row(30);bool was=GUI.enabled;GUI.enabled=was&&valid&&rig&&(!gazeDraft.eyesOnly||eyes);
        if(B(Part(act,0,2),gazeTrial==null?"试演转向":"停止试演",gazeTrial!=null)){
            if(gazeTrial==null)StartGazeTrial();else gazeTrial=null;
        }
        if(B(Part(act,1,2),gazeOriginalId==null?"写入视线":"更新视线",false,true)){
            var cue=gazeDraft;int last=cue.frame+cue.SettleFrames;
            Commit("已写入"+actor.name+"的视线",()=>{WriteGaze(actor,cue);P.duration=Math.Max(P.duration,last+1);});
            OpenGaze(actor,actor.gaze.Find(k=>k.id==cue.id));
        }
        GUI.enabled=was;
        if(gazeOriginalId!=null){
            if(P.shots.Count>=2&&B(c.Row(27),"正反打看反应")){gazeTrial=null;OpenReactionMonitor(actor);return;}
            var edit=c.Row(26);
            if(B(Part(edit,0,2),"在播放头新排")){OpenGaze(actor,null);return;}
            if(B(Part(edit,1,2),"移除这条视线")){
                string id=gazeOriginalId;CloseGaze();Commit("已移除视线",()=>actor.gaze.RemoveAll(k=>k.id==id));return;
            }
        }
        if(actor.gaze!=null&&actor.gaze.Count>0){
            var list=StartScroll(c.Row(Math.Min(92,actor.gaze.Count*26+8)),ref gazeCuesScroll,actor.gaze.Count*26+8);
            foreach(var key in actor.gaze)if(B(list.Row(24,2),key.frame+" 帧　"+GazeName(key.target),key.id==gazeOriginalId))OpenGaze(actor,key);
            GUI.EndScrollView();
        }
    }

    void StartGazeTrial()
    {
        gazePicking=false;gazeIssue="";m_ShowTrace=false;storyboardView=0;
        // 只在导演点试演时复制工程。试演用副本按作品帧求值，保存或撤销不会把它写进去。
        gazeTrial=JsonUtility.FromJson<DirectorProject>(JsonUtility.ToJson(P));
        var actor=gazeTrial.actors.Find(a=>a.id==gazeActor.id);
        WriteGaze(actor,gazeDraft);
        gazeFirst=gazeDraft.frame;
        int settle=gazeFirst+gazeDraft.SettleFrames;
        gazeLast=Math.Min(86399,settle+Math.Max(1,P.fps/2));gazeTrial.duration=Math.Max(gazeTrial.duration,gazeLast+1);
        gazeClock=Time.realtimeSinceStartup;gazeSample=-1;
    }

    bool GazeViewport()
    {
        if(!GazeActive)return false;
        var evt=Event.current;
        if(gazePicking){
            if(GUI.enabled&&evt.type==EventType.MouseDown&&evt.button==0&&m_Film.Contains(evt.mousePosition)){
                var mouse=evt.mousePosition;
                Vector2 uv=new Vector2((mouse.x-m_Film.x)/m_Film.width,1-(mouse.y-m_Film.y)/m_Film.height);
                if(m_App.TryPickGazeTarget(gazeActor.id,uv,out var id,out var point))SelectGazeTarget(id,point);
                else gazeIssue="这里没有可选目标，请点另一位演员或道具表面。";
                evt.Use();
            }
            return true;
        }
        if(gazeTrial==null)return false;
        if(evt.type!=EventType.Repaint)return true;
        int f=Math.Min(gazeLast,gazeFirst+(int)((Time.realtimeSinceStartup-gazeClock)*P.fps));
        if(gazeSample!=f){
            if(gazePicture==null){
                int w=Mathf.Clamp(Mathf.RoundToInt(m_Film.width*m_UIScale),320,1440);
                gazePicture=RenderTexture.GetTemporary(w,Mathf.Max(1,Mathf.RoundToInt(w/P.Aspect)),24,RenderTextureFormat.ARGB32,RenderTextureReadWrite.sRGB);
            }
            try{m_App.RenderGazeTrial(gazeTrial,f,gazePicture);gazeSample=f;}
            catch(Exception e){gazeIssue=e.Message;gazeTrial=null;return false;}
        }
        GUI.DrawTexture(m_Film,gazePicture,ScaleMode.StretchToFill,false);
        var tag=new Rect(m_Film.x+8,m_Film.y+7,131,24);Surface(tag);Text(tag,"　视线试演 · "+f+" 帧",m_Skin.Small);
        return true;
    }
}

public sealed partial class DirectorApp
{
    internal void RenderGazeTrial(DirectorProject trial,int frame,RenderTexture output)
    {
        try{
            EvaluateScene(trial,frame);
            DrawWristCamera(Stage.FilmCamera,output);
        }finally{EvaluateScene(Project,Frame);}
    }
}
