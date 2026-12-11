using System;
using System.Collections.Generic;
using System.Linq;
using UnityEngine;

/// <summary>
/// 参考 Motus AI MotionBlink 的智能曲线分析与局部抽帧器：
/// 01｜只留下需要的关键帧：分析动画曲线二阶导（曲率极值与发力拐点），清理高频微抖动，用 Ramer-Douglas-Peucker 精简冗余帧；
/// 02｜动作意图不变，手 K 更顺手：支持从满帧动捕/程序步态/对战轨迹中提取关键帧，或对已有密集 K 帧去冗余；
/// 03｜支持局部抽帧：可指定局部帧区间 [startFrame, endFrame] 与目标控制器（全身/上半身+质心/仅质心走位/单骨骼/物件）；
/// 04｜自定义抽帧强度（0%–100%，推荐 35%）与一键恢复原动画。
/// </summary>
public static class MotionBlinkDecimator
{
    public static readonly string[] Scopes = { "upper_com", "all", "com_route", "joint", "prop" };

    public static string ScopeLabel(string scope)
    {
        switch (scope)
        {
            case "all": return "全身姿态 + 质心 + 走位";
            case "com_route": return "仅质心与走位轨迹";
            case "joint": return "仅当前选中骨骼";
            case "prop": return "当前选中场景物件";
            default: return "上半身姿态 + 质心（推荐）";
        }
    }

    static readonly string[] UpperAndComJoints =
    {
        "Spine", "Chest", "Head",
        "LeftUpperArm", "LeftForearm", "RightUpperArm", "RightForearm"
    };

    static readonly string[] AllBodyJoints =
    {
        "Spine", "Chest", "Head",
        "LeftUpperArm", "LeftForearm", "RightUpperArm", "RightForearm",
        "LeftThigh", "LeftShin", "RightThigh", "RightShin"
    };

    public struct Report
    {
        public int startFrame, endFrame;
        public float strengthPercent;
        public int beforeCount, afterCount, jitterCleaned;
        public int[] retainedFrames;
        public string summary;
    }

    sealed class ActorBackup
    {
        public string actorJson;
    }

    static readonly Dictionary<string, string> actorBackups = new Dictionary<string, string>();
    static readonly Dictionary<string, string> propBackups = new Dictionary<string, string>();

    public static bool CanRestoreActor(string actorId) => !string.IsNullOrEmpty(actorId) && actorBackups.ContainsKey(actorId);
    public static bool CanRestoreProp(string propId) => !string.IsNullOrEmpty(propId) && propBackups.ContainsKey(propId);

    public static void SaveActorBackup(CastActor actor)
    {
        if (actor == null || string.IsNullOrEmpty(actor.id)) return;
        actorBackups[actor.id] = JsonUtility.ToJson(actor);
    }

    public static bool RestoreActor(CastActor actor)
    {
        if (actor == null || !actorBackups.TryGetValue(actor.id, out string json)) return false;
        var saved = JsonUtility.FromJson<CastActor>(json);
        if (saved == null) return false;
        actor.poses = saved.poses ?? new List<ActorPoseKey>();
        actor.path = saved.path ?? new List<MoveKey>();
        return true;
    }

    public static void SavePropBackup(StageProp prop)
    {
        if (prop == null || string.IsNullOrEmpty(prop.id)) return;
        propBackups[prop.id] = JsonUtility.ToJson(prop);
    }

    public static bool RestoreProp(StageProp prop)
    {
        if (prop == null || !propBackups.TryGetValue(prop.id, out string json)) return false;
        var saved = JsonUtility.FromJson<StageProp>(json);
        if (saved == null) return false;
        prop.motion = saved.motion ?? new List<PropTransformKey>();
        return true;
    }

    /// <summary>
    /// 对指定演员在局部区间 [startFrame, endFrame] 执行 MotionBlink 智能抽帧。
    /// 若该区间尚未手 K 关键帧，则自动从当前满帧动画采样曲线并提取精简关键帧，使满帧动作立即变为可手 K 状态。
    /// </summary>
    public static Report ExecuteForActor(DirectorApp app, CastActor actor, int startFrame, int endFrame,
        float strengthPercent, string scope, string selectedJoint)
    {
        var project = app.Project;
        int duration = Mathf.Max(2, project.duration);
        startFrame = Mathf.Clamp(startFrame, 0, duration - 2);
        endFrame = Mathf.Clamp(endFrame, startFrame + 1, duration - 1);
        strengthPercent = Mathf.Clamp(strengthPercent, 0f, 95f);

        SaveActorBackup(actor);
        int span = endFrame - startFrame + 1;

        string[] targetJoints = scope == "joint" && !string.IsNullOrEmpty(selectedJoint)
            ? new[] { selectedJoint }
            : scope == "all"
                ? AllBodyJoints
                : scope == "com_route"
                    ? Array.Empty<string>()
                    : UpperAndComJoints;

        // 1. 逐帧采样区间内的实际曲线特征向量（含走位、质心高低/偏移与目标骨骼解剖转角）
        var samples = new float[span][];
        var jointSamples = new Vector3[span, targetJoints.Length];
        var comSamples = new Vector3[span];
        var routePos = new Vector3[span];
        var routeYaw = new float[span];

        int savedFrame = app.Frame;
        for (int i = 0; i < span; i++)
        {
            int f = startFrame + i;
            app.Stage.Evaluate(project, f);
            StagePlayback.Route(actor, f, out routePos[i], out routeYaw[i]);

            Vector3 pelvisWorld = routePos[i];
            if (app.Stage.TryGetPoseJoint(actor.id, "Pelvis", out var pw, out _)) pelvisWorld = pw;
            Vector3 localPelvis = Quaternion.Euler(0f, -routeYaw[i], 0f) * (pelvisWorld - routePos[i]);
            comSamples[i] = localPelvis;

            int dim = 4 + targetJoints.Length * 3;
            var vec = new float[dim];
            vec[0] = routePos[i].x * 12f;
            vec[1] = routePos[i].z * 12f;
            vec[2] = routeYaw[i] * 0.25f;
            vec[3] = localPelvis.y * 25f;

            for (int j = 0; j < targetJoints.Length; j++)
            {
                Vector3 euler = app.Stage.ReadJointAnatomicalEuler(actor.id, targetJoints[j]);
                jointSamples[i, j] = euler;
                vec[4 + j * 3 + 0] = euler.x * 0.35f;
                vec[4 + j * 3 + 1] = euler.y * 0.35f;
                vec[4 + j * 3 + 2] = euler.z * 0.35f;
            }
            samples[i] = vec;
        }

        // Neutral 基准质心高取区间首尾平均，抽出的质心偏移表达相对基准的起伏与倾移
        Vector3 baseCom = (comSamples[0] + comSamples[span - 1]) * 0.5f;

        // 2. 清理细小高频抖动（连续两帧方向反转且幅度小于阈值的毛刺）
        int jitterCleaned = CleanMicroJitter(samples, jointSamples, comSamples, strengthPercent);

        // 3. 用 Ramer-Douglas-Peucker + 速度极值拐点分析选出保留帧
        var keepIndices = SelectKeyframes(samples, strengthPercent);
        var retainedFrames = keepIndices.Select(idx => startFrame + idx).ToArray();

        // 4. 更新局部区间内的关键帧（区间外保持原样）
        if (actor.poses == null) actor.poses = new List<ActorPoseKey>();
        int existingInWindow = actor.poses.Count(k => k.start >= startFrame && k.start <= endFrame);
        int beforeCount = existingInWindow >= 3 ? existingInWindow : span;

        if (scope != "com_route" || existingInWindow > 0)
        {
            // 移除区间内旧的抽帧或同作用域手调键，保留区间外的所有关键帧
            actor.poses.RemoveAll(k => k.start >= startFrame && k.start <= endFrame &&
                (scope != "joint" || (k.joints != null && k.joints.Count == 1 && k.joints[0].joint == selectedJoint)));

            for (int k = 0; k < keepIndices.Count; k++)
            {
                int idx = keepIndices[k];
                int frame = startFrame + idx;
                int nextFrame = k + 1 < keepIndices.Count ? startFrame + keepIndices[k + 1] : endFrame + 1;
                int gap = Mathf.Max(1, nextFrame - frame);

                var comDelta = comSamples[idx] - baseCom;
                comDelta.x = Mathf.Clamp(comDelta.x, -0.18f, 0.18f);
                comDelta.y = Mathf.Clamp(comDelta.y, -0.16f, 0.16f);
                comDelta.z = Mathf.Clamp(comDelta.z, -0.18f, 0.18f);

                var key = new ActorPoseKey
                {
                    id = DirectorProject.Id(),
                    name = "MB精修 " + frame + "f",
                    start = frame,
                    fadeIn = k == 0 ? Mathf.Min(2, gap / 3) : 1,
                    hold = Mathf.Max(1, gap - 2),
                    fadeOut = Mathf.Max(1, gap / 2),
                    weight = 1f,
                    pace = 1f,
                    pelvisOffset = comDelta
                };

                for (int j = 0; j < targetJoints.Length; j++)
                {
                    // 取该保留帧相对区间平均姿态的关键转角偏置，便于玩家直接在视口中基于此关键帧微调
                    Vector3 baseAngle = Vector3.Lerp(jointSamples[0, j], jointSamples[span - 1, j], idx / (float)Mathf.Max(1, span - 1));
                    Vector3 detailDelta = new Vector3(
                        Mathf.DeltaAngle(baseAngle.x, jointSamples[idx, j].x),
                        Mathf.DeltaAngle(baseAngle.y, jointSamples[idx, j].y),
                        Mathf.DeltaAngle(baseAngle.z, jointSamples[idx, j].z));
                    key.joints.Add(new JointOffset
                    {
                        joint = targetJoints[j],
                        degrees = detailDelta * 0.45f
                    });
                }
                actor.poses.Add(key);
            }
            actor.poses.Sort((a, b) => a.start.CompareTo(b.start));
        }

        // 若包含走位轨迹抽帧（all 或 com_route），同步精简区间内的走位关键帧
        if ((scope == "all" || scope == "com_route") && actor.path != null && actor.path.Count > 2)
        {
            var outside = actor.path.Where(k => k.frame < startFrame || k.frame > endFrame).ToList();
            foreach (int idx in keepIndices)
            {
                int f = startFrame + idx;
                outside.Add(new MoveKey
                {
                    frame = f,
                    position = routePos[idx],
                    yaw = routeYaw[idx],
                    ease = true
                });
            }
            outside.Sort((a, b) => a.frame.CompareTo(b.frame));
            actor.path = outside;
        }

        app.Stage.Evaluate(project, savedFrame);
        int afterCount = retainedFrames.Length;
        float ratio = beforeCount > 0 ? (1f - afterCount / (float)beforeCount) * 100f : 0f;
        string summary = $"MotionBlink 局部抽帧 [{startFrame}–{endFrame}f · 强度 {strengthPercent:0}%]：{beforeCount} 帧 → {afterCount} 个关键帧（精简 {Mathf.Max(0f, ratio):0}%，滤除微抖动 {jitterCleaned} 处）";
        Debug.Log($"MOTION_BLINK target={actor.name} range={startFrame}-{endFrame} strength={strengthPercent:0} scope={scope} before={beforeCount} after={afterCount} jitter={jitterCleaned} frames={string.Join(",", retainedFrames)}");

        return new Report
        {
            startFrame = startFrame,
            endFrame = endFrame,
            strengthPercent = strengthPercent,
            beforeCount = beforeCount,
            afterCount = afterCount,
            jitterCleaned = jitterCleaned,
            retainedFrames = retainedFrames,
            summary = summary
        };
    }

    /// <summary>对场景物件在局部区间 [startFrame, endFrame] 执行 MotionBlink 变换关键帧抽帧。</summary>
    public static Report ExecuteForProp(DirectorApp app, StageProp prop, int startFrame, int endFrame, float strengthPercent)
    {
        var project = app.Project;
        int duration = Mathf.Max(2, project.duration);
        startFrame = Mathf.Clamp(startFrame, 0, duration - 2);
        endFrame = Mathf.Clamp(endFrame, startFrame + 1, duration - 1);
        strengthPercent = Mathf.Clamp(strengthPercent, 0f, 95f);

        SavePropBackup(prop);
        int span = endFrame - startFrame + 1;
        var samples = new float[span][];
        var positions = new Vector3[span];
        var rotations = new Vector3[span];
        var scales = new Vector3[span];

        for (int i = 0; i < span; i++)
        {
            int f = startFrame + i;
            PropAnimation.SampleEuler(prop, f, out positions[i], out rotations[i], out scales[i]);
            samples[i] = new[]
            {
                positions[i].x * 15f, positions[i].y * 15f, positions[i].z * 15f,
                rotations[i].x * 0.25f, rotations[i].y * 0.25f, rotations[i].z * 0.25f
            };
        }

        int jitter = 0;
        for (int i = 1; i < span - 1; i++)
        {
            for (int d = 0; d < samples[i].Length; d++)
            {
                float d0 = samples[i][d] - samples[i - 1][d];
                float d1 = samples[i + 1][d] - samples[i][d];
                if (d0 * d1 < 0f && Mathf.Abs(d0) < 0.15f && Mathf.Abs(d1) < 0.15f)
                {
                    samples[i][d] = (samples[i - 1][d] + samples[i + 1][d]) * 0.5f;
                    jitter++;
                }
            }
        }

        var keepIndices = SelectKeyframes(samples, strengthPercent);
        var retainedFrames = keepIndices.Select(idx => startFrame + idx).ToArray();

        if (prop.motion == null) prop.motion = new List<PropTransformKey>();
        int existing = prop.motion.Count(k => k.frame >= startFrame && k.frame <= endFrame);
        int beforeCount = existing >= 3 ? existing : span;

        prop.motion.RemoveAll(k => k.frame >= startFrame && k.frame <= endFrame);
        foreach (int idx in keepIndices)
        {
            prop.motion.Add(new PropTransformKey
            {
                frame = startFrame + idx,
                position = positions[idx],
                rotation = rotations[idx],
                scale = scales[idx],
                curve = "Smooth"
            });
        }
        prop.motion.Sort((a, b) => a.frame.CompareTo(b.frame));

        int afterCount = retainedFrames.Length;
        float ratio = beforeCount > 0 ? (1f - afterCount / (float)beforeCount) * 100f : 0f;
        string summary = $"物件抽帧 [{startFrame}–{endFrame}f · 强度 {strengthPercent:0}%]：{beforeCount} 帧 → {afterCount} 个关键帧（精简 {Mathf.Max(0f, ratio):0}%）";
        Debug.Log($"MOTION_BLINK prop={prop.name} range={startFrame}-{endFrame} strength={strengthPercent:0} before={beforeCount} after={afterCount} frames={string.Join(",", retainedFrames)}");

        return new Report
        {
            startFrame = startFrame,
            endFrame = endFrame,
            strengthPercent = strengthPercent,
            beforeCount = beforeCount,
            afterCount = afterCount,
            jitterCleaned = jitter,
            retainedFrames = retainedFrames,
            summary = summary
        };
    }

    static int CleanMicroJitter(float[][] samples, Vector3[,] jointSamples, Vector3[] comSamples, float strengthPercent)
    {
        int span = samples.Length;
        if (span < 3 || strengthPercent <= 1f) return 0;
        float angleThreshold = Mathf.Lerp(0.25f, 1.8f, strengthPercent / 100f);
        int cleaned = 0;
        int jointCount = jointSamples.GetLength(1);

        for (int i = 1; i < span - 1; i++)
        {
            for (int j = 0; j < jointCount; j++)
            {
                for (int axis = 0; axis < 3; axis++)
                {
                    float prev = jointSamples[i - 1, j][axis];
                    float curr = jointSamples[i, j][axis];
                    float next = jointSamples[i + 1, j][axis];
                    float d0 = Mathf.DeltaAngle(prev, curr);
                    float d1 = Mathf.DeltaAngle(curr, next);
                    if (d0 * d1 < 0f && Mathf.Abs(d0) < angleThreshold && Mathf.Abs(d1) < angleThreshold)
                    {
                        float mid = prev + Mathf.DeltaAngle(prev, next) * 0.5f;
                        var v = jointSamples[i, j];
                        v[axis] = mid;
                        jointSamples[i, j] = v;
                        samples[i][4 + j * 3 + axis] = mid * 0.35f;
                        cleaned++;
                    }
                }
            }
            float cy0 = comSamples[i].y - comSamples[i - 1].y;
            float cy1 = comSamples[i + 1].y - comSamples[i].y;
            if (cy0 * cy1 < 0f && Mathf.Abs(cy0) < 0.004f && Mathf.Abs(cy1) < 0.004f)
            {
                comSamples[i].y = (comSamples[i - 1].y + comSamples[i + 1].y) * 0.5f;
                samples[i][3] = comSamples[i].y * 25f;
                cleaned++;
            }
        }
        return cleaned;
    }

    static List<int> SelectKeyframes(float[][] samples, float strengthPercent)
    {
        int n = samples.Length;
        var result = new List<int>();
        if (n <= 2 || strengthPercent <= 0.5f)
        {
            for (int i = 0; i < n; i++) result.Add(i);
            return result;
        }

        // 计算整段曲线的动态包络幅度，按强度百分比映射 RDP 容差与最小帧间距
        float maxChord = 0.01f;
        for (int i = 0; i < n; i++)
        {
            maxChord = Mathf.Max(maxChord, Distance(samples[0], samples[i]));
        }

        float normalizedStrength = Mathf.Clamp01(strengthPercent / 100f);
        // 0% 保留满帧；推荐 35% 强度下提取约 14% 的核心极值/拐点关键帧（如 81 帧精简为 11 个关键帧），便于手 K 精修
        float targetRatio = normalizedStrength <= 0.01f
            ? 1.0f
            : Mathf.Lerp(0.32f, 0.05f, Mathf.Pow(normalizedStrength, 0.55f));
        int targetCount = Mathf.Clamp(Mathf.RoundToInt(n * targetRatio), 2, n);
        int minStep = Mathf.Max(2, Mathf.FloorToInt(Mathf.Lerp(3f, 12f, normalizedStrength)));

        // 计算每帧的曲率/二阶差分重要性分数（保留动作转折极值点）
        var curvature = new float[n];
        for (int i = 1; i < n - 1; i++)
        {
            float acc = 0f;
            int dim = samples[i].Length;
            for (int d = 0; d < dim; d++)
            {
                float v0 = samples[i][d] - samples[i - 1][d];
                float v1 = samples[i + 1][d] - samples[i][d];
                float second = Mathf.Abs(v1 - v0);
                // 速度方向反转（动作极值点）给予额外权重保护
                if (v0 * v1 < 0f && (Mathf.Abs(v0) > 0.04f || Mathf.Abs(v1) > 0.04f)) second *= 1.85f;
                acc += second * second;
            }
            curvature[i] = Mathf.Sqrt(acc);
        }

        var selected = new HashSet<int> { 0, n - 1 };
        while (selected.Count < targetCount)
        {
            var ordered = selected.OrderBy(x => x).ToList();
            int bestIndex = -1;
            float bestScore = -1f;

            for (int s = 0; s < ordered.Count - 1; s++)
            {
                int a = ordered[s], b = ordered[s + 1];
                if (b - a < 2) continue;
                for (int i = a + 1; i < b; i++)
                {
                    if (i - a < minStep || b - i < minStep) continue;
                    float t = (i - a) / (float)(b - a);
                    float chordErr = LerpDistance(samples[a], samples[b], samples[i], t);
                    float score = chordErr + curvature[i] * 0.42f;
                    if (score > bestScore)
                    {
                        bestScore = score;
                        bestIndex = i;
                    }
                }
            }

            // 如果受 minStep 限制未选满，放宽间距补齐最显著拐点
            if (bestIndex < 0)
            {
                for (int s = 0; s < ordered.Count - 1; s++)
                {
                    int a = ordered[s], b = ordered[s + 1];
                    for (int i = a + 1; i < b; i++)
                    {
                        float t = (i - a) / (float)(b - a);
                        float score = LerpDistance(samples[a], samples[b], samples[i], t) + curvature[i] * 0.42f;
                        if (score > bestScore)
                        {
                            bestScore = score;
                            bestIndex = i;
                        }
                    }
                }
            }

            if (bestIndex < 0) break;
            selected.Add(bestIndex);
        }

        result.AddRange(selected.OrderBy(x => x));
        return result;
    }

    static float Distance(float[] a, float[] b)
    {
        float sum = 0f;
        for (int i = 0; i < a.Length; i++)
        {
            float d = a[i] - b[i];
            sum += d * d;
        }
        return Mathf.Sqrt(sum);
    }

    static float LerpDistance(float[] a, float[] b, float[] p, float t)
    {
        float sum = 0f;
        for (int i = 0; i < a.Length; i++)
        {
            float interp = Mathf.Lerp(a[i], b[i], t);
            float d = p[i] - interp;
            sum += d * d;
        }
        return Mathf.Sqrt(sum);
    }
}
