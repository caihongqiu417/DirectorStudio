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
    void FitTransferFingers(PropHandoff q,int frame,float envelope,bool success,StageProp source,Transform prop)
    {
        bool received=success && frame>=q.frame;
        void Fit(bool giving,int digit,string socket){
            if(string.IsNullOrEmpty(socket))return;
            float w=giving?(received?envelope:1):success?(received?1:envelope):0;
            var result=new GripSurfaceContact{weight=w};
            if(source==null || !PropSockets.Find(source,socket,out var point))result.problem="道具缺少选定接点";
            else if(!actors.TryGetValue(giving?q.giver:q.receiver,out var actor)||!actor.grips.TryGetValue(giving?q.giverHand:q.receiverHand,out var hand))result.problem="演员缺手骨";
            else{
                result.target=prop.TransformPoint(point.position);result.found=hand.Fit(digit,result.target,w,out result.tip);
                if(result.found)result.error=Vector3.Distance(result.target,result.tip);else result.problem="演员缺少这根手指的可驱动关节";
            }
            fingerContacts[(q.id,giving,digit)]=result;
        }
        Fit(true,0,q.giverThumbSocket);Fit(true,1,q.giverIndexSocket);Fit(false,0,q.receiverThumbSocket);Fit(false,1,q.receiverIndexSocket);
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
