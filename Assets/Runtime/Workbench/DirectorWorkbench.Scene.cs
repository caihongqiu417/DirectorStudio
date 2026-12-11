using System;
using System.Linq;
using UnityEngine;

public sealed partial class DirectorWorkbench
{
    int m_StageCue=-1;
    Vector2 m_ClipScroll;
    bool m_ShowTrace;
    Texture m_LastTrace;
    string ClipName(string id)
    {
        if(MotionBvhMedia.IsReference(id))return MotionBvhMedia.Settings(P,id)?.name??"外部 BVH 动作";
        switch(id){
            case "Idle":return "待机";case "Walking_A":return "行走 A";case "Walking_B":return "行走 B";
            case "Walking_C":return "行走 C";case "Walking_Backwards":return "后退";
            case "Running_A":return "跑步 A";case "Running_B":return "跑步 B";
            case "Running_Strafe_Left":return "向左侧跑";case "Running_Strafe_Right":return "向右侧跑";
            case "Interact":return "伸手交互";case "PickUp":return "弯身拾取";case "Use_Item":return "使用物品";
            case "Cheer":return "欢呼";case "Sit_Chair_Down":return "坐到椅上";case "Sit_Chair_Idle":return "椅上静坐";case "Sit_Chair_StandUp":return "离椅起身";
            case "Sit_Floor_Down":return "坐到地上";case "Sit_Floor_Idle":return "席地而坐";case "Sit_Floor_StandUp":return "从地面站起";
            case "Lie_Down":return "躺下";case "Lie_Idle":return "平躺";case "Lie_StandUp":return "躺姿起身";
            case "Jump_Start":return "起跳";case "Jump_Full_Short":return "短跳";case "Jump_Full_Long":return "长跳";case "Jump_Land":return "落地";
            default:return string.IsNullOrEmpty(id)?"未选片段":id;
        }
    }
    void ClipDialog(Rect outer)
    {
        var a=Actor;if(a==null||m_Action<0||m_Action>=a.actions.Count){m_Modal=Modal.None;return;}
        string[] clips=m_App.Stage.ClipsFor(a.asset);var selected=a.actions[m_Action];
        var scroll=new Rect(outer.x+14,outer.y+50,outer.width-28,outer.height-105);
        float width=scroll.width-18;int rows=(clips.Length+1)/2;
        m_ClipScroll=GUI.BeginScrollView(scroll,m_ClipScroll,new Rect(0,0,width,rows*37));
        for(int i=0;i<clips.Length;i++){var row=new Rect(0,(i/2)*37,width,32);string clip=clips[i];
            if(B(Part(row,i%2,2),ClipName(clip),selected.clip==clip,false,clip)){
                Commit("已改成"+ClipName(clip),()=>selected.clip=clip);m_Modal=Modal.None;}
        }GUI.EndScrollView();
    }
    void StagePhases(DirectorDeskColumn c)
    {
        Section(c,"场次布景");
        if(B(c.Row(27),"初始布景",m_StageCue<0)){m_StageCue=-1;m_Drafts.Clear();m_App.Seek(0);}
        if(B(c.Row(29),"＋ 从当前帧切换布景")){
            var key=P.stageCues.Find(v=>v.frame==Frame);
            if(key==null){int f=Frame;var src=P.StageAt(f);var settings=JsonUtility.FromJson<StageSettings>(JsonUtility.ToJson(src));
                WeatherPerformance.Sample(src,f-WeatherPerformance.Start(P,f),out settings.hour,out settings.intensity,out settings.rain,out settings.wind);
                settings.weatherKeys=new System.Collections.Generic.List<WeatherKey>();
                Commit("已从第 "+f+" 帧复制可见布景",()=>{
                    var k=new StageCue{frame=f,settings=settings};P.stageCues.Add(k);P.stageCues.Sort((a,b)=>a.frame.CompareTo(b.frame));m_StageCue=P.stageCues.IndexOf(k);});}
            else{m_StageCue=P.stageCues.IndexOf(key);m_Drafts.Clear();}
        }
        foreach(var k in P.stageCues.OrderBy(v=>v.frame).ToArray()){
            int i=P.stageCues.IndexOf(k);string label=k.frame+" f　"+SetName(k.settings.set)+" · "+WeatherName(k.settings.weather);
            if(B(c.Row(25,3),label,m_StageCue==i)){m_StageCue=i;m_Drafts.Clear();m_App.Seek(k.frame);}
        }
        if(m_StageCue>=0&&m_StageCue<P.stageCues.Count&&B(c.Row(25),"移除此切换点")){
            var key=P.stageCues[m_StageCue];Commit("已移除布景切换点",()=>{P.stageCues.Remove(key);m_StageCue=-1;});}
    }
    static string SetName(string key)=>key=="Harbor"?"港口":key=="Cabin"?"小屋":key=="Terrain"?"可塑外景":"摄影棚";
    static string WeatherName(string key)=>key=="Dusk"?"黄昏":key=="Rain"?"雨天":"晴天";
    void TraceTools(Rect top)
    {
        var result=m_App.TracePreview;
        if(result!=m_LastTrace){m_ShowTrace=result!=null;m_LastTrace=result;}
        if(result==null)m_ShowTrace=false;
        float x=top.xMax-93;
        if(result!=null&&m_App.TraceFrame==Frame){
            if(B(new Rect(x-214,top.y+5,95,28),m_ShowTrace?"查看实时":"查看校样",m_ShowTrace))
                m_ShowTrace=!m_ShowTrace;
        }
        if(m_App.Tracing){
            if(B(new Rect(x-114,top.y+5,107,28),"取消校样 "+Mathf.RoundToInt(m_App.TraceProgress*100)+"%"))m_App.CancelTrace();
        }else if(B(new Rect(x-114,top.y+5,107,28),"路径追踪校样")){m_ShowTrace=true;m_App.TraceStill();}
        if(result!=null&&m_ShowTrace&&m_App.TraceFrame==Frame&&Event.current.type==EventType.Repaint)
            GUI.DrawTexture(m_Film,result,ScaleMode.ScaleToFit,false);
    }
}
