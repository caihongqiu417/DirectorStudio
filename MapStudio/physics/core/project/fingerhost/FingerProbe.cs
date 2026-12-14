using System;
using System.IO;
using System.Collections.Generic;
using UnityEngine;

// Private, transient pose. All keys are relative to a freshly evaluated hand.
internal sealed partial class ActorHandGrip
{
    internal Action ApplyPreview(ReadbackProbe.TargetFrame frame){
        var keys=frame.joints;
        if(keys.Length==0)return null;
        if(keys.Length!=6)throw new InvalidDataException("Expected two complete digits");
        var used=new HashSet<string>();
        var restore=new List<(Transform node,Quaternion before,Quaternion after)>();
        foreach(var key in keys){
            var ids=key.id.Split('.');
            if(ids.Length!=2||!int.TryParse(ids[0],out int d)||!int.TryParse(ids[1],out int j)||
               d<0||d>=2||j<0||j>=3||key.id!=d+"."+j||!used.Add(key.id))
                throw new InvalidDataException("Unknown finger joint");
            var node=fingers[d].joints[j];
            var q=node.localRotation;
            if(!(Mathf.Abs(Quaternion.Dot(key.delta,key.delta)-1)<1e-5f&&
                 Mathf.Abs(Quaternion.Dot(key.before,key.before)-1)<1e-5f&&
                 Quaternion.Angle(Quaternion.identity,key.delta)<90f))
                throw new InvalidDataException("Bad joint rotation");
            float sign=Quaternion.Dot(q,key.before)<0?-1:1;
            var diff=new Vector4(q.x-sign*key.before.x,q.y-sign*key.before.y,q.z-sign*key.before.z,q.w-sign*key.before.w);
            if(!(diff.sqrMagnitude<1e-10f))throw new InvalidDataException("Joint changed "+key.id+" F"+frame.tick);
            restore.Add((node,q,(key.before*key.delta).normalized));
        }
        foreach(var row in restore)row.node.localRotation=row.after;
        return ()=>{foreach(var row in restore)row.node.localRotation=row.before;};
    }
}

public sealed partial class ReadbackProbe
{
    [Serializable] public sealed class JointDelta{
        public string id;
        public Quaternion before,delta;
    }
    [Serializable] public sealed class TargetFrame{
        public int tick;
        public JointDelta[] joints;
    }
    [Serializable] public sealed class TargetTake{
        public string schema,actor,side;
        public TargetFrame[] frames;
    }
    Action resetFinger;
    TargetTake targets;
    void ResetFinger(){
        resetFinger?.Invoke();
        resetFinger=null;
    }
    void ShowFinger(PropHandoff cue,int tick){
        if(targets==null)return;
        if(targets.schema!="cine/finger-target@1"||targets.actor!=cue.giver||targets.side!=cue.giverHand||
           targets.frames.Length!=app.Project.duration||targets.frames[tick].tick!=tick)
            throw new InvalidDataException("Unmatched actor or frame");
        resetFinger=app.Stage.FingerMap(cue.giver,cue.giverHand).ApplyPreview(targets.frames[tick]);
    }
}
