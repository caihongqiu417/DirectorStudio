using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using UnityEngine;

internal sealed partial class ActorHandGrip
{
    internal Transform ReadbackMiddle() => fingers[2]?.joints[0];
}

public sealed partial class StagePlayback
{
    internal Transform ReadbackActor(string id) => actors[id].root.transform;
    internal Transform ReadbackMiddle(string id, string hand) =>
        actors[id].grips.TryGetValue(hand, out var g) ? g.ReadbackMiddle() : null;
    internal float ReadbackPad(PropHandoff cue, bool giving, StageProp prop, Transform root)
    {
        TransferSurfacePoint(cue,giving,prop,out var point,out _);
        var palm=actors[giving?cue.giver:cue.receiver].Surface((giving?cue.giverHand:cue.receiverHand)+"Hand");
        if(palm==null || !palm.Calibrated) return -1;
        palm.Read(out var pad,out _,out _);
        return Vector3.Distance(pad,root.TransformPoint(point))*1000;
    }
}

public sealed partial class ActorPoseRig
{
    // Use the same bind axes and local delta conversion as the editable wrist tool.
    internal JointOffset ReadbackOffset(string name, Quaternion unheld) => PoseDifference(name, unheld);
}

public sealed partial class ReadbackProbe
{
    sealed class SkinPart {
        public string name;
        public SkinnedMeshRenderer skin;
        public int[] indices;
        public Mesh baked;
    }

    static List<SkinPart> Parts(Transform actor, Transform wrist)
    {
        var parts=new List<SkinPart>();
        foreach(var s in actor.GetComponentsInChildren<SkinnedMeshRenderer>()){
            if(!s.enabled || s.sharedMesh==null || !s.sharedMesh.isReadable)continue;
            var hand=s.bones.Select(b=>b!=null && b.IsChildOf(wrist)).ToArray();
            if(!hand.Any(b=>b)) continue;
            var m=s.sharedMesh;
            var enabled=m.boneWeights.Select(w=>
                (hand[w.boneIndex0]?w.weight0:0)+(hand[w.boneIndex1]?w.weight1:0)+
                (hand[w.boneIndex2]?w.weight2:0)+(hand[w.boneIndex3]?w.weight3:0)>=.5f).ToArray();
            for(int sub=0;sub<m.subMeshCount;sub++){
                var ix=m.GetTriangles(sub);
                var chosen=new List<int>();
                for(int i=0;i<ix.Length;i+=3){
                    if(!enabled[ix[i]] || !enabled[ix[i+1]] || !enabled[ix[i+2]])continue;
                    chosen.Add(ix[i]);chosen.Add(ix[i+1]);chosen.Add(ix[i+2]);
                }
                if(chosen.Count>0)parts.Add(new SkinPart {skin=s, baked=new Mesh(),
                    name=s.sharedMaterials[sub].name,indices=chosen.ToArray()});
            }
        }
        if(parts.Count==0)throw new InvalidDataException("Missing giver skin");
        return parts;
    }

    static void Triangles(BinaryWriter file, string name, Transform t, Vector3[] v, int[] ix){
        var label=Encoding.UTF8.GetBytes(name);
        file.Write(label.Length);file.Write(label);file.Write(ix.Length/3);
        var world=t.localToWorldMatrix;
        foreach(int i in ix){
            var p=world.MultiplyPoint3x4(v[i]);
            file.Write(p.x);file.Write(p.y);file.Write(p.z);
        }
    }
    static void HandGeometry(BinaryWriter file, List<SkinPart> parts){
        file.Write(parts.Count);
        foreach(var p in parts){
            p.skin.BakeMesh(p.baked,false);
            Triangles(file,p.name,p.skin.transform,p.baked.vertices,p.indices);
        }
    }
    static void PropGeometry(BinaryWriter file, Transform prop){
        var geometry=prop.GetComponentsInChildren<MeshFilter>().Where(m=>m.sharedMesh &&
            m.sharedMesh.isReadable && m.TryGetComponent<MeshRenderer>(out var r) && r.enabled).ToArray();
        if(geometry.Length==0)throw new InvalidDataException("Missing prop triangles");
        file.Write(geometry.Length);
        foreach(var m in geometry)Triangles(file,m.name,m.transform,m.sharedMesh.vertices,m.sharedMesh.triangles);
    }
    static void Geometry(BinaryWriter file, int tick, List<SkinPart> parts, Transform prop){
        file.Write(tick);
        HandGeometry(file,parts);
        PropGeometry(file,prop);
    }

    void CaptureSurfaces(Job job)
    {
        var doc=app.Project;
        if(doc.handoffs.Count!=1)throw new InvalidDataException("Expected one handover");
        var cue=doc.handoffs[0];
        var prop=doc.props.Find(p=>p.id==cue.prop);
        var actor=doc.actors.Find(a=>a.id==cue.giver);
        if(job.append){
            var key=JsonUtility.FromJson<ActorPoseKey>(File.ReadAllText(Path.Combine(folder,job.label+".key.json")));
            if(key.start!=cue.carryEnd || !cue.missOnPurpose)throw new InvalidDataException("Mismatched key");
            if(actor.poses==null)actor.poses=new List<ActorPoseKey>();
            if(actor.poses.Exists(p=>p.id==key.id))throw new InvalidDataException("Duplicate pose");
            actor.poses.Add(key);
            app.Stage.Prepare(doc);
        }
        app.Seek(0);
        var root=GetComponent<SetDesigner>().PropTransform(prop.id);
        var patches=new List<List<SkinPart>>();
        foreach(string id in new [] {cue.giver,cue.receiver})
            foreach(string hand in new [] {"Right","Left"})
                patches.Add(Parts(app.Stage.ReadbackActor(id),app.Stage.PoseRigForActor(id).Bone(hand+"Hand")));
        var sample=new Sample {fps=doc.fps,duration=doc.duration,frame=cue.frame,label=job.label,prop=prop.id,
            giver=cue.giver,receiver=cue.receiver,giverHand=cue.giverHand,receiverHand=cue.receiverHand,
            carryEnd=cue.carryEnd,miss=cue.missOnPurpose,retreat=cue.release,approach=cue.approach};
        try{
            using(var stream=new BinaryWriter(File.Open(Path.Combine(folder,job.label+".bin"),FileMode.CreateNew))){
                for(int i=0;i<doc.duration;i++){
                    sample.forward.Add(Seek(i,prop,cue));
                    stream.Write(i);
                    stream.Write(app.Stage.ReadbackPad(cue,true,prop,root));
                    stream.Write(app.Stage.ReadbackPad(cue,false,prop,root));
                    foreach(var hand in patches)HandGeometry(stream,hand);
                    PropGeometry(stream,root);
                }
            }
            for(int f=doc.duration-1;f>=0;--f)sample.backward.Add(Seek(f,prop,cue));
            File.WriteAllText(Path.Combine(folder,job.label+".json"),JsonUtility.ToJson(sample));
            Debug.Log("SURFACE "+job.label+" "+doc.duration);
        } finally {
            foreach(var part in patches.SelectMany(p=>p))Destroy(part.baked);
        }
    }

    void Relax(Job job)
    {
        var doc=app.Project;
        var q=doc.handoffs.Find(h=>h.prop==job.prop);
        int r=q.carryEnd;
        if(!q.missOnPurpose || r!=q.frame+q.release+1 || r<1 || r>=doc.duration)
            throw new InvalidDataException("Expected completed withdrawal on a missed handover");
        var actor=doc.actors.Find(a=>a.id==q.giver);
        var rig=app.Stage.PoseRigForActor(q.giver);
        var prop=doc.props.Find(p=>p.id==job.prop);
        var joints=new [] {q.giverHand+"UpperArm",q.giverHand+"Forearm",q.giverHand+"Hand"};
        app.Seek(r);
        var free=joints.Select(j=>rig.Bone(j).localRotation).ToArray();
        List<JointOffset> offsets;
        try{
            q.carryEnd=-1;
            app.Seek(r);
            offsets=joints.Select((j,i)=>rig.ReadbackOffset(j,free[i])).ToList();
        }finally{q.carryEnd=r;app.Seek(r);}
        var patches=Parts(app.Stage.ReadbackActor(q.giver),rig.Bone(q.giverHand+"Hand"));
        var previous=actor.poses;
        try{
            var root=GetComponent<SetDesigner>().PropTransform(prop.id);
            foreach(var test in new [] {(0,0),(100,6),(90,6),(75,6),(55,6),(35,6),(20,6),(10,6),(90,4),(75,4)}){
                var (weight,length)=test;
                string label=job.label+"-pose-"+weight+"-"+length;
                var key=new ActorPoseKey{name="松手缓出",start=r,fadeIn=0,hold=1,
                    fadeOut=length,weight=weight/100f,joints=offsets};
                using(var hash=System.Security.Cryptography.SHA256.Create()){
                    var bytes=hash.ComputeHash(Encoding.UTF8.GetBytes(q.id+actor.id+JsonUtility.ToJson(key)));
                    key.id=BitConverter.ToString(bytes,0,16).Replace("-","").ToLowerInvariant();
                }
                actor.poses=previous==null ? new List<ActorPoseKey>() : new List<ActorPoseKey>(previous);
                if(actor.poses.Exists(p=>p.id==key.id))throw new InvalidDataException("Duplicate key");
                if(weight!=0){
                    string body=JsonUtility.ToJson(key);
                    File.WriteAllText(Path.Combine(folder,label+".key.json"),body);
                    actor.poses.Add(JsonUtility.FromJson<ActorPoseKey>(body));
                }
                var rows=new Sample{label=label, giver=q.giver, giverHand=q.giverHand, prop=q.prop, cue=q.id,
                    duration=doc.duration, release=r, fps=doc.fps};
                using(var file=new BinaryWriter(File.Open(Path.Combine(folder,label+".bin"),FileMode.CreateNew))){
                    for(int f=0;f<doc.duration;f++){
                        rows.forward.Add(Seek(f,prop,q));
                        if(f>=r-1 && f<=r+6) Geometry(file,f,patches,root);
                    }
                }
                for(int f=doc.duration-1;f>=0;--f)rows.backward.Add(Seek(f,prop,q));
                File.WriteAllText(Path.Combine(folder,label+".json"),JsonUtility.ToJson(rows));
                Debug.Log("POSE " + label);
            }
        } finally {
            actor.poses=previous;
            foreach(var part in patches)Destroy(part.baked);
        }
    }
}
