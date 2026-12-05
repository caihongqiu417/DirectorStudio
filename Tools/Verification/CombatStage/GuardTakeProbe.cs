using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Reflection;
using UnityEngine;

public sealed partial class DirectorApp
{
    internal Texture2D GuardStudyImage()=>CaptureMonitors(1,768,432,_=>{})[0];
}

public sealed class GuardTakeProbe : MonoBehaviour
{
    [Serializable] class Pose
    {
        public Vector3[] position;
        public Quaternion[] rotation,local;
    }
    [Serializable] class Pass
    {
        public string name,result;
        public int impact;
        public float rewindMm,reactionWeight;
        public List<Pose> frames=new List<Pose>();
    }
    [Serializable] class Record
    {
        public int fps,start,launch,end;
        public string[] joints={"Pelvis","Chest","RightThigh","LeftThigh","LeftFoot","RightFoot","LeftHand","RightHand"};
        public List<Pass> passes=new List<Pass>();
    }
    DirectorApp app;
    readonly Record record=new Record();
    string output;

    IEnumerator Start()
    {
        yield return null;
        app=GetComponent<DirectorApp>();
        output=Environment.GetEnvironmentVariable("GUARD_STUDY_OUTPUT");
        var study=Study();
        while(true){
            try{if(!study.MoveNext())break;}
            catch(Exception ex){Debug.LogException(ex);Application.Quit(1);yield break;}
            yield return study.Current;
        }
        File.WriteAllText(Path.Combine(output,"poses.json"),JsonUtility.ToJson(record));
        Application.Quit();
    }

    IEnumerator Study()
    {
        string path=Environment.GetEnvironmentVariable("GUARD_STUDY_PROJECT");
        if(Environment.GetEnvironmentVariable("GUARD_STUDY_AUTHOR")=="1"){
            app.NewProject();
            var presets=FilmCastPreset.Installed();
            var workbench=GetComponent<DirectorWorkbench>();
            var choose=typeof(DirectorWorkbench).GetMethod("ChooseCastModel",BindingFlags.Instance|BindingFlags.NonPublic);
            foreach(string name in new[]{"Sintel","Einar"})
                choose.Invoke(workbench,new object[]{null,Array.Find(presets,x=>x.name==name).Load()});

            var project=app.Project;
            app.Edit("双人固定全身机位",()=>{
                project.fps=24;project.duration=40;project.title="近身防守准备";
                project.actors[0].position=new Vector3(-.55f,0,0);
                project.actors[1].position=new Vector3(.55f,0,0);
                project.actors[0].yaw=90;project.actors[1].yaw=-90;
                project.shots.Add(new FilmShot{id="full",name="全身",start=0,keys=new List<CameraKey>{
                    new CameraKey{frame=0,position=new Vector3(.35f,1.35f,4.2f),aim=new Vector3(0,.96f,0),focal=37,focus=4.2f,aperture=8}}});
            });
            var cue=app.MakeCombat(project.actors[0],project.actors[1],4,false);
            DirectorApp.SetCombatStyle(cue,"practical");cue.block=true;
            app.PrepareCombatMoves("strike",motions=>app.AddCombat(cue,true,motions));
            while(app.ImportingBvh)yield return null;
            if(!cue.defenseFromStart || !project.combatCues.Contains(cue))throw new Exception(app.Status);
            app.SavePath(path);
        }
        app.OpenPath(path);
        var doc=app.Project;var take=doc.combatCues.Single();var partner=doc.actors.Find(a=>a.id==take.defender);
        record.fps=doc.fps;record.start=take.start;record.launch=take.launch;record.end=take.recover;
        if(!take.defenseFromStart)throw new Exception("保存重开后丢失防守时机");
        bool author=Environment.GetEnvironmentVariable("GUARD_STUDY_AUTHOR")=="1";
        if(author){
            string pack=Path.ChangeExtension(path,".directorpack");
            app.SavePackagePath(pack);
            while(app.Packaging)yield return null;
            app.OpenPackagePath(pack);
            while(app.Packaging)yield return null;
            if(!File.Exists(pack) || app.Project==doc || app.Project.combatCues.Single().id!=take.id)throw new Exception("作品包复开失败 "+app.Status);
            doc=app.Project;take=doc.combatCues.Single();partner=doc.actors.Find(a=>a.id==take.defender);
        }
        if(!author){
            // 旧片库只使用源采样 1–67。读同一工程，仅还原该版随包默认剪段。
            var source=MotionBvhMedia.Get(take.reactionClip);
            app.Edit("此前发行的防守选段",()=>{take.reactionTiming.sourceIn=source.FrameTime;take.reactionTiming.sourceOut=67*source.FrameTime;});
        }
        Capture("near",true);
        app.Edit("搭档侧移两米",()=>{
            partner.position+=Vector3.forward*2;
            foreach(var key in partner.path)key.position+=Vector3.forward*2;
        });
        Capture("far",false);
        var last=partner.path.Find(k=>k.frame==take.start);
        var move=new MoveKey{frame=take.recover,position=last.position+Vector3.right*.36f,yaw=last.yaw};
        app.Edit("另排三十六厘米走位",()=>partner.path.Add(move));
        Capture("directorRoute",false);
        app.Edit("走位对照",()=>{take.defenseFromStart=false;take.block=false;});
        Capture("directorReference",false);
        app.Edit("撤去第二枚走位键",()=>partner.path.Remove(move));
        Capture("contactOnly",false);
        app.Edit("对照底层表演",()=>take.reactionClip="");
        Capture("withoutTake",false);
    }

    void Capture(string name,bool film)
    {
        var doc=app.Project;var take=doc.combatCues.Single();
        var rig=app.Stage.PoseRigForActor(take.defender);
        var bones=record.joints.Select(rig.Bone).ToArray();
        var pass=new Pass{name=name};
        for(int frame=0;frame<doc.duration;frame++){
            app.Seek(frame);
            pass.frames.Add(new Pose{position=bones.Select(b=>b.position).ToArray(),rotation=bones.Select(b=>b.rotation).ToArray(),
                local=bones.Select(b=>b.localRotation).ToArray()});
            if(film){
                var picture=app.GuardStudyImage();
                File.WriteAllBytes(Path.Combine(output,frame.ToString("000")+".png"),picture.EncodeToPNG());
                DestroyImmediate(picture);
            }
            if(frame==take.impact && app.Stage.TryGetCombat(take.id,out var hit)){
                pass.result=hit.kind;pass.impact=hit.impact;pass.reactionWeight=hit.reactionWeight;
            }
        }
        for(int frame=doc.duration-1;frame>=0;frame--){
            app.Seek(frame);
            for(int j=0;j<bones.Length;j++)
                pass.rewindMm=Mathf.Max(pass.rewindMm,1000*Vector3.Distance(bones[j].position,pass.frames[frame].position[j]));
        }
        record.passes.Add(pass);
    }
}
