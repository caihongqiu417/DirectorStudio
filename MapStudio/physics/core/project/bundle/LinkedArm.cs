// Optional adapter compiled in the same assembly as DirectorApp.
// No per-scene or actor names. Never writes a package or modifies author keys.
using System;
using System.IO;
using System.Text;
using System.Security.Cryptography;
using System.Threading;
using UnityEngine;

internal sealed class LinkedArm
{
    [Serializable] internal class Joint {
        public string id;
        public Quaternion raw,rotation;
    }
    [Serializable] internal class Fingers {
        public int tick;
        public bool active;
        public Joint[] joints;
    }
    [Serializable] internal class Rotations {
        public Quaternion shoulderRotation,forearmRotation,wristRotation;
    }
    [Serializable] internal class Sample : Rotations {
        public Vector3 shoulder,elbow,wrist;
    }
    [Serializable] internal class Frame {
        public int tick;
        public bool armActive;
        public Sample expected;
        public Rotations arm;
        public Fingers fingers;
    }
    [Serializable] internal class Track {
        public string schema,copy,actor,side,cueId;
        public int fps,duration,exchange,lastHeld;
        public Frame[] frames;
    }
    [Serializable] class Header {public string schema,manifest,sha;}
    readonly Track clip;
    internal readonly string path;
    internal readonly string trackHash;
    readonly string source,approved;
    string snapshot;
    LinkedArm(Track clip,string path,string source,string trackHash,string approved){
        this.clip=clip;this.path=path;this.source=source;this.trackHash=trackHash;this.approved=approved;
    }
    static string Hash(string s){
        using var sha=SHA256.Create();
        return BitConverter.ToString(sha.ComputeHash(Encoding.UTF8.GetBytes(s))).Replace("-","").ToLowerInvariant();
    }
    static void Require(bool ok){
        if(!ok)throw new InvalidDataException("手臂轨道或作品已改变。请从同一版试拍重新导出。");
    }
    static bool Valid(Quaternion q)=>Mathf.Abs(Quaternion.Dot(q,q)-1f)<.0001f;
    static bool Valid(Rotations r)=>r!=null&&Valid(r.shoulderRotation)&&Valid(r.forearmRotation)&&Valid(r.wristRotation);
    static void Check(Track track,DirectorProject doc){
        Require(track!=null&&track.schema=="cine/arm-track@1"&&track.fps==doc.fps&&
            track.duration==doc.duration&&track.frames?.Length==doc.duration&&
            !String.IsNullOrEmpty(track.actor)&&!String.IsNullOrEmpty(track.cueId)&&
            (track.side=="Left"||track.side=="Right")&&track.copy?.Length==64);
        var cue=doc.handoffs?.Find(h=>h.id==track.cueId);
        Require(cue!=null&&cue.missOnPurpose&&cue.giver==track.actor&&cue.giverHand==track.side&&
            cue.frame==track.exchange&&cue.carryEnd==track.lastHeld+1&&cue.frame<cue.carryEnd&&
            cue.carryEnd<doc.duration&&doc.actors.Exists(a=>a.id==cue.giver));
        for(int t=0;t<track.frames.Length;t++){
            var r=track.frames[t];
            Require(r!=null&&r.tick==t&&r.fingers?.tick==t);
            if(r.armActive)Require(t<cue.carryEnd&&Valid(r.expected)&&Valid(r.arm)&&
                r.expected.wristRotation.Equals(r.arm.wristRotation));
            var joints=r.fingers.joints;
            if(!r.fingers.active){Require(joints==null||joints.Length==0);continue;}
            Require(t>=cue.carryEnd&&joints?.Length==15);
            for(int k=0;k<joints.Length;k++)
                Require(joints[k]!=null&&joints[k].id==k/3+"."+k%3&&Valid(joints[k].raw)&&Valid(joints[k].rotation));
        }
    }
    // Only call after ProjectPackage.Unpack verifies all manifest entries.
    // Reconstruct the original manifest by changing just the document digest.
    internal static LinkedArm Read(string file,DirectorProject doc,string source){
        string json=File.ReadAllText(file);
        const string mark=",\"cineArm\":";
        int i=json.LastIndexOf(mark,StringComparison.Ordinal);
        if(i<0){
            Require(!json.Contains("\"cineArm\":"));
            return null;
        }
        Require(json.Length-i<=2*1024*1024+512&&json.EndsWith("}}}",StringComparison.Ordinal));
        var field=json.Substring(i+mark.Length,json.Length-i-mark.Length-1);
        var h=JsonUtility.FromJson<Header>(field);
        Require(h!=null&&h.schema=="cine/linked-arm@1"&&h.manifest?.Length==64&&h.sha?.Length==64);
        string start="{\"schema\":\"cine/linked-arm@1\",\"manifest\":\""+h.manifest+"\",\"sha\":\""+h.sha+"\",\"clip\":";
        Require(field.StartsWith(start,StringComparison.Ordinal));
        string raw=field.Substring(start.Length,field.Length-start.Length-1);
        Require(Encoding.UTF8.GetByteCount(raw)<=2*1024*1024&&Hash(raw)==h.sha);
        string manifest=File.ReadAllText(Path.Combine(Path.GetDirectoryName(file),"package.sha256"));
        const string tail="  project.director\n";
        string line=Hash(json)+tail;
        Require(manifest.Contains(line)&&Hash(manifest.Replace(line,Hash(json.Substring(0,i)+"}")+tail))==h.manifest);
        string approved=ApprovedArm.Find(h.manifest,h.sha);
        Require(approved!=null);
        var clip=JsonUtility.FromJson<Track>(raw);
        Check(clip,doc);
        return new LinkedArm(clip,file,source,h.sha,approved);
    }
    internal string CopyUnchanged(string dest,CancellationToken token){
        string tmp=dest+"."+Guid.NewGuid().ToString("N")+".tmp";
        try{
            using(var input=File.OpenRead(source)){
                using var sha=SHA256.Create();
                string hash=BitConverter.ToString(sha.ComputeHash(input)).Replace("-","").ToLowerInvariant();
                Require(hash==approved);
                token.ThrowIfCancellationRequested();
                input.Position=0;
                using var output=new FileStream(tmp,FileMode.CreateNew,FileAccess.Write,FileShare.None);
                input.CopyTo(output);
            }
            token.ThrowIfCancellationRequested();
            File.Move(tmp,dest);
            return dest;
        }finally{if(File.Exists(tmp))File.Delete(tmp);}
    }
    internal void Bind(DirectorProject doc){snapshot=Hash(JsonUtility.ToJson(doc));}
    internal bool Matches(DirectorProject doc)=>snapshot==Hash(JsonUtility.ToJson(doc));
    internal void Evaluate(DirectorProject doc,StagePlayback stage,int t){
        if(t<0||t>=clip.frames.Length)return;
        var row=clip.frames[t];
        if(!(row.armActive||row.fingers.active)||!Matches(doc))return;
        if(!stage.ApplyLinkedArm(clip.actor,clip.side,row))
            Debug.LogWarning("第 "+t+" 帧的演员姿势有变化，本帧保留原动作。");
    }
}

public sealed partial class DirectorApp
{
    LinkedArm linkedArm;
    string openingFile;
    bool copyingArm;
    string LinkedSnapshot(DirectorProject doc)=>linkedArm!=null&&linkedArm.path==ProjectPath&&linkedArm.Matches(doc)
        ?"\narm:"+linkedArm.trackHash:"";
    void EvaluateLinkedArm(DirectorProject doc,int tick){
        if(linkedArm!=null&&(doc==Project||doc==outputSnapshot||doc==masterProject)&&ProjectPath==linkedArm.path)
            linkedArm.Evaluate(doc,Stage,tick);
    }
}

public sealed partial class StagePlayback
{
    internal bool ApplyLinkedArm(string actor,string side,LinkedArm.Frame row){
        if(!Arm(actor,side,out var a))return false;
        if(row.fingers.active)
            return actors[actor].grips.TryGetValue(side,out var grip)&&grip.TryLinkedPose(row.fingers.joints);
        var e=row.expected;
        var wrist=a.hand.rotation;
        var elbow=a.elbow.rotation;
        var shoulder=a.shoulder.rotation;
        if(!a.shoulder.position.Equals(e.shoulder)||!a.elbow.position.Equals(e.elbow)||!a.hand.position.Equals(e.wrist)||
           !shoulder.Equals(e.shoulderRotation)||!elbow.Equals(e.forearmRotation)||!wrist.Equals(e.wristRotation))return false;
        a.shoulder.rotation=row.arm.shoulderRotation;
        a.elbow.rotation=row.arm.forearmRotation;
        a.hand.rotation=row.arm.wristRotation;
        if(Vector3.Distance(a.hand.position,e.wrist)<=.00001f)return true;
        a.shoulder.rotation=shoulder;
        a.elbow.rotation=elbow;
        a.hand.rotation=wrist;
        return false;
    }
}

internal sealed partial class ActorHandGrip
{
    internal bool TryLinkedPose(LinkedArm.Joint[] samples){
        if(applied)return false;
        // Validate all joints before writing the first rotation. Restore()
        // on the next native sample will use the exact previous locals.
        int n=0;
        for(int i=0;i<fingers.Length;i++){
            var f=fingers[i];
            if(f==null)return false;
            for(int k=0;k<f.joints.Length;k++,n++)
                if(n>=samples.Length||samples[n].id!=i+"."+k||
                    !f.joints[k].localRotation.Equals(samples[n].raw))return false;
        }
        if(n!=samples.Length)return false;
        Remember();
        n=0;
        foreach(var f in fingers)foreach(var joint in f.joints)joint.localRotation=samples[n++].rotation;
        return true;
    }
}
