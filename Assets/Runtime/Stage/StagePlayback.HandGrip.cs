using System.Collections.Generic;
using UnityEngine;

public struct GripSurfaceContact
{
    public bool found;
    public float weight,error;
    public Vector3 target,tip;
    public string problem;
}

public sealed partial class StagePlayback
{
    readonly Dictionary<(string,bool,int),GripSurfaceContact> fingerContacts=new Dictionary<(string,bool,int),GripSurfaceContact>();
    public bool TryFingerContact(string handoff,bool giver,int digit,out GripSurfaceContact result)
        =>fingerContacts.TryGetValue((handoff,giver,digit),out result);
    public int GripFingerCount(string actor,string side)
        =>actors.TryGetValue(actor??"",out var v)&&v.grips.TryGetValue(side??"",out var hand)?hand.count:0;
    public bool TryGetPinchTips(string actor,string side,out Vector3 thumb,out Vector3 index)
    {
        thumb=index=Vector3.zero;
        return actors.TryGetValue(actor??"",out var v)&&v.grips.TryGetValue(side??"",out var hand)&&hand.Tips(out thumb,out index);
    }
    void ApplyTransferGrips(PropHandoff q,int frame,float envelope,bool success)
    {
        bool received=success&&frame>=q.frame;
        if(actors.TryGetValue(q.giver,out var a)&&a.grips.TryGetValue(q.giverHand,out var giver))
            giver.Apply(q.giverGripPose,q.giverGripWeight*(received?envelope:1));
        if(actors.TryGetValue(q.receiver,out var b)&&b.grips.TryGetValue(q.receiverHand,out var receiver))
            receiver.Apply(q.receiverGripPose,success?q.receiverGripWeight*(received?1:envelope):0);
    }
    static void TransferSurfacePoint(PropHandoff cue,bool giving,StageProp source,out Vector3 point,out Vector3 normal)
    {
        point=giving || !cue.separateGrips?cue.gripLocal:cue.receiverGripLocal;
        normal=giving?cue.giverGripNormal:cue.receiverGripNormal;
        string socket=giving?cue.giverPalmSocket:cue.receiverPalmSocket;
        if(!string.IsNullOrEmpty(socket) && source!=null && PropSockets.Find(source,socket,out var hit)){
            point=hit.position;normal=hit.forward;
        }
    }
    void FitTransferFingers(PropHandoff q,int frame,float envelope,bool success,StageProp source,Transform prop)
    {
        bool received=success && frame>=q.frame;
        FitTransferHand(q,true,received?envelope:1,source,prop);
        FitTransferHand(q,false,success?(received?1:envelope):0,source,prop);
    }
    void FitTransferHand(PropHandoff q,bool giving,float weight,StageProp source,Transform prop)
    {
        string id=giving?q.giver:q.receiver,side=giving?q.giverHand:q.receiverHand;
        var actor=actors[id];actor.grips.TryGetValue(side,out var grip);
        var arm=actor.poseRig.arms[side];
        TransferSurfacePoint(q,giving,source,out var point,out var normal);
        bool surfaceContact=weight>0 && normal.sqrMagnitude>1e-8f;
        var palm=surfaceContact?actor.Surface(side+"Hand"):null;
        if(palm!=null && palm.Calibrated){
            palm.Read(out var pad,out _,out _);
            // 手骨在皮肤内部。以实际掌垫补上这段距离，保留导演指定的腕部朝向。
            ShiftWrist(prop.TransformPoint(point)-pad,weight);
        }
        FitDigit(0,giving?q.giverThumbSocket:q.receiverThumbSocket);
        FitDigit(1,giving?q.giverIndexSocket:q.receiverIndexSocket);

        if(!surfaceContact || grip==null)return;
        grip.StopAtSurface(prop);
        var outward=prop.worldToLocalMatrix.transpose.MultiplyVector(normal).normalized;
        float lift=grip.OuterClearance(prop,outward);
        // 给蒙皮和解析 IK 留半毫米浮点余量。
        if(lift>0)ShiftWrist((lift+.0005f)*outward,1);

        for(int digit=0;digit<2;digit++){
            var key=(q.id,giving,digit);
            if(!fingerContacts.TryGetValue(key,out var result) || !result.found)continue;
            result.tip=grip.TipPoint(digit);
            result.error=Vector3.Distance(result.target,result.tip);
            fingerContacts[key]=result;
        }

        void ShiftWrist(Vector3 delta,float blend)
        {
            var rotation=arm.hand.rotation;
            TwoBoneIK.Solve(arm.shoulder,arm.elbow,arm.hand,Vector3.zero,arm.hand.position+delta,Outside(id,side),blend);
            arm.hand.rotation=rotation;
        }
        void FitDigit(int digit,string socket)
        {
            if(string.IsNullOrEmpty(socket))return;
            var result=new GripSurfaceContact{weight=weight};
            if(source==null || !PropSockets.Find(source,socket,out var target))result.problem="道具缺少选定接点";
            else if(grip==null)result.problem="演员缺手骨";
            else{
                result.target=prop.TransformPoint(target.position);result.found=grip.Fit(digit,result.target,weight,out result.tip);
                if(result.found)result.error=Vector3.Distance(result.target,result.tip);else result.problem="演员缺少这根手指的可驱动关节";
            }
            fingerContacts[(q.id,giving,digit)]=result;
        }
    }
    sealed partial class ActorView
    {
        internal readonly Dictionary<string,ActorHandGrip> grips=new Dictionary<string,ActorHandGrip>();
        void BindFingerBones(GameObject model)
        {
            var animator=model.GetComponentInChildren<Animator>();
            var imported=model.GetComponent<ImportedCastInstance>();
            var skinBones=new HashSet<Transform>();
            var skins=model.GetComponentsInChildren<SkinnedMeshRenderer>(true);
            foreach(var skin in skins)foreach(var bone in skin.bones)skinBones.Add(bone);
            foreach(var pair in poseRig.arms)
                grips[pair.Key]=new ActorHandGrip(pair.Value,animator,pair.Key,imported?.humanDigits,skinBones,skins);
        }
    }
}
