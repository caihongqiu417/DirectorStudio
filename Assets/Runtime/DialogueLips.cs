using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using UnityEngine;

[Serializable] public sealed class LipSegment
{
    public string id="",shape="D";
    // 音频开头为第零秒，移动对白、改变影片帧率时原录音时标保持不变。
    public float start,end,weight=1;
}
[Serializable] public sealed class DialogueLipTrack
{
    public string source="",audio="";
    public bool enabled=true;
    public List<LipSegment> segments=new List<LipSegment>();
}
internal static class DialogueLips
{
    internal static readonly string[] Shapes={"X","A","B","C","D","E","F","G","H"};
    static readonly string[] labels={"放松","双唇闭合","窄口／近齿","中开／展唇","大开口","半圆唇","噘唇","齿触下唇","舌尖抬起"};
    internal static string Label(string s){int i=Array.IndexOf(Shapes,s);return i<0?s:s+" · "+labels[i];}
    [Serializable] sealed class Timing {public Entry[] mouthCues;}
    [Serializable] sealed class Entry {public float start,end;public string value;}
    internal static DialogueLipTrack Parse(string json,string source,string audio)
    {
        if(json==null||json.Length>8*1024*1024)throw new InvalidDataException("口型时标文件过大。");
        var rows=JsonUtility.FromJson<Timing>(json)?.mouthCues;
        if(rows==null||rows.Length==0||rows.Length>100000)throw new InvalidDataException("请使用含 mouthCues 的 Rhubarb JSON 时标。");
        var track=new DialogueLipTrack{source=source,audio=audio};
        float previousEnd=0;
        foreach(var row in rows){
            if(row==null||Array.IndexOf(Shapes,row.value)<0||!float.IsFinite(row.start)||!float.IsFinite(row.end)||row.start<previousEnd-.00001f||row.end<=row.start)
                throw new InvalidDataException("口型时标有未知形状、重叠片段或无效的起止秒数。");
            track.segments.Add(new LipSegment{id=DirectorProject.Id(),shape=row.value,start=row.start,end=row.end,weight=1});previousEnd=row.end;
        }
        return track;
    }
    internal static void Validate(DialogueLipTrack track)
    {
        if(track==null)return;
        if(track.segments==null||track.segments.Count>100000)throw new InvalidDataException("工程中的口型轨道无效。");
        var ids=new HashSet<string>();float priorEnd=0;
        foreach(var s in track.segments){
            if(s==null||string.IsNullOrEmpty(s.id)||!ids.Add(s.id)||Array.IndexOf(Shapes,s.shape)<0||!float.IsFinite(s.start)||
                !float.IsFinite(s.end)||s.start<priorEnd-.00001f||s.end<=s.start||!float.IsFinite(s.weight)||s.weight<0||s.weight>1)
                throw new InvalidDataException("工程中的口型段有无效形状、时标或权重。");
            priorEnd=s.end;
        }
    }
    internal static LipSegment At(DialogueCue d,float seconds)
    {
        var keys=d?.lips?.segments;if(keys==null)return null;
        int first=0,last=keys.Count-1;
        while(first<=last){int i=first+(last-first)/2;var s=keys[i];if(seconds<s.start)last=i-1;else if(seconds>=s.end)first=i+1;else return s;}
        return null;
    }
    internal static void Change(DialogueLipTrack track,LipSegment segment,float start,float end,float weight)
    {
        if(!float.IsFinite(start)||!float.IsFinite(end)||start<0||start>=end||!float.IsFinite(weight)||weight<0||weight>1)
            throw new InvalidDataException("起点须早于终点，权重须在 0 到 1 之间。");
        if(track.segments.Any(s=>s!=segment&&s.start<end&&s.end>start))throw new InvalidDataException("该时段已有口型，请先缩短相邻段。");
        segment.start=start;segment.end=end;segment.weight=weight;
        if(!track.segments.Contains(segment))track.segments.Add(segment);
        track.segments.Sort((a,b)=>a.start.CompareTo(b.start));
    }
}
