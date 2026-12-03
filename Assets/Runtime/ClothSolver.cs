using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Security.Cryptography;
using System.Threading;
using UnityEngine;

[Serializable]
public sealed class ClothSettings
{
    public bool enabled=true,ground=true;
    public string mesh="",edge="+Y",actor="",obstacle="";
    public int start,end=72;
    public float density=.3f,stretch=3800,bend=8,damping=1.4f,groundY=0,thickness=.012f,actorRadius=.27f,actorHeight=1.65f;
    public Vector3 wind=new Vector3(.8f,.2f,3.8f);
}

[Serializable]
public sealed class ClothBake
{
    public string input="",packed="";
    public int start,frames,particles,contacts;
    public Vector3 minimum,range;
}

/* 一份可读三角面的拓扑。按位置焊接 UV 接缝，只处理真正被三角形引用的点。 */
internal sealed class ClothTopology
{
    internal const int MaxParticles=1200,MaxFaces=3000,MaxFrames=360,MaxSamples=300000;
    internal Vector3[] rest;
    internal int[] triangles,sourceMap;
    internal Link[] links;
    internal bool[] pinned;
    internal struct Link{public int a,b;public bool bend;}
    struct Edge{public int a,b,opposite,count;}
    static long Key(int a,int b)=>((long)Math.Min(a,b)<<32)|(uint)Math.Max(a,b);
    internal static ClothTopology Read(Mesh mesh,string edgeName)
    {
        if(mesh==null||!mesh.isReadable)throw new InvalidDataException("布面需要可读取的三角网格。");
        long count=0;for(int i=0;i<mesh.subMeshCount;i++){if(mesh.GetTopology(i)!=MeshTopology.Triangles)throw new InvalidDataException("请选择三角面网格。");count+=mesh.GetIndexCount(i);}
        if(count>MaxFaces*3 || count<6)throw new InvalidDataException("请选择至少两个、最多 3000 个三角形的独立布面。");
        var vertices=mesh.vertices;var indices=mesh.triangles;var t=new ClothTopology();t.sourceMap=Enumerable.Repeat(-1,vertices.Length).ToArray();
        var points=new List<Vector3>();var weld=new Dictionary<Vector3,int>();var triangles=new List<int>();var edges=new Dictionary<long,Edge>();var links=new List<Link>();
        int Weld(int raw){if(t.sourceMap[raw]>=0)return t.sourceMap[raw];var p=vertices[raw];
            if(!weld.TryGetValue(p,out int id)){id=points.Count;weld.Add(p,id);points.Add(p);}
            t.sourceMap[raw]=id;return id;}
        void Add(int a,int b,int opposite){
            long key=Key(a,b);
            if(edges.TryGetValue(key,out var existing)){
                if(existing.count!=1)throw new InvalidDataException("布面含三个面共用一条边。请从源模型分离单层布面。");
                if(existing.opposite==opposite)throw new InvalidDataException("检测到重复的正反三角面，请使用双面材质的单层布。");
                links.Add(new Link{a=existing.opposite,b=opposite,bend=true});existing.count++;edges[key]=existing;return;
            }
            edges.Add(key,new Edge{a=a,b=b,opposite=opposite,count=1});links.Add(new Link{a=a,b=b});
        }
        for(int i=0;i<indices.Length;i+=3){
            if(Vector3.Cross(vertices[indices[i+1]]-vertices[indices[i]],vertices[indices[i+2]]-vertices[indices[i]]).sqrMagnitude<1e-16f)continue;
            int a=Weld(indices[i]),b=Weld(indices[i+1]),c=Weld(indices[i+2]);if(a==b||b==c||c==a)continue;
            triangles.Add(a);triangles.Add(b);triangles.Add(c);Add(a,b,c);Add(b,c,a);Add(c,a,b);
        }
        if(points.Count>MaxParticles)throw new InvalidDataException("布面超过 1200 个焊接粒子，请选择低密布面。");
        if(triangles.Count<6)throw new InvalidDataException("布面没有足够的有效三角形。");
        var boundary=new HashSet<int>();foreach(var e in edges.Values)if(e.count==1){boundary.Add(e.a);boundary.Add(e.b);}
        if(boundary.Count==0)throw new InvalidDataException("闭合网格没有可固定的边缘。");
        int axis=edgeName.EndsWith("X")?0:edgeName.EndsWith("Z")?2:1;float sign=edgeName.StartsWith("-")?-1:1;
        float hi=boundary.Max(i=>points[i][axis]*sign),lo=boundary.Min(i=>points[i][axis]*sign);
        if(hi-lo<.00001f)throw new InvalidDataException("所选轴垂直于布面，请换一个固定边。");
        t.pinned=new bool[points.Count];foreach(int i in boundary)if(hi-points[i][axis]*sign<=Math.Max(.000001f,(hi-lo)*.025f))t.pinned[i]=true;
        if(t.pinned.Count(x=>x)<2||t.pinned.All(x=>x))throw new InvalidDataException("此极值边没有形成可固定的连续边，请换轴。");
        // 每个独立布片至少有一组固定点，避免把导入的其他散件当作自由布一起落下。
        var sets=Enumerable.Range(0,points.Count).ToArray();
        int Find(int a){while(sets[a]!=a){sets[a]=sets[sets[a]];a=sets[a];}return a;}
        foreach(var e in edges.Values)sets[Find(e.a)]=Find(e.b);
        var anchored=new HashSet<int>();foreach(var e in edges.Values)
            if(e.count==1 && t.pinned[e.a] && t.pinned[e.b])anchored.Add(Find(e.a));
        if(triangles.Any(i=>!anchored.Contains(Find(i))))throw new InvalidDataException("此网格含没有连到固定边的独立布片，请将它们分开。");
        t.rest=points.ToArray();t.triangles=triangles.ToArray();t.links=links.ToArray();return t;
    }
}

internal sealed class ClothInputs
{
    internal ClothTopology mesh;
    internal ClothSettings settings;
    internal int fps;
    internal string signature;
    internal Matrix4x4[] holders,obstacles;
    internal Bounds obstacleBox;
    internal Vector3[] actors;
}

/* XPBD 拉伸与跨相邻三角面的对顶点弯曲约束。每个粒子的质量由它分摊的三角面积乘面密度得到。 */
internal static class ClothSolver
{
    internal static ClothBake Bake(ClothInputs input,CancellationToken cancel)
    {
        var t=input.mesh;var s=input.settings;int n=t.rest.Length,frames=input.holders.Length;
        int steps=Math.Max(2,Mathf.CeilToInt(96f/input.fps));float dt=1f/(input.fps*steps);
        var pos=new Vector3[n];var previous=new Vector3[n];var velocity=new Vector3[n];var force=new Vector3[n];
        var rest=new Vector3[n];var mass=new float[n];var inverse=new float[n];var lengths=new float[t.links.Length];var lambda=new float[t.links.Length];
        var sampled=new Vector3[n*frames];var bounds=new Bounds();int contacts=0;
        for(int f=0;f<frames;f++){
            cancel.ThrowIfCancellationRequested();var holder=input.holders[f];
            for(int i=0;i<n;i++)rest[i]=holder.MultiplyPoint3x4(t.rest[i]);
            Array.Clear(mass,0,n);
            for(int j=0;j<t.triangles.Length;j+=3){
                int a=t.triangles[j],b=t.triangles[j+1],c=t.triangles[j+2];
                float m=Vector3.Cross(rest[b]-rest[a],rest[c]-rest[a]).magnitude*s.density/6f;mass[a]+=m;mass[b]+=m;mass[c]+=m;
            }
            for(int i=0;i<n;i++)inverse[i]=t.pinned[i]?0:1/Mathf.Max(1e-8f,mass[i]);
            for(int i=0;i<t.links.Length;i++)lengths[i]=Vector3.Distance(rest[t.links[i].a],rest[t.links[i].b]);
            if(f==0)Array.Copy(rest,pos,n);
            else for(int step=1;step<=steps;step++){
                float blend=step/(float)steps;Array.Clear(force,0,n);Array.Clear(lambda,0,lambda.Length);
                // 双面受风。三角形所受压力与面积、相对风速在法线上的投影平方成正比。
                for(int j=0;j<t.triangles.Length;j+=3){
                    int a=t.triangles[j],b=t.triangles[j+1],c=t.triangles[j+2];
                    Vector3 normal=Vector3.Cross(pos[b]-pos[a],pos[c]-pos[a]);float twice=normal.magnitude;if(twice<1e-10f)continue;normal/=twice;
                    float v=Vector3.Dot(s.wind-(velocity[a]+velocity[b]+velocity[c])/3f,normal);
                    var share=normal*(.5f*1.225f*(twice*.5f)*v*Mathf.Abs(v)/3f);force[a]+=share;force[b]+=share;force[c]+=share;
                }
                float damping=Mathf.Exp(-s.damping*dt);
                for(int i=0;i<n;i++){
                    previous[i]=pos[i];
                    if(t.pinned[i]){pos[i]=Vector3.Lerp(input.holders[f-1].MultiplyPoint3x4(t.rest[i]),rest[i],blend);continue;}
                    velocity[i]=(velocity[i]+(Vector3.down*9.81f+force[i]*inverse[i])*dt)*damping;pos[i]+=velocity[i]*dt;
                }
                for(int iteration=0;iteration<5;iteration++){
                    for(int k=0;k<t.links.Length;k++){
                        int j=(iteration&1)==0?k:t.links.Length-1-k;var link=t.links[j];float stiff=link.bend?s.bend:s.stretch;if(stiff<=0)continue;
                        int a=link.a,b=link.b;float w=inverse[a]+inverse[b];if(w==0)continue;
                        var diff=pos[b]-pos[a];float len=diff.magnitude;if(len<1e-7f)continue;
                        float alpha=1/(stiff*dt*dt),dl=(-(len-lengths[j])-alpha*lambda[j])/(w+alpha);lambda[j]+=dl;
                        var correction=diff*(dl/len);pos[a]-=inverse[a]*correction;pos[b]+=inverse[b]*correction;
                    }
                    var matrix=input.obstacles==null?Matrix4x4.identity:input.obstacles[f];
                    var worldToBox=input.obstacles==null?Matrix4x4.identity:matrix.inverse;
                    Vector3 actor=input.actors==null?Vector3.zero:Vector3.Lerp(input.actors[f-1],input.actors[f],blend);
                    for(int i=0;i<n;i++)if(!t.pinned[i]){
                        if(s.ground && pos[i].y<s.groundY+s.thickness){pos[i].y=s.groundY+s.thickness;contacts++;}
                        if(input.actors!=null && Capsule(ref pos[i],actor,s.actorRadius+s.thickness,s.actorHeight,s.actorRadius))contacts++;
                        if(input.obstacles!=null && Box(ref pos[i],input.obstacleBox,matrix,worldToBox,s.thickness))contacts++;
                    }
                }
                for(int i=0;i<n;i++)velocity[i]=(pos[i]-previous[i])/dt;
            }
            Matrix4x4 inv=holder.inverse;
            for(int i=0;i<n;i++){
                Vector3 value=inv.MultiplyPoint3x4(pos[i]);if(!float.IsFinite(value.x)||!float.IsFinite(value.y)||!float.IsFinite(value.z))throw new InvalidDataException("布面数值超出范围，请检查模型尺度与模拟参数。");
                sampled[f*n+i]=value;if(f==0&&i==0)bounds=new Bounds(value,Vector3.zero);else bounds.Encapsulate(value);
            }
        }
        var result=new ClothBake{input=input.signature,start=s.start,frames=frames,particles=n,minimum=bounds.min,range=bounds.size,contacts=contacts};
        using(var stream=new MemoryStream()){
            using(var compressed=new DeflateStream(stream,System.IO.Compression.CompressionLevel.Fastest,true))
                using(var writer=new BinaryWriter(compressed))
                    foreach(var p in sampled)for(int axis=0;axis<3;axis++){
                        float v=result.range[axis]>1e-9f?(p[axis]-result.minimum[axis])/result.range[axis]:0;
                        writer.Write((ushort)Mathf.RoundToInt(Mathf.Clamp01(v)*65535));
                    }
            result.packed=Convert.ToBase64String(stream.ToArray());
        }
        return result;
    }
    static bool Capsule(ref Vector3 p,Vector3 foot,float radius,float height,float anatomicalRadius){
        var center=foot+Vector3.up*Mathf.Clamp(p.y-foot.y,anatomicalRadius,Mathf.Max(anatomicalRadius,height-anatomicalRadius));
        var offset=p-center;float distance=offset.magnitude;if(distance>=radius)return false;
        p=center+(distance>1e-7f?offset/distance:Vector3.forward)*radius;return true;
    }
    static bool Box(ref Vector3 p,Bounds box,Matrix4x4 world,Matrix4x4 inv,float skin){
        var local=inv.MultiplyPoint3x4(p)-box.center;Vector3 half=box.extents;
        float margin=float.PositiveInfinity;int side=0;for(int i=0;i<3;i++){
            float scale=((Vector3)world.GetColumn(i)).magnitude;float depth=(half[i]-Mathf.Abs(local[i]))*scale+skin;
            if(depth<=0)return false;if(depth<margin){margin=depth;side=i;}
        }
        Vector3 n=((Vector3)world.GetColumn(side)).normalized*(local[side]<0?-1:1);p+=n*margin;return true;
    }
}

