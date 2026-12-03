using UnityEngine;

public sealed partial class DirectorWorkbench
{
    string m_StudioLight="";
    Vector3 LightingSubject()
    {
        var actor=Actor;
        if(actor==null && P.actors.Count>0)actor=P.actors[0];
        if(actor!=null && m_App.Stage.GetActorBounds(actor.id,out var bounds))return bounds.center;
        return new Vector3(0,1,0);
    }

    StudioLamp CreateLamp(string name,Vector3 local,Color color,float brightness,float radius)
    {
        var origin=LightingSubject();
        var forward=Cam==null?Vector3.forward:Vector3.ProjectOnPlane(Cam.transform.forward,Vector3.up).normalized;
        if(forward.sqrMagnitude<.0001f)forward=Vector3.forward;
        var right=Vector3.Cross(Vector3.up,forward);
        return new StudioLamp{id=DirectorProject.Id(),name=name,position=origin+local.x*right+local.y*Vector3.up+local.z*forward,
            color=color,intensity=brightness,radius=radius};
    }

    void LampInspector(DirectorDeskColumn c)
    {
        Section(c,"片场灯光");
        var row=c.Row(29);
        if(B(Part(row,0,2),"＋ 柔光灯"))
        {
            var source=CreateLamp("柔光灯 "+(P.lamps.Count+1),new Vector3(-1.3f,1.4f,-1.6f),Color.white,4,.52f);
            Commit("添加柔光灯",()=>P.lamps.Add(source));m_StudioLight=source.id;
        }
        if(B(Part(row,1,2),"人像三点布光"))
        {
            var key=CreateLamp("主光",new Vector3(-1.4f,1.25f,-1.5f),new Color(1,.86f,.72f),4.5f,.6f);
            var fill=CreateLamp("补光",new Vector3(1.4f,.45f,-1.35f),new Color(.72f,.84f,1),1.5f,.9f);
            var back=CreateLamp("轮廓光",new Vector3(.85f,1.15f,1.1f),new Color(.77f,.89f,1),3.5f,.25f);
            Commit("添加人像三点布光",()=>{P.lamps.Add(key);P.lamps.Add(fill);P.lamps.Add(back);});m_StudioLight=key.id;
        }
        foreach(var lamp in P.lamps)
            if(B(c.Row(27),lamp.name+(lamp.enabled?"":" · 已关"),m_StudioLight==lamp.id))
            {m_StudioLight=lamp.id;m_Drafts.Clear();}
        var s=P.lamps.Find(v=>v.id==m_StudioLight);
        if(s==null)return;
        if(B(c.Row(27),s.enabled?"开灯":"关灯",s.enabled))Commit("切换片场灯",()=>s.enabled=!s.enabled);
        Str(c,"lightName","灯名",s.name);Vector(c,"lightPos","灯的位置 / 米",s.position);
        row=c.Row(45);Num(Part(row,0,2),"lightPower","光照强度",s.intensity);
        Num(Part(row,1,2),"lightRadius","发光半径 / 米",s.radius);
        row=c.Row(45);Int(Part(row,0,3),"red","红",Mathf.RoundToInt(255*s.color.r));
        Int(Part(row,1,3),"green","绿",Mathf.RoundToInt(255*s.color.g));
        Int(Part(row,2,3),"blue","蓝",Mathf.RoundToInt(255*s.color.b));
        row=c.Row(45);Int(Part(row,0,2),"lightStart","开始帧",s.start);Int(Part(row,1,2),"lightEnd","结束帧 / 0 常亮",s.end);
        Apply(c,"应用灯光",()=>{
            s.name=S("lightName",s.name);s.position=ReadVector("lightPos",s.position);
            s.radius=F("lightRadius",s.radius,.0001f,100000);s.intensity=F("lightPower",s.intensity,0,1e12f);
            s.color=new Color(I("red",Mathf.RoundToInt(255*s.color.r),0,255)/255f,I("green",Mathf.RoundToInt(255*s.color.g),0,255)/255f,I("blue",Mathf.RoundToInt(255*s.color.b),0,255)/255f);
            s.start=I("lightStart",s.start,0,Last);s.end=I("lightEnd",s.end,0,Last+1);
            if(s.end>0)s.end=Mathf.Max(s.start+1,s.end);
        });
        if(B(c.Row(27),"移除所选灯")){Commit("移除片场灯",()=>P.lamps.Remove(s));m_StudioLight="";}
    }
}