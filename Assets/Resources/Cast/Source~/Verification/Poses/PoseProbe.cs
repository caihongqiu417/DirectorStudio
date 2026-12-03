using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using UnityEngine;
using UnityEngine.Rendering;

public static class PoseProbe
{
    [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.AfterSceneLoad)]
    static void Main(){
        string dst=Environment.GetEnvironmentVariable("POSE_PROBE_REPORT");
        if(String.IsNullOrEmpty(dst))return;
        try{Run(dst);Application.Quit(0);}catch(Exception e){Debug.LogException(e);Application.Quit(1);}
    }
    static void Run(string dst){
        Directory.CreateDirectory(dst);RenderSettings.ambientMode=AmbientMode.Flat;RenderSettings.ambientLight=new Color(.39f,.43f,.48f);
        var sun=new GameObject("Key").AddComponent<Light>();sun.type=LightType.Directional;sun.transform.rotation=Quaternion.Euler(33,151,0);
        var records=new List<string>{"actor\tframe\tweight\tleftHandDistanceFromClipMetres\tleftArmRotationFromClipDegrees\tbrow"};
        foreach(var key in new[]{"HarborScholar","Sakurada"}){
            var stage=new GameObject("Stage-"+key).AddComponent<StagePlayback>();var d=new DirectorProject{title="姿势复测 "+key,fps=24,duration=64};
            var a=new CastActor{id="actor",name=key,asset=key};d.actors.Add(a);
            a.actions.Add(new ActionCue{start=0,length=64,blend=0,clip="Walking_A",speed=.7f});
            a.face.Add(new FaceKey{frame=0,brow=.27f,smile=.08f});
            var pose=new ActorPoseKey{id="reach",name="侧身抬手",start=8,fadeIn=8,hold=10,fadeOut=8,weight=.82f};
            pose.joints.Add(new JointOffset{joint="Spine",degrees=new Vector3(-8,12,11)});
            pose.joints.Add(new JointOffset{joint="Head",degrees=new Vector3(5,-13,-4)});
            pose.joints.Add(new JointOffset{joint="LeftUpperArm",degrees=new Vector3(-20,-18,-74)});
            pose.joints.Add(new JointOffset{joint="LeftForearm",degrees=new Vector3(-54,8,-11)});
            pose.joints.Add(new JointOffset{joint="RightUpperArm",degrees=new Vector3(8,12,-18)});
            var shot=new FilmShot{id="fixed"};shot.keys.Add(new CameraKey{position=new Vector3(.35f,1.16f,2.9f),aim=new Vector3(0,1.04f,0),focal=47,focus=3,aperture=11});d.shots.Add(shot);
            stage.Prepare(d);var c=stage.FilmCamera;c.clearFlags=CameraClearFlags.SolidColor;c.backgroundColor=new Color(.14f,.17f,.2f);
            var labels=stage.PoseJointsForActor("actor");if(!pose.joints.All(j=>labels.Contains(j.joint)))throw new Exception("Missing semantic bone "+key);
            Vector3 Ref(string joint){if(!stage.TryGetPoseJoint("actor",joint,out var p,out _))throw new Exception(joint);return p;}
            Quaternion Rot(string joint){stage.TryGetPoseJoint("actor",joint,out _,out var q);return q;}
            int[] times={7,8,12,16,25,29,33,50,16};Vector3 firstPeak=Vector3.zero;
            foreach(int frame in times){
                a.poses.Clear();stage.Evaluate(d,frame);
                Vector3 rest=Ref("LeftHand");var arm=Rot("LeftUpperArm");
                if(frame==16)Capture(c,Path.Combine(dst,key+"-base.png"));
                a.poses.Add(pose);stage.Evaluate(d,frame);float distance=Vector3.Distance(rest,Ref("LeftHand")),rotation=Quaternion.Angle(arm,Rot("LeftUpperArm"));
                var brow=stage.GetComponentsInChildren<SkinnedMeshRenderer>().First(s=>s.sharedMesh.blendShapeCount>=4);
                float actualBrow=-1;
                for(int i=0;i<brow.sharedMesh.blendShapeCount;i++)if(brow.sharedMesh.GetBlendShapeName(i).EndsWith("Fcl_BRW_Surprised"))actualBrow=brow.GetBlendShapeWeight(i);
                records.Add(key+"\t"+frame+"\t"+pose.WeightAt(frame).ToString("F3")+"\t"+distance.ToString("F6")+"\t"+rotation.ToString("F3")+"\t"+actualBrow);
                if(pose.WeightAt(frame)==0 && (distance>.00003f || rotation>.05f))throw new Exception("Residual pose");
                if(frame==16 && firstPeak!=Vector3.zero && Vector3.Distance(firstPeak,Ref("LeftHand"))>.00003f)throw new Exception("Reverse drift");
                if(frame==16){firstPeak=Ref("LeftHand");if(distance<.10f)throw new Exception("Hand did not move");Capture(c,Path.Combine(dst,key+"-peak.png"));}
                if(frame==12)Capture(c,Path.Combine(dst,key+"-enter.png"));
            }
            string json=JsonUtility.ToJson(d,true);File.WriteAllText(Path.Combine(dst,key+".director"),json);
            stage.gameObject.SetActive(false);UnityEngine.Object.Destroy(stage.gameObject);
            var fresh=new GameObject("Reopened").AddComponent<StagePlayback>();var reopened=JsonUtility.FromJson<DirectorProject>(json);
            fresh.Prepare(reopened);fresh.Evaluate(reopened,16);fresh.TryGetPoseJoint("actor","LeftHand",out var replay,out _);
            if(Vector3.Distance(firstPeak,replay)>.00003f)throw new Exception("Reopen drift "+key);
            var rc=fresh.FilmCamera;rc.clearFlags=CameraClearFlags.SolidColor;rc.backgroundColor=new Color(.14f,.17f,.2f);
            Capture(rc,Path.Combine(dst,key+"-reopen.png"));fresh.gameObject.SetActive(false);UnityEngine.Object.Destroy(fresh.gameObject);
        }
        File.WriteAllLines(Path.Combine(dst,"envelopes.tsv"),records);Debug.Log("POSE_ENVELOPE_OK");
    }
    static void Capture(Camera c,string dst){
        var rt=RenderTexture.GetTemporary(700,550,24);var old=RenderTexture.active;c.targetTexture=rt;c.Render();RenderTexture.active=rt;
        var t=new Texture2D(700,550,TextureFormat.RGB24,false);t.ReadPixels(new Rect(0,0,700,550),0,0);t.Apply();File.WriteAllBytes(dst,t.EncodeToPNG());
        UnityEngine.Object.Destroy(t);c.targetTexture=null;RenderTexture.active=old;RenderTexture.ReleaseTemporary(rt);
    }
}

