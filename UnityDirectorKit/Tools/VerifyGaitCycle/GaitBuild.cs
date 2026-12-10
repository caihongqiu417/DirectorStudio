using System;
using System.IO;
using CinematicDirector;
using UnityEditor;
using UnityEditor.Build.Reporting;
using UnityEditor.SceneManagement;
using UnityEngine;

public static class GaitBuild
{
    public static void Run()
    {
        string path=Environment.GetEnvironmentVariable("GAIT_OUTPUT");
        var info=UnityEditor.PackageManager.PackageInfo.FindForAssembly(typeof(CastWorkbench).Assembly);
        File.WriteAllText(Path.Combine(path,"package.txt"),info.packageId+"\n"+info.resolvedPath);
        if (info.source!=UnityEditor.PackageManager.PackageSource.LocalTarball) throw new Exception("Expected the release tarball");
        var scene=EditorSceneManager.NewScene(NewSceneSetup.EmptyScene);
        new GameObject("Independent gait measurement").AddComponent<GaitProbe>();
        EditorSceneManager.SaveScene(scene,"Assets/Gait.unity");
        var report=BuildPipeline.BuildPlayer(new BuildPlayerOptions {scenes=new[]{"Assets/Gait.unity"},target=BuildTarget.StandaloneWindows64,locationPathName=Path.Combine(path,"Player","Gait.exe")});
        if(report.summary.result!=BuildResult.Succeeded)throw new Exception(report.summary.result.ToString());
    }
}
