using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using UnityEngine;

// 本文件只编进临时测试程序集。两次从磁盘载入同一个工程，透过正常 Seek 读取骨骼和目标。
public sealed class GazeTrackProbe : MonoBehaviour
{
    [Serializable] sealed class Row
    {
        public int frame;
        public string order,actor;
        public GazeFrameSample gaze;
        public Vector3 propPoint;
    }
    [Serializable] sealed class Result {public List<Row> rows=new List<Row>();}
    IEnumerator Start()
    {
        yield return null;
        try {
            var app=GetComponent<DirectorApp>();
            var set=app.GetComponent<SetDesigner>();
            var result=new Result();
            string file=app.ProjectPath;
            void Capture(int f,string order){
                app.Seek(f);
                foreach(var actor in app.Project.actors){
                    if(!app.Stage.TryGetGazeSample(actor.id,out var gaze))throw new InvalidOperationException(actor.id);
                    var marker=app.Project.props[0];
                    result.rows.Add(new Row{frame=f,order=order,actor=actor.id,gaze=gaze,
                        propPoint=set.PropTransform(marker.id).TransformPoint(new Vector3(.12f,.04f,-.03f))});
                }
            }
            int count=app.Project.duration;
            for(int f=0;f<count;f++)Capture(f,"forward");
            for(int f=count-1;f>=0;f--)Capture(f,"reverse");
            app.OpenPath(file);
            for(int f=0;f<count;f++)Capture((f*17+13)%count,"reopen");
            File.WriteAllText(Environment.GetEnvironmentVariable("DIRECTOR_GAZE_QA"),JsonUtility.ToJson(result));
            Application.Quit(0);
        }catch(Exception ex){Debug.LogException(ex);Application.Quit(1);}
    }
}
