using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using UnityEngine;

internal sealed partial class ActorHandGrip
{
    internal void ReadbackDigits(string side, Dictionary<string,Transform> mapped)
    {
        string[] digit={"Thumb","Index","Middle","Ring","Little"};
        for(int i=0;i<fingers.Length;i++){
            var joints=fingers[i]?.joints;
            if(joints==null)continue;
            for(int j=0;j<joints.Length;j++)if(joints[j])mapped[side+digit[i]+(j+1)]=joints[j];
        }
    }
}

public sealed partial class StagePlayback
{
    internal Dictionary<string,Transform> ReadbackBones(string id)
    {
        var actor=actors[id];
        var rig=actor.poseRig;
        var mapped=new Dictionary<string,Transform>();
        foreach(var key in rig.names)if(rig.Bone(key))mapped[key]=rig.Bone(key);
        foreach(var side in new[]{"Left","Right"}){
            if(actor.grips.TryGetValue(side,out var hand))hand.ReadbackDigits(side,mapped);
            var foot=rig.Bone(side+"Foot");
            if(foot==null)continue;
            Transform toe=null;
            var animator=actor.root.GetComponentInChildren<Animator>();
            if(animator && animator.isHuman)
                toe=animator.GetBoneTransform(side=="Left"?HumanBodyBones.LeftToes:HumanBodyBones.RightToes);
            if(!toe || !toe.IsChildOf(foot)){
                toe=foot.GetComponentsInChildren<Transform>(true).FirstOrDefault(t=>{
                    var label=t.name.ToLowerInvariant();
                    return t!=foot && label.Contains("toe") && !label.Contains("end") && !label.Contains("helper");
                });
            }
            if(toe)mapped[side+"Toes"]=toe;
        }
        return mapped;
    }
}

public sealed partial class ReadbackProbe
{
    [Serializable] class Skeleton {
        public string id;
        public string[] joint, source;
        public List<Vector3> points=new List<Vector3>();
    }
    [Serializable] class Bones {
        public int fps, duration;
        public List<Skeleton> actors=new List<Skeleton>();
        public List<SceneItem> props=new List<SceneItem>();
    }
    [Serializable] class SceneItem {
        public string id;
        public Vector3 min, max;
        public List<Vector3> positions=new List<Vector3>(), scales=new List<Vector3>();
        public List<Quaternion> rotations=new List<Quaternion>();
    }
    SceneItem MeasureItem(string id)
    {
        var root=GetComponent<SetDesigner>().PropTransform(id);
        var bounds=new Bounds();
        bool any=false;
        foreach(var filter in root.GetComponentsInChildren<MeshFilter>()){
            if(!filter.sharedMesh)continue;
            var local=root.worldToLocalMatrix*filter.transform.localToWorldMatrix;
            foreach(var v in filter.sharedMesh.vertices){
                var p=local.MultiplyPoint3x4(v);
                if(!any){bounds=new Bounds(p,Vector3.zero);any=true;}
                else bounds.Encapsulate(p);
            }
        }
        if(!any)throw new InvalidDataException("No readable prop mesh "+id);
        return new SceneItem{id=id,min=bounds.min,max=bounds.max};
    }
    void CaptureJoints(Job job)
    {
        var doc=app.Project;
        app.Seek(0);
        var rigs=doc.actors.Select(a=>app.Stage.ReadbackBones(a.id)).ToArray();
        var result=new Bones{fps=doc.fps,duration=doc.duration};
        if(job.prop=="*")foreach(var item in doc.props)result.props.Add(MeasureItem(item.id));
        for(int i=0;i<rigs.Length;i++)result.actors.Add(new Skeleton{id=doc.actors[i].id,
            joint=rigs[i].Keys.ToArray(),source=rigs[i].Values.Select(t=>t.name).ToArray()});
        for(int pass=0;pass<2;pass++){
            for(int t=0;t<doc.duration;t++){
                int f=pass==0?t:doc.duration-1-t;
                app.Seek(f);
                if(app.Frame!=f)throw new InvalidDataException("Failed to seek");
                foreach(var item in result.props){
                    var root=GetComponent<SetDesigner>().PropTransform(item.id);
                    if(pass==0){
                        item.positions.Add(root.position);
                        item.rotations.Add(root.rotation);
                        item.scales.Add(root.lossyScale);
                    }else if(!item.positions[f].Equals(root.position)||!item.rotations[f].Equals(root.rotation)||
                             !item.scales[f].Equals(root.lossyScale))
                        throw new InvalidDataException("Nonrepeatable object "+item.id+" "+f);
                }
                for(int i=0;i<rigs.Length;i++){
                    var row=result.actors[i];
                    for(int j=0;j<row.joint.Length;j++){
                        var p=rigs[i][row.joint[j]].position;
                        if(pass==0)row.points.Add(p);
                        else if(!row.points[f*row.joint.Length+j].Equals(p))
                            throw new InvalidDataException("Nonrepeatable joint "+row.id+" "+row.joint[j]+" "+f);
                    }
                }
            }
        }
        File.WriteAllText(Path.Combine(folder,job.label+".unity.json"),JsonUtility.ToJson(result));
        Debug.Log("BONES "+job.label+" "+result.duration);
    }
}
