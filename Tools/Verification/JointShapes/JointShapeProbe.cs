using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using UnityEngine;

public sealed class JointShapeProbe:MonoBehaviour
{
    [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.AfterSceneLoad)]
    static void Begin()
    {
        if(Array.IndexOf(Environment.GetCommandLineArgs(),"--joint-shape-qa")>=0)new GameObject("关节修形验证").AddComponent<JointShapeProbe>();
    }
    IEnumerator Start()
    {
        yield return null;
        try { Run();Application.Quit(); }catch(Exception ex){Debug.LogException(ex);Application.Quit(1);}
    }
    [Serializable] class Reading
    {
        public string test;public int frame;public float bend,contribution,biceps,wrist;
        public Vector3 upper,elbow,tip;
    }
    [Serializable] class Report
    {
        public List<Reading> frames=new List<Reading>();
        public float maximumSkinChangeM,reverseSkinErrorM,disabledJointDifferenceM;
        public int meshVertices,changedVertices;public float disabledJointRotationDegrees;
    }
    static void Check(bool ok,string message){if(!ok)throw new InvalidOperationException(message);}
    static void Run()
    {
        var app=UnityEngine.Object.FindFirstObjectByType<DirectorApp>();var outDir=Environment.GetEnvironmentVariable("DIRECTOR_JOINT_SHAPE_PROOF");
        Directory.CreateDirectory(outDir);var report=new Report();
        JointShapeDriver Rule()=>app.Project.actors[0].shapeDrivers[0];
        SkinnedMeshRenderer Skin()=>app.GetComponentsInChildren<SkinnedMeshRenderer>().First(r=>r.sharedMesh.GetBlendShapeIndex("BicepsFlex")>=0);
        Vector3[] MeshPositions()
        {
            var clone=new Mesh();Skin().BakeMesh(clone,true);
            var result=clone.vertices;var mat=Skin().transform.localToWorldMatrix;
            for(int i=0;i<result.Length;i++)result[i]=mat.MultiplyPoint3x4(result[i]);
            Destroy(clone);return result;
        }
        Reading Read(string test,int frame)
        {
            app.Seek(frame);var rig=app.Stage.JointShapes("arm");var s=Skin();
            Check(rig!=null&&rig.pivots.Length==1,"Fixture must have one eligible bend");
            Check(rig.Measure(Rule(),out float angle,out float driver),"Invalid bound source");
            var result=new Reading{test=test,frame=frame,bend=angle,contribution=driver,biceps=s.GetBlendShapeWeight(0),wrist=s.GetBlendShapeWeight(1),
                upper=s.bones[0].position,elbow=s.bones[1].position,tip=s.bones[2].position};report.frames.Add(result);
            Check(Mathf.Abs(result.wrist-42)<.005f,"Manual second shape lost");return result;
        }
        var rest=Read("neutral",0);Check(rest.bend<.1f&&Mathf.Abs(rest.biceps-10)<.01f,"Unexpected rest");
        var mid=Read("bend",12);Check(mid.bend>31&&mid.bend<33&&mid.contribution>0&&mid.contribution<.82f,"Rising section");
        var peak=Read("peak",24);var bent=MeshPositions();var rotations=Skin().bones.Select(b=>b.rotation).ToArray();
        Check(Mathf.Abs(peak.bend-105)<.05f&&Mathf.Abs(peak.biceps-92)<.01f,"Unexpected peak");
        app.Edit("禁用驱动",()=>Rule().enabled=false);
        var off=Read("disabled",24);var neutral=MeshPositions();
        Check(Mathf.Abs(off.biceps-10)<.01f,"Manual base of same shape lost");
        report.disabledJointDifferenceM=Mathf.Max(Vector3.Distance(peak.upper,off.upper),Mathf.Max(Vector3.Distance(peak.elbow,off.elbow),Vector3.Distance(peak.tip,off.tip)));
        for(int i=0;i<rotations.Length;i++)report.disabledJointRotationDegrees=Mathf.Max(report.disabledJointRotationDegrees,Quaternion.Angle(rotations[i],Skin().bones[i].rotation));
        report.meshVertices=bent.Length;
        for(int i=0;i<bent.Length;i++)
        {
            float d=Vector3.Distance(bent[i],neutral[i]);report.maximumSkinChangeM=Mathf.Max(d,report.maximumSkinChangeM);
            if(d>.001f)report.changedVertices++;
        }
        Check(report.maximumSkinChangeM>.05f&&report.disabledJointDifferenceM<1e-6f&&report.disabledJointRotationDegrees<.03f,"Mesh or pose comparison failed");
        app.Undo();var undo=Read("undo",24);Check(Mathf.Abs(undo.biceps-92)<.01f,"Undo failed");
        app.Redo();var redo=Read("redo",24);Check(Mathf.Abs(redo.biceps-10)<.01f,"Redo failed");
        app.Undo();Read("later",39);Read("reverse",24);var reverse=MeshPositions();
        for(int i=0;i<bent.Length;i++)report.reverseSkinErrorM=Mathf.Max(report.reverseSkinErrorM,Vector3.Distance(reverse[i],bent[i]));
        Check(report.reverseSkinErrorM<1e-6f,"Reverse drift");
        app.Edit("降低修形强度",()=>Rule().strength=.46f);
        string path=Path.Combine(outDir,"调整后重开.director");app.SavePath(path);app.OpenPath(path);
        var reopened=Read("save-reopen",24);Check(Mathf.Abs(reopened.biceps-56)<.02f,"Saved strength or manual base lost");
        File.WriteAllText(Path.Combine(outDir,"关节与网格实测.json"),JsonUtility.ToJson(report,true));
        Debug.Log("JOINT_SHAPE_PASS vertices="+bent.Length+" max="+report.maximumSkinChangeM+"m");
    }
}
