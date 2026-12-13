// Copy into Assets/Editor/ZaojingPhysics.cs in an isolated Unity project.
// All measurements use actual MeshCollider geometry in the saved scene.
using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.SceneManagement;
using Zaojing;

public static class ZaojingPhysics
{
#pragma warning disable 0649
    [Serializable] class Point { public float x,y,z; public Vector3 right;
        public Vector3 At=>new Vector3(-x,y,z);
        public Vector3 Right=>new Vector3(-right.x,0,right.z); }
    [Serializable] class Case { public string name; public float radius,height; }
    [Serializable] class Probe {
        public string worldId;
        public float height,step;
        public Point[] points,grid;
        public Case[] tests;
    }
    [Serializable] class Node { public string id,group,kind,collision,mesh,sourceId; public string[] tags; public float[] translation; }
    [Serializable] class Layout { public string id; public Node[] markers,nodes; }
#pragma warning restore 0649
    static string Id(Collider c)=>c.GetComponentInParent<ZaojingItem>().id;
    static Dictionary<string,ZaojingItem> Items(Scene s) => s.GetRootGameObjects().SelectMany(g=>g.GetComponentsInChildren<ZaojingItem>()).ToDictionary(i=>i.id);
    static StreamWriter Output(string path,string type) => new StreamWriter(new FileStream(Path.ChangeExtension(path,"unity-"+type+".csv"),FileMode.CreateNew));
    static string F(FormattableString s)=>FormattableString.Invariant(s);

    public static void Run()
    {
        if(!Application.isBatchMode)throw new InvalidOperationException("Batch only");
        var path=Environment.GetEnvironmentVariable("ZAOJING_PROBES");
        var profile=JsonUtility.FromJson<Probe>(File.ReadAllText(path));
        var doc=JsonUtility.FromJson<Layout>(File.ReadAllText(Environment.GetEnvironmentVariable("ZAOJING_MANIFEST")));
        if(doc.id!=profile.worldId)throw new InvalidDataException("World mismatch");
        var scene=EditorSceneManager.OpenScene(Environment.GetEnvironmentVariable("ZAOJING_UNITY_SCENE"));
        var items=Items(scene);
        if(items.Count!=doc.nodes.Length+doc.markers.Length)throw new InvalidDataException("Item count");
        Physics.SyncTransforms();
        using(var file=Output(path,"actors")){
            file.WriteLine("id,kind,parent,mesh,profile,colliders,selected");
            foreach(var n in doc.nodes.Concat(doc.markers)){
                bool marker=n.kind==null||n.kind.Length==0;
                var i=items[marker?"@marker:"+n.id:n.id];
                var pos=new Vector3(-n.translation[0],n.translation[1],n.translation[2]);
                if((pos-i.transform.position).magnitude>.0001f)throw new InvalidDataException("Transform "+i.id);
                if(marker){
                    if(i.kind!="marker"||!i.tags.SequenceEqual(n.tags))throw new InvalidDataException("Marker "+i.id);
                }else if(i.sourceId!=n.sourceId||i.kind!=n.kind||i.collision!=n.collision||
                    (!string.IsNullOrEmpty(n.group)&&i.transform.parent.name!=n.group))
                    throw new InvalidDataException("Metadata "+i.id);
                var colliders=i.GetComponentsInChildren<MeshCollider>();
                if((!marker&&n.collision!="none")!=(colliders.Length>0)||colliders.Any(c=>!c.enabled||c.isTrigger||!c.sharedMesh))
                    throw new InvalidDataException("Collision "+i.id);
                Selection.activeGameObject=i.gameObject;
                file.WriteLine($"{i.id},{i.kind},{i.transform.parent?.name},{n.mesh},{n.collision},{colliders.Length},{(Selection.activeGameObject==i.gameObject?1:0)}");
            }
        }
        using(var file=Output(path,"terrain")){
            file.WriteLine("x,z,sdk_y,mesh_y");
            var terrain=items["@terrain"].GetComponentsInChildren<MeshCollider>();
            foreach(var p in profile.grid){
                var ray=new Ray(p.At+100*Vector3.up,Vector3.down);
                float y=float.NaN;
                foreach(var c in terrain)if(c.Raycast(ray,out var hit,200))y=hit.point.y;
                file.WriteLine(F($"{p.x:R},{p.z:R},{p.y:R},{y:R}"));
            }
        }
        using(var file=Output(path,"sweep")){
            file.WriteLine("test,sample,support,floor,right,left,head,lift,hit,penetrating");
            foreach(var test in profile.tests) Sweep(profile,test,file);
        }
        using(var file=Output(path,"controller")){
            file.WriteLine("test,reverse,sample,target_x,target_z,actual_x,actual_y,actual_z,error,flags");
            foreach(var test in profile.tests)foreach(bool reverse in new[]{false,true})Walk(profile,test,reverse,file);
        }
        var before=items.ToDictionary(p=>p.Key,p=>p.Value.transform.position);
        var target=items.Values.First(i=>i.kind=="prop"&&i.sourceId!=i.id&&items.Values.Count(j=>j.meshSha256==i.meshSha256)>1);
        var id=target.id;
        Selection.activeGameObject=target.gameObject;
        var delta=Vector3.left*.25f;
        target.transform.position+=delta;
        Selection.objects=Array.Empty<UnityEngine.Object>();
        var saved="Assets/Edited_"+Guid.NewGuid().ToString("N")+".unity";
        if(!EditorSceneManager.SaveScene(scene,saved,true))throw new IOException("Save copy failed");
        var reloaded=Items(EditorSceneManager.OpenScene(saved));
        foreach(var pair in before)
            if((reloaded[pair.Key].transform.position-pair.Value-(pair.Key==id?delta:Vector3.zero)).magnitude>.0001f)
                throw new InvalidDataException("Moved sibling "+pair.Key);
        EditorSceneManager.NewScene(NewSceneSetup.EmptyScene,NewSceneMode.Single);
        Selection.activeObject=AssetDatabase.LoadAssetAtPath<SceneAsset>(saved);
        Debug.Log($"ZAOJING_EDIT_OK moved={id} unchanged={before.Count-1} saved={saved}");
    }

    static void Sweep(Probe profile,Case test,StreamWriter file){
        var radius=test.radius;
        var up=Vector3.up;
        Vector3 last=default;
        int count=0;
        for(int i=0;i<profile.points.Length;i++){
            var p=profile.points[i];
            if(!Physics.Raycast(p.At+up*profile.step,-up,out var floor,profile.step*2))throw new InvalidDataException("No support "+i);
            var sole=floor.point;
            var middle=sole+up*profile.height/2;
            float Ray(Vector3 d)=>Physics.Raycast(middle,d,out var h)?h.distance:float.NaN;
            float right=Ray(p.Right),left=Ray(-p.Right),head=Ray(up)+profile.height/2;
            var high=sole.y;
            foreach(var d in new[]{Vector3.right,Vector3.left,Vector3.forward,Vector3.back})
                if(Physics.Raycast(sole+d*radius+up*profile.step,-up,out var h,profile.step))high=Mathf.Max(high,h.point.y);
            var centre=new Vector3(sole.x,high+.01f+test.height/2,sole.z);
            if(i==0)last=centre;
            var delta=centre-last;
            var end=up*(test.height/2-radius);
            var inside=Physics.OverlapCapsule(last-end,last+end,radius).FirstOrDefault();
            var hit=inside?Id(inside):delta.sqrMagnitude>0&&Physics.CapsuleCast(last-end,last+end,radius,delta.normalized,out var c,delta.magnitude)?Id(c.collider):"";
            if(hit!="")count++;
            file.WriteLine(F($"{test.name},{i},{Id(floor.collider)},{sole.y:R},{right:R},{left:R},{head:R},{high-sole.y:R},{hit},{(inside?1:0)}"));
            last=centre;
        }
        Debug.Log($"ZAOJING_SWEEP test={test.name} blocked={count}");
    }

    // A second, independent test drives the actual controller with no
    // teleport, height snapping or steering back to the route after a hit.
    static void Walk(Probe profile,Case test,bool reverse,StreamWriter file){
        var points=reverse?profile.points.Reverse().ToArray():profile.points;
        var go=new GameObject("Capsule");
        go.transform.position=points[0].At+Vector3.up*.02f;
        var c=go.AddComponent<CharacterController>();
        c.height=test.height;c.radius=test.radius;c.center=Vector3.up*test.height/2;
        c.stepOffset=profile.step;c.slopeLimit=45;c.skinWidth=.01f;c.minMoveDistance=0;
        Physics.SyncTransforms();
        float worst=0;
        for(int i=1;i<points.Length;i++){
            var delta=points[i].At-points[i-1].At;delta.y=0;
            int n=Math.Max(1,Mathf.CeilToInt(delta.magnitude/.05f));
            var flags=CollisionFlags.None;
            for(int k=0;k<n;k++)flags|=c.Move(delta/n-Vector3.up*.025f);
            var pos=go.transform.position;
            var error=Vector3.ProjectOnPlane(pos-points[i].At,Vector3.up).magnitude;
            worst=Mathf.Max(worst,error);
            file.WriteLine(F($"{test.name},{(reverse?1:0)},{i},{-points[i].At.x:R},{points[i].z:R},{-pos.x:R},{pos.y:R},{pos.z:R},{error:R},{(int)flags}"));
        }
        UnityEngine.Object.DestroyImmediate(go);
        Debug.Log($"ZAOJING_CONTROLLER test={test.name} reverse={reverse} maxHorizontalError={worst:R}");
    }
}
