using System;
using System.IO;
using UnityEditor;
using UnityEditor.Build.Reporting;
using UnityEditor.SceneManagement;
using UnityEngine;

public static class DirectorBuild
{
    public static void Windows()
    {
        PrepareActors.Run();
        var scene = EditorSceneManager.NewScene(NewSceneSetup.EmptyScene, NewSceneMode.Single);
        new GameObject("导演工作台").AddComponent<DirectorApp>();
        EditorSceneManager.SaveScene(scene, "Assets/Director.unity");
        PlayerSettings.companyName = "Director Studio";
        PlayerSettings.productName = "导演片场";
        PlayerSettings.fullScreenMode = FullScreenMode.Windowed;
        PlayerSettings.defaultScreenWidth = 1440;
        PlayerSettings.defaultScreenHeight = 900;
        PlayerSettings.resizableWindow = true;
        PlayerSettings.runInBackground = true;
        PlayerSettings.colorSpace = ColorSpace.Linear;
        AssetDatabase.SaveAssets();

        string output = Path.GetFullPath(Path.Combine(Application.dataPath, "../Build/Windows/DirectorStudio.exe"));
        Directory.CreateDirectory(Path.GetDirectoryName(output));
        BuildReport report = BuildPipeline.BuildPlayer(new[] { "Assets/Director.unity" }, output,
            BuildTarget.StandaloneWindows64, BuildOptions.None);
        Debug.Log("DIRECTOR_BUILD " + report.summary.result + " errors=" + report.summary.totalErrors + " bytes=" + report.summary.totalSize);
        if (report.summary.result != BuildResult.Succeeded || report.summary.totalErrors != 0) throw new Exception("Windows Player 构建失败");
    }
}