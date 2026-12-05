using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using UnityEngine;

/* 通过工作台使用的入轨、撤销、重排和保存入口，把同一段真人起步分别交给两副不同骨架。 */
public sealed class MotionTravelProbe : MonoBehaviour
{
    [Serializable] class Sample {public Vector3 sourceLeft,sourceRight,left,right,root;}
    [Serializable] class Take {public string actor;public bool travel;public int fps,keys;public List<Sample> frames=new List<Sample>();}
    DirectorApp app;
    string folder;
    const int First=990,Last=1530;
    static void Require(bool value,string message){if(!value)throw new InvalidDataException(message);}

    IEnumerator Start()
    {
        folder=Environment.GetEnvironmentVariable("DIRECTOR_SINGLE_TRAVEL");
        if(string.IsNullOrEmpty(folder))yield break;
        yield return null;
        app=GetComponent<DirectorApp>();
        var run=CheckTakes();
        while(true){
            bool next;
            try{next=run.MoveNext();}
            catch(Exception error){Debug.LogException(error);Application.Quit(1);yield break;}
            if(!next)break;
            yield return run.Current;
        }
        Debug.Log("MOTION_TRAVEL_PASS");Application.Quit(0);
    }

    IEnumerator CheckTakes()
    {
        foreach(string name in new[]{"Einar","Sintel"}){
            app.OpenExample("PartnerClasp");
            var project=app.Project;
            var actor=project.actors.First(a=>a.name.StartsWith(name,StringComparison.Ordinal));
            app.Edit("空棚试步",()=>{
                project.actors.RemoveAll(a=>a!=actor);project.contacts.Clear();project.importedMotions.Clear();
                actor.actions.Clear();actor.path.Clear();actor.poses.Clear();actor.gaze.Clear();actor.face.Clear();
                actor.position=new Vector3(-1.65f,0,0);actor.yaw=90;actor.motionMatching=false;actor.terrainFollow=true;actor.keepSourceFeet=false;
                project.duration=1;project.fps=24;project.canvasWidth=832;project.canvasHeight=468;
                project.shots[0].target="";var key=project.shots[0].keys[0];
                key.position=new Vector3(.05f,1.05f,-5.5f);key.aim=new Vector3(.05f,.98f,0);key.focal=32;key.aperture=12;key.focus=5.5f;
            });
            ProjectMotion motion=null;
            app.OpenLibraryMotion(LocomotionLibrary.Installed.motions.First(x=>x.locomotion=="walk"),m=>motion=m);
            while(app.ImportingBvh)yield return null;
            Require(motion!=null,app.Status);
            var cue=app.AddBvhRange(actor.id,motion.asset,0,First,Last,true);
            Require(cue!=null && actor.path.Count>2 && project.duration==109,app.Status);
            app.Undo();
            Require(app.Project.actors[0].actions.Count==0 && app.Project.actors[0].path.Count==0,"撤销未清除动作和路点");
            app.Redo();project=app.Project;actor=project.actors[0];cue=actor.actions[0];
            string saved=Path.Combine(folder,name+"-travel.director");
            app.SavePath(saved);app.OpenPath(saved);
            project=app.Project;actor=project.actors[0];cue=actor.actions[0];
            Require(actor.path.Count>2 && actor.path[0].frame==0 && actor.path.Last().frame==108,"重开后路点不完整");
            Capture(actor,cue,true,name);
            var kept=actor.path.Select(k=>JsonUtility.ToJson(k)).ToArray();
            app.AddBvhRange(actor.id,motion.asset,4,First,First+20,true);
            Require(actor.path.Select(k=>JsonUtility.ToJson(k)).SequenceEqual(kept),"排第二段覆盖了导演的路点");
            app.Undo();project=app.Project;actor=project.actors[0];cue=actor.actions[0];
            app.Edit("动作前半程暂停",()=>{
                cue.timing.Add(new ActionTimingPoint(.5f,0));
                actor.path.Add(new MoveKey{frame=150,position=new Vector3(4,0,0),yaw=38,ease=true});
            });
            app.RebuildMotionRoute(actor,cue);
            StagePlayback.Route(actor,54,out var pause,out _);
            Require((pause-actor.position).magnitude<=.011f && actor.path.Last().frame==150 && actor.path.Last().ease,"重排忽略速度曲线或改坏后续走位");
            app.OpenPath(saved);project=app.Project;actor=project.actors[0];cue=actor.actions[0];
            // 对照只拿掉演员的平面走位。两栏的身体朝向、录像、足底约束和摄影机完全一致。
            app.Edit("原地对照",()=>actor.path.Clear());
            app.SavePath(Path.Combine(folder,name+"-fixed.director"));
            Capture(actor,cue,false,name);
        }
    }

    void Capture(CastActor actor,ActionCue cue,bool travel,string name)
    {
        var project=app.Project;
        var binding=app.Stage.BindRehearsal(actor,MotionBvhMedia.Settings(project,cue.clip));
        var positions=new Vector3[binding.SourceJointCount];
        var take=new Take{actor=name,travel=travel,fps=project.fps,keys=actor.path.Count};
        for(int f=0;f<project.duration;f++){
            var point=new Sample();app.Seek(f);
            binding.MeasureGait(Mathf.Min((float)ActionTiming.Seconds(cue,f,project.fps),cue.sourceEndSeconds),
                positions,out _,out point.sourceLeft,out point.sourceRight,out _);
            Require(app.Stage.TryGetPoseJoint(actor.id,"LeftFoot",out point.left,out _) &&
                app.Stage.TryGetPoseJoint(actor.id,"RightFoot",out point.right,out _),"缺少左右足踝");
            app.Stage.GetActorPosition(actor.id,out point.root);take.frames.Add(point);
        }
        for(int f=project.duration-1;f>=0;f--){
            app.Seek(f);var expected=take.frames[f];app.Stage.TryGetPoseJoint(actor.id,"RightFoot",out var ankle,out _);
            Require(Vector3.Distance(ankle,expected.right)<.0005f,"倒拖后的足踝位置不同");
        }
        File.WriteAllText(Path.Combine(folder,name+(travel?"-travel":"-fixed")+".json"),JsonUtility.ToJson(take));
    }
}
