using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using UnityEngine;

public sealed partial class StagePlayback
{
    internal bool ReadPalmPad(string actor,string side,out Vector3 point,out Vector3 normal){
        var pad=actors[actor].Surface(side+"Hand");pad.Read(out point,out normal,out _,true);return pad.Calibrated;
    }
}

public class PartnerPalmProbe:MonoBehaviour
{
    [Serializable] public class Frame {
        public int f;
        public Vector3 wrist,pad,targetPad,normal,targetNormal,boot;
        public Quaternion hand,forearm;
        public float upperLength,forearmLength,reportedGap,reachShortfall,ms;
    }
    [Serializable] public class Run {
        public string mode;public List<Frame> frames=new List<Frame>();public bool calibrated;
        public float reverseMM,reverseDegrees;
    }
    [Serializable] public class Report {public List<Run> runs=new List<Run>();}
    IEnumerator Start(){
        yield return null;
        try{
            var app=GetComponent<DirectorApp>();var p=app.Project;var cue=p.contacts[0];
            var m=new Report();
            foreach(string mode in new[]{"points","surfaces","swapped","swapped-near"}){
                if(mode=="swapped"){
                    string a=cue.actor;cue.actor=cue.target;cue.target=a;cue.hand=cue.targetHand="Left";
                    string file=Path.Combine(Path.GetDirectoryName(app.ProjectPath),"left-swapped.director");
                    app.SavePath(file);app.OpenPath(file);p=app.Project;cue=p.contacts[0];
                }
                if(mode=="swapped-near"){
                    float saved=cue.weight;cue.weight=0;app.Seek(45);
                    app.Stage.ReadPalmPad(cue.actor,cue.hand,out var from,out _);
                    app.Stage.ReadPalmPad(cue.target,cue.targetHand,out var to,out _);
                    var target=p.actors.Find(a=>a.id==cue.target);
                    var between=from-to;target.position+=between;
                    foreach(var key in target.path)key.position+=between;
                    cue.weight=saved;
                    string file=Path.Combine(Path.GetDirectoryName(app.ProjectPath),"left-close.director");
                    app.SavePath(file);app.OpenPath(file);p=app.Project;cue=p.contacts[0];
                }
                cue.orientToSurface=mode!="points";
                var run=new Run{mode=mode};m.runs.Add(run);
                var source=app.Stage.PoseRigForActor(cue.actor);
                var hum=source.arms[cue.hand];var timer=new Stopwatch();
                for(int f=0;f<p.duration;f++){
                    timer.Restart();app.Seek(f);timer.Stop();
                    var r=new Frame{f=f,ms=(float)timer.Elapsed.TotalMilliseconds};
                    bool a=app.Stage.ReadPalmPad(cue.actor,cue.hand,out r.pad,out r.normal);
                    bool b=app.Stage.ReadPalmPad(cue.target,cue.targetHand,out r.targetPad,out r.targetNormal);run.calibrated=a&&b;
                    r.wrist=hum.hand.position;r.hand=hum.hand.rotation;r.forearm=hum.elbow.rotation;
                    r.upperLength=Vector3.Distance(hum.shoulder.position,hum.elbow.position);r.forearmLength=Vector3.Distance(hum.elbow.position,hum.hand.position);
                    r.boot=source.Bone("RightFoot").position;
                    if(app.Stage.TryGetContact(cue.id,out var contact)){r.reportedGap=contact.error;r.reachShortfall=contact.reachShortfall;}
                    run.frames.Add(r);
                }
                for(int f=p.duration-1;f>=0;f--){
                    app.Seek(f);var r=run.frames[f];
                    run.reverseMM=Mathf.Max(run.reverseMM,1000*Vector3.Distance(hum.hand.position,r.wrist));
                    run.reverseDegrees=Mathf.Max(run.reverseDegrees,Quaternion.Angle(r.hand,hum.hand.rotation));
                }
            }
            File.WriteAllText(Environment.GetEnvironmentVariable("DIRECTOR_PALM_SOLVE"),JsonUtility.ToJson(m));Application.Quit(0);
        }catch(Exception ex){UnityEngine.Debug.LogException(ex);Application.Quit(1);}
    }
}
