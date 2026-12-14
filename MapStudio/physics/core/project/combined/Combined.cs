using System;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Collections.Generic;
using UnityEngine;

// Only the private review Player binds this adapter. All rotations arrive from
// the portable sampler, after normal Player sampling, before final BakeMesh.
public sealed partial class ReadbackProbe {
    [Serializable] public class WorldArm {
        public Vector3 shoulder,elbow,wrist;
        public Quaternion shoulderRotation,forearmRotation,wristRotation;
    }
    [Serializable] public class ArmResult {
        public Quaternion shoulderRotation,forearmRotation,wristRotation;
    }
    [Serializable] public class CombinedFrame {
        public int tick;
        public bool armActive;
        public WorldArm expected;
        public ArmResult arm;
        public DigitFrame fingers;
    }
    [Serializable] public class CombinedTrack {
        public string schema,copy,actor,side,cueId;
        public int fps,duration;
        public CombinedFrame[] frames;
    }
    CombinedTrack track;
    ContactArm armRig;
    ActorHandGrip fingerRig;
    static string Hex(byte[] bytes)=>BitConverter.ToString(bytes).Replace("-","").ToLowerInvariant();
    static string Digest(string path){
        using var hash=SHA256.Create();
        using var stream=File.OpenRead(path);
        return Hex(hash.ComputeHash(stream));
    }
    void BindCombined(PropHandoff cue,Job job){
        armRig=app.Stage.PoseRigForActor(cue.giver).arms[cue.giverHand];
        fingerRig=app.Stage.FingerMap(cue.giver,cue.giverHand);
        track=null;
        if(!job.append)return;
        string path=Path.Combine(folder,job.label+".combined.json");
        track=JsonUtility.FromJson<CombinedTrack>(File.ReadAllText(path));
        if(track.schema!="cine/arm-track@1"||track.copy!=Digest(job.file)||track.cueId!=cue.id||
           track.actor!=cue.giver||track.side!=cue.giverHand||track.fps!=app.Project.fps||
           track.duration!=app.Project.duration||track.frames.Length!=app.Project.duration)
            throw new InvalidDataException("Stale combined track");
    }
    WorldArm ReadArm()=>new WorldArm{
        shoulder=armRig.shoulder.position,elbow=armRig.elbow.position,wrist=armRig.hand.position,
        shoulderRotation=armRig.shoulder.rotation,forearmRotation=armRig.elbow.rotation,wristRotation=armRig.hand.rotation};
    void CombinedPose(int tick,PropHandoff cue){
        if(track==null)return;
        var row=track.frames[tick];
        if(row.tick!=tick||row.fingers.tick!=tick)throw new InvalidDataException("Misaligned sample");
        if(row.armActive){
            if(tick>=cue.carryEnd||JsonUtility.ToJson(ReadArm())!=JsonUtility.ToJson(row.expected))
                throw new InvalidDataException("Arm differs from measured sample");
            armRig.shoulder.rotation=row.arm.shoulderRotation;
            armRig.elbow.rotation=row.arm.forearmRotation;
            armRig.hand.rotation=row.arm.wristRotation;
            if(Vector3.Distance(armRig.hand.position,row.expected.wrist)>.00001f)
                throw new InvalidDataException("Lost wrist");
        }
        if(row.fingers.active){
            if(tick<cue.carryEnd)throw new InvalidDataException("Grip is occupied");
            fingerRig.ApplyTrack(row.fingers);
        }
    }
    string Geometry(int tick,Action<BinaryWriter> emit,BinaryWriter output=null){
        using var memory=new MemoryStream();
        using var data=new BinaryWriter(memory);
        data.Write(tick);
        emit(data);
        data.Flush();
        byte[] buffer=memory.GetBuffer();
        int count=(int)memory.Length;
        output?.Write(buffer,0,count);
        using var hash=SHA256.Create();
        return Hex(hash.ComputeHash(buffer,0,count));
    }
}
