using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using UnityEngine;

public sealed class CombatLibraryProbe : MonoBehaviour
{
    IEnumerator Start()
    {
        string output=Environment.GetEnvironmentVariable("DIRECTOR_COMBAT_LIBRARY");
        if(string.IsNullOrEmpty(output))yield break;
        yield return null;
        var app=GetComponent<DirectorApp>();
        var list=CombatMotionLibrary.Installed;
        ProjectMotion[] motions=null;
        app.PrepareCombatMoves(Array.ConvertAll(list,e=>e.motion),prepared=>motions=prepared);
        while(app.ImportingBvh)yield return null;
        try{
            if(motions==null)throw new Exception(app.Status);
            var log=new List<string>();var actors=app.Project.actors;
            if(actors.Count!=2 || list.Length<11)throw new Exception("试镜缺演员或片库来源");
            app.Edit("试镜准备",()=>app.Project.importedMotions.AddRange(motions));
            foreach(var actor in actors)foreach(var m in motions){
                var b=app.Stage.BindRehearsal(actor,m);
                if(!b.HasWalkingLegs||!b.available)throw new Exception(actor.name+" "+m.name+" "+b.summary);
                var source=MotionBvhMedia.Get(m.asset);int last=source.FrameCount-1;
                var cue=app.AddBvhRange(actor.id,m.asset,0,0,last);
                if(cue==null)throw new Exception(app.Status);
                float delta=0;Vector3 before=default;
                for(int i=0;i<11;i++){
                    app.Seek(Mathf.RoundToInt((cue.length-1)*i/10f));
                    if(!app.Stage.TryGetPoseJoint(actor.id,"RightHand",out var wrist,out _))throw new Exception("缺右腕");
                    if(i>0)delta=Mathf.Max(delta,Vector3.Distance(wrist,before));
                    before=wrist;
                }
                if(delta<.002f)throw new Exception(actor.name+" "+m.name+" 手腕全程位移低于 2 mm");
                log.Add(actor.name+" | "+m.name+" | "+source.FrameCount+" 帧 | 相邻采样最大腕位移 "+(delta*1000).ToString("F1")+" mm | "+b.summary);
                string role=list.First(entry=>entry.motion.asset==m.asset).role;
                if(role=="cast"||role=="dodge"||role=="hit"||role=="counter"){
                    var still=app.PhotographBody(actor.id,false,null,cue.length/2,18,5,1.12f);
                    File.WriteAllBytes(Path.Combine(output,actor.name+"-"+role+".png"),still.EncodeToPNG());
                    Destroy(still);
                }
                // 保留演员和映射实例，清掉刚完成的试镜片段。
                app.Edit("下一段",()=>actor.actions.Remove(cue));
            }
            File.WriteAllLines(Path.Combine(output,"双演员实测.txt"),log);
            Debug.Log("COMBAT_LIBRARY_PASS "+log.Count);Application.Quit(0);
        }catch(Exception e){Debug.LogException(e);Application.Quit(1);}
    }
}
