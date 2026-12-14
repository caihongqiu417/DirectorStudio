using System;
using System.IO;
using System.Collections;
using System.Collections.Generic;
using System.Linq;
using System.IO.Compression;
using UnityEngine;

// Partial class in the private CPU readback assembly only.
public sealed partial class ReadbackProbe
{
    [Serializable] class PatchPlan {
        public string id,kind,edge;
        public int contacts,count;
        [NonSerialized] public Vector3[] world;
        [NonSerialized] public int[] particle,render;
    }
    [Serializable] class ShotPlan {
        public int fps,duration;
        public string actor;
        public string[] names;
        public float[] joints;
        public PatchPlan[] panels;
    }
    [Serializable] class Piece {
        public string id;
        public int count;
        public int[] triangles;
    }
    [Serializable] class ShotResult {
        public bool undo,redo,reopened,invalidated,restored;
        public int frames,backwards;
        public float clothMM,waterMM,boneMM,returnMM;
        public string worst;
        public List<Piece> parts=new List<Piece>();
    }
    static void Must(bool value,string reason) {
        if(!value)throw new InvalidDataException(reason);
    }
    static void Fill(ShotPlan shot,string path){
        using(var r=new BinaryReader(File.OpenRead(path))){
            foreach(var panel in shot.panels){
                var v=new Vector3[checked(panel.count*shot.duration)];
                for(int i=0;i<v.Length;i++)v[i]=new Vector3(-r.ReadSingle(),r.ReadSingle(),r.ReadSingle());
                panel.world=v;
            }
            Must(r.BaseStream.Position==r.BaseStream.Length,"多出的表面数据");
        }
    }
    static ClothBake EncodePatch(ClothInputs data,PatchPlan patch,int frames){
        int n=patch.count;
        Must(data.mesh.rest.Length==n,"焊接后顶点数量改变 "+patch.id);
        var order=patch.particle=new int[n];
        for(int i=0;i<n;i++){
            Vector3 p=data.holders[0].MultiplyPoint3x4(data.mesh.rest[i]);
            int found=-1;
            for(int j=0;j<n;j++)if((p-patch.world[j]).sqrMagnitude<1e-8f){
                Must(found<0,"顶点对应不唯一 "+patch.id);found=j;
            }
            Must(found>=0,"网格首帧位置不符 "+patch.id+" "+p+" "+patch.world[0]);
            order[i]=found;
        }
        Must(order.Distinct().Count()==n,"重复顶点");
        patch.render=data.mesh.sourceMap.Select(k=>order[k]).ToArray();
        var samples=new Vector3[frames*n];
        var bounds=new Bounds();
        for(int f=0;f<frames;f++){
            var inv=data.holders[f].inverse;
            for(int i=0;i<n;i++){
                var p=inv.MultiplyPoint3x4(patch.world[n*f+order[i]]);
                Must(float.IsFinite(p.sqrMagnitude),"非有限坐标");
                samples[f*n+i]=p;
                if(f+i==0)bounds=new Bounds(p,Vector3.zero);else bounds.Encapsulate(p);
            }
        }
        var b=new ClothBake{input=data.signature,start=0,frames=frames,particles=n,minimum=bounds.min,
            range=bounds.size,contacts=patch.contacts};
        using(var stream=new MemoryStream()){
            using(var zip=new DeflateStream(stream,System.IO.Compression.CompressionLevel.Fastest,true))
            using(var w=new BinaryWriter(zip))
                foreach(var p in samples)for(int a=0;a<3;a++){
                    float v=b.range[a]>1e-9f?(p[a]-b.minimum[a])/b.range[a]:0;
                    w.Write((ushort)Mathf.RoundToInt(Mathf.Clamp01(v)*65535));
                }
            b.packed=Convert.ToBase64String(stream.ToArray());
        }
        return b;
    }
    void InstallPatches(ShotPlan plan,SetDesigner stage){
        foreach(var item in plan.panels){
            var prop=app.Project.props.Single(p=>p.id==item.id);
            prop.cloth=new ClothSettings{mesh=stage.ClothMeshes(prop).Single(),edge=item.edge,
                ground=false,actor=plan.actor,start=0,end=plan.duration-1};
            prop.clothBake=EncodePatch(stage.ClothInputsFor(app.Project,prop),item,plan.duration);
        }
    }
    void ScanShot(ShotPlan plan,SetDesigner stage,ShotResult result,string file){
        var skin=app.Stage.ReadbackActor(plan.actor).GetComponentsInChildren<SkinnedMeshRenderer>(true).Single();
        var bones=skin.bones.Distinct().ToDictionary(t=>t.name);
        Debug.Log("TERRAIN rig "+string.Join(",",bones.Keys));
        var filters=app.Project.props.ToDictionary(p=>p.id,p=>stage.PropTransform(p.id).GetComponentsInChildren<MeshFilter>(true).Single());
        var panels=plan.panels.ToDictionary(p=>p.id);
        var scratch=new Mesh();
        var history=new List<Vector3[]>();
        using(var output=new BinaryWriter(File.Open(file,FileMode.CreateNew))){
            for(int k=0;k<plan.duration*2;k++){
                bool reverse=k>=plan.duration;
                int f=reverse?2*plan.duration-1-k:k;
                app.Seek(f);
                Must(app.Frame==f,"跳帧");
                var positions=new List<Vector3>();
                for(int i=0;i<plan.names.Length;i++){
                    string key=plan.names[i];
                    var actual=bones[key].position;
                    int j=3*(f*plan.names.Length+i);
                    var expected=new Vector3(-plan.joints[j],plan.joints[j+1],plan.joints[j+2]);
                    float mm=(actual-expected).magnitude*1000;
                    if(mm>result.boneMM){result.boneMM=mm;result.worst=key+" F"+f+" "+actual.ToString("F5")+" vs "+expected.ToString("F5");}
                    positions.Add(actual);
                }
                void Measure(string id,Transform frame,Mesh mesh){
                    var list=mesh.vertices;
                    if(k==0)result.parts.Add(new Piece{id=id,count=list.Length,triangles=mesh.triangles});
                    bool surface=panels.TryGetValue(id,out var patch);
                    if(surface)Must(string.IsNullOrEmpty(stage.ClothIssue(id)),stage.ClothIssue(id));
                    for(int i=0;i<list.Length;i++){
                        var point=frame.TransformPoint(list[i]);
                        if(surface){
                            float mm=(point-patch.world[f*patch.count+patch.render[i]]).magnitude*1000;
                            if(patch.kind=="water")result.waterMM=Mathf.Max(result.waterMM,mm);
                            else result.clothMM=Mathf.Max(result.clothMM,mm);
                        }
                        positions.Add(point);
                    }
                }
                skin.BakeMesh(scratch);
                Measure(plan.actor,skin.transform,scratch);
                foreach(var p in app.Project.props){
                    var filter=filters[p.id];
                    Measure(p.id,filter.transform,filter.sharedMesh);
                }
                if(!reverse){
                    foreach(var p in positions){
                        Must(float.IsFinite(p.sqrMagnitude),"播放器产生非有限顶点");
                        output.Write(-p.x);output.Write(p.y);output.Write(p.z);
                    }
                    history.Add(positions.ToArray());result.frames++;
                }else{
                    Must(history[f].Length==positions.Count,"回拖拓扑改变");
                    for(int i=0;i<positions.Count;i++)result.returnMM=Mathf.Max(result.returnMM,(positions[i]-history[f][i]).magnitude*1000);
                    result.backwards++;
                }
            }
        }
        Destroy(scratch);
    }
    IEnumerator Run(){
        app=GetComponent<DirectorApp>();
        folder=Environment.GetEnvironmentVariable("DIRECTOR_CPU_READBACK");
        var queue=JsonUtility.FromJson<Queue>(File.ReadAllText(Path.Combine(folder,"input.json")));
        var stage=GetComponent<SetDesigner>();
        foreach(var job in queue.jobs){
            Debug.Log("TERRAIN opening "+job.label);
            var previous=app.Project;
            app.OpenPackagePath(job.file);
            while(app.Packaging)yield return null;
            Must(previous!=app.Project&&!string.IsNullOrEmpty(app.ProjectPath),app.Status);
            var plan=JsonUtility.FromJson<ShotPlan>(File.ReadAllText(job.prop+".plan.json"));
            Must(plan.duration==app.Project.duration&&plan.fps==app.Project.fps,"时基不符");
            Fill(plan,job.prop+".surface.bin");
            var result=new ShotResult();
            string target=Path.Combine(folder,job.label);
            int Count()=>app.Project.props.Count(p=>p.clothBake!=null&&!string.IsNullOrEmpty(p.clothBake.packed));
            Must(Count()==0,"输入已有缓存");
            app.Seek(0);
            app.Edit("录入场景表面",()=>InstallPatches(plan,stage));
            Must(Count()==plan.panels.Length,app.Status);
            app.Undo();Must(result.undo=Count()==0,"未能撤销");
            app.Redo();Must(result.redo=Count()==plan.panels.Length,"未能重做");
            Must(!File.Exists(target+".directorpack"),"不得覆盖");
            app.SavePackagePath(target+".directorpack");
            while(app.Packaging)yield return null;
            Must(File.Exists(target+".directorpack"),app.Status);
            previous=app.Project;
            app.OpenPackagePath(target+".directorpack");
            while(app.Packaging)yield return null;
            Must(result.reopened=previous!=app.Project&&Count()==plan.panels.Length,app.Status);
            ScanShot(plan,stage,result,target+".bin");
            if(plan.panels.Length>0){
                var actor=app.Project.actors.Single(a=>a.id==plan.actor);
                app.Edit("检查修改走位",()=>actor.path[0].position+=Vector3.right*.1f);
                app.Seek(0);
                result.invalidated=plan.panels.All(p=>!string.IsNullOrEmpty(stage.ClothIssue(p.id)));
                app.Undo();app.Seek(0);
                result.restored=plan.panels.All(p=>string.IsNullOrEmpty(stage.ClothIssue(p.id)));
            }
            File.WriteAllText(target+".json",JsonUtility.ToJson(result));
            Debug.Log("TERRAIN done "+job.label+" "+result.worst);
        }
    }
}
