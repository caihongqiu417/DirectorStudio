using System;
using System.Collections;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Reflection;
using UnityEngine;

public sealed partial class StagePlayback
{
    internal Renderer[] BootParts(string id)=>actors[id].visible;
    internal Vector2[] BootSupport(string id)=>new[]{actors[id].footSupportWeight,actors[id].footClearance};
    internal StageWalkGround BootGround(StageSettings stage,int frame)=>new StageWalkGround(stage,groundSet,frame);
    internal Func<int,float> BootModuleBlend(DirectorProject project,CastActor actor)
    {
        var flags=BindingFlags.Instance|BindingFlags.NonPublic;
        var blend=typeof(StageWalkGround).GetMethod("ContinuousWeight",flags);
        if(blend==null)return _=>-1; // 原版本没有连续地形校正。
        var view=actors[actor.id];var feet=view.terrainFeet;
        var legs=(Array)typeof(ActorTerrainFeet).GetField("legs",flags).GetValue(feet);
        var a=legs.GetValue(0);var b=legs.GetValue(1);var leg=a.GetType();
        var radius=leg.GetField("shoeRadius",flags);var span=leg.GetField("length",flags);var foot=leg.GetField("ankle",flags);
        float shoe=Mathf.Max((float)radius.GetValue(a),(float)radius.GetValue(b)),length=Mathf.Min((float)span.GetValue(a),(float)span.GetValue(b));
        var left=(Transform)foot.GetValue(a);var right=(Transform)foot.GetValue(b);
        return frame=>{
            var ground=BootGround(project.StageAt(frame),frame);if(!ground.HasModules)return 1;
            int d=Mathf.Max(1,Mathf.RoundToInt(project.fps*.125f));
            Route(actor,Mathf.Max(0,frame-d),out var before,out _);Route(actor,frame+d,out var after,out _);
            var stride=Vector3.ClampMagnitude(Vector3.ProjectOnPlane(after-before,Vector3.up),feet.FootSupportRadius*14);
            return (float)blend.Invoke(ground,new object[]{left.position,right.position,stride,shoe,length});
        };
    }
}

public sealed partial class DirectorApp
{
    internal void OpenBootReviewPackage(string path)
    {
        OpenPackagePath(path);
        packageTask.GetAwaiter().GetResult();
        PollPackage();
    }
    internal void FilmBoots(string id,string output)
    {
        Stage.GetActorPosition(id,out Vector3 root);
        var aim=root+Vector3.up*.56f;
        var offset=new Vector3(.55f,.63f,2.45f);
        var still=CaptureMonitors(1,512,400,i=>{
            var lens=Stage.FilmCamera;
            lens.transform.SetPositionAndRotation(aim+offset,Quaternion.LookRotation(-offset));
            lens.focalLength=42;lens.aperture=14;lens.focusDistance=offset.magnitude;
        })[0];
        try{File.WriteAllBytes(output,still.EncodeToPNG());}finally{Destroy(still);}
    }
}

public sealed class BootClearanceProbe : MonoBehaviour
{
    sealed class Surface
    {
        internal SkinnedMeshRenderer renderer;
        internal Mesh mesh=new Mesh();
        internal int[][] indices;
    }
    DirectorApp app;
    List<Surface> Shoes(string id)
    {
        var rig=app.Stage.PoseRigForActor(id);
        var foot=new[]{rig.Bone("LeftFoot"),rig.Bone("RightFoot")};
        var surfaces=new List<Surface>();
        foreach(var skin in app.Stage.BootParts(id).OfType<SkinnedMeshRenderer>()){
            if(!skin.enabled || !skin.gameObject.activeInHierarchy)continue;
            var bones=skin.bones;
            var weights=skin.sharedMesh.boneWeights;
            var lists=new[]{new List<int>(),new List<int>()};
            for(int side=0;side<2;side++){
                var members=Array.ConvertAll(bones,b=>b && (b==foot[side] || b.IsChildOf(foot[side])));
                if(!Array.Exists(members,x=>x))continue;
                for(int i=0;i<weights.Length;i++){
                    var w=weights[i];
                    float influence=(members[w.boneIndex0]?w.weight0:0)+(members[w.boneIndex1]?w.weight1:0)
                        +(members[w.boneIndex2]?w.weight2:0)+(members[w.boneIndex3]?w.weight3:0);
                    if(influence>=.5f)lists[side].Add(i);
                }
            }
            if(lists[0].Count+lists[1].Count>0)surfaces.Add(new Surface{renderer=skin,indices=lists.Select(l=>l.ToArray()).ToArray()});
        }
        return surfaces;
    }

    void Measure(string file,StreamWriter csv)
    {
        app.OpenPath(file);
        var project=app.Project;
        var shoes=project.actors.Select(a=>Shoes(a.id)).ToArray();
        var blends=project.actors.Select(a=>app.Stage.BootModuleBlend(project,a)).ToArray();
        string take=Path.GetFileNameWithoutExtension(file);
        string film=Environment.GetEnvironmentVariable("BOOT_QA_FILM");
        bool filming=!string.IsNullOrEmpty(film) && (take=="Sintel-studio" || take=="Sintel-slope" || take=="Sintel-jump" || take=="Sintel-module");
        if(filming)Directory.CreateDirectory(Path.Combine(film,take));
        foreach(bool reverse in new[]{false,true}){
            for(int n=0;n<project.duration;n++){
                int f=reverse?project.duration-1-n:n;
                if(reverse && n%9!=0 && f!=0)continue;
                app.Seek(f);
                if(filming && !reverse)app.FilmBoots(project.actors[0].id,Path.Combine(film,take,f.ToString("000")+".png"));
                var grid=StageTerrainGrid.Read(project.StageAt(f));
                var ground=app.Stage.BootGround(project.StageAt(f),f);
                for(int k=0;k<project.actors.Count;k++){
                    var actor=project.actors[k];
                    var rig=app.Stage.PoseRigForActor(actor.id);
                    var support=app.Stage.BootSupport(actor.id);
                    float moduleBlend=blends[k](f);
                    var clearance=new[]{100f,100f};var deepest=new Vector3[2];var part=new string[2];var index=new int[2];
                    var marker=new Vector3[2];
                    foreach(var surface in shoes[k]){
                        surface.renderer.BakeMesh(surface.mesh,false);
                        var verts=surface.mesh.vertices;
                        var world=surface.renderer.localToWorldMatrix;
                        for(int side=0;side<2;side++){
                            var ids=surface.indices[side];
                            if(ids.Length>0)marker[side]=world.MultiplyPoint3x4(verts[ids[ids.Length/2]]);
                        }
                        for(int side=0;side<2;side++)foreach(int i in surface.indices[side]){
                            var v=world.MultiplyPoint3x4(verts[i]);float y=0;
                            if(!ground.Sample(v.x,v.z,out y,out _))continue;
                            if(v.y-y>=clearance[side])continue;
                            clearance[side]=v.y-y;deepest[side]=v;part[side]=surface.renderer.sharedMesh.name;index[side]=i;
                        }
                    }
                    for(int side=0;side<2;side++){
                        var p=deepest[side];float rayGap=clearance[side];
                        if(grid!=null){
                            if(!app.TerrainHit(new Ray(p+Vector3.up*3,Vector3.down),out var face))throw new Exception("地表射线丢失");
                            rayGap=p.y-face.y;
                        }
                        if(ground.HasModules){
                            float y=0;
                            if(app.WalkSurfaceHit(new Ray(p+Vector3.up*3,Vector3.down),out var face))y=face.y;
                            rayGap=p.y-y;
                        }
                        var ankle=rig.Bone(side==0?"LeftFoot":"RightFoot").position;
                        var hip=rig.Bone("Pelvis").position;
                        var knee=rig.Bone(side==0?"LeftShin":"RightShin").position;
                        var thigh=rig.Bone(side==0?"LeftThigh":"RightThigh").position;
                        float bend=Vector3.Angle(thigh-knee,ankle-knee);
                        var m=marker[side];
                        csv.WriteLine(string.Join(",",new object[]{take,actor.name,f,reverse,side,part[side],index[side],clearance[side],rayGap,support[0][side],support[1][side],p.x,p.y,p.z,ankle.x,ankle.y,ankle.z,hip.y,knee.x,knee.y,knee.z,bend,m.x,m.y,m.z,moduleBlend}));
                    }
                }
            }
        }
        foreach(var set in shoes)foreach(var part in set)Destroy(part.mesh);
    }
    IEnumerator Start()
    {
        yield return null;
        try{
            CultureInfo.CurrentCulture=CultureInfo.InvariantCulture;
            app=GetComponent<DirectorApp>();
            string folder=Environment.GetEnvironmentVariable("BOOT_QA_FOLDER");
            string pattern=Environment.GetEnvironmentVariable("BOOT_QA_PATTERN")??"*.director";
            string filmOnly=Environment.GetEnvironmentVariable("BOOT_QA_FILM_ONLY");
            if(!string.IsNullOrEmpty(filmOnly)){
                foreach(string take in filmOnly.Split(',')){
                    app.OpenPath(Path.Combine(folder,take+".director"));
                    string frames=Path.Combine(Environment.GetEnvironmentVariable("BOOT_QA_FILM"),take);
                    Directory.CreateDirectory(frames);
                    for(int f=0;f<app.Project.duration;f++){
                        app.Seek(f);
                        app.FilmBoots(app.Project.actors[0].id,Path.Combine(frames,f.ToString("000")+".png"));
                    }
                }
                Application.Quit(0);yield break;
            }
            string contact=Environment.GetEnvironmentVariable("BOOT_QA_CONTACT");
            if(!string.IsNullOrEmpty(contact)){
                using(var hits=new StreamWriter(Environment.GetEnvironmentVariable("BOOT_QA_GUARD_CSV"))){
                    hits.WriteLine("take,kind,frame,x,y,z");
                    foreach(var file in Directory.GetFiles(contact,"*.directorpack").OrderBy(p=>p)){
                        app.OpenBootReviewPackage(file);
                        var cue=app.Project.combatCues[0];
                        app.Seek(cue.impact);
                        if(!app.Stage.TryGetCombat(cue.id,out var state))throw new Exception("无法读取原有接触");
                        hits.WriteLine(string.Join(",",new object[]{Path.GetFileNameWithoutExtension(file),state.kind,state.impact,state.point.x,state.point.y,state.point.z}));
                    }
                }
                Application.Quit(0);yield break;
            }
            string timing=Environment.GetEnvironmentVariable("BOOT_QA_TIME");
            if(!string.IsNullOrEmpty(timing)){
                var clock=new System.Diagnostics.Stopwatch();
                using(var writer=new StreamWriter(timing)){
                    writer.WriteLine("take,round,msPerSeek");
                    foreach(string file in Directory.GetFiles(folder,pattern).OrderBy(p=>p)){
                        app.OpenPath(file);
                        for(int pass=0;pass<7;pass++){
                            int count=app.Project.duration;clock.Restart();
                            for(int f=0;f<count;f++)app.Seek(f);
                            clock.Stop();
                            if(pass>=2)writer.WriteLine(Path.GetFileNameWithoutExtension(file)+","+pass+","+clock.Elapsed.TotalMilliseconds/count);
                        }
                        writer.Flush();
                    }
                }
                Application.Quit(0);yield break;
            }
            using(var csv=new StreamWriter(Environment.GetEnvironmentVariable("BOOT_QA_CSV"))){
                csv.WriteLine("take,actor,frame,reverse,side,mesh,index,gap,rayGap,weight,source,x,y,z,ankleX,ankleY,ankleZ,hip,kneeX,kneeY,kneeZ,kneeDegrees,markerX,markerY,markerZ,moduleBlend");
                foreach(string file in Directory.GetFiles(folder,pattern).OrderBy(p=>p)){Measure(file,csv);csv.Flush();}
            }
            Application.Quit(0);
        }catch(Exception e){Debug.LogException(e);Application.Quit(1);}
    }
}
