using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using UnityEngine;

public sealed partial class StagePlayback
{
    internal Renderer[] FootQaRenderers(string id)=>actors[id].visible;
}

public sealed partial class DirectorApp
{
    internal void PhotographShoes(string id,string file,int direction){
        // 镜位基于走位根，切换校正时保持相同的相机和构图。
        Stage.GetActorPosition(id,out var root);var target=root+Vector3.up*.09f;
        var offset=direction==0?new Vector3(-.38f,.21f,.84f):new Vector3(-.68f,.24f,-.57f);
        var pictures=CaptureMonitors(1,620,480,i=>{
            var camera=Stage.FilmCamera;
            camera.transform.SetPositionAndRotation(target+offset,Quaternion.LookRotation(-offset));
            camera.focalLength=49;camera.focusDistance=offset.magnitude;camera.aperture=12;
        });
        try{File.WriteAllBytes(file,pictures[0].EncodeToPNG());}finally{Destroy(pictures[0]);}
    }
}

public sealed class TerrainFeetProbe:MonoBehaviour
{
    [Serializable] public class Row{
        public int frame;public string mode,actor,side;public bool backwards;
        public float soleMin,upperLength,lowerLength;public Vector3 ankle,knee,hips;
    }
    [Serializable] class Report{public List<Row> rows=new List<Row>();}
    sealed class SampleMesh{public SkinnedMeshRenderer renderer;public int[] vertices;}
    static List<SampleMesh> FindFoot(DirectorApp app,string id,Transform foot){
        var samples=new List<SampleMesh>();
        foreach(var renderer in app.Stage.FootQaRenderers(id)){
            var skin=renderer as SkinnedMeshRenderer;
            if(!skin||!skin.enabled||!skin.sharedMesh||!skin.sharedMesh.isReadable)continue;
            var bones=skin.bones;var weights=skin.sharedMesh.boneWeights;var selected=new List<int>();
            for(int j=0;j<weights.Length;j++){
                var w=weights[j];if(w.weight0<.45f)continue;
                var b=bones[w.boneIndex0];if(b && (b==foot || b.IsChildOf(foot)))selected.Add(j);
            }
            if(selected.Count>0)samples.Add(new SampleMesh{renderer=skin,vertices=selected.ToArray()});
        }
        if(samples.Count==0)throw new Exception("No weighted foot skin: "+id);
        return samples;
    }

    IEnumerator Start(){
        yield return null;
        try{
            var app=GetComponent<DirectorApp>();var project=app.Project;
            var report=new Report();var terrain=project.stage.terrain;
            var probes=new Dictionary<string,List<SampleMesh>>();
            foreach(var actor in project.actors)
                foreach(var side in new[]{"Left","Right"})
                    probes[actor.id+side]=FindFoot(app,actor.id,app.Stage.PoseRigForActor(actor.id).Bone(side+"Foot"));

            var mesh=new Mesh();
            foreach(string mode in new[]{"flat-native","flat-fit","slope-native","slope-fit"}){
                bool slope=mode.StartsWith("slope");
                terrain.strokes[0].strength=slope?.8f:0;terrain.revision++;
                foreach(var actor in project.actors)actor.keepSourceFeet=mode.EndsWith("native");
                foreach(bool reverse in new[]{false,true}){
                    for(int i=0;i<=24;i+=2){
                        int frame=reverse?24-i:i;
                        app.Seek(frame);
                        var grid=StageTerrainGrid.Read(project.stage);
                        foreach(var actor in project.actors){
                            var rig=app.Stage.PoseRigForActor(actor.id);
                            if(slope && !reverse && frame==12){
                                string dir=Path.GetDirectoryName(Environment.GetEnvironmentVariable("FOOT_PROBE_REPORT"));
                                for(int angle=0;angle<2;angle++)app.PhotographShoes(actor.id,
                                    Path.Combine(dir,actor.id+"-"+mode+"-"+angle+".png"),angle);
                            }
                            foreach(var side in new[]{"Left","Right"}){
                                var ankle=rig.Bone(side+"Foot");var knee=rig.Bone(side+"Shin");var thigh=rig.Bone(side+"Thigh");
                                float floorGap=float.MaxValue;
                                foreach(var part in probes[actor.id+side]){
                                    part.renderer.BakeMesh(mesh,false);var verts=mesh.vertices;
                                    foreach(var j in part.vertices){
                                        var p=part.renderer.transform.TransformPoint(verts[j]);
                                        if(grid.Sample(p.x,p.z,out var y))floorGap=Mathf.Min(floorGap,p.y-y);
                                    }
                                }
                                report.rows.Add(new Row{frame=frame,backwards=reverse,mode=mode,actor=actor.id,side=side,
                                    soleMin=floorGap,upperLength=Vector3.Distance(thigh.position,knee.position),
                                    lowerLength=Vector3.Distance(knee.position,ankle.position),ankle=ankle.position,knee=knee.position,hips=rig.Bone("Pelvis").position});
                            }
                        }
                    }
                }
            }
            Destroy(mesh);
            File.WriteAllText(Environment.GetEnvironmentVariable("FOOT_PROBE_REPORT"),JsonUtility.ToJson(report));
            Application.Quit(0);
        }catch(Exception e){Debug.LogException(e);Application.Quit(1);}
    }
}
