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

public sealed partial class DirectorWorkbench
{
    string m_CastRigRole="Head",m_CastFaceRole="blink",m_CastShape="",m_CastFind="";
    string m_CastBindingGroup="骨骼";
    string AssetDisplayName(string id)=>P.importedCast?.Find(x=>x.asset==id)?.name??AssetName(id);
    void ActorBindingInspector(DirectorDeskColumn c,CastActor a)
    {
        var cfg=P.importedCast?.Find(x=>x.asset==a.asset);if(cfg==null)return;
        var stage=m_App.Stage;string[] bones=stage.SourceBones(a.id),shapes=stage.SourceShapes(a.id),clips=stage.ClipsFor(a.asset);
        Small(c,"源文件　"+(string.IsNullOrEmpty(cfg.sourceName)?cfg.name:cfg.sourceName));Small(c,$"原骨骼 {bones.Length}　动作 {clips.Length}　形态键 {shapes.Length}");
        string hands=string.Join(" / ",stage.ContactHands(a.id));
        Small(c,"已映射姿势 "+stage.PoseJointsForActor(a.id).Length+"　可解算手 "+(hands==""?"无":hands));
        foreach(var missing in a.actions.Select(x=>x.clip).Distinct().Where(x=>!clips.Contains(x)&&!MotionBvhMedia.IsReference(x)))Small(c,"轨道引用的动作缺失　"+missing);
        Tabs(c,new[]{"骨骼","形态键","模型与步态"},m_CastBindingGroup,v=>{m_CastBindingGroup=v;m_CastFind="";});
        if(m_CastBindingGroup=="模型与步态"){
            void Clip(string title,string current,Action<string> change){
                Choose(c,title,current,new[]{"",ImportedActorSettings.Disabled}.Concat(clips).ToArray(),BindingLabel,
                    s=>Commit("绑定源动作",()=>change(s)));
            }
            Clip("原地",cfg.idle,s=>cfg.idle=s);Clip("沿路步行",cfg.walk,s=>cfg.walk=s);Clip("沿路跑动",cfg.run,s=>cfg.run=s);
            Num(c.Row(45),"srcYaw","模型正面校准（度）",cfg.yaw);
            Num(c.Row(45),"srcScale","场中尺寸（源模型的倍数）",cfg.scale>0?cfg.scale:1);
            Apply(c,"应用模型校准",()=>{cfg.yaw=F("srcYaw",cfg.yaw,-180,180);cfg.scale=F("srcScale",cfg.scale>0?cfg.scale:1,.0001f,10000);});
            if(m_App.Playing)Small(c,"暂停可量取当前姿势的实际高度。");
            else if(stage.MeasureActorBounds(a.id,out var box) && box.size.y>.00001f){
                Small(c,"当前姿势的蒙皮与可见模型高度　"+box.size.y.ToString("0.###")+" 米");
                Num(c.Row(45),"castHeight","目标高度（米）",box.size.y);
                if(B(c.Row(28),"按目标高度校准")) {
                    if(m_Invalid.Count>0)Remember("请输入有效的目标高度。");
                    else{float target=F("castHeight",box.size.y,.0001f,10000);
                        Commit("按实测高度校准演员",()=>cfg.scale=ImportedActorSettings.ScaleToHeight(cfg.scale,box.size.y,target));}
                }
            }
            return;
        }
        bool bone=m_CastBindingGroup=="骨骼";string role=bone?m_CastRigRole:m_CastFaceRole;
        string[] options=bone?bones:shapes;
        Choose(c,"导演通道",role,bone?ImportedActorSettings.Joints:ImportedActorSettings.Faces,
            s=>bone?JointName(s):FaceRoleName(s),s=>{if(bone)m_CastRigRole=s;else m_CastFaceRole=s;m_CastFind="";});
        var bindings=bone?cfg.joints:cfg.faces;
        string current=ImportedActorSettings.Get(bindings,role),actual=bone?stage.ResolvedJoint(a.id,role):stage.ResolvedFace(a.id,role);
        Small(c,"当前　"+(actual==""?"未映射":actual));
        void Write(string path){Commit("更新 "+role+" 的源映射",()=>{
            if(bone && cfg.joints==null)cfg.joints=new List<ActorChannelBinding>();
            if(!bone && cfg.faces==null)cfg.faces=new List<ActorChannelBinding>();
            if(!bone && path!="" && path!=ImportedActorSettings.Disabled)cfg.faces.RemoveAll(x=>x.source==path);
            ImportedActorSettings.Set(bone?cfg.joints:cfg.faces,role,path);
        });}
        var buttons=c.Row(28);if(B(Part(buttons,0,2),"自动识别",current==""))Write("");
        if(B(Part(buttons,1,2),"禁用此通道",current==ImportedActorSettings.Disabled))Write(ImportedActorSettings.Disabled);
        Small(c,"按原名搜索，选中后应用到使用此资源的演员");
        m_CastFind=GUI.TextField(c.Row(27),m_CastFind);
        var matches=options.Where(x=>x.IndexOf(m_CastFind,StringComparison.OrdinalIgnoreCase)>=0).ToArray();
        foreach(string s in matches.Take(15)){
            if(B(c.Row(24,2),s.Split('/').Last(),s==actual))Write(s);
        }
        if(matches.Length>15)Small(c,"另有 "+(matches.Length-15)+" 项，输入更完整的名称可缩小范围。");
    }
    static string BindingLabel(string s)=>s==""?"按原名自动识别":s==ImportedActorSettings.Disabled?"无":s;
    static string FaceRoleName(string s)=>s=="smile"?"微笑":s=="brow"?"扬眉":s=="blink"?"闭眼":"张口";
    void SourceShapeInspector(DirectorDeskColumn c,CastActor actor,FaceKey key)
    {
        string[] shapes=m_App.Stage.SourceShapes(actor.id);if(shapes.Length==0)return;
        Section(c,"原始形态键");if(!shapes.Contains(m_CastShape))m_CastShape=shapes[0];
        Choose(c,"源通道",m_CastShape,shapes,s=>s,s=>{m_CastShape=s;m_Drafts.Clear();});
        var existing=key.sourceShapes?.Find(x=>x.name==m_CastShape);
        Num(c.Row(42),"shapeWeight","权重 0–1",existing?.weight??0);
        if(B(c.Row(27),"记录此源通道"))Commit("记录 "+m_CastShape,()=>{
            if(key.sourceShapes==null)key.sourceShapes=new List<SourceShapeWeight>();
            var k=existing??new SourceShapeWeight{name=m_CastShape};
            k.weight=F("shapeWeight",k.weight,0,1);if(existing==null)key.sourceShapes.Add(k);
        });
        if(existing!=null && B(c.Row(25),"移除此源通道"))Commit("移除源形态键",()=>key.sourceShapes.Remove(existing));
    }
}

