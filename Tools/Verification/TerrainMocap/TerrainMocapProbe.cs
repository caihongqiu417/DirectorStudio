using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using UnityEngine;

public sealed partial class DirectorApp {
    internal List<Texture2D> TerrainMcPictures(Action<int> camera)=>CaptureMonitors(1,544,512,camera);
}

public sealed class TerrainMocapProbe:MonoBehaviour
{
    [Serializable] public class Row {
        public int frame,source,count;public string mode,clip;public bool backwards,manual;
        public Vector3 leftFoot;public Quaternion shin,arm,localArm;
    }
    [Serializable] class Report { public List<Row> rows=new List<Row>(); }
    IEnumerator Start(){
        yield return null;
        try{
            var app=GetComponent<DirectorApp>();var project=app.Project;
            var actor=project.actors[0];var terrain=project.stage.terrain;var report=new Report();
            foreach(var mode in new[]{"flat","rough","steps","manual","off","armBVH","armOnly"}){
                terrain.strokes[0].strength=mode=="rough"?.30f:mode=="steps"?.83f:0;
                terrain.revision++;actor.motionMatching=mode!="off" && mode!="armOnly";actor.actions.Clear();
                if(mode=="manual" || mode=="off")actor.actions.Add(new ActionCue{clip=project.importedCast[0].idle,start=0,length=96,blend=0});
                if(mode=="armBVH" || mode=="armOnly")actor.actions.Add(new ActionCue{clip=project.importedMotions[2].asset,
                    region=ActionRegion.RightArm,layerWeight=1,sourceSeconds=1.3f,start=0,length=96,blend=0});
                app.Stage.Prepare(project);
                for(int dir=0;dir<2;dir++)for(int j=0;j<49;j++){
                    int f=dir==0?j:48-j;
                    app.Seek(f);app.Stage.TryGetMotionMatch(actor.id,out var state);
                    app.Stage.TryGetPoseJoint(actor.id,"LeftFoot",out var foot,out _);
                    app.Stage.TryGetPoseJoint(actor.id,"LeftShin",out _,out var shin);
                    app.Stage.TryGetPoseJoint(actor.id,"RightUpperArm",out _,out var arm);
                    report.rows.Add(new Row{mode=mode,frame=f,backwards=dir==1,clip=state.clip,source=state.sourceFrame,count=state.candidateCount,
                                           manual=state.manualOverride,leftFoot=foot,shin=shin,arm=arm,localArm=app.Stage.PoseRigForActor(actor.id).Bone("RightUpperArm").localRotation});
                    if(dir==0 && (f==9||f==14) && (mode=="flat"||mode=="steps")){
                        var pictures=app.TerrainMcPictures(i=>{
                            var root=actor.position;app.Stage.GetActorPosition(actor.id,out root);
                            var offset=new Vector3(2.85f,.44f,2.74f);
                            app.Stage.FilmCamera.transform.SetPositionAndRotation(root+Vector3.up*.8f+offset,Quaternion.LookRotation(-offset));
                            app.Stage.FilmCamera.focalLength=35;
                        });
                        File.WriteAllBytes(Path.Combine(Path.GetDirectoryName(Environment.GetEnvironmentVariable("GAIT_REPORT")),mode+f+".png"),pictures[0].EncodeToPNG());
                        Destroy(pictures[0]);
                    }
                }
            }
            File.WriteAllText(Environment.GetEnvironmentVariable("GAIT_REPORT"),JsonUtility.ToJson(report));
            Application.Quit(0);
        }catch(Exception e){Debug.LogException(e);Application.Quit(1);}
    }
}
