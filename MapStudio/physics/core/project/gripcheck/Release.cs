using System;
using System.Collections.Generic;
using UnityEngine;

// Compiled only in the private Player. Freeze the final constrained angular
// offsets once so an arbitrary seek does not depend on viewing prior frames.
internal sealed partial class ActorHandGrip
{
    internal void ApplyTrack(ReadbackProbe.DigitFrame row){
        if(applied)throw new InvalidOperationException("Occupied grip");
        Remember();
        int index=0;
        for(int i=0;i<fingers.Length;i++){
            var f=fingers[i];
            if(f==null)continue;
            for(int j=0;j<f.joints.Length;j++){
                var joint=row.joints[index++];
                if(joint.id!=i+"."+j || !f.raw[j].Equals(joint.raw))
                    throw new InvalidOperationException("SDK raw pose or mapping changed");
                f.joints[j].localRotation=joint.rotation;
            }
        }
        if(index!=row.joints.Count)throw new InvalidOperationException("Unexpected joints");
    }
    internal Quaternion[][] MeasureClosure(){
        if(!applied)throw new InvalidOperationException("No active grip");
        var result=new Quaternion[fingers.Length][];
        for(int i=0;i<fingers.Length;i++){
            var f=fingers[i];
            if(f==null)continue;
            result[i]=new Quaternion[f.joints.Length];
            for(int j=0;j<f.joints.Length;j++)
                result[i][j]=Quaternion.Inverse(f.raw[j])*f.joints[j].localRotation;
        }
        return result;
    }
    internal void FollowClosure(Quaternion[][] delta,float weight){
        if(applied)throw new InvalidOperationException("A different grip owns this hand");
        Remember();
        for(int i=0;i<fingers.Length;i++){
            var f=fingers[i];
            if(f==null)continue;
            for(int j=0;j<f.joints.Length;j++)
                f.joints[j].localRotation=f.raw[j]*Quaternion.Slerp(Quaternion.identity,delta[i][j],weight);
        }
    }
}

public sealed partial class ReadbackProbe
{
    ActorHandGrip hand;
    DigitTrack requested;
    Quaternion[][] localDelta;
    int releaseFrame,easeFrames;
    void PrepareRelease(PropHandoff cue,Job job){
        if(!cue.missOnPurpose||cue.carryEnd<=cue.frame)throw new InvalidOperationException("Requires a released giver");
        releaseFrame=cue.carryEnd;
        easeFrames=Math.Max(2,Mathf.RoundToInt(app.Project.fps*.25f));
        app.Seek(releaseFrame-1);
        hand=app.Stage.FingerMap(cue.giver,cue.giverHand);
        localDelta=hand.MeasureClosure();
        string path=System.IO.Path.Combine(folder,job.label+".sdk.json");
        requested=System.IO.File.Exists(path)?JsonUtility.FromJson<DigitTrack>(System.IO.File.ReadAllText(path)):null;
        if(requested!=null&&requested.frames.Length!=app.Project.duration)throw new InvalidOperationException("Track length");
    }
    void ApplyRelease(int tick){
        int elapsed=tick-releaseFrame+1;
        if(requested!=null){
            var input=requested.frames[tick];
            if(input.tick!=tick||input.active!=(elapsed>0&&elapsed<easeFrames))throw new InvalidOperationException("Track window");
            if(input.active)hand.ApplyTrack(input);
            return;
        }
        if(localDelta!=null&&elapsed>0&&elapsed<easeFrames)
            hand.FollowClosure(localDelta,1-Mathf.SmoothStep(0,1,elapsed/(float)easeFrames));
    }
}
