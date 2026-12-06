using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading;
using UnityEngine;

public sealed partial class StagePlayback
{
    internal void ReadRecovery(CastActor actor,CombatCue cue,DirectorProject doc,int frame,RecoveryProbe.Row row)
    {
        var v=actors[actor.id];
        Route(actor,frame,out row.route,out _);
        row.weight=v.combatActions.Where(c=>c.clip==cue.sourceClip && c.Region!=ActionRegion.UpperBody)
            .Select(c=>c.layerWeight).DefaultIfEmpty(0).First();
        row.appliedSupport=v.footSupportWeight;
        var b=v.retarget.Find(cue.sourceClip);var src=MotionBvhMedia.Get(cue.sourceClip);
        int elapsed=Mathf.Max(0,frame-cue.start);
        float seconds=CombatPerformance.SourceTime(cue.attackTiming,elapsed,cue.recover-cue.start,doc.fps,b.Duration,false);
        var joints=new Vector3[b.SourceJointCount];
        b.MeasureGait(seconds,joints,out row.sourceHip,out row.sourceL,out row.sourceR,out _);
        float scale=(row.sourceL-row.sourceR).magnitude/(joints[Array.IndexOf(src.Names,"LeftFoot")]-joints[Array.IndexOf(src.Names,"RightFoot")]).magnitude;
        row.sourceToeL=joints[Array.IndexOf(src.Names,"LeftToeBase")]*scale;
        row.sourceToeR=joints[Array.IndexOf(src.Names,"RightToeBase")]*scale;
        b.SupportOffsets(seconds,0,out _,out _,out row.sourceSupport,out _);
        row.sourceTime=seconds;
    }
    internal Renderer[] RecoveryMeshes(string id)=>actors[id].visible;
}

public sealed class RecoveryProbe:MonoBehaviour
{
    [Serializable] public class Row{
        public int f;public float weight,sourceTime,lowL,lowR;
        public Vector3 route,hip,chest,thighL,thighR,kneeL,kneeR,ankleL,ankleR,patchL,patchR,sourceHip,sourceL,sourceR,sourceToeL,sourceToeR;
        public Vector2 sourceSupport,appliedSupport;
    }
    [Serializable] class Trial{public string name,kind,surface;public Vector3 contact;public int hit;public float reverseMM;public List<Row> frames=new List<Row>();}
    sealed class Part{public SkinnedMeshRenderer skin;public int[] vertices,patch;public Mesh baked=new Mesh();}
    DirectorApp app;string dir;CastActor actor;CombatCue cue;

    void Load(){
        app.OpenPath(Path.Combine(dir,"input","source.director"));cue=app.Project.combatCues.Single();
        actor=app.Project.actors.Find(a=>a.id==cue.attacker);
    }
    List<Part> Foot(Transform joint){
        var result=new List<Part>();
        foreach(var skin in app.Stage.RecoveryMeshes(actor.id).OfType<SkinnedMeshRenderer>()){
            if(!skin.enabled||!skin.gameObject.activeInHierarchy)continue;
            var belongs=skin.bones.Select(b=>b&&(b==joint||b.IsChildOf(joint))).ToArray();
            var mesh=skin.sharedMesh;var w=mesh.boneWeights;var selected=new List<int>();
            for(int i=0;i<w.Length;i++){
                var v=w[i];float sum=(belongs[v.boneIndex0]?v.weight0:0)+(belongs[v.boneIndex1]?v.weight1:0)+
                    (belongs[v.boneIndex2]?v.weight2:0)+(belongs[v.boneIndex3]?v.weight3:0);
                if(sum>=.5f)selected.Add(i);
            }
            if(selected.Count>0)result.Add(new Part{skin=skin,vertices=selected.ToArray()});
        }
        return result;
    }
    Vector3 Measure(List<Part> parts,bool first,out float low){
        var all=new List<Vector3[]>();low=float.PositiveInfinity;
        foreach(var p in parts){
            p.skin.BakeMesh(p.baked,false);var mesh=p.baked.vertices;var matrix=p.skin.localToWorldMatrix;
            var points=Array.ConvertAll(p.vertices,i=>matrix.MultiplyPoint3x4(mesh[i]));all.Add(points);
            foreach(var v in points)low=Mathf.Min(low,v.y);
        }
        float ceiling=low+.002f;Vector3 sum=Vector3.zero;int count=0;
        for(int i=0;i<parts.Count;i++){
            if(first)parts[i].patch=Enumerable.Range(0,all[i].Length).Where(k=>all[i][k].y<=ceiling).ToArray();
            foreach(int k in parts[i].patch){sum+=all[i][k];count++;}
        }
        return sum/count;
    }
    Trial Read(string name){
        var trial=new Trial{name=name};var rig=app.Stage.PoseRigForActor(actor.id);
        var left=Foot(rig.Bone("LeftFoot"));var right=Foot(rig.Bone("RightFoot"));
        app.Seek(38);Measure(left,true,out _);Measure(right,true,out _);
        for(int f=0;f<app.Project.duration;f++){
            app.Seek(f);var r=new Row{f=f};app.Stage.ReadRecovery(actor,cue,app.Project,f,r);
            r.hip=rig.Bone("Pelvis").position;r.chest=rig.Bone("Chest").position;
            r.thighL=rig.Bone("LeftThigh").position;r.thighR=rig.Bone("RightThigh").position;
            r.kneeL=rig.Bone("LeftShin").position;r.kneeR=rig.Bone("RightShin").position;
            r.ankleL=rig.Bone("LeftFoot").position;r.ankleR=rig.Bone("RightFoot").position;
            r.patchL=Measure(left,false,out r.lowL);r.patchR=Measure(right,false,out r.lowR);
            if(f==cue.impact && app.Stage.TryGetCombat(cue.id,out var result)){
                trial.hit=result.impact;trial.kind=result.kind;trial.contact=result.point;trial.surface=result.surface;
            }
            trial.frames.Add(r);
        }
        foreach(var p in left.Concat(right))DestroyImmediate(p.baked);
        for(int f=app.Project.duration-1;f>=0;f--){
            app.Seek(f);trial.reverseMM=Math.Max(trial.reverseMM,1000*Vector3.Distance(trial.frames[f].ankleL,rig.Bone("LeftFoot").position));
        }
        File.WriteAllText(Path.Combine(dir,name+".json"),JsonUtility.ToJson(trial));return trial;
    }
    void Underlay(int first,int last){
        var item=MotionBvhMedia.Settings(app.Project,cue.sourceClip);
        var act=app.PlaceMotionRange(actor,item,35,first,last,0,false);
        app.Edit("调整身体轨长度",()=>act.length=app.Project.duration-35);
    }
    void CheckHands(string name){
        var sets=new List<Part>[2];int index=0;
        var previous=actor;
        foreach(var role in new[]{(cue.attacker,cue.sourceJoint),(cue.defender,cue.guardJoint)}){
            actor=app.Project.actors.Find(a=>a.id==role.Item1);
            sets[index++]=Foot(app.Stage.PoseRigForActor(actor.id).Bone(role.Item2));
        }
        actor=previous;
        using(var w=new BinaryWriter(File.Create(Path.Combine(dir,name+".dat")))){
            foreach(var parts in sets){
                w.Write(parts.Count);
                foreach(var p in parts){
                    var mesh=p.skin.sharedMesh;var map=Enumerable.Repeat(-1,mesh.vertexCount).ToArray();
                    for(int i=0;i<p.vertices.Length;i++)map[p.vertices[i]]=i;
                    var indices=mesh.triangles;var tri=new List<int>();
                    for(int j=0;j<indices.Length;j+=3){
                        int a=map[indices[j]],b=map[indices[j+1]],c=map[indices[j+2]];
                        if(a>=0 && b>=0 && c>=0){tri.Add(a);tri.Add(b);tri.Add(c);}
                    }
                    w.Write(p.vertices.Length);w.Write(tri.Count);foreach(int i in tri)w.Write(i);
                }
            }
            for(int f=cue.launch;f<=cue.impact;f++){
                app.Seek(f);
                foreach(var parts in sets)foreach(var p in parts){
                    p.skin.BakeMesh(p.baked,false);var v=p.baked.vertices;var matrix=p.skin.localToWorldMatrix;
                    foreach(int i in p.vertices){var pt=matrix.MultiplyPoint3x4(v[i]);w.Write(pt.x);w.Write(pt.y);w.Write(pt.z);}
                }
            }
        }
        foreach(var parts in sets)foreach(var p in parts)DestroyImmediate(p.baked);
    }
    void FollowSource(int till){
        var b=app.Stage.BindRehearsal(actor,MotionBvhMedia.Settings(app.Project,cue.sourceClip));
        var travel=b.CaptureCombatTravel(cue,app.Project.fps,till);
        StagePlayback.Route(actor,cue.recover,out var origin,out var yaw);
        int first=cue.recover-cue.start;
        var tail=travel.Skip(first).Select(v=>v-travel[first]).ToArray();
        var keys=PairedPerformance.Route(tail,origin,yaw,cue.recover);keys.RemoveAt(0);
        app.Edit("沿已有出手方向接入实录路点",()=>actor.path.AddRange(keys));
    }
    void Bridge(int firstFrame,int firstSample,int blend,int till){
        var item=MotionBvhMedia.Settings(app.Project,cue.sourceClip);var src=MotionBvhMedia.Get(item.asset);
        int lastSample=firstSample+(till-firstFrame)*5;
        var next=app.PlaceMotionRange(actor,item,firstFrame,firstSample,lastSample,blend,false);
        var binding=app.Stage.BindRehearsal(actor,item);
        var incoming=new CombatCue{start=firstFrame,recover=till,attackTiming=new CombatTakeTiming{
            enabled=true,sourceIn=firstSample*src.FrameTime,sourceOut=lastSample*src.FrameTime}};
        var second=binding.CaptureCombatTravel(incoming,app.Project.fps,till);
        var first=binding.CaptureCombatTravel(cue,app.Project.fps,till);
        var route=new Vector3[till-cue.recover+1];
        for(int f=cue.recover+1;f<=till;f++){
            int old=f-cue.start,k=f-firstFrame;
            var delta=first[old]-first[old-1];
            if(k>0)delta=Vector3.Lerp(delta,second[k]-second[k-1],Mathf.Clamp01(k/(float)blend));
            route[f-cue.recover]=route[f-cue.recover-1]+delta;
        }
        StagePlayback.Route(actor,cue.recover,out var origin,out var yaw);
        var keys=PairedPerformance.Route(route,origin,yaw,cue.recover);keys.RemoveAt(0);
        app.Edit("接入下一次换重心的走位",()=>actor.path.AddRange(keys));
    }
    IEnumerator Start(){
        yield return null;
        try{
            app=GetComponent<DirectorApp>();dir=Environment.GetEnvironmentVariable("RECOVERY_OUT");
            string existing=Environment.GetEnvironmentVariable("RECOVERY_COMPARE");
            if(!string.IsNullOrEmpty(existing)){
                foreach(string item in new[]{"source.director","出手接戒备-78.director","出手接戒备.director"}){
                    app.OpenPath(Path.Combine(existing,item));cue=app.Project.combatCues.Single();
                    actor=app.Project.actors.Find(a=>a.id==cue.attacker);string label=Path.GetFileNameWithoutExtension(item);
                    Read(label);if(app.Project.duration==54)CheckHands(label);
                }
                Application.Quit();yield break;
            }
            Load();Read("baseline");
            app.Edit("只测演员待机",()=>cue.useActorPerformance=true);Read("standing");
            Load();Underlay(370,425);Read("bodyOnly");

            Load();Underlay(370,460);FollowSource(53);Read("live53");
            app.SavePath(Path.Combine(dir,"input","live53.director"));

            // 两个普通身体段在下一个真实换重心动作前叠四帧。走位采用旧段的实际出手方向。
            Load();app.Edit("检查剪点之后的下一步",()=>app.Project.duration=78);
            Underlay(370,580);Bridge(43,580,4,77);
            app.SavePath(Path.Combine(dir,"input","next-43-580-78.director"));Read("next-43-580");

            var beforeLanding=JsonUtility.FromJson<Trial>(File.ReadAllText(Path.Combine(dir,"next-43-580.json")));
            app.OpenPath(Path.Combine(dir,"input","next-43-580-78.director"));
            cue=app.Project.combatCues.Single();actor=app.Project.actors.Find(a=>a.id==cue.attacker);
            StagePlayback.Route(actor,46,out var begin,out float yaw);
            var shift=Vector3.ProjectOnPlane(beforeLanding.frames[46].patchL-beforeLanding.frames[49].patchL,Vector3.up);
            app.Edit("按左脚落稳的位置调整换重心走位",()=>{
                actor.path.Add(new MoveKey{frame=46,position=begin,yaw=yaw});
                actor.path.Sort((a,b)=>a.frame.CompareTo(b.frame));
                foreach(var key in actor.path)key.position+=shift*Mathf.InverseLerp(46,49,key.frame);
                app.Project.title="出手接戒备 · 收势演练";
            });
            app.SavePath(Path.Combine(dir,"input","出手接戒备-78.director"));Read("final78");
            app.Edit("原镜位保留54帧",()=>app.Project.duration=54);
            app.SavePath(Path.Combine(dir,"input","出手接戒备.director"));
            string pack=Path.Combine(dir,"出手接戒备.directorpack"),staging=ProjectPackage.Stage(app.Project,app.ProjectPath);
            ProjectPackage.Pack(staging,pack,CancellationToken.None);
            string saved=ProjectPackage.Unpack(pack,Path.Combine(dir,"独立复开"),CancellationToken.None);
            app.OpenPath(saved);cue=app.Project.combatCues.Single();actor=app.Project.actors.Find(a=>a.id==cue.attacker);Read("reopened54");
            Application.Quit();
        }catch(Exception ex){Debug.LogException(ex);Application.Quit(1);}
    }
}
