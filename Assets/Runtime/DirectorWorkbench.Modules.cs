using System.Collections.Generic;
using System.Linq;
using UnityEngine;

public sealed partial class DirectorWorkbench
{
    bool m_ModulesOpen,m_ShowSockets=true,m_AlignSurfaces;
    string m_ModuleSource,m_ModuleTarget,m_ModuleOther,m_InspectSocket,m_InspectModule;
    string m_ReplacementProp,m_ReplacementAsset;
    static readonly string[] PropModels={"Crate","Bench","Boat","Lantern","ClothFlag","Rock","Grass"};
    float m_ModuleGrid=.5f;int m_ModuleCorner;
    void ModulePalette(DirectorDeskColumn c)
    {
        if(B(c.Row(27),m_ModulesOpen?"收起模块布景":"＋ 模块布景",m_ModulesOpen))m_ModulesOpen=!m_ModulesOpen;
        if(!m_ModulesOpen)return;
        for(int i=0;i<PropSockets.Modules.Length;i+=2){Rect row=c.Row(27);for(int j=0;j<2 && i+j<PropSockets.Modules.Length;j++){
            string asset=PropSockets.Modules[i+j];if(B(Part(row,j,2),PropSockets.Title(asset)))AddProp(asset,PropSockets.Title(asset));}}
    }

    void PropReplacementInspector(DirectorDeskColumn c,StageProp prop)
    {
        bool open=m_ReplacementProp==prop.id;
        if(B(c.Row(29),"更换道具模型",open)){
            open=!open;m_ReplacementProp=open?prop.id:null;m_ReplacementAsset=prop.asset;
        }
        // 关上选型面板后仍显示缺少的接点；同一个名字可能同时被两只手和多个片段引用。
        foreach(var id in UsedSocketNames(prop.id).Distinct()){
            if(string.IsNullOrEmpty(id)||PropSockets.Find(prop,id,out _))continue;
            if(B(c.Row(27),"缺少 "+id+" · 点表面补回"))BeginSocketPlacement(new PropSocket(id,id,Vector3.zero,Vector3.up));
        }
        if(!open)return;

        var assets=P.props.Select(p=>p.asset).Concat(PropModels).Concat(PropSockets.Modules).Distinct().ToArray();
        if(!assets.Contains(m_ReplacementAsset))m_ReplacementAsset=prop.asset;
        string ModelName(string asset){
            if(!PropGlb.IsReference(asset))return PropSockets.Title(asset);
            var source=P.props.FirstOrDefault(p=>p.id!=prop.id&&p.asset==asset);
            return source==null?"外部模型 "+asset.Substring(4,8):source.name+" 的模型";
        }
        Small(c,"当前模型 · "+ModelName(prop.asset));
        Choose(c,"片场与内置模型",m_ReplacementAsset,assets,ModelName,x=>m_ReplacementAsset=x);
        if(m_ReplacementAsset!=prop.asset&&B(c.Row(28),"使用「"+ModelName(m_ReplacementAsset)+"」")){
            m_Place=Place.None;m_Drafts.Clear();m_App.ReplacePropAsset(prop.id,m_ReplacementAsset);
        }
        if(B(c.Row(28),"从文件选择模型")){m_Place=Place.None;m_App.ReplacePropModel(prop);}
        if(prop.sockets?.Count>0)Small(c,"已保留 "+prop.sockets.Count+" 个实例接点，可在「接点与拼装」中校准。");
        if(prop.bake?.poses?.Length>0 || prop.clothBake!=null)Small(c,"更换几何后，请在对应物理或布料面板检查烘焙。");
        if(prop.wear!=null)foreach(var grip in prop.wear.Where(w=>w.surfaceGrip)){
            if(B(c.Row(26),"检查持握 · "+grip.start+"–"+grip.end+" 帧"))OpenSurfaceGrip(prop,grip);
        }
        if(P.handoffs==null)return;
        foreach(var cue in P.handoffs.Where(q=>q.prop==prop.id)){
            Small(c,"第 "+cue.frame+" 帧 · "+ContactActorName(cue.giver)+" → "+ContactActorName(cue.receiver));
            if(string.IsNullOrEmpty(cue.giverPalmSocket)||string.IsNullOrEmpty(cue.receiverPalmSocket))
                Small(c,"原局部握点随道具保留，可点新模型重选握面。");
            var row=c.Row(27);
            void Pick(bool giver){
                m_App.Seek(cue.frame);
                BeginSurfacePlacement(giver?"给方握面":"收方握面",(position,normal)=>{
                    m_Drafts.Clear();m_App.SetHandoffGripSurface(cue.id,giver,position,normal);
                });
            }
            if(B(Part(row,0,2),"点给方握面"))Pick(true);
            if(B(Part(row,1,2),"点收方握面"))Pick(false);
        }
    }

    IEnumerable<string> UsedSocketNames(string propId)
    {
        if(P.contacts!=null)foreach(var touch in P.contacts)
            if(!touch.actorTarget&&touch.target==propId)yield return touch.socket;
        if(P.handoffs!=null)foreach(var cue in P.handoffs){
            if(cue.prop!=propId)continue;
            yield return cue.giverPalmSocket;yield return cue.receiverPalmSocket;
            yield return cue.giverThumbSocket;yield return cue.giverIndexSocket;
            yield return cue.receiverThumbSocket;yield return cue.receiverIndexSocket;
        }
    }

    void ModuleInspector(DirectorDeskColumn c,StageProp p)
    {
        var points=PropSockets.For(p);
        if(m_InspectModule!=p.id){m_InspectModule=p.id;m_InspectSocket=null;m_ModuleSource=null;m_NewSocket=false;}
        Section(c,"接点与拼装");if(B(c.Row(26),"在画面显示接点",m_ShowSockets))m_ShowSockets=!m_ShowSockets;
        NewSocketInspector(c,p);
        if(points.Count==0)return;
        if(!points.Any(s=>s.id==m_InspectSocket))m_InspectSocket=points[0].id;
        Choose(c,"查看局部接点",m_InspectSocket,points.Select(s=>s.id).ToArray(),id=>points.First(s=>s.id==id).label+" · "+id,id=>m_InspectSocket=id);
        var inspected=points.First(s=>s.id==m_InspectSocket);
        Small(c,"位置（米） "+inspected.position.ToString("0.##"));Small(c,"方向 "+inspected.forward.ToString("0.##"));
        bool authored=p.sockets!=null&&p.sockets.Exists(s=>s.id==inspected.id);
        if(B(c.Row(27),"点选表面，校准「"+inspected.label+"」"))BeginSocketPlacement(inspected);
        if(!authored && B(c.Row(26),"将此接点随实例保留"))Commit("已保留接点 "+inspected.id,()=>PropSockets.Set(p,inspected));
        if(authored && B(c.Row(26),PropSockets.Find(p.asset,inspected.id,out _)?"恢复模型接点":"删除实例接点"))
            Commit("移除实例接点 "+inspected.id,()=>p.sockets.RemoveAll(s=>s.id==inspected.id));
        if(!points.Any(s=>s.join)) return;
        var grid=new[]{"0.25","0.5","1","2"};var units=System.Globalization.CultureInfo.InvariantCulture;
        Choose(c,"水平网格",m_ModuleGrid.ToString(units),grid,s=>s+" 米",s=>m_ModuleGrid=float.Parse(s,units));
        var line=c.Row(28);
        if(B(Part(line,0,2),"吸附网格"))Commit("对齐水平网格",()=>{var pos=p.position;pos.x=Mathf.Round(pos.x/m_ModuleGrid)*m_ModuleGrid;pos.z=Mathf.Round(pos.z/m_ModuleGrid)*m_ModuleGrid;p.position=pos;});
        if(B(Part(line,1,2),"旋转 90°"))Commit("旋转布景 90°",()=>{var r=p.rotation;r.y=Mathf.Round(r.y/90)*90+90;p.rotation=r;});
        var candidates=P.props.Where(o=>o.id!=p.id && PropSockets.For(o).Any(s=>s.join)).ToArray();if(candidates.Length==0)return;
        if(!candidates.Any(o=>o.id==m_ModuleOther))m_ModuleOther=candidates[0].id;
        Choose(c,"连接到",m_ModuleOther,candidates.Select(o=>o.id).ToArray(),id=>candidates.First(o=>o.id==id).name,id=>m_ModuleOther=id);
        var other=candidates.First(o=>o.id==m_ModuleOther);
        string SelectSocket(string label,StageProp asset,string selected){
            var sockets=PropSockets.For(asset).Where(s=>s.join).ToArray();
            if(!sockets.Any(s=>s.id==selected))selected=sockets[0].id;
            Choose(c,label,selected,sockets.Select(s=>s.id).ToArray(),id=>sockets.First(s=>s.id==id).label,id=>selected=id);
            return selected;
        }
        m_ModuleSource=SelectSocket("此件的拼口",p,m_ModuleSource);
        m_ModuleTarget=SelectSocket("对方的拼口",other,m_ModuleTarget);
        if(B(c.Row(26),"贴合两个表面的倾角",m_AlignSurfaces))m_AlignSurfaces=!m_AlignSurfaces;
        Choose(c,"接合转角",m_ModuleCorner.ToString(),new[]{"0","1","2","3"},s=>(int.Parse(s)*90)+"°",s=>m_ModuleCorner=int.Parse(s));
        if(B(c.Row(29),"按两个拼口对齐"))Commit("吸附到 "+other.name,()=>PropSockets.Snap(p,m_ModuleSource,other,m_ModuleTarget,m_ModuleCorner,m_AlignSurfaces));
    }
    void ModuleOverlay()
    {
        if(!m_ShowSockets||m_View!=View.Prop||Prop==null||m_App.Playing||Cam==null||Event.current.type!=EventType.Repaint)return;
        foreach(var socket in PropSockets.For(Prop)){
            if(!m_App.TrySocketPose(Prop.id,socket.id,out var p,out var forward))continue;var v=Cam.WorldToViewportPoint(p);
            if(v.z<=Cam.nearClipPlane||v.x<0||v.x>1||v.y<0||v.y>1)continue;
            float x=m_Film.x+v.x*m_Film.width,y=m_Film.y+(1-v.y)*m_Film.height;
            var color=socket.join?new Color(.42f,.84f,1):new Color(1,.78f,.30f);Fill(new Rect(x-4,y-1,8,2),color);Fill(new Rect(x-1,y-4,2,8),color);
            var tip=Cam.WorldToViewportPoint(p+forward*.16f);
            var d=new Vector2((tip.x-v.x)*m_Film.width,-(tip.y-v.y)*m_Film.height);
            if(tip.z>0 && d.sqrMagnitude>4 && m_Film.Contains(new Vector2(x+d.x,y+d.y))){
                // 端点均为工作台逻辑像素，保留 GUI 当前的 DPI 缩放。
                var start=new Vector2(x,y);d=Vector2.ClampMagnitude(d,42);
                int count=Mathf.CeilToInt(d.magnitude/3);
                for(int i=1;i<=count;i++){var dot=start+d*i/count;Fill(new Rect(dot.x-1,dot.y-1,2,2),color);}
                Fill(new Rect(x+d.x-2,y+d.y-2,4,4),color);
            }
            var label=new Rect(Mathf.Clamp(x+5,m_Film.x,m_Film.xMax-82),Mathf.Clamp(y-18,m_Film.y,m_Film.yMax-18),82,18);Text(label,socket.label,m_Skin.Small);
        }
    }
}

public sealed partial class DirectorApp
{
    public bool TrySocketPose(string id,string socket,out Vector3 position,out Vector3 forward) => scenery.TryGetSocketPose(id,socket,out position,out forward);
    public bool TryPickSocketSurface(string id,Ray ray,out Vector3 localPoint,out Vector3 localNormal) => scenery.TryPickPropSurface(id,ray,out localPoint,out localNormal);
}
