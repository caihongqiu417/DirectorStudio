using System;
using System.Collections;
using System.IO;
using System.Linq;
using UnityEngine;

public sealed partial class ReadbackProbe {
    IEnumerator Run(){
        app=GetComponent<DirectorApp>();
        folder=Environment.GetEnvironmentVariable("DIRECTOR_CPU_READBACK");
        var list=JsonUtility.FromJson<Queue>(File.ReadAllText(Path.Combine(folder,"input.json")));
        foreach(var job in list.jobs){
            var previous=app.Project;
            app.OpenPackagePath(job.file);
            while(app.Packaging)yield return null;
            if(previous==app.Project||string.IsNullOrEmpty(app.ProjectPath))
                throw new InvalidDataException(app.Status);
            var cue=app.Project.handoffs.Single();
            if(cue.missOnPurpose||!String.IsNullOrEmpty(cue.holdTrack))
                throw new InvalidDataException("Need the unmodified handover");
            job.prop=cue.prop;
            job.release=app.Project.duration;
            Early(job);
        }
    }
}
