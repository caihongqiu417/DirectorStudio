using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using UnityEngine;

public sealed class CombatPerformanceProbe : MonoBehaviour
{
    struct Pose {internal Vector3 wrist,hips,localScale;internal Quaternion arm,thigh,chest; }
    static void Must(bool ok,string issue){if(!ok)throw new Exception(issue);}
    IEnumerator Start()
    {
        string evidence=Environment.GetEnvironmentVariable("DIRECTOR_COMBAT_LIBRARY");
        if(string.IsNullOrEmpty(evidence))yield break;
        yield return null;
        var app=GetComponent<DirectorApp>();var output=Path.Combine(evidence,"时机");
        Directory.CreateDirectory(output);var doc=app.Project;
        var list=CombatMotionLibrary.Installed;
        ProjectMotion[] motions=null;
        app.PrepareCombatMoves(list.Select(e=>e.motion).ToArray(),ready=>motions=ready);
        while(app.ImportingBvh)yield return null;
        try{
            Must(motions!=null,app.Status);
            string Key(string role)=>list.First(e=>e.role==role).motion.asset;
            var a=doc.actors[0];var b=doc.actors[1];
            var cue=new CombatCue{id="timing",attacker=a.id,defender=b.id,sourceClip=Key("strike"),reactionClip=Key("hit"),
                start=0,launch=9,impact=17,recover=38,projectile=true,reach=2,radius=.025f};
            app.Edit("排一段双人对戏",()=>{
                doc.handoffs.Clear();doc.contacts.Clear();doc.props.Clear();doc.combatCues.Clear();doc.importedMotions.AddRange(motions);
                foreach(var actor in doc.actors){actor.path.Clear();actor.actions.Clear();actor.poses.Clear();actor.motionMatching=false;actor.yaw=0;}
                a.position=Vector3.zero;b.position=new Vector3(5,0,1);doc.combatCues.Add(cue);
            });
            Pose At(CastActor actor,int f){
                app.Seek(f);var rig=app.Stage.PoseRigForActor(actor.id);
                return new Pose{wrist=rig.Bone("RightHand").position,hips=rig.Bone("Pelvis").position,localScale=rig.Bone("Spine").localScale,
                    arm=rig.Bone("RightUpperArm").localRotation,chest=rig.Bone("Chest").localRotation,thigh=rig.Bone("RightThigh").localRotation};
            }
            void Shot(CastActor actor,int f,string label){
                var image=app.PhotographBody(actor.id,false,null,f,25,3,1.10f);
                File.WriteAllBytes(Path.Combine(output,actor.name+"-"+label+".png"),image.EncodeToPNG());Destroy(image);
                app.Seek(f);app.Stage.MeasureActorBounds(actor.id,out var box);
                var cam=app.Stage.FilmCamera;var eye=box.center+new Vector3(1.5f,.20f,2.8f);
                cam.transform.SetPositionAndRotation(eye,Quaternion.LookRotation(box.center-eye));cam.focalLength=32;
                var contour=app.PoseContours(actor.id,3);
                File.WriteAllBytes(Path.Combine(output,actor.name+"-"+label+"-剪影.png"),contour.EncodeToPNG());Destroy(contour);
            }
            void Reset(){app.Stage.InvalidateCombat();}
            void Set(bool shaped){if(shaped)CombatPerformance.SetStyle(cue,"storm");else{cue.attackTiming=null;cue.reactionTiming=null;}Reset();}
            var log=new List<string>();
            foreach(var actor in doc.actors){
                cue.attacker=actor.id;cue.defender=actor==a?b.id:a.id;
                Set(false);var orig=At(actor,11);Shot(actor,11,"原时机");
                Set(true);var slowed=At(actor,11);Shot(actor,11,"蓄力");
                float delta=Vector3.Distance(orig.wrist,slowed.wrist);Must(delta>.015f,actor.name+" 改曲线后腕部姿态无差异");
                int lag=cue.attackTiming.shoulderDelay;cue.attackTiming.shoulderDelay=0;Reset();var sync=At(actor,11);
                float lagDelta=Quaternion.Angle(sync.chest,slowed.chest)+Quaternion.Angle(sync.arm,slowed.arm);
                Must(lagDelta>.3f,actor.name+" 肩臂错时没有改变源姿态");
                Must(Quaternion.Angle(sync.thigh,slowed.thigh)<.1f && Vector3.Distance(sync.hips,slowed.hips)<.0001,"肩臂错时改变骨盆或腿");
                Must(orig.localScale==slowed.localScale,"动作改变了绑定缩放");
                cue.attackTiming.shoulderDelay=lag;
                var layer=new ActionCue{region=ActionRegion.RightArm,clip=Key("block"),start=0,length=39,blend=0};
                actor.actions.Add(layer);Reset();var manual=At(actor,11);
                cue.attackTiming.enabled=false;Reset();var noTiming=At(actor,11);actor.actions.Remove(layer);Reset();
                Must(Quaternion.Angle(manual.arm,noTiming.arm)<.1f,"手动右臂姿势未保留");
                var restored=At(actor,11);Must(Vector3.Distance(orig.wrist,restored.wrist)<.00002f,"关闭打点后原姿态未恢复");
                doc.combatCues.Remove(cue);Reset();var idle=At(actor,11);
                doc.combatCues.Add(cue);cue.attackTiming.enabled=true;cue.attackTiming.upperBodyOnly=true;Reset();var upper=At(actor,11);
                Must(Quaternion.Angle(upper.thigh,idle.thigh)<.1f && Vector3.Distance(upper.hips,idle.hips)<.0002f,"上身模式改变髋或腿");
                Must(Vector3.Distance(upper.wrist,idle.wrist)>.01f,"上身模式没有执行源动作");
                log.Add(actor.name+" 同帧原时机与曲线右腕位置相差 "+(delta*1000).ToString("F1")+" mm，肩臂时间差转角 "+lagDelta.ToString("F2")+"°；手动右臂局部旋转与关停再开启检查通过。");
            }
            cue.attacker=a.id;cue.defender=b.id;b.position=new Vector3(5,0,1);Set(false);At(a,cue.launch);
            app.Stage.TryGetCombat(cue.id,out var original);Set(true);At(a,cue.launch);
            app.Stage.TryGetCombat(cue.id,out var changed);var beam=original.end-original.origin;
            var separation=Vector3.ProjectOnPlane(original.origin-changed.origin,beam.normalized);
            Must(separation.magnitude>.02f,"调整时机没有移动发射点");
            At(b,cue.launch);var chest=app.Stage.PoseRigForActor(b.id).Bone("Chest").position-b.position;
            string Outcome(){Reset();app.Seek(cue.recover);app.Stage.TryGetCombat(cue.id,out var r);return r.kind;}
            bool pair=false;string oldResult="",newResult="";
            for(int k=0;k<=16 && !pair;k++){
                b.position=original.origin+beam*.65f+separation.normalized*(k*.016f)-chest;
                Set(false);oldResult=Outcome();Set(true);newResult=Outcome();pair=oldResult=="Hit" && newResult=="Miss";
            }
            Must(pair,"相同演员及时间线未能构造仅因取样改变而命中/擦过的两个版本");
            var miss=At(b,20);cue.reactionTiming.enabled=false;Reset();var quiet=At(b,20);
            Must(Vector3.Distance(miss.wrist,quiet.wrist)<.00002f,"擦过触发了接招动捕");
            cue.attackTiming.enabled=false;cue.reactionTiming.enabled=true;Reset();app.Seek(cue.recover);app.Stage.TryGetCombat(cue.id,out var hit);
            Must(hit.kind=="Hit","关闭出手打点后没恢复命中");
            var response=At(b,hit.impact+5);cue.reactionTiming.enabled=false;Reset();var linear=At(b,hit.impact+5);
            Must(Vector3.Distance(response.wrist,linear.wrist)>.002f,"反应曲线未影响实际接招");
            cue.reactionTiming.enabled=true;Reset();At(b,hit.impact+11);var rewind=At(b,hit.impact+5);
            Must(Vector3.Distance(response.wrist,rewind.wrist)<.00002f,"倒拖改变了接招姿势");
            log.Add("同一组演员站位和开火帧，仅改出手取样令命中变擦过。两个源发射点垂直于轨迹的位置相差 "+(separation.magnitude*1000).ToString("F1")+" mm。");
            log.Add("命中后单独开关接招曲线，实测对手腕部相差 "+(Vector3.Distance(response.wrist,linear.wrist)*1000).ToString("F1")+" mm；擦过、倒拖和旧时机均通过。");
            Set(false);cue.sourceClip="unmapped-native-take";Reset();var missing=At(a,7);
            cue.sourceClip="";Reset();var fallback=At(a,7);
            Must(Vector3.Distance(missing.wrist,fallback.wrist)<.0001f,"未绑定的源动作阻止了角色自身的通用表演");
            cue.sourceClip=Key("strike");
            app.Edit("恢复用于排演的时间曲线",()=>CombatPerformance.SetStyle(cue,"storm"));
            string packed=Path.Combine(output,"时机回读.director");
            app.SavePath(packed);app.OpenPath(packed);var saved=app.Project.combatCues[0];
            Must(saved.attackTiming.enabled && saved.attackTiming.shoulderDelay==3 && saved.reactionTiming.timing.Count==2,"重开丢失表演时机");
            File.WriteAllLines(Path.Combine(output,"实机测量.txt"),log);
            Debug.Log("COMBAT_TIMING_PASS");Application.Quit(0);
        }catch(Exception e){Debug.LogException(e);Application.Quit(1);}
    }
}
