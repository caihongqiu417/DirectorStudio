using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using UnityEngine;

public sealed partial class StagePlayback
{
    // 在本次实机取样完成后，对同一角色单独求原动捕的上臂转角，随后由 Seek 重建正常姿势。
    internal Quaternion SourceArm(DirectorProject project,CastActor actor,CombatCue cue,int frame,string joint)
    {
        bool attack=cue.attacker==actor.id;
        var view=actors[actor.id];
        var binding=view.retarget.Find(attack?cue.sourceClip:cue.reactionClip);
        var take=attack?cue.attackTiming:cue.reactionTiming;
        float yaw=attack?0:binding.EntryHeading(take.sourceIn);
        float t=Mathf.InverseLerp(cue.start,cue.recover,frame);
        float seconds=Mathf.Min(binding.Duration,Mathf.Lerp(take.sourceIn,take.sourceOut,t)+Mathf.Max(frame-cue.recover,0)/(float)project.fps);
        view.retarget.Begin();
        binding.Blend(seconds,1,ActionRegion.FullBody,yaw);
        view.retarget.Write();
        return view.poseRig.Bone(joint).localRotation;
    }
}

public sealed class SettleProbe : MonoBehaviour
{
    [Serializable] class Sample
    {
        public int frame;
        public string actor;
        public Vector3 leftFoot,rightFoot,hand,chest,pelvis;
        public Quaternion upperArm;
        public float degreesFromSource;
    }
    [Serializable] class Report
    {
        public List<Sample> samples=new List<Sample>();
        public string outcome;
        public int impact;
        public float reverseMm;
    }

    IEnumerator Start()
    {
        yield return null;
        try{
            var app=GetComponent<DirectorApp>();var p=app.Project;
            var cue=p.combatCues[0];var report=new Report();
            for(int f=0;f<p.duration;f++){
                app.Seek(f);
                foreach(var actor in p.actors){
                    var rig=app.Stage.PoseRigForActor(actor.id);
                    bool attack=cue.attacker==actor.id;
                    var sample=new Sample{frame=f,actor=actor.name,leftFoot=rig.Bone("LeftFoot").position,
                        rightFoot=rig.Bone("RightFoot").position,hand=rig.Bone(attack?"RightHand":"LeftHand").position,
                        chest=rig.Bone("Chest").position,pelvis=rig.Bone("Pelvis").position,
                        upperArm=rig.Bone(attack?"RightUpperArm":"LeftUpperArm").localRotation};
                    report.samples.Add(sample);
                }
            }
            app.Stage.TryGetCombat(cue.id,out var result);
            report.outcome=result.kind;report.impact=result.impact;
            for(int f=p.duration-1;f>=0;f--){
                app.Seek(f);
                for(int i=0;i<p.actors.Count;i++){
                    var sample=report.samples[f*p.actors.Count+i];var actor=p.actors[i];
                    var hand=app.Stage.PoseRigForActor(actor.id).Bone(cue.attacker==actor.id?"RightHand":"LeftHand");
                    report.reverseMm=Mathf.Max(report.reverseMm,1000*Vector3.Distance(hand.position,sample.hand));
                }
            }
            for(int f=cue.start;f<p.duration;f++){
                app.Seek(f);
                for(int i=0;i<p.actors.Count;i++){
                    var actor=p.actors[i];
                    string arm=cue.attacker==actor.id?"RightUpperArm":"LeftUpperArm";
                    var sample=report.samples[f*p.actors.Count+i];
                    var raw=app.Stage.SourceArm(p,actor,cue,f,arm);
                    sample.degreesFromSource=Quaternion.Angle(sample.upperArm,raw);
                }
            }
            File.WriteAllText(Environment.GetEnvironmentVariable("SETTLE_RESULT"),JsonUtility.ToJson(report));
            Application.Quit();
        }catch(Exception e){Debug.LogException(e);Application.Quit(1);}
    }
}
