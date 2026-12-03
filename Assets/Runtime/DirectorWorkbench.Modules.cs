using System;
using System.Linq;
using UnityEngine;

public sealed partial class DirectorWorkbench
{
    bool m_ModulesOpen,m_ShowSockets=true;
    string m_ModuleSource,m_ModuleTarget,m_ModuleOther,m_Replacement,m_InspectSocket,m_InspectModule;
    float m_ModuleGrid=.5f;int m_ModuleCorner;
    void ModulePalette(DirectorDeskColumn c)
    {
        if(B(c.Row(27),m_ModulesOpen?"收起模块布景":"＋ 模块布景",m_ModulesOpen))m_ModulesOpen=!m_ModulesOpen;
        if(!m_ModulesOpen)return;
        for(int i=0;i<PropSockets.Modules.Length;i+=2){Rect row=c.Row(27);for(int j=0;j<2 && i+j<PropSockets.Modules.Length;j++){
            string asset=PropSockets.Modules[i+j];if(B(Part(row,j,2),PropSockets.Title(asset)))AddProp(asset,PropSockets.Title(asset));}}
    }
    void ModuleInspector(DirectorDeskColumn c,StageProp p)
    {
        var points=PropSockets.For(p.asset);bool module=Array.IndexOf(PropSockets.Modules,p.asset)>=0;
        if(m_InspectModule!=p.id){m_InspectModule=p.id;m_Replacement=p.asset;m_InspectSocket=null;m_ModuleSource=null;}
        if(module){
            if(Array.IndexOf(PropSockets.Modules,m_Replacement)<0)m_Replacement=p.asset;
            Choose(c,"替换构件",m_Replacement,PropSockets.Modules,PropSockets.Title,s=>m_Replacement=s);
            if(m_Replacement!=p.asset && B(c.Row(28),"替换并保留道具编号"))Commit("替换布景构件",()=>p.asset=m_Replacement);
        }
        if((module||PropGlb.IsReference(p.asset)) && B(c.Row(27),"用外部模型替换此件"))m_App.ReplacePropModel(p);
        if(points.Count==0)return;
        Section(c,"接点与拼装");if(B(c.Row(26),"在画面显示接点",m_ShowSockets))m_ShowSockets=!m_ShowSockets;
        if(!points.Any(s=>s.id==m_InspectSocket))m_InspectSocket=points[0].id;
        Choose(c,"查看局部接点",m_InspectSocket,points.Select(s=>s.id).ToArray(),id=>points.First(s=>s.id==id).label+" · "+id,id=>m_InspectSocket=id);
        var inspected=points.First(s=>s.id==m_InspectSocket);
        Small(c,"位置（米） "+inspected.position.ToString("0.##"));Small(c,"方向 "+inspected.forward.ToString("0.##"));
        if(!points.Any(s=>s.join)) return;
        var grid=new[]{"0.25","0.5","1","2"};var units=System.Globalization.CultureInfo.InvariantCulture;
        Choose(c,"水平网格",m_ModuleGrid.ToString(units),grid,s=>s+" 米",s=>m_ModuleGrid=float.Parse(s,units));
        var line=c.Row(28);
        if(B(Part(line,0,2),"吸附网格"))Commit("对齐水平网格",()=>{var pos=p.position;pos.x=Mathf.Round(pos.x/m_ModuleGrid)*m_ModuleGrid;pos.z=Mathf.Round(pos.z/m_ModuleGrid)*m_ModuleGrid;p.position=pos;});
        if(B(Part(line,1,2),"旋转 90°"))Commit("旋转布景 90°",()=>{var r=p.rotation;r.y=Mathf.Round(r.y/90)*90+90;p.rotation=r;});
        var candidates=P.props.Where(o=>o.id!=p.id && PropSockets.For(o.asset).Any(s=>s.join)).ToArray();if(candidates.Length==0)return;
        if(!candidates.Any(o=>o.id==m_ModuleOther))m_ModuleOther=candidates[0].id;
        Choose(c,"连接到",m_ModuleOther,candidates.Select(o=>o.id).ToArray(),id=>candidates.First(o=>o.id==id).name,id=>m_ModuleOther=id);
        var other=candidates.First(o=>o.id==m_ModuleOther);
        string SelectSocket(string label,string asset,string selected){
            var sockets=PropSockets.For(asset).Where(s=>s.join).ToArray();
            if(!sockets.Any(s=>s.id==selected))selected=sockets[0].id;
            Choose(c,label,selected,sockets.Select(s=>s.id).ToArray(),id=>sockets.First(s=>s.id==id).label,id=>selected=id);
            return selected;
        }
        m_ModuleSource=SelectSocket("此件的拼口",p.asset,m_ModuleSource);
        m_ModuleTarget=SelectSocket("对方的拼口",other.asset,m_ModuleTarget);
        Choose(c,"接合转角",m_ModuleCorner.ToString(),new[]{"0","1","2","3"},s=>(int.Parse(s)*90)+"°",s=>m_ModuleCorner=int.Parse(s));
        if(B(c.Row(29),"按两个拼口对齐"))Commit("吸附到 "+other.name,()=>PropSockets.Snap(p,m_ModuleSource,other,m_ModuleTarget,m_ModuleCorner));
    }
    void ModuleOverlay()
    {
        if(!m_ShowSockets||m_View!=View.Prop||Prop==null||m_App.Playing||Cam==null||Event.current.type!=EventType.Repaint)return;
        foreach(var socket in PropSockets.For(Prop.asset)){
            if(!m_App.TrySocketPose(Prop.id,socket.id,out var p,out var forward))continue;var v=Cam.WorldToViewportPoint(p);
            if(v.z<=Cam.nearClipPlane||v.x<0||v.x>1||v.y<0||v.y>1)continue;
            float x=m_Film.x+v.x*m_Film.width,y=m_Film.y+(1-v.y)*m_Film.height;
            var color=socket.join?new Color(.42f,.84f,1):new Color(1,.78f,.30f);Fill(new Rect(x-4,y-1,8,2),color);Fill(new Rect(x-1,y-4,2,8),color);
            var tip=Cam.WorldToViewportPoint(p+forward*.16f);
            var d=new Vector2((tip.x-v.x)*m_Film.width,-(tip.y-v.y)*m_Film.height);
            if(tip.z>0 && d.sqrMagnitude>4 && m_Film.Contains(new Vector2(x+d.x,y+d.y))){
                var saved=GUI.matrix;GUIUtility.RotateAroundPivot(Mathf.Atan2(d.y,d.x)*Mathf.Rad2Deg,new Vector2(x,y));
                Fill(new Rect(x,y-1,d.magnitude,2),color);Fill(new Rect(x+d.magnitude-2,y-2,4,4),color);GUI.matrix=saved;
            }
            var label=new Rect(Mathf.Clamp(x+5,m_Film.x,m_Film.xMax-82),Mathf.Clamp(y-18,m_Film.y,m_Film.yMax-18),82,18);Text(label,socket.label,m_Skin.Small);
        }
    }
}

public sealed partial class DirectorApp
{
    public bool TrySocketPose(string id,string socket,out Vector3 position,out Vector3 forward) => scenery.TryGetSocketPose(id,socket,out position,out forward);
    public void ReplacePropModel(StageProp prop)
    {
        if(prop==null)return;
        string id=prop.id;
        ChooseModel("替换布景模型",result=>{
            var current=Project.props.Find(p=>p.id==id);
            if(current==null){Status="原道具已移除";return;}
            string asset=PropGlb.Import(result.glbPath);
            Edit("替换道具模型",()=>current.asset=asset);
        });
    }
}
