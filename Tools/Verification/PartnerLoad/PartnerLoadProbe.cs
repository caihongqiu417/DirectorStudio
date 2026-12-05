using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using UnityEngine;

// 在同一作品帧开关受力轨，测角色实际的骨盆、踝与胸廓。原动捕本身的位移会在相减时抵消。
public sealed class PartnerLoadProbe : MonoBehaviour
{
    [Serializable] sealed class Body
    {
        public Vector3 hip,left,right;
        public Quaternion chest;
    }
    [Serializable] sealed class Row
    {
        public int frame;
        public bool reverse;
        public string mode;
        public Body active,partner;
        public Vector3 away;
        public float weight;
    }
    [Serializable] sealed class Take { public List<Row> rows=new List<Row>(); }

    static Body Measure(ActorPoseRig rig)=>new Body{
        hip=rig.Bone("Pelvis").position,chest=rig.Bone("Chest").rotation,
        left=rig.Bone("LeftFoot").position,right=rig.Bone("RightFoot").position};

    IEnumerator Start()
    {
        yield return null;
        try{
            var app=GetComponent<DirectorApp>();
            var project=app.Project;var cue=project.contacts[0];
            var a=project.actors.Find(x=>x.id==cue.actor);var b=project.actors.Find(x=>x.id==cue.target);
            var rigA=app.Stage.PoseRigForActor(a.id);var rigB=app.Stage.PoseRigForActor(b.id);
            var take=new Take();
            cue.start=13;cue.fadeIn=8;cue.hold=48;cue.fadeOut=10;
            foreach(var mode in new[]{"source","pull","push","delayed","far-source","far-pull"}){
                if(mode=="far-source"){
                    var move=Vector3.right*3;
                    b.position+=move;
                    foreach(var key in b.path)key.position+=move;
                }
                cue.partnerLoad=mode=="source" || mode=="far-source"?0:mode=="push"?-1:1;
                cue.loadDelay=mode=="delayed"?16:0;
                for(int pass=0;pass<2;pass++){
                    for(int n=0;n<project.duration;n++){
                        int frame=pass==0?n:project.duration-1-n;
                        app.Seek(frame);
                        StagePlayback.Route(a,frame,out var pa,out _);StagePlayback.Route(b,frame,out var pb,out _);
                        take.rows.Add(new Row{mode=mode,frame=frame,reverse=pass==1,weight=cue.LoadWeightAt(frame),
                            away=Vector3.ProjectOnPlane(pa-pb,Vector3.up).normalized,active=Measure(rigA),partner=Measure(rigB)});
                    }
                }
            }
            File.WriteAllText(Environment.GetEnvironmentVariable("DIRECTOR_LOAD_ROWS"),JsonUtility.ToJson(take));
            Application.Quit(0);
        }catch(Exception e){Debug.LogException(e);Application.Quit(1);}
    }
}
