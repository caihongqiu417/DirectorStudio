using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Reflection;
using UnityEngine;

public sealed partial class StagePlayback
{
    internal Renderer[] AuditTravelRenderers(string id)=>actors[id].visible;

    internal Vector3[] InputHipTravel(DirectorProject project,CastActor actor,CombatCue cue,List<HipRouteProbe.Source> rows)
    {
        var v=actors[actor.id];var take=cue.attackTiming;var binding=v.retarget.Find(cue.sourceClip);
        Quaternion Read(object what,string name)=>(Quaternion)what.GetType().GetField(name,BindingFlags.Instance|BindingFlags.NonPublic).GetValue(what);
        // 原来的出手姿势使用 sourceYaw=0。这条轨迹在相同的源/目标坐标基下转换，保持已经排好的身体朝向。
        var basis=Read(v.retarget,"worldToActor")*Read(binding,"intoTarget");
        var xyz=new Vector3[binding.SourceJointCount];var deltas=new Vector3[project.duration];
        binding.MeasureGait(take.sourceIn,xyz,out var first,out _,out _,out _);
        Route(actor,cue.start,out _,out float yaw);var stage=Quaternion.Euler(0,yaw,0);
        for(int f=0;f<project.duration;f++){
            int elapsed=Mathf.Clamp(f-cue.start,0,cue.recover+CombatPerformance.SettleFrames(take,cue.sourceClip,project.fps)-cue.start);
            float seconds=CombatPerformance.SourceTime(take,elapsed,cue.recover-cue.start,project.fps,binding.Duration,false);
            binding.MeasureGait(seconds,xyz,out var pelvis,out var left,out var right,out _);
            binding.SupportOffsets(seconds,0,out _,out _,out var support,out var clearance);
            deltas[f]=stage*Vector3.ProjectOnPlane(basis*(pelvis-first),Vector3.up);
            rows.Add(new HipRouteProbe.Source{frame=f,time=seconds,delta=deltas[f],sourceHip=pelvis,sourceFootL=left,sourceFootR=right,
                support=support,sole=clearance,alignedTravel=stage*binding.TravelFromEntry(take.sourceIn,seconds),entryYaw=binding.EntryHeading(take.sourceIn)});
        }
        return deltas;
    }
}
public sealed class HipRouteProbe:MonoBehaviour
{
    [Serializable] public class Source{public int frame;public float time,entryYaw;public Vector3 delta,sourceHip,sourceFootL,sourceFootR,alignedTravel;public Vector2 support,sole;}
    [Serializable] class Pose{public int frame;public Vector3 hip,footL,footR,hand,solePatch;}
    [Serializable] class Run{public string label,kind;public int hit;public Vector3 point;public float rewindMM;public List<Pose> pose=new List<Pose>();}
    [Serializable] class Report{public List<Source> input=new List<Source>();public List<Run> passes=new List<Run>(); public bool undo,manualKeys,reapply,redo,reopen,upper; public float externalMM,liftMM,turnDeg; public string normalStatus,manualStatus,missStatus; }
    sealed class Surface{
        public SkinnedMeshRenderer skin;public int[] vertices,triangles;public Mesh baked=new Mesh();
    }
    readonly Report report=new Report();DirectorApp app;string dir;Vector3[] deltas;
    IEnumerator Start(){
        yield return null;
        try{
            app=GetComponent<DirectorApp>();dir=Environment.GetEnvironmentVariable("HIP_TRACE");
            app.OpenPath(Path.Combine(dir,"input","tail.director"));
            var original=JsonUtility.ToJson(app.Project);
            var cue=app.Project.combatCues.Single();
            deltas=app.Stage.InputHipTravel(app.Project,app.Project.actors.Find(a=>a.id==cue.attacker),cue,report.input);
            Capture("fixed");
            app.Seek(2);app.FillCombatMotionRoute(cue);report.normalStatus=app.Status;
            if(app.Frame!=2)throw new Exception("playhead moved");
            var filled=JsonUtility.ToJson(app.Project);Capture("filled");
            app.FillCombatMotionRoute(cue);report.reapply=JsonUtility.ToJson(app.Project)==filled;
            app.Undo();report.undo=JsonUtility.ToJson(app.Project)==original;
            app.Redo();report.redo=JsonUtility.ToJson(app.Project)==filled;
            var saved=Path.Combine(dir,"input","补出手走位.director");
            app.SavePath(saved);app.OpenPath(saved);report.reopen=JsonUtility.ToJson(app.Project)==filled;
            OpenOriginal();
            cue=app.Project.combatCues.Single();var actor=app.Project.actors.Find(a=>a.id==cue.attacker);
            app.Edit("已有转身和抬高路线",()=>{
                actor.path.Add(new MoveKey{frame=20,position=actor.position+new Vector3(.13f,.05f,-.04f),yaw=108,ease=true});
                actor.path.Add(new MoveKey{frame=47,position=actor.position+new Vector3(.45f,.24f,-.2f),yaw=145,ease=true});
            });
            var originalKeys=actor.path.Select(k=>JsonUtility.ToJson(k)).ToArray();
            var before=new Vector3[app.Project.duration];var headings=new float[before.Length];
            for(int f=0;f<before.Length;f++)StagePlayback.Route(actor,f,out before[f],out headings[f]);
            app.FillCombatMotionRoute(cue);report.manualStatus=app.Status;
            report.manualKeys=originalKeys.All(s=>actor.path.Any(k=>JsonUtility.ToJson(k)==s));
            for(int f=0;f<before.Length;f++){
                StagePlayback.Route(actor,f,out var pos,out var yaw);
                report.liftMM=Mathf.Max(report.liftMM,1000*Mathf.Abs(before[f].y-pos.y));
                report.turnDeg=Mathf.Max(report.turnDeg,Mathf.Abs(Mathf.DeltaAngle(headings[f],yaw)));
                if(f<4||f>=20)report.externalMM=Mathf.Max(report.externalMM,Vector3.Distance(before[f],pos)*1000);
            }
            OpenOriginal();cue=app.Project.combatCues.Single();actor=app.Project.actors.Find(a=>a.id==cue.defender);
            app.Edit("将对手右移两米",()=>{actor.position+=Vector3.right*2;foreach(var k in actor.path)k.position+=Vector3.right*2;});
            app.FillCombatMotionRoute(cue);report.missStatus=app.Status;Capture("miss");
            OpenOriginal();cue=app.Project.combatCues.Single();
            var castA=cue.attacker;app.Edit("交换攻守测试绑定",()=>{cue.attacker=cue.defender;cue.defender=castA;});
            app.FillCombatMotionRoute(cue);Capture("swap");
            OpenOriginal();cue=app.Project.combatCues.Single();cue.attackTiming.upperBodyOnly=true;
            var masked=JsonUtility.ToJson(app.Project);app.FillCombatMotionRoute(cue);report.upper=JsonUtility.ToJson(app.Project)==masked;
            File.WriteAllText(Path.Combine(dir,"量测.json"),JsonUtility.ToJson(report));
            if(!report.reapply || !report.undo || !report.redo || !report.reopen || !report.manualKeys || !report.upper ||
               report.liftMM>.01f || report.turnDeg>.001f || report.externalMM>.01f)
               throw new Exception("编辑回归失败："+JsonUtility.ToJson(report).Substring(0,140));
            Application.Quit();
        }catch(Exception ex){Debug.LogException(ex);Application.Quit(1);}
    }
    void OpenOriginal()=>app.OpenPath(Path.Combine(dir,"input","tail.director"));
    List<Surface> Hand(string id,string joint){
        var hand=app.Stage.PoseRigForActor(id).Bone(joint);var surfaces=new List<Surface>();
        foreach(var skin in app.Stage.AuditTravelRenderers(id).OfType<SkinnedMeshRenderer>()){
            if(!skin.enabled||!skin.gameObject.activeInHierarchy)continue;
            var mesh=skin.sharedMesh;var bones=Array.ConvertAll(skin.bones,b=>b&&(b==hand||b.IsChildOf(hand)));
            if(!Array.Exists(bones,b=>b))continue;
            var weights=mesh.boneWeights;var lookup=new int[weights.Length];var vs=new List<int>();
            for(int i=0;i<weights.Length;i++){
                var w=weights[i];float sum=(bones[w.boneIndex0]?w.weight0:0)+(bones[w.boneIndex1]?w.weight1:0)+(bones[w.boneIndex2]?w.weight2:0)+(bones[w.boneIndex3]?w.weight3:0);
                lookup[i]=-1;if(sum<.5f)continue;lookup[i]=vs.Count;vs.Add(i);
            }
            var ts=new List<int>();var tri=mesh.triangles;
            for(int j=0;j<tri.Length;j+=3){int x=lookup[tri[j]],y=lookup[tri[j+1]],z=lookup[tri[j+2]];if(x<0||y<0||z<0)continue;ts.Add(x);ts.Add(y);ts.Add(z);}
            if(ts.Count>0)surfaces.Add(new Surface{skin=skin,vertices=vs.ToArray(),triangles=ts.ToArray()});
        }
        return surfaces;
    }
    void Capture(string name){
        var doc=app.Project;var c=doc.combatCues.Single();var a=doc.actors.Find(k=>k.id==c.attacker);var rig=app.Stage.PoseRigForActor(a.id);
        var run=new Run{label=name};var hands=new[]{Hand(a.id,c.sourceJoint),Hand(c.defender,c.guardJoint)};
        var shoes=new[]{Hand(a.id,"LeftFoot"),Hand(a.id,"RightFoot")};
        List<int[]> patch=null;
        using(var writer=new BinaryWriter(File.Create(Path.Combine(dir,name+".dat")))){
            foreach(var side in hands){
                writer.Write(side.Count);foreach(var p in side){writer.Write(p.vertices.Length);writer.Write(p.triangles.Length);foreach(int i in p.triangles)writer.Write(i);}
            }
            for(int f=0;f<doc.duration;f++){
                app.Seek(f);
                run.pose.Add(new Pose{frame=f,hip=rig.Bone("Pelvis").position,footL=rig.Bone("LeftFoot").position,footR=rig.Bone("RightFoot").position,hand=rig.Bone(c.sourceJoint).position});
                // 窗首取承重鞋最低2mm内的真实网格顶点，后续帧跟踪同一批顶点的中心。
                int start=f>=38?38:f>=31?31:f>=24?24:f>=13?13:10;
                int stop=start==38?44:start==31?32:start==24?26:start==13?15:11;
                if(f>=start && f<=stop){
                    var pieces=shoes[start==24||start==31?1:0];var points=new List<Vector3[]>();
                    foreach(var part in pieces){
                        part.skin.BakeMesh(part.baked,false);var all=part.baked.vertices;var m=part.skin.localToWorldMatrix;
                        points.Add(Array.ConvertAll(part.vertices,index=>m.MultiplyPoint3x4(all[index])));
                    }
                    if(f==start){
                        float low=points.Min(v=>v.Min(x=>x.y));
                        patch=points.Select(v=>Enumerable.Range(0,v.Length).Where(i=>v[i].y<=low+.002f).ToArray()).ToList();
                    }
                    Vector3 sum=Vector3.zero;int n=0;
                    for(int i=0;i<patch.Count;i++)foreach(int k in patch[i]){sum+=points[i][k];n++;}
                    run.pose[f].solePatch=sum/n;
                }
                if(f>=c.launch && f<=c.impact)foreach(var side in hands)foreach(var p in side){
                    p.skin.BakeMesh(p.baked,false);var vs=p.baked.vertices;var m=p.skin.localToWorldMatrix;
                    foreach(int i in p.vertices){var v=m.MultiplyPoint3x4(vs[i]);writer.Write(v.x);writer.Write(v.y);writer.Write(v.z);}
                }
                if(f==c.impact){app.Stage.TryGetCombat(c.id,out var state);run.hit=state.impact;run.kind=state.kind;run.point=state.point;}
            }
        }
        foreach(var side in hands.Concat(shoes))foreach(var p in side)DestroyImmediate(p.baked);
        for(int f=doc.duration-1;f>=0;f--){app.Seek(f);run.rewindMM=Mathf.Max(run.rewindMM,Vector3.Distance(rig.Bone("Pelvis").position,run.pose[f].hip)*1000);}
        report.passes.Add(run);File.WriteAllText(Path.Combine(dir,"量测.json"),JsonUtility.ToJson(report));
    }
}
