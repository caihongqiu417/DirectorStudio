using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using UnityEngine;

/* 一张来源 PNG 和当时的镜头标定。脚点按原图左上为原点保存，宽高均归一化到 0–1。 */
[Serializable]
public sealed class ConceptBoard
{
    public string id="",name="",image="",shot="";
    public int frame,imageWidth,imageHeight,canvasWidth,canvasHeight;
    public bool separateCut;
    public int cut;
    public float zoomIn=1,zoomOut=1;
    public Vector2 pan;
    public float groundY, focal,focus,aperture;
    public Vector2 sensor, lower, upper;
    public string gateFit="";
    public Vector3 cameraPosition;
    public Quaternion cameraRotation=Quaternion.identity;
    public List<BoardFoot> feet=new List<BoardFoot>();

    // 在目标交付画幅上读 Unity 已求值的物理机位。局部 z=1 的两个角存下当时的投影。
    public void Capture(Camera cam,int width,int height)
    {
        // DirectorApp.UseProjectCanvas 已将影片画幅设给这台相机。
        var projection=cam.projectionMatrix;
        // Unity 相机矩阵以 -Z 为前。由裁剪坐标反解 x/z、y/z，包含片门偏移。
        lower=new Vector2((projection.m02-1)/projection.m00,(projection.m12-1)/projection.m11);
        upper=new Vector2((projection.m02+1)/projection.m00,(projection.m12+1)/projection.m11);
        cameraPosition=cam.transform.position;cameraRotation=cam.transform.rotation;
        canvasWidth=width;canvasHeight=height;
        focal=cam.focalLength;focus=cam.focusDistance;aperture=cam.aperture;sensor=cam.sensorSize;gateFit=cam.gateFit.ToString();
    }
    internal static Rect Fit(Rect area,float aspect)
    {
        float w=Mathf.Min(area.width,area.height*aspect),h=w/aspect;
        return new Rect(area.center.x-w*.5f,area.center.y-h*.5f,w,h);
    }
    public bool GroundPoint(Vector2 uv,out Vector3 world)
    {
        world=Vector3.zero;
        if(imageWidth<1||imageHeight<1||canvasWidth<1||canvasHeight<1||!(uv.x>=0&&uv.x<=1&&uv.y>=0&&uv.y<=1))return false;
        var region=Fit(new Rect(0,0,canvasWidth,canvasHeight),(float)imageWidth/imageHeight);
        float u=(region.x+region.width*uv.x)/canvasWidth,v=1-(region.y+region.height*uv.y)/canvasHeight;
        var dir=cameraRotation*new Vector3(Mathf.Lerp(lower.x,upper.x,u),Mathf.Lerp(lower.y,upper.y,v),1);
        if(Mathf.Abs(dir.y)<1e-6f)return false;
        float t=(groundY-cameraPosition.y)/dir.y;
        if(t<=0||float.IsNaN(t)||float.IsInfinity(t))return false;
        world=cameraPosition+t*dir;world.y=groundY;
        return true;
    }
    public bool CanApply(DirectorProject project,out string reason)
    {
        if(frame<0||frame>=project.duration){reason="绑定帧已超出作品时长，请重新绑定。";return false;}
        if(project.ShotAt(frame)?.id!=shot){reason="镜头或切点已变，请确认后重新绑定机位。";return false;}
        if(feet.Count==0){reason="选择演员，在图中点击脚底。";return false;}
        foreach(var f in feet){
            var a=project.actors.Find(actor=>actor.id==f.actor);
            if(a==null){reason=f.actorName+" 已被移除，请撤下脚点。";return false;}
            if(!GroundPoint(f.uv,out _)){reason=a.name+" 的视线与地面没有前向交点，请改脚点或校准机位。";return false;}
        }
        reason="将写入 "+feet.Count+" 名演员在第 "+frame+" 帧的位置。";return true;
    }
    internal void WriteKeys(DirectorProject project)
    {
        string reason;if(!CanApply(project,out reason))throw new InvalidOperationException(reason);
        foreach(var f in feet){
            var a=project.actors.Find(actor=>actor.id==f.actor);
            GroundPoint(f.uv,out var world);
            StagePlayback.Route(a,frame,out _,out var yaw);
            if(a.path.Count==0&&frame>0)a.path.Add(new MoveKey{frame=0,position=a.position,yaw=a.yaw});
            var key=a.path.Find(k=>k.frame==frame);
            if(key==null){key=new MoveKey{frame=frame,yaw=yaw};a.path.Add(key);}
            key.position=world;
            if(frame==0)a.position=world;
            a.path.Sort((left,right)=>left.frame.CompareTo(right.frame));
        }
    }
}

[Serializable] public sealed class BoardFoot
{
    public string actor="",actorName="";
    public Vector2 uv;
    public bool hasEnd;
    public Vector2 endUv;
    public int startFrame, endFrame = 18;
    public string actionMove = "", targetActor = "";
}

internal static class BoardMedia
{
    static readonly byte[] signature={137,80,78,71,13,10,26,10};
    static int BigEndian(byte[] b,int i){return (b[i]<<24)|(b[i+1]<<16)|(b[i+2]<<8)|b[i+3];}
    internal static string Import(string source,out int width,out int height)
    {
        const int maxBytes = 32 * 1024 * 1024;
        using var stream = File.OpenRead(source);
        if (stream.Length > maxBytes)
        {
            throw new InvalidDataException("请选择不超过 32 MiB 的 PNG。");
        }

        using var reader = new BinaryReader(stream);
        byte[] bytes = reader.ReadBytes((int)stream.Length);
        if (bytes.Length < 33 || !bytes.Take(8).SequenceEqual(signature) || BigEndian(bytes, 8) != 13 ||
            bytes[12] != 'I' || bytes[13] != 'H' || bytes[14] != 'D' || bytes[15] != 'R')
        {
            throw new InvalidDataException("请选择有效的 PNG 图片。");
        }

        width = BigEndian(bytes, 16);
        height = BigEndian(bytes, 20);
        if (width < 1 || height < 1 || width > 8192 || height > 8192)
        {
            throw new InvalidDataException("图片单边应为 1–8192 像素。");
        }

        var decoded = new Texture2D(2, 2, TextureFormat.RGBA32, false);
        try
        {
            if (!decoded.LoadImage(bytes, true) || decoded.width != width || decoded.height != height)
            {
                throw new InvalidDataException("图片内容无法解码。");
            }

            return LookReferences.Add(bytes);
        }
        finally
        {
            UnityEngine.Object.Destroy(decoded);
        }
    }
    internal static void Reopen(DirectorProject p,string source)
    {
        if(p.boards==null)p.boards=new List<ConceptBoard>();
        foreach(var b in p.boards){
            if(b==null||string.IsNullOrEmpty(b.id)||b.imageWidth<=0||b.imageHeight<=0||b.canvasWidth<=0||b.canvasHeight<=0||b.feet==null)
                throw new InvalidDataException("分镜图数据不完整。");
            if(b.feet.Any(f=>f==null||string.IsNullOrEmpty(f.actor))||b.feet.Select(f=>f.actor).Distinct().Count()!=b.feet.Count)
                throw new InvalidDataException("分镜图脚点缺少演员编号，或同一演员被重复标记。");
            LookReferences.Resolve(b.image,source);
        }
    }
    internal static void Cache(DirectorProject p,string source)
    {
        foreach(var key in p.boards.Select(b=>b.image).Distinct())
            LookReferences.Add(File.ReadAllBytes(LookReferences.Resolve(key,source)));
    }
    internal static void Copy(DirectorProject p,string file,string previous)
    {
        if(p.boards==null)return;
        foreach(var key in p.boards.Select(b=>b.image).Distinct()){
            var source=LookReferences.Resolve(key,previous);
            var dest=Path.Combine(Path.GetDirectoryName(Path.GetFullPath(file)),key);
            Directory.CreateDirectory(Path.GetDirectoryName(dest));
            if(!File.Exists(dest))File.Copy(source,dest);
        }
    }
}
