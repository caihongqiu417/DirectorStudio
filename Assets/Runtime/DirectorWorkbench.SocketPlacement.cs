using System.Linq;
using UnityEngine;

public sealed partial class DirectorWorkbench
{
    bool m_PropSocketPanel,m_NewSocket,m_SocketIsJoin;
    string m_SocketId="Grip",m_SocketLabel="手扶点";
    PropSocket m_PlacingSocket;
    bool m_MissedProp;

    void NewSocketInspector(DirectorDeskColumn c,StageProp prop)
    {
        if(B(c.Row(27),"＋ 在此道具上添加接点",m_NewSocket))m_NewSocket=!m_NewSocket;
        if(!m_NewSocket)return;
        // 替换构件后，仍有演员引用的缺失键可以原样补回。
        if(P.contacts!=null)foreach(var id in P.contacts.Where(k=>!k.actorTarget&&k.target==prop.id).Select(k=>k.socket).Distinct())
            if(!string.IsNullOrEmpty(id)&&!PropSockets.Find(prop,id,out _)&&B(c.Row(26),"补回演员使用的接点 · "+id))
                BeginSocketPlacement(new PropSocket(id,id,Vector3.zero,Vector3.up));
        Small(c,"引用名称（如 Sill），保存后固定");
        m_SocketId=GUI.TextField(c.Row(26),m_SocketId,64,m_Skin.Field);
        Small(c,"显示名称");m_SocketLabel=GUI.TextField(c.Row(26),m_SocketLabel,64,m_Skin.Field);
        var row=c.Row(27);
        if(B(Part(row,0,2),"手部接触",!m_SocketIsJoin))m_SocketIsJoin=false;
        if(B(Part(row,1,2),"模块拼接",m_SocketIsJoin))m_SocketIsJoin=true;
        if(B(c.Row(28),"在画面点选道具表面"))
        {
            string id=m_SocketId.Trim(),label=m_SocketLabel.Trim();
            if(id.Length==0){Remember("请填写接点的引用名称。");return;}
            if(PropSockets.Find(prop,id,out _)){Remember("已有同名接点，请在下面选中它并点校准。");return;}
            BeginSocketPlacement(new PropSocket(id,label.Length==0?id:label,Vector3.zero,Vector3.up,m_SocketIsJoin));
        }
    }
    void BeginSocketPlacement(PropSocket socket)
    {
        m_PlacingSocket=socket;m_Place=Place.Socket;m_ShowSockets=true;m_MissedProp=false;
        m_ShowTrace=false;storyboardView=0;GUI.FocusControl(null);
    }
    void ViewportSocket()
    {
        var evt=Event.current;
        if(!GUI.enabled||m_View!=View.Prop||Prop==null||Cam==null||m_App.Playing||m_Modal!=Modal.None)return;
        if(evt.type!=EventType.MouseDown||evt.button!=0||!m_Film.Contains(evt.mousePosition))return;
        bool hit=m_App.TryPickSocketSurface(Prop.id,ViewRay(evt.mousePosition),out var p,out var n);
        evt.Use();
        if(!hit){m_MissedProp=true;return;}
        var socket=m_PlacingSocket;socket.position=p;socket.forward=n;
        Commit("已标记接点 "+socket.id,()=>PropSockets.Set(Prop,socket));
        m_InspectSocket=socket.id;m_NewSocket=false;m_Place=Place.None;
    }
}
