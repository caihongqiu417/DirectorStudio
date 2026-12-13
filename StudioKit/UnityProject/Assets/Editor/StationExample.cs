using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.SceneManagement;
using System;
using System.IO;
using Newtonsoft.Json.Linq;
using SkillStudio;

public static class StationExample
{
    const string PathName="Assets/Station.unity";
    [MenuItem("Tools/Director Studio/Run Station")]
    public static void Run(){
        if(EditorApplication.isPlaying || !EditorSceneManager.SaveCurrentModifiedScenesIfUserWantsTo())return;
        EditorSceneManager.OpenScene(PathName);
        EditorApplication.isPlaying=true;
    }
    static TextAsset Source(string name)=>AssetDatabase.LoadAssetAtPath<TextAsset>("Assets/Resources/"+name+".json");
    public static void Create(){
        if(!Application.isBatchMode || File.Exists(PathName))throw new InvalidOperationException("Only generate a new sample once.");
        var scene=EditorSceneManager.NewScene(NewSceneSetup.DefaultGameObjects,NewSceneMode.Single);
        var c=Camera.main; c.transform.position=new Vector3(0,3.4f,6.5f);
        c.transform.LookAt(new Vector3(0,1.1f,-.5f));
        c.fieldOfView=44;
        var demo=new GameObject("Director Studio").AddComponent<StationDemo>();
        demo.world=Source("world"); demo.samples=Source("samples"); demo.report=Source("report");
        demo.rehearsal=Source("npc.take"); demo.dialogue=Source("performance.npc"); demo.skill=Source("impact");
        var mat=new Material(Shader.Find("Sprites/Default"));
        AssetDatabase.CreateAsset(mat,"Assets/Rope.mat"); demo.lineMaterial=mat;
        if(!EditorSceneManager.SaveScene(scene,PathName))throw new InvalidOperationException("Save failed");
        EditorBuildSettings.scenes=new[]{new EditorBuildSettingsScene(PathName,true)};
        AssetDatabase.SaveAssets();
        Verify();
    }
    [MenuItem("Tools/Director Studio/Verify Inputs")]
    public static void Verify(){
        var samples=JArray.Parse(Source("samples").text);
        var take=JsonUtility.FromJson<NpcSandbox.Unity.Take>(Source("npc.take").text);
        if(samples.Count!=take.frames || take.fps!=30 || take.cues.Length!=6)throw new InvalidDataException();
        for(int i=0;i<samples.Count;i++)
            if((int)samples[i]["tick"]!=i || ((JArray)samples[i]["vertices"]).Count!=17)throw new InvalidDataException("Bad sample "+i);
        using(var rt=new SkillRuntime(Source("impact").text)){
            for(int f=0;f<=60;f++)rt.Sample((double)f/rt.Fps,rt.Actors[0].pos.World+Vector3.up*1.1f);
            Debug.Log("STATION_VERIFY frames="+samples.Count+" cues="+take.cues.Length+" contacts="+rt.ContactCount);
        }
    }
}
