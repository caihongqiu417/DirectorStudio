using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using UnityEngine;

// 此文件仅编译进临时 QA 进程。直接读取蒙皮所用的骨 Transform、绑定轴和本帧基础动作。
public sealed partial class ActorPoseRig
{
    internal void ReadTimingPose(string role,out Quaternion axis,out Quaternion original,out Quaternion final)
    {
        var joint=joints[role];
        axis=joint.axis;
        original=joint.baseRotation;
        final=joint.bone.localRotation;
    }
}

public sealed class PoseTimingProbe : MonoBehaviour
{
    [Serializable] class Reading {
        public string order,joint;
        public int frame;
        public Quaternion axis,original,final;
    }
    [Serializable] class Result {
        public string project;
        public List<Reading> samples=new List<Reading>();
    }
    IEnumerator Start()
    {
        yield return null;
        try {
            var app=GetComponent<DirectorApp>();
            var result=new Result{project=app.ProjectPath};
            string[] roles=Environment.GetEnvironmentVariable("DIRECTOR_QA_TIMING_ROLES").Split(',');
            void Read(int f,string order){
                app.Seek(f);
                var rig=app.Stage.PoseRigForActor(app.Project.actors[0].id);
                foreach(string role in roles){
                    var sample=new Reading{frame=app.Frame,joint=role,order=order};
                    rig.ReadTimingPose(role,out sample.axis,out sample.original,out sample.final);
                    result.samples.Add(sample);
                }
            }
            int count=app.Project.duration;
            for(int f=0;f<count;f++)Read(f,"forward");
            for(int f=count-1;f>=0;f--)Read(f,"reverse");
            // 独立重开，在尚未扫过整条时间线时先直接跳入峰值附近的帧。
            app.OpenPath(result.project);
            int first=count/2;
            for(int i=0;i<count;i++)Read((first+i)%count,"reopen");
            string destination=Environment.GetEnvironmentVariable("DIRECTOR_QA_TIMING_RESULT");
            File.WriteAllText(destination,JsonUtility.ToJson(result));
            Application.Quit(0);
        }catch(Exception ex){Debug.LogException(ex);Application.Quit(1);}
    }
}
