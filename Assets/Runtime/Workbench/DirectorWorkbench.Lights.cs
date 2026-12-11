using System.Linq;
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

    Vector3 PortraitPoint()
    {
        var actor=Actor;
        if(actor==null && P.actors.Count>0)actor=P.actors[0];
        return actor!=null && m_App.Stage.GetActorFacing(actor.id,out _,out var head)?head:LightingSubject();
    }

    static Vector3 LightAngles(Vector3 from,Vector3 to,Vector3 previous)
    {
        Vector3 forward=to-from;
        if(forward.sqrMagnitude<.000001f)return previous;
        var up=Mathf.Abs(Vector3.Dot(forward.normalized,Vector3.up))>.999f?Vector3.forward:Vector3.up;
        return Quaternion.LookRotation(forward,up).eulerAngles;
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
        if(B(c.Row(29),"＋ 矩形柔光箱 · 人物特写")){
            var head=PortraitPoint();
            var forward=Cam==null?Vector3.forward:Cam.transform.forward;
            var right=Cam==null?Vector3.right:Cam.transform.right;
            var pos=head-forward*.95f-right*.52f+Vector3.up*.34f;
            var lamp=new StudioLamp{id=DirectorProject.Id(),name="特写柔光箱",rectangular=true,
                position=pos,rotation=LightAngles(pos,head,Vector3.zero),width=.70f,height=.24f,
                intensity=.85f,previewPowerScale=.35f,shot=P.ShotAt(Frame)?.id??""};
            Commit("添加特写柔光箱",()=>P.lamps.Add(lamp));m_StudioLight=lamp.id;
        }
        foreach(var lamp in P.lamps)
            if(B(c.Row(27),lamp.name+(lamp.enabled?"":" · 已关"),m_StudioLight==lamp.id))
            {m_StudioLight=lamp.id;m_Drafts.Clear();}
        var s=P.lamps.Find(v=>v.id==m_StudioLight);
        if(s==null)return;
        if(B(c.Row(27),s.enabled?"开灯":"关灯",s.enabled))Commit("切换片场灯",()=>s.enabled=!s.enabled);
        Choose(c,"作用镜头",s.shot??"",new[]{""}.Concat(P.shots.Select(x=>x.id)).ToArray(),
            id=>string.IsNullOrEmpty(id)?"全片":P.shots.Find(x=>x.id==id)?.name??"镜头已移除",
            id=>Commit("设置灯光作用镜头",()=>s.shot=id));
        Str(c,"lightName","灯名",s.name);Vector(c,"lightPos","灯的位置 / 米",s.position);
        if(s.rectangular){
            row=c.Row(45);Num(Part(row,0,2),"panelWidth","发光宽度 / 米",s.width);Num(Part(row,1,2),"panelHeight","发光高度 / 米",s.height);
            Vector(c,"panelAim","灯具旋转 / 度（局部 +Z 发光）",s.rotation);
            if(B(c.Row(27),"对准演员头部"))Commit("柔光箱对准头部",()=>s.rotation=LightAngles(s.position,PortraitPoint(),s.rotation));
            Num(c.Row(45),"lightPower","正轴光照强度",s.intensity);
            Small(c,"预览用中心聚光灯。路径追踪按矩形表面计算高光和软阴影。");
        }else{
            row=c.Row(45);Num(Part(row,0,2),"lightPower","光照强度",s.intensity);
            Num(Part(row,1,2),"lightRadius","发光半径 / 米",s.radius);
        }
        row=c.Row(45);Int(Part(row,0,3),"red","红",Mathf.RoundToInt(255*s.color.r));
        Int(Part(row,1,3),"green","绿",Mathf.RoundToInt(255*s.color.g));
        Int(Part(row,2,3),"blue","蓝",Mathf.RoundToInt(255*s.color.b));
        row=c.Row(45);Int(Part(row,0,2),"lightStart","开始帧",s.start);Int(Part(row,1,2),"lightEnd","结束帧 / 0 常亮",s.end);
        Apply(c,"应用灯光",()=>{
            s.name=S("lightName",s.name);s.position=ReadVector("lightPos",s.position);
            if(s.rectangular){
                s.width=F("panelWidth",s.width,.001f,100000);s.height=F("panelHeight",s.height,.001f,100000);
                s.rotation=ReadVector("panelAim",s.rotation);
            }else s.radius=F("lightRadius",s.radius,.0001f,100000);
            s.intensity=F("lightPower",s.intensity,0,1e12f);
            s.color=new Color(I("red",Mathf.RoundToInt(255*s.color.r),0,255)/255f,I("green",Mathf.RoundToInt(255*s.color.g),0,255)/255f,I("blue",Mathf.RoundToInt(255*s.color.b),0,255)/255f);
            s.start=I("lightStart",s.start,0,Last);s.end=I("lightEnd",s.end,0,Last+1);
            if(s.end>0)s.end=Mathf.Max(s.start+1,s.end);
        });
        if(B(c.Row(27),"移除所选灯")){Commit("移除片场灯",()=>P.lamps.Remove(s));m_StudioLight="";}
    }
}
