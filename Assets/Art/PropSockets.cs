using System;
using System.Collections.Generic;
using UnityEngine;

// 接点名写进作品引用。局部位置单位为米，方向指向构件外侧或接触表面的法线。
public struct PropSocket
{
    public string id,label;public Vector3 position,forward;public bool join;
    public PropSocket(string id,string label,Vector3 position,Vector3 forward,bool join=false){this.id=id;this.label=label;this.position=position;this.forward=forward;this.join=join;}
}

public static class PropSockets
{
    public static readonly string[] Modules={"Wall","WindowWall","WindowShutters","FloorTile","Table"};
    static readonly PropSocket west=new PropSocket("West","西侧拼口",Vector3.left,Vector3.left,true),east=new PropSocket("East","东侧拼口",Vector3.right,Vector3.right,true);
    static readonly PropSocket north=new PropSocket("North","北侧拼口",Vector3.forward,Vector3.forward,true),south=new PropSocket("South","南侧拼口",Vector3.back,Vector3.back,true);
    static readonly PropSocket foot=new PropSocket("Foot","墙脚",Vector3.zero,Vector3.back,true);
    static readonly PropSocket[] wall={west,east,foot},floor={west,east,north,south};
    // 窗台接点在可见木板的前沿，方便从屋内搭手。
    static readonly PropSocket[] window={west,east,foot,new PropSocket("Sill","窗台",new Vector3(0,.96f,-.145f),Vector3.up)};
    static readonly PropSocket[] shutters={west,east,foot,new PropSocket("Sill","窗台",new Vector3(0,1.08f,-.175f),Vector3.up)};
    static readonly PropSocket[] table={new PropSocket("Tabletop","桌面",new Vector3(0,.78f,-.30f),Vector3.up)};
    static readonly PropSocket[] crate={new PropSocket("Tabletop","箱顶",new Vector3(0,.70f,-.15f),Vector3.up)};
    static readonly PropSocket[] bench={new PropSocket("Tabletop","凳面",new Vector3(0,.50f,-.12f),Vector3.up)};
    static readonly PropSocket[] empty=Array.Empty<PropSocket>();
    public static string Title(string asset){switch(asset){case "Wall":return "木墙";case "WindowWall":return "窗墙";case "WindowShutters":return "百叶窗墙";case "FloorTile":return "木地板";case "Table":return "木桌";default:return asset;}}
    public static IReadOnlyList<PropSocket> For(string asset)
    {
        switch(asset){case "Wall":return wall;case "WindowWall":return window;case "WindowShutters":return shutters;case "FloorTile":return floor;case "Table":return table;case "Crate":return crate;case "Bench":return bench;default:return PropGlb.IsReference(asset)?PropGlb.Sockets(asset):empty;}
    }
    public static bool Find(string asset,string id,out PropSocket socket)
    {
        foreach(var s in For(asset))if(s.id==id){socket=s;return true;}
        socket=default;return false;
    }
    public static bool TryGetWorld(DirectorProject project,string propId,string socket,out Vector3 position,out Vector3 forward)
    {
        var prop=project.props.Find(p=>p.id==propId);
        if(prop!=null && Find(prop.asset,socket,out var anchor))
        {
            var matrix=Matrix4x4.TRS(prop.position,Quaternion.Euler(prop.rotation),prop.scale);
            position=matrix.MultiplyPoint3x4(anchor.position);forward=matrix.MultiplyVector(anchor.forward).normalized;return true;
        }
        position=forward=Vector3.zero;return false;
    }
    public static void Snap(StageProp moving,string movingSocket,StageProp target,string targetSocket,int quarterTurns)
    {
        if(moving.id==target.id || !Find(moving.asset,movingSocket,out var a)||!a.join || !Find(target.asset,targetSocket,out var b)||!b.join)throw new ArgumentException("请选择两个不同模块上的拼接口。");
        Matrix4x4 fixedMatrix=Matrix4x4.TRS(target.position,Quaternion.Euler(target.rotation),target.scale);
        var rotation=Quaternion.Euler(moving.rotation);var from=Vector3.ProjectOnPlane(rotation*Vector3.Scale(a.forward,moving.scale),Vector3.up);
        var to=Vector3.ProjectOnPlane(-fixedMatrix.MultiplyVector(b.forward),Vector3.up);
        if(from.sqrMagnitude<.0001f||to.sqrMagnitude<.0001f)throw new ArgumentException("拼接方向须能投影到水平面。");
        rotation=Quaternion.AngleAxis(Vector3.SignedAngle(from,to,Vector3.up)+90*quarterTurns,Vector3.up)*rotation;
        moving.rotation=rotation.eulerAngles;
        moving.position=fixedMatrix.MultiplyPoint3x4(b.position)-rotation*Vector3.Scale(a.position,moving.scale);
    }
}

public sealed partial class SetDesigner
{
    public bool TryGetPropTransform(string id,out Transform root){root=PropTransform(id);return root!=null;}
    public bool TryGetContactAnchor(string id,string socket,out Vector3 position)
    {
        return TryGetSocketPose(id,socket,out position,out _);
    }
    public bool TryGetSocketPose(string id,string socket,out Vector3 position,out Vector3 forward)
    {
        if(!string.IsNullOrEmpty(id)&&props.TryGetValue(id,out var item)&&PropSockets.Find(item.asset,socket,out var anchor)){
            position=item.root.TransformPoint(anchor.position);forward=item.root.TransformVector(anchor.forward).normalized;return true;
        }
        position=forward=Vector3.zero;return false;
    }
}
