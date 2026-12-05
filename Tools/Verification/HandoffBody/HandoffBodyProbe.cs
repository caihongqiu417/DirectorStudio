using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using UnityEngine;

public sealed partial class DirectorApp
{
    internal Texture2D HandoffWorkprint(Vector3 center)
    {
        return CaptureMonitors(1,800,540,_=>{
            var camera=Stage.FilmCamera;
            Vector3 distance=new Vector3(.20f,.18f,3.85f);
            camera.transform.SetPositionAndRotation(center+distance,Quaternion.LookRotation(-distance));
            camera.focalLength=42;
        })[0];
    }
}

public sealed class HandoffBodyProbe : MonoBehaviour
{
    [Serializable] class Row {
        public string mode,owner;public int frame;public bool back,received;
        public float error;public Vector3 pelvis,leftFoot,rightFoot;public Quaternion chest;
        public Vector3 giverPelvis,giverPalm,receiverPalm;public float thigh,shin;
    }
    [Serializable] class Report {public List<Row> rows=new List<Row>(); public float releasePositionErrorMM,releaseVelocityError,releaseAngleError,angularSpeed;}
    IEnumerator Start()
    {
        yield return null;
        try{
            var app=GetComponent<DirectorApp>();
            var p=app.Project;var cue=p.handoffs[0];
            var a=p.actors.Find(x=>x.id==cue.giver);var b=p.actors.Find(x=>x.id==cue.receiver);
            Vector3 origin=b.position;
            var report=new Report();
            foreach(string mode in new[]{"base","lean","miss","apart","step","far","surface","stepSurface"}){
                b.position=origin+(origin-a.position).normalized*(mode=="far"?2f:mode=="apart"||mode.StartsWith("step")?.40f:0);
                cue.bodyWeight=mode=="base"?0:1;cue.stepToReach=mode.StartsWith("step")||mode=="far";cue.missOnPurpose=mode=="miss";
                bool surface=mode=="surface" || mode=="stepSurface";
                cue.giverGripNormal=surface?Vector3.left:Vector3.zero;cue.receiverGripNormal=-cue.giverGripNormal;
                app.Stage.Prepare(p);
                var rig=app.Stage.PoseRigForActor(b.id);
                for(int pass=0;pass<2;pass++)for(int i=0;i<=40;i++){
                    int f=pass==0?i:40-i;app.Seek(f);
                    app.Stage.TryGetContact(cue.id,out var state);
                    Vector3 Joint(string name)=>rig.Bone(name).position;
                    app.Stage.TryGetHandPoint(a.id,cue.giverHand,out var giverPalm);
                    app.Stage.TryGetHandPoint(b.id,cue.receiverHand,out var receiverPalm);
                    report.rows.Add(new Row{mode=mode,frame=f,back=pass==1,owner=state.owner,received=state.reachable,
                        error=state.error,giverPalm=giverPalm,receiverPalm=receiverPalm,pelvis=Joint("Pelvis"),
                        giverPelvis=app.Stage.PoseRigForActor(a.id).Bone("Pelvis").position,chest=rig.Bone("Chest").rotation,
                        leftFoot=Joint("LeftFoot"),rightFoot=Joint("RightFoot"),
                        thigh=Vector3.Distance(Joint("LeftThigh"),Joint("LeftShin")),shin=Vector3.Distance(Joint("LeftShin"),Joint("LeftFoot"))});
                    if(surface && pass==0 && (f==5 || f==16 || f==24 || f==38)){
                        Vector3 center=(a.position+b.position)*.5f+Vector3.up*.98f;
                        Texture2D image=app.HandoffWorkprint(center);
                        File.WriteAllBytes(Path.Combine(Path.GetDirectoryName(Environment.GetEnvironmentVariable("HANDOFF_ROWS")),mode+f+".png"),image.EncodeToPNG());
                        Destroy(image);
                    }
                }
            }
            // 提前在前臂仍运动时松开，以连续两帧的实际物体位姿核对玩家取得的初速度。
            var prop=p.props.Find(x=>x.id==cue.prop);
            b.position=origin;cue.followHolderRotation=true;cue.carryEnd=32;
            prop.physics=new PropPhysicsSettings{enabled=true,start=32,end=48};
            app.Stage.Prepare(p);
            app.Seek(30);
            if(!app.PropGuide(prop,out _,out var held))throw new Exception("未找到持物");
            var earlier=new Pose(held.position,held.rotation);
            app.Seek(31);
            var last=new Pose(held.position,held.rotation);
            var velocity=(last.position-earlier.position)*p.fps;
            var turn=last.rotation*Quaternion.Inverse(earlier.rotation);
            app.TakeHandoffRelease(prop,cue);
            PropAnimation.Sample(prop,32,out var released,out var rotation,out _);
            report.releasePositionErrorMM=(released-(last.position+velocity/p.fps)).magnitude*1000;
            report.releaseVelocityError=(velocity-prop.physics.velocity).magnitude;
            report.releaseAngleError=Quaternion.Angle(rotation,turn*last.rotation);
            report.angularSpeed=prop.physics.angularVelocity.magnitude;
            File.WriteAllText(Environment.GetEnvironmentVariable("HANDOFF_ROWS"),JsonUtility.ToJson(report));
            Application.Quit(0);
        }catch(Exception e){Debug.LogException(e);Application.Quit(1);}
    }
}
