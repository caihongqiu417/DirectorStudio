using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using UnityEngine;

// 仅临时 QA 程序加载此探针。交付程序的电影由未插入探针的 EXE 独立输出。
public sealed class EyelineProbe : MonoBehaviour
{
    [Serializable] sealed class Tip
    {
        public bool found;
        public float weight,error;
        public Vector3 target,tip;
    }
    [Serializable] sealed class Row
    {
        public int frame;
        public string order,shot,owner;
        public float contactError;
        public bool reachable;
        public Vector3 compass,giverPalm,receiverPalm,compassViewport;
        public GazeFrameSample receiver,giver;
        public List<Tip> tips=new List<Tip>();
    }
    [Serializable] sealed class Report
    {
        public List<Row> samples=new List<Row>();
        public float leftEyeReturnAngle,headReturnAngle,forwardReverseEyeError,forwardReverseCompassError;
        public string failure;
    }
    DirectorApp app;
    readonly Report report=new Report();

    Row Sample(int frame,string order)
    {
        app.Seek(frame);
        var stage=app.Stage;
        var prop=app.GetComponent<SetDesigner>().PropTransform("compass");
        var row=new Row{frame=frame,order=order,shot=app.Project.ShotAt(frame).id,compass=prop.position,
                        compassViewport=stage.FilmCamera.WorldToViewportPoint(prop.position)};
        stage.TryGetGazeSample("giver",out row.giver);
        stage.TryGetGazeSample("receiver",out row.receiver);
        stage.TryGetHandPoint("giver","Right",out row.giverPalm);
        stage.TryGetHandPoint("receiver","Left",out row.receiverPalm);
        if(stage.TryGetContact("pass",out var contact)){
            row.owner=contact.owner;row.contactError=contact.error;row.reachable=contact.reachable;
        }
        for(int digit=0;digit<4;digit++){
            stage.TryFingerContact("pass",digit<2,digit%2,out var tip);
            row.tips.Add(new Tip{found=tip.found,weight=tip.weight,error=tip.error,target=tip.target,tip=tip.tip});
        }
        report.samples.Add(row);return row;
    }

    IEnumerator Start()
    {
        yield return null;
        string resultFile=Environment.GetEnvironmentVariable("DIRECTOR_EYELINE_PROBE");
        if(string.IsNullOrEmpty(resultFile))yield break;
        app=GetComponent<DirectorApp>();
        try{
            for(int f=0;f<app.Project.duration;f++)Sample(f,"forward");
            var at63=report.samples[63];
            var down=report.samples[99].receiver;
            var up=report.samples[124].receiver;
            report.leftEyeReturnAngle=Vector3.Angle(down.leftEyeForward,up.leftEyeForward);
            report.headReturnAngle=Vector3.Angle(down.headForward,up.headForward);
            var reverse=Sample(63,"reverse");
            report.forwardReverseEyeError=Vector3.Angle(at63.receiver.leftEyeForward,reverse.receiver.leftEyeForward);
            report.forwardReverseCompassError=Vector3.Distance(at63.compass,reverse.compass);
            var gaze=app.Project.actors.Find(a=>a.id=="receiver").gaze;
            var chosen=gaze.Find(c=>c.target=="compass");
            chosen.localPoint+=Vector3.up*.20f;
            Sample(63,"local target raised 20 cm");
            chosen.localPoint-=Vector3.up*.20f;
            var pass=app.Project.handoffs.Find(q=>q.id=="pass");
            pass.worldPoint+=Vector3.up*2f;
            Sample(63,"unreachable transfer");
        }catch(Exception e){report.failure=e.ToString();}
        File.WriteAllText(resultFile,JsonUtility.ToJson(report,true));
        Application.Quit(report.failure==null?0:2);
    }
}
