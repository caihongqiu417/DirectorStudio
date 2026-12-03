using System;
using System.IO;
using System.Threading;
using System.Threading.Tasks;
using UnityEngine;

public sealed partial class DirectorApp
{
    Task<MotionBvhMedia.Loaded> bvhRead;
    CancellationTokenSource bvhCancel;
    DirectorProject bvhOwner;
    Action<ProjectMotion> bvhAdded;
    internal bool ImportingBvh=>bvhRead!=null;

    internal void PickBvh(Action<ProjectMotion> added)
    {
        if(picker.Open||ImportingBvh||Tracing||Exporting)return;
        var owner=Project;
        Run(()=>picker.Choose("导入动作捕捉文件","Biovision Hierarchy 动作","bvh",false,WorkingDirectory(),"",file=>{
            if(owner==Project)ImportBvhPath(file,added);
        }));
    }
    internal void ImportBvhPath(string file,Action<ProjectMotion> added=null)
    {
        if(ImportingBvh||Tracing||Exporting)return;
        bvhOwner=Project;bvhAdded=added;
        bvhCancel=new CancellationTokenSource();
        var token=bvhCancel.Token;
        bvhRead=Task.Run(()=>MotionBvhMedia.Read(file,token),token);
        Status="正在读取 BVH 动作　"+Path.GetFileName(file);
    }
    void PollBvh()
    {
        if(bvhRead==null||!bvhRead.IsCompleted||Tracing||Exporting)return;
        var task=bvhRead;var owner=bvhOwner;var added=bvhAdded;
        bvhCancel.Dispose();bvhCancel=null;
        bvhRead=null;bvhOwner=null;bvhAdded=null;
        if(owner!=Project){var ignored=task.Exception;return;}
        Run(()=>{
            var loaded=task.GetAwaiter().GetResult();
            MotionBvhMedia.Accept(loaded);
            var item=MotionBvhMedia.Settings(Project,loaded.key);
            if(item==null)
            {
                item=new ProjectMotion{asset=loaded.key,name=loaded.name};
                Edit("导入动作 "+item.name,()=>Project.importedMotions.Add(item));
            }
            else Status="已选中库内的相同动作　"+item.name;
            added?.Invoke(item);
        });
    }
    internal void CancelBvh()
    {
        if(bvhRead==null)return;
        var task=bvhRead;bvhRead=null;bvhOwner=null;bvhAdded=null;
        // 已选另一份文件时，让上一份解码在帧块之间结束，结果也不进入持久缓存。
        bvhCancel.Cancel();bvhCancel.Dispose();bvhCancel=null;
        task.ContinueWith(t=>{var error=t.Exception;},TaskScheduler.Default);
        Status="已取消导入动作";
    }
    internal ActionCue AddBvhRange(string actorId,string key,int frame,int first,int last)
    {
        if(Exporting||Tracing)return null;
        var actor=Project.actors.Find(a=>a.id==actorId);var item=MotionBvhMedia.Settings(Project,key);
        if(actor==null||item==null){Status="请先选择演员和动作素材。";return null;}
        if(!Stage.CanUseBvh(actorId,key,out var why)){Status=why;return null;}
        var clip=MotionBvhMedia.Get(key);
        if(first<0||last<first||last>=clip.FrameCount){Status="动作的起止采样帧无效。";return null;}
        // BVH 的末帧是一次有效采样，时间线上保留能到达末采样的那一帧。
        long length=1+(long)Math.Ceiling(Math.Max(0,(last-first)*(double)clip.FrameTime*Project.fps-.0001));
        if(frame<0||frame+length>86400){Status="片段超出工程可编辑的 86400 帧，请缩短所选范围。";return null;}
        var cue=new ActionCue{clip=key,start=frame,length=(int)length,sourceSeconds=first*clip.FrameTime,
            trimSourceEnd=true,sourceEndSeconds=last*clip.FrameTime,blend=0};
        Edit("添加外部动作 "+item.name,()=>{
            actor.actions.Add(cue);Project.duration=Math.Max(Project.duration,frame+cue.length);
        });
        return cue;
    }
}
