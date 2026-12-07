using System;
using System.IO;
using UnityEditor;
using UnityEditor.Build.Reporting;
using UnityEngine;

public static class DirectorBuild
{
    public static void Windows()
    {
        PrepareActors.Run();
        // 面板资产引着主题样式表，构建前刷一次，换主题时不会留下失效引用。
        DirectorPanelAsset.Create();
        // 入口场景随源码保存。重复构建直接使用它，保留工作台对象与组件的文件编号。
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
        // totalErrors 会把许可客户端握手之类的引擎噪声也算进去，判据只看构建结果本身。
        Debug.Log("DIRECTOR_BUILD " + report.summary.result + " errors=" + report.summary.totalErrors + " bytes=" + report.summary.totalSize);
        if (report.summary.result != BuildResult.Succeeded) throw new Exception("Windows Player 构建失败");
    }
}
