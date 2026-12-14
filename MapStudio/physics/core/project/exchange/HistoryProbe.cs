using System;
using System.Collections.Generic;
using System.Collections;
using System.IO;
using System.Linq;
using UnityEngine;

public sealed partial class ReadbackProbe {
    [Serializable] sealed class History {
        public List<string> stages=new List<string>();
        public List<string> status=new List<string>();
        public int count;
    }
    IEnumerator Run(){
        app=GetComponent<DirectorApp>();
        folder=Environment.GetEnvironmentVariable("DIRECTOR_CPU_READBACK");
        var list=JsonUtility.FromJson<Queue>(File.ReadAllText(Path.Combine(folder,"input.json")));
        foreach(var job in list.jobs){
            var previous=app.Project;
            app.OpenPackagePath(job.file);
            while(app.Packaging)yield return null;
            if(previous==app.Project||string.IsNullOrEmpty(app.ProjectPath))throw new InvalidDataException(app.Status);
            PropHandoff Cue()=>app.Project.handoffs.Single();
            var tape=Cue().holdTrack;
            if(Cue().missOnPurpose||!tape.StartsWith("EX1."))throw new InvalidDataException("Missing exchange track");
            var path=Path.Combine(folder,job.label);
            var history=new History();
            const string enabled="已应用双臂避让";
            void Check(int tick,string stage,string expected){
                app.Seek(tick);
                string status=app.Stage.HoldState(Cue().id);
                if(status!=expected)throw new InvalidDataException(job.label+" "+stage+" "+tick+" "+status+" != "+expected);
                history.stages.Add(stage);history.status.Add(status);
            }
            int focus=job.lengths[job.lengths.Length/2];
            Check(focus,"open",enabled);
            app.Edit("移除双臂修正",()=>Cue().holdTrack="");
            Check(focus,"remove","");
            app.Undo();Check(focus,"undo",enabled);
            app.Redo();Check(focus,"redo","");
            app.Undo();Check(focus,"restore",enabled);
            app.Edit("试改交接帧",()=>Cue().frame+=1);
            Check(focus,"timing","交接已变化，请重新采样");
            app.Undo();Check(focus,"restore time",enabled);
            app.Edit("试改接收走位",()=>{
                var actor=app.Project.actors.Single(a=>a.id==Cue().receiver);
                actor.position+=Vector3.right*.08f;
                foreach(var k in actor.path)k.position+=Vector3.right*.08f;
            });
            Check(focus,"moved","走位已变化，请重新采样");
            app.Undo();Check(focus,"restore position",enabled);
            app.Edit("试改轨道",()=>Cue().holdTrack=tape+" ");
            Check(focus,"damaged","修正轨道损坏，保留原动作");
            app.Undo();Check(focus,"restore data",enabled);
            var dest=path+"-saved.directorpack";
            if(File.Exists(dest))throw new InvalidDataException("Unexpected existing package");
            app.SavePackagePath(dest);
            while(app.Packaging)yield return null;
            previous=app.Project;
            app.OpenPackagePath(dest);
            while(app.Packaging)yield return null;
            if(app.Project==previous||Cue().holdTrack!=tape)throw new InvalidDataException(app.Status);
            Check(focus,"reopen",enabled);
            job.prop=Cue().prop;
            job.release=app.Project.duration;
            for(int t=0;t<app.Project.duration;t++){
                Check(t,"evaluate",job.lengths.Contains(t)?enabled:"");
                history.count++;
            }
            File.WriteAllText(path+".history.json",JsonUtility.ToJson(history));
            Early(job);
        }
    }
}
