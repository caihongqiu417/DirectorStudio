using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using UnityEngine;

// 只随独立验证副本编译。项目效果仍由原 ActorView、DirectorApp.ApplyFaceCapture 和真实蒙皮求值。
public class FaceCaptureProbe : MonoBehaviour
{
    [Serializable] public class Job {public string csv,save,report;public int first,last,start,end;public Map[] mapping;public int[] frames;}
    [Serializable] public class Map {public string source,shape;}
    [Serializable] public class Sample {public int frame;public string order;public string[] names;public float[] weights;}
    [Serializable] public class Report
    {
        public string asset,source,sha,firstTimecode,lastTimecode,autoLeft,autoRight;
        public bool imported;
        public int rows,channels;
        public double sourceDuration;
        public string[] targetNames,targetIds;
        public Map[] mapping;
        public List<Sample> samples=new List<Sample>();
    }

    IEnumerator Start()
    {
        yield return null;
        try{Run();Application.Quit(0);}
        catch(Exception e){Debug.LogException(e);Application.Quit(1);}
    }

    void Run()
    {
        var job=JsonUtility.FromJson<Job>(File.ReadAllText(Environment.GetEnvironmentVariable("DIRECTOR_QA_FACE_JOB")));
        var app=GetComponent<DirectorApp>();
        var actor=app.Project.actors[0];
        var csv=FaceCaptureCsv.Read(job.csv,60);
        var targets=app.Stage.FaceCaptureTargets(actor.id);
        var report=new Report{asset=actor.asset,source=csv.SourceName,sha=csv.SourceHash,rows=csv.SampleCount,channels=csv.Channels.Length,
            firstTimecode=csv.TimecodeAt(0),lastTimecode=csv.TimecodeAt(csv.SampleCount-1),sourceDuration=csv.Duration,
            targetNames=targets.Select(t=>t.name).ToArray(),targetIds=targets.Select(t=>t.id).ToArray(),mapping=job.mapping,
            autoLeft=app.Stage.SuggestFaceTarget(actor.id,"EyeBlinkLeft"),autoRight=app.Stage.SuggestFaceTarget(actor.id,"EyeBlinkRight")};
        var used=new List<FaceCaptureBinding>();
        foreach(var map in job.mapping)
        {
            string target=app.Stage.SuggestFaceTarget(actor.id,map.source);
            if(map.shape!="auto"){
                var explicitTargets=targets.Where(t=>t.name==map.shape).ToArray();
                if(explicitTargets.Length==0)throw new Exception("缺少指定形态 "+map.shape);
                target=explicitTargets.OrderByDescending(t=>app.Stage.FaceCaptureAtomic(actor.id,t.id).Length).First().id;
            }
            if(string.IsNullOrEmpty(target))throw new Exception("缺少自动目标 "+map.source);
            used.Add(new FaceCaptureBinding{source=map.source,target=target});
        }
        report.imported=app.ApplyFaceCapture(actor.id,csv,used,job.first,job.last,job.start,job.end,out string issue);
        if(!report.imported)throw new Exception(issue);
        app.SavePath(job.save);
        if(!File.Exists(job.save))throw new IOException("另存失败 "+app.Status);
        void Measure(int frame,string order)
        {
            app.Seek(frame);
            var shapeNames=new List<string>();var values=new List<float>();
            foreach(var skin in FindObjectsByType<SkinnedMeshRenderer>(FindObjectsSortMode.None))
            {
                var mesh=skin.sharedMesh;if(!mesh)continue;
                for(int j=0;j<mesh.blendShapeCount;j++){
                    string name=mesh.GetBlendShapeName(j);
                    if(name!="Fcl_EYE_Close_L"&&name!="Fcl_EYE_Close_R"&&name!="Fcl_EYE_Close"&&name!="Fcl_MTH_A"&&name!="Fcl_BRW_Surprised")continue;
                    shapeNames.Add(name+"@"+skin.name);values.Add(skin.GetBlendShapeWeight(j)/100f);
                }
            }
            report.samples.Add(new Sample{frame=frame,order=order,names=shapeNames.ToArray(),weights=values.ToArray()});
        }
        foreach(int frame in job.frames)Measure(frame,"forward");
        foreach(int frame in job.frames.Reverse())Measure(frame,"backward");
        app.OpenPath(job.save);
        foreach(int frame in job.frames)Measure(frame,"reopen");
        File.WriteAllText(job.report,JsonUtility.ToJson(report,true));
    }
}
