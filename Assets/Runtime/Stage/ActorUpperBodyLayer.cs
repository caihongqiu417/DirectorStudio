using System;
using System.Collections.Generic;
using UnityEngine;

/// <summary>
/// 角色持物与武器专属姿态及动态分层系统（Overlay Layer + Layer Blending + CopyMotion）。
/// 参考《CopyMotion 与 Layer Blending 技术拆解》：
/// 1. Overlay Layer：按手持武器/道具类型（空手、单手剑、长刀、重装拳刃、法杖、重箱搬运、提灯）输出随移动速度与转向动态变化的专属姿态；
/// 2. CachedPose：同时缓存 LocalSpace 与角色 MeshSpace（Canonical Actor Space）两种空间姿态；
/// 3. Layer Blending：按部位（骨盆、脊柱、胸腔、颈头、锁骨、大臂、小臂）独立分配混合空间与权重，按父子顺序依序组合，手部走直连保护握姿；
/// 4. CopyMotion：从 PoseHistory 延迟回溯（Delay 秒）提取下半身步频、重心起伏与加减速/转向运动增量，经非线性重映射与 RotationPivot 补偿叠加至躯干与手部。
/// </summary>
internal sealed class ActorUpperBodyLayer
{
    public static readonly string[] StanceModes = { "auto", "unarmed", "sword", "saber", "heavy", "staff", "crate", "lantern" };

    public static string StanceLabel(string mode)
    {
        switch (mode)
        {
            case "unarmed": return "空手自然态";
            case "sword": return "单手剑 · 先锋戒备态";
            case "saber": return "长刀 · 游侠低伏态";
            case "heavy": return "重装 · 沉肩抱架态";
            case "staff": return "术士 · 立杖控场态";
            case "crate": return "搬运 · 重箱配重态";
            case "lantern": return "巡检 · 提灯引路态";
            default: return "自动（随手持武器/道具切换）";
        }
    }

    // 父骨先于子骨的 13 个上半身与骨盆部位索引
    static readonly string[] PartNames =
    {
        "Pelvis", "Spine", "Chest", "Neck", "Head",
        "LeftShoulder", "LeftUpperArm", "LeftForearm", "LeftHand",
        "RightShoulder", "RightUpperArm", "RightForearm", "RightHand"
    };

    static readonly int[] ParentIndex =
    {
        -1, 0, 1, 2, 3,
        2, 5, 6, 7,
        2, 9, 10, 11
    };

    enum BlendSpaceKind { Local, Mesh }

    struct CachedPose
    {
        public Quaternion[] localSpace;
        public Quaternion[] meshSpace;
        public void Ensure()
        {
            if (localSpace == null || localSpace.Length != PartNames.Length)
            {
                localSpace = new Quaternion[PartNames.Length];
                meshSpace = new Quaternion[PartNames.Length];
            }
        }
    }

    struct StanceProfile
    {
        public string id;
        public float delaySeconds;
        public float pelvisDrop, pelvisSideShift, pelvisForwardLean, pelvisYaw;
        public Vector3 spineAngles, chestAngles, neckAngles, headAngles;
        public Vector3 leftClavicle, leftUpperArm, leftForearm, leftHand;
        public Vector3 rightClavicle, rightUpperArm, rightForearm, rightHand;
        public float leftLayerWeight, rightLayerWeight, torsoMeshWeight;
        public float copyTranslationScale, copyRotationScale;
        public float leftGripCurl, rightGripCurl;
    }

    readonly Transform actorRoot;
    readonly ActorPoseRig rig;
    readonly Transform[] bones = new Transform[PartNames.Length];
    readonly Quaternion[] axes = new Quaternion[PartNames.Length];
    readonly Quaternion[] savedLocal = new Quaternion[PartNames.Length];
    Vector3 savedPelvisLocal;
    bool applied;

    CachedPose baseCache, overlayCache, blendedCache;
    string activeStanceId = "unarmed";
    Vector3 carryInertiaPos;
    Quaternion carryInertiaRot = Quaternion.identity;

    public string ActiveStance => activeStanceId;
    public Vector3 CarryInertiaPosition => carryInertiaPos;
    public Quaternion CarryInertiaRotation => carryInertiaRot;

    internal ActorUpperBodyLayer(Transform root, ActorPoseRig poseRig)
    {
        actorRoot = root;
        rig = poseRig;
        baseCache.Ensure();
        overlayCache.Ensure();
        blendedCache.Ensure();
        for (int i = 0; i < PartNames.Length; i++)
        {
            bones[i] = rig.Bone(PartNames[i]);
            rig.TryGetAxis(PartNames[i], out axes[i]);
        }
    }

    internal void Restore()
    {
        if (!applied) return;
        for (int i = 0; i < PartNames.Length; i++)
        {
            if (bones[i] != null) bones[i].localRotation = savedLocal[i];
        }
        if (bones[0] != null) bones[0].localPosition = savedPelvisLocal;
        carryInertiaPos = Vector3.zero;
        carryInertiaRot = Quaternion.identity;
        applied = false;
    }

    /// <summary>解析当前帧角色应当采用的持物/武器专属姿态。</summary>
    public static string ResolveStance(DirectorProject project, CastActor actor, int frame, out bool carryLeft, out bool carryRight)
    {
        carryLeft = false;
        carryRight = false;
        string heldPropAsset = null;
        if (project?.props != null)
        {
            foreach (var prop in project.props)
            {
                var wear = PropWear.At(prop, frame);
                if (wear != null && wear.actor == actor.id)
                {
                    heldPropAsset = prop.asset;
                    if (wear.joint == "LeftHand") carryLeft = true;
                    else if (wear.joint == "RightHand") carryRight = true;
                    break;
                }
            }
        }

        if (!string.IsNullOrEmpty(actor.overlayStance) && actor.overlayStance != "auto")
        {
            return actor.overlayStance;
        }

        if (!string.IsNullOrEmpty(heldPropAsset))
        {
            if (heldPropAsset == "Lantern") return "lantern";
            return "crate";
        }

        if (actor.gear != null)
        {
            if (actor.gear.Contains("saber")) return "saber";
            if (actor.gear.Contains("fist_blade") || actor.gear.Contains("shield")) return "heavy";
            if (actor.gear.Contains("staff")) return "staff";
            if (actor.gear.Contains("sword") || actor.gear.Contains("dagger"))
            {
                if (actor.name != null && (actor.name.Contains("术士") || actor.name.Contains("曜法"))) return "staff";
                return "sword";
            }
        }

        if (actor.name != null && (actor.name.Contains("术士") || actor.name.Contains("曜法"))) return "staff";
        return "unarmed";
    }

    static StanceProfile BuildProfile(string kind, bool carryLeft, bool hasRightWeapon, float moveAlpha, float turnBank)
    {
        // moveAlpha: 0=站立待机, 1=满速奔走；随移动速度动态加大前倾、沉髋与收拢幅度（避免固定 Additive 僵硬感）
        var p = new StanceProfile
        {
            id = kind,
            delaySeconds = 0.045f,
            torsoMeshWeight = 0.68f,
            leftLayerWeight = 0.55f,
            rightLayerWeight = 0.55f,
            copyTranslationScale = 1.0f,
            copyRotationScale = 1.0f
        };

        switch (kind)
        {
            case "crate":
            {
                // 搬运重箱配重态：沉髋屈膝，躯干向右侧微倾平衡左前方木箱重量；左手由提物IK驱动，右手持剑微屈护于身侧平衡
                float s = carryLeft ? 1f : -1f;
                p.delaySeconds = 0.115f;
                p.pelvisDrop = Mathf.Lerp(-0.026f, -0.040f, moveAlpha);
                p.pelvisSideShift = 0.022f * s;
                p.pelvisForwardLean = Mathf.Lerp(3.5f, 7.5f, moveAlpha);
                p.pelvisYaw = -6f * s;
                p.spineAngles = new Vector3(Mathf.Lerp(4.5f, 8.5f, moveAlpha), -5f * s, -4.5f * s + turnBank * 6f);
                p.chestAngles = new Vector3(Mathf.Lerp(5.5f, 9.5f, moveAlpha), -7f * s, -4.5f * s + turnBank * 7f);
                p.neckAngles = new Vector3(Mathf.Lerp(-3f, -5f, moveAlpha), 5f * s, 3f * s);
                p.headAngles = new Vector3(Mathf.Lerp(-3f, -5f, moveAlpha), 6f * s, 3f * s - turnBank * 4f);
                p.leftClavicle = new Vector3(2f, 4f, -3f);
                p.leftUpperArm = new Vector3(-14f, 4f, -12f);
                p.leftForearm = new Vector3(-22f, 0f, 0f);
                p.leftHand = Vector3.zero;
                p.rightClavicle = new Vector3(2f, -4f, 3f);
                p.rightUpperArm = hasRightWeapon
                    ? new Vector3(Mathf.Lerp(-12f, -18f, moveAlpha), -4f, 14f)
                    : new Vector3(Mathf.Lerp(-8f, -12f, moveAlpha), -4f, 10f);
                p.rightForearm = hasRightWeapon
                    ? new Vector3(Mathf.Lerp(-20f, -26f, moveAlpha), 0f, 0f)
                    : new Vector3(-14f, 0f, 0f);
                p.rightHand = Vector3.zero;
                p.torsoMeshWeight = 0.76f;
                p.leftLayerWeight = 0.50f;
                p.rightLayerWeight = 0.78f;
                p.copyTranslationScale = 1.30f;
                p.copyRotationScale = 1.22f;
                p.leftGripCurl = 0.72f;
                p.rightGripCurl = hasRightWeapon ? 0.88f : 0.35f;
                break;
            }
            case "sword":
            {
                // 单手剑先锋戒备态：微沉重心，上身随步伐前倾，右手持剑曲肘斜护身前，左手曲肘前护平衡
                p.delaySeconds = 0.052f;
                p.pelvisDrop = Mathf.Lerp(-0.022f, -0.036f, moveAlpha);
                p.pelvisSideShift = -0.010f;
                p.pelvisForwardLean = Mathf.Lerp(5f, 10f, moveAlpha);
                p.pelvisYaw = Mathf.Lerp(10f, 6f, moveAlpha);
                p.spineAngles = new Vector3(Mathf.Lerp(5f, 9f, moveAlpha), -6f, turnBank * 6f);
                p.chestAngles = new Vector3(Mathf.Lerp(6f, 10f, moveAlpha), -8f, -2f + turnBank * 8f);
                p.neckAngles = new Vector3(Mathf.Lerp(-3f, -5f, moveAlpha), 6f, -turnBank * 3f);
                p.headAngles = new Vector3(Mathf.Lerp(-3f, -5f, moveAlpha), 7f, -turnBank * 3f);
                p.leftClavicle = new Vector3(2f, 4f, -3f);
                p.leftUpperArm = new Vector3(Mathf.Lerp(-12f, -18f, moveAlpha), 4f, -12f);
                p.leftForearm = new Vector3(Mathf.Lerp(-18f, -24f, moveAlpha), 0f, 0f);
                p.leftHand = Vector3.zero;
                p.rightClavicle = new Vector3(2f, -4f, 3f);
                p.rightUpperArm = new Vector3(Mathf.Lerp(-14f, -20f, moveAlpha), -4f, 14f);
                p.rightForearm = new Vector3(Mathf.Lerp(-20f, -28f, moveAlpha), 0f, 0f);
                p.rightHand = Vector3.zero;
                p.torsoMeshWeight = 0.74f;
                p.leftLayerWeight = 0.58f;
                p.rightLayerWeight = 0.82f;
                p.copyTranslationScale = 1.05f;
                p.copyRotationScale = 1.12f;
                p.leftGripCurl = 0.45f;
                p.rightGripCurl = 0.90f;
                break;
            }
            case "saber":
            {
                // 长刀游侠低伏态（诗乃·游侠专属）：更低重心与前倾，左侧身探步，右手斜握长刀蓄势，左手前引瞄准
                p.delaySeconds = 0.048f;
                p.pelvisDrop = Mathf.Lerp(-0.030f, -0.045f, moveAlpha);
                p.pelvisSideShift = 0.014f;
                p.pelvisForwardLean = Mathf.Lerp(7f, 13f, moveAlpha);
                p.pelvisYaw = Mathf.Lerp(-12f, -8f, moveAlpha);
                p.spineAngles = new Vector3(Mathf.Lerp(7f, 12f, moveAlpha), 7f, 2f + turnBank * 7f);
                p.chestAngles = new Vector3(Mathf.Lerp(8f, 13f, moveAlpha), 9f, 3f + turnBank * 9f);
                p.neckAngles = new Vector3(Mathf.Lerp(-4f, -7f, moveAlpha), -7f, -2f);
                p.headAngles = new Vector3(Mathf.Lerp(-4f, -7f, moveAlpha), -8f, -turnBank * 4f);
                p.leftClavicle = new Vector3(2f, 4f, -3f);
                p.leftUpperArm = new Vector3(Mathf.Lerp(-14f, -20f, moveAlpha), 4f, -13f);
                p.leftForearm = new Vector3(Mathf.Lerp(-20f, -26f, moveAlpha), 0f, 0f);
                p.leftHand = Vector3.zero;
                p.rightClavicle = new Vector3(2f, -4f, 3f);
                p.rightUpperArm = new Vector3(Mathf.Lerp(-14f, -20f, moveAlpha), -4f, 15f);
                p.rightForearm = new Vector3(Mathf.Lerp(-20f, -26f, moveAlpha), 0f, 0f);
                p.rightHand = Vector3.zero;
                p.torsoMeshWeight = 0.76f;
                p.leftLayerWeight = 0.68f;
                p.rightLayerWeight = 0.85f;
                p.copyTranslationScale = 1.10f;
                p.copyRotationScale = 1.16f;
                p.leftGripCurl = 0.55f;
                p.rightGripCurl = 0.92f;
                break;
            }
            case "heavy":
            {
                // 重装铁卫拳刃抱架态：深沉马步重心、含胸沉肩、双臂前抱拳刃护住胸腹要害
                p.delaySeconds = 0.085f;
                p.pelvisDrop = Mathf.Lerp(-0.036f, -0.050f, moveAlpha);
                p.pelvisSideShift = -0.010f;
                p.pelvisForwardLean = Mathf.Lerp(6f, 11f, moveAlpha);
                p.pelvisYaw = 10f;
                p.spineAngles = new Vector3(Mathf.Lerp(6f, 11f, moveAlpha), -5f, turnBank * 5f);
                p.chestAngles = new Vector3(Mathf.Lerp(8f, 12f, moveAlpha), -7f, turnBank * 6f);
                p.neckAngles = new Vector3(-4f, 5f, 0f);
                p.headAngles = new Vector3(-4f, 6f, -turnBank * 3f);
                p.leftClavicle = new Vector3(2f, 4f, -3f);
                p.leftUpperArm = new Vector3(-18f, 4f, -14f);
                p.leftForearm = new Vector3(-28f, 0f, 0f);
                p.leftHand = Vector3.zero;
                p.rightClavicle = new Vector3(2f, -4f, 3f);
                p.rightUpperArm = new Vector3(-18f, -4f, 14f);
                p.rightForearm = new Vector3(-28f, 0f, 0f);
                p.rightHand = Vector3.zero;
                p.torsoMeshWeight = 0.78f;
                p.leftLayerWeight = 0.82f;
                p.rightLayerWeight = 0.82f;
                p.copyTranslationScale = 1.22f;
                p.copyRotationScale = 1.18f;
                p.leftGripCurl = 0.92f;
                p.rightGripCurl = 0.92f;
                break;
            }
            case "staff":
            {
                // 术士立杖控场态：胸腔微旋展开，右手执器斜立身侧，左手抬于胸前结印控场
                p.delaySeconds = 0.068f;
                p.pelvisDrop = Mathf.Lerp(-0.018f, -0.028f, moveAlpha);
                p.pelvisSideShift = 0.010f;
                p.pelvisForwardLean = Mathf.Lerp(4f, 8f, moveAlpha);
                p.pelvisYaw = -10f;
                p.spineAngles = new Vector3(Mathf.Lerp(4f, 8f, moveAlpha), 6f, turnBank * 5f);
                p.chestAngles = new Vector3(Mathf.Lerp(5f, 9f, moveAlpha), 8f, 2f + turnBank * 6f);
                p.neckAngles = new Vector3(-2f, -6f, 0f);
                p.headAngles = new Vector3(-2f, -7f, -turnBank * 3f);
                p.leftClavicle = new Vector3(2f, 4f, -3f);
                p.leftUpperArm = new Vector3(-16f, 4f, -12f);
                p.leftForearm = new Vector3(-24f, 0f, 0f);
                p.leftHand = Vector3.zero;
                p.rightClavicle = new Vector3(2f, -4f, 3f);
                p.rightUpperArm = new Vector3(-14f, -4f, 14f);
                p.rightForearm = new Vector3(-20f, 0f, 0f);
                p.rightHand = Vector3.zero;
                p.torsoMeshWeight = 0.72f;
                p.leftLayerWeight = 0.76f;
                p.rightLayerWeight = 0.80f;
                p.copyTranslationScale = 0.95f;
                p.copyRotationScale = 1.05f;
                p.leftGripCurl = 0.38f;
                p.rightGripCurl = 0.86f;
                break;
            }
            case "lantern":
            {
                // 提灯巡检态：提灯手前举略高于腰胸，身体微倾探视
                p.delaySeconds = 0.075f;
                p.pelvisDrop = -0.020f;
                p.pelvisForwardLean = Mathf.Lerp(4f, 9f, moveAlpha);
                p.spineAngles = new Vector3(Mathf.Lerp(4f, 8f, moveAlpha), -4f, turnBank * 6f);
                p.chestAngles = new Vector3(Mathf.Lerp(5f, 9f, moveAlpha), -5f, turnBank * 7f);
                p.leftUpperArm = new Vector3(-24f, 4f, -12f);
                p.leftForearm = new Vector3(-32f, 0f, 0f);
                p.rightUpperArm = new Vector3(-10f, -4f, 10f);
                p.rightForearm = new Vector3(-16f, 0f, 0f);
                p.torsoMeshWeight = 0.70f;
                p.leftLayerWeight = 0.84f;
                p.rightLayerWeight = 0.55f;
                p.leftGripCurl = 0.82f;
                p.rightGripCurl = 0.40f;
                break;
            }
            default:
            {
                // 空手自然态：消除木偶直立感，加入随速度与转向的自然前倾、沉髋与肩胸呼吸摆动
                p.delaySeconds = 0.038f;
                p.pelvisDrop = Mathf.Lerp(-0.010f, -0.024f, moveAlpha);
                p.pelvisForwardLean = Mathf.Lerp(2f, 7f, moveAlpha);
                p.spineAngles = new Vector3(Mathf.Lerp(3f, 7f, moveAlpha), 0f, turnBank * 6f);
                p.chestAngles = new Vector3(Mathf.Lerp(4f, 8f, moveAlpha), 0f, turnBank * 7f);
                p.neckAngles = new Vector3(Mathf.Lerp(-2f, -4f, moveAlpha), 0f, -turnBank * 3f);
                p.headAngles = new Vector3(Mathf.Lerp(-2f, -4f, moveAlpha), 0f, -turnBank * 3f);
                p.torsoMeshWeight = 0.45f;
                p.leftLayerWeight = 0.25f;
                p.rightLayerWeight = 0.25f;
                p.copyTranslationScale = 0.85f;
                p.copyRotationScale = 0.90f;
                break;
            }
        }
        return p;
    }

    // CopyMotion 第五步：非线性 Remap Curve，小幅步频振动灵敏，大幅加减速平滑饱和不穿模
    static float RemapSoft(float value, float limit)
    {
        if (limit <= 1e-5f) return 0f;
        float normalized = value / limit;
        return limit * Mathf.Sign(normalized) * (1f - Mathf.Exp(-Mathf.Abs(normalized) * 1.35f));
    }

    static Vector3 RemapVector(Vector3 v, float limit)
    {
        return new Vector3(RemapSoft(v.x, limit), RemapSoft(v.y, limit), RemapSoft(v.z, limit));
    }

    // 从时间轴采样指定连续秒处的走位速度、朝向角速度与步态相位（等价于从 PoseHistory 延迟回溯 Delay 秒）
    static void SampleTrajectoryHistory(CastActor actor, float seconds, int fps,
        out Vector3 velocityLocal, out float speed, out float yawRate, out float stepPhase, out float breathePhase)
    {
        float dt = 1f / Mathf.Max(1, fps);
        float fNow = Mathf.Max(0f, seconds * fps);
        int f0 = Mathf.FloorToInt(fNow);
        int f1 = f0 + 1;
        float frac = fNow - f0;

        StagePlayback.Route(actor, f0, out var p0, out float y0);
        StagePlayback.Route(actor, f1, out var p1, out float y1);
        StagePlayback.Route(actor, f1 + 1, out var p2, out float y2);

        Vector3 posNow = Vector3.Lerp(p0, p1, frac);
        Vector3 posNext = Vector3.Lerp(p1, p2, frac);
        float yawNow = Mathf.LerpAngle(y0, y1, frac);
        float yawNext = Mathf.LerpAngle(y1, y2, frac);

        Vector3 worldVel = Vector3.ProjectOnPlane(posNext - posNow, Vector3.up) / dt;
        speed = worldVel.magnitude;
        velocityLocal = Quaternion.Euler(0f, -yawNow, 0f) * worldVel;
        yawRate = Mathf.DeltaAngle(yawNow, yawNext) / dt;

        // 步频随移动速度自适应（约 1.85 Hz 基准步频），保证手部和胸腔的 CopyMotion 运动增量紧贴下半身步频
        float phaseHash = (actor.id != null ? (actor.id.GetHashCode() & 1023) : 0) * 0.00618f;
        float cadence = Mathf.Lerp(1.6f, 2.45f, Mathf.Clamp01(speed / 2.2f));
        stepPhase = (seconds * cadence + phaseHash) * Mathf.PI * 2f;
        breathePhase = (seconds * 0.42f + phaseHash) * Mathf.PI * 2f;
    }

    internal void Apply(DirectorProject project, CastActor actor, int frame, int fps, float currentSpeed,
        Dictionary<string, ActorHandGrip> grips, bool inFightSystem)
    {
        if (actor == null || actorRoot == null || actor.IsLayerMuted(1)) return;

        // 保存当前帧基础动作求值结果，确保跳帧或倒拖时间线 100% 幂等可恢复
        for (int i = 0; i < PartNames.Length; i++)
        {
            if (bones[i] != null) savedLocal[i] = bones[i].localRotation;
        }
        if (bones[0] != null) savedPelvisLocal = bones[0].localPosition;
        applied = true;

        bool carryLeft, carryRight;
        activeStanceId = ResolveStance(project, actor, frame, out carryLeft, out carryRight);

        // 1. 持物/武器时先保护手指握姿（只收拢手指，不破坏肩/肘/腕动作）
        float masterWeight = Mathf.Clamp01(actor.copyMotionWeight);
        if (grips != null && masterWeight > 0.001f)
        {
            bool hasWeapon = actor.gear != null && actor.gear.Count > 0;
            if (carryLeft && grips.TryGetValue("Left", out var lg)) lg.Apply("Hold", 0.85f * masterWeight);
            if ((carryRight || hasWeapon) && grips.TryGetValue("Right", out var rg)) rg.Apply("Hold", 0.90f * masterWeight);
        }

        // 2. 当角色处于对战/招式系统驱动下（含起手、出招、受击及打完后的战斗架势循环），
        //    原动作本身已包含完整的上身和双臂表演，绝不再叠加程序化欧拉偏置，防止二次折肘与翻腕扭曲。
        if (!inFightSystem && masterWeight > 0.001f)
        {
            float nowSeconds = frame / (float)Mathf.Max(1, fps);
            SampleTrajectoryHistory(actor, nowSeconds, fps, out var velNow, out float speedNow, out float yawRateNow, out float stepNow, out float breatheNow);
            float effectiveSpeed = Mathf.Max(currentSpeed, speedNow);
            float moveAlpha = Mathf.SmoothStep(0f, 1f, Mathf.Clamp01(effectiveSpeed / 1.85f));
            float turnBank = Mathf.Clamp(yawRateNow / 110f, -1f, 1f);

            // 仅把轨迹速度/转向产生的低频惯性（CopyMotion）柔和传递到脊柱与胸腔，绝不硬编码拧动任意资产的手臂欧拉角
            float delaySec = actor.copyMotionDelay >= 0f ? actor.copyMotionDelay : 0.045f;
            SampleTrajectoryHistory(actor, Mathf.Max(0f, nowSeconds - delaySec), fps,
                out var velDelayed, out float speedDelayed, out float yawRateDelayed, out float stepDelayed, out float breatheDelayed);
            float delayedMove = Mathf.SmoothStep(0f, 1f, Mathf.Clamp01(speedDelayed / 1.65f));
            Vector3 accelLag = (velNow - velDelayed) * 0.35f;
            float yawLag = (yawRateNow - yawRateDelayed) * 0.06f;

            Vector3 rawCopyRot = new Vector3(
                Mathf.Sin(stepDelayed * 2f) * 2.2f * delayedMove + Mathf.Sin(breatheDelayed) * 0.9f + accelLag.z * 3.0f,
                Mathf.Cos(stepDelayed) * 3.0f * delayedMove - yawLag * 0.25f,
                turnBank * 4.5f * moveAlpha - accelLag.x * 2.5f);
            Vector3 copyRotDelta = RemapVector(rawCopyRot, 8f) * masterWeight;

            // 仅作用在 Spine(1) 与 Chest(2)
            for (int i = 1; i <= 2; i++)
            {
                var b = bones[i];
                if (b == null) continue;
                float share = i == 1 ? 0.45f : 0.55f;
                Quaternion q = Quaternion.Euler(copyRotDelta * share);
                b.localRotation = b.localRotation * axes[i] * q * Quaternion.Inverse(axes[i]);
            }

            carryInertiaPos = new Vector3(
                Mathf.Clamp(Mathf.Cos(stepDelayed) * 0.010f * delayedMove * masterWeight, -0.012f, 0.012f),
                Mathf.Clamp(Mathf.Sin(stepDelayed * 2f) * 0.012f * delayedMove * masterWeight, -0.006f, 0.016f),
                0f);
            carryInertiaRot = Quaternion.Euler(copyRotDelta * 0.25f);
        }

        // 3. 资产无关的几何躯干避让（以角色自身 Pelvis→Chest 脊柱轴与左右肩宽实时构建躯干胶囊，
        //    若原动捕重定向到不同体型资产时肘/手穿入躯干衣服，仅沿径向向外推离至躯干表面，不引入任何魔数与拧腕）
        ResolveTorsoArmClearance(bones[0], bones[2], bones[6], bones[7], bones[8], -actorRoot.right);
        ResolveTorsoArmClearance(bones[0], bones[2], bones[10], bones[11], bones[12], actorRoot.right);
    }

    static void ResolveTorsoArmClearance(Transform pelvis, Transform chest, Transform upperArm, Transform forearm, Transform hand, Vector3 outwardDir)
    {
        if (pelvis == null || chest == null || upperArm == null || forearm == null) return;
        Vector3 segA = pelvis.position;
        Vector3 segB = chest.position;
        if ((segB - segA).sqrMagnitude < 1e-6f) return;

        // 躯干包络半径完全由角色自身肩根到脊柱的距离决定（自适应任意模型资产体型）
        float torsoRadius = (upperArm.position - ClosestPointOnSegment(upperArm.position, segA, segB)).magnitude * 0.78f;
        if (torsoRadius < 1e-3f) return;

        void PushOut(Transform joint)
        {
            if (joint == null) return;
            Vector3 pt = joint.position;
            Vector3 closest = ClosestPointOnSegment(pt, segA, segB);
            Vector3 radial = pt - closest;
            float dist = radial.magnitude;
            if (dist >= torsoRadius) return;

            Vector3 pushDir = dist > 1e-4f ? radial / dist : outwardDir.normalized;
            if (Vector3.Dot(pushDir, outwardDir) < 0f) pushDir = outwardDir.normalized;
            Vector3 target = closest + pushDir * torsoRadius;
            Vector3 curVec = pt - upperArm.position;
            Vector3 dstVec = target - upperArm.position;
            if (curVec.sqrMagnitude > 1e-6f && dstVec.sqrMagnitude > 1e-6f)
                upperArm.rotation = Quaternion.FromToRotation(curVec.normalized, dstVec.normalized) * upperArm.rotation;
        }

        PushOut(forearm);
        PushOut(hand);
    }

    static Vector3 ClosestPointOnSegment(Vector3 p, Vector3 a, Vector3 b)
    {
        Vector3 ab = b - a;
        float denom = Vector3.Dot(ab, ab);
        if (denom < 1e-8f) return a;
        float t = Mathf.Clamp01(Vector3.Dot(p - a, ab) / denom);
        return a + ab * t;
    }
}
