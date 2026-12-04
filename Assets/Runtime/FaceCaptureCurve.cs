using System;
using System.Collections.Generic;
using System.Linq;
using UnityEngine;

[Serializable] public sealed class FaceCaptureKey {public int frame;public float value;}
public sealed class FaceCaptureBinding {public string source,target;}
public sealed class FaceCaptureTarget {public string id,name,label;}

/* 一段只占据一个实际形态和闭区间；离开它后，演员重新由同帧原动作和手工表情驱动。 */
[Serializable]
public sealed class FaceCaptureSpan
{
    public string id,takeId,sourceFile,sourceHash,sourceColumn,timecode,endTimecode;
    public float sourceFps,gain=1;
    public bool sourceTimecode;
    public int start,end,sourceFirst,sourceLast;
    public List<FaceCaptureKey> keys=new List<FaceCaptureKey>();

    internal float RawSample(float frame)
    {
        if(keys==null||keys.Count==0)return 0;
        if(frame<=keys[0].frame)return keys[0].value;
        int last=keys.Count-1;if(frame>=keys[last].frame)return keys[last].value;
        int a=0,b=last;
        while(b-a>1){int mid=a+(b-a)/2;if(keys[mid].frame<=frame)a=mid;else b=mid;}
        return Mathf.Lerp(keys[a].value,keys[b].value,(frame-keys[a].frame)/(keys[b].frame-keys[a].frame));
    }
    public float Sample(float frame)=>Mathf.Clamp01(RawSample(frame)*gain);

    internal FaceCaptureSpan Slice(int first,int last,bool retainId)
    {
        var slice=(FaceCaptureSpan)MemberwiseClone();
        slice.start=first;slice.end=last;if(!retainId)slice.id=DirectorProject.Id();
        slice.keys=new List<FaceCaptureKey>{new FaceCaptureKey{frame=first,value=RawSample(first)}};
        foreach(var key in keys)if(key.frame>first && key.frame<last)slice.keys.Add(key);
        if(last>first)slice.keys.Add(new FaceCaptureKey{frame=last,value=RawSample(last)});
        return slice;
    }
}

[Serializable]
public sealed class FaceCaptureCurve
{
    public string target;
    public List<FaceCaptureSpan> spans=new List<FaceCaptureSpan>();
    public bool TryEvaluate(int frame,out float value)
    {
        foreach(var span in spans)
            if(frame>=span.start && frame<=span.end){value=span.Sample(frame);return true;}
        value=0;return false;
    }
    internal void Replace(FaceCaptureSpan next)
    {
        var retained=new List<FaceCaptureSpan>();
        foreach(var old in spans)
        {
            if(old.end<next.start||old.start>next.end){retained.Add(old);continue;}
            if(old.start<next.start)retained.Add(old.Slice(old.start,next.start-1,true));
            if(old.end>next.end)retained.Add(old.Slice(next.end+1,old.end,old.start>=next.start));
        }
        retained.Add(next);retained.Sort((a,b)=>a.start.CompareTo(b.start));spans=retained;
    }
}

public sealed partial class DirectorApp
{
    public bool ApplyFaceCapture(string actorId,FaceCaptureCsv csv,IList<FaceCaptureBinding> bindings,int sourceFirst,int sourceLast,int startFrame,int endFrame,out string issue)
    {
        issue="";
        if(Exporting||Tracing){issue="请等输出或校样结束后再写入。";return false;}
        var actor=Project.actors.Find(a=>a.id==actorId);
        if(actor==null||csv==null||bindings==null||bindings.Count==0){issue="请选择演员、CSV 和至少一个目标形态。";return false;}
        if(sourceFirst<0||sourceLast<sourceFirst||sourceLast>=csv.SampleCount||startFrame<0||endFrame<startFrame||startFrame>=86400)
        {issue="请检查源采样行与工程写入范围。";return false;}
        long stop=Math.Min((long)endFrame,(long)startFrame+csv.ProjectFrames(sourceFirst,sourceLast,Project.fps)-1);
        if(stop>=86400){issue="所选区间超过工程的 86400 帧，请缩短。";return false;}
        int last=(int)stop;
        string take=DirectorProject.Id();
        var planned=new Dictionary<string,FaceCaptureSpan>(StringComparer.Ordinal);
        foreach(var binding in bindings)
        {
            int source=Array.IndexOf(csv.Channels,binding?.source);
            string[] nodes=Stage.FaceCaptureAtomic(actorId,binding?.target);
            if(source<0||nodes.Length==0){issue="所选源列或演员形态已不存在，请重新映射。";return false;}
            foreach(string target in nodes)
            {
                if(planned.ContainsKey(target)){issue="两列同时写同一个演员形态，请只保留一种映射。";return false;}
                var span=new FaceCaptureSpan{id=DirectorProject.Id(),takeId=take,start=startFrame,end=last,sourceFile=csv.SourceName,sourceHash=csv.SourceHash,
                    sourceColumn=binding.source,sourceFps=(float)csv.SourceFps,sourceTimecode=csv.HasTimecodes,
                    sourceFirst=sourceFirst,sourceLast=sourceLast,timecode=csv.TimecodeAt(sourceFirst),endTimecode=csv.TimecodeAt(sourceLast)};
                double begin=csv.TimeAt(sourceFirst),finish=csv.TimeAt(sourceLast);
                for(int frame=startFrame;frame<=last;frame++)
                    span.keys.Add(new FaceCaptureKey{frame=frame,value=csv.Sample(source,Math.Min(finish,begin+(frame-startFrame)/(double)Project.fps))});
                planned.Add(target,span);
            }
        }
        try{FaceCaptureMedia.Accept(csv);}catch(Exception e){issue=e.Message;return false;}
        Edit("写入面捕 · "+planned.Count+" 个形态",()=>{
            Project.duration=Math.Max(Project.duration,last+1);
            if(actor.faceCurves==null)actor.faceCurves=new List<FaceCaptureCurve>();
            foreach(var item in planned)
            {
                var curve=actor.faceCurves.Find(c=>c.target==item.Key);
                if(curve==null){curve=new FaceCaptureCurve{target=item.Key};actor.faceCurves.Add(curve);}
                curve.Replace(item.Value);
            }
        });
        return true;
    }
}
