using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using UnityEngine;

// Only linked into the local diagnostic player. All poses use the public
// project representation and are evaluated by DirectorApp.Seek.
public sealed partial class ReadbackProbe
{
    [Serializable] public class Trial {
        public string actor, side, tag;
        public ActorPoseKey key;
        public int[] ticks;
    }
    [Serializable] public class Trials { public Trial[] trials; }
    [Serializable] public class State {
        public string tag;
        public float give, take;
        public Row row;
        public List<Vector3> elbows=new List<Vector3>(),shoulders=new List<Vector3>();
    }
    [Serializable] public class Result { public List<State> states=new List<State>(); }
    static void Near(BinaryWriter stream,List<SkinPart> mesh,Bounds box,bool full)
    {
        stream.Write(mesh.Count);
        foreach(var group in mesh.GroupBy(x=>x.skin)){
            var s=group.Key;
            var source=group.First().baked;
            s.BakeMesh(source,false);
            var vertices=source.vertices;
            var world=s.localToWorldMatrix;
            foreach(var p in group){
                int[] ix=p.indices;
                if(!full) {
                    var list=new List<int>();
                    for(int i=0;i<ix.Length;i+=3){
                        var bounds=new Bounds(world.MultiplyPoint3x4(vertices[ix[i]]),Vector3.zero);
                        bounds.Encapsulate(world.MultiplyPoint3x4(vertices[ix[i+1]]));
                        bounds.Encapsulate(world.MultiplyPoint3x4(vertices[ix[i+2]]));
                        if(!box.Intersects(bounds))continue;
                        list.Add(ix[i]);list.Add(ix[i+1]);list.Add(ix[i+2]);
                    }
                    ix=list.ToArray();
                }
                Triangles(stream,p.name,s.transform,vertices,ix);
            }
        }
    }
    void Early(Job job)
    {
        var doc=app.Project;
        var cue=doc.handoffs.Single();
        var prop=doc.props.Single(p=>p.id==cue.prop);
        var path=Path.Combine(folder,job.label);
        var tests=JsonUtility.FromJson<Trials>(File.ReadAllText(path+".plan.json"));
        var report=new Result();
        var root=GetComponent<SetDesigner>().PropTransform(prop.id);
        var skins=new Dictionary<string,List<SkinPart>>();
        var monitored=doc.actors.SelectMany(a=>new[]{"Right","Left"}.Select(h=>(a.id,h))).ToArray();
        foreach(var (id,side) in monitored){
            if(job.surfaces||tests.trials.Any(t=>t.actor==id&&t.side==side))
                skins[id+side]=Parts(app.Stage.ReadbackActor(id),app.Stage.PoseRigForActor(id).Bone(side+"Hand"));
        }
        try{
            using(var file=new BinaryWriter(File.Open(path+".bin",FileMode.CreateNew))){
                foreach(var test in tests.trials){
                    var actor=doc.actors.Single(a=>a.id==test.actor);
                    var old=actor.poses;
                    try{
                        if(test.key!=null && !string.IsNullOrEmpty(test.key.id)){
                            actor.poses=old==null?new List<ActorPoseKey>():new List<ActorPoseKey>(old);
                            if(test.key.start+test.key.Length-1>cue.frame)
                                throw new InvalidOperationException("Pose changes the handover");
                            actor.poses.Add(test.key);
                        }
                        int offset=report.states.Count;
                        foreach(var t in test.ticks){
                            var row=Seek(t,prop,cue);
                            var state=new State{row=row,tag=test.tag,
                                give=app.Stage.ReadbackPad(cue,true,prop,root),take=app.Stage.ReadbackPad(cue,false,prop,root)};
                            foreach(var (id,side) in monitored){
                                var arm=app.Stage.PoseRigForActor(id).arms[side];
                                state.elbows.Add(arm.elbow.position);
                                state.shoulders.Add(arm.shoulder.position);
                            }
                            report.states.Add(state);
                            file.Write(t);
                            if(job.surfaces){
                                foreach(var (id,side) in monitored)Near(file,skins[id+side],default,true);
                            }else{
                                var box=new Bounds(root.position,Vector3.zero);
                                foreach(var mesh in root.GetComponentsInChildren<MeshRenderer>())
                                    if(mesh.enabled)box.Encapsulate(mesh.bounds);
                                box.Expand(.012f);
                                Near(file,skins[test.actor+test.side],box,false);
                            }
                            PropGeometry(file,root);
                        }
                        if(job.surfaces){
                            for(int i=test.ticks.Length-1;i>=0;i--){
                                var row=Seek(test.ticks[i],prop,cue);
                                var capture=report.states[offset+i];
                                if(JsonUtility.ToJson(row)!=JsonUtility.ToJson(capture.row))
                                    throw new InvalidDataException("Rewind changed playback at "+row.tick);
                                for(int j=0;j<monitored.Length;j++){
                                    var (id,side)=monitored[j];
                                    var arm=app.Stage.PoseRigForActor(id).arms[side];
                                    if(!arm.elbow.position.Equals(capture.elbows[j]) ||
                                        !arm.shoulder.position.Equals(capture.shoulders[j]))
                                        throw new InvalidDataException("Rewind changed arm");
                                }
                            }
                        }
                    }finally{actor.poses=old;}
                }
            }
            File.WriteAllText(path+".states.json",JsonUtility.ToJson(report));
            Debug.Log("EARLY "+job.label+" "+report.states.Count);
        }finally{foreach(var p in skins.Values.SelectMany(x=>x))Destroy(p.baked);}
    }
}
