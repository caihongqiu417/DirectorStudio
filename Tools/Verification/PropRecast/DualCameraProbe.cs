using System;
using System.Collections;
using System.IO;
using UnityEngine;

// 复拍时每个作品帧只求一次角色和手指，两机位共用这次求出的可见网格。
public sealed partial class DirectorApp
{
    internal void RecordRecastPair(string folder,string name)
    {
        OpenPath(Path.Combine(folder,name+".director"));
        if(Project.handoffs.Count!=1)throw new IOException(Status);
        var cam=Stage.FilmCamera;
        var key=Project.shots[0].keys[0];
        using(var front=new FilmExport(Path.Combine(folder,name+"-全身.mp4"),768,432,Project.fps))
        using(var reverse=new FilmExport(Path.Combine(folder,name+"-反打.mp4"),768,432,Project.fps)){
            for(int f=0;f<Project.duration;f++){
                Seek(f);
                cam.transform.SetPositionAndRotation(key.position,Quaternion.LookRotation(key.aim-key.position));
                cam.focalLength=key.focal;cam.focusDistance=key.focus;
                front.Write(cam,Project,ProjectPath,audioPlayer);
                var position=new Vector3(-.18f,1.28f,-1.72f);
                cam.transform.SetPositionAndRotation(position,Quaternion.LookRotation(new Vector3(0,1.04f,0)-position));
                cam.focalLength=38;cam.focusDistance=1.72f;
                reverse.Write(cam,Project,ProjectPath,audioPlayer);
                if(f%12==0)Debug.Log("PROP_CAMERA "+name+" "+f);
            }
            front.Finish(Project);reverse.Finish(Project);
        }
    }
}

public sealed class DualCameraProbe:MonoBehaviour
{
    IEnumerator Start()
    {
        yield return null;
        try{
            var app=GetComponent<DirectorApp>();
            string folder=Environment.GetEnvironmentVariable("PROP_CAMERA_OUTPUT");
            app.RecordRecastPair(folder,"罗盘");
            app.RecordRecastPair(folder,"青釉杯");
            Application.Quit(0);
        }catch(Exception e){Debug.LogException(e);Application.Quit(1);}
    }
}
