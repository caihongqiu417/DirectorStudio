using System;
using System.Collections.Generic;
using UnityEngine;

/* 一次近身求值持有双方上一帧和当前帧的可见顶点。出手只收手腕以远的面片；
   防守方保留整个演员，并标记属于指定前臂和手的面。刚性护甲和蒙皮衣物都按挂载骨段归属。 */
internal sealed class CombatActorSurface : IDisposable
{
    sealed class Part
    {
        internal Renderer renderer;
        internal Mesh mesh;
        internal int[] vertices;
        internal int offset,start,end;
        internal Vector3 low,high,lastLow,lastHigh;
    }
    readonly List<Part> parts=new List<Part>();
    readonly Mesh[] visibleMeshes;
    readonly int[] corners;
    readonly bool[] guards;
    struct Candidate{internal PropMeshSurface.MovingTriangle triangle;internal float first,last;internal bool guard;}
    readonly List<Candidate> nearby=new List<Candidate>();
    readonly Mesh baked=new Mesh();
    readonly List<Vector3> positions=new List<Vector3>();
    Vector3[] before,after;
    Vector3[] firstHandPose;
    PropMeshSurface tree;
    Vector3 handLow,handHigh,firstLow,firstHigh,lastLow,lastHigh;
    bool sampled;
    int marker=-1;

    internal CombatActorSurface(Renderer[] visible,Transform joint,bool handOnly)
    {
        visibleMeshes=Array.ConvertAll(visible,VisibleMesh);
        int count=0;var triangles=new List<int>();var guarding=new List<bool>();
        for(int draw=0;draw<visible.Length;draw++){
            var renderer=visible[draw];var mesh=visibleMeshes[draw];if(!mesh)continue;
            var skin=renderer as SkinnedMeshRenderer;
            bool InLimb(Transform bone)=>joint && bone && (bone==joint || bone.IsChildOf(joint));
            bool rigid=InLimb(renderer.transform);
            var bones=skin?skin.bones:Array.Empty<Transform>();
            var marked=Array.ConvertAll(bones,InLimb);
            bool usesLimb=Array.IndexOf(marked,true)>=0;
            if(handOnly && !usesLimb && !rigid)continue;
            var weights=usesLimb?mesh.boneWeights:Array.Empty<BoneWeight>();
            var limb=new bool[mesh.vertexCount];
            for(int i=0;i<limb.Length;i++){
                if(weights.Length==0){limb[i]=rigid;continue;}
                var w=weights[i];
                float amount=(marked[w.boneIndex0]?w.weight0:0)+(marked[w.boneIndex1]?w.weight1:0)
                           +(marked[w.boneIndex2]?w.weight2:0)+(marked[w.boneIndex3]?w.weight3:0);
                limb[i]=amount>=.5f;
            }
            var part=new Part{renderer=renderer,mesh=mesh,offset=count,start=triangles.Count};
            var referenced=new List<int>();var remap=new int[limb.Length];
            int Vertex(int k){
                if(remap[k]==0){referenced.Add(k);remap[k]=referenced.Count;}
                return part.offset+remap[k]-1;
            }
            var faces=mesh.triangles;
            for(int i=0;i<faces.Length;i+=3){
                int x=faces[i],y=faces[i+1],z=faces[i+2];
                bool belongs=limb[x]?limb[y]||limb[z]:limb[y]&&limb[z];
                if(handOnly && !belongs)continue;
                triangles.Add(Vertex(x));triangles.Add(Vertex(y));triangles.Add(Vertex(z));guarding.Add(belongs);
            }
            if(referenced.Count==0)continue;
            count+=referenced.Count;part.vertices=referenced.ToArray();part.end=triangles.Count;parts.Add(part);
        }
        corners=triangles.ToArray();guards=guarding.ToArray();before=new Vector3[count];after=new Vector3[count];
    }
    static Mesh VisibleMesh(Renderer renderer){
        if(!renderer.enabled || !renderer.gameObject.activeInHierarchy)return null;
        var mesh=renderer is SkinnedMeshRenderer skin?skin.sharedMesh:renderer.GetComponent<MeshFilter>()?.sharedMesh;
        return mesh && mesh.isReadable?mesh:null;
    }
    internal bool Matches(Renderer[] visible){
        if(visible.Length!=visibleMeshes.Length)return false;
        for(int i=0;i<visible.Length;i++)if(VisibleMesh(visible[i])!=visibleMeshes[i])return false;
        return true;
    }
    internal void Begin(){sampled=false;marker=-1;}

    internal void Sample(bool buildTree)
    {
        var swap=before;before=after;after=swap;
        foreach(var part in parts){
            Mesh mesh=part.mesh;
            if(part.renderer is SkinnedMeshRenderer skin){skin.BakeMesh(baked,false);mesh=baked;}
            mesh.GetVertices(positions);
            var matrix=part.renderer.localToWorldMatrix;
            int first=part.offset;
            var low=matrix.MultiplyPoint3x4(positions[part.vertices[0]]);var high=low;
            for(int i=0;i<part.vertices.Length;i++){
                var p=matrix.MultiplyPoint3x4(positions[part.vertices[i]]);after[first+i]=p;
                if(p.x<low.x)low.x=p.x;else if(p.x>high.x)high.x=p.x;
                if(p.y<low.y)low.y=p.y;else if(p.y>high.y)high.y=p.y;
                if(p.z<low.z)low.z=p.z;else if(p.z>high.z)high.z=p.z;
            }
            if(!sampled)Array.Copy(after,first,before,first,part.vertices.Length);
            part.low=sampled?Vector3.Min(part.lastLow,low):low;part.high=sampled?Vector3.Max(part.lastHigh,high):high;
            part.lastLow=low;part.lastHigh=high;
        }
        if(buildTree && corners.Length!=0){
            firstLow=lastLow;firstHigh=lastHigh;lastLow=parts[0].lastLow;lastHigh=parts[0].lastHigh;
            for(int i=1;i<parts.Count;i++){lastLow=Vector3.Min(lastLow,parts[i].lastLow);lastHigh=Vector3.Max(lastHigh,parts[i].lastHigh);}
            if(!sampled){firstLow=lastLow;firstHigh=lastHigh;}
            handLow=Vector3.Min(firstLow,lastLow);handHigh=Vector3.Max(firstHigh,lastHigh);
            // 起始手形决定建树次序；几张面在窗首同时相碰时，换动作后也要返回和第一次打开一致的接触点。
            if(!sampled){
                bool same=firstHandPose!=null;
                if(same)for(int i=0;i<after.Length;i++)if(!after[i].Equals(firstHandPose[i])){same=false;break;}
                if(!same){firstHandPose=(Vector3[])after.Clone();tree=null;}
            }
        }
        sampled=true;
    }

    // 释放带和布景探点跟着同一个真实掌面顶点，手掌转动时也不换点。
    internal bool PalmPoint(Vector3 palm,out Vector3 point){
        if(marker<0){
            float best=float.PositiveInfinity;
            for(int i=0;i<after.Length;i++){
                float d=(after[i]-palm).sqrMagnitude;if(d<best){best=d;marker=i;}
            }
        }
        point=marker<0?palm:after[marker];return marker>=0;
    }

    internal bool Touch(CombatActorSurface target,bool canBlock,out float time,out bool blocked,out Vector3 point,out Vector3 normal)
    {
        time=2;blocked=false;point=normal=Vector3.zero;nearby.Clear();
        if(corners.Length==0)return false;
        bool Near(Vector3 low,Vector3 high)=>low.x<=handHigh.x+PropMeshSurface.TouchTolerance && high.x>=handLow.x-PropMeshSurface.TouchTolerance &&
            low.y<=handHigh.y+PropMeshSurface.TouchTolerance && high.y>=handLow.y-PropMeshSurface.TouchTolerance &&
            low.z<=handHigh.z+PropMeshSurface.TouchTolerance && high.z>=handLow.z-PropMeshSurface.TouchTolerance;
        float travel=0;
        foreach(var part in target.parts){
            if(!Near(part.low,part.high))continue;
            for(int i=part.start;i<part.end;i+=3){
                var other=target.corners;
                var triangle=new PropMeshSurface.MovingTriangle(other[i],other[i+1],other[i+2],target.before,target.after);
                triangle.Bounds(out var low,out var high);
                if(!Near(low,high))continue;
                // 保留整帧宽筛的最大速度，以便同一对三角形仍按原来的步长进入精查。
                travel=Mathf.Max(travel,Mathf.Max(triangle.va.sqrMagnitude,Mathf.Max(triangle.vb.sqrMagnitude,triangle.vc.sqrMagnitude)));
                if(triangle.ContactWindow(firstLow,firstHigh,lastLow,lastHigh,out float first,out float last))
                    nearby.Add(new Candidate{triangle=triangle,first=first,last=last,guard=canBlock && target.guards[i/3]});
            }
        }
        if(nearby.Count==0)return false;
        if(tree==null)tree=new PropMeshSurface(firstHandPose,corners,true);
        tree.MotionFrame(before,after,corners);
        float handMotion=0;
        for(int i=0;i<after.Length;i++)handMotion=Mathf.Max(handMotion,(after[i]-before[i]).sqrMagnitude);
        // 将快速掠过的一帧分成约一厘米的区间以收紧包围盒。每一区间内仍做连续表面判定。
        int steps=Mathf.Clamp(Mathf.CeilToInt((Mathf.Sqrt(travel)+Mathf.Sqrt(handMotion))/.01f),1,32);
        for(int step=0;step<steps;step++){
            float start=(float)step/steps,end=(float)(step+1)/steps;
            tree.MotionInterval(start,end);
            foreach(var face in nearby){
                if(end<face.first || start>face.last)continue;
                bool guard=face.guard;if(time==0 && !guard)continue;
                // 同时碰到前臂和衣袖时，优先承认导演指定的格挡部位。
                float limit=guard && !blocked?time+.000001f:time,found=limit;
                var triangle=face.triangle.Slice(start,end);
                tree.SweepTriangle(triangle,corners,before,after,ref found,ref point,ref normal);
                if(found<limit){time=found;blocked=guard;if(time==0 && blocked)break;}
            }
            if(time<=1){time=(step+time)/steps;return true;}
        }
        return false;
    }
    public void Dispose()=>UnityEngine.Object.Destroy(baked);
}
