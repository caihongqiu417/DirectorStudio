using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using UnityEngine;

internal static class RuntimeChecks
{
    static readonly List<string> passed = new();
    static readonly List<object> recordings = new();
    static readonly JsonSerializerOptions fields = new() { IncludeFields = true };

    static void Check(bool condition, string name)
    {
        if (!condition)
            throw new InvalidOperationException(name);
        passed.Add(name);
    }

    static void Reject(Action action, string name, string expectedMessage)
    {
        try
        {
            action();
        }
        catch (InvalidDataException error)
        {
            Check(error.Message.Contains(expectedMessage), name + " — " + error.Message);
            return;
        }
        throw new InvalidOperationException(name + "：意外接受输入");
    }

    static string Sha256(string path)
    {
        using var file = File.OpenRead(path);
        return Convert.ToHexString(SHA256.HashData(file)).ToLowerInvariant();
    }

    static FaceCaptureCsv ReadRecording(string path, double fps)
    {
        var csv = FaceCaptureCsv.Read(path, fps);
        string name = csv.SourceName;
        Check(csv.SourceHash == Sha256(path), name + "：产品指纹与原始字节一致");
        Check(csv.TimeAt(0) == 0 && csv.Duration == csv.TimeAt(csv.SampleCount - 1),
              name + "：起点归零，持续时间等于最后一个源采样");

        int col = Math.Max(0, Array.IndexOf(csv.Channels, "JawOpen"));
        int first = (csv.SampleCount - 1) / 2;
        int last = Math.Min(first + 1, csv.SampleCount - 1);
        double halfTime = (csv.TimeAt(first) + csv.TimeAt(last)) / 2;
        double halfValue = (csv.ValueAt(first, col) + csv.ValueAt(last, col)) / 2d;
        Check(Math.Abs(csv.Sample(col, halfTime) - halfValue) < 1e-6,
              name + "：相邻源采样的中点权重");
        Check(csv.Sample(col, csv.Duration + 1) == csv.ValueAt(csv.SampleCount - 1, col),
              name + "：超出最后采样时保持末值");
        int publishedRows = csv.SourceHash switch
        {
            "424bf902b436ee7bcb6dc5ef722e13348cd995e7f6d2e510abdebedfcf1b74f6" => 4030, // Alex ROM 3
            "985a5699f1384e41155480b32353d53a8851c9dc7598acf3c26187a8dadfb317" => 3809, // Alex ROM 4
            "9cb57e21a5c8bf69a2ea9d85f76d489c4e6d18fcd97007c9b57bf06f58ab9255" => 486,   // 3D-LEX angry
            _ => 0
        };
        if (publishedRows > 0)
            Check(csv.SampleCount == publishedRows && csv.Channels.Length == 52 && csv.IgnoredColumns.Length == 9,
                  name + "：已知录制的行数、52 个表情与 9 个独立姿态列");
        recordings.Add(new {
            csv.SourceName, csv.SampleCount, csv.Duration, csv.SourceFps, csv.ObservedHz, csv.SourceHash,
            csv.FirstTimecode, csv.LastTimecode, csv.ClampedValues, csv.Channels, csv.IgnoredColumns,
            frames24 = csv.ProjectFrames(0, csv.SampleCount - 1, 24)
        });
        return csv;
    }

    static void CheckBundledRecording(string path)
    {
        var csv = ReadRecording(path, 60);
        Check(csv.SampleCount == 288 && csv.SourceHash == "5fc21cdcdf0534bf783a80279a6003f402d070ba2daeb94bcc98c1ad0d8dcb37",
              "手册原件：288 行与已发布指纹");
        Check(csv.Channels.Length == 52, "手册原件：52 个 ARKit 表情源");
        string[] axes = { "HeadYaw", "HeadPitch", "HeadRoll", "LeftEyeYaw", "LeftEyePitch", "LeftEyeRoll",
                          "RightEyeYaw", "RightEyePitch", "RightEyeRoll" };
        Check(csv.IgnoredColumns.SequenceEqual(axes), "手册原件：独立略过头与眼球的九列姿态");
        Check(csv.FirstTimecode == "16:57:18:37.738" && csv.LastTimecode == "16:57:28:11.659",
              "手册原件：保留两端分数帧时间码");
        Check(Math.Abs(csv.Duration - 9.56535) < 1e-8 && Math.Abs(csv.ObservedHz - 30) < .01,
              "手册原件：60 时基下实长 9.56535 秒，实测约 30 Hz");
        Check(csv.ProjectFrames(0, 287, 24) == 231, "手册原件：24 fps 包含末值共 231 作品帧");
        int left = Array.IndexOf(csv.Channels, "EyeBlinkLeft");
        int right = Array.IndexOf(csv.Channels, "EyeBlinkRight");
        Check(Math.Abs(csv.ValueAt(52, right) - .9455734491) < 1e-6 &&
              Math.Abs(csv.ValueAt(52, left) - .0115830731) < 1e-6, "手册原件：源行 52 的右眼闭合");
        Check(Math.Abs(csv.ValueAt(131, left) - .8432515860) < 1e-6 &&
              Math.Abs(csv.ValueAt(131, right) - .0046020588) < 1e-6, "手册原件：源行 131 的左眼闭合");
    }

    static void CheckReplacementAndMedia(string temp)
    {
        const string text = "Timecode,EyeBlinkLeft,EyeBlinkRight\n00:00:00:00,0,1\n00:00:00:30,.5,.5\n00:00:01:00,1,0";
        var capture = FaceCaptureCsv.Parse(text, 60, "eyes.csv");
        var actor = new CastActor { id = "actor" };
        var app = new DirectorApp();
        app.Project.actors.Add(actor);
        var left = new FaceCaptureBinding { source = "EyeBlinkLeft", target = "L" };
        var right = new FaceCaptureBinding { source = "EyeBlinkRight", target = "R" };
        bool Apply(FaceCaptureBinding[] bindings, int first, int last, int start, int end) =>
            app.ApplyFaceCapture(actor.id, capture, bindings, first, last, start, end, out _);

        Check(Apply(new[] { left, right }, 0, 2, 10, 100) && app.Project.duration == 35 && app.Edits == 1,
              "一次提交写入双眼，延展到作品第 34 帧");
        var leftCurve = actor.faceCurves.Single(c => c.target == "L");
        var rightCurve = actor.faceCurves.Single(c => c.target == "R");
        string rightBefore = JsonSerializer.Serialize(rightCurve, fields);
        leftCurve.spans[0].gain = 1.15f;
        float old15 = leftCurve.spans[0].Sample(15);
        float old20 = leftCurve.spans[0].Sample(20);

        Check(Apply(new[] { left }, 2, 2, 16, 25), "一条源采样可覆盖一个作品帧");
        Check(leftCurve.spans.Count == 3 && leftCurve.TryEvaluate(16, out var value) && value == 1,
              "旧片段在替换帧两侧分开，中间为新值");
        Check(leftCurve.TryEvaluate(15, out value) && value == old15 &&
              leftCurve.TryEvaluate(20, out value) && value == old20, "两侧原采样及增益保留");
        Check(!leftCurve.TryEvaluate(9, out _) && !leftCurve.TryEvaluate(35, out _), "录制范围之外没有表情覆盖");
        Check(JsonSerializer.Serialize(rightCurve, fields) == rightBefore, "右眼整条曲线保持逐字段一致");
        var duplicate = new FaceCaptureBinding { source = "EyeBlinkRight", target = "L" };
        string before = JsonSerializer.Serialize(app.Project, fields);
        Check(!Apply(new[] { left, duplicate }, 0, 2, 0, 100) && app.Edits == 2 &&
              JsonSerializer.Serialize(app.Project, fields) == before, "拒绝两列写同一目标，保留整个工程");

        string project = Path.Combine(temp, "work", "eyes.director");
        FaceCaptureMedia.Save(app.Project, project, null);
        string relative = FaceCaptureMedia.Relative(capture.SourceHash);
        string original = Path.Combine(Path.GetDirectoryName(project), relative);
        Application.persistentDataPath = Path.Combine(temp, "receiver");
        FaceCaptureMedia.Reopen(app.Project, project);
        string received = Path.Combine(Application.persistentDataPath, "面捕缓存", capture.SourceHash + ".csv");
        Check(File.ReadAllText(original) == text && Sha256(received) == capture.SourceHash,
              "原始录制逐字节随工程保存，在新缓存中恢复");
        File.AppendAllText(original, "changed");
        Reject(() => FaceCaptureMedia.Reopen(app.Project, project), "附件损坏时拒绝已缓存的工程", "指纹不符");
    }

    static void CheckClockAndErrors()
    {
        const double ntsc = 30000d / 1001;
        FaceCaptureCsv Clock(string first, string last, double fps) =>
            FaceCaptureCsv.Parse($"Timecode,JawOpen\n{first},0\n{last},1", fps);
        Check(Math.Abs(Clock("23:59:59:59", "00:00:00:01", 60).Duration - 2d / 60) < 1e-9,
              "60 fps 时间码跨午夜后前进两帧");
        Check(Math.Abs(Clock("00:00:59;29", "00:01:00;02", ntsc).Duration - 1 / ntsc) < 1e-9,
              "29.97 drop-frame 跨过被跳过的帧号，实长一帧");
        Check(FaceCaptureCsv.Parse("JawOpen\n.1\n.25", 24, useTimecode: false).Duration == 1d / 24,
              "无时间码时按行等距读取");

        void RejectCsv(string text, double fps, string name, string message) =>
            Reject(() => FaceCaptureCsv.Parse(text, fps), name, message);
        RejectCsv("Timecode,JawOpen\n00:01:00;00,0", ntsc, "丢帧时间码不可引用跳过的帧号", "已跳过的帧号");
        RejectCsv("Timecode,JawOpen\n00:00:00:04,0\n00:00:00:03,.2", 60, "源时间不允许倒退", "倒退");
        RejectCsv("Timecode,JawOpen,JawOpen\n00:00:00:00,0,0", 60, "不接受重复源列", "重复列名");
        RejectCsv("Timecode,JawOpen\n00:00:00:01,NaN", 60, "不接受 NaN", "不是有限数值");
        RejectCsv("Timecode,JawOpen\n00:00:00:01,Inf", 60, "不接受 Inf", "不是有限数值");
        RejectCsv("Timecode,JawOpen\n00:00:00:01,0,0", 60, "数据行列数必须与表头一致", "列数与表头不同");
    }

    static void Main(string[] args)
    {
        Console.OutputEncoding = new UTF8Encoding(false);
        Application.persistentDataPath = Path.Combine(args[0], "author");
        CheckBundledRecording(args[1]);
        CheckReplacementAndMedia(args[0]);
        CheckClockAndErrors();
        double fps = double.Parse(args[2], CultureInfo.InvariantCulture);
        foreach (string file in args.Skip(3))
            ReadRecording(file, fps);
        Console.WriteLine(JsonSerializer.Serialize(new { passed = passed.Count, checks = passed, recordings }));
    }
}
