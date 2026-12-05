using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using UnityEngine;

public sealed partial class DirectorApp
{
    internal Texture2D CombatWorkprint()=>CaptureMonitors(1,800,450,_=>{})[0];
}

public sealed class CombatStageProbe : MonoBehaviour
{
    [Serializable] class Row{public string cue,kind,surface,other;public int frame;public Vector3 point,tip,end;public float reaction,palmSeparation;public Vector3 emitter,guard;}
    [Serializable] class Step{public int frame;public float rootY,leftAnkleY,rightAnkleY;}
    [Serializable] class Report{public List<Row> events=new List<Row>();public List<Step> stair=new List<Step>();public int duration,fps;public float maxRewindErrorMM;public string stay,obstacle;public bool deleted;}
    string folder;
    IEnumerator Start()
    {
        folder=Environment.GetEnvironmentVariable("DIRECTOR_COMBAT_STAGE");
        if(string.IsNullOrEmpty(folder))yield break;
        yield return null;
        var app=GetComponent<DirectorApp>();var p=app.Project;
        var report=new Report{duration=p.duration,fps=p.fps};
        string fresh=Path.Combine(folder,"临时-"+Guid.NewGuid().ToString("N")+".directorpack");
        try{
            // 作者点击瞄准时保留当前轨道的位置，整场回放不再自动锁住移动的接收者。
            for(int i=0;i<p.combatCues.Count-1;i++){
                var c=p.combatCues[i];
                app.Seek(c.launch);
                if(!app.Stage.TryAimCombat(p,c,out var offset))throw new Exception("无法映射 "+c.id+" 的出手骨");
                c.aimOffset=offset;
                app.Stage.Prepare(p);
            }
            ProjectFiles.Save(p,app.ProjectPath,app.ProjectPath);
            foreach(var c in p.combatCues){
                app.Seek(c.impact);
                if(!app.Stage.TryGetCombat(c.id,out var after))throw new Exception("没有解算 "+c.id);
                app.Seek(after.impact);
                app.Stage.TryGetCombat(c.id,out var hit);
                app.Stage.TryGetPoseJoint(c.attacker,c.sourceJoint,out var emitter,out _);
                app.Stage.TryGetPoseJoint(c.defender,c.guardJoint,out var guard,out _);
                report.events.Add(new Row{palmSeparation=(emitter-guard).magnitude,emitter=emitter,guard=guard,cue=c.id,frame=hit.impact,kind=hit.kind,surface=hit.surface,other=hit.other,
                    point=hit.point,tip=hit.tip,end=hit.end,reaction=hit.reactionWeight});
                Save(app,c.id+"-接触");
                app.Seek(Math.Max(c.start,hit.impact-5));Save(app,c.id+"-之前");
                app.Seek(hit.impact);app.Stage.TryGetCombat(c.id,out var rewind);
                report.maxRewindErrorMM=Mathf.Max(report.maxRewindErrorMM,(rewind.point-hit.point).magnitude*1000);
                if(rewind.kind!=hit.kind || rewind.impact!=hit.impact)throw new Exception("倒拖后结果变化");
            }
            string climber=p.actors[0].id;
            foreach(int f in new[]{0,54,62,70,78,95,110}){
                app.Seek(f);
                app.Stage.GetActorPosition(climber,out var root);
                app.Stage.TryGetPoseJoint(climber,"LeftFoot",out var left,out _);
                app.Stage.TryGetPoseJoint(climber,"RightFoot",out var right,out _);
                report.stair.Add(new Step{frame=f,rootY=root.y,leftAnkleY=left.y,rightAnkleY=right.y});
            }
            app.Seek(80);Save(app,"上阶");
            app.Seek(report.events[3].frame+4);Save(app,"水花");
            app.Seek(report.events[0].frame+5);Save(app,"受击");
            var close=p.combatCues[1];var performer=p.actors.Find(x=>x.id==close.attacker);
            var eyes=performer.gaze;var motion=close.sourceClip;
            app.Edit("单独检验头眼",()=>performer.gaze=new List<GazeCue>());
            app.Seek(report.events[1].frame);Save(app,"诊断-只保留身体");
            app.Edit("单独检验动作",()=>{performer.gaze=eyes;close.sourceClip="";});
            app.Seek(report.events[1].frame);Save(app,"诊断-只保留视线");
            app.Edit("恢复表演",()=>close.sourceClip=motion);
            var dodge=p.combatCues[2];var receiver=p.actors.Find(x=>x.id==dodge.defender);
            var before=receiver.path;
            StagePlayback.Route(receiver,dodge.launch,out var standing,out float facing);
            app.Edit("将侧闪改为留在原地",()=>receiver.path=new List<MoveKey>{new MoveKey{frame=0,position=standing,yaw=facing}});
            app.Seek(dodge.impact);app.Stage.TryGetCombat(dodge.id,out var stay);report.stay=stay.kind;
            Save(app,"改戏-留下接招");
            app.Edit("恢复排练走位",()=>receiver.path=before);
            var first=p.combatCues[0];app.Seek(first.launch);
            app.Stage.TryGetCombat(first.id,out var trajectory);
            var center=StagePlayback.FlightPoint(trajectory.origin,trajectory.end,first.arcHeight,.20f);
            var marker=new StageProp{id="临时挡板",asset="Crate",position=center-Vector3.up*.12f,scale=new Vector3(.35f,.4f,.45f)};
            app.Edit("把箱子挪进弹道",()=>p.props.Add(marker));
            app.Seek(first.impact);app.Stage.TryGetCombat(first.id,out var blocked);report.obstacle=blocked.kind+"/"+blocked.other;
            Save(app,"改戏-箱子挡住技能");
            app.Edit("撤出箱子",()=>p.props.Remove(marker));
            app.Edit("删除技能",()=>p.combatCues.Remove(dodge));app.Seek(dodge.impact);
            report.deleted=!app.Stage.TryGetCombat(dodge.id,out _);
            app.Edit("恢复技能",()=>p.combatCues.Insert(2,dodge));
            File.WriteAllText(Path.Combine(folder,"事件.json"),JsonUtility.ToJson(report,true));
            var hits=report.events;
            if(hits[0].kind!="Hit" || hits[1].kind!="Block" || hits[1].palmSeparation>.25f ||
               hits[2].kind!="Miss" || hits[3].surface!="Water" || Mathf.Abs(hits[3].point.y+.64f)>.001f)
                throw new Exception("四种现场结果或近身距离不符合排练。");
            if(report.stay!="Hit" || blocked.kind!="Environment" || blocked.other!=marker.id || !report.deleted || report.maxRewindErrorMM>.1f)
                throw new Exception("改戏回归未通过："+report.stay+" / "+report.obstacle+" / "+report.deleted);
            app.SavePackagePath(fresh);
        }catch(Exception e){Debug.LogException(e);Application.Quit(1);yield break;}
        while(app.Packaging)yield return null;
        if(!File.Exists(fresh)){Debug.LogError(app.Status);Application.Quit(1);yield break;}
        string target=Path.Combine(folder,"潮台.directorpack");
        if(File.Exists(target))File.Replace(fresh,target,null);else File.Move(fresh,target);
        Application.Quit(0);
    }
    void Save(DirectorApp app,string title){
        var pic=app.CombatWorkprint();File.WriteAllBytes(Path.Combine(folder,title+".png"),pic.EncodeToPNG());Destroy(pic);
    }
}
