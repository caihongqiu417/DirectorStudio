using System;
using UnityEngine;

internal sealed partial class PropMeshSurface
{
    // Static walk meshes share Read's BVH. Keep the exact indexed endpoints because
    // adding a rounded edge back to a can move a shared vertex by one float ULP.
    Vector3[] walkVertices;
    int[] walkIndices;

    internal static PropMeshSurface ReadWalkSurface(Mesh mesh)
    {
        var surface=Read(mesh);
        if(surface.walkVertices==null)
        {
            surface.walkIndices=mesh.triangles;
            surface.walkVertices=mesh.vertices;
        }
        return surface;
    }

    // Woop, Benthin & Wald, https://jcgt.org/published/0002/01/05/paper.pdf
    // Evaluate a shared edge in the same order in both faces, reversing only its sign.
    static double WalkEdge(double ax,double ay,double bx,double by)
    {
        if(ax>bx || (ax==bx && ay>by))return -(bx*ay-by*ax);
        return ax*by-ay*bx;
    }

    // Local segment, closed at both ends. Return a fraction of delta, never metres.
    internal float HitWalkSurface(Vector3 start,Vector3 delta,out Vector3 normal)
    {
        normal=Vector3.zero;
        if(nodes.Count==0)return float.PositiveInfinity;
        int kz=Math.Abs(delta.x)>=Math.Abs(delta.y)?0:1;
        if(Math.Abs(delta.z)>Math.Abs(delta[kz]))kz=2;
        double dz=delta[kz];
        if(dz==0)return float.PositiveInfinity;
        int kx=(kz+1)%3,ky=(kx+1)%3;
        if(dz<0){int swap=kx;kx=ky;ky=swap;}
        double sx=delta[kx]/dz,sy=delta[ky]/dz;
        void Project(Vector3 p,out double x,out double y,out double z)
        {
            // Widen before subtracting. Projection depends only on the ray and vertex.
            double w=(double)p[kz]-start[kz];
            x=((double)p[kx]-start[kx])-sx*w;
            y=((double)p[ky]-start[ky])-sy*w;
            z=w/dz;
        }

        var end=start+delta;
        var low=Vector3.Min(start,end);
        var high=Vector3.Max(start,end);
        double best=double.PositiveInfinity;
        var bestNormal=Vector3.zero;
        void Visit(int id)
        {
            var n=nodes[id];
            if(low.x>n.high.x || high.x<n.low.x || low.y>n.high.y || high.y<n.low.y || low.z>n.high.z || high.z<n.low.z)return;
            if(n.left!=0){Visit(n.left);Visit(n.right);return;}
            for(int i=n.begin;i<n.end;i++)
            {
                ref var face=ref triangles[i];
                if(!face.Overlaps(low,high))continue;
                var a=face.a;
                var b=walkVertices!=null?walkVertices[walkIndices[face.first+1]]:a+face.ab;
                var c=walkVertices!=null?walkVertices[walkIndices[face.first+2]]:a+face.ac;
                Project(a,out double ax,out double ay,out double az);
                Project(b,out double bx,out double by,out double bz);
                Project(c,out double cx,out double cy,out double cz);
                double wa=WalkEdge(bx,by,cx,cy),wb=WalkEdge(cx,cy,ax,ay),wc=WalkEdge(ax,ay,bx,by);
                if((wa<0 || wb<0 || wc<0) && (wa>0 || wb>0 || wc>0))continue;
                double sum=wa+wb+wc;
                if(sum==0)continue;
                double t=(wa*az+wb*bz+wc*cz)/sum;
                if(!(t>=0 && t<=1 && t<best))continue;

                // Unity's Vector3.normalized discards very small but valid faces.
                double ux=(double)b.x-a.x,uy=(double)b.y-a.y,uz=(double)b.z-a.z;
                double vx=(double)c.x-a.x,vy=(double)c.y-a.y,vz=(double)c.z-a.z;
                double nx=uy*vz-uz*vy,ny=uz*vx-ux*vz,nz=ux*vy-uy*vx;
                double length=Math.Sqrt(nx*nx+ny*ny+nz*nz);
                if(!(length>0) || double.IsInfinity(length))continue;
                bestNormal=new Vector3((float)(nx/length),(float)(ny/length),(float)(nz/length));
                best=t;
            }
        }
        Visit(0);
        normal=bestNormal;
        return (float)best;
    }
}
