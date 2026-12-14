using System;
using System.IO;
using System.Linq;
using System.Collections;
using UnityEngine;

public sealed partial class ReadbackProbe {
    IEnumerator Run(){
        app=GetComponent<DirectorApp>();
        folder=Environment.GetEnvironmentVariable("DIRECTOR_CPU_READBACK");
        var queue=JsonUtility.FromJson<Queue>(File.ReadAllText(Path.Combine(folder,"input.json")));
        foreach(var job in queue.jobs){
            var original=app.Project;
            app.OpenPackagePath(job.file);
            while(app.Packaging)yield return null;
            if(app.Project==original||string.IsNullOrEmpty(app.ProjectPath))throw new InvalidDataException(app.Status);
            var path=Path.Combine(folder,job.label);
            var dest=path+"-saved.directorpack";
            if(File.Exists(dest))throw new InvalidDataException("Duplicate destination");
            PropHandoff Cue()=>app.Project.handoffs.Single();
            var baseline=JsonUtility.ToJson(Cue());
            var plan=JsonUtility.FromJson<PropHandoff>(File.ReadAllText(path+".cue.json"));
            var expected=JsonUtility.ToJson(plan);
            if(expected==baseline)throw new InvalidDataException("No changes");
            app.Edit("试排交接动作",()=>{
                var cue=Cue();
                cue.holdTrack=plan.holdTrack;
                cue.giverGripNormal=plan.giverGripNormal;
                cue.receiverGripNormal=plan.receiverGripNormal;
            });
            void Check(string value,string stage){
                if(JsonUtility.ToJson(Cue())!=value)throw new InvalidDataException(stage);
                Debug.Log("TRIAL_CHECK "+job.label+" "+stage);
            }
            Check(expected,"confirm");
            app.Undo();Check(baseline,"undo");
            app.Redo();Check(expected,"redo");
            app.SavePackagePath(dest);
            while(app.Packaging)yield return null;
            var before=app.Project;
            app.OpenPackagePath(dest);
            while(app.Packaging)yield return null;
            if(app.Project==before)throw new InvalidDataException(app.Status);
            Check(expected,"reopen");
            job.prop=Cue().prop;
            job.release=app.Project.duration;
            for(int t=0;t<job.release;t++){
                app.Seek(t);
                var state=app.Stage.HoldState(Cue().id);
                if(state!=(job.lengths.Contains(t)?"已应用双臂避让":""))
                    throw new InvalidDataException("Frame "+t+" "+state);
            }
            Early(job);
        }
    }
}
