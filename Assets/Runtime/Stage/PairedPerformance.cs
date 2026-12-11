using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using UnityEngine;

/* 动作库中同时录下的两位表演者。入轨后，两条普通身体动作和各自的走位均可单独再编辑。 */
[Serializable]
internal sealed class PairedPerformance
{
    public string name;
    public ProjectMotion a,b;
    public int firstA,firstB;
    public float metersPerUnit;

    [Serializable] internal sealed class Library {public PairedPerformance[] takes;}
    static Library library;
    internal static PairedPerformance[] Installed=>(library??(library=JsonUtility.FromJson<Library>(
        File.ReadAllText(Path.Combine(Application.streamingAssetsPath,"Examples","Motions","paired.json"))))).takes;

    // 按作品帧比较拟合后的走位与实录。腰部横移出现超过 1 cm 的偏离时保留一个可拖的路点。
    internal static SortedSet<int> RouteSamples(Vector3[] travel)
    {
        var keep=new SortedSet<int>{0,travel.Length-1};
        var spans=new Stack<(int first,int last)>();spans.Push((0,travel.Length-1));
        while(spans.Count>0){
            var span=spans.Pop();int split=-1;float worst=.01f*.01f;
            for(int i=span.first+1;i<span.last;i++){
                float t=(i-span.first)/(float)(span.last-span.first);
                float error=(travel[i]-Vector3.Lerp(travel[span.first],travel[span.last],t)).sqrMagnitude;
                if(error>worst){worst=error;split=i;}
            }
            if(split>=0){
                keep.Add(split);spans.Push((span.first,split));spans.Push((split,span.last));
            }
        }
        return keep;
    }

    internal static List<MoveKey> Route(Vector3[] travel,Vector3 origin,float yaw,int start)
    {
        var rotation=Quaternion.Euler(0,yaw,0);
        return RouteSamples(travel).Select(i=>new MoveKey{frame=start+i,yaw=yaw,position=origin+rotation*travel[i]}).ToList();
    }
}

public sealed partial class DirectorApp
{
    internal void RehearsePair(CastActor a,CastActor b,PairedPerformance take,int frame,bool writeTravel,bool installed,bool matchSpacing=false)
    {
        if(a==null||b==null||a==b||take.a==null||take.b==null){Status="请选择两位演员和两条同步动捕。";return;}
        if(Exporting||Tracing||ImportingBvh)return;
        if(!installed){Run(()=>PlacePairedTakes(a,b,take,frame,writeTravel,matchSpacing));return;}

        string folder=Path.Combine(Application.streamingAssetsPath,"Examples");
        var entries=new[]{take.a,take.b};
        var paths=Array.ConvertAll(entries,m=>Path.Combine(folder,MotionBvhMedia.Relative(m.asset)));
        ReadBvhFiles(paths,"正在读取双人同期动捕",files=>{
            if(!Project.actors.Contains(a)||!Project.actors.Contains(b))return;
            for(int i=0;i<files.Length;i++){
                if(files[i].key!=entries[i].asset)throw new InvalidDataException("双人动捕与片库记录不符。");
                MotionBvhMedia.Accept(files[i]);
            }
            PlacePairedTakes(a,b,take,frame,writeTravel,matchSpacing);
        });
    }

    void PlacePairedTakes(CastActor a,CastActor b,PairedPerformance take,int frame,bool writeTravel,bool matchSpacing)
    {
        var entries=new[]{take.a,take.b};
        var actors=new[]{a,b};
        var clips=Array.ConvertAll(entries,m=>MotionBvhMedia.Get(m.asset));
        // 两台记录有不同采样率时共用同一秒数；任一记录结束时两条时间线同时收尾。
        if(take.firstA<0||take.firstA>=clips[0].FrameCount||take.firstB<0||take.firstB>=clips[1].FrameCount)
            throw new InvalidDataException("动作起始采样帧超出源文件范围。");
        float[] starts={take.firstA*clips[0].FrameTime,take.firstB*clips[1].FrameTime};
        float duration=Mathf.Min(clips[0].Duration-starts[0],clips[1].Duration-starts[1]);
        int fps=Project.fps,length=1+(int)Math.Ceiling(duration*fps-.0001);
        if(frame<0||frame+length>86400)throw new InvalidDataException("同期动捕超出作品的可编辑帧数。");
        var cues=new ActionCue[2];
        var routes=new List<MoveKey>[2];
        bool match=writeTravel&&matchSpacing&&take.metersPerUnit>0;
        Quaternion studioFromSource=Quaternion.identity;
        Vector3 sourceStart=default,studioStart=default;
        MoveKey previousPartner=null;
        for(int i=0;i<2;i++){
            var actor=actors[i];
            var motion=MotionBvhMedia.Settings(Project,entries[i].asset)??entries[i];
            var binding=Stage.BindRehearsal(actor,motion);
            if(!binding.HasWalkingLegs)throw new InvalidDataException(actor.name+" 的髋、膝、踝映射不全，请先在动作库检查对应。");
            if(writeTravel && actor.path.Any(k=>k.frame>frame && k.frame<frame+length))
                throw new InvalidDataException(actor.name+" 在这段已有走位。可选择保留导演走位，或移开已有路点。");
            var travel=binding.CaptureTravel(starts[i],writeTravel?length:1,fps,out float yawCorrection);
            cues[i]=new ActionCue{clip=motion.asset,start=frame,length=length,blend=0,sourceSeconds=starts[i],
                trimSourceEnd=true,sourceEndSeconds=starts[i]+duration,sourceYawDegrees=yawCorrection};
            if(writeTravel){
                StagePlayback.Route(actor,frame,out var position,out var yaw);
                if(match){
                    var sample=new Vector3[binding.SourceJointCount];
                    binding.MeasureGait(starts[i],sample,out _,out _,out _,out var facing);
                    if(i==0){
                        studioStart=position;sourceStart=sample[0];
                        studioFromSource=Quaternion.Euler(0,yaw,0)*Quaternion.Inverse(facing);
                    }else{
                        // 两份录制共用同一原点。使用本方演员作锚，保留同场对手原有的相对站位与朝向。
                        var offset=studioFromSource*Vector3.ProjectOnPlane(sample[0]-sourceStart,Vector3.up)*take.metersPerUnit;
                        position=new Vector3(studioStart.x+offset.x,position.y,studioStart.z+offset.z);
                        var forward=studioFromSource*facing*Vector3.forward;
                        yaw=Mathf.Atan2(forward.x,forward.z)*Mathf.Rad2Deg;
                        if(frame>0&&!actor.path.Any(k=>k.frame==frame-1)){
                            StagePlayback.Route(actor,frame-1,out var oldPosition,out var oldYaw);
                            previousPartner=new MoveKey{frame=frame-1,position=oldPosition,yaw=oldYaw};
                        }
                    }
                }
                routes[i]=PairedPerformance.Route(travel,position,yaw,frame);
            }
        }
        Edit("双人同期动捕 · "+take.name,()=>{
            for(int i=0;i<2;i++){
                var actor=actors[i];
                if(MotionBvhMedia.Settings(Project,entries[i].asset)==null)
                    Project.importedMotions.Add(JsonUtility.FromJson<ProjectMotion>(JsonUtility.ToJson(entries[i])));
                actor.actions.Add(cues[i]);
                if(routes[i]!=null){
                    if(match&&i==1){
                        actor.path.RemoveAll(k=>k.frame==frame);
                        if(previousPartner!=null)actor.path.Add(previousPartner);
                    }else if(actor.path.Any(k=>k.frame==frame))routes[i].RemoveAt(0);
                    actor.path.AddRange(routes[i]);actor.path.Sort((x,y)=>x.frame.CompareTo(y.frame));
                }
            }
            Project.duration=Math.Max(Project.duration,frame+length);
        });
    }
}

