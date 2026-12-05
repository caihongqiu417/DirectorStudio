using System;
using System.Collections;
using System.IO;
using System.Linq;
using UnityEngine;

public sealed class SceneBoardProbe : MonoBehaviour
{
    static void Check(bool ok,string tag){if(!ok)throw new Exception(tag);}

    IEnumerator Start()
    {
        yield return null;yield return null;
        var app=GetComponent<DirectorApp>();
        string folder=Environment.GetEnvironmentVariable("DIRECTOR_BOARD_QA");
        if(string.IsNullOrEmpty(folder))yield break;
        try{
            var p=app.Project;
            var first=p.actors[0];var second=p.actors[1];
            string original=JsonUtility.ToJson(p);
            var oldShots=p.shots.Select(s=>JsonUtility.ToJson(s)).ToArray();
            var oldBoards=p.boards.Select(b=>JsonUtility.ToJson(b)).ToArray();
            var oldLines=p.dialogue.Select(d=>JsonUtility.ToJson(d)).ToArray();
            var originalPoses=Enumerable.Range(0,p.duration).Select(frame=>{
                StagePlayback.Route(first,frame,out var pos,out _);return pos;}).ToArray();
            var images=app.ReadSceneBoardImages(Path.Combine(folder,"PNG"),true);
            Check(images.Length==2&&images[0].name.StartsWith("01"),"文件夹排序");
            var draft=new SceneBoardDraft{first=first.id,second=second.id,gap=6};
            var wide=draft.Add(p.boards[0],p.fps);
            wide.framing="pair";wide.title="双人镜";wide.script="甲：潮水要涨了。\n乙：我们现在走。";
            wide.board.feet[0].uv+=new Vector2(.02f,0);
            var close=draft.Add(images[1],p.fps);close.framing="second";close.title="乙的选择";close.script="乙：稍等一下。";
            var error=draft.Add(images[0],p.fps);error.script="丁：不存在。";
            Check(!app.PreviewBoardScene(draft).Ready,"无效说话者");
            draft.panels.Remove(error);
            var plan=app.PreviewBoardScene(draft);
            Check(plan.Ready,plan.issue);
            Check(JsonUtility.ToJson(p)==original,"预览改动工程");
            Check(plan.shots.Count==2&&plan.dialogue.Count==3&&plan.start==p.duration,"预排数量与切点");
            Check(plan.dialogue[0].listener==second.id&&plan.dialogue[1].listener==first.id&&plan.shots[1].target==second.id,"对手与机位绑定");
            var image=app.PreviewSceneBoardCamera(plan,1);
            Check(image!=null,"反打校样");
            File.WriteAllBytes(Path.Combine(folder,"反打.png"),image.EncodeToPNG());Destroy(image);
            close.title+="！";
            Check(!app.ApplyBoardScene(draft,plan)&&JsonUtility.ToJson(p)==original,"过时草案");
            plan=app.PreviewBoardScene(draft);
            Check(app.ApplyBoardScene(draft,plan),app.Status);
            foreach(var pickup in p.boards.Skip(2))Check(pickup.CanApply(p,out _)||pickup.feet.Count==0,"图板标定");
            for(int f=0;f<originalPoses.Length;f++){
                StagePlayback.Route(first,f,out var pos,out _);
                Check(Vector3.Distance(pos,originalPoses[f])<.00001f,"旧片走位改变 "+f);
            }
            Check(p.shots.Take(oldShots.Length).Select(s=>JsonUtility.ToJson(s)).SequenceEqual(oldShots),"旧镜头");
            Check(p.boards.Take(oldBoards.Length).Select(b=>JsonUtility.ToJson(b)).SequenceEqual(oldBoards),"旧分镜");
            Check(p.dialogue.Take(oldLines.Length).Select(d=>JsonUtility.ToJson(d)).SequenceEqual(oldLines),"旧对白");
            Check(Animatic.Panel(p,plan.start,out _)?.id==plan.boards[0].id,"动态分镜切换");
            string final=JsonUtility.ToJson(p);
            app.Undo();Check(JsonUtility.ToJson(app.Project)==original,"撤销");
            app.Redo();Check(JsonUtility.ToJson(app.Project)==final,"重做");
            string output=Path.Combine(folder,"重开","起场.director");Directory.CreateDirectory(Path.GetDirectoryName(output));
            app.SavePath(output);app.OpenPath(output);
            Check(JsonUtility.ToJson(app.Project)==final,"保存重开");
            Check(app.Project.boards.All(b=>File.Exists(LookReferences.Resolve(b.image,output))),"重开图片");
            app.NewProject();app.Seek(19);
            var silent=new SceneBoardDraft();silent.Add(images[0],app.Project.fps);
            var still=app.PreviewBoardScene(silent);
            Check(still.Ready&&still.start==19&&still.dialogue.Count==0&&app.ApplyBoardScene(silent,still),"空工程中的无对白空镜");
            File.WriteAllText(Path.Combine(folder,"PASS.txt"),"旧场 0–239 帧；新增 2 图、2 镜、3 句；原有逐帧走位、稳定演员绑定、实际反打、撤销、重做和重开通过。");
            Application.Quit(0);
        }catch(Exception e){Debug.LogException(e);Application.Quit(2);}
    }
}
