using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using UnityEngine;

/* 保存编排好的身体动作与局部姿势，所有时间相对于组合首帧。应用后仍是普通可编辑轨。 */
[Serializable]
public sealed class BodyTake
{
    public string id,name;
    public int fps;
    public List<ActionCue> actions=new List<ActionCue>();
    public List<ActorPoseKey> poses=new List<ActorPoseKey>();

    internal static BodyTake Capture(CastActor actor,int fps,string name)
    {
        var take=new BodyTake{id=DirectorProject.Id(),name=name,fps=fps};
        foreach(var action in actor.actions)take.actions.Add(Copy(action));
        if(actor.poses!=null)foreach(var pose in actor.poses)take.poses.Add(Copy(pose));
        var starts=take.actions.Select(x=>x.start).Concat(take.poses.Select(x=>x.start));
        if(!starts.Any())throw new InvalidOperationException("先给演员添加动作或姿势。");
        int first=starts.Min();
        foreach(var action in take.actions)action.start-=first;
        foreach(var pose in take.poses)pose.start-=first;
        return take;
    }

    static T Copy<T>(T value) => JsonUtility.FromJson<T>(JsonUtility.ToJson(value));
    internal int Duration=>Math.Max(actions.Select(x=>x.start+x.length+x.blend).DefaultIfEmpty().Max(),
                                  poses.Select(x=>x.start+x.Length).DefaultIfEmpty().Max());

    internal void Place(CastActor actor,int start,int targetRate)
    {
        int ConvertFrame(int f)=>checked((int)Math.Round((double)f*targetRate/fps,MidpointRounding.AwayFromZero));
        foreach(var source in actions){
            var clip=Copy(source);
            clip.start=checked(start+ConvertFrame(source.start));
            clip.length=Math.Max(1,ConvertFrame(source.start+source.length)-ConvertFrame(source.start));
            clip.blend=ConvertFrame(source.blend);
            actor.actions.Add(clip);
        }
        foreach(var source in poses){
            var key=Copy(source);
            key.id=DirectorProject.Id();
            key.start=checked(start+ConvertFrame(source.start));
            key.fadeIn=ConvertFrame(source.fadeIn);
            key.hold=Math.Max(1,ConvertFrame(source.fadeIn+source.hold)-key.fadeIn);
            int end=ConvertFrame(source.fadeIn+source.hold+source.fadeOut);
            key.fadeOut=Math.Max(0,end-key.fadeIn-key.hold);
            foreach(var joint in key.joints)joint.delayFrames=ConvertFrame(joint.delayFrames);
            actor.poses.Add(key);
        }
    }
}

public sealed partial class DirectorApp
{
    internal void RecordBodyTake(CastActor actor,string name)
    {
        Edit("收藏身体表演",()=>{
            var take=BodyTake.Capture(actor,Project.fps,name);
            if(Project.bodyTakes==null)Project.bodyTakes=new List<BodyTake>();
            Project.bodyTakes.Add(take);
        });
    }
    internal void ApplyBodyTake(CastActor actor,BodyTake take)
    {
        var clips=Stage.ClipsFor(actor.asset);
        var missing=take.actions.Select(q=>q.clip).Distinct().Where(key=>MotionBvhMedia.IsReference(key)
            ?!Stage.CanUseBvh(actor.id,key,out _):!clips.Contains(key)).ToList();
        if(take.actions.Any(q=>!Stage.SupportsRegion(actor.id,q.Region)))missing.Add("对应身体部位的骨骼映射");
        var joints=Stage.PoseJointsForActor(actor.id);
        var unmapped=take.poses.SelectMany(q=>q.joints).Select(j=>j.joint).Distinct().Except(joints).ToArray();
        if(missing.Count>0 || unmapped.Length>0){
            Status="请先为演员补齐 "+string.Join("、",missing.Concat(unmapped));return;
        }
        Edit("放入身体表演 · "+take.name,()=>{
            if(actor.poses==null)actor.poses=new List<ActorPoseKey>();
            take.Place(actor,Frame,Project.fps);
            Project.duration=Math.Max(Project.duration,actor.actions.Select(x=>x.start+x.length+x.blend)
                .Concat(actor.poses.Select(x=>x.start+x.Length)).Max());
        });
    }

    internal void TransferBodyTake(BodyTake take,bool import)
    {
        if(picker.Open || Exporting || Tracing)return;
        var owner=Project;
        Run(()=>picker.Choose(import?"导入表演组合":"导出表演组合","导演表演组合","directoract",!import,
            WorkingDirectory(),import?"":"身体表演.directoract",path=>{
            if(Project!=owner)return;
            if(import)ImportBodyTake(path);else ExportBodyTake(take,path);
        }));
    }

    internal void ImportBodyTake(string path)
    {
        string file=ProjectPackage.Unpack(path,Application.temporaryCachePath,default);
        try{
            var doc=ProjectPackage.OpenLocal(file);
            if(doc.bodyTakes==null || doc.bodyTakes.Count!=1)throw new InvalidDataException("文件需要包含一个身体表演组合。");
            var loaded=doc.bodyTakes[0];
            if(loaded.fps<=0 || loaded.fps>120 || loaded.Duration<=0)throw new InvalidDataException("表演的帧率或时长无效。");
            loaded.id=DirectorProject.Id();
            Edit("导入表演 · "+loaded.name,()=>{
                if(Project.bodyTakes==null)Project.bodyTakes=new List<BodyTake>();
                Project.bodyTakes.Add(loaded);
                foreach(var motion in doc.importedMotions)
                    if(MotionBvhMedia.Settings(Project,motion.asset)==null)Project.importedMotions.Add(motion);
            });
        }finally{ProjectPackage.RemoveOwned(Path.GetDirectoryName(file));}
    }

    internal void ExportBodyTake(BodyTake take,string path)
    {
        var doc=new DirectorProject{fps=take.fps,title=take.name,duration=take.Duration};
        doc.bodyTakes.Add(take);
        var used=new HashSet<string>(take.actions.Select(q=>q.clip));
        doc.importedMotions.AddRange(Project.importedMotions.Where(m=>used.Contains(m.asset)));
        string folder=ProjectPackage.Stage(doc,ProjectPath);
        ProjectPackage.Pack(folder,path,default);
        Status="已导出表演组合与引用的动捕";
    }
}

public sealed partial class DirectorWorkbench
{
    bool bodyLibraryOpen;
    int selectedBodyTake;
    void BodyLibrary(DirectorDeskColumn c,CastActor actor)
    {
        if(B(c.Row(28),"可复用的身体表演",bodyLibraryOpen))bodyLibraryOpen=!bodyLibraryOpen;
        if(!bodyLibraryOpen)return;
        string label=actor.name+"的表演";
        Str(c,"takeName","新组合名称",label);
        if(B(c.Row(27),"收藏此演员的动作与姿势")){
            m_App.RecordBodyTake(actor,S("takeName",label));
            selectedBodyTake=Math.Max(0,(P.bodyTakes?.Count??0)-1);
        }
        if(B(c.Row(25),"导入表演组合"))m_App.TransferBodyTake(null,true);
        if(P.bodyTakes==null || P.bodyTakes.Count==0)return;
        selectedBodyTake=Mathf.Clamp(selectedBodyTake,0,P.bodyTakes.Count-1);
        foreach(var item in P.bodyTakes){
            if(B(c.Row(25),item.name,P.bodyTakes[selectedBodyTake]==item))selectedBodyTake=P.bodyTakes.IndexOf(item);
        }
        var take=P.bodyTakes[selectedBodyTake];
        Small(c,take.actions.Count+" 段动作 · "+take.poses.Count+" 组姿势 · "+((float)take.Duration/take.fps).ToString("0.##")+" 秒");
        if(B(c.Row(28),"从当前帧排给"+actor.name))m_App.ApplyBodyTake(actor,take);
        if(B(c.Row(25),"导出这段表演"))m_App.TransferBodyTake(take,false);
    }
}
