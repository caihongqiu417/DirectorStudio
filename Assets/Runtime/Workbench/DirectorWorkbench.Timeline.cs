using System;
using System.Collections.Generic;
using System.Linq;
using UnityEngine;

public sealed partial class DirectorWorkbench
{
    enum Track { None, Ruler, Cut, Camera, Position, Action, Voice, Stage, Pose, Face, Contact, Prop, Wear, FaceCapture, Gaze, Combat }
    sealed class Grip
    {
        internal Track type;
        internal int origin, low, high, current, scaleFrames;
        internal float mouse;
        internal bool editing;
        internal Action<int> write;
    }
    Grip m_Grip;
    int m_TrackControl;
    Rect m_TrackArea;
    readonly List<ActionRegion> actionRows=new List<ActionRegion>();
    bool? m_ExpandedTracks;
    bool ExpandedTracks=>m_ExpandedTracks??((Actor??P.actors.FirstOrDefault())?.gaze?.Count>0);
    float X(int f)=>m_TrackArea.x+m_TrackArea.width*f/Mathf.Max(1,P.duration);
    int FrameAt(float x)=>Mathf.Clamp(Mathf.FloorToInt((x-m_TrackArea.x)/m_TrackArea.width*P.duration),0,Last);
    void Timeline()
    {
        // 时间线接管指针时先退出未确认的试戴，避免随后又用旧区间渲染或写回。
        if(heldDraft!=null&&GUI.enabled&&Down(m_Time))CloseSurfaceGrip();
        Surface(m_Time);Fill(new Rect(m_Time.x,m_Time.y,m_Time.width,1),DirectorWorkbenchSkin.Line);
        var top=new Rect(m_Time.x+9,m_Time.y+5,m_Time.width-18,29);
        if(B(new Rect(top.x,top.y,42,top.height),"回首"))m_App.Seek(0);
        if(B(new Rect(top.x+47,top.y,62,top.height),m_App.Playing?"暂停":"播放",false,true))m_App.TogglePlay();
        Text(new Rect(top.x+117,top.y,179,top.height),Frame+" / "+Last+" f    "+P.fps+" fps",m_Skin.Label);
        bool narrow=top.width<620;
        if(B(new Rect(top.x+258,top.y,narrow?47:84,top.height),narrow?"轨道":ExpandedTracks?"收小轨道":"展开轨道",ExpandedTracks))m_ExpandedTracks=!ExpandedTracks;
        if(B(new Rect(top.x+(narrow?308:345),top.y,64,top.height),"动态审片"))OpenTimelineReview();
        if(P.dialogue.Count>0&&B(new Rect(top.xMax-249,top.y,80,top.height),"试读字幕",showDialoguePreview))showDialoguePreview=!showDialoguePreview;
        if(B(new Rect(top.xMax-164,top.y,78,top.height),"＋ 镜头"))AddShot();
        if(B(new Rect(top.xMax-82,top.y,82,top.height),"＋ 对白"))AddDialogue();
        int labelWidth=64;float ry=top.yMax+5;
        m_TrackArea=new Rect(m_Time.x+labelWidth,ry,m_Time.width-labelWidth-9,m_Time.yMax-ry-5);
        var a=Actor??P.actors.FirstOrDefault();
        int rowCount=7,faceRow=-1,contactRow=-1,propRow=-1,wearRow=-1,captureRow=-1,gazeRow=-1;
        if(a!=null&&(a.face.Count>0||m_View==View.Cast&&m_Tab=="表情"))faceRow=rowCount++;
        if(a?.faceCurves!=null&&a.faceCurves.Count>0)captureRow=rowCount++;
        if(a!=null&&(a.gaze?.Count>0||m_View==View.Cast&&m_Tab=="表情"))gazeRow=rowCount++;
        if(m_Tab=="接触"||(P.contacts?.Count??0)>0||(P.handoffs?.Count??0)>0)contactRow=rowCount++;
        if(m_View==View.Prop&&Prop!=null){
            propRow=rowCount++;
            if(Prop.wear!=null && Prop.wear.Count>0)wearRow=rowCount++;
        }
        int combatRow=P.combatCues.Count>0||m_View==View.Combat?rowCount++:-1;
        int firstLayerRow=rowCount;
        actionRows.Clear();
        if(a!=null)foreach(var q in a.actions)
            if(q.Region!=ActionRegion.FullBody && !actionRows.Contains(q.Region))actionRows.Add(q.Region);
        actionRows.Sort();rowCount+=actionRows.Count;
        float line=Mathf.Min(28,(m_TrackArea.height-21)/rowCount);
        m_TrackControl=GUIUtility.GetControlID(158814,FocusType.Passive);
        Text(new Rect(m_Time.x+7,ry,labelWidth-6,19),"场次帧",m_Skin.Small);
        Fill(new Rect(m_TrackArea.x,ry,m_TrackArea.width,20),DirectorWorkbenchSkin.Well);
        int step=Mathf.Max(1,P.fps);while(step*m_TrackArea.width/P.duration<65)step*=2;
        for(int f=0;f<P.duration;f+=step){float x=X(f);Fill(new Rect(x,ry+13,1,7),DirectorWorkbenchSkin.Line);
            Text(new Rect(x+3,ry-3,50,19),f.ToString(),m_Skin.Small);}
        Rect ruler=new Rect(m_TrackArea.x,ry,m_TrackArea.width,20);
        if(GUI.enabled&&Down(ruler)){m_Grip=new Grip{type=Track.Ruler};GUI.FocusControl(null);m_App.Seek(FrameAt(Event.current.mousePosition.x));Capture();}
        var shots=P.shots.OrderBy(s=>s.start).ToArray();
        string[] names={"镜头","机位","走位","动作","对白","布景","姿势","接触"};
        for(int i=0;i<rowCount;i++){
            var lane=new Rect(m_TrackArea.x,ry+21+i*line,m_TrackArea.width,line-2);
            Fill(lane,i%2==0?DirectorWorkbenchSkin.Well:DirectorWorkbenchSkin.Background);
            if(i==combatRow){
                Text(new Rect(m_Time.x+8,lane.y,labelWidth-9,lane.height),"战斗",m_Skin.Small);
                DrawCombatLane(lane);continue;
            }
            if(i>=firstLayerRow){
                var region=actionRows[i-firstLayerRow];
                Text(new Rect(m_Time.x+8,lane.y,labelWidth-9,lane.height),RegionName(region),m_Skin.Small);
                ActionLane(lane,a,region);
                continue;
            }
            Text(new Rect(m_Time.x+8,lane.y,labelWidth-9,lane.height),i==wearRow?"持握穿戴":i==propRow?"物件动效":i==captureRow?"面捕":i==gazeRow?"视线":i==faceRow?"表情":i==contactRow?"接触":names[i],m_Skin.Small);
            if(i==gazeRow){DrawGazeLane(lane,a);continue;}
            if(i==captureRow){FaceCaptureLane(lane,a);continue;}
            if(i==wearRow){WearLane(lane,Prop);continue;}
            if(i==propRow){PropMotionLane(lane,Prop);if(GUI.enabled&&Down(lane)){m_Grip=new Grip{type=Track.Ruler};m_App.Seek(FrameAt(Event.current.mousePosition.x));Capture();}continue;}
            if(i==6)DrawPoseLane(lane,a);
            if(i==contactRow)DrawContactLane(lane,a);
            if(i==faceRow){
                foreach(var key in a.face){
                    bool selected=m_View==View.Cast&&m_Tab=="表情"&&a.face.IndexOf(key)==m_Face;
                    var marker=Marker(lane,key.frame,VoiceColor,selected);
                    if(GUI.enabled&&Down(marker)){
                        Select(View.Cast,a.id);m_Tab="表情";m_Face=a.face.IndexOf(key);m_App.Seek(key.frame);
                        SetGrip(Track.Face,key.frame,Previous(a.face.Select(k=>k.frame),key.frame,0),
                            Next(a.face.Select(k=>k.frame),key.frame,Last),f=>key.frame=f);
                    }
                }
            }
            if(i==0){for(int j=0;j<shots.Length;j++){var s=shots[j];int end=j+1<shots.Length?shots[j+1].start:P.duration;
                var r=Bar(lane,s.start,end);Color col=m_View==View.Shot&&s==Shot?DirectorWorkbenchSkin.Active:ShotColor;
                Segment(r,s.name,col);
                if(GUI.enabled&&Down(r)){Select(View.Shot,s.id);m_LeftTab="分镜";m_CamKey=-1;m_App.Seek(s.start);
                    int old=s.start,lo=j==0?0:shots[j-1].start+1,hi=j+1<shots.Length?shots[j+1].start-1:Last;
                    int[] original=s.keys.Select(k=>k.frame).ToArray();
                    if(original.Length>0)hi=Mathf.Min(hi,Last-original.Max()+old);
                    SetGrip(Track.Cut,old,lo,hi,f=>{s.start=f;for(int k=0;k<s.keys.Count;k++)s.keys[k].frame=original[k]+f-old;});}}}
            if(i==1){foreach(var s in shots)foreach(var key in s.keys){Rect r=Marker(lane,key.frame,ShotColor,m_View==View.Shot&&Shot==s&&s.keys.IndexOf(key)==m_CamKey);
                if(GUI.enabled&&Down(r)){Select(View.Shot,s.id);m_LeftTab="分镜";m_CamKey=s.keys.IndexOf(key);m_App.Seek(key.frame);
                    SetGrip(Track.Camera,key.frame,Previous(s.keys.Select(k=>k.frame),key.frame,s.start),Next(s.keys.Select(k=>k.frame),key.frame,Last),f=>key.frame=f);}}
                if(GUI.enabled&&RightDown(lane)){int f=FrameAt(Event.current.mousePosition.x);m_App.Seek(f);WriteCameraKey(f);Event.current.Use();}}
            if(i==2&&a!=null){foreach(var key in a.path){Rect r=Marker(lane,key.frame,MoveColor,m_View==View.Cast&&m_Tab=="走位"&&a.path.IndexOf(key)==m_Move);
                if(GUI.enabled&&Down(r)){Select(View.Cast,a.id);m_Move=a.path.IndexOf(key);m_Tab="走位";m_App.Seek(key.frame);
                    SetGrip(Track.Position,key.frame,Previous(a.path.Select(k=>k.frame),key.frame,0),Next(a.path.Select(k=>k.frame),key.frame,Last),f=>key.frame=f);}}
                if(GUI.enabled&&RightDown(lane)){int f=FrameAt(Event.current.mousePosition.x);StagePlayback.Route(a,f,out var pos,out _);m_App.Seek(f);WriteMove(a,pos);Event.current.Use();}}
            if(i==3&&a!=null){ActionLane(lane,a,ActionRegion.FullBody);continue;}
            if(i==4){foreach(var d in P.dialogue){var r=Bar(lane,d.start,d.start+d.length);Segment(r,DialogueLabel(d),VoiceColor);
                if(GUI.enabled&&Down(r)){Select(View.Dialogue,d.id);m_App.Seek(d.start);SetGrip(Track.Voice,d.start,0,Mathf.Max(0,P.duration-d.length),f=>d.start=f);}}}
            if(i==5){foreach(var k in P.stageCues){var r=Marker(lane,k.frame,MoveColor,m_View==View.Stage&&P.stageCues.IndexOf(k)==m_StageCue);
                if(GUI.enabled&&Down(r)){Select(View.Stage);m_StageCue=P.stageCues.IndexOf(k);m_App.Seek(k.frame);SetGrip(Track.Stage,k.frame,
                    Previous(P.stageCues.Select(v=>v.frame),k.frame,0),Next(P.stageCues.Select(v=>v.frame),k.frame,Last),f=>k.frame=f);}}}
            if(GUI.enabled&&Down(lane)){m_Grip=new Grip{type=Track.Ruler};GUI.FocusControl(null);m_App.Seek(FrameAt(Event.current.mousePosition.x));Capture();}
        }
        float cursor=X(Frame);Fill(new Rect(cursor,ry,2,m_TrackArea.height),DirectorWorkbenchSkin.Gold);
        Fill(new Rect(cursor-3,ry,8,5),DirectorWorkbenchSkin.Gold);
        DragTime();
    }
    void ActionLane(Rect lane,CastActor actor,ActionRegion region)
    {
        ActionCue hit=null;
        for(int i=0;i<actor.actions.Count;i++){
            var cue=actor.actions[i];
            if(cue.Region!=region)continue;
            var bar=Bar(lane,cue.start,cue.start+cue.length);
            bool selected=m_View==View.Cast && Actor==actor && m_Tab=="表演" && m_Action==i;
            Segment(bar,ClipName(cue.clip),selected?DirectorWorkbenchSkin.Active:ActColor);
            if(Down(bar))hit=cue;
        }
        if(!GUI.enabled || !Down(lane))return;
        if(hit!=null){
            Select(View.Cast,actor.id);m_Tab="表演";m_Action=actor.actions.IndexOf(hit);m_App.Seek(hit.start);
            SetGrip(Track.Action,hit.start,0,Mathf.Max(0,P.duration-hit.length),f=>hit.start=f);
        }else{m_Grip=new Grip{type=Track.Ruler};GUI.FocusControl(null);m_App.Seek(FrameAt(Event.current.mousePosition.x));Capture();}
    }
    static int Previous(System.Collections.Generic.IEnumerable<int> frames,int at,int fallback)
        =>frames.Where(f=>f<at).Select(f=>f+1).DefaultIfEmpty(fallback).Max();
    static int Next(System.Collections.Generic.IEnumerable<int> frames,int at,int fallback)
        =>frames.Where(f=>f>at).Select(f=>f-1).DefaultIfEmpty(fallback).Min();

    void DrawGazeLane(Rect lane,CastActor actor)
    {
        var cues=actor.gaze?.OrderBy(c=>c.frame).ToArray()??Array.Empty<GazeCue>();
        for(int i=0;i<cues.Length;i++){
            var cue=cues[i];
            int end=i+1<cues.Length?cues[i+1].frame:P.duration;
            var bar=Bar(lane,cue.frame,end);
            string target=cue.target==StagePlayback.CameraGazeTarget?"摄影机":
                string.IsNullOrEmpty(cue.target)?"面向前方":P.actors.Find(a=>a.id==cue.target)?.name??
                P.props.Find(p=>p.id==cue.target)?.name??"目标已移除";
            Segment(bar,target,GazeSelected(actor,cue)?DirectorWorkbenchSkin.Active:MoveColor);
            Fill(new Rect(bar.x,bar.y,2,bar.height),DirectorWorkbenchSkin.Gold);
            if(!GUI.enabled||!Down(bar))continue;
            Select(View.Cast,actor.id);m_Tab="表情";OpenGaze(actor,cue);
            int first=i==0?0:cues[i-1].frame+1;
            int limit=cue.SettleFrames;
            int last=i+1<cues.Length?cues[i+1].frame-1:86399-limit;
            int duration=P.duration;
            SetGrip(Track.Gaze,cue.frame,first,Mathf.Min(last,86399-limit),f=>{
                cue.frame=f;
                P.duration=Mathf.Max(duration,f+limit+1);
            });
        }
        if(GUI.enabled&&Down(lane)){
            m_App.Seek(FrameAt(Event.current.mousePosition.x));
            Select(View.Cast,actor.id);m_Tab="表情";OpenGaze(actor,null);
            Event.current.Use();
        }
    }
    Rect Bar(Rect lane,int start,int end)
    {
        float l=X(Mathf.Clamp(start,0,P.duration)),r=X(Mathf.Clamp(end,0,P.duration));
        return new Rect(l,lane.y+1,Mathf.Max(2,r-l-1),Mathf.Max(5,lane.height-2));
    }
    void Segment(Rect r,string label,Color color)
    {
        Fill(r,color);if(r.width>20)Text(new Rect(r.x+4,r.y,r.width-6,r.height),label,m_Skin.Label);
    }
    Rect Marker(Rect lane,int f,Color color,bool selected)
    {
        float x=X(f),h=Mathf.Min(13,lane.height-3),y=lane.center.y-h/2;
        Fill(new Rect(x-4,y,9,h),selected?DirectorWorkbenchSkin.Gold:color);
        return new Rect(x-6,lane.y,13,lane.height);
    }
    static bool Down(Rect r)=>Event.current.type==EventType.MouseDown&&Event.current.button==0&&r.Contains(Event.current.mousePosition);
    static bool RightDown(Rect r)=>Event.current.type==EventType.MouseDown&&Event.current.button==1&&r.Contains(Event.current.mousePosition);
    void Capture(){GUIUtility.hotControl=m_TrackControl;Event.current.Use();}
    void WearLane(Rect lane,StageProp prop)
    {
        foreach(var cue in prop.wear){
            var bar=Bar(lane,cue.start,cue.end+1);
            var actor=P.actors.Find(a=>a.id==cue.actor);
            Segment(bar,(actor?.name??"演员缺失")+" · "+JointName(cue.joint),cue.id==wearKey?DirectorWorkbenchSkin.Active:MoveColor);
            bool trim=bar.width>=22;
            if(trim){
                Fill(new Rect(bar.x,bar.y,2,bar.height),DirectorWorkbenchSkin.Accent);
                Fill(new Rect(bar.xMax-2,bar.y,2,bar.height),DirectorWorkbenchSkin.Accent);
            }
            if(!GUI.enabled || !Down(bar))continue;
            float x=Event.current.mousePosition.x;
            wearPanel=true;wearKey=cue.id;m_Drafts.Clear();
            int first=0,last=Last;
            var blocking=prop.wear.AsEnumerable();
            if(cue.surfaceGrip)blocking=blocking.Concat(m_App.GripsOnOtherProps(prop,cue.actor,cue.joint));
            foreach(var other in blocking){
                if(other.end<cue.start)first=Mathf.Max(first,other.end+1);
                if(other.start>cue.end)last=Mathf.Min(last,other.start-1);
            }
            if(trim && x<=bar.x+5){
                m_App.Seek(cue.start);SetGrip(Track.Wear,cue.start,first,cue.end,f=>cue.start=f);
            }else if(trim && x>=bar.xMax-5){
                m_App.Seek(cue.end);SetGrip(Track.Wear,cue.end,cue.start,last,f=>cue.end=f);
            }else{
                int length=cue.end-cue.start;
                m_App.Seek(cue.start);SetGrip(Track.Wear,cue.start,first,last-length,f=>{cue.start=f;cue.end=f+length;});
            }
        }
    }
    void SetGrip(Track type,int origin,int lo,int hi,Action<int> setter)
    {
        m_Grip=new Grip{type=type,origin=origin,current=origin,low=lo,high=Mathf.Max(lo,hi),scaleFrames=P.duration,mouse=Event.current.mousePosition.x,write=setter};Capture();
    }
    void DragTime()
    {
        if(m_Grip==null)return;var e=Event.current;
        if(e.type==EventType.MouseDrag){
            if(m_Grip.type==Track.Ruler)m_App.Seek(FrameAt(e.mousePosition.x));
            else{
                int delta=Mathf.RoundToInt((e.mousePosition.x-m_Grip.mouse)/m_TrackArea.width*m_Grip.scaleFrames);
                int target=Mathf.Clamp(m_Grip.origin+delta,m_Grip.low,m_Grip.high);
                if(target!=m_Grip.current){
                    if(!m_Grip.editing){m_App.BeginDrag("移动时间线片段或关键帧");m_Grip.editing=true;}
                    m_Grip.write(target);m_Grip.current=target;m_App.PreviewDrag();m_App.Seek(target);
                }
            }e.Use();
        }else if(e.type==EventType.MouseUp){
            if(m_Grip.editing){m_App.EndDrag();m_Drafts.Clear();}
            m_Grip=null;GUIUtility.hotControl=0;e.Use();
        }
    }
}
