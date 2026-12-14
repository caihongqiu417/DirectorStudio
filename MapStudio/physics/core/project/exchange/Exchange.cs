using System;
using System.Collections.Generic;
using System.Security.Cryptography;
using System.Text;
using UnityEngine;

// Compiled alongside HoldTrack.cs in the isolated Player.
public sealed partial class StagePlayback {
    [Serializable] sealed class ArmPatch {
        public bool active;
        public Vector3 a,b,c,nextB,nextC;
        public Quaternion qa,qb,qc,nextAq,nextBq;
    }
    [Serializable] sealed class TransferKey {
        public int tick;
        public string owner;
        public Vector3 prop,scale;
        public Quaternion rotation;
        public ArmPatch give,take;
    }
    [Serializable] sealed class TransferPatch {
        public string schema,source,plan,states,world,asset;
        public int fps,duration;
        public CastActor[] cast;
        public PropHandoff link;
        public TransferKey[] keys;
    }
    sealed class DecodedExchange {
        public string text;
        public TransferPatch data;
        public readonly Dictionary<int,TransferKey> keys=new Dictionary<int,TransferKey>();
    }
    readonly Dictionary<string,DecodedExchange> exchangeCache=new Dictionary<string,DecodedExchange>();
    static Vector3 FixPoint(Vector3 p)=>new Vector3(-p.x,p.y,p.z);
    static Quaternion FixAngle(Quaternion q)=>new Quaternion(q.x,-q.y,-q.z,q.w);
    static bool Fits(Quaternion a,Quaternion b)=>Mathf.Abs(Quaternion.Dot(a,FixAngle(b)))>.999999f;
    static bool ValidRotation(Quaternion q)=>Mathf.Abs(Quaternion.Dot(q,q)-1)<.0002f;
    static bool ValidArm(ArmPatch p){
        if(p==null)return false;
        if(!p.active)return true;
        return ValidRotation(p.qa)&&ValidRotation(p.qb)&&ValidRotation(p.qc)&&
            ValidRotation(p.nextAq)&&ValidRotation(p.nextBq)&&
            Mathf.Abs((p.b-p.a).magnitude-(p.nextB-p.a).magnitude)<.00001f&&
            Mathf.Abs((p.c-p.b).magnitude-(p.nextC-p.nextB).magnitude)<.00001f;
    }
    static TransferPatch DecodeExchange(DecodedExchange entry){
        var text=entry.text;
        if(text.Length<71||text.Length>1048576||text[68]!='.')return null;
        var json=text.Substring(69);
        using(var sha=SHA256.Create()){
            var digest=BitConverter.ToString(sha.ComputeHash(Encoding.UTF8.GetBytes(json))).Replace("-","").ToLowerInvariant();
            if(digest!=text.Substring(4,64))return null;
        }
        TransferPatch p;
        try{p=JsonUtility.FromJson<TransferPatch>(json);}
        catch(ArgumentException){return null;}
        if(p==null||p.schema!="cine/exchange@1"||!HoldDigest(p.source)||!HoldDigest(p.world)||!HoldDigest(p.plan)||
           !HoldDigest(p.states)||p.link==null||p.link.missOnPurpose||p.cast==null||p.cast.Length!=2||
           p.keys==null||p.keys.Length==0||p.keys.Length>p.duration)return null;
        int last=-1;
        foreach(var k in p.keys){
            if(k==null||k.tick<=last||k.tick<p.link.carryStart||k.tick==p.link.frame||k.tick>=p.duration||
                (p.link.carryEnd>=0&&k.tick>=p.link.carryEnd)||!ValidRotation(k.rotation)||
                !ValidArm(k.give)||!ValidArm(k.take)||(!k.give.active&&!k.take.active)||
                k.owner!=(k.tick<p.link.frame?p.link.giver:p.link.receiver))return null;
            entry.keys.Add(k.tick,k);
            last=k.tick;
        }
        return p;
    }
    static bool Before(ArmPatch patch,ContactArm arm){
        if(!patch.active)return true;
        return HoldNear(arm.shoulder.position,FixPoint(patch.a))&&HoldNear(arm.elbow.position,FixPoint(patch.b))&&
            HoldNear(arm.hand.position,FixPoint(patch.c))&&Fits(arm.shoulder.rotation,patch.qa)&&
            Fits(arm.elbow.rotation,patch.qb)&&Fits(arm.hand.rotation,patch.qc);
    }
    struct RestoreArm {
        public ContactArm rig;
        public Quaternion a,b,c;
        public RestoreArm(ContactArm arm){
            rig=arm;a=arm.shoulder.localRotation;b=arm.elbow.localRotation;c=arm.hand.localRotation;
        }
        public void Reset(){
            rig.shoulder.localRotation=a;rig.elbow.localRotation=b;rig.hand.localRotation=c;
        }
    }
    static bool SetArm(ArmPatch patch,ContactArm arm){
        if(!patch.active)return true;
        var original=arm.hand.rotation;
        arm.shoulder.rotation=FixAngle(patch.nextAq);
        arm.elbow.rotation=FixAngle(patch.nextBq);
        arm.hand.rotation=original;
        return HoldNear(arm.elbow.position,FixPoint(patch.nextB))&&HoldNear(arm.hand.position,FixPoint(patch.nextC))&&
            Fits(arm.hand.rotation,patch.qc);
    }
    string EvaluateArmTrack(DirectorProject doc,int frame,PropHandoff cue,StageProp prop,Transform root){
        if(!exchangeCache.TryGetValue(cue.id,out var entry)||entry.text!=cue.holdTrack){
            if(exchangeCache.Count>=128)exchangeCache.Clear();
            entry=new DecodedExchange{text=cue.holdTrack};
            entry.data=DecodeExchange(entry);
            exchangeCache[cue.id]=entry;
        }
        var p=entry.data;
        if(p==null)return "修正轨道损坏，保留原动作";
        if(doc.handoffs.Count!=1||root==null||prop==null||p.asset!=prop.asset||p.fps!=doc.fps||p.duration!=doc.duration||
           JsonUtility.ToJson(p.link.HoldBinding())!=JsonUtility.ToJson(cue.HoldBinding()))return "交接已变化，请重新采样";
        if(!entry.keys.TryGetValue(frame,out var key))return "";
        for(int i=0;i<2;i++){
            var id=i==0?cue.giver:cue.receiver;
            var actor=doc.actors.Find(a=>a.id==id);
            if(actor==null||p.cast[i]==null||MotionSnapshot(actor)!=MotionSnapshot(p.cast[i]))return "走位已变化，请重新采样";
        }
        if(!Arm(cue.giver,cue.giverHand,out var giver)||!Arm(cue.receiver,cue.receiverHand,out var receiver)||
           !contactsNow.TryGetValue(cue.id,out var state)||state.owner!=key.owner||!state.reachable||
           !HoldNear(root.position,FixPoint(key.prop))||!HoldNear(root.lossyScale,key.scale)||!Fits(root.rotation,key.rotation)||
           !Before(key.give,giver)||!Before(key.take,receiver))return "姿态已变化，请重新采样";
        var a=new RestoreArm(giver);var b=new RestoreArm(receiver);
        if(SetArm(key.give,giver)&&SetArm(key.take,receiver))return "已应用双臂避让";
        a.Reset();b.Reset();
        return "手腕未到目标，保留原动作";
    }
}
