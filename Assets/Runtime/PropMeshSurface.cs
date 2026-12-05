using System.Collections.Generic;
using System.Runtime.CompilerServices;
using UnityEngine;

internal sealed class PropMeshSurface
{
    readonly struct Face
    {
        internal readonly Vector3 a,ab,ac;
        internal readonly int first;
        internal readonly Vector3 low,high;
        internal Face(Vector3 a,Vector3 b,Vector3 c,int first){
            this.first=first;
            this.a=a;ab=b-a;ac=c-a;low=Vector3.Min(a,Vector3.Min(b,c));high=Vector3.Max(a,Vector3.Max(b,c));
        }
        internal bool Overlaps(Vector3 p,Vector3 q)=>
            p.x<=high.x && q.x>=low.x && p.y<=high.y && q.y>=low.y && p.z<=high.z && q.z>=low.z;
        internal float Hit(Vector3 start,Vector3 delta)
        {
            var h=Vector3.Cross(delta,ac);float det=Vector3.Dot(ab,h);
            if(det*det<=1e-12f*ab.sqrMagnitude*h.sqrMagnitude)return float.PositiveInfinity;
            var p=start-a;float u=Vector3.Dot(p,h)/det;if(u<0||u>1)return float.PositiveInfinity;
            var q=Vector3.Cross(p,ab);float v=Vector3.Dot(delta,q)/det;if(v<0||u+v>1)return float.PositiveInfinity;
            float t=Vector3.Dot(ac,q)/det;return t>=0?t:float.PositiveInfinity;
        }
    }

    // 同一网格的手指接触与布景落脚共用三角面索引，网格释放后索引也能回收。
    static readonly ConditionalWeakTable<Mesh,PropMeshSurface> cache=new ConditionalWeakTable<Mesh,PropMeshSurface>();
    internal static PropMeshSurface Read(Mesh mesh)=>cache.GetValue(mesh,m=>new PropMeshSurface(m));

    struct Node{internal Vector3 low,high;internal int begin,end,left,right;}
    readonly Face[] triangles;
    readonly List<Node> nodes=new List<Node>();
    Bounds bounds;
    readonly Vector3[] clipA=new Vector3[8],clipB=new Vector3[8];

    // 两个三角形沿 direction 的投影重叠区是凸多边形。最大法向分离量出现在它的顶点。
    float ProjectedGap(Face face,Vector3 a,Vector3 b,Vector3 c,Vector3 direction)
        =>ProjectedGap(face,a,b,c,direction,out _);
    float ProjectedGap(Face face,Vector3 a,Vector3 b,Vector3 c,Vector3 direction,out Vector3 limitingPoint)
    {
        limitingPoint=Vector3.zero;
        var normal=Vector3.Cross(face.ab,face.ac);
        float divisor=Vector3.Dot(normal,direction);
        if(divisor*divisor<1e-12f*normal.sqrMagnitude*direction.sqrMagnitude || divisor==0)return 0;
        clipA[0]=a;clipA[1]=b;clipA[2]=c;int size=3;
        var input=clipA;var output=clipB;
        for(int edge=0;edge<3;edge++){
            var start=edge==0?face.a:edge==1?face.a+face.ab:face.a+face.ac;
            var segment=edge==0?face.ab:edge==1?face.ac-face.ab:-face.ac;
            var inward=Vector3.Cross(direction,segment)*Mathf.Sign(divisor);
            int next=0;var prev=input[size-1];float old=Vector3.Dot(inward,prev-start);
            for(int i=0;i<size;i++){
                var p=input[i];float s=Vector3.Dot(inward,p-start);
                if((old<0)!=(s<0))output[next++]=Vector3.LerpUnclamped(prev,p,old/(old-s));
                if(s>=0)output[next++]=p;
                prev=p;old=s;
            }
            if(next==0)return 0;
            var swap=input;input=output;output=swap;size=next;
        }
        float distance=0;
        for(int i=0;i<size;i++){
            float gap=Vector3.Dot(normal,face.a-input[i])/divisor;
            if(gap>distance){distance=gap;limitingPoint=input[i];}
        }
        return distance;
    }
    internal float Separation(Vector3 a,Vector3 b,Vector3 c,Vector3 direction)
    {
        if(nodes.Count==0)return 0;
        var e=bounds.extents;var d=direction;
        float far=Vector3.Dot(bounds.center,d)+Mathf.Abs(d.x)*e.x+Mathf.Abs(d.y)*e.y+Mathf.Abs(d.z)*e.z;
        float range=far-Mathf.Min(Vector3.Dot(a,d),Mathf.Min(Vector3.Dot(b,d),Vector3.Dot(c,d)));
        if(range<=0)return 0;
        var sweep=d*(range/d.sqrMagnitude);
        var low=Vector3.Min(a,Vector3.Min(b,c))+Vector3.Min(sweep,Vector3.zero);
        var high=Vector3.Max(a,Vector3.Max(b,c))+Vector3.Max(sweep,Vector3.zero);
        float best=0;
        void Visit(int id){
            var node=nodes[id];if(low.x>node.high.x||high.x<node.low.x||low.y>node.high.y||high.y<node.low.y||low.z>node.high.z||high.z<node.low.z)return;
            if(node.left!=0){Visit(node.left);Visit(node.right);return;}
            for(int i=node.begin;i<node.end;i++)
                if(triangles[i].Overlaps(low,high))best=Mathf.Max(best,ProjectedGap(triangles[i],a,b,c,d));
        }
        Visit(0);return best;
    }

    // 两掌已转入同一掌面坐标。只比较投影重叠且可能超过当前净距的面。
    internal float PalmSeparation(Vector3 a,Vector3 b,Vector3 c,float best,ref Vector3 point)
    {
        if(nodes.Count==0)return best;
        var face=new Face(a,b,c,0);
        return PalmSeparation(0,ref face,best,ref point);
    }
    float PalmSeparation(int index,ref Face active,float best,ref Vector3 point)
    {
        var n=nodes[index];
        if(active.low.x>n.high.x || active.high.x<n.low.x || active.low.y>n.high.y ||
            active.high.y<n.low.y || active.low.z+best>=n.high.z)return best;
        if(n.left!=0){
            best=PalmSeparation(n.left,ref active,best,ref point);
            return PalmSeparation(n.right,ref active,best,ref point);
        }
        for(int i=n.begin;i<n.end;i++){
            ref var f=ref triangles[i];
            if(active.low.z+best>=f.high.z || active.low.x>f.high.x || active.high.x<f.low.x ||
                active.low.y>f.high.y || active.high.y<f.low.y)continue;
            float gap=ProjectedGap(f,active.a,active.a+active.ab,active.a+active.ac,Vector3.forward,out var support);
            if(gap>best){best=gap;point=support;}
        }
        return best;
    }

    PropMeshSurface(Mesh mesh):this(mesh.vertices,mesh.triangles){bounds=mesh.bounds;}
    internal PropMeshSurface(Vector3[] vertices,int[] indices)
    {
        triangles=new Face[indices.Length/3];
        for(int i=0;i<triangles.Length;i++){
            int at=i*3;triangles[i]=new Face(vertices[indices[at]],vertices[indices[at+1]],vertices[indices[at+2]],at);
        }
        if(triangles.Length>0){Split(0,triangles.Length);bounds.SetMinMax(nodes[0].low,nodes[0].high);}
    }
    // 对手的手指每帧改变姿势。保留原来的三角形分组，只更新世界坐标和树节点的包围盒。
    internal void Refit(Vector3[] vertices,int[] indices)
    {
        for(int i=0;i<triangles.Length;i++){
            int at=triangles[i].first;triangles[i]=new Face(vertices[indices[at]],vertices[indices[at+1]],vertices[indices[at+2]],at);
        }
        for(int i=nodes.Count-1;i>=0;i--){
            var n=nodes[i];
            if(n.left!=0){
                n.low=Vector3.Min(nodes[n.left].low,nodes[n.right].low);n.high=Vector3.Max(nodes[n.left].high,nodes[n.right].high);
            }else{
                n.low=triangles[n.begin].low;n.high=triangles[n.begin].high;
                for(int j=n.begin+1;j<n.end;j++){n.low=Vector3.Min(n.low,triangles[j].low);n.high=Vector3.Max(n.high,triangles[j].high);}
            }
            nodes[i]=n;
        }
        if(nodes.Count>0)bounds.SetMinMax(nodes[0].low,nodes[0].high);
    }
    int Split(int begin,int end)
    {
        var node=new Node{low=triangles[begin].low,high=triangles[begin].high,begin=begin,end=end};
        for(int i=begin+1;i<end;i++){node.low=Vector3.Min(node.low,triangles[i].low);node.high=Vector3.Max(node.high,triangles[i].high);}
        int id=nodes.Count;nodes.Add(node);
        if(end-begin>8){
            var size=node.high-node.low;
            int axis=size.x>size.y?(size.x>size.z?0:2):(size.y>size.z?1:2);
            System.Array.Sort(triangles,begin,end-begin,Comparers[axis]);
            int mid=(begin+end)/2;node.left=Split(begin,mid);node.right=Split(mid,end);nodes[id]=node;
        }
        return id;
    }
    static readonly IComparer<Face>[] Comparers={Axis(0),Axis(1),Axis(2)};
    static IComparer<Face> Axis(int axis)=>Comparer<Face>.Create((a,b)=>(a.low[axis]+a.high[axis]).CompareTo(b.low[axis]+b.high[axis]));
    internal bool Overlaps(Bounds sweep,Matrix4x4 local)
    {
        var x=local.MultiplyVector(Vector3.right*sweep.extents.x);
        var y=local.MultiplyVector(Vector3.up*sweep.extents.y);
        var z=local.MultiplyVector(Vector3.forward*sweep.extents.z);
        Vector3 Abs(Vector3 v)=>new Vector3(Mathf.Abs(v.x),Mathf.Abs(v.y),Mathf.Abs(v.z));
        var box=new Bounds(local.MultiplyPoint3x4(sweep.center),2*(Abs(x)+Abs(y)+Abs(z)));
        return nodes.Count>0 && box.Intersects(bounds);
    }
    // BVH 在模型空间剔除，入选三角形在世界空间与运动球求交，非均匀缩放不会改变技能的米制半径。
    internal float SweepSphere(Matrix4x4 world,Vector3 start,Vector3 end,float radius,out Vector3 normal)
    {
        normal=Vector3.zero;
        if(nodes.Count==0 || world.determinant==0)return float.PositiveInfinity;
        var local=world.inverse;
        var a=local.MultiplyPoint3x4(start);var b=local.MultiplyPoint3x4(end);
        Vector3 rowRadius=new Vector3(new Vector3(local.m00,local.m01,local.m02).magnitude,
            new Vector3(local.m10,local.m11,local.m12).magnitude,new Vector3(local.m20,local.m21,local.m22).magnitude)*radius;
        var low=Vector3.Min(a,b)-rowRadius;var high=Vector3.Max(a,b)+rowRadius;
        var delta=end-start;float best=float.PositiveInfinity;Vector3 selected=Vector3.zero;
        void Visit(int index){
            var node=nodes[index];
            if(low.x>node.high.x || high.x<node.low.x || low.y>node.high.y || high.y<node.low.y || low.z>node.high.z || high.z<node.low.z)return;
            if(node.left!=0){Visit(node.left);Visit(node.right);return;}
            for(int i=node.begin;i<node.end;i++){
                ref var face=ref triangles[i];if(!face.Overlaps(low,high))continue;
                var point=world.MultiplyPoint3x4(face.a);
                float time=SweepFace(start,delta,radius,point,point+world.MultiplyVector(face.ab),point+world.MultiplyVector(face.ac),out var n);
                if(time<best){best=time;selected=n;}
            }
        }
        Visit(0);normal=selected;return best;
    }

    // 球扫过三角面时，首次接触落在面内、三条棱或三个顶点上。每种都量到球心到达的时间。
    static float SweepFace(Vector3 start,Vector3 delta,float radius,Vector3 a,Vector3 b,Vector3 c,out Vector3 normal)
    {
        float best=float.PositiveInfinity;var selected=Vector3.zero;
        var n=Vector3.Cross(b-a,c-a);float area=n.magnitude;
        if(area>0)n/=area;
        void Accept(float t,Vector3 away){
            if(t<0 || t>1 || t>=best)return;
            best=t;selected=away.sqrMagnitude>1e-12f?away.normalized:(Vector3.Dot(n,delta)>0?-n:n);
        }
        float First(Vector3 offset,Vector3 travel){
            float outside=offset.sqrMagnitude-radius*radius;if(outside<=0)return 0;
            float vel=travel.sqrMagnitude,along=Vector3.Dot(offset,travel);
            float disc=along*along-vel*outside;
            if(vel<1e-14f || along>=0 || disc<0)return float.PositiveInfinity;
            return outside/(-along+Mathf.Sqrt(disc));
        }
        void Edge(Vector3 p,Vector3 q){
            var line=q-p;float length=line.sqrMagnitude;var from=start-p;
            float at=First(from,delta);if(at<=1)Accept(at,from+delta*at);
            if(length<1e-14f)return;
            float u=Vector3.Dot(from,line)/length,du=Vector3.Dot(delta,line)/length;
            var across=from-u*line;var velocity=delta-du*line;
            at=First(across,velocity);
            if(at>1)return;
            float foot=u+du*at;if(foot>=0 && foot<=1)Accept(at,across+velocity*at);
        }
        if(n.sqrMagnitude>.5f){
            float height=Vector3.Dot(start-a,n);float sign=height<0?-1f:1f;
            float approach=Vector3.Dot(delta,n)*sign;
            float t=Mathf.Abs(height)<=radius?0:approach<0?(radius-Mathf.Abs(height))/approach:float.PositiveInfinity;
            if(t<=1){
                var center=start+delta*t;var h=Vector3.Dot(center-a,n);var p=center-n*h;
                if(Vector3.Dot(Vector3.Cross(b-a,p-a),n)>=0 && Vector3.Dot(Vector3.Cross(c-b,p-b),n)>=0 &&
                   Vector3.Dot(Vector3.Cross(a-c,p-c),n)>=0)Accept(t,n*(h<0?-1f:1f));
            }
        }
        Edge(a,b);Edge(b,c);Edge(c,a);
        normal=selected;return best;
    }

    internal float Hit(Vector3 start,Vector3 delta)=>Hit(start,delta,out _);

    internal float Hit(Vector3 start,Vector3 delta,out Vector3 normal)
    {
        normal=Vector3.zero;
        if(nodes.Count==0)return float.PositiveInfinity;
        int hitFace=-1;
        var end=start+delta;var low=Vector3.Min(start,end);var high=Vector3.Max(start,end);
        float best=float.PositiveInfinity;
        void Visit(int id){
            var n=nodes[id];
            if(low.x>n.high.x || high.x<n.low.x || low.y>n.high.y || high.y<n.low.y || low.z>n.high.z || high.z<n.low.z)return;
            if(n.left!=0){Visit(n.left);Visit(n.right);return;}
            for(int i=n.begin;i<n.end;i++){
                ref var face=ref triangles[i];if(!face.Overlaps(low,high))continue;
                float t=face.Hit(start,delta);if(t<best && t<=1){best=t;hitFace=i;}
            }
        }
        Visit(0);
        if(hitFace>=0)normal=Vector3.Cross(triangles[hitFace].ab,triangles[hitFace].ac).normalized;
        return best;
    }
}
