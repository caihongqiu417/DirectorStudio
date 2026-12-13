// Copy to Assets/ in a disposable Director copy alongside ZaojingStage.cs.
// Run in batch mode only. Leaves the unpacked source document unchanged.
#if UNITY_EDITOR
using System;
using System.IO;
using System.Linq;
using System.Threading;
using UnityEngine;
using UnityEditor;

public static class ZaojingStageTest
{
#pragma warning disable 0649
    [Serializable] class Case { public string name; public float radius,height; public bool sdkPass; }
    [Serializable] class Probe { public string worldId,start,end; public Vector3[] points; public Case[] tests; }
#pragma warning restore 0649
    public static void Run(){
        if(!Application.isBatchMode)throw new InvalidOperationException("Batch only");
        var path=Environment.GetEnvironmentVariable("ZAOJING_DIRECTORPACK");
        var profile=JsonUtility.FromJson<Probe>(File.ReadAllText(Environment.GetEnvironmentVariable("ZAOJING_PROBES")));
        var doc=ProjectPackage.Unpack(path,Path.GetDirectoryName(path),CancellationToken.None);
        var project=ProjectPackage.OpenLocal(doc);
        var data=ZaojingStage.Read(doc,project);
        if(data.WorldId!=profile.worldId)throw new InvalidDataException("Wrong stage");
        var designer=new GameObject("stage-probe").AddComponent<SetDesigner>();
        designer.LoadForZaojingTest(project);
        var floor=new StageWalkGround(project.stage,designer,0);
        var points=profile.points.Select(v=>new Vector3(-v.x,v.y,v.z)).ToArray();
        if(Vector3.Distance(data.Markers.Single(m=>m.id==profile.start).position,points[0])>.0001f||
           Vector3.Distance(data.Markers.Single(m=>m.id==profile.end).position,points.Last())>.0001f)
            throw new InvalidDataException("Endpoint drift");
        var old=project.props.Where(p=>!p.walkSurface&&p.asset!="FloorTile").ToDictionary(p=>p.id,p=>{
            var t=designer.PropTransform(p.id);
            var box=t.GetComponent<BoxCollider>();
            return RouteBlocker.FromBox(new Bounds(box.center,box.size),t.localToWorldMatrix);
        });
        int selected=0;
        foreach(var p in project.props){
            var go=designer.PropTransform(p.id).gameObject;
            Selection.activeGameObject=go;
            if(Selection.activeGameObject==go)selected++;
        }
        Selection.objects=Array.Empty<UnityEngine.Object>();
        Debug.Log($"ZAOJING_STAGE markers={data.Markers.Count} selected={selected} legacyBoxes={old.Count} parts={data.PartCount}");
        var output=Path.ChangeExtension(doc,"collision.csv");
        using(var file=new StreamWriter(output)){
            file.WriteLine("test,sample,mesh_y,whole_prop_boxes,blocker");
            foreach(var test in profile.tests){
                int missed=0,whole=0;
                var prev=points[0];
                for(int i=0;i<points.Length;i++){
                    var at=points[i];
                    if(!floor.Sample(at.x,at.z,out var y,out var normal)||normal.y<=0)throw new InvalidDataException("No support "+i);
                    at.y=y;
                    var from=i==0?at:prev;
                    var hit=data.Blocker(from,at,test.radius,test.height);
                    var a=new Vector2(from.x,from.z);
                    var b=new Vector2(at.x,at.z);
                    var boxes=string.Join("|",old.Where(pair=>pair.Value.bottom<Mathf.Max(at.y,from.y)+test.height&&
                        pair.Value.top>Mathf.Min(at.y,from.y)&&pair.Value.Touches(a,b,test.radius)).Select(pair=>pair.Key));
                    if(boxes.Length>0)whole++;
                    if(hit!=null)missed++;
                    file.WriteLine(FormattableString.Invariant($"{test.name},{i},{y:R},{boxes},{hit}"));
                    prev=at;
                }
                Debug.Log($"ZAOJING_STAGE_CHECK test={test.name} wholeBlocked={whole} partsBlocked={missed} expected={test.sdkPass}");
                if(test.sdkPass!=(missed==0))throw new InvalidDataException("Clearance disagrees with design");
            }
        }
        var before=project.props.ToDictionary(p=>p.id,p=>p.position);
        var edited=project.props.First(p=>project.props.Count(q=>q.asset==p.asset)>1);
        edited.position+=Vector3.left*.25f;
        var saved=Path.ChangeExtension(doc,"edited.director");
        ProjectFiles.Save(project,saved,doc);
        var reloaded=ProjectFiles.Read(saved);
        foreach(var p in reloaded.props)
            if((p.position-before[p.id]-(edited.id==p.id?Vector3.left*.25f:Vector3.zero)).magnitude>.0001f)
                throw new InvalidDataException("Move drift "+p.id);
        try{
            ZaojingStage.Read(saved,reloaded);
            throw new Exception("Stale imported volumes accepted");
        }catch(InvalidDataException e){
            if(!e.Message.EndsWith(edited.id))throw;
        }
        UnityEngine.Object.DestroyImmediate(designer.gameObject);
        Debug.Log($"ZAOJING_EDIT_OK moved={edited.id} unchanged={before.Count-1} staleRejected=true saved={saved}");
    }
}
public sealed partial class SetDesigner
{
    internal void LoadForZaojingTest(DirectorProject p)=>SyncProps(p.props,0,p.stage);
}
#endif
