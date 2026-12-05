using System;
using System.Collections.Generic;
using UnityEngine;

// 接点名写进作品引用。局部位置单位为米，方向指向构件外侧或接触表面的法线。
[Serializable]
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
    public static string Title(string asset){switch(asset){case "Wall":return "木墙";case "WindowWall":return "窗墙";case "WindowShutters":return "百叶窗墙";case "FloorTile":return "木地板";case "Table":return "木桌";
        case "Crate":return "木箱";case "Bench":return "长凳";case "Boat":return "小船";case "Lantern":return "灯笼";case "ClothFlag":return "旗布";case "Rock":return "岩块";case "Grass":return "岸草";default:return asset;}}
    public static IReadOnlyList<PropSocket> For(string asset)
    {
        switch(asset){case "Wall":return wall;case "WindowWall":return window;case "WindowShutters":return shutters;case "FloorTile":return floor;case "Table":return table;case "Crate":return crate;case "Bench":return bench;default:return PropGlb.IsReference(asset)?PropGlb.Sockets(asset):empty;}
    }
    public static bool Find(string asset,string id,out PropSocket socket)
    {
        foreach(var s in For(asset))if(s.id==id){socket=s;return true;}
        socket=default;return false;
    }
    public static IReadOnlyList<PropSocket> For(StageProp prop)
    {
        var original=For(prop.asset);
        if(prop.sockets==null || prop.sockets.Count==0)return original;
        var result=new List<PropSocket>(original);
        foreach(var point in prop.sockets)
        {
            int index=result.FindIndex(s=>s.id==point.id);
            if(index<0)result.Add(point);else result[index]=point;
        }
        return result;
    }
    public static bool Find(StageProp prop,string id,out PropSocket socket)
    {
        if(prop.sockets!=null)foreach(var point in prop.sockets)
            if(point.id==id){socket=point;return true;}
        return Find(prop.asset,id,out socket);
    }
    // 空名字表示沿用交接片段里的局部握点。填了名字的掌面必须能从当前道具解析。
    internal static string MissingPalm(StageProp prop,PropHandoff cue)
    {
        if(!string.IsNullOrEmpty(cue.giverPalmSocket)&&!Find(prop,cue.giverPalmSocket,out _))return cue.giverPalmSocket;
        if(!string.IsNullOrEmpty(cue.receiverPalmSocket)&&!Find(prop,cue.receiverPalmSocket,out _))return cue.receiverPalmSocket;
        return null;
    }
    public static void Set(StageProp prop,PropSocket point)
    {
        if(prop.sockets==null)prop.sockets=new List<PropSocket>();
        int i=prop.sockets.FindIndex(s=>s.id==point.id);
        if(i<0)prop.sockets.Add(point);else prop.sockets[i]=point;
    }
    // 表面法线垂直于变换后的切平面，道具可以绕轴倾斜并分别缩放三个方向。
    public static Vector3 WorldNormal(Matrix4x4 localToWorld,Vector3 normal) =>
        localToWorld.inverse.transpose.MultiplyVector(normal).normalized;
    public static bool TryGetWorld(DirectorProject project,string propId,string socket,out Vector3 position,out Vector3 forward)
    {
        var prop=project.props.Find(p=>p.id==propId);
        if(prop!=null && Find(prop,socket,out var anchor))
        {
            var matrix=Matrix4x4.TRS(prop.position,Quaternion.Euler(prop.rotation),prop.scale);
            position=matrix.MultiplyPoint3x4(anchor.position);forward=WorldNormal(matrix,anchor.forward);return true;
        }
        position=forward=Vector3.zero;return false;
    }
    public static void Snap(StageProp moving,string movingSocket,StageProp target,string targetSocket,int quarterTurns,bool alignSurfaces=false)
    {
        if(moving.id==target.id || !Find(moving,movingSocket,out var a)||!a.join || !Find(target,targetSocket,out var b)||!b.join)throw new ArgumentException("请选择两个不同模块上的拼接口。");
        Matrix4x4 fixedMatrix=Matrix4x4.TRS(target.position,Quaternion.Euler(target.rotation),target.scale);
        var rotation=Quaternion.Euler(moving.rotation);
        var from=WorldNormal(Matrix4x4.TRS(Vector3.zero,rotation,moving.scale),a.forward);
        var to=-WorldNormal(fixedMatrix,b.forward);
        var flatFrom=Vector3.ProjectOnPlane(from,Vector3.up);var flatTo=Vector3.ProjectOnPlane(to,Vector3.up);
        if(alignSurfaces || flatFrom.sqrMagnitude<.0001f || flatTo.sqrMagnitude<.0001f)
            rotation=Quaternion.AngleAxis(90*quarterTurns,to)*Quaternion.FromToRotation(from,to)*rotation;
        else
            rotation=Quaternion.AngleAxis(Vector3.SignedAngle(flatFrom,flatTo,Vector3.up)+90*quarterTurns,Vector3.up)*rotation;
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
        if(!string.IsNullOrEmpty(id)&&props.TryGetValue(id,out var item)&&PropSockets.Find(item.descriptor,socket,out var anchor)){
            position=item.root.TransformPoint(anchor.position);forward=PropSockets.WorldNormal(item.root.localToWorldMatrix,anchor.forward);return true;
        }
        position=forward=Vector3.zero;return false;
    }
}
