using System;
using System.IO;
using UnityEngine;

// Test-only observer. No pose writes. Use DirectorApp's own history.
public sealed partial class DirectorApp
{
    internal void ReviewCopy(int tick,bool masterCopy){
        var copy=JsonUtility.FromJson<DirectorProject>(JsonUtility.ToJson(Project));
        if(string.IsNullOrEmpty(LinkedSnapshot(copy)))throw new InvalidDataException("Lost snapshot binding");
        if(masterCopy)masterProject=copy;else outputSnapshot=copy;
        try{Stage.Prepare(copy);EvaluateScene(copy,tick);}
        finally{masterProject=null;outputSnapshot=null;}
    }
}

public sealed partial class ReadbackProbe
{
    [Serializable] class HistoryRow {
        public int tick;
        public string action;
        public WorldArm arm;
        public DigitFrame fingers;
    }
    [Serializable] class HistoryLog {
        public System.Collections.Generic.List<HistoryRow> frames=new System.Collections.Generic.List<HistoryRow>();
    }
    void History(Job job){
        var cue=app.Project.handoffs[0];
        var result=new HistoryLog();
        void Check(string action){
            foreach(int tick in new []{cue.frame, cue.carryEnd, cue.carryEnd+3, cue.frame-1, cue.carryEnd-1}){
                if(action=="master"||action=="output")app.ReviewCopy(tick,action=="master");
                else app.Seek(tick);
                armRig=app.Stage.PoseRigForActor(cue.giver).arms[cue.giverHand];
                fingerRig=app.Stage.FingerMap(cue.giver,cue.giverHand);
                result.frames.Add(new HistoryRow{action=action,tick=tick,arm=ReadArm(),fingers=fingerRig.SampleLocals()});
            }
        }
        Check("open");
        app.Edit("改片名",()=>app.Project.title+=" · 第二版");
        Check("edit");
        app.Undo();
        Check("undo");
        app.Redo();
        Check("redo");
        app.Undo();
        Check("restore");
        Check("master");
        Check("output");
        app.Stage.Prepare(app.Project);
        Check("return");
        File.WriteAllText(Path.Combine(folder,job.label+".history.json"),JsonUtility.ToJson(result));
    }
}
