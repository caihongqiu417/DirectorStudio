using System;
using System.Collections;
using System.Collections.Generic;
using System.Linq;
using System.IO;
using UnityEngine;

public class WristStudy:MonoBehaviour
{
    [Serializable] public class Row
    {
        public string mode,actor;
        public int f;
        public Vector3 wrist;
        public Quaternion world,relative;
        public float bend,elbow;
    }
    [Serializable] public class Rows
    {
        public List<Row> data=new List<Row>();
    }
    IEnumerator Start()
    {
        yield return null;
        try{
            var app=GetComponent<DirectorApp>();
            var project=app.Project;
            var cue=project.contacts[0];
            var result=new Rows();
            var modes=new List<string>{"source","support"};
            modes.AddRange((Environment.GetEnvironmentVariable("WRIST_ROLLS")??"90,120").Split(','));
            foreach(string mode in modes){
                cue.weight=mode=="source"?0:1;
                bool grasp=int.TryParse(mode,out var roll);
                cue.partnerGrip=cue.targetGrip=grasp?1:0;
                cue.gripRoll=grasp?roll:0;
                for(int f=0;f<project.duration;f++){
                    app.Seek(f);
                    foreach(var actor in project.actors){
                        var rig=app.Stage.PoseRigForActor(actor.id);
                        var wrist=rig.Bone("RightHand");
                        var elbow=rig.Bone("RightForearm");
                        var shoulder=rig.Bone("RightUpperArm");
                        var mid=app.Stage.GripQaRoles(actor.id,"Right").First(v=>v.Value==7).Key;
                        // 腕部实际夹角取前臂长轴与腕到中指根的方向，使用同一帧的世界坐标。
                        result.data.Add(new Row{mode=mode,actor=actor.name,f=f,wrist=wrist.position,world=wrist.rotation,
                         relative=Quaternion.Inverse(elbow.rotation)*wrist.rotation,bend=Vector3.Angle(wrist.position-elbow.position,mid.position-wrist.position),
                         elbow=Vector3.Angle(shoulder.position-elbow.position,wrist.position-elbow.position)});
                    }
                }
                File.WriteAllText(Environment.GetEnvironmentVariable("WRIST_ROWS"),JsonUtility.ToJson(result));
            }
            Application.Quit(0);
        }catch(Exception e){
            Debug.LogException(e);
            Application.Quit(1);
        }
    }
}
