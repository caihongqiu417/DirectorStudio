using System;
using System.Collections.Generic;
using System.IO;
using System.Threading;
using System.Threading.Tasks;
using UnityEngine;

public sealed partial class DirectorApp
{
    Task<MotionBvhMedia.Loaded[]> bvhRead;
    CancellationTokenSource bvhCancel;
    DirectorProject bvhOwner;
    Action<MotionBvhMedia.Loaded[]> bvhReady;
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
        ReadBvhFiles(new[]{file},"正在读取 BVH 动作　"+Path.GetFileName(file),files=>{
            var first=files[0];
            MotionBvhMedia.Accept(first);
            if(MotionBvhMedia.Settings(Project,first.key)==null)
                Edit("导入动作 "+first.name,()=>Project.importedMotions.Add(new ProjectMotion{asset=first.key,name=first.name}));
            else Status="已选中库内的相同动作　"+first.name;
            added?.Invoke(MotionBvhMedia.Settings(Project,first.key));
        });
    }

    internal void OpenLibraryMotion(LocomotionLibrary.Entry entry,Action<ProjectMotion> added)
    {
        var previous=MotionBvhMedia.Settings(Project,entry.asset);
        if(previous!=null){
            Edit("选用片库动捕",()=>LocomotionLibrary.Installed.Register(Project,entry,entry.asset));
            added(previous);return;
        }
        ReadLibraryMotions(new[]{entry},null,added);
    }

    internal void EnableTerrainMocap(CastActor actor)
    {
        var entries=LocomotionLibrary.Installed.motions;
        if(Array.TrueForAll(entries,e=>MotionBvhMedia.Settings(Project,e.asset)?.locomotion==e.locomotion)){
            Edit("启用地形动捕",()=>actor.motionMatching=true);return;
        }
        ReadLibraryMotions(entries,actor,null);
    }

    void ReadLibraryMotions(LocomotionLibrary.Entry[] entries,CastActor walker,Action<ProjectMotion> added)
    {
        string label=walker!=null?"启用地形动捕":"导入动作 "+entries[0].name;
        ReadBvhFiles(Array.ConvertAll(entries,e=>Path.Combine(LocomotionLibrary.Folder,e.file)),"正在读取片库动捕",files=>{
            if(walker!=null && !Project.actors.Contains(walker))return;
            for(int i=0;i<files.Length;i++){
                if(entries[i].asset!=files[i].key)throw new InvalidDataException("安装动作的校验值不匹配："+entries[i].name);
                MotionBvhMedia.Accept(files[i]);
            }
            Edit(label,()=>{
                for(int i=0;i<files.Length;i++)LocomotionLibrary.Installed.Register(Project,entries[i],files[i].key);
                if(walker!=null)walker.motionMatching=true;
            });
            added?.Invoke(MotionBvhMedia.Settings(Project,files[0].key));
        });
    }

    void ReadBvhFiles(string[] files,string label,Action<MotionBvhMedia.Loaded[]> ready)
    {
        if(ImportingBvh||Tracing||Exporting)return;
        bvhOwner=Project;bvhReady=ready;
        bvhCancel=new CancellationTokenSource();
        var token=bvhCancel.Token;
        bvhRead=Task.Run(()=>Array.ConvertAll(files,file=>MotionBvhMedia.Read(file,token)),token);
        Status=label;
    }
    void PollBvh()
    {
        if(bvhRead==null||!bvhRead.IsCompleted||Tracing||Exporting)return;
        var task=bvhRead;var owner=bvhOwner;var ready=bvhReady;
        bvhCancel.Dispose();bvhCancel=null;
        bvhRead=null;bvhOwner=null;bvhReady=null;
        if(owner!=Project){var ignored=task.Exception;return;}
        Run(()=>ready(task.GetAwaiter().GetResult()));
    }
    internal void CancelBvh()
    {
        if(bvhRead==null)return;
        var task=bvhRead;bvhRead=null;bvhOwner=null;bvhReady=null;
        // 已选另一份文件时，让上一份解码在帧块之间结束，结果也不进入持久缓存。
        bvhCancel.Cancel();bvhCancel.Dispose();bvhCancel=null;
        task.ContinueWith(t=>{var error=t.Exception;},TaskScheduler.Default);
        Status="已取消导入动作";
    }
    internal ActionCue AddBvhRange(string actorId,string key,int frame,int first,int last,bool travel=false)
    {
        if(Exporting||Tracing)return null;
        var actor=Project.actors.Find(a=>a.id==actorId);var item=MotionBvhMedia.Settings(Project,key);
        if(actor==null||item==null){Status="请先选择演员和动作素材。";return null;}
        if(!Stage.CanUseBvh(actorId,key,out var why)){Status=why;return null;}
        return PlaceMotionRange(actor,item,frame,first,last,0,travel);
    }

    internal ActionCue PlaceMotionRange(CastActor actor,ProjectMotion item,int frame,int first,int last,int blend,bool travel)
    {
        var clip=MotionBvhMedia.Get(item.asset);
        if(first<0||last<first||last>=clip.FrameCount){Status="动作的起止采样帧无效。";return null;}
        // BVH 的末帧是一次有效采样，时间线上保留能到达末采样的那一帧。
        long length=1+(long)Math.Ceiling(Math.Max(0,(last-first)*(double)clip.FrameTime*Project.fps-.0001));
        if(frame<0||frame+length>86400){Status="片段超出工程可编辑的 86400 帧，请缩短所选范围。";return null;}
        var cue=new ActionCue{clip=item.asset,start=frame,length=(int)length,sourceSeconds=first*clip.FrameTime,
            trimSourceEnd=true,sourceEndSeconds=last*clip.FrameTime,blend=Math.Min(blend,(int)length-1)};
        var binding=Stage.BindRehearsal(actor,item);
        if(!binding.available){Status=binding.summary;return null;}
        // 起点之后已经排过走位时继续用导演的轨道。这个入口用于追加一个动作。
        List<MoveKey> route=null;
        if(travel && binding.HasWalkingLegs && !actor.path.Exists(k=>k.frame>frame))
            route=MotionRoute(actor,cue,binding);
        Edit("排入 "+item.name,()=>{
            if(MotionBvhMedia.Settings(Project,item.asset)==null)Project.importedMotions.Add(item);
            actor.actions.Add(cue);Project.duration=Math.Max(Project.duration,frame+cue.length);
            if(route!=null)WriteMotionRoute(actor,cue,route);
        });
        if(travel && !binding.HasWalkingLegs)Status="已排入身体动作。要提取走位，请在动作库对应髋部、双侧大腿和脚踝。";
        return cue;
    }

    List<MoveKey> MotionRoute(CastActor actor,ActionCue cue,ActorMotionRetarget.Binding binding)
    {
        var travel=binding.CaptureTravel(cue,Project.fps,out cue.sourceYawDegrees);
        StagePlayback.Route(actor,cue.start,out var start,out float yaw);
        return PairedPerformance.Route(travel,start,yaw,cue.start);
    }

    static void WriteMotionRoute(CastActor actor,ActionCue cue,List<MoveKey> route)
    {
        // 已有起点可能用缓入曲线与上一段衔接，保留这一枚原键。
        if(actor.path.Exists(k=>k.frame==cue.start))route.RemoveAt(0);
        actor.path.RemoveAll(k=>k.frame>cue.start && k.frame<cue.start+cue.length);
        actor.path.AddRange(route);
        actor.path.Sort((a,b)=>a.frame.CompareTo(b.frame));
    }

    internal void AlignMotionHeading(CastActor actor,ActionCue cue)
    {
        if(!Stage.CanUseBvh(actor.id,cue.clip,out var why)){Status=why;return;}
        var binding=Stage.BindRehearsal(actor,MotionBvhMedia.Settings(Project,cue.clip));
        if(!binding.HasWalkingLegs){Status="请先在动捕库对应髋部和双腿。";return;}

        // 使用当前剪点与速度曲线的首个源采样。走位键仍由导演掌握。
        float time=(float)ActionTiming.Seconds(cue,0,Project.fps);
        if(cue.trimSourceEnd)time=Mathf.Min(cue.sourceEndSeconds,time);
        float yaw=binding.EntryHeading(time);
        Edit("按演员朝向对齐动作",()=>cue.sourceYawDegrees=yaw);
    }

    internal void FillCombatMotionRoute(CombatCue cue)
    {
        var actor=Project.actors.Find(a=>a.id==cue.attacker);
        if(actor==null || !MotionBvhMedia.IsReference(cue.sourceClip) ||
            (cue.attackTiming!=null && cue.attackTiming.enabled && cue.attackTiming.upperBodyOnly)){
            Status="请选择带全身出手动捕的交锋。";return;
        }
        if(!Stage.CanUseBvh(actor.id,cue.sourceClip,out var why)){Status=why;return;}
        var binding=Stage.BindRehearsal(actor,MotionBvhMedia.Settings(Project,cue.sourceClip));
        if(!binding.HasWalkingLegs){Status="请先在动作库对应髋部、双腿和脚踝。";return;}

        int begin=cue.start,end=cue.recover;
        if(cue.attackTiming==null || !cue.attackTiming.enabled)
            end=Math.Min(end,begin+Math.Max(1,Mathf.RoundToInt(binding.Duration*Project.fps))-1);
        int captureEnd=end;
        // 提前切断既有的缓入曲线会改变片段外的速度。跨界的曲线保留到它原来的端点。
        bool CrossesAuthoredCurve(int frame,out MoveKey left,out MoveKey right){
            left=null;right=null;
            foreach(var key in actor.path){
                if(key.frame<=frame && (left==null || key.frame>=left.frame))left=key;
                if(key.frame>=frame && (right==null || key.frame<right.frame))right=key;
            }
            if(right==null || right.frame==frame || (left!=null && left.frame==frame))return false;
            bool moving=right.position!=(left?.position??actor.position) ||
                Mathf.Abs(Mathf.DeltaAngle(right.yaw,left?.yaw??actor.yaw))>.0001f;
            return moving && (left==null || right.ease);
        }
        if(CrossesAuthoredCurve(begin,out _,out var incoming))begin=incoming.frame;
        if(CrossesAuthoredCurve(end,out var outgoing,out _))end=outgoing?.frame??-1;
        if(end<=begin){Status="整个选段已由跨界走位曲线控制，可在走位轨调整端点。";return;}

        var keyed=new HashSet<int>();
        var anchors=new SortedSet<int>{begin};
        bool laterKey=false;
        foreach(var key in actor.path){
            if(key.frame>end){laterKey=true;continue;}
            if(key.frame<begin)continue;
            keyed.Add(key.frame);anchors.Add(key.frame);
        }
        // 在原片独立挑选可拖的关键帧。再次按补点时，已经写出的路点不会再细分出一层新键。
        var travel=binding.CaptureCombatTravel(cue,Project.fps,captureEnd);
        var frames=new SortedSet<int>{begin,end};
        foreach(int sample in PairedPerformance.RouteSamples(travel)){
            int f=cue.start+sample;
            if(f>begin && f<end)frames.Add(f);
        }
        if(keyed.IsSupersetOf(frames)){Status="这段已有动捕走位路点。";return;}
        if(laterKey)anchors.Add(end);
        int contact=-1;
        if(cue.HandContact){
            int current=Frame;
            try{
                Seek(cue.impact);
                if(Stage.TryGetCombat(cue.id,out var hit) && hit.surface=="Actor" && (hit.kind=="Hit" || hit.kind=="Block"))
                    contact=hit.impact;
            }finally{if(Frame!=current)Seek(current);}
            if(contact>=begin && contact<=end){anchors.Add(contact);frames.Add(contact);}
        }

        // 路点的缓入同时控制高度和转向。保留整段手排的抬高/转身曲线，避免补水平移动时改变它的速度。
        var ordered=new List<MoveKey>(actor.path);
        ordered.Sort((a,b)=>a.frame.CompareTo(b.frame));
        for(int i=1;i<ordered.Count;i++){
            var a=ordered[i-1];var b=ordered[i];
            if(b.ease && (a.position.y!=b.position.y || Mathf.Abs(Mathf.DeltaAngle(a.yaw,b.yaw))>.0001f))
                frames.RemoveWhere(f=>f>a.frame && f<b.frame);
        }
        StagePlayback.Route(actor,cue.start,out _,out float entryYaw);
        var facing=Quaternion.Euler(0,entryYaw,0);
        var pins=new List<int>(anchors);
        var keys=new List<MoveKey>();
        int index=0;
        foreach(int f in frames){
            while(index+1<pins.Count && pins[index+1]<=f)index++;
            if(keyed.Contains(f))continue;
            int left=pins[index];
            var reference=travel[left-cue.start];
            // 两个固定路点之间只补源髋偏离直线的部分。末段自由时保留其完整位移。
            if(index+1<pins.Count){
                int right=pins[index+1];
                reference=Vector3.Lerp(reference,travel[right-cue.start],(f-left)/(float)(right-left));
            }
            StagePlayback.Route(actor,f,out var position,out var yaw);
            keys.Add(new MoveKey{frame=f,position=position+facing*(travel[f-cue.start]-reference),yaw=yaw});
        }
        if(keys.Count==0){Status="这段已有导演路点和缓入转身或高度曲线。";return;}
        string anchor=contact>=begin && contact<=end?"，参照第 "+contact+" 帧实触站位":"";
        Edit("已补 "+keys.Count+" 个走位点，至第 "+end+" 帧"+anchor,()=>{
            actor.path.AddRange(keys);actor.path.Sort((a,b)=>a.frame.CompareTo(b.frame));
        });
    }

    internal void RebuildMotionRoute(CastActor actor,ActionCue cue)
    {
        if(!Stage.CanUseBvh(actor.id,cue.clip,out var why)){Status=why;return;}
        var binding=Stage.BindRehearsal(actor,MotionBvhMedia.Settings(Project,cue.clip));
        if(!binding.HasWalkingLegs){Status="请先在动捕库对应髋部和双腿。";return;}
        Edit("用所选动作重排这段走位",()=>WriteMotionRoute(actor,cue,MotionRoute(actor,cue,binding)));
    }
}
