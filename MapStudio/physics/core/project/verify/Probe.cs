// CPU adapter only. The build script links the project's actual key sampler,
// archive reader and wear interval selection. Never loads the Unity runtime.
using System;
using System.IO;
using System.Linq;
using System.Collections.Generic;
using System.Text.Json;
using System.Threading;
using UnityEngine;

namespace UnityEngine {
    public struct Vector3 {
        public float x,y,z;
        public Vector3(float a,float b,float c) {x=a;y=b;z=c;}
        public static Vector3 one=>new(1,1,1);
        public static Vector3 up=>new(0,1,0);
        public static Vector3 forward=>new(0,0,1);
        public static Vector3 operator +(Vector3 a,Vector3 b)=>new(a.x+b.x,a.y+b.y,a.z+b.z);
        public static Vector3 operator *(float k,Vector3 a)=>new(k*a.x,k*a.y,k*a.z);
        public static Vector3 LerpUnclamped(Vector3 a,Vector3 b,float t)=>
            new(a.x+(b.x-a.x)*t,a.y+(b.y-a.y)*t,a.z+(b.z-a.z)*t);
        public float sqrMagnitude=>x*x+y*y+z*z;
        public Vector3 normalized=>sqrMagnitude>0?(1/MathF.Sqrt(sqrMagnitude))*this:default;
        public static Vector3 Cross(Vector3 a, Vector3 b)=>
            new(a.y*b.z-a.z*b.y,a.z*b.x-a.x*b.z,a.x*b.y-a.y*b.x);
    }
    public struct Quaternion {
        public float x,y,z,w;
        public static Quaternion Euler(Vector3 angles) {
            const float rad=MathF.PI/180f;
            var q=System.Numerics.Quaternion.CreateFromYawPitchRoll(angles.y*rad,angles.x*rad,angles.z*rad);
            return new Quaternion{x=q.X,y=q.Y,z=q.Z,w=q.W};
        }
    }
    public static class Mathf {
        public static float Clamp01(float t)=>Math.Clamp(t,0f,1f);
        public static int Max(int a,int b)=>Math.Max(a,b);
    }
}

public sealed class StageProp {
    public string id;
    public Vector3 position,rotation,scale=Vector3.one;
    public List<PropTransformKey> motion;
    public List<PropWear> wear;
    public Settings physics;
    public Bake bake;
    public bool terrainFollow;
}
public sealed class Settings {public bool enabled;}
public struct PropBodyPose {public Vector3 position;public Quaternion rotation;}
public sealed class Bake {public int start;public bool fixedScale;public Vector3 startScale;public PropBodyPose[] poses;}
public sealed class Transfer {public string id,prop;public int carryStart,carryEnd=-1;}
public sealed class Document {
    public int fps,duration;
    public List<StageProp> props;
    public List<Transfer> handoffs;
}

static class Probe {
    static object Sample(StageProp p,Document doc,int tick) {
        PropAnimation.Sample(p,tick,out var pos,out var q,out var scale);
        var wear=PropWear.At(p,tick);
        var transfers=doc.handoffs?.Where(h=>h.prop==p.id&&RuntimeSubset.Carry(h,tick)).Select(h=>h.id).ToArray();
        bool baked=RuntimeSubset.TryPose(p,tick,out var bakedPose);
        if(baked){
            pos=bakedPose.position;q=bakedPose.rotation;
            if(p.bake.fixedScale)scale=p.bake.startScale;
        }
        // Unity to right-handed project coordinates. Do not reinterpret
        // Euler components in the archive as quaternion components.
        return new {tick,id=p.id,position=new double[]{-pos.x,pos.y,pos.z},rotation=new double[]{q.x,-q.y,-q.z,q.w},
            scale=new double[]{scale.x,scale.y,scale.z},wear=wear?.id,transfers,baked,p.terrainFollow};
    }
    public static void Main(string[] args) {
        var file=ProjectPackage.Unpack(args[0],args[1],CancellationToken.None);
        var doc=JsonSerializer.Deserialize<Document>(File.ReadAllText(file),new JsonSerializerOptions{IncludeFields=true});
        if(doc.fps<=0||doc.duration<1||doc.props==null)throw new InvalidDataException("Invalid project timing or props");
        var rows=Enumerable.Range(0,doc.duration).SelectMany(t=>doc.props.Select(p=>Sample(p,doc,t)));
        using var output=new FileStream(args[2],FileMode.CreateNew,FileAccess.Write);
        JsonSerializer.Serialize(output,new {file,doc.fps,doc.duration,rows});
    }
}
