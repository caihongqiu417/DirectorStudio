using System.Collections.Generic;
using System.Runtime.CompilerServices;
using UnityEngine;

/* 单手握物时，沿每根手指的闭合弧扫过真实蒙皮顶点。先碰到道具的手指停住，其余手指继续合拢。 */
internal sealed partial class ActorHandGrip
{
    readonly SkinnedMeshRenderer[] skins;
    List<Pad>[] pads;
    List<(Pad a,Pad b,Pad c)>[] faces;
    HashSet<SkinBone>[] skinBones;
    Transform heldRoot;
    MeshFilter[] heldMeshes;
    readonly List<(SurfaceMesh mesh,Matrix4x4 local)> surfaces=new List<(SurfaceMesh,Matrix4x4)>();
    readonly List<(SurfaceMesh mesh,Matrix4x4 local)> nearby=new List<(SurfaceMesh,Matrix4x4)>();

    sealed class SkinBone
    {
        internal Transform joint;
        internal Matrix4x4 bind,matrix;
        internal void Update()=>matrix=joint!=null?joint.localToWorldMatrix*bind:Matrix4x4.zero;
    }
    sealed class Pad
    {
        internal SkinBone[] bones;
        internal Vector3 vertex,previous,current;
        internal BoneWeight weights;

        internal Vector3 Position()
        {
            Vector3 p=Vector3.zero;
            void Add(int i,float w){
                if(w>0)p+=w*bones[i].matrix.MultiplyPoint3x4(vertex);
            }
            Add(weights.boneIndex0,weights.weight0);Add(weights.boneIndex1,weights.weight1);
            Add(weights.boneIndex2,weights.weight2);Add(weights.boneIndex3,weights.weight3);
            return p;
        }
    }

    void ReadPads()
    {
        pads=new List<Pad>[fingers.Length];
        faces=new List<(Pad,Pad,Pad)>[fingers.Length];
        skinBones=new HashSet<SkinBone>[fingers.Length];
        var digits=new Dictionary<Transform,int>();
        for(int digit=0;digit<fingers.Length;digit++){
            pads[digit]=new List<Pad>();
            faces[digit]=new List<(Pad,Pad,Pad)>();
            skinBones[digit]=new HashSet<SkinBone>();
            if(fingers[digit]!=null)foreach(var joint in fingers[digit].joints)digits[joint]=digit;
        }
        foreach(var skin in skins){
            var mesh=skin.sharedMesh;
            if(!skin.enabled || !skin.gameObject.activeInHierarchy || mesh==null || !mesh.isReadable)continue;
            var bones=skin.bones;
            bool hasFinger=false;
            foreach(var bone in bones)if(bone!=null && digits.ContainsKey(bone)){hasFinger=true;break;}
            if(!hasFinger)continue;

            var bind=mesh.bindposes;var vertices=mesh.vertices;var weights=mesh.boneWeights;
            if(weights.Length!=vertices.Length || bind.Length!=bones.Length)continue;
            // Unity 将最大影响权重排在首位。保留整套蒙皮权重来计算表皮，避免把关节附近的顶点当成刚体。
            var labels=new int[vertices.Length];
            for(int i=0;i<weights.Length;i++){
                var w=weights[i];var joint=bones[w.boneIndex0];
                labels[i]=joint!=null && digits.TryGetValue(joint,out int digit)?digit:-1;
            }
            var groups=new Dictionary<(int,int),Pad>();
            var bindings=new SkinBone[bones.Length];
            Pad Sample(int i,int d){
                if(groups.TryGetValue((i,d),out var existing))return existing;
                void Use(int j,float weight){
                    if(weight<=0)return;
                    if(bindings[j]==null)bindings[j]=new SkinBone{joint=bones[j],bind=bind[j]};
                    skinBones[d].Add(bindings[j]);
                }
                var w=weights[i];Use(w.boneIndex0,w.weight0);Use(w.boneIndex1,w.weight1);Use(w.boneIndex2,w.weight2);Use(w.boneIndex3,w.weight3);
                var s=new Pad{vertex=vertices[i],weights=w,bones=bindings};
                groups[(i,d)]=s;pads[d].Add(s);return s;
            }
            // 稀疏蒙皮的三角面可能横穿窄边而三个顶点都在外面。手腕与指根共享的面也归入对应手指。
            var indices=mesh.triangles;
            for(int i=0;i<indices.Length;i+=3){
                int a=indices[i],b=indices[i+1],c=indices[i+2];
                int d=labels[a]>=0?labels[a]:labels[b]>=0?labels[b]:labels[c];if(d<0)continue;
                faces[d].Add((Sample(a,d),Sample(b,d),Sample(c,d)));
            }
        }
    }

    internal int StopAtSurface(Transform prop)
    {
        if(!applied)return 0;
        if(pads==null)ReadPads();
        if(prop!=heldRoot){heldRoot=prop;heldMeshes=prop.GetComponentsInChildren<MeshFilter>();}
        surfaces.Clear();
        foreach(var part in heldMeshes){
            if(!part || !part.gameObject.activeInHierarchy || !part.sharedMesh || !part.sharedMesh.isReadable)continue;
            var renderer=part.GetComponent<MeshRenderer>();
            if(renderer!=null && renderer.enabled)
                surfaces.Add((propMeshes.GetValue(part.sharedMesh,MakeSurfaceMesh),part.transform.worldToLocalMatrix));
        }
        if(surfaces.Count==0)return 0;
        float Sweep(Vector3 start,Vector3 end,float fraction){
            var delta=end-start;float length=delta.magnitude;if(length<1e-6f)return fraction;
            foreach(var part in nearby){
                float hit=part.mesh.Hit(part.local.MultiplyPoint3x4(start),part.local.MultiplyVector(delta));
                if(hit<=1)fraction=Mathf.Min(fraction,Mathf.Max(0,hit-.0005f/length));
            }
            return fraction;
        }
        int stopped=0;
        for(int digit=0;digit<fingers.Length;digit++){
            var finger=fingers[digit];var surface=pads[digit];
            if(finger==null || surface.Count==0)continue;
            for(int i=0;i<finger.joints.Length;i++)finger.beforeFit[i]=finger.joints[i].localRotation;
            void Set(float fraction){
                for(int i=0;i<finger.joints.Length;i++)
                    finger.joints[i].localRotation=Quaternion.Slerp(finger.raw[i],finger.beforeFit[i],fraction);
                foreach(var bone in skinBones[digit])bone.Update();
            }
            Set(0);
            foreach(var p in surface)p.previous=p.Position();
            // 将关节转弯分成四段。交点前保留半毫米，避免贴面时曲线与弦的偏差使指腹进入物面。
            const int steps=4;
            for(int step=1;step<=steps;step++){
                Set(step/(float)steps);
                float fraction=1;
                var box=new Bounds(surface[0].previous,Vector3.zero);
                foreach(var p in surface){p.current=p.Position();box.Encapsulate(p.previous);box.Encapsulate(p.current);}
                nearby.Clear();
                foreach(var part in surfaces)
                    if(part.mesh.Overlaps(box,part.local))nearby.Add((part.mesh,part.local));
                if(nearby.Count==0){foreach(var p in surface)p.previous=p.current;continue;}
                foreach(var p in surface)fraction=Sweep(p.previous,p.current,fraction);
                foreach(var face in faces[digit]){
                    var a=face.a;var b=face.b;var c=face.c;
                    fraction=Sweep((a.previous+b.previous+c.previous)/3,(a.current+b.current+c.current)/3,fraction);
                }
                if(fraction<1){Set((step-1+fraction)/steps);stopped++;break;}
                foreach(var p in surface)p.previous=p.current;
            }
        }
        return stopped;
    }

    // 同一网格共享按空间拆分的包围盒。网格的托管对象释放时，索引同时释放。
    static readonly ConditionalWeakTable<Mesh,SurfaceMesh> propMeshes=new ConditionalWeakTable<Mesh,SurfaceMesh>();
    static SurfaceMesh MakeSurfaceMesh(Mesh mesh)=>new SurfaceMesh(mesh);
    readonly struct Face
    {
        readonly Vector3 a,ab,ac;
        internal readonly Vector3 low,high;
        internal Face(Vector3 a,Vector3 b,Vector3 c){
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
    sealed class SurfaceMesh
    {
        struct Node{internal Vector3 low,high;internal int begin,end,left,right;}
        readonly Face[] triangles;
        readonly List<Node> nodes=new List<Node>();
        readonly Bounds bounds;

        internal SurfaceMesh(Mesh mesh)
        {
            var v=mesh.vertices;var ix=mesh.triangles;bounds=mesh.bounds;triangles=new Face[ix.Length/3];
            for(int i=0;i<triangles.Length;i++)triangles[i]=new Face(v[ix[i*3]],v[ix[i*3+1]],v[ix[i*3+2]]);
            if(triangles.Length>0)Split(0,triangles.Length);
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
        internal float Hit(Vector3 start,Vector3 delta)
        {
            var end=start+delta;var low=Vector3.Min(start,end);var high=Vector3.Max(start,end);
            float best=float.PositiveInfinity;
            void Visit(int id){
                var n=nodes[id];
                if(low.x>n.high.x || high.x<n.low.x || low.y>n.high.y || high.y<n.low.y || low.z>n.high.z || high.z<n.low.z)return;
                if(n.left!=0){Visit(n.left);Visit(n.right);return;}
                for(int i=n.begin;i<n.end;i++){
                    ref var face=ref triangles[i];if(face.Overlaps(low,high))best=Mathf.Min(best,face.Hit(start,delta));
                }
            }
            Visit(0);return best;
        }
    }
}
