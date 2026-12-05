using System;
using UnityEngine;

public sealed partial class DirectorWorkbench
{
    bool m_PropSocketPanel,m_NewSocket,m_SocketIsJoin;
    string m_SocketId="Grip",m_SocketLabel="手扶点";
    string m_PlacingSurface;
    Action<Vector3,Vector3> m_ApplySurface;
    bool m_MissedProp;

    void NewSocketInspector(DirectorDeskColumn c,StageProp prop)
    {
        if(B(c.Row(27),"＋ 在此道具上添加接点",m_NewSocket))m_NewSocket=!m_NewSocket;
        if(!m_NewSocket)return;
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
        BeginSurfacePlacement(socket.id,(point,normal)=>{
            socket.position=point;socket.forward=normal;
            Commit("已标记接点 "+socket.id,()=>PropSockets.Set(Prop,socket));
            m_InspectSocket=socket.id;m_NewSocket=false;
        });
    }
    void BeginSurfacePlacement(string label,Action<Vector3,Vector3> apply)
    {
        m_PlacingSurface=label;m_ApplySurface=apply;
        m_Place=Place.Socket;m_ShowSockets=true;m_MissedProp=false;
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
        m_ApplySurface(p,n);m_ApplySurface=null;m_Place=Place.None;
    }
}
