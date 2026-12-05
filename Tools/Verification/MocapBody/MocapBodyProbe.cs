using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Reflection;
using UnityEngine;

public sealed partial class StagePlayback
{
    internal Renderer[] MocapBodyRenderers(string id)=>actors[id].visible;
}

public sealed partial class DirectorApp
{
    internal Texture2D MocapBodyPicture()=>CaptureMonitors(1,448,448,_=>{},1)[0];
}
public sealed class MocapBodyProbe : MonoBehaviour
{
    [Serializable] class Frame{public int frame;public Vector3[] source,target,screen;public Vector3 root; public bool measuredSoles; public float leftSoleGap,rightSoleGap; }
    [Serializable] class Result{public string actor,clip;public int fps;public string[] roles;public float reverseMM;public List<Frame> frames=new List<Frame>();}
    sealed class Shoe
    {
        internal SkinnedMeshRenderer skin;
        internal int[] vertices;
        internal float Lowest(Mesh mesh)
        {
            skin.BakeMesh(mesh,false);var points=mesh.vertices;float y=float.PositiveInfinity;
            foreach(int i in vertices)y=Mathf.Min(y,skin.transform.TransformPoint(points[i]).y);
            return y;
        }
    }
    static List<Shoe> Shoes(Renderer[] renderers,Transform foot)
    {
        var samples=new List<Shoe>();
        foreach(var r in renderers){
            if(!(r is SkinnedMeshRenderer skin) || !skin.enabled || !skin.sharedMesh || !skin.sharedMesh.isReadable)continue;
            var bones=skin.bones;var weights=skin.sharedMesh.boneWeights;var selected=new List<int>();
            for(int j=0;j<weights.Length;j++){
                var w=weights[j];if(w.weight0<.45f)continue;
                var bone=bones[w.boneIndex0];if(bone && (bone==foot || bone.IsChildOf(foot)))selected.Add(j);
            }
            if(selected.Count>0)samples.Add(new Shoe{skin=skin,vertices=selected.ToArray()});
        }
        if(samples.Count==0)throw new InvalidDataException("演员没有可量的脚底顶点");
        return samples;
    }
    static float SoleGap(List<Shoe> parts,Mesh mesh,float ground)
    {
        float y=float.PositiveInfinity;
        foreach(var shoe in parts)y=Mathf.Min(y,shoe.Lowest(mesh));
        return y-ground;
    }
    IEnumerator ReopenPacks(string folder)
    {
        var app=GetComponent<DirectorApp>();var results=new List<string>();
        foreach(var actor in new[]{"Einar","Sintel"}){
            app.OpenPath(Path.Combine(folder,actor+"-承重排练.directorpack"));
            float limit=Time.realtimeSinceStartup+90;
            while(app.Project.title!=actor+" · 同期拉拽承重排练" && Time.realtimeSinceStartup<limit)yield return null;
            if(app.Project.title!=actor+" · 同期拉拽承重排练"){Debug.LogError(app.Status);Application.Quit(2);yield break;}
            app.Seek(19);
            var cast=app.Project.actors[0];
            if(!app.Stage.TryGetPoseJoint(cast.id,"RightFoot",out var foot,out _) || cast.path.Count<2){Application.Quit(3);yield break;}
            results.Add(actor+" "+cast.asset+" "+cast.path.Count+" "+JsonUtility.ToJson(foot));
        }
        File.WriteAllLines(Path.Combine(folder,"复开.txt"),results);Application.Quit(0);
    }
    IEnumerator Start()
    {
        string examples=Environment.GetEnvironmentVariable("DIRECTOR_MOCAP_PACKS");
        if(!string.IsNullOrEmpty(examples)){yield return ReopenPacks(examples);yield break;}
        string folder=Environment.GetEnvironmentVariable("DIRECTOR_MOCAP_BODY");if(string.IsNullOrEmpty(folder))yield break;
        yield return null;
        try{
            var app=GetComponent<DirectorApp>();var p=app.Project;var actor=p.actors[0];var take=actor.actions[0];
            var motion=MotionBvhMedia.Settings(p,take.clip);var clip=MotionBvhMedia.Get(take.clip);
            var binding=app.Stage.BindRehearsal(actor,motion);
            int[] map=(int[])typeof(ActorMotionRetarget.Binding).GetField("indices",BindingFlags.NonPublic|BindingFlags.Instance).GetValue(binding);
            float referenceScale=0;
            if(Array.Exists(map,x=>x<0))throw new Exception("需要完整的源骨对应："+binding.summary);
            var travel=binding.CaptureTravel(take.sourceSeconds,p.duration,p.fps,out float yaw);
            app.Edit("采用实录走位",()=>{actor.path=PairedPerformance.Route(travel,actor.position,actor.yaw,0);take.sourceYawDegrees=yaw;});
            app.Save();
            var footMeshes=app.Stage.MocapBodyRenderers(actor.id);var bones=app.Stage.PoseRigForActor(actor.id);
            var solesL=Shoes(footMeshes,bones.Bone("LeftFoot"));var solesR=Shoes(footMeshes,bones.Bone("RightFoot"));var baked=new Mesh();
            var result=new Result{actor=actor.id,clip=take.clip,fps=p.fps,roles=ActorMotionRetarget.Roles};
            var pos=new Vector3[clip.Names.Length];var rot=new Quaternion[pos.Length];var local=new Quaternion[pos.Length];var tr=new Vector3[pos.Length];
            binding.MeasureGait(take.sourceSeconds,pos,out _,out _,out _,out var facing);
            Vector3 origin=Vector3.zero;
            var toStage=Quaternion.Euler(0,actor.yaw,0)*Quaternion.Inverse(facing);float initialGround=0;
            for(int f=0;f<p.duration;f++){
                app.Seek(f);
                float seconds=take.sourceSeconds+f/(float)p.fps;clip.Sample(seconds,local,tr);
                // 独立正向运动学。此列从源 BVH 读原始偏移与局部旋转，不经过重定向。
                for(int j=0;j<pos.Length;j++){
                    int parent=clip.Parents[j];var offset=clip.Offsets[j]+tr[j];
                    pos[j]=parent<0?offset:pos[parent]+rot[parent]*offset;
                    rot[j]=parent<0?local[j]:rot[parent]*local[j];
                }
                if(f==0){
                    // 源骨架的显示比例独立于引擎走位换算，以目标两条腿的总长作为共同米制尺。
                    float captured=0,target=0;
                    var rig=app.Stage.PoseRigForActor(actor.id);
                    foreach(int j in new[]{13,14,16,17}){
                        captured+=Vector3.Distance(pos[map[j]],pos[map[j+1]]);
                        target+=Vector3.Distance(rig.Bone(ActorMotionRetarget.Roles[j]).position,rig.Bone(ActorMotionRetarget.Roles[j+1]).position);
                    }
                    referenceScale=target/captured;origin=pos[map[0]]*referenceScale;
                    initialGround=float.MaxValue;foreach(var point in pos)initialGround=Mathf.Min(initialGround,point.y*referenceScale);
                }
                var sample=new Frame{frame=f,source=new Vector3[map.Length],target=new Vector3[map.Length],screen=new Vector3[map.Length]};
                var camera=app.Stage.FilmCamera;float old=camera.aspect;camera.aspect=1;
                for(int i=0;i<map.Length;i++){
                    sample.source[i]=Vector3.up*.035f+toStage*(pos[map[i]]*referenceScale-new Vector3(origin.x,initialGround,origin.z));
                    sample.screen[i]=camera.WorldToViewportPoint(sample.source[i]);
                    app.Stage.TryGetPoseJoint(actor.id,ActorMotionRetarget.Roles[i],out sample.target[i],out _);
                }
                if(f%3==0){
                    sample.measuredSoles=true;
                    sample.leftSoleGap=SoleGap(solesL,baked,.035f);sample.rightSoleGap=SoleGap(solesR,baked,.035f);
                }
                camera.aspect=old;app.Stage.GetActorPosition(actor.id,out sample.root);result.frames.Add(sample);
                if(Environment.GetEnvironmentVariable("DIRECTOR_MOCAP_PICTURES")=="1"){
                    var picture=app.MocapBodyPicture();File.WriteAllBytes(Path.Combine(folder,f.ToString("000")+".png"),picture.EncodeToPNG());DestroyImmediate(picture);
                }
            }
            for(int f=p.duration-1;f>=0;f--){
                app.Seek(f);
                for(int j=0;j<map.Length;j++){app.Stage.TryGetPoseJoint(actor.id,result.roles[j],out var point,out _);
                    result.reverseMM=Mathf.Max(result.reverseMM,Vector3.Distance(point,result.frames[f].target[j])*1000);}
            }
            Destroy(baked);File.WriteAllText(Path.Combine(folder,"pose.json"),JsonUtility.ToJson(result));Application.Quit(0);
        }catch(Exception e){Debug.LogException(e);Application.Quit(1);}
    }
}
