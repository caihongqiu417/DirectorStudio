using System;
using System.Linq;
using System.IO;
using System.Collections;
using System.Collections.Generic;
using UnityEngine;

// Test-only reader. The preview is evaluated by StagePlayback, not by the probe.
public sealed partial class ReadbackProbe
{
    [Serializable] class TrackTest {
        public List<string> steps=new List<string>();
        public List<Vector3> positions=new List<Vector3>();
        public List<string> states=new List<string>();
        public int tick;
    }
    static void CheckTrack(bool ok,string message){
        if(!ok)throw new InvalidDataException(message);
    }
    IEnumerator Run(){
        app=GetComponent<DirectorApp>();
        folder=Environment.GetEnvironmentVariable("DIRECTOR_CPU_READBACK");
        var list=JsonUtility.FromJson<Queue>(File.ReadAllText(Path.Combine(folder,"input.json")));
        foreach(var job in list.jobs){
            var prior=app.Project;
            app.OpenPackagePath(job.file);
            while(app.Packaging)yield return null;
            CheckTrack(app.Project!=prior&&!string.IsNullOrEmpty(app.ProjectPath),app.Status);
            PropHandoff Cue()=>app.Project.handoffs.Single();
            var root=GetComponent<SetDesigner>();
            string path=Path.Combine(folder,job.label);
            job.prop=Cue().prop;
            job.release=app.Project.duration;
            if(job.single){
                CheckTrack(!string.IsNullOrEmpty(Cue().holdTrack),"Missing replay track");
                Early(job);
                continue;
            }
            if(job.controls){
                CheckTrack(string.IsNullOrEmpty(Cue().holdTrack),"Unexpected track");
                Capture(job,"read");
                continue;
            }
            string tape=Cue().holdTrack;
            CheckTrack(!string.IsNullOrEmpty(tape),"Missing saved hold");
            var trial=new TrackTest{tick=job.lengths[0]};
            Vector3 Sample(string step,string expected){
                app.Seek(trial.tick);
                string status=app.Stage.HoldState(Cue().id);
                CheckTrack(status==expected,job.label+" "+step+" "+status+" expected "+expected);
                var p=root.PropTransform(Cue().prop).position;
                trial.steps.Add(step);trial.positions.Add(p);trial.states.Add(status);
                return p;
            }
            const string active="已应用持有修正";
            var start=Sample("opened",active);
            app.Edit("移除持有修正",()=>Cue().holdTrack="");
            var basePosition=Sample("removed","");
            void Same(string phase,string message,Vector3 expected){
                CheckTrack((Sample(phase,message)-expected).sqrMagnitude<1e-12f,phase);
            }
            CheckTrack((basePosition-start).magnitude>1e-6f,"No effect");
            app.Undo();Same("undo",active,start);
            app.Redo();Same("redo","",basePosition);
            app.Undo();Same("restored",active,start);
            app.Edit("检查轨道内容",()=>Cue().holdTrack=tape+" ");
            Same("damaged","修正轨道损坏，保留原动作",basePosition);
            app.Undo();Same("restore content",active,start);
            app.Edit("更换交接时段",()=>Cue().release+=1);
            Sample("changed timing","作品已经变化，请重新采样");
            app.Undo();Same("restore timing",active,start);
            app.Edit("改变走位",()=>{
                var giver=app.Project.actors.Single(a=>a.id==Cue().giver);
                giver.position+=Vector3.right*.08f;
                foreach(var k in giver.path)k.position+=Vector3.right*.08f;
            });
            const string changed="演员动作、走位或握点已变化，请重新采样";
            Sample("changed pose",changed);
            app.Undo();Same("restore pose",active,start);
            app.Edit("改变接收者走位",()=>{
                var receiver=app.Project.actors.Single(a=>a.id==Cue().receiver);
                receiver.position+=Vector3.right*.08f;
                foreach(var k in receiver.path)k.position+=Vector3.right*.08f;
            });
            Sample("changed partner",changed);
            app.Undo();Same("restore partner",active,start);
            app.Edit("更换接收握点",()=>Cue().receiverGripLocal+=Vector3.right*.001f);
            Sample("changed grip",changed);
            app.Undo();Same("restore grip",active,start);
            var dest=path+"-saved.directorpack";
            CheckTrack(!File.Exists(dest),"Do not overwrite");
            app.SavePackagePath(dest);
            while(app.Packaging)yield return null;
            CheckTrack(File.Exists(dest),app.Status);
            prior=app.Project;
            app.OpenPackagePath(dest);
            while(app.Packaging)yield return null;
            CheckTrack(app.Project!=prior&&Cue().holdTrack==tape,app.Status);
            Same("reopened",active,start);
            File.WriteAllText(path+".history.json",JsonUtility.ToJson(trial));
            Early(job);
            Debug.Log("TRACK_REOPENED "+job.label);
        }
    }
}
