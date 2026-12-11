using System;
using System.Collections.Generic;
using UnityEngine;

public sealed partial class DirectorApp
{
    internal List<Texture2D> PhotographAngles(FilmShot source,CameraKey sample,Vector3[] positions)
    {
        var trial=source==null?new FilmShot{id=DirectorProject.Id(),start=Frame}:JsonUtility.FromJson<FilmShot>(JsonUtility.ToJson(source));
        var key=trial.keys.Find(k=>k.frame==Frame);
        if(key==null){key=JsonUtility.FromJson<CameraKey>(JsonUtility.ToJson(sample));key.frame=Frame;trial.keys.Add(key);}
        var preview=Project.PreviewWithCamera(source,trial);
        // 每个候选都走同帧的摄影机、对视、景深与画风流程。原作品只在导演采用后写入。
        return CaptureMonitors(positions.Length,384,320,i=>{key.position=positions[i];EvaluateScene(preview,Frame);});
    }
}

