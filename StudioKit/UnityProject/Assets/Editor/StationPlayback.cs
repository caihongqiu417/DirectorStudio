using System;
using System.IO;
using UnityEngine;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine.SceneManagement;
using NpcSandbox.Unity;
using Zaojing;

[InitializeOnLoad]
public static class StationPlayback
{
    const string ScenePath="Assets/Station.unity";
    const string Test="StudioKit.Test";
    const string Seen="StudioKit.SampleShown";
    static int phase;
    static double since;
    static StationPlayback()
    {
        if(SessionState.GetBool(Test,false)) EditorApplication.update+=Check;
        else if(!Application.isBatchMode && !SessionState.GetBool(Seen,false))
            EditorApplication.delayCall+=()=>{
                SessionState.SetBool(Seen,true);
                var scene=SceneManager.GetActiveScene();
                if(!EditorApplication.isPlayingOrWillChangePlaymode && SceneManager.sceneCount==1 &&
                   !scene.isDirty && string.IsNullOrEmpty(scene.path) && File.Exists(ScenePath))
                    EditorSceneManager.OpenScene(ScenePath);
            };
    }
    public static void VerifyPlayback()
    {
        if(!Application.isBatchMode)throw new InvalidOperationException("Batch mode required");
        StationExample.Verify();
        EditorSceneManager.OpenScene(ScenePath);
        SessionState.SetBool(Test,true);
        EditorApplication.update-=Check;
        EditorApplication.update+=Check;
        EditorApplication.isPlaying=true;
    }
    static void Check()
    {
        if(since==0)since=EditorApplication.timeSinceStartup;
        try{
            if(EditorApplication.timeSinceStartup-since>80)throw new TimeoutException("Playback did not complete");
            if(!EditorApplication.isPlaying)return;
            var demo=UnityEngine.Object.FindObjectOfType<StationDemo>();
            if(!demo || !demo.GetComponent<NpcPlayer>())return;
            if(phase==0 && demo.completed){
                var line=UnityEngine.Object.FindObjectOfType<LineRenderer>();
                Debug.Log($"STATION_ACTUAL frame={demo.currentFrame} cues={demo.cueCount} line={line?.positionCount} map={UnityEngine.Object.FindObjectsOfType<ZaojingItem>().Length}");
                if(demo.currentFrame!=175 || demo.cueCount!=6 || line==null || line.positionCount!=17 ||
                    UnityEngine.Object.FindObjectsOfType<ZaojingItem>().Length!=2)throw new InvalidDataException("Rehearsal mismatch");
                Debug.Log("STATION_PLAY map=2 cues=6 rope=17 frame=175");
                demo.SendMessage("Play",2);
                phase=1;
            } else if(phase==1 && demo.currentFrame==60){
                if(demo.contacts!=1)throw new InvalidDataException("Contact mismatch");
                Debug.Log("STATION_NATIVE firstSlotContacts=1");
                demo.SendMessage("Play",1);
                phase=2;
            } else if(phase==2 && demo.completed){
                if(demo.cueCount!=6)throw new InvalidDataException("Dialogue mismatch");
                Debug.Log("STATION_PASS dialogueCues=6");
                Exit(0);
            }
        } catch(Exception e){Debug.LogException(e); Exit(1);}
    }
    static void Exit(int code)
    {
        SessionState.EraseBool(Test);
        EditorApplication.update-=Check;
        EditorApplication.Exit(code);
    }
}

