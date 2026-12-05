using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using UnityEngine;

public sealed class LimbProbe : MonoBehaviour
{
    [Serializable] class Reading {public string actor,end;public float targetMm,boneLengthMm,pelvisMm,shoeDegrees,poleDot;}
    [Serializable] class Report {public List<Reading> parts=new List<Reading>();}
    readonly Report report=new Report();DirectorApp app;
    void Check(bool value,string label){if(!value)throw new Exception(label);}
    void Solve(string id,string side,bool foot){
        app.Seek(15);var actor=app.Project.actors.Find(a=>a.id==id);
        var d=app.BeginLimbPose(actor,side,foot);var rig=app.Stage.PoseRigForActor(id);
        float a=Vector3.Distance(d.root,d.bend),b=Vector3.Distance(d.bend,d.tip);
        var tip=rig.Bone(side+(foot?"Foot":"Hand"));var beforeRotation=tip.rotation;
        var pelvis=rig.Bone("Pelvis");var beforePelvis=pelvis.position;
        var from=(d.tip-d.root).normalized;var pole=Vector3.ProjectOnPlane(d.bend-d.root,from);
        var target=d.root+(d.tip-d.root)*.84f+Vector3.right*(.05f*(a+b));
        app.PreviewLimbPose(d,target,0,null);
        var end=side+(foot?"Foot":"Hand");Check(d.Reached,id+end+" 未到达 "+d.error);
        var aim=(d.tip-d.root).normalized;var transported=Quaternion.FromToRotation(from,aim)*pole;
        var projected=Vector3.ProjectOnPlane(d.bend-d.root,aim);
        var reading=new Reading{actor=id,end=end,targetMm=1000*d.error,poleDot=pole.magnitude<.0015f?1:Vector3.Dot(transported.normalized,projected.normalized),
            boneLengthMm=1000*Mathf.Max(Mathf.Abs(Vector3.Distance(d.root,d.bend)-a),Mathf.Abs(Vector3.Distance(d.bend,d.tip)-b))};
        var count=actor.poses.Count;app.ApplyLimbPose(d);
        reading.pelvisMm=1000*Vector3.Distance(beforePelvis,pelvis.position);
        reading.shoeDegrees=foot?Quaternion.Angle(beforeRotation,tip.rotation):0;
        Check(reading.targetMm<1 && reading.boneLengthMm<.2f && reading.pelvisMm<.2f && reading.shoeDegrees<.15f && reading.poleDot>.99f,id+end+" "+JsonUtility.ToJson(reading));
        Check(actor.poses.Count==count+1 && d.key.joints.Count==(foot?3:2),"写入普通姿势");
        app.Undo();Check(app.Project.actors.Find(k=>k.id==id).poses.Count==count,"撤销");
        app.Redo();app.Seek(20);app.Seek(15);
        tip=app.Stage.PoseRigForActor(id).Bone(end);Check(Vector3.Distance(target,tip.position)<.001f,"回拖");
        app.SavePath(app.ProjectPath);app.OpenPath(app.ProjectPath);app.Seek(15);
        tip=app.Stage.PoseRigForActor(id).Bone(end);Check(Vector3.Distance(target,tip.position)<.001f,"保存复开");
        report.parts.Add(reading);
    }
    IEnumerator Start(){yield return null;
        try{app=GetComponent<DirectorApp>();var actors=app.Project.actors.Select(a=>a.id).ToArray();
            foreach(var actor in actors)foreach(var side in new[]{"Left","Right"}){
                Solve(actor,side,false);Solve(actor,side,true);
            }
            File.WriteAllText(Environment.GetEnvironmentVariable("LIMB_REPORT"),JsonUtility.ToJson(report,true));
            Application.Quit(0);
        }catch(Exception e){Debug.LogException(e);Application.Quit(1);}
    }
}
