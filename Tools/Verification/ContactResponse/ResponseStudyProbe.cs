using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using UnityEngine;

public sealed partial class DirectorApp
{
    internal Texture2D ResponseStudyFrame()=>CaptureMonitors(1,640,360,_=>{})[0];
}
public sealed class ResponseStudyProbe:MonoBehaviour
{
    static readonly string[] Roles={"Pelvis","Chest","LeftUpperArm","LeftForearm","LeftHand","RightHand","LeftFoot","RightFoot"};
    [Serializable] class Row{public Vector3[] positions;public Quaternion[] rotations;}
    [Serializable] class Pass{public string name,kind;public int hit;public float rewindMM,rewindDegrees;public List<Row> frames=new List<Row>();}
    [Serializable] class Study{public string[] bones=Roles;public List<Pass> cases=new List<Pass>();}
    readonly Study study=new Study();
    DirectorApp app;DirectorProject doc;CombatCue cue;CastActor defender;
    string folder;bool film;
    IEnumerator Start(){
        yield return null;
        try{
            app=GetComponent<DirectorApp>();folder=Environment.GetEnvironmentVariable("RESPONSE_OUTPUT");
            string path=Environment.GetEnvironmentVariable("RESPONSE_PROJECT");app.OpenPath(path);
            doc=app.Project;cue=doc.combatCues.Single();defender=doc.actors.First(x=>x.id==cue.defender);
            film=Environment.GetEnvironmentVariable("RESPONSE_FILM")=="1";
            if(Environment.GetEnvironmentVariable("RESPONSE_SETUP")=="1")Setup();

            var baseline=cue;app.Edit("只看导演的准备动作",()=>doc.combatCues.Clear());Capture("prepared",false);
            app.Edit("恢复现场接触",()=>doc.combatCues.Add(baseline));
            foreach(int where in new[]{0,1}){
                if(where!=0)app.Edit("沿Z侧移两米",()=>{defender.position.z+=2;foreach(var k in defender.path)k.position.z+=2;});
                string route=string.Join("|",defender.path.Select(k=>JsonUtility.ToJson(k)));
                foreach(float strength in new[]{0f,.5f,1f}){
                    app.Edit("调整接触强度",()=>cue.strength=strength);
                    Capture((where==0?"near":"miss")+strength.ToString("0.0",System.Globalization.CultureInfo.InvariantCulture),film&&strength==1);
                }
                if(where==0){
                    app.Edit("只覆盖上身",()=>cue.reactionTiming.upperBodyOnly=true);Capture("upper",false);
                    app.Edit("肩臂稍后抵达",()=>{cue.reactionTiming.upperBodyOnly=false;cue.reactionTiming.shoulderDelay=3;});
                    Capture("delayed",false);app.Edit("恢复原时间",()=>cue.reactionTiming.shoulderDelay=0);
                }
                if(route!=string.Join("|",defender.path.Select(k=>JsonUtility.ToJson(k))))throw new Exception("接触改写了导演走位");
            }
            app.Edit("还原试拍站位",()=>{defender.position.z-=2;foreach(var k in defender.path)k.position.z-=2;});

            Debug.Log("RESPONSE_STUDY_COMPLETE");
            Application.Quit();
        }catch(Exception ex){Debug.LogException(ex);Application.Quit(1);}
    }
    void Setup()
    {
        var guard=doc.importedMotions.Single(m=>m.asset==cue.reactionClip);
        var entry=CombatMotionLibrary.Installed.Single(e=>e.role=="blockHit");
        var source=MotionBvhMedia.Get(guard.asset);
        var prep=app.PlaceMotionRange(defender,guard,cue.start,49,205,3,false);
        // 老客户端用同一源入点重建参考工程；新版本走动作检查器所用的编辑入口。
        var align=typeof(DirectorApp).GetMethod("AlignMotionHeading",System.Reflection.BindingFlags.Instance|System.Reflection.BindingFlags.NonPublic);
        if(align!=null)align.Invoke(app,new object[]{defender,prep});
        else prep.sourceYawDegrees=app.Stage.BindRehearsal(defender,guard).EntryHeading(49*source.FrameTime);
        app.Edit("安排准备动作和受力素材",()=>{
            prep.speed=1.04f;
            prep.length=40;cue.reactionClip=entry.motion.asset;cue.defenseFromStart=false;
            if(!doc.importedMotions.Any(m=>m.asset==entry.motion.asset))doc.importedMotions.Add(entry.motion);
            cue.reactionTiming=new CombatTakeTiming{enabled=true,sourceIn=.03333333f,sourceOut=1.00f};
        });
        app.SavePath(Path.Combine(folder,"接触后受力.director"));
    }
    void Capture(string name,bool preview)
    {
        var rig=app.Stage.PoseRigForActor(defender.id);
        var pass=new Pass{name=name};var order=Enumerable.Range(0,doc.duration).ToArray();
        foreach(int f in order){
            app.Seek(f);
            if(f==cue.impact&&app.Stage.TryGetCombat(cue.id,out var state)){pass.kind=state.kind;pass.hit=state.impact;}
            pass.frames.Add(new Row{positions=Roles.Select(s=>rig.Bone(s).position).ToArray(),rotations=Roles.Select(s=>rig.Bone(s).localRotation).ToArray()});
            if(preview){var image=app.ResponseStudyFrame();File.WriteAllBytes(Path.Combine(folder,name+"-"+f.ToString("000")+".png"),image.EncodeToPNG());DestroyImmediate(image);}
        }
        foreach(int f in order.Reverse()){
            app.Seek(f);var pose=pass.frames[f];
            for(int j=0;j<Roles.Length;j++){
                var b=rig.Bone(Roles[j]);
                pass.rewindMM=Mathf.Max(pass.rewindMM,1000*Vector3.Distance(b.position,pose.positions[j]));
                pass.rewindDegrees=Mathf.Max(pass.rewindDegrees,Quaternion.Angle(b.localRotation,pose.rotations[j]));
            }
        }
        study.cases.Add(pass);File.WriteAllText(Path.Combine(folder,"study.json"),JsonUtility.ToJson(study));
    }
}
