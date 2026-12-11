using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Rendering;

[Serializable] public sealed class ImpactSparkSettings
{
    public bool enabled;
    public int count=24;
    public float speedScale=.75f,lifetime=.45f,minSpeed=.3f;
}

public sealed partial class SetDesigner
{
    ImpactSparks impactSparks;
    internal void ApplyImpactSparks(DirectorProject doc,int frame)
    {
        if(impactSparks==null){
            if(!doc.props.Exists(p=>p.physics?.enabled==true && p.physics.sparks?.enabled==true))return;
            var material=Own(surface,"火星");material.SetColor("_Color",new Color(.2f,.07f,.01f));
            material.SetColor("_Glow",new Color(3f,1.03f,.28f));
            impactSparks=Child(transform,"碰撞火星").gameObject.AddComponent<ImpactSparks>();
            impactSparks.Initialize(material);
        }
        impactSparks.Evaluate(doc,frame);
    }
}

/* 所有火星按接触记录和场次帧重新求位置。同一份发光三角形进入摄影机和路径追踪。 */
public sealed class ImpactSparks : MonoBehaviour
{
    readonly List<Vector3> vertices=new List<Vector3>();
    readonly List<int> triangles=new List<int>();
    Mesh mesh;
    MeshRenderer display;
    internal int Count {get;private set;}
    internal int Revision {get;private set;}
    internal void Initialize(Material material)
    {
        mesh=new Mesh{name="碰撞火星",indexFormat=IndexFormat.UInt32};mesh.MarkDynamic();
        gameObject.AddComponent<MeshFilter>().sharedMesh=mesh;
        display=gameObject.AddComponent<MeshRenderer>();display.sharedMaterial=material;display.enabled=false;
        display.shadowCastingMode=ShadowCastingMode.Off;
    }
    static uint Hash(uint state,string text){foreach(char c in text)state=unchecked((state^c)*16777619u);return state;}
    static float Random(ref uint state){state=unchecked(1664525u*state+1013904223u);return (state>>8)*(1f/16777216f);}
    static Vector3 Side(Vector3 axis)=>Vector3.Cross(axis,Mathf.Abs(axis.y)<.85f?Vector3.up:Vector3.right).normalized;
    void Burst(ImpactSparkSettings s,PropHit hit,uint seed,float age)
    {
        if(age<0 || age>=s.lifetime || hit.relativeSpeed<=0 || hit.relativeSpeed<s.minSpeed || hit.normal.sqrMagnitude<.5f)return;
        Vector3 n=hit.normal.normalized,u=Side(n),v=Vector3.Cross(n,u);
        int count=Mathf.Clamp(s.count,0,128);
        for(int i=0;i<count;i++){
            float angle=Random(ref seed)*2*Mathf.PI,elevation=Mathf.Lerp(.22f,.92f,Random(ref seed));
            Vector3 dir=elevation*n+Mathf.Sqrt(1-elevation*elevation)*(Mathf.Cos(angle)*u+Mathf.Sin(angle)*v);
            Vector3 velocity=dir*(hit.relativeSpeed*s.speedScale*Mathf.Lerp(.45f,1.12f,Random(ref seed)));
            float life=s.lifetime*Mathf.Lerp(.6f,1f,Random(ref seed));
            if(age>=life || velocity.sqrMagnitude<.0001f)continue;

            // 毫米级颗粒沿短弧形成有厚度的拖尾，越过原接触面或冷却后消失。
            Vector3 displacement=age*(velocity+.5f*Physics.gravity*age);
            if(Vector3.Dot(displacement,n)<0)continue;
            float radius=.007f*Mathf.Sqrt(1-age/life);
            var center=hit.point+n*radius+displacement;
            var tangent=velocity+Physics.gravity*age;
            var axis=tangent.sqrMagnitude>.0001f?tangent.normalized:dir;
            var side=Side(axis);var across=Vector3.Cross(axis,side);
            float length=Mathf.Max(2*radius,tangent.magnitude*Mathf.Min(age,.023f));
            vertices.Add(center-axis*length);vertices.Add(center+axis*radius);
            vertices.Add(center+side*radius);
            vertices.Add(center+(-.5f*side+.8660254f*across)*radius);
            vertices.Add(center+(-.5f*side-.8660254f*across)*radius);
        }
    }
    internal void Evaluate(DirectorProject doc,int frame)
    {
        vertices.Clear();
        foreach(var p in doc.props){
            var s=p.physics?.sparks;
            if(s==null || !s.enabled || !p.physics.enabled || p.bake?.hits==null)continue;
            uint propSeed=Hash(2166136261u,p.id);
            foreach(var hit in p.bake.hits){
                if(hit.frame>frame)break;
                float age=(frame-hit.frame+hit.remainingFrame)/Mathf.Max(1,doc.fps);
                if(age<s.lifetime)Burst(s,hit,Hash(propSeed^(uint)hit.frame,hit.other),age);
            }
        }
        int count=vertices.Count/5;
        if(count==0 && Count==0)return;
        bool topology=count!=Count;Count=count;Revision++;
        if(topology)mesh.Clear();
        display.enabled=count>0;
        if(count==0)return;
        var toLocal=transform.worldToLocalMatrix;
        for(int i=0;i<vertices.Count;i++)vertices[i]=toLocal.MultiplyPoint3x4(vertices[i]);
        mesh.SetVertices(vertices);
        if(topology){
            triangles.Clear();
            for(int i=0;i<vertices.Count;i+=5)for(int side=0;side<3;side++){
                int a=i+2+side,b=i+2+(side+1)%3;
                triangles.Add(i);triangles.Add(b);triangles.Add(a);
                triangles.Add(i+1);triangles.Add(a);triangles.Add(b);
            }
            mesh.SetTriangles(triangles,0,false);
        }
        mesh.RecalculateNormals();mesh.RecalculateBounds();
    }
    void OnDestroy(){if(mesh!=null)Destroy(mesh);}
}
