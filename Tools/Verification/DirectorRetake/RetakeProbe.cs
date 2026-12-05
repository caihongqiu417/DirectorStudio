using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Threading;
using UnityEngine;
using Debug=UnityEngine.Debug;

public sealed class RetakeProbe : MonoBehaviour
{
    IEnumerator Start()
    {
        string endpoint=Environment.GetEnvironmentVariable("DIRECTOR_TEST_MODEL_ENDPOINT");
        if(string.IsNullOrEmpty(endpoint))yield break;
        yield return null;
        var app=GetComponent<DirectorApp>();string output=Environment.GetEnvironmentVariable("DIRECTOR_RETAKE_OUTPUT");
        var actor=app.Project.actors[0];var action=actor.actions[1];var log=new List<string>();
        foreach(var instruction in new[]{"把这次伸手的起点晚两帧，其他不动","把这次伸手放慢到原速的一半，起点不动"}){
            var scope=new DirectorRetake(app.Project,actor,action,null,null,Array.Empty<string>());
            var timer=Stopwatch.StartNew();
            var task=RetakeService.Ask(endpoint,"director-local","",scope,instruction,CancellationToken.None);
            while(!task.IsCompleted)yield return null;
            try{
                var changes=task.GetAwaiter().GetResult();
                if(changes.Count!=1)throw new Exception("期待一个字段，实际 "+changes.Count);
                var ch=changes[0];bool delay=instruction.Contains("两帧");
                if(ch.field.key!=(delay?"start":"speed")||ch.value!=(delay?action.start+2:action.speed*.5f))throw new Exception("修改不符 "+ch.field.key+" "+ch.value);
                string before=JsonUtility.ToJson(app.Project);
                var images=app.CompareRetake(scope,ch);
                for(int i=0;i<images.Count;i++){
                    File.WriteAllBytes(Path.Combine(output,ch.field.key+"-"+i+".png"),images[i].EncodeToPNG());
                    Destroy(images[i]);
                }
                if(JsonUtility.ToJson(app.Project)!=before)throw new Exception("渲染预览改动了工程");
                app.Edit("保留其他人工修改",()=>action.blend=action.blend==2?3:2);
                if(scope.Problem(app.Project,ch)!="")throw new Exception("修改无关字段不应冲突");
                app.AcceptRetake(scope,ch);
                if(ch.field.read()!=ch.value)throw new Exception("接受后数值不符");
                log.Add(instruction+" | "+ch.field.key+" "+ch.field.before+" → "+ch.value+" | "+timer.ElapsedMilliseconds+" ms");
                if(delay){
                    app.Undo();actor=app.Project.actors[0];action=actor.actions[1];
                    if(action.start!=ch.field.before)throw new Exception("撤销没有恢复起点");
                }
            }catch(Exception e){Debug.LogException(e);Application.Quit(1);yield break;}
        }
        var stale=new DirectorRetake(app.Project,actor,action,null,null,Array.Empty<string>());
        var speed=stale.fields.Find(v=>v.key=="speed");
        app.Edit("人工改速度",()=>action.speed=.7f);
        if(stale.Problem(app.Project,new DirectorRetake.Change{field=speed,value=.9f})==""){
            Debug.LogError("过期的字段可覆盖手工修改");Application.Quit(2);yield break;
        }
        string package=Path.Combine(output,"改演.directorpack");
        app.SavePackagePath(package);while(app.Packaging)yield return null;
        app.OpenPackagePath(package);while(app.Packaging)yield return null;
        if(Math.Abs(app.Project.actors[0].actions[1].speed-.7f)>.001f){Debug.LogError("重开后数值不符");Application.Quit(3);yield break;}
        log.Add("同字段冲突已阻止；作品包复开无需推理请求。");
        File.WriteAllLines(Path.Combine(output,"本地模型实测.txt"),log);
        Debug.Log("RETAKE_MODEL_PASS");Application.Quit(0);
    }
}
