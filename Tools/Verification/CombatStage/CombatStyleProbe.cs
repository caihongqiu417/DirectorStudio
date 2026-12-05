using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using UnityEngine;

public sealed partial class DirectorApp
{
    internal Transform CombatReviewCamera(bool full) => full?rehearsalCamera.transform:Stage.FilmCamera.transform;
    internal Texture2D CaptureCombatRehearsal(bool full)
    {
        if(!full)return CaptureMonitors(1,640,360,_=>{})[0];
        var target=CombatRehearsalImage(640,360);
        var prior=RenderTexture.active;
        try{
            RenderTexture.active=target;
            var image=new Texture2D(640,360,TextureFormat.RGB24,false);
            image.ReadPixels(new Rect(0,0,640,360),0,0);image.Apply();return image;
        }finally{RenderTexture.active=prior;}
    }
}

public sealed class CombatStyleProbe : MonoBehaviour
{
    [Serializable] class Sample
    {
        public int frame;
        public Vector3 attackerPalm,defenderPalm,pelvis,camera;
        public Quaternion chest,cameraRotation;
    }
    [Serializable] class Result
    {
        public string style,kind,surface,other;
        public int impact,start,end,fps;
        public Vector3 contact;
        public List<Sample> samples=new List<Sample>();
    }

    IEnumerator Start()
    {
        string folder=Environment.GetEnvironmentVariable("DIRECTOR_STYLE_TEST");
        if(string.IsNullOrEmpty(folder))yield break;
        yield return null;
        try{
            var app=GetComponent<DirectorApp>();
            string style=Environment.GetEnvironmentVariable("DIRECTOR_CUE_STYLE");
            bool full=Environment.GetEnvironmentVariable("DIRECTOR_CUE_VIEW")=="body";
            int index=int.Parse(Environment.GetEnvironmentVariable("DIRECTOR_CUE_INDEX")??"0");
            var cue=app.Project.combatCues[index];
            if(Environment.GetEnvironmentVariable("DIRECTOR_CUE_VIEW")=="edit"){
                if(style=="storm-timed"){
                    // 同表演打点面板，将第一枚源姿势横向拖到第 229 帧，保留源进度和有效窗。
                    app.Edit("将第一枚出手打点提前",()=>cue.attackTiming.timing[0].time=17f/(cue.recover-cue.start));
                }else app.StyleCombat(cue,style);
                app.SavePath(Path.Combine(folder,style+".director"));
            }else{
                string path=Path.Combine(folder,style,full?"body":"shot");
                Directory.CreateDirectory(path);
                app.PlayCombat(cue,full);
                if(!app.Playing)throw new Exception("排练没有开始："+app.Status);
                var result=new Result{style=style,start=cue.start,end=cue.recover,fps=app.Project.fps};
                for(int frame=cue.start;frame<=cue.recover;frame++){
                    app.Seek(frame);
                    app.Stage.TryGetPoseJoint(cue.attacker,cue.sourceJoint,out var attack,out _);
                    app.Stage.TryGetPoseJoint(cue.defender,cue.guardJoint,out var guard,out _);
                    app.Stage.TryGetPoseJoint(cue.attacker,"Pelvis",out var pelvis,out _);
                    app.Stage.TryGetPoseJoint(cue.attacker,"Chest",out _,out var chest);
                    var camera=app.CombatReviewCamera(full);
                    result.samples.Add(new Sample{frame=frame,attackerPalm=attack,defenderPalm=guard,
                        pelvis=pelvis,chest=chest,camera=camera.position,cameraRotation=camera.rotation});
                    if(!app.Stage.TryGetCombat(cue.id,out var hit))throw new Exception("事件未求值");
                    result.kind=hit.kind;result.other=hit.other;result.surface=hit.surface;result.contact=hit.point;result.impact=hit.impact;
                    var image=app.CaptureCombatRehearsal(full);
                    File.WriteAllBytes(Path.Combine(path,frame.ToString("0000")+".png"),image.EncodeToPNG());
                    DestroyImmediate(image);
                }
                File.WriteAllText(Path.Combine(path,"body.json"),JsonUtility.ToJson(result,true));
            }
            Application.Quit(0);
        }catch(Exception e){Debug.LogException(e);Application.Quit(1);}
    }
}
