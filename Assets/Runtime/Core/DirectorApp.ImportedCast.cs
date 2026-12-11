using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using UnityEngine;

public sealed partial class DirectorApp
{
    public void PickCast(Action<CastActor> inserted,CastActor replace=null)
    {
        string replaceId=replace?.id;
        ChooseActorModel(result=>{
            var target=replaceId==null?null:Project.actors.Find(x=>x.id==replaceId);
            if(replaceId!=null && target==null)throw new InvalidOperationException("所选演员已经移除，未应用替换。");
            var actor=ImportCastModelFile(result.glbPath,target,result.sourceName);
            if(actor!=null)inserted(actor);
        });
    }

    /// <summary>文件选择与回归检查共用的换角入口；保留演员身份及已有表演数据。</summary>
    internal CastActor ImportCastModelFile(string file,CastActor replace=null,string sourceName=null)
    {
        if(Exporting || replace!=null && !Project.actors.Contains(replace))return null;
        string asset=ImportedCastGlb.Import(file);
        string source=sourceName??file;
        string name=Path.GetFileNameWithoutExtension(source);
        var actor=replace??new CastActor{id=DirectorProject.Id(),asset=asset,name=name,terrainFollow=true,
            position=new Vector3(Project.actors.Count*1.25f,0,0)};
        Edit(replace==null?"导入演员 "+name:"换角，保留表演 · "+actor.name,()=>{
            FilmCastPreset.Register(Project,new ImportedActorSettings{asset=asset,name=name,sourceName=Path.GetFileName(source)});
            if(replace==null)Project.actors.Add(actor);else actor.asset=asset;
        });
        return Project.actors.Contains(actor)?actor:null;
    }

    /// <summary>将导入演员的原始不受光材质切换为片场受光，修改只属于当前演员实例。</summary>
    internal bool SetActorSceneLighting(CastActor actor,bool enabled)
    {
        if(actor==null || !Project.actors.Contains(actor) || !ImportedCastGlb.Has(actor.asset) || Exporting)return false;
        Edit("修改演员材质表现",()=>{
            if(actor.portrait==null)actor.portrait=new ActorPortraitSettings();
            actor.portrait.sceneLighting=enabled;
        });
        return Project.actors.Contains(actor) && actor.portrait?.sceneLighting==enabled;
    }

    /// <summary>沿用当前观察方向，按最终蒙皮范围记录换角审片机位。</summary>
    internal bool FrameActorForReview(CastActor actor)
    {
        if(actor==null || !Project.actors.Contains(actor) || Exporting ||
            !Stage.MeasureActorBounds(actor.id,out var bounds))return false;
        var camera=Stage.FilmCamera;
        var direction=camera.transform.forward;
        var right=camera.transform.right;
        var up=camera.transform.up;
        float Size(Vector3 axis)=>Mathf.Abs(axis.x)*bounds.size.x+Mathf.Abs(axis.y)*bounds.size.y+Mathf.Abs(axis.z)*bounds.size.z;
        float gateHeight=Mathf.Min(camera.sensorSize.y,camera.sensorSize.x/Project.Aspect);
        float focal=Mathf.Max(35f,camera.focalLength);
        float distance=Mathf.Max(Size(up)*focal/gateHeight,Size(right)*focal/(gateHeight*Project.Aspect))*1.2f+Size(direction)*.5f;
        Edit("按演员外形记录审片机位",()=>{
            var shot=Project.ShotAt(Frame);
            if(shot==null){shot=new FilmShot{id=DirectorProject.Id(),name=actor.name+" · 换角审片",start=Frame};Project.shots.Add(shot);}
            shot.auto="";
            var key=shot.keys.Find(k=>k.frame==Frame);
            if(key==null){key=new CameraKey{frame=Frame};shot.keys.Add(key);}
            key.position=bounds.center-direction*distance;
            key.aim=bounds.center;
            key.focal=focal;
            key.focus=distance;
            key.aperture=5.6f;
            if(Stage.TryCameraTarget(shot.target,out var tracked))key.targetOffset=bounds.center-tracked;
            shot.keys.Sort((a,b)=>a.frame.CompareTo(b.frame));
        });
        return true;
    }

    /// <summary>从已安装片库或内置模型换角，不删演员、不重排走位和动作。</summary>
    internal bool ReplaceActorModel(CastActor actor,string model)
    {
        if(actor==null || !Project.actors.Contains(actor) || Exporting)return false;
        bool applied=false;
        Run(()=>{
            var preset=Array.Find(FilmCastPreset.Installed(),item=>item.name==model);
            var settings=preset?.Load();
            string asset=settings?.asset??model;
            if(preset==null && !Stage.ActorAssets().Contains(asset))
                throw new InvalidOperationException("所选演员模型已不可用，请重新选择。");
            Edit("换角，保留表演 · "+actor.name,()=>{
                FilmCastPreset.Register(Project,settings);
                actor.asset=asset;
            });
            applied=Project.actors.Contains(actor)&&actor.asset==asset;
        });
        return applied;
    }
}


