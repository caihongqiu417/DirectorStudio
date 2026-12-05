using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using UnityEngine;

// 仅在私有 Player 内读取最后写到蒙皮骨骼的局部旋转，剔除父关节运动的影响。
public sealed partial class StagePlayback
{
    internal Quaternion ReadLayerBone(string id,string role)=>actors[id].poseRig.Bone(role).localRotation;
    internal Vector3 LayerBonePosition(string id,string role)=>actors[id].poseRig.Bone(role).position;
}

public sealed class ActionLayerProbe : MonoBehaviour
{
    DirectorApp app;
    CastActor actor;
    [Serializable] class Reading {public string name;public float degrees;}
    [Serializable] class Result {public List<Reading> checks=new List<Reading>();}
    readonly Result result=new Result();
    static ActionCue Cue(string name,ActionRegion region=ActionRegion.FullBody,float weight=1)
        =>new ActionCue{clip=name,start=0,length=42,blend=0,region=region,layerWeight=weight};
    void Set(params ActionCue[] cues){
        actor=app.Project.actors[0];
        app.Edit("编辑动作分层",()=>actor.actions=new List<ActionCue>(cues));
        app.Seek(15);
    }
    Quaternion Read(string role)=>app.Stage.ReadLayerBone(actor.id,role);
    void Check(string name,Quaternion expected,Quaternion actual,float lo=0,float hi=.13f){
        float diff=Quaternion.Angle(expected,actual);
        result.checks.Add(new Reading{name=name,degrees=diff});
        Debug.Log("LAYER_CHECK "+name+" "+diff);
        if(diff<lo || diff>hi || float.IsNaN(diff))throw new Exception(name+" "+diff);
    }
    void CheckActor()
    {
        var walk=Cue("Walking_A");
        var cheer=Cue("Cheer",ActionRegion.RightArm);
        Set(walk);
        var left=Read("LeftUpperArm");var leg=Read("RightThigh");var right=Read("RightUpperArm");
        var neck=Read("Neck");
        Set(walk,cheer);
        var masked=Read("RightUpperArm");
        Check("右臂抬起",right,masked,5,180);
        Check("左臂沿用基础动作",left,Read("LeftUpperArm"));
        Check("腿沿用步态",leg,Read("RightThigh"));
        Set(Cue("Cheer"));var cheerNeck=Read("Neck");var cheerLeg=Read("RightThigh");
        Check("右臂同源同相位",Read("RightUpperArm"),masked);
        Set(walk,Cue("Cheer",ActionRegion.Legs));
        Check("腿层同源",cheerLeg,Read("RightThigh"));Check("腿层未碰颈",neck,Read("Neck"));
        Set(walk,Cue("Cheer",ActionRegion.Head));
        Check("头颈层同源",cheerNeck,Read("Neck"));Check("头颈层未碰肩",right,Read("RightUpperArm"));

        Set(walk,Cue("Cheer",ActionRegion.RightArm,.5f));
        var half=Read("RightUpperArm");
        Check("一半层权重",Quaternion.Slerp(right,masked,.5f),half);
        app.Seek(36);app.Seek(15);Check("倒拖局部权重",half,Read("RightUpperArm"));
        Set(walk,Cue("Cheer",ActionRegion.RightArm,0));
        Check("零权重",right,Read("RightUpperArm"));

        Set(walk,Cue("Cheer",ActionRegion.UpperBody));
        var explicitUpper=Read("LeftUpperArm");
        var old=JsonUtility.FromJson<ActionCue>("{\"clip\":\"Cheer\",\"start\":0,\"length\":42,\"speed\":1,\"blend\":0,\"upperBody\":true}");
        Set(walk,old);Check("旧上身片段",explicitUpper,Read("LeftUpperArm"));

        var bvh=Cue(app.Project.importedMotions[0].asset,ActionRegion.LeftArm);
        Set(walk,bvh);
        var bvhLeft=Read("LeftUpperArm");
        Check("BVH 左臂有变化",left,bvhLeft,1,180);
        Check("BVH 保留右臂",right,Read("RightUpperArm"));
        Set(walk,bvh,cheer);
        Check("同帧左臂动捕",bvhLeft,Read("LeftUpperArm"));
        Check("同帧右臂自带动作",masked,Read("RightUpperArm"));
        Check("同帧双腿",leg,Read("RightThigh"));
    }
    void CheckImported()
    {
        Set();var neutral=Read("RightForearm");
        Set(Cue("Elbow bend"));var full=Read("RightForearm");
        Check("GLB 源动作",neutral,full,5,180);
        Set(Cue("Elbow bend",ActionRegion.RightArm,.5f));
        var expected=Quaternion.Slerp(neutral,full,.5f);
        Check("GLB 自定义映射和权重",expected,Read("RightForearm"));
        app.SavePath(app.ProjectPath);app.OpenPath(app.ProjectPath);actor=app.Project.actors[0];app.Seek(15);
        Check("GLB 保存复开",expected,Read("RightForearm"));
    }
    void CheckExample()
    {
        app.GetComponent<DirectorWorkbench>().OpenListedExample("LayerRehearsal");
        actor=app.Project.actors[0];
        if(app.Frame!=28 || actor.actions[1].Region!=ActionRegion.RightArm)throw new Exception("示例未就位到右臂动作");
        var cam=app.Stage.FilmCamera;
        const int w=800,h=450;
        var rt=RenderTexture.GetTemporary(w,h,24,RenderTextureFormat.ARGB32,RenderTextureReadWrite.sRGB);
        var previous=RenderTexture.active;var oldTarget=cam.targetTexture;var oldRect=cam.rect;
        var image=new Texture2D(w,h,TextureFormat.RGB24,false);
        try{
            foreach(int f in new[]{0,28,52,87}){
                app.Seek(f);cam.rect=new Rect(0,0,1,1);cam.targetTexture=rt;cam.Render();RenderTexture.active=rt;
                foreach(string role in new[]{"Head","RightHand","LeftHand","RightFoot","LeftFoot"}){
                    var p=cam.WorldToViewportPoint(app.Stage.LayerBonePosition(actor.id,role));
                    if(p.z<0 || p.x<.04f || p.x>.96f || p.y<.04f || p.y>.96f)throw new Exception($"画幅不足 {f} {role} {p}");
                }
                image.ReadPixels(new Rect(0,0,w,h),0,0);image.Apply();
                File.WriteAllBytes(Path.Combine(Path.GetDirectoryName(Environment.GetEnvironmentVariable("LAYER_RESULT")),"rehearsal-"+f+".png"),image.EncodeToPNG());
            }
        }finally{RenderTexture.active=previous;cam.targetTexture=oldTarget;cam.rect=oldRect;RenderTexture.ReleaseTemporary(rt);Destroy(image);}
    }
    IEnumerator Start(){
        yield return null;
        try{
            app=GetComponent<DirectorApp>();CheckActor();
            app.OpenPath(Environment.GetEnvironmentVariable("LAYER_GLTF_PROJECT"));CheckImported();CheckExample();
            File.WriteAllText(Environment.GetEnvironmentVariable("LAYER_RESULT"),JsonUtility.ToJson(result,true));
            Application.Quit(0);
        }catch(Exception ex){Debug.LogException(ex);Application.Quit(1);}
    }
}
