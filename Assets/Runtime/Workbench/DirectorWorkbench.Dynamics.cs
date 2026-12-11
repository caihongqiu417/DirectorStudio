using System;
using System.Collections.Generic;
using UnityEngine;

public sealed partial class DirectorApp
{
    public List<Vector3>[] SampleMotionTrails(string actor,string[] joints,int first,int end,int step)
    {
        var result=new List<Vector3>[joints.Length];for(int i=0;i<joints.Length;i++)result[i]=new List<Vector3>();
        if(Exporting||Tracing)return result;
        StopPlayback();
        try
        {
            for(int f=first;f<=end;f+=step)
            {
                EvaluateScene(Project,f);
                for(int i=0;i<joints.Length;i++)
                    if(Stage.TryGetPoseJoint(actor,joints[i],out var pos,out _))result[i].Add(pos);
            }
        }
        finally{EvaluateScene(Project,Frame);}
        return result;
    }
}

public sealed partial class DirectorWorkbench
{
    readonly string[] m_TrailJoints={"Head","Pelvis","LeftHand","RightHand","LeftFoot","RightFoot"};
    readonly Color[] m_TrailColors={new Color(.98f,.81f,.37f),new Color(.84f,.78f,.72f),new Color(.35f,.9f,.77f),new Color(.36f,.7f,1),new Color(.97f,.49f,.61f),new Color(.72f,.55f,.97f)};
    string m_TrailActor="";
    List<Vector3>[] m_Trails;
    int m_TimingPoint=-1;
    bool m_DragTiming;
    int m_TimingControl;

    static void Segment(Vector2 a,Vector2 b,float width,Color color)
    {
        if(Event.current.type!=EventType.Repaint)return;
        // 保留当前滚动面板的裁切原点和系统 DPI。直接旋转 GUI.matrix 会把线移出属性面板。
        var delta=b-a;
        if(Mathf.Abs(delta.y)<.5f){Fill(new Rect(Mathf.Min(a.x,b.x),a.y-width*.5f,Mathf.Max(width,Mathf.Abs(delta.x)),width),color);return;}
        if(Mathf.Abs(delta.x)<.5f){Fill(new Rect(a.x-width*.5f,Mathf.Min(a.y,b.y),width,Mathf.Max(width,Mathf.Abs(delta.y))),color);return;}
        int steps=Mathf.CeilToInt(Mathf.Max(Mathf.Abs(delta.x),Mathf.Abs(delta.y))/2f);
        var step=delta/steps;
        for(int i=0;i<steps;i++){
            var p=a+i*step;
            Fill(new Rect(Mathf.Min(p.x,p.x+step.x)-width*.5f,Mathf.Min(p.y,p.y+step.y)-width*.5f,
                Mathf.Abs(step.x)+width,Mathf.Abs(step.y)+width),color);
        }
    }
    void MotionDisplay(DirectorDeskColumn c,CastActor actor)
    {
        SilhouetteControls(c,actor);
        var buttons=c.Row(27);
        if(B(Part(buttons,0,2),"采样关节轨迹"))
        {
            m_TrailActor=actor.id;
            m_Trails=m_App.SampleMotionTrails(actor.id,m_TrailJoints,Mathf.Max(0,Frame-P.fps/2),Mathf.Min(Last,Frame+P.fps/2),Mathf.Max(1,P.fps/24));
        }
        if(B(Part(buttons,1,2),"隐藏轨迹"))m_Trails=null;
        if(m_Trails!=null&&m_TrailActor==actor.id)
        {
            var r=c.Row(20);string[] names={"头","骨盆","左手","右手","左脚","右脚"};
            for(int i=0;i<names.Length;i++)
            {
                var cell=DirectorDeskColumn.Part(r,i,names.Length,1);Fill(new Rect(cell.x,cell.y,cell.width,2),m_TrailColors[i]);
                Text(cell,names[i],m_Skin.Small);
            }
        }
    }
    void TrailOverlay()
    {
        if(Event.current.type!=EventType.Repaint || Cam==null || m_Trails==null || m_View!=View.Cast || Actor?.id!=m_TrailActor)return;
        for(int i=0;i<m_Trails.Length;i++)
        {
            bool had=false;Vector2 prev=Vector2.zero;
            foreach(var sample in m_Trails[i])
            {
                var v=Cam.WorldToViewportPoint(sample);
                if(v.z<=Cam.nearClipPlane||v.x<0||v.x>1||v.y<0||v.y>1){had=false;continue;}
                var p=new Vector2(m_Film.x+v.x*m_Film.width,m_Film.y+(1-v.y)*m_Film.height);
                if(had)Segment(prev,p,1.4f,m_TrailColors[i]);
                Fill(new Rect(p.x-1.4f,p.y-1.4f,2.8f,2.8f),m_TrailColors[i]);prev=p;had=true;
            }
        }
    }

    void TimingGraph(DirectorDeskColumn c,ActionCue cue)
    {
        Section(c,"动作动感");
        TimingCurveControls(c,cue.timing,keys=>cue.timing=keys,cue.start,cue.length);
    }
    void TimingCurveControls(DirectorDeskColumn c,List<ActionTimingPoint> saved,Action<List<ActionTimingPoint>> write,int start,int length)
    {
        var first=c.Row(28);
        if(B(Part(first,0,3),"匀速"))Commit("恢复匀速",()=>write(new List<ActionTimingPoint>()));
        if(B(Part(first,1,3),"蓄力"))Commit("调整蓄力与释放",()=>write(new List<ActionTimingPoint>{
            new ActionTimingPoint(.39f,.17f),new ActionTimingPoint(.54f,.18f),new ActionTimingPoint(.74f,.83f)}));
        if(B(Part(first,2,3),"缓停"))Commit("动作渐停",()=>write(new List<ActionTimingPoint>{new ActionTimingPoint(.34f,.62f),new ActionTimingPoint(.72f,.92f)}));

        var keys=saved??new List<ActionTimingPoint>();var graph=c.Row(103);Fill(graph,DirectorWorkbenchSkin.Well);
        Vector2 ScreenPoint(float x,float y)=>new Vector2(graph.x+5+(graph.width-10)*x,graph.yMax-5-(graph.height-10)*y);
        var prev=ScreenPoint(0,0);
        for(int i=1;i<=32;i++){float t=i/32f;var p=ScreenPoint(t,ActionTiming.SourceProgress(keys,t));Segment(prev,p,1.7f,DirectorWorkbenchSkin.Accent);prev=p;}
        for(int i=0;i<keys.Count;i++){var p=ScreenPoint(keys[i].time,keys[i].source);Fill(new Rect(p.x-4,p.y-4,8,8),i==m_TimingPoint?DirectorWorkbenchSkin.Gold:DirectorWorkbenchSkin.Accent);}
        m_TimingControl=GUIUtility.GetControlID(987172,FocusType.Passive);
        var e=Event.current;
        if(e.type==EventType.MouseDown && e.button==0 && graph.Contains(e.mousePosition))
        {
            m_TimingPoint=-1;float best=13;
            for(int i=0;i<keys.Count;i++){float d=Vector2.Distance(ScreenPoint(keys[i].time,keys[i].source),e.mousePosition);if(d<best){best=d;m_TimingPoint=i;}}
            if(m_TimingPoint>=0){m_App.BeginDrag("修改动作时间曲线");m_DragTiming=true;GUIUtility.hotControl=m_TimingControl;}e.Use();
        }
        if(m_DragTiming && e.type==EventType.MouseDrag && m_TimingPoint>=0 && m_TimingPoint<keys.Count)
        {
            int i=m_TimingPoint;
            float t=(e.mousePosition.x-graph.x-5)/(graph.width-10),s=(graph.yMax-5-e.mousePosition.y)/(graph.height-10);
            keys[i].time=Mathf.Clamp(t,i>0?keys[i-1].time+.001f:.001f,i+1<keys.Count?keys[i+1].time-.001f:.999f);
            keys[i].source=Mathf.Clamp(s,i>0?keys[i-1].source:0,i+1<keys.Count?keys[i+1].source:1);
            m_App.PreviewDrag();e.Use();
        }
        if(m_DragTiming && e.rawType==EventType.MouseUp)
        {m_DragTiming=false;GUIUtility.hotControl=0;m_App.EndDrag();e.Use();}
        Small(c,"横轴 · 时间线　纵轴 · 源动作进度");
        var controls=c.Row(26);
        if(B(Part(controls,0,2),"在播放头加点"))
        {
            float t=Mathf.Clamp01((Frame-start)/(float)Mathf.Max(1,length-1));
            if(t<=.001f||t>=.999f||keys.Exists(k=>Mathf.Abs(k.time-t)<.003f)){Remember("请在动作内部未设点的帧添加。");return;}
            var node=new ActionTimingPoint(t,ActionTiming.SourceProgress(keys,t));
            Commit("加动作时间控制点",()=>{write(keys);keys.Add(node);keys.Sort((a,b)=>a.time.CompareTo(b.time));});m_TimingPoint=keys.IndexOf(node);
        }
        if(B(Part(controls,1,2),"移除所选点")&&m_TimingPoint>=0&&m_TimingPoint<keys.Count){Commit("移除动作时间点",()=>keys.RemoveAt(m_TimingPoint));m_TimingPoint=-1;}
    }
}
