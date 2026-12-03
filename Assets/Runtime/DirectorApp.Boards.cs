using System;
using System.IO;
using UnityEngine;

public sealed partial class DirectorApp
{
    internal void PickBoard(Action<string> selected)
    {
        if(picker.Open||Exporting)return;
        Run(()=>picker.Choose("导入概念图或分镜图","PNG 图像","png",false,WorkingDirectory(),"",file=>selected(ImportBoard(file).id)));
    }
    internal ConceptBoard ImportBoard(string file)
    {
        string key=BoardMedia.Import(file,out int width,out int height);
        var board=new ConceptBoard{id=DirectorProject.Id(),name=Path.GetFileNameWithoutExtension(file),image=key,imageWidth=width,imageHeight=height};
        StopPlayback();
        Edit("导入分镜图",()=>{BindBoardCamera(board);Project.boards.Add(board);});
        return board;
    }
    internal void RebindBoard(ConceptBoard board)
    {
        StopPlayback();Edit("用当前镜头和帧重新标定分镜图",()=>BindBoardCamera(board));
    }
    void BindBoardCamera(ConceptBoard board)
    {
        var cam=Stage.FilmCamera;
        var shot=Project.ShotAt(Frame);
        if(shot==null){
            // 将排练机位存成稳定镜头，之后打开工程仍可找到当时使用的机位。
            var t=cam.transform;float distance=Mathf.Max(.1f,cam.focusDistance);
            var up=Mathf.Abs(Vector3.Dot(t.forward,Vector3.up))>.999f?Vector3.forward:Vector3.up;
            float roll=Vector3.SignedAngle(Quaternion.LookRotation(t.forward,up)*Vector3.up,t.up,t.forward);
            shot=new FilmShot{id=DirectorProject.Id(),name="分镜机位 "+(Project.shots.Count+1),start=Frame};
            shot.keys.Add(new CameraKey{frame=Frame,position=t.position,aim=t.position+t.forward*distance,
                focus=distance,focal=cam.focalLength,aperture=cam.aperture,roll=roll});
            Project.shots.Add(shot);Project.shots.Sort((a,b)=>a.start.CompareTo(b.start));
        }
        board.shot=shot.id;board.frame=Frame;board.Capture(cam,Project.canvasWidth,Project.canvasHeight);
    }
    internal void SetBoardFoot(ConceptBoard board,CastActor actor,Vector2 uv)
    {
        Edit("在分镜图标记"+actor.name+"的脚点",()=>{
            var foot=board.feet.Find(f=>f.actor==actor.id);
            if(foot==null){foot=new BoardFoot{actor=actor.id};board.feet.Add(foot);}
            foot.actorName=actor.name;foot.uv=uv;
        });
    }
    internal void ApplyBoard(ConceptBoard board)
    {
        if(!board.CanApply(Project,out var reason)){Status=reason;return;}
        Edit("应用分镜图的 "+board.feet.Count+" 个走位",()=>board.WriteKeys(Project));Seek(board.frame);
    }
}
