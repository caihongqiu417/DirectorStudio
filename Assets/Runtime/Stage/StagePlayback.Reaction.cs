using System.Collections.Generic;
using System.Linq;
using UnityEngine;

public sealed partial class StagePlayback
{
    internal void UseReactionShot(FilmShot shot,int frame)
    {
        SampleCamera(shot,frame,currentCamera);
        var aim=currentCamera.aim;
        if(TryCameraTarget(shot.target,out var target))aim=target+currentCamera.targetOffset;
        SetCamera(currentCamera.position,aim,currentCamera.focal,currentCamera.focus,currentCamera.aperture,currentCamera.roll);
    }
}

public sealed partial class DirectorApp
{
    internal List<Texture2D> CaptureReactionPair(FilmShot top,FilmShot bottom,int[] frames)
    {
        return CaptureMonitors(2*frames.Length,544,448,index=>{
            int frame=frames[index%frames.Length];
            // 演员、道具和指向摄影机的视线都先按作品求值，换观察机位只影响这张照片。
            EvaluateScene(Project,frame);
            var monitor=index<frames.Length?top:bottom;
            if(monitor!=Project.ShotAt(frame))Stage.UseReactionShot(monitor,frame);
        });
    }
}

