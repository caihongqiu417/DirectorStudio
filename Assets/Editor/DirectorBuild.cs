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

        var args = Environment.GetCommandLineArgs();
        int destination = Array.IndexOf(args, "--build-output");
        string output = destination >= 0 && destination + 1 < args.Length
            ? Path.GetFullPath(args[destination + 1])
            : Path.GetFullPath(Path.Combine(Application.dataPath, "../Build/Windows/DirectorStudio.exe"));
        Directory.CreateDirectory(Path.GetDirectoryName(output));
        BuildReport report = BuildPipeline.BuildPlayer(new[] { "Assets/Director.unity" }, output,
            BuildTarget.StandaloneWindows64, BuildOptions.None);
        // totalErrors 会把许可客户端握手之类的引擎噪声也算进去，判据只看构建结果本身。
        Debug.Log("DIRECTOR_BUILD " + report.summary.result + " errors=" + report.summary.totalErrors + " bytes=" + report.summary.totalSize);
        if (report.summary.result != BuildResult.Succeeded) throw new Exception("Windows Player 构建失败");
    }

    public static void VerifySmoothSpline()
    {
        // 1. 单帧手调：精确命中峰值、前后 12 帧平滑归零、零过冲、单调上升与下降
        var single = new System.Collections.Generic.List<(int, Vector3)> { (30, new Vector3(40f, -20f, 10f)) };
        var atPeak = ActorPoseRig.EvaluateSmoothChannel(single, 30f);
        var before = ActorPoseRig.EvaluateSmoothChannel(single, 18f);
        var after = ActorPoseRig.EvaluateSmoothChannel(single, 42f);
        if (Vector3.Distance(atPeak, new Vector3(40f, -20f, 10f)) > 1e-3f) throw new Exception("单帧峰值未精确命中: " + atPeak);
        if (before.magnitude > 1e-4f || after.magnitude > 1e-4f) throw new Exception("单帧边界未归零");
        float prevX = 0f;
        for (int f = 19; f <= 30; f++)
        {
            float x = ActorPoseRig.EvaluateSmoothChannel(single, f).x;
            if (x < prevX - 1e-4f || x > 40.001f) throw new Exception($"单帧上升段非单调或过冲 f={f} x={x}");
            prevX = x;
        }

        // 2. 相邻多帧：平滑串联、严格保形零过冲
        var multi = new System.Collections.Generic.List<(int, Vector3)>
        {
            (20, new Vector3(30f, 0f, 0f)),
            (40, new Vector3(60f, 0f, 0f)),
            (55, new Vector3(15f, 0f, 0f)),
        };
        if (Mathf.Abs(ActorPoseRig.EvaluateSmoothChannel(multi, 20f).x - 30f) > 1e-3f) throw new Exception("多帧 f=20 偏移");
        if (Mathf.Abs(ActorPoseRig.EvaluateSmoothChannel(multi, 40f).x - 60f) > 1e-3f) throw new Exception("多帧 f=40 偏移");
        if (Mathf.Abs(ActorPoseRig.EvaluateSmoothChannel(multi, 55f).x - 15f) > 1e-3f) throw new Exception("多帧 f=55 偏移");
        for (int f = 20; f <= 40; f++)
        {
            float x = ActorPoseRig.EvaluateSmoothChannel(multi, f).x;
            if (x < 29.999f || x > 60.001f) throw new Exception($"多帧区间过冲 f={f} x={x}");
        }

        // 3. 远距多帧：中间自动回落至原动捕，不污染无关动作
        var distant = new System.Collections.Generic.List<(int, Vector3)>
        {
            (10, new Vector3(45f, 0f, 0f)),
            (90, new Vector3(-30f, 0f, 0f)),
        };
        if (ActorPoseRig.EvaluateSmoothChannel(distant, 50f).magnitude > 1e-4f) throw new Exception("远距关键帧中间未回落归零");

        // 4. 角色整体缩放与子轨静音/锁定验证
        var actor = new CastActor { scale = 0f };
        if (Mathf.Abs(actor.Scale - 1f) > 1e-4f) throw new Exception("默认缩放异常");
        actor.scale = 1.35f;
        if (Mathf.Abs(actor.Scale - 1.35f) > 1e-4f) throw new Exception("角色缩放读取异常");
        actor.mutedSubTracks.Add("pose");
        actor.lockedSubTracks.Add("route");
        if (!actor.IsSubTrackMuted("pose") || !actor.IsSubTrackLocked("route")) throw new Exception("子轨静音/锁定异常");

        Debug.Log("VERIFY_SMOOTH_SPLINE_OK peak=" + atPeak + " mid20_40=" + ActorPoseRig.EvaluateSmoothChannel(multi, 30f).x.ToString("0.00"));
    }
}
