using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using UnityEngine;

public sealed partial class StagePlayback
{
    // 保留已求得的交锋结果，仅释放供下一次改位使用的几何。只编入优化版的验证副本。
    internal void ReleaseHandGeometryForProbe(){
        foreach(var actor in actors.Values){actor.combatSurface?.Dispose();actor.combatSurface=null;}
    }
}

public sealed class HandCachedScrubProbe:MonoBehaviour
{
    [Serializable] sealed class Row{public int round,frame;public string action,result;public double scrubMs,managedMiB;}
    [Serializable] sealed class Report{public List<Row> samples=new List<Row>();}
    IEnumerator Start(){
        yield return null;
        var app=GetComponent<DirectorApp>();var cue=app.Project.combatCues[0];
        var report=new Report();int round=0;
        foreach(bool retain in new[]{false,true,true,false,false,true,true,false}){
            app.Stage.InvalidateCombat();app.Seek(cue.impact);
            if(!retain)app.Stage.ReleaseHandGeometryForProbe();
            yield return null;
            long bytes=GC.GetTotalMemory(true);
            yield return null;
            for(int i=0;i<7;i++){
                var timer=Stopwatch.StartNew();for(int f=cue.start;f<=cue.recover;f++)app.Seek(f);timer.Stop();
                if(!app.Stage.TryGetCombat(cue.id,out var state)||state.kind!="Block"||state.impact!=9){
                    UnityEngine.Debug.LogError("复看未保留 F9 格挡");Application.Quit(1);yield break;
                }
                report.samples.Add(new Row{round=round,action=retain?"保留几何":"释放几何",result=state.kind,
                    frame=state.impact,scrubMs=timer.Elapsed.TotalMilliseconds,managedMiB=bytes/1048576d});
            }
            round++;yield return null;
        }
        File.WriteAllText(Environment.GetEnvironmentVariable("HAND_CONTACT_COST"),JsonUtility.ToJson(report,true));
        UnityEngine.Debug.Log("HAND_CONTACT_COST_DONE");Application.Quit(0);
    }
}
