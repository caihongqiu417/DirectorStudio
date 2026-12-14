// Private CPU-only UI replacement. No changes to runtime class declarations,
// animation, serialization, validation or the DirectorApp package operations.
using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using UnityEngine;

public sealed class ReadbackProbe : MonoBehaviour
{
    [Serializable] public class Job { public string name; public bool expected,probe; }
    [Serializable] public class Queue { public Job[] jobs; }
    [Serializable] public class Pose {
        public int tick;
        public Quaternion[] fingers;
        public Quaternion arm,forearm,wrist;
        public Vector3 prop;
        public Quaternion rotation;
    }
    [Serializable] public class Record {
        public string[] mapped,descendants;
        public List<Pose> rows=new List<Pose>();
        public Pose disabled, enabled;
        public int hands, fps;
    }
    [Serializable] public class State { public string name,details; public bool accepted; }
    [Serializable] public class Log { public List<State> results=new List<State>(); }
    string folder;
    DirectorApp app;
    string PathFor(string name)=>Path.Combine(folder,name);
    void RecordClip(string name,bool probe)
    {
        var doc=app.Project;
        var cue=doc.handoffs[0];
        var actor=doc.actors.Find(a=>a.id==cue.giver);
        var rig=app.Stage.PoseRigForActor(cue.giver);
        var arm=rig.arms[cue.giverHand];
        var children=arm.hand.GetComponentsInChildren<Transform>(true).Where(t=>t!=arm.hand).ToArray();
        var record=new Record{mapped=rig.names,descendants=children.Select(t=>t.name).ToArray(),
            hands=app.Stage.GripFingerCount(cue.giver,cue.giverHand),fps=doc.fps};
        Pose Frame(int tick){
            app.Seek(tick);
            if(app.Frame!=tick)throw new InvalidDataException("Seek failed");
            var prop=GetComponent<SetDesigner>().PropTransform(cue.prop);
            return new Pose{tick=tick,arm=arm.shoulder.localRotation,forearm=arm.elbow.localRotation,
                wrist=arm.hand.localRotation,fingers=children.Select(t=>t.localRotation).ToArray(),
                prop=prop.position,rotation=prop.rotation};
        }
        for(int tick=0;tick<doc.duration;tick++)record.rows.Add(Frame(tick));
        if(probe){
            var key=actor.poses.Single(k=>k.id=="audit-local-pose");
            var weight=key.weight;
            int tick=key.start;
            try{
                key.weight=0;
                Frame(tick-1);record.disabled=Frame(tick);
                key.weight=weight;
                Frame(tick-1);record.enabled=Frame(tick);
            }finally{key.weight=weight;}
        }
        File.WriteAllText(PathFor(name+".json"),JsonUtility.ToJson(record));
    }
    IEnumerator Run()
    {
        app=GetComponent<DirectorApp>();
        folder=Environment.GetEnvironmentVariable("DIRECTOR_CPU_READBACK");
        var jobs=JsonUtility.FromJson<Queue>(File.ReadAllText(PathFor("input.json"))).jobs;
        var log=new Log();
        foreach(var job in jobs){
            var previous=app.Project;
            app.OpenPackagePath(PathFor(job.name+".directorpack"));
            while(app.Packaging)yield return null;
            var state=new State{name=job.name,accepted=app.Project!=previous,details=app.Status};
            log.results.Add(state);
            File.WriteAllText(PathFor("states.json"),JsonUtility.ToJson(log));
            if(state.accepted!=job.expected)throw new InvalidDataException(job.name+": "+app.Status);
            if(!state.accepted)continue;
            RecordClip(job.name,job.probe);
            string dest=PathFor(job.name+"-resaved.directorpack");
            app.SavePackagePath(dest);
            while(app.Packaging)yield return null;
            if(!File.Exists(dest))throw new InvalidDataException("Save failed "+app.Status);
            previous=app.Project;
            app.OpenPackagePath(dest);
            while(app.Packaging)yield return null;
            if(app.Project==previous)throw new InvalidDataException("Reopen failed "+app.Status);
            RecordClip(job.name+"-resaved",job.probe);
        }
    }
    IEnumerator Start(){
        yield return null;
        var run=Run();
        while(true){
            try{if(!run.MoveNext())break;}
            catch(Exception e){Debug.LogException(e);Application.Quit(1);yield break;}
            yield return run.Current;
        }
        Debug.Log("COMPATIBILITY_COMPLETE");
        Application.Quit(0);
    }
}
