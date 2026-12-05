using System;
using System.Collections;
using System.IO;
using System.Linq;
using System.Threading;
using UnityEngine;

// 通过正式模型协议发出改演请求，缓存完整建议，再采用其中一项。
public sealed class PartnerRetakeProbe : MonoBehaviour
{
    IEnumerator Start()
    {
        yield return null;
        var app=GetComponent<DirectorApp>();var p=app.Project;var cue=p.contacts[0];
        var actor=p.actors.Find(a=>a.id==cue.actor);
        cue.partnerLoad=.65f;cue.loadDelay=0;cue.partnerGrip=cue.targetGrip=0;
        var scope=new DirectorRetake(p,actor,null,null,null,Array.Empty<string>(),cue);
        var request="保持原来的握力、身体推拉幅度和伸手时机。接触开始后第 12 帧才开始发力。";
        var task=RetakeService.Ask(Environment.GetEnvironmentVariable("DIRECTOR_RETAKE_ENDPOINT"),
            "director-local","",scope,request,CancellationToken.None);
        while(!task.IsCompleted)yield return null;
        DirectorRetake.Change change;
        string before=JsonUtility.ToJson(p);
        int first,last;
        try{
            change=task.GetAwaiter().GetResult().Single();
            if(change.field.key!="loadDelay" || change.value!=12 || scope.Problem(p,change)!="")throw new Exception("模型建议不符合导演指定的单一字段。");
            scope.PerformanceRange(change,out first,out last);
            app.BeginClipReview();app.SetReviewRange(first,last);
            app.CacheClipReview(scope.PreviewCopy(change));
        }catch(Exception e){Debug.LogException(e);Application.Quit(1);yield break;}
        while(app.PlayblastBusy)yield return null;
        try{
            if(!app.WatchingPlayblast || !app.ReviewingSuggestion || app.CachedFrames!=last-first+1 ||
               !app.Playing || app.ReviewHalf || JsonUtility.ToJson(p)!=before)throw new Exception("原速建议或源工程状态不符。");
            int count=app.CachedFrames;
            string folder=Environment.GetEnvironmentVariable("DIRECTOR_RETAKE_OUT");
            app.Seek(cue.start+4);
            File.WriteAllBytes(Path.Combine(folder,"cache-first.jpg"),app.PlayblastImage.EncodeToJPG());
            app.Seek(cue.start+25);
            File.WriteAllBytes(Path.Combine(folder,"cache-later.jpg"),app.PlayblastImage.EncodeToJPG());
            app.SwitchPlayblast(false);app.EndClipReview();
            if(JsonUtility.ToJson(p)!=before)throw new Exception("退出建议改变原工程。");
            cue.targetGrip=.23f;
            app.AcceptRetake(scope,change);
            if(cue.targetGrip!=.23f||cue.loadDelay!=12)throw new Exception("局部采用没有保留独立握力。");
            app.Undo();var restored=app.Project.contacts[0];
            if(restored.loadDelay!=0||restored.targetGrip!=.23f||scope.Current(app.Project))throw new Exception("撤销或工程快照绑定错误。");
            var check=new DirectorRetake(app.Project,app.Project.actors.Find(a=>a.id==restored.actor),
                null,null,null,Array.Empty<string>(),restored);
            restored.targetHand=restored.targetHand=="Left"?"Right":"Left";
            if(check.Current(app.Project))throw new Exception("人工换手后仍允许采用旧建议。");
            File.WriteAllText(Path.Combine(folder,"ai.txt"),request+"\nloadDelay = 0 → 12\n作品 "+first+"–"+last+
                " 帧，共 "+count+" 帧缓存，原速播放；保存前源工程相同，部分采用、独立握力、撤销与人工换手复核通过。");
            Application.Quit(0);
        }catch(Exception e){Debug.LogException(e);Application.Quit(1);}
    }
}
