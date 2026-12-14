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
            var cue=app.Project.handoffs.Single();
            var dest=path+"-saved.directorpack";
            if(File.Exists(dest))throw new InvalidDataException("Duplicate destination");
            var baseline=JsonUtility.ToJson(cue);
            int first=cue.frame;
            app.Edit("试改交接时刻",()=>app.Project.handoffs.Single().frame=first-1);
            if(app.Project.handoffs.Single().frame!=first-1)throw new InvalidDataException("Edit failed");
            app.Undo();
            if(JsonUtility.ToJson(app.Project.handoffs.Single())!=baseline)throw new InvalidDataException("Undo failed");
            app.Redo();
            if(app.Project.handoffs.Single().frame!=first-1)throw new InvalidDataException("Redo failed");
            app.Undo();
            app.SavePackagePath(dest);
            while(app.Packaging)yield return null;
            var before=app.Project;
            app.OpenPackagePath(dest);
            while(app.Packaging)yield return null;
            cue=app.Project.handoffs.Single();
            if(app.Project==before||JsonUtility.ToJson(cue)!=baseline)throw new InvalidDataException("Reopen mismatch");
            Debug.Log("CAST_EDIT_REOPEN "+job.label);
            job.prop=cue.prop;
            job.release=app.Project.duration;
            try{Early(job);}
            catch(Exception e){
                File.WriteAllText(path+".rejected.txt",e.ToString());
                Debug.Log("CAST_SURFACE_UNAVAILABLE "+job.label);
            }
        }
    }
}
