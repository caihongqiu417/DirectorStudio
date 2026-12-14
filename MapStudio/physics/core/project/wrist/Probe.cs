using System;
using System.IO;
using System.Linq;
using UnityEngine;

public sealed partial class StagePlayback
{
    internal ReadbackProbe.StageSample WristStage(PropHandoff q){
        var arm=PoseRigForActor(q.giver).arms[q.giverHand];
        var finger=ReadbackMiddle(q.giver,q.giverHand);
        return new ReadbackProbe.StageSample{shoulder=arm.shoulder.position,elbow=arm.elbow.position,
            wrist=arm.hand.position,rotation=arm.hand.rotation,forearm=arm.elbow.rotation,
            bend=Vector3.Angle(arm.hand.position-arm.elbow.position,finger.position-arm.hand.position)};
    }
    internal ReadbackProbe.StageSample prepared,placed,fitted;
}
public sealed partial class ReadbackProbe
{
    [Serializable] public class StageSample{
        public Vector3 shoulder,elbow,wrist;
        public Quaternion rotation,forearm;
        public float bend;
    }
    [Serializable] public class Request{
        public int tick;
        public Vector3 elbow;
    }
    [Serializable] public class Plan{public Request[] requests;}
    Request[] adjustments;
    void SetupSwivel(Job job){
        var path=Path.Combine(folder,job.label+".elbow.json");
        adjustments=File.Exists(path)?JsonUtility.FromJson<Plan>(File.ReadAllText(path)).requests:new Request[0];
    }
    void Swivel(PropHandoff cue,int tick){
        if(adjustments==null)return;
        var target=adjustments.FirstOrDefault(x=>x.tick==tick);
        if(target==null)return;
        var arm=app.Stage.PoseRigForActor(cue.giver).arms[cue.giverHand];
        Vector3 a=arm.shoulder.position,b=arm.elbow.position,c=arm.hand.position;
        var wrist=arm.hand.rotation;
        var lower=arm.elbow.rotation;
        var y=target.elbow;
        if(Mathf.Abs((y-a).magnitude-(b-a).magnitude)>.00001f ||
           Mathf.Abs((c-y).magnitude-(c-b).magnitude)>.00001f)throw new InvalidDataException("Original bone lengths differ");
        arm.shoulder.rotation=Quaternion.FromToRotation(b-a,y-a)*arm.shoulder.rotation;
        arm.elbow.rotation=Quaternion.FromToRotation(c-b,c-y)*lower;
        arm.hand.rotation=wrist;
        if((arm.hand.position-c).magnitude>.00001f)throw new InvalidDataException("Lost wrist");
    }
}
