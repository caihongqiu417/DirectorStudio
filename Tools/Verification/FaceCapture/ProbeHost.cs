using System;
using System.Collections.Generic;

// 产品的曲线写入只用到这些宿主成员。一次 Edit 计作一次提交。
// 真正的演员网格、文件选择窗口、撤销与重做由同目录的 player_ui.py 验证。
namespace UnityEngine
{
    public static class Application
    {
        public static string persistentDataPath;
    }

    public static class Mathf
    {
        public static float Clamp01(float value) => Math.Clamp(value, 0, 1);
        public static float Lerp(float a, float b, float t) => a + (b - a) * Clamp01(t);
    }
}

public sealed class DirectorProject
{
    public List<CastActor> actors = new();
    public int fps = 24;
    public int duration = 3;

    public static string Id() => Guid.NewGuid().ToString("N");
}

public sealed class CastActor
{
    public string id;
    public List<FaceCaptureCurve> faceCurves = new();
}

public sealed class ProbeStage
{
    public string[] FaceCaptureAtomic(string actor, string target)
    {
        return actor == "actor" && (target == "L" || target == "R")
            ? new[] { target } : Array.Empty<string>();
    }
}

public sealed partial class DirectorApp
{
    public DirectorProject Project = new();
    public ProbeStage Stage = new();
    public bool Exporting;
    public bool Tracing;
    public int Edits;

    public void Edit(string name, Action edit)
    {
        edit();
        Edits++;
    }
}
