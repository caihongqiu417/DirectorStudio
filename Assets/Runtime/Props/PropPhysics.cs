using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using UnityEngine;

[Serializable] public sealed class PropPhysicsSettings
{
    public bool enabled,sphere;
    public int start,end;
    public float mass=1,groundY,actorRadius=.3f,actorHeight=1.7f;
    public Vector3 velocity,angularVelocity; // 世界空间，米/秒及弧度/秒。
    public ImpactSparkSettings sparks;
}
[Serializable] public struct PropBodyPose { public Vector3 position;public Quaternion rotation; }
[Serializable] public struct PropHit { public int frame;public string other;public Vector3 point,normal;public float relativeSpeed,remainingFrame; }
[Serializable] public sealed class PropPhysicsBake
{
    public int start,substeps;
    public string input="";
    public bool fixedScale;
    public Vector3 startScale=Vector3.one;
    public PropBodyPose[] poses;
    public List<PropHit> hits=new List<PropHit>();
}

public sealed partial class SetDesigner
{
    internal bool lastFrameHadBakedProps;
}

// 成片和时间线读取相同的整帧样本，不依赖播放器上一帧的模拟状态。
public static class PropPhysics
{
    public static void Apply(DirectorProject doc,int frame,SetDesigner scenery)
    {
        bool moved=false;
        foreach(var p in doc.props){
            if(!TryPose(p,frame,out var pose))continue;
            var root=scenery.PropTransform(p.id);
            if(root!=null){
                root.SetPositionAndRotation(pose.position,pose.rotation);
                if(p.bake.fixedScale)root.localScale=p.bake.startScale;
                moved=true;
            }
        }
        // 倒拖发生在两个 FixedUpdate 之间，当前帧的拾取射线也须命中当前可见道具。
        if(moved||scenery.lastFrameHadBakedProps)Physics.SyncTransforms();
        scenery.lastFrameHadBakedProps=moved;
        scenery.ApplyImpactSparks(doc,frame);
    }
    internal static bool TryPose(StageProp p,int frame,out PropBodyPose pose)
    {
        var b=p.bake;pose=default;
        if(p.physics==null||!p.physics.enabled||b==null||b.poses==null||b.poses.Length==0||frame<b.start)return false;
        pose=b.poses[Math.Min(frame-b.start,b.poses.Length-1)];return true;
    }
    internal static Bounds Shape(StageProp p,SetDesigner scenery)
    {
        var root=scenery.PropTransform(p.id);
        return Shape(p,scenery,root?root.localScale:p.scale);
    }
    internal static Bounds Shape(StageProp p,SetDesigner scenery,Vector3 scale)
    {
        var root=scenery.PropTransform(p.id);
        var box=root==null?null:root.GetComponent<BoxCollider>();
        if(box==null)throw new InvalidDataException("道具「"+p.name+"」缺少可测量的几何。");
        var size=Vector3.Scale(box.size,scale);
        size=new Vector3(Mathf.Abs(size.x),Mathf.Abs(size.y),Mathf.Abs(size.z));
        if(Mathf.Min(size.x,size.y,size.z)<.0001f)throw new InvalidDataException("道具尺寸过薄或缩放为零，请先调整模型。");
        return new Bounds(Vector3.Scale(box.center,scale),size);
    }
    internal static float Radius(Bounds b)=>Mathf.Max(b.extents.x,b.extents.y,b.extents.z);
    internal static string Input(DirectorProject doc,StageProp p)
    {
        // 只记录真正参与碰撞的输入；人名、表情、灯光和摄影机均不改变烘焙。
        using(var bytes=new MemoryStream())using(var w=new BinaryWriter(bytes)){
            void V(Vector3 v){w.Write(v.x);w.Write(v.y);w.Write(v.z);}
            var cfg=p.physics;
            w.Write("physx-bake-v2-motion-terrain");w.Write(doc.fps);w.Write(Math.Min(cfg.end,doc.duration-1));
            w.Write(p.id);w.Write(cfg.start);w.Write(cfg.end);w.Write(cfg.mass);w.Write(cfg.groundY);
            w.Write(cfg.sphere);w.Write(cfg.actorHeight);w.Write(cfg.actorRadius);V(cfg.velocity);V(Physics.gravity);
            if(cfg.angularVelocity!=Vector3.zero)V(cfg.angularVelocity);
            void Terrain(StageSettings stage){bool has=StageTerrainGrid.IsLand(stage)&&stage.terrain!=null;w.Write(has);
                if(has)w.Write(JsonUtility.ToJson(stage.terrain));}
            Terrain(doc.StageAt(cfg.start));
            if(doc.stageCues!=null)foreach(var cue in doc.stageCues.Where(c=>c.frame>cfg.start&&c.frame<=cfg.end).OrderBy(c=>c.frame)){
                w.Write(cue.frame);Terrain(cue.settings);
            }
            w.Write(doc.props.Count);
            foreach(var other in doc.props.OrderBy(o=>o.id,StringComparer.Ordinal)){
                w.Write(other.id);w.Write(other.asset);w.Write(other.terrainFollow);
                if(other==p){
                    PropAnimation.SampleEuler(p,cfg.start,out var pos,out var angles,out var sz);
                    V(pos);V(angles);V(sz);
                }else{
                    V(other.position);V(other.rotation);V(other.scale);w.Write(other.motion?.Count??0);
                    if(other.motion!=null)foreach(var k in other.motion){w.Write(k.frame);V(k.position);V(k.rotation);V(k.scale);w.Write(k.curve??"");V(k.inHandle);V(k.outHandle);}
                }
            }
            w.Write(doc.actors.Count);
            foreach(var a in doc.actors.OrderBy(o=>o.id,StringComparer.Ordinal)){
                w.Write(a.id);V(a.position);w.Write(a.terrainFollow);w.Write(a.path.Count);
                foreach(var k in a.path){w.Write(k.frame);V(k.position);w.Write(k.ease);}
            }
            w.Flush();using(var hash=SHA256.Create())return BitConverter.ToString(hash.ComputeHash(bytes.ToArray())).Replace("-","");
        }
    }
}
