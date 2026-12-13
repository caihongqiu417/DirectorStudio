// Place in Assets/ alongside the Director runtime only in a disposable copy.
// ProjectPackage and ProjectFiles are internal. Do not put this under Editor/.
#if UNITY_EDITOR
using System;
using System.IO;
using System.Linq;
using System.Collections.Generic;
using System.Threading;
using UnityEngine;
using UnityEditor;

public static class VerifyDirector
{
    [Serializable] class Node { public string id,mesh,collision; public float[] translation,rotation,scale; }
    [Serializable] class Model { public string hash; public int triangles; }
    [Serializable] class Layout { public string id; public Node[] nodes,markers; public Model[] meshes; }
    [Serializable] class Split { public string id,original,body,floor,floorId; }
    [Serializable] class Baked { public string original,output; }
    [Serializable] class Parts { public Split[] splits; public Baked[] baked; }
    [Serializable] class Profile { public string worldId,start,end; public Vector3[] points; public float step; }
    static Vector3 Vec(float[] v) => new Vector3(v[0],v[1],v[2]);
    public static void Run()
    {
        var path=Environment.GetEnvironmentVariable("ZAOJING_DIRECTORPACK");
        var manifest=Environment.GetEnvironmentVariable("ZAOJING_MANIFEST");
        var root=Path.GetDirectoryName(Path.GetFullPath(path));
        var input=JsonUtility.FromJson<Layout>(File.ReadAllText(manifest));
        string document=ProjectPackage.Unpack(path,root,CancellationToken.None);
        var project=ProjectPackage.OpenLocal(document);
        var expected=input.nodes.Where(n=>!string.IsNullOrEmpty(n.mesh)).ToList();
        var totals=input.meshes.ToDictionary(m=>m.hash,m=>m.triangles);
        int sourceTriangles=expected.Sum(n=>totals[n.mesh]);
        var table=Path.Combine(Path.GetDirectoryName(document),"Credits","ZaojingParts.txt");
        if(File.Exists(table)){
            var parts=JsonUtility.FromJson<Parts>(File.ReadAllText(table));
            foreach(var split in parts.splits){
                var n=expected.Single(m=>m.id==split.id);
                if(n.mesh!=split.original)throw new InvalidDataException("part source "+n.id);
                n.mesh=split.body;
                expected.Add(new Node{id=split.floorId,mesh=split.floor,translation=n.translation,
                    rotation=n.rotation,scale=n.scale,collision="floor"});
            }
            if(parts.baked!=null)foreach(var item in parts.baked)
                foreach(var n in expected.Where(n=>n.mesh==item.original))n.mesh=item.output;
        }
        if(expected.Count!=project.props.Count)throw new InvalidDataException("prop count");
        int pieces=0,textured=0,triangles=0,floors=0;
        foreach(var n in expected)
        {
            var p=project.props.Single(o=>o.id==n.id);
            var r=n.rotation;
            var q=new Quaternion(r[0],-r[1],-r[2],r[3]);
            var pos=Vec(n.translation);pos.x=-pos.x;
            if(p.asset!="glb:"+n.mesh || (p.position-pos).magnitude>.0001f ||
                (p.scale-Vec(n.scale)).magnitude>.0001f || Quaternion.Angle(q,Quaternion.Euler(p.rotation))>.1f ||
                p.walkSurface!=(n.collision=="floor"))throw new InvalidDataException("transform "+n.id);
            var obj=new GameObject(p.id);
            obj.transform.SetPositionAndRotation(p.position,Quaternion.Euler(p.rotation));
            obj.transform.localScale=p.scale;
            PropGlb.Place(p.asset,obj.transform);
            var filters=obj.GetComponentsInChildren<MeshFilter>();
            if(filters.Length==0)throw new InvalidDataException("geometry "+n.id);
            pieces+=filters.Length;
            foreach(var f in filters)
            {
                triangles+=f.sharedMesh.triangles.Length/3;
                if(f.GetComponent<MeshRenderer>().sharedMaterial.mainTexture)textured++;
                if(!p.walkSurface)continue;
                var col=f.gameObject.AddComponent<MeshCollider>();
                col.sharedMesh=f.sharedMesh;floors++;
            }
            if(n.id=="@terrain"){
                Physics.SyncTransforms();
                var hits=Physics.RaycastAll(Vector3.up*10000f,Vector3.down,20000f);
                if(!hits.Any(h=>h.transform.IsChildOf(obj.transform)))throw new InvalidDataException("floor ray");
            }
            UnityEngine.Object.DestroyImmediate(obj);
        }
        if(sourceTriangles!=triangles)throw new InvalidDataException($"Expected {sourceTriangles} triangles, found {triangles}");
        string dest=Path.Combine(Path.GetDirectoryName(document),"resaved.director");
        ProjectFiles.Save(project,dest,document);
        var reloaded=ProjectFiles.Read(dest);
        if(!reloaded.props.Select(p=>p.id).SequenceEqual(project.props.Select(p=>p.id))||reloaded.lamps.Count!=project.lamps.Count)
            throw new InvalidDataException("resave");
        var walk=Environment.GetEnvironmentVariable("ZAOJING_WALK");
        var source=Environment.GetEnvironmentVariable("ZAOJING_PROFILE");
        Profile profile=null;
        if(!string.IsNullOrEmpty(source)){
            profile=JsonUtility.FromJson<Profile>(File.ReadAllText(source));
            if(input.id!=profile.worldId)throw new InvalidDataException("Route/world mismatch");
            walk=profile.start+","+profile.end;
            for(int i=0;i<profile.points.Length;i++)profile.points[i].x=-profile.points[i].x;
        }
        if(!string.IsNullOrEmpty(walk)){
            var endpoints=walk.Split(',').Select(id=>{
                var p=Vec(input.markers.Single(m=>m.id==id).translation);p.x=-p.x;return p;
            }).ToArray();
            var baseline=Environment.GetEnvironmentVariable("ZAOJING_CONTROL");
            if(!string.IsNullOrEmpty(baseline)){
                var control=ProjectFiles.Read(baseline);
                var original=new GameObject("walk-control").AddComponent<SetDesigner>();
                original.VerifyZaojingWalk(control,endpoints[0],endpoints[1],Path.ChangeExtension(dest,"control.csv"),false);
                UnityEngine.Object.DestroyImmediate(original.gameObject);
            }
            var designer=new GameObject("walk-test").AddComponent<SetDesigner>();
            designer.VerifyZaojingWalk(reloaded,endpoints[0],endpoints[1],Path.ChangeExtension(dest,"walk.csv"),true,
                profile?.points,profile?.step??.48f);
            UnityEngine.Object.DestroyImmediate(designer.gameObject);
        }
        Debug.Log($"ZAOJING_DIRECTOR_OK props={project.props.Count} lamps={project.lamps.Count} pieces={pieces} textured={textured} triangles={triangles} floorMeshes={floors} saved={dest}");
    }
}

// Exercise the real prop walk-surface implementation without building a full
// film set, loading stock backdrops or opening the user's project in the GUI.
public sealed partial class SetDesigner
{
    internal void VerifyZaojingWalk(DirectorProject p,Vector3 a,Vector3 b,string output,bool requireModule,
        Vector3[] profile=null,float maxStep=.48f)
    {
        SyncProps(p.props,0,p.stage);
        var floor=new StageWalkGround(p.stage,this,0);
        int count=profile==null?Math.Max(1,Mathf.CeilToInt(Vector3.Distance(a,b)/.25f)):profile.Length-1;
        float worst=0,distance=0;
        var previous=a;
        int missed=0,soleSupported=0,overridden=0;
        var rows=new List<string>{"sample,x_m,z_m,design_y_m,native_y_m,mesh_y_m,result_y_m,module_normal_y"};
        for(int i=0;i<=count;i++){
            var point=profile==null?Vector3.Lerp(a,b,(float)i/count):profile[i];
            if(i>0)distance+=Vector3.Distance(point,previous);
            previous=point;
            bool hit=floor.Sample(point.x,point.z,out var y,out var normal);
            bool hasGrid=floor.TerrainSample(point.x,point.z,out var native);
            bool hasMesh=ModuleHeight(p.stage,0,point.x,point.z,out var mesh,out _);
            if(hasGrid&&hasMesh&&native>mesh)overridden++;
            rows.Add(FormattableString.Invariant($"{i},{point.x:R},{point.z:R},{point.y:R},{(hasGrid?native:float.NaN):R},{(hasMesh?mesh:float.NaN):R},{(hit?y:float.NaN):R},{normal.y:R}"));
            if(!hit||normal.y<=0){
                missed++;
                bool sole=floor.Support(point.x,point.z,.1f,out var supportY,out var soleNormal);
                if(sole&&soleNormal.y>0)soleSupported++;
                if(missed==1)Debug.LogWarning($"ZAOJING_MISS sample={i} point={point.ToString("F7")} hit={hit} y={y} native={native} mesh={mesh} normal={normal} sole={sole} supportY={supportY}");
                continue;
            }
            worst=Mathf.Max(worst,Mathf.Abs(y-point.y));
        }
        File.WriteAllLines(output,rows);
        Debug.Log($"ZAOJING_SUPPORT report={output} missed={missed} nativeAboveMesh={overridden} samples={count+1}");
        if(!requireModule)return;
        if(missed>0)throw new InvalidDataException($"Missing module support at {missed}/{count+1} samples. A 0.1 m sole covered {soleSupported} of them.");
        if(worst>maxStep)throw new InvalidDataException("Floor offset "+worst);
        Debug.Log($"ZAOJING_WALK samples={count+1} lengthMetres={distance} maxFloorDeltaMetres={worst}");
    }
}
#endif
