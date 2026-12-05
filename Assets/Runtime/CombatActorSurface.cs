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
        internal Vector3 low,high;
    }
    readonly List<Part> parts=new List<Part>();
    readonly int[] corners;
    readonly bool[] guards;
    readonly Mesh baked=new Mesh();
    readonly List<Vector3> positions=new List<Vector3>();
    Vector3[] before,after;
    Vector3[] sliceStart,sliceEnd;
    PropMeshSurface tree;
    bool sampled;
    int marker=-1;

    internal CombatActorSurface(Renderer[] visible,Transform joint,bool handOnly)
    {
        int count=0;var triangles=new List<int>();var guarding=new List<bool>();
        foreach(var renderer in visible){
            if(!renderer.enabled || !renderer.gameObject.activeInHierarchy)continue;
            var skin=renderer as SkinnedMeshRenderer;
            var mesh=skin?skin.sharedMesh:renderer.GetComponent<MeshFilter>()?.sharedMesh;
            if(!mesh || !mesh.isReadable)continue;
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

    internal void Sample(bool buildTree)
    {
        var swap=before;before=after;after=swap;
        foreach(var part in parts){
            Mesh mesh=part.mesh;
            if(part.renderer is SkinnedMeshRenderer skin){skin.BakeMesh(baked,false);mesh=baked;}
            mesh.GetVertices(positions);
            var matrix=part.renderer.localToWorldMatrix;
            int first=part.offset;
            for(int i=0;i<part.vertices.Length;i++)after[first+i]=matrix.MultiplyPoint3x4(positions[part.vertices[i]]);
            if(!sampled)Array.Copy(after,first,before,first,part.vertices.Length);
            var low=before[first];var high=low;
            for(int i=first;i<first+part.vertices.Length;i++){
                low=Vector3.Min(low,Vector3.Min(before[i],after[i]));
                high=Vector3.Max(high,Vector3.Max(before[i],after[i]));
            }
            part.low=low;part.high=high;
        }
        if(buildTree && corners.Length!=0){
            if(tree==null)tree=new PropMeshSurface(after,corners);
            else tree.Refit(after,corners,before);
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
        time=2;blocked=false;point=normal=Vector3.zero;var nearby=new List<int>();
        if(tree==null)return false;
        float travel=0;
        foreach(var part in target.parts){
            if(!tree.QueryBounds(part.low,part.high))continue;
            for(int i=part.start;i<part.end;i+=3){
                var other=target.corners;
                var triangle=new PropMeshSurface.MovingTriangle(other[i],other[i+1],other[i+2],target.before,target.after);
                triangle.Bounds(out var low,out var high);
                if(!tree.QueryBounds(low,high))continue;
                nearby.Add(i);travel=Mathf.Max(travel,Mathf.Max(triangle.va.sqrMagnitude,Mathf.Max(triangle.vb.sqrMagnitude,triangle.vc.sqrMagnitude)));
            }
        }
        if(nearby.Count==0)return false;
        float handMotion=0;
        for(int i=0;i<after.Length;i++)handMotion=Mathf.Max(handMotion,(after[i]-before[i]).sqrMagnitude);
        // 将快速掠过的一帧分成约一厘米的区间以收紧包围盒。每一区间内仍做连续表面判定。
        int steps=Mathf.Clamp(Mathf.CeilToInt((Mathf.Sqrt(travel)+Mathf.Sqrt(handMotion))/.01f),1,32);
        var p0=before;var p1=after;
        if(steps>1){
            if(sliceStart==null){sliceStart=new Vector3[after.Length];sliceEnd=new Vector3[after.Length];}
            p0=sliceStart;p1=sliceEnd;Array.Copy(before,p0,before.Length);
        }
        for(int step=0;step<steps;step++){
            float start=(float)step/steps,end=(float)(step+1)/steps;
            if(steps>1){
                for(int i=0;i<p1.Length;i++)p1[i]=Vector3.LerpUnclamped(before[i],after[i],end);
                tree.Refit(p1,corners,p0);
            }
            foreach(int i in nearby){
                bool guard=canBlock && target.guards[i/3];if(time==0 && !guard)continue;
                // 同时碰到前臂和衣袖时，优先承认导演指定的格挡部位。
                float limit=guard && !blocked?time+.000001f:time,found=limit;
                var other=target.corners;
                var triangle=new PropMeshSurface.MovingTriangle(other[i],other[i+1],other[i+2],target.before,target.after).Slice(start,end);
                tree.SweepTriangle(triangle,corners,p0,p1,ref found,ref point,ref normal);
                if(found<limit){time=found;blocked=guard;if(time==0 && blocked)break;}
            }
            if(time<=1){time=(step+time)/steps;return true;}
            var swap=p0;p0=p1;p1=swap;
        }
        return false;
    }
    public void Dispose()=>UnityEngine.Object.Destroy(baked);
}
