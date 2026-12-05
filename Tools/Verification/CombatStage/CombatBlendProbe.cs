using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using UnityEngine;

public sealed partial class DirectorApp
{
    internal Texture2D BlendPicture()=>CaptureMonitors(1,640,360,_=>{})[0];
}

public sealed class CombatBlendProbe : MonoBehaviour
{
    [Serializable] class Sample{public int frame;public string actor;public Vector3[] joint;public Quaternion[] local;}
    [Serializable] class Report{public List<Sample> poses=new List<Sample>();public List<string> results=new List<string>();public List<string> moved=new List<string>();public float reverseMM;}
    internal static readonly string[] Joints={"Pelvis","Chest","RightHand","LeftHand","LeftFoot","RightFoot","RightUpperArm","LeftUpperArm"};
    IEnumerator Start()
    {
        yield return null;
        try{
            string output=Environment.GetEnvironmentVariable("DIRECTOR_BLEND_REVIEW");
            var app=GetComponent<DirectorApp>();var p=app.Project;
            var report=new Report();
            for(int frame=0;frame<p.duration;frame++){
                app.Seek(frame);
                foreach(var actor in p.actors){
                    var sample=new Sample{frame=frame,actor=actor.id,joint=new Vector3[Joints.Length],local=new Quaternion[Joints.Length]};
                    var rig=app.Stage.PoseRigForActor(actor.id);
                    for(int j=0;j<Joints.Length;j++){var bone=rig.Bone(Joints[j]);sample.joint[j]=bone.position;sample.local[j]=bone.localRotation;}
                    report.poses.Add(sample);
                }
                var picture=app.BlendPicture();
                File.WriteAllBytes(Path.Combine(output,frame.ToString("0000")+".png"),picture.EncodeToPNG());
                DestroyImmediate(picture);
            }
            foreach(var cue in p.combatCues){
                app.Stage.TryGetCombat(cue.id,out var hit);report.results.Add(cue.id+"/"+hit.kind+"/"+hit.impact);
            }
            for(int frame=p.duration-1;frame>=0;frame--){
                app.Seek(frame);
                for(int a=0;a<p.actors.Count;a++){
                    var pose=report.poses[frame*p.actors.Count+a];var rig=app.Stage.PoseRigForActor(pose.actor);
                    for(int j=0;j<Joints.Length;j++)
                        report.reverseMM=Mathf.Max(report.reverseMM,Vector3.Distance(pose.joint[j],rig.Bone(Joints[j]).position)*1000);
                }
            }
            var partner=p.actors[1];
            app.Edit("将接近路线平移十厘米",()=>partner.position+=Vector3.forward*.10f);
            app.Seek(p.duration-1);
            foreach(var cue in p.combatCues){
                app.Stage.TryGetCombat(cue.id,out var changed);report.moved.Add(cue.id+"/"+changed.kind+"/"+changed.impact);
            }
            if(Environment.GetEnvironmentVariable("DIRECTOR_BLEND_MOVED")=="1"){
                app.Edit("开启两版相同的接触反馈",()=>{
                    foreach(var cue in p.combatCues){cue.effects.trail=true;cue.effects.impact=true;}
                });
                void Take(string name){
                    string path=Path.Combine(output,name);Directory.CreateDirectory(path);
                    for(int frame=0;frame<p.duration;frame++){
                        app.Seek(frame);
                        var picture=app.BlendPicture();
                        File.WriteAllBytes(Path.Combine(path,frame.ToString("0000")+".png"),picture.EncodeToPNG());
                        DestroyImmediate(picture);
                    }
                }
                Take("moved");
                app.Edit("恢复原走位",()=>partner.position-=Vector3.forward*.10f);
                Take("original");
            }
            File.WriteAllText(Path.Combine(output,"poses.json"),JsonUtility.ToJson(report));
            Application.Quit(0);
        }catch(Exception e){Debug.LogException(e);Application.Quit(1);}
    }
}
