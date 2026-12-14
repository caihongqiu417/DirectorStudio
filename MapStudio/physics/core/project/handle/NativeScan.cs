using System;
using System.IO;
using System.Linq;
using System.Collections.Generic;
using UnityEngine;

// Readback only. Each trial changes *document* fields, then uses the player's
// normal Seek and contact solve. No post-solve transforms or solver changes.
public sealed partial class ReadbackProbe {
    [Serializable] public class Choice {
        public string tag;
        public ActorPoseKey[] keys;
        public ActorPoseKey[] other;
        public bool editSocket;
        public Vector3 position,forward;
        public int[] ticks;
        public bool balance;
        public Vector3 axis;
        public float angle;
    }
    [Serializable] public class Choices {
        public Choice[] trials;
    }
    [Serializable] public class Balance {
        public string tag;
        public int iterations;
        public Vector3 rotation;
    }
    void NativeScan(Job job){
        var path=Path.Combine(folder,job.label);
        var tests=JsonUtility.FromJson<Choices>(File.ReadAllText(path+".plan.json"));
        var doc=app.Project;
        var cue=doc.handoffs.Single();
        var prop=doc.props.Single(p=>p.id==cue.prop);
        var actor=doc.actors.Single(a=>a.id==cue.giver);
        var receiver=doc.actors.Single(a=>a.id==cue.receiver);
        var oldReceiver=receiver.poses;
        var poses=actor.poses;
        var sockets=prop.sockets;
        var saved=prop.rotation;
        var root=GetComponent<SetDesigner>().PropTransform(prop.id);
        BindCombined(cue,job);
        var target=Seek(cue.carryEnd-1,prop,cue).rotation;
        using var file=new StreamWriter(path+".steps.jsonl",false);
        using var posesLog=new StreamWriter(path+".balance.jsonl",false);
        foreach(var trial in tests.trials){
            try{
                actor.poses=new List<ActorPoseKey>(poses);
                actor.poses.AddRange(trial.keys);
                receiver.poses=new List<ActorPoseKey>(oldReceiver);
                if(trial.other!=null)receiver.poses.AddRange(trial.other);
                if(trial.editSocket){
                    prop.sockets=new List<PropSocket>(sockets);
                    var slot=prop.sockets.FindIndex(p=>p.id==cue.giverPalmSocket);
                    var point=prop.sockets[slot];
                    point.position=trial.position; point.forward=trial.forward;
                    prop.sockets[slot]=point;
                }
                if(trial.balance){
                    // The held orientation is H * inverse(H_exchange) * Q.
                    // Correct Q by the measured residual in prop-local space.
                    prop.rotation=(Quaternion.AngleAxis(trial.angle,trial.axis)*Quaternion.Euler(saved)).eulerAngles;
                    var result=new Balance{tag=trial.tag};
                    for(int pass=0;pass<5;pass++){
                        var held=Seek(cue.carryEnd-1,prop,cue).rotation;
                        var diff=Quaternion.Inverse(held)*target;
                        result.iterations=pass+1;
                        if(diff.x*diff.x+diff.y*diff.y+diff.z*diff.z<1e-12f)break;
                        prop.rotation=(Quaternion.Euler(prop.rotation)*diff).eulerAngles;
                    }
                    result.rotation=prop.rotation;
                    posesLog.WriteLine(JsonUtility.ToJson(result));
                    posesLog.Flush();
                }
                foreach(int t in trial.ticks){
                    var row=Seek(t,prop,cue);
                    var state=new State{row=row,tag=trial.tag,arm=ReadArm(),
                        give=app.Stage.ReadbackPad(cue,true,prop,root),take=app.Stage.ReadbackPad(cue,false,prop,root)};
                    file.WriteLine(JsonUtility.ToJson(state));
                }
                file.Flush();
            }
            finally{actor.poses=poses;receiver.poses=oldReceiver;prop.sockets=sockets;prop.rotation=saved;}
        }
    }
}
