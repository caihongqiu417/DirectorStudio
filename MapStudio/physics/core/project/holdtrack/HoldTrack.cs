using System;
using System.IO;
using System.Text;
using System.Collections.Generic;
using System.Security.Cryptography;
using UnityEngine;

// Add the serialized holdTrack field to PropHandoff. Invoke after contact solving,
// before rendering. The original grip derives a fresh pose on every evaluation.
public sealed partial class StagePlayback
{
    [Serializable] sealed class HoldKey {
        public int tick;
        public Vector3 before,delta,scale;
        public Quaternion rotation;
    }
    [Serializable] sealed class HoldTrack {
        public string schema,source,plan,observed,cue,prop,asset,giver,receiver,giverHand,receiverHand;
        public int fps,duration,carryStart,frame,carryEnd,approach,release;
        public bool missOnPurpose;
        public HoldKey[] keys;
        public CastActor[] cast;
        public PropHandoff link;
    }
    sealed class HoldEntry {
        public string text;
        public HoldTrack track;
        public readonly Dictionary<int,HoldKey> byTick=new Dictionary<int,HoldKey>();
    }
    readonly Dictionary<string,HoldEntry> holdCache=new Dictionary<string,HoldEntry>();
    readonly Dictionary<string,string> holdStates=new Dictionary<string,string>();
    public string HoldState(string id)=>id!=null&&holdStates.TryGetValue(id,out var state)?state:"";
    static bool HoldDigest(string v){
        if(v==null || v.Length!=64)return false;
        foreach(char c in v)if(!(c>='a'&&c<='f')&&!(c>='0'&&c<='9'))return false;
        return true;
    }
    static bool HoldNear(Vector3 a,Vector3 b)=>(a-b).sqrMagnitude<=1e-10f;
    static HoldTrack DecodeHold(HoldEntry entry){
        var text=entry.text;
        if(text.Length<68 || text.Length>1048576 || text[64]!='.')return null;
        var json=text.Substring(65);
        using(var sha=SHA256.Create()){
            var hash=BitConverter.ToString(sha.ComputeHash(Encoding.UTF8.GetBytes(json))).Replace("-","").ToLowerInvariant();
            if(hash!=text.Substring(0,64))return null;
        }
        HoldTrack track;
        try{track=JsonUtility.FromJson<HoldTrack>(json);}
        catch(ArgumentException){return null;}
        if(track==null || track.schema!="cine/hold-track@1" || !HoldDigest(track.source) ||
            !HoldDigest(track.plan)||!HoldDigest(track.observed)||track.keys==null||
            track.keys.Length==0||track.keys.Length>track.duration)return null;
        int last=-1;
        foreach(var key in track.keys){
            if(key==null||key.tick<=last||key.tick<track.carryStart||key.tick>=track.frame||key.tick>=track.duration||
                !(key.delta.sqrMagnitude<=.0001f)||!float.IsFinite(key.before.sqrMagnitude)||
                !float.IsFinite(key.scale.sqrMagnitude)||key.scale.x<=0||key.scale.y<=0||key.scale.z<=0||
                !(Mathf.Abs(Quaternion.Dot(key.rotation,key.rotation)-1)<.0002f))return null;
            entry.byTick.Add(key.tick,key);
            last=key.tick;
        }
        return track;
    }
    static string MotionSnapshot(CastActor a){
        return JsonUtility.ToJson(new CastActor{
            id=a.id,position=a.position,yaw=a.yaw,terrainFollow=a.terrainFollow,
            motionMatching=a.motionMatching,keepSourceFeet=a.keepSourceFeet,
            path=a.path,actions=a.actions,poses=a.poses,gaze=a.gaze,
            shapeDrivers=a.shapeDrivers,secondary=a.secondary,hiddenParts=a.hiddenParts
        });
    }
    static bool CurrentInputs(HoldTrack h,DirectorProject doc,PropHandoff cue){
        if(h.link==null||h.cast==null||h.cast.Length!=2||
           JsonUtility.ToJson(h.link.HoldBinding())!=JsonUtility.ToJson(cue.HoldBinding()))return false;
        for(int i=0;i<2;i++){
            var id=i==0?cue.giver:cue.receiver;
            var actor=doc.actors.Find(a=>a.id==id);
            if(actor==null||h.cast[i]==null||h.cast[i].id!=id||
               MotionSnapshot(h.cast[i])!=MotionSnapshot(actor))return false;
        }
        return true;
    }
    void ApplyHoldTrack(DirectorProject doc,int tick,PropHandoff cue,StageProp prop,Transform root){
        if(string.IsNullOrEmpty(cue.holdTrack)||string.IsNullOrEmpty(cue.id))return;
        if(!holdCache.TryGetValue(cue.id,out var entry)||entry.text!=cue.holdTrack){
            if(holdCache.Count>=128)holdCache.Clear();
            entry=new HoldEntry{text=cue.holdTrack};
            entry.track=DecodeHold(entry);
            holdCache[cue.id]=entry;
        }
        var h=entry.track;
        if(h==null){
            holdStates[cue.id]="修正轨道损坏，保留原动作";
            return;
        }
        if(root==null||prop==null||doc.fps!=h.fps||doc.duration!=h.duration||cue.id!=h.cue||cue.prop!=h.prop||
           prop.asset!=h.asset||cue.giver!=h.giver||cue.receiver!=h.receiver||cue.giverHand!=h.giverHand||
           cue.receiverHand!=h.receiverHand||cue.carryStart!=h.carryStart||cue.carryEnd!=h.carryEnd||
           cue.frame!=h.frame||cue.release!=h.release||cue.approach!=h.approach||cue.missOnPurpose!=h.missOnPurpose){
            holdStates[cue.id]="作品已经变化，请重新采样";
            return;
        }
        if(!entry.byTick.TryGetValue(tick,out var key))return;
        if(!CurrentInputs(h,doc,cue)){
            holdStates[cue.id]="演员动作、走位或握点已变化，请重新采样";
            return;
        }
        var q=key.rotation;
        var wanted=new Quaternion(q.x,-q.y,-q.z,q.w);
        if(!contactsNow.TryGetValue(cue.id,out var contact)||contact.owner!=cue.giver||
            !(contact.reachable||cue.missOnPurpose)||
            !HoldNear(root.position,new Vector3(-key.before.x,key.before.y,key.before.z))||
            !HoldNear(root.lossyScale,key.scale)||!(Mathf.Abs(Quaternion.Dot(root.rotation,wanted))>.999999f)){
            holdStates[cue.id]="原始持有姿态已变化，请重新采样";
            return;
        }
        root.position+=new Vector3(-key.delta.x,key.delta.y,key.delta.z);
        holdStates[cue.id]="已应用持有修正";
    }
}
