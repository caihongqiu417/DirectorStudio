using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Threading;
using UnityEngine;
using Debug=UnityEngine.Debug;

public sealed class SceneBoardVisionProbe : MonoBehaviour
{
    static readonly string[] ids={"86603a3dd1974dcb930a2d828c9cd008","8c2c7c2fe8794b2e89c85ac03961bd3a"};
    static readonly string[] words={"红伞留下。","蓝伞带走。","潮水到了。","我准备好了。"};
    static void Check(bool valid,string why){if(!valid)throw new Exception(why);}

    IEnumerator Start()
    {
        string endpoint=Environment.GetEnvironmentVariable("DIRECTOR_SCENE_MODEL");
        if(string.IsNullOrEmpty(endpoint))yield break;
        yield return null;
        var app=GetComponent<DirectorApp>();string output=Environment.GetEnvironmentVariable("DIRECTOR_SCENE_RESULT");
        string log=Path.Combine(output,"review.txt");File.WriteAllText(log,"");
        SceneBoardDraft draft=null;SceneBoardVision service=null;
        for(int pass=0;pass<4;pass++){
            var order=new[]{new[]{0,1},new[]{1,0},new[]{2,3},new[]{4,5}}[pass];
            draft=new SceneBoardDraft{first=app.Project.actors[0].id,second=app.Project.actors[1].id,rate=6};
            for(int i=0;i<2;i++){
                string key=BoardMedia.Import(Path.Combine(output,"source"+order[i]+".png"),out var w,out var h);
                var board=new ConceptBoard{image=key,imageWidth=w,imageHeight=h,name="未命名"};
                board.Capture(app.Stage.FilmCamera,app.Project.canvasWidth,app.Project.canvasHeight);
                if(pass==3&&i==0)board.feet.Add(new BoardFoot{actor=draft.first,actorName=app.Project.actors[0].name,uv=new Vector2(.73f,.96f)});
                var panel=draft.Add(board,app.Project.fps);panel.id=ids[i];
            }
            string brief=pass<2?"每镜只有一把雨伞。红伞图里甲说「红伞留下。」；蓝伞图里乙说「蓝伞带走。」均保留图中构图。":
                "一个海港的告别。戴帽子有胡须的男性是甲，在他的镜头里说「潮水到了。」短红发的女性是乙，在她的镜头里说「我准备好了。」各镜只说本人的一句原话。";
            service=new SceneBoardVision(app.Project,app.ProjectPath,draft,brief);
            var before=JsonUtility.ToJson(app.Project);var draftBefore=JsonUtility.ToJson(draft);
            var timer=Stopwatch.StartNew();
            var task=service.Ask(endpoint,"director-local","",CancellationToken.None);
            while(!task.IsCompleted)yield return null;
            try{
                var rows=task.GetAwaiter().GetResult();
                File.AppendAllText(log,"\n试验 "+pass+"，"+timer.ElapsedMilliseconds+" ms\n");
                Check(before==JsonUtility.ToJson(app.Project)&&draftBefore==JsonUtility.ToJson(draft),"等待或收到模型回复时修改了草案/工程");
                for(int i=0;i<2;i++){
                    var row=rows.Single(r=>r.id==ids[i]);
                    File.AppendAllText(log,row.id+" | "+row.evidence+" | "+row.title+" | "+row.script+" | "+row.framing+" | "+row.frames+" f | feet="+row.feet.Count+"\n");
                    if(pass<3)Check(row.feet.Count==0,"无可见双脚的图被写入了脚点");
                    foreach(var foot in row.feet)File.AppendAllText(log,"  候选脚点 "+foot.actor+" "+foot.uv.ToString("F3")+"\n");
                    string expect=(order[i]%2==0?"甲：":"乙：")+words[pass==3?i+2:order[i]];
                    Check(row.script.TrimEnd('。')==expect.TrimEnd('。'),"分镜台词与实际图像的条件不符："+row.script+" / "+expect);
                    if(pass==0&&i==0){
                        var current=draft.panels[0];current.title="导演手改";
                        Check(!service.Adopt(draft,row)&&current.title=="导演手改","异步旧回复覆盖手改");
                        current.title="未命名";
                    }
                    if(pass==3&&i==0)row.useFeet=true;
                    Check(service.Adopt(draft,row)&&!service.Adopt(draft,row),"建议未采用或重复采用");
                    if(pass==3&&i==1)Check(draft.panels[i].board.feet.Count==0,"未勾选的推断脚点意外改变了演员站位");
                }
                if(pass==3)Check(draft.panels[0].board.feet.Single(f=>f.actor==draft.first).uv==new Vector2(.73f,.96f),"覆盖了导演原有脚点");
                Check(before==JsonUtility.ToJson(app.Project),"填入草案修改了时间线");
                var plan=app.PreviewBoardScene(draft);
                Check(plan.Ready&&plan.shots.Count==2&&plan.dialogue.Count==2&&JsonUtility.ToJson(app.Project)==before,"预排错误 "+plan.issue);
                Check(plan.dialogue[0].actor==app.Project.actors[order[0]%2].id,"预排说话人编号错误");
                if(pass==2){
                    int old=app.Project.boards.Count;
                    Check(app.ApplyBoardScene(draft,plan)&&app.Project.boards.Count==old+2,"确认未写入");
                    var board=app.Project.boards.Last();string key=board.image,track=board.shot;
                    string save=Path.Combine(output,"试镜.director");app.SavePath(save);app.OpenPath(save);
                    Check(app.Project.boards.Last().image==key && app.Project.shots.Last().id==track,"工程重开后素材或镜头变动");
                    Check(app.Project.dialogue.Last().actor==draft.second,"重开后发声演员错误");
                }
            }catch(Exception e){Debug.LogException(e);Application.Quit(1);yield break;}
        }

        var offline=service.Ask("http://127.0.0.1:1/v1/chat/completions","director-local","",CancellationToken.None);
        while(!offline.IsCompleted)yield return null;
        try{
            Check(offline.IsFaulted,"关闭服务后应提示连接失败");GC.KeepAlive(offline.Exception);
            draft.panels[0].title="离线手改";var manual=app.PreviewBoardScene(draft);
            Check(manual.Ready&&manual.shots[0].name=="离线手改","离线预排不可用");
            File.AppendAllText(log,"\n等待和逐镜采纳时工程不变；异步手改不会被覆盖；确认后保存重开仍有两镜、原图与发声演员绑定；失联后可手动改名和预排。\n");
        }catch(Exception e){Debug.LogException(e);Application.Quit(2);yield break;}
        Debug.Log("SCENE_MODEL_PASS");Application.Quit(0);
    }
}
