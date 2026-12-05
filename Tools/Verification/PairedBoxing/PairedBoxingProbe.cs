using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using UnityEngine;

// 私有 Player 走工作台排练、保存、打包和打开的同一入口。每一帧读取两名演员的真实世界骨骼。
public sealed class PairedBoxingProbe : MonoBehaviour
{
    [Serializable] sealed class Sample
    {
        public int frame;
        public Vector3 rootA,rootB;
        public Vector3[] a,b;
    }
    [Serializable] sealed class Readings
    {
        public int fps,length;
        public string bindingA,bindingB;
        public float rewindMM,reopenedMM;
        public List<Sample> frames=new List<Sample>();
    }
    static readonly string[] Bones={"Pelvis","Chest","Head","LeftHand","RightHand","LeftFoot","RightFoot"};
    DirectorApp app;
    string folder;
    Readings result=new Readings();

    Vector3[] Read(CastActor actor)
    {
        return Array.ConvertAll(Bones,joint=>{
            if(!app.Stage.TryGetPoseJoint(actor.id,joint,out var p,out _))throw new Exception("缺少骨骼 "+joint);
            return p;
        });
    }

    void CheckReplay(int frame,bool reopened)
    {
        app.Seek(frame);
        var sample=result.frames[frame];
        for(int i=0;i<2;i++){
            var actual=Read(app.Project.actors[i]);var expected=i==0?sample.a:sample.b;
            for(int j=0;j<actual.Length;j++){
                float distance=1000*Vector3.Distance(actual[j],expected[j]);
                if(reopened)result.reopenedMM=Mathf.Max(result.reopenedMM,distance);
                else result.rewindMM=Mathf.Max(result.rewindMM,distance);
            }
        }
    }

    IEnumerator Start()
    {
        yield return null;
        app=GetComponent<DirectorApp>();folder=Environment.GetEnvironmentVariable("PAIRED_BOXING_OUT");
        IEnumerator run=Rehearse();
        while(true){
            bool more;
            try{more=run.MoveNext();}
            catch(Exception e){Debug.LogException(e);Application.Quit(2);yield break;}
            if(!more)break;
            yield return run.Current;
        }
        Application.Quit(0);
    }

    IEnumerator Rehearse()
    {
        var a=app.Project.actors[0];var b=app.Project.actors[1];
        var take=JsonUtility.FromJson<PairedPerformance>(File.ReadAllText(Path.Combine(folder,"take.json")));
        app.RehearsePair(a,b,take,0,true,false,true);
        if(a.actions.Count!=1||b.actions.Count!=1||a.path.Count<2||b.path.Count<2)throw new Exception(app.Status);
        if(a.actions[0].length!=b.actions[0].length)throw new Exception("两轨时长不一致");
        result.bindingA=app.Stage.BindRehearsal(a,take.a).summary;
        result.bindingB=app.Stage.BindRehearsal(b,take.b).summary;
        result.length=a.actions[0].length;result.fps=app.Project.fps;
        if(app.Project.duration!=result.length)throw new Exception("工程帧数与录制窗口不一致");
        string saved=Path.Combine(folder,"进退对练.director");
        app.SavePath(saved);
        if(app.ProjectPath!=saved)throw new IOException(app.Status);
        for(int f=0;f<result.length;f++){
            app.Seek(f);
            StagePlayback.Route(a,f,out var ra,out _);StagePlayback.Route(b,f,out var rb,out _);
            result.frames.Add(new Sample{frame=f,rootA=ra,rootB=rb,a=Read(a),b=Read(b)});
        }
        for(int f=result.length-1;f>=0;f--)CheckReplay(f,false);
        string package=Path.Combine(folder,"同期拳击·进退对练.directorpack");
        app.SavePackagePath(package);while(app.Packaging)yield return null;
        if(!File.Exists(package))throw new IOException(app.Status);
        app.OpenPackagePath(package);while(app.Packaging)yield return null;
        if(app.ProjectPath==saved||app.Project.title!="同期拳击 · 进退对练")throw new IOException(app.Status);
        for(int f=0;f<result.length;f++)CheckReplay(f,true);
        if(result.rewindMM>.1f||result.reopenedMM>.1f)throw new Exception("重复求值的世界骨骼偏差超过 0.1 毫米");
        File.WriteAllText(Path.Combine(folder,"joints.json"),JsonUtility.ToJson(result));
    }
}
