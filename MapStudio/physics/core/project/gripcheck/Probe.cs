using System;
using System.IO;
using System.Linq;
using UnityEngine;

internal sealed partial class ActorHandGrip
{
    internal ReadbackProbe.DigitFrame SampleLocals(){
        var frame=new ReadbackProbe.DigitFrame();
        for(int i=0;i<fingers.Length;i++){
            var f=fingers[i];
            if(f==null)continue;
            for(int j=0;j<f.joints.Length;j++){
                var final=f.joints[j].localRotation;
                frame.joints.Add(new ReadbackProbe.LocalJoint{id=i+"."+j,raw=applied?f.raw[j]:final,rotation=final});
            }
        }
        return frame;
    }
    internal int FingerIndex(Transform node){
        if(node!=null)for(int i=0;i<fingers.Length;i++){
            var f=fingers[i];
            if(f!=null&&f.joints.Length>0&&node.IsChildOf(f.joints[0]))return i+1;
        }
        return 0;
    }
}

public sealed partial class StagePlayback
{
    internal ActorHandGrip FingerMap(string id,string side)=>actors[id].grips[side];
    internal ReadbackProbe.Pad ReadPad(string id,string side){
        var surface=actors[id].Surface(side+"Hand");
        var pad=new ReadbackProbe.Pad();
        if(surface==null||!surface.Calibrated)return pad;
        pad.calibrated=true;
        surface.Read(out pad.point,out pad.normal,out _);
        surface.Read(out pad.rendered,out _,out _,true);
        pad.material=surface.Material;
        return pad;
    }
}

public sealed partial class ReadbackProbe
{
    [Serializable] public class LocalJoint {public string id; public Quaternion raw,rotation;}
    [Serializable] public class DigitFrame {
        public int tick;
        public bool active;
        public System.Collections.Generic.List<LocalJoint> joints=new System.Collections.Generic.List<LocalJoint>();
    }
    [Serializable] public class DigitTrack {public DigitFrame[] frames;}
    void TailPose(Job job){
        var doc=app.Project;
        var cue=doc.handoffs.Single();
        var actor=doc.actors.Single(a=>a.id==cue.giver);
        var action=actor.actions.Single();
        var cut=action.start+action.length;
        var rig=app.Stage.PoseRigForActor(actor.id);
        if(cut-2<=cue.carryEnd||cut+2>=doc.duration||action.blend<1||!action.upperBody)
            throw new InvalidDataException("No isolated exit");
        string[] joints=new[]{"UpperArm","Forearm","Hand"}.Select(s=>cue.giverHand+s).ToArray();
        app.Seek(cut);
        var old=joints.Select(s=>rig.Bone(s).localRotation).ToArray();
        app.Seek(cut+1);
        var delta=joints.Select((s,i)=>rig.ReadbackOffset(s,old[i])).ToList();
        foreach(var offset in delta){
            offset.curve=new System.Collections.Generic.List<PoseWeightPoint>();
            for(int t=-2;t<=2;t++){
                float a=1-Math.Abs(t)*.5f;
                offset.curve.Add(new PoseWeightPoint((t+2)*.25f,a*a));
            }
        }
        var key=new ActorPoseKey {name="收臂过渡",start=cut-2,fadeIn=2,hold=1,fadeOut=2,weight=.5f,joints=delta};
        using(var hash=System.Security.Cryptography.SHA256.Create()){
            var bytes=hash.ComputeHash(System.Text.Encoding.UTF8.GetBytes(actor.id+cue.id+JsonUtility.ToJson(key)));
            key.id=BitConverter.ToString(bytes,0,16).Replace("-","").ToLowerInvariant();
        }
        File.WriteAllText(Path.Combine(folder,job.label+".key.json"),JsonUtility.ToJson(key));
    }
    [Serializable] public class Pad{
        public Vector3 point,rendered,normal;
        public bool calibrated;
        public string material;
    }
    static void DigitGroups(BinaryWriter writer,ActorHandGrip map,System.Collections.Generic.List<SkinPart> parts){
        writer.Write(parts.Sum(p=>p.indices.Length/3));
        foreach(var group in parts.GroupBy(p=>p.skin)){
            var skin=group.Key;
            var digits=skin.bones.Select(map.FingerIndex).ToArray();
            var weights=skin.sharedMesh.boneWeights;
            var totals=new float[6];
            foreach(var piece in group){
                for(int k=0;k<piece.indices.Length;k+=3){
                    Array.Clear(totals,0,6);
                    for(int v=0;v<3;v++){
                        var w=weights[piece.indices[k+v]];
                        totals[digits[w.boneIndex0]]+=w.weight0;
                        totals[digits[w.boneIndex1]]+=w.weight1;
                        totals[digits[w.boneIndex2]]+=w.weight2;
                        totals[digits[w.boneIndex3]]+=w.weight3;
                    }
                    int index=0;
                    for(int j=1;j<6;j++)if(totals[j]>1.5f)index=j;
                    writer.Write((byte)index);
                }
            }
        }
    }
}
