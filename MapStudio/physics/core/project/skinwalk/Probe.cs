using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using UnityEngine;

// Compiled only in the private copy of the Player.
public sealed partial class ReadbackProbe
{
    [Serializable] sealed class WalkSurface {
        public string actor, renderer, mesh;
        public string[] materials;
        public int[] triangleCounts;
        public int vertexCount;
        [NonSerialized] public Mesh source, baked;
        [NonSerialized] public Renderer component;
        public Vector3[] Read(){
            if(!component.enabled || !component.gameObject.activeInHierarchy)
                throw new InvalidDataException("Renderer disabled during recording");
            if(baked)((SkinnedMeshRenderer)component).BakeMesh(baked,false);
            var points=(baked?baked:source).vertices;
            if(points.Length!=vertexCount)throw new InvalidDataException("Topology changed");
            var world=component.localToWorldMatrix;
            for(int i=0;i<points.Length;i++)points[i]=world.MultiplyPoint3x4(points[i]);
            return points;
        }
    }
    [Serializable] sealed class Walk {
        public string prop;
        public int fps,duration;
        public List<WalkSurface> parts=new List<WalkSurface>();
        public string[] joints;
        public List<Vector3> jointPositions=new List<Vector3>();
        public List<Vector3> propPositions=new List<Vector3>();
        public List<Quaternion> propRotations=new List<Quaternion>();
    }
    static byte[] Zones(Mesh m,SkinnedMeshRenderer s,Transform[] refs){
        var zones=new byte[m.vertexCount];
        if(!s || refs==null)return zones;
        var weights=m.boneWeights;
        if(weights.Length!=zones.Length)throw new InvalidDataException("Weights missing");
        var labels=s.bones.Select(b=>b ? Array.FindIndex(refs,t=>b.IsChildOf(t))+1:0).ToArray();
        var bins=new float[refs.Length+1];
        for(int i=0;i<zones.Length;i++){
            var w=weights[i];
            Array.Clear(bins,0,bins.Length);
            bins[labels[w.boneIndex0]]+=w.weight0;
            bins[labels[w.boneIndex1]]+=w.weight1;
            bins[labels[w.boneIndex2]]+=w.weight2;
            bins[labels[w.boneIndex3]]+=w.weight3;
            zones[i]=(byte)Array.IndexOf(bins,bins.Max());
        }
        return zones;
    }
    static void Attach(Walk data,BinaryWriter top,Transform root,string actor,Transform[] refs){
        int old=data.parts.Count;
        foreach(var r in root.GetComponentsInChildren<Renderer>()){
            if(!r.enabled || !(r is MeshRenderer || r is SkinnedMeshRenderer))continue;
            var skin=r as SkinnedMeshRenderer;
            var m=skin?skin.sharedMesh:r.GetComponent<MeshFilter>()?.sharedMesh;
            if(!m)continue;
            if(!m.isReadable)throw new InvalidDataException("Unreadable mesh "+m.name);
            var item=new WalkSurface{actor=actor,source=m,mesh=m.name,renderer=r.name,component=r,
                vertexCount=m.vertexCount,baked=skin?new Mesh():null,
                materials=r.sharedMaterials.Select(v=>v?v.name:"").ToArray(),triangleCounts=new int[m.subMeshCount]};
            top.Write(Zones(m,skin,refs));
            for(int sub=0;sub<m.subMeshCount;sub++){
                if(m.GetTopology(sub)!=MeshTopology.Triangles)throw new InvalidDataException("Non-triangle mesh");
                var ix=m.GetTriangles(sub);
                item.triangleCounts[sub]=ix.Length/3;
                foreach(var k in ix)top.Write(k);
            }
            data.parts.Add(item);
        }
        if(old==data.parts.Count)throw new InvalidDataException("Empty surface "+root.name);
    }
    static byte[] Vertices(Walk data){
        var buffer=new byte[data.parts.Sum(p=>p.vertexCount)*12];
        int offset=0;
        foreach(var p in data.parts){
            var points=p.Read();
            var values=new float[points.Length*3];
            int i=0;
            foreach(var v in points){values[i++]=v.x;values[i++]=v.y;values[i++]=v.z;}
            Buffer.BlockCopy(values,0,buffer,offset,values.Length*4);
            offset+=values.Length*4;
        }
        return buffer;
    }
    void SkinWalk(Job job){
        var doc=app.Project;
        app.Seek(0);
        var prop=GetComponent<SetDesigner>().PropTransform(job.prop);
        if(!prop)throw new InvalidDataException("Unknown prop");
        var path=Path.Combine(folder,job.label);
        var data=new Walk{fps=doc.fps,duration=doc.duration,prop=job.prop};
        var joints=new Dictionary<string,Transform>();
        using(var top=new BinaryWriter(File.Open(path+".top",FileMode.CreateNew))){
            foreach(var a in doc.actors){
                var bones=app.Stage.ReadbackBones(a.id);
                var keys=new[]{"LeftFoot","RightFoot","LeftShin","RightShin"};
                foreach(var k in keys.Concat(new[]{"LeftToes","RightToes"}))
                    if(bones.ContainsKey(k))joints.Add(a.id+"/"+k,bones[k]);
                Attach(data,top,app.Stage.ReadbackActor(a.id),a.id,keys.Select(k=>bones[k]).ToArray());
            }
            Attach(data,top,prop,"",null);
        }
        data.joints=joints.Keys.ToArray();
        using(var file=File.Open(path+".world",FileMode.CreateNew)){
            for(int pass=0;pass<2;pass++)for(int n=0;n<data.duration;n++){
                int t=pass==0?n:data.duration-1-n;
                app.Seek(t);
                if(app.Frame!=t)throw new InvalidDataException("Frame mismatch");
                var points=Vertices(data);
                if(pass==0){
                    data.jointPositions.AddRange(joints.Values.Select(j=>j.position));
                    data.propPositions.Add(prop.position);
                    data.propRotations.Add(prop.rotation);
                    file.Write(points,0,points.Length);
                }else{
                    file.Position=(long)t*points.Length;
                    var previous=new byte[points.Length];
                    if(file.Read(previous,0,previous.Length)!=previous.Length || !previous.SequenceEqual(points))
                        throw new InvalidDataException("Rewind mismatch "+job.label+" "+t);
                }
            }
        }
        foreach(var p in data.parts)if(p.baked)Destroy(p.baked);
        File.WriteAllText(path+".json",JsonUtility.ToJson(data));
        Debug.Log("SKINWALK "+job.label+" "+data.duration+" "+data.parts.Count);
    }
}
