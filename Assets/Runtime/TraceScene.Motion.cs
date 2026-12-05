using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using UnityEngine;

internal sealed partial class TraceScene
{
    [StructLayout(LayoutKind.Sequential)]
    struct VertexMotion { public Vector3 a,b,c,na,nb,nc; }
    readonly List<VertexMotion> motion=new List<VertexMotion>();
    readonly List<Part> movingParts=new List<Part>();
    readonly List<Vector3> endVertices=new List<Vector3>(),endNormals=new List<Vector3>();
    ComputeBuffer motionBuffer;

    // 同一张脸/同一个物件的顶点在开、关快门之间插值。静态场景不复制几何。
    internal void SampleEndPose(float fraction,Action next,Action restore)
    {
        bool refit=movingParts.Count>0;
        foreach(var p in movingParts)
        {
            for(int i=p.start;i<p.start+p.material.Length;i++)triangles[i].meta.w=0;
            geometry.SetData(triangles,p.start,p.start,p.material.Length);
        }
        movingParts.Clear();motion.Clear();
        if(fraction>0)
        {
            try
            {
                next();
                foreach(var p in parts)
                {
                    // 火星几何已沿速度拉出短尾，前后两帧的粒数也可能随碰撞改变。
                    if(p.rain!=null || p.sparks!=null || p.combat!=null || p.renderer==null || (p.baked==null && p.cloth==null && p.transform==p.renderer.localToWorldMatrix))continue;
                    Mesh mesh=p.mesh;
                    if(p.baked!=null){((SkinnedMeshRenderer)p.renderer).BakeMesh(p.baked,true);mesh=p.baked;}
                    Matrix4x4 tr=p.renderer.localToWorldMatrix,normalMatrix=tr.inverse.transpose;
                    mesh.GetVertices(endVertices);mesh.GetNormals(endNormals);
                    for(int i=0;i<endVertices.Count;i++)endVertices[i]=tr.MultiplyPoint3x4(endVertices[i]);
                    for(int i=0;i<endNormals.Count;i++)endNormals[i]=normalMatrix.MultiplyVector(endNormals[i]).normalized;
                    bool hasNormals=endNormals.Count==endVertices.Count;
                    movingParts.Add(p);
                    for(int i=0;i<p.material.Length;i++)
                    {
                        int j=i*3,a=p.corners[j],b=p.corners[j+1],c=p.corners[j+2];
                        int tri=p.start+i;var start=triangles[tri];
                        var end=new VertexMotion{
                            a=(endVertices[a]-(Vector3)start.a)*fraction,b=(endVertices[b]-(Vector3)start.b)*fraction,c=(endVertices[c]-(Vector3)start.c)*fraction};
                        if(hasNormals)
                        {
                            end.na=(endNormals[a]-(Vector3)start.na)*fraction;
                            end.nb=(endNormals[b]-(Vector3)start.nb)*fraction;
                            end.nc=(endNormals[c]-(Vector3)start.nc)*fraction;
                        }
                        triangles[tri].meta.w=motion.Count+1;
                        motion.Add(end);
                    }
                    geometry.SetData(triangles,p.start,p.start,p.material.Length);
                }
            }
            finally{restore();}
        }
        if(refit || movingParts.Count>0)UpdateBounds();
        if(motionBuffer==null || motionBuffer.count<Math.Max(1,motion.Count))
        {
            motionBuffer?.Release();motionBuffer=new ComputeBuffer(Math.Max(1,motion.Count),Marshal.SizeOf<VertexMotion>());
        }
        if(motion.Count>0)motionBuffer.SetData(motion);
    }

    void EndBounds(Triangle t,ref Vector3 lo,ref Vector3 hi)
    {
        if(t.meta.w<1)return;
        var d=motion[(int)t.meta.w-1];
        var a=(Vector3)t.a+d.a;var b=(Vector3)t.b+d.b;var c=(Vector3)t.c+d.c;
        lo=Vector3.Min(lo,Vector3.Min(a,Vector3.Min(b,c)));
        hi=Vector3.Max(hi,Vector3.Max(a,Vector3.Max(b,c)));
    }
}
