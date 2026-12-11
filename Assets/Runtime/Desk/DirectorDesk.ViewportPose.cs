using System;
using System.Collections.Generic;
using System.Globalization;
using UnityEngine;
using UnityEngine.UIElements;

/// <summary>
/// Maya / Unity 风格 3D 变换 Gizmo（移动 W / 旋转 E / 缩放 R）、
/// 雷火映画风格视口蓝色骨架与悬浮骨骼编辑窗口。
/// </summary>
public sealed partial class DirectorDesk
{
    enum GizmoTool { Move, Rotate, Scale }

    struct BoneTreeSpec
    {
        public string id;
        public string parent;
        public int depth;
        public BoneTreeSpec(string id, string parent, int depth) { this.id = id; this.parent = parent; this.depth = depth; }
    }

    static readonly BoneTreeSpec[] SkeletonTree =
    {
        new BoneTreeSpec("Pelvis", null, 0),
        new BoneTreeSpec("Spine", "Pelvis", 1),
        new BoneTreeSpec("Chest", "Spine", 2),
        new BoneTreeSpec("Neck", "Chest", 3),
        new BoneTreeSpec("Head", "Neck", 4),
        new BoneTreeSpec("LeftShoulder", "Chest", 3),
        new BoneTreeSpec("LeftUpperArm", "LeftShoulder", 4),
        new BoneTreeSpec("LeftForearm", "LeftUpperArm", 5),
        new BoneTreeSpec("LeftHand", "LeftForearm", 6),
        new BoneTreeSpec("RightShoulder", "Chest", 3),
        new BoneTreeSpec("RightUpperArm", "RightShoulder", 4),
        new BoneTreeSpec("RightForearm", "RightUpperArm", 5),
        new BoneTreeSpec("RightHand", "RightForearm", 6),
        new BoneTreeSpec("LeftThigh", "Pelvis", 1),
        new BoneTreeSpec("LeftShin", "LeftThigh", 2),
        new BoneTreeSpec("LeftFoot", "LeftShin", 3),
        new BoneTreeSpec("RightThigh", "Pelvis", 1),
        new BoneTreeSpec("RightShin", "RightThigh", 2),
        new BoneTreeSpec("RightFoot", "RightShin", 3),
    };

    static readonly Vector3[] GizmoAxes = { Vector3.right, Vector3.up, Vector3.forward };
    static readonly Color[] GizmoAxisColors =
    {
        new Color(0.95f, 0.30f, 0.28f, 0.96f), // X 红
        new Color(0.32f, 0.86f, 0.42f, 0.96f), // Y 绿
        new Color(0.28f, 0.62f, 0.98f, 0.96f), // Z 蓝
    };
    static readonly Color GizmoHoverColor = new Color(1.00f, 0.85f, 0.26f, 1.00f);

    // 视口工具与选中焦点状态
    GizmoTool gizmoTool = GizmoTool.Move;
    bool skeletonMode;
    string viewportFocus; // "actor" | "prop" | "beat" | null
    string selectedPoseId;
    string boneSearchFilter = "";

    // 视口 UI 容器
    VisualElement gizmoOverlay, gizmoBar, boneWindow, studioCamBar, viewAngleBar;
    Button gizmoMoveBtn, gizmoRotateBtn, gizmoScaleBtn, gizmoBoneBtn;
    readonly Dictionary<string, Button> studioCamBtns = new Dictionary<string, Button>();
    readonly Dictionary<string, Button> viewAngleBtns = new Dictionary<string, Button>();
    Label boneWinTitle, boneOwnerLabel, boneFrameLabel;
    TextField boneSpreadField;
    bool localLoop;
    int localLoopCenter = -1;
    VisualElement boneTreeList, boneModList, boneAxesHost, boneKfChips, boneOwnerActions;

    // Maya 风格常驻多视角观察与 3D 电影摄影机图标拖拽状态
    string directorViewMode = "film"; // "film" | "persp" | "front" | "back" | "side" | "top"
    float dirOrbitYaw = 38f, dirOrbitPitch = 24f, dirOrbitDist = 7.2f;
    Vector3 dirOrbitTarget = new Vector3(0f, 1.0f, 0f);
    bool dirOrbiting, dirPanning;
    Vector2 dirCamDragMouse;
    float dirStartYaw, dirStartPitch;
    Vector3 dirStartTarget;
    Vector2 filmCamIconScreen, filmAimIconScreen;
    bool filmCamIconVisible, filmAimIconVisible;
    readonly CameraKey filmCamGizmoSample = new CameraKey();

    // DCC 纯色手K摄影棚多视角轨道相机状态
    string studioCamPreset = "persp";
    float studioOrbitYaw = 28f, studioOrbitPitch = 12f, studioOrbitDist = 4.35f, studioPanY = 0f;
    bool studioOrbiting, studioPanning;
    Vector2 studioCamDragMouse;
    float studioCamStartYaw, studioCamStartPitch, studioCamStartPanY;

    // 主片场镜头手势状态（Alt+左键 / 右键环绕 · 中键平移 · 滚轮推拉，与 Maya/Unity/旧工作台一致）
    int sceneCamMode; // 0=无, 1=环绕, 2=平移
    bool sceneCamDragged, sceneCamFollowing;
    int sceneCamFrame;
    Vector2 sceneCamDownMouse;
    Vector3 sceneCamEye, sceneCamForward, sceneCamRight, sceneCamUp, sceneCamFocal, sceneCamStartAim, sceneCamStartOffset;
    float sceneCamAimDist, sceneCamMetersPerPixel;
    FilmShot sceneCamShot;
    CameraKey sceneCamKey;
    readonly CameraKey sceneCamSample = new CameraKey();
    // 漫游只改这份临时机位，不落键；右键「镜头」轨道或「记机位键」才写关键帧。
    readonly CameraKey sceneCamPending = new CameraKey();
    // 选中机位关键帧时，漫游直接改这个键（此时不再走临时机位）。
    bool EditingFocusedCamKey => focusedCamKey != null && focusedCamKey.frame == app.Frame;

    // 悬浮窗拖动状态
    bool draggingBoneWin;
    Vector2 boneWinDragStartMouse, boneWinDragStartPos;

    // Gizmo 命中与拖拽状态
    struct GizmoHitSegment
    {
        public Vector2 a, b;
        public int axis; // 0=X, 1=Y, 2=Z, 3=Center
        public Vector2 tangent;
        public float unitsPerPixel;
    }

    struct BoneScreenNode
    {
        public string id;
        public Vector2 pos;
    }

    readonly List<GizmoHitSegment> gizmoHits = new List<GizmoHitSegment>();
    readonly List<BoneScreenNode> boneScreenNodes = new List<BoneScreenNode>();
    Vector2 gizmoCenterScreen;
    bool gizmoVisible;
    int hoverAxis = -1;
    string hoverBoneId;

    // 正在进行的 Gizmo 拖拽
    int dragGizmoAxis = -1; // 0,1,2=XYZ, 3=Center
    bool dragGizmoSkeleton;
    bool dragGizmoModified;
    bool dragGizmoPreviewOnly;
    Vector2 dragGizmoStartMouse, dragGizmoTangent;
    float dragGizmoUnits;
    Vector3 dragGizmoStartPos, dragGizmoStartRot, dragGizmoStartScale;
    float dragGizmoStartActorScale = 1f;
    CastActor dragGizmoActor;
    StageProp dragGizmoProp;
    string dragGizmoJoint;
    int dragGizmoFrame;
    Vector3 dragGizmoPlaneOrigin;

    // 双击检测
    string lastClickedActorId;
    float lastClickedActorTime = -10f;

    void BuildViewportPoseOverlay()
    {
        // 3D Gizmo 与蓝色骨架矢量绘制层（裁切在视口内，绝不溢出顶栏或时间线）
        gizmoOverlay = new VisualElement { pickingMode = PickingMode.Ignore };
        gizmoOverlay.style.position = Position.Absolute;
        gizmoOverlay.style.left = gizmoOverlay.style.top = gizmoOverlay.style.right = gizmoOverlay.style.bottom = 0;
        gizmoOverlay.style.overflow = Overflow.Hidden;
        gizmoOverlay.generateVisualContent += DrawViewportGizmoAndSkeleton;
        viewport.Add(gizmoOverlay);

        // Maya / Unity 风格极简图标栏（无文字黑话）
        gizmoBar = Box(viewport, "gizmo-bar");
        gizmoMoveBtn = MakeGizmoButton("arrows-move", "移动 (W)", () => SetGizmoTool(GizmoTool.Move));
        gizmoRotateBtn = MakeGizmoButton("rotate-3d", "旋转 (E)", () => SetGizmoTool(GizmoTool.Rotate));
        gizmoScaleBtn = MakeGizmoButton("arrows-maximize", "缩放 (R)", () => SetGizmoTool(GizmoTool.Scale));
        Box(gizmoBar, "gizmo-sep");
        gizmoBoneBtn = MakeGizmoButton("bone", "骨骼编辑（双击角色）", ToggleSkeletonMode);

        BuildStudioCamBar();
        BuildViewAngleBar();
        BuildBoneWindow();
        RefreshGizmoToolbar();

        // 滚轮缩放：骨骼手K棚调观察距离；多视角观察模式调观察距；成片机位直接推拉电影摄影机
        viewport.RegisterCallback<WheelEvent>(e =>
        {
            if (app.Exporting || app.Tracing) return;
            if (skeletonMode)
            {
                if (app.Playing) return;
                studioOrbitDist = Mathf.Clamp(studioOrbitDist * (1f + e.delta.y * 0.045f), 0.9f, 7.5f);
                UpdatePoseStudioCamera();
                gizmoOverlay?.MarkDirtyRepaint();
                e.StopPropagation();
                return;
            }
            if (directorViewMode != "film")
            {
                dirOrbitDist = Mathf.Clamp(dirOrbitDist * (1f + e.delta.y * 0.055f), 1.8f, 22f);
                UpdateDirectorObserverCamera();
                gizmoOverlay?.MarkDirtyRepaint();
                e.StopPropagation();
                return;
            }
            if (Mathf.Abs(e.delta.y) <= 0.001f || app.Stage.FilmCamera == null) return;
            SnapshotSceneCamera();
            float step = (1f - Mathf.Exp(Mathf.Clamp(e.delta.y * 0.065f, -2f, 2f))) * Vector3.Distance(sceneCamEye, sceneCamFocal);
            step = Mathf.Min(step, Mathf.Max(0f, sceneCamAimDist - 2f * app.Stage.FilmCamera.nearClipPlane));
            if (Mathf.Abs(step) > 0.00001f)
            {
                if (EditingFocusedCamKey) app.Edit("推拉摄影机", () => focusedCamKey.position = sceneCamEye + sceneCamForward * step);
                else { sceneCamPending.position = sceneCamEye + sceneCamForward * step; app.Stage.ApplyPendingCamera(); }
                seenKey = "";
            }
            e.StopPropagation();
        });
    }

    void BuildViewAngleBar()
    {
        viewAngleBar = Box(viewport, "view-bar");
        viewAngleBar.RegisterCallback<PointerDownEvent>(e => e.StopPropagation());

        void AddViewBtn(string id, string icon, string tip)
        {
            var b = new Button(() => { tooltip.style.display = DisplayStyle.None; SetDirectorViewMode(id); }) { text = "" };
            b.AddToClassList("view-btn");
            b.Add(Icon(icon));
            Tip(b, tip);
            viewAngleBar.Add(b);
            viewAngleBtns[id] = b;
        }

        AddViewBtn("film", "video", "电影机位（成片视角）");
        AddViewBtn("persp", "perspective", "自由透视（可查看并拖拽场景内电影摄影机）");
        AddViewBtn("front", "user", "正面视角");
        AddViewBtn("back", "flip-horizontal", "背面 / 反面视角");
        AddViewBtn("side", "axis-x", "侧面视角");
        AddViewBtn("top", "layout-align-top", "顶视俯瞰");
        RefreshViewAngleButtons();
    }

    void SetDirectorViewMode(string mode)
    {
        if (skeletonMode) SetSkeletonMode(false);
        directorViewMode = mode;
        if (mode == "film")
        {
            app.Stage.SetDirectorView(false);
            if (viewportFocus == "camera" || viewportFocus == "camera_aim") viewportFocus = null;
            app.Seek(app.Frame);
        }
        else
        {
            dirOrbitTarget = EstimateStageCenter();
            if (mode == "persp") { dirOrbitYaw = 118f; dirOrbitPitch = 25f; dirOrbitDist = 10.2f; }
            else if (mode == "front") { dirOrbitYaw = 180f; dirOrbitPitch = 8f; dirOrbitDist = 5.6f; }
            else if (mode == "back") { dirOrbitYaw = 0f; dirOrbitPitch = 12f; dirOrbitDist = 4.6f; }
            else if (mode == "side") { dirOrbitYaw = -90f; dirOrbitPitch = 10f; dirOrbitDist = 5.8f; }
            else if (mode == "top") { dirOrbitYaw = 180f; dirOrbitPitch = 78f; dirOrbitDist = 8.4f; }
            UpdateDirectorObserverCamera();
            statusLabel.text = "多视角观察 · 可直接点选并拖拽场景内的电影摄影机图标";
        }
        RefreshViewAngleButtons();
        gizmoOverlay?.MarkDirtyRepaint();
    }

    Vector3 EstimateStageCenter()
    {
        var actors = app.Project.actors;
        if (actors == null || actors.Count == 0) return new Vector3(0f, 1.0f, 0f);
        Vector3 sum = Vector3.zero;
        foreach (var a in actors)
        {
            StagePlayback.Route(a, app.Frame, out var p, out _);
            sum += p + Vector3.up * 0.95f;
        }
        return sum / actors.Count;
    }

    void UpdateDirectorObserverCamera()
    {
        if (directorViewMode == "film" || skeletonMode) return;
        // Unity 左手系中 +X 旋转会把 +Z 压向地下；取 -dirOrbitPitch 让正仰角始终处于地面上方俯视片场
        Quaternion rot = Quaternion.Euler(-dirOrbitPitch, dirOrbitYaw, 0f);
        Vector3 pos = dirOrbitTarget + rot * (Vector3.forward * dirOrbitDist);
        if (pos.y < 0.2f) pos.y = 0.2f;
        app.Stage.SetDirectorView(true, pos, dirOrbitTarget, 35f);
    }

    void RefreshViewAngleButtons()
    {
        foreach (var pair in viewAngleBtns)
            pair.Value.EnableInClassList("on", pair.Key == directorViewMode);
    }

    void SnapshotSceneCamera()
    {
        if (app.Playing) app.TogglePlay();
        var cam = app.Stage.FilmCamera;
        sceneCamFrame = app.Frame;
        sceneCamShot = app.Project.ShotAt(sceneCamFrame);
        StagePlayback.SampleCamera(sceneCamShot, sceneCamFrame, sceneCamSample);
        var t = cam.transform;
        sceneCamEye = t.position;
        sceneCamForward = t.forward;
        sceneCamRight = t.right;
        sceneCamUp = t.up;
        float focus = Mathf.Max(cam.nearClipPlane * 2f, cam.focusDistance);
        sceneCamFocal = sceneCamEye + sceneCamForward * focus;
        float vpH = Mathf.Max(1f, viewport.worldBound.height);
        sceneCamMetersPerPixel = Vector3.Distance(
            cam.ViewportToWorldPoint(new Vector3(0f, 0f, focus)),
            cam.ViewportToWorldPoint(new Vector3(0f, 1f, focus))) / vpH;
        sceneCamStartOffset = sceneCamSample.targetOffset;
        sceneCamStartAim = sceneCamSample.aim;
        sceneCamFollowing = false;
        if (sceneCamShot != null && app.Stage.TryCameraTarget(sceneCamShot.target, out var tracked))
        {
            sceneCamFollowing = true;
            sceneCamStartAim = tracked + sceneCamStartOffset;
        }
        sceneCamAimDist = Mathf.Max(0.02f, Vector3.Dot(sceneCamStartAim - sceneCamEye, sceneCamForward));
        sceneCamKey = null;
        if (EditingFocusedCamKey)
        {
            // 选中机位关键帧：漫游直接改这个键，不走临时机位。
            app.Stage.ClearPendingCamera();
            return;
        }
        // 未选中机位键：漫游从当前采样机位出发，只改临时机位，不写镜头关键帧。
        sceneCamPending.frame = sceneCamSample.frame;
        sceneCamPending.position = sceneCamSample.position;
        sceneCamPending.aim = sceneCamSample.aim;
        sceneCamPending.focal = sceneCamSample.focal;
        sceneCamPending.focus = sceneCamSample.focus;
        sceneCamPending.aperture = sceneCamSample.aperture;
        sceneCamPending.roll = sceneCamSample.roll;
        sceneCamPending.targetOffset = sceneCamSample.targetOffset;
        sceneCamPending.ease = sceneCamSample.ease;
        app.Stage.SetPendingCamera(sceneCamPending);
        app.Stage.ApplyPendingCamera();
    }

    CameraKey EditSceneCamKey()
    {
        if (sceneCamKey != null) return sceneCamKey;
        var p = app.Project;
        if (sceneCamShot == null || sceneCamShot.auto == "fight")
        {
            sceneCamShot = new FilmShot { id = DirectorProject.Id(), name = "镜头 " + (p.shots.Count + 1), start = 0 };
            p.shots.Add(sceneCamShot);
            p.shots.Sort((a, b) => a.start.CompareTo(b.start));
        }
        sceneCamKey = sceneCamShot.keys.Find(k => k.frame == sceneCamFrame);
        if (sceneCamKey == null)
        {
            var s = sceneCamSample;
            sceneCamKey = new CameraKey
            {
                frame = sceneCamFrame,
                position = s.position,
                aim = s.aim,
                focal = s.focal,
                focus = s.focus,
                aperture = s.aperture,
                roll = s.roll,
                targetOffset = s.targetOffset,
                ease = s.ease
            };
            sceneCamShot.keys.Add(sceneCamKey);
            sceneCamShot.keys.Sort((a, b) => a.frame.CompareTo(b.frame));
        }
        return sceneCamKey;
    }

    void ReframeSceneCamera(Vector3 position, Vector3 aim)
    {
        if (EditingFocusedCamKey)
        {
            // 选中机位关键帧：漫游直接改这个键的属性。
            focusedCamKey.position = position;
            if (sceneCamFollowing) focusedCamKey.targetOffset = sceneCamStartOffset + (aim - sceneCamStartAim);
            else focusedCamKey.aim = aim;
            app.PreviewDrag();
            return;
        }
        // 未选中机位键：漫游只改临时机位，不落键；瞄准点存解析后的世界坐标。
        sceneCamPending.position = position;
        sceneCamPending.aim = aim;
        app.Stage.ApplyPendingCamera();
    }

    void BuildStudioCamBar()
    {
        studioCamBar = Box(viewport, "studio-cam-bar");
        studioCamBar.style.display = DisplayStyle.None;
        studioCamBar.RegisterCallback<PointerDownEvent>(e => e.StopPropagation());

        void AddPreset(string id, string label, float yaw, float pitch, float dist)
        {
            var b = new Button(() =>
            {
                studioCamPreset = id;
                studioOrbitYaw = yaw;
                studioOrbitPitch = pitch;
                studioOrbitDist = dist;
                studioPanY = 0f;
                RefreshStudioCamButtons();
                UpdatePoseStudioCamera();
                gizmoOverlay?.MarkDirtyRepaint();
            }) { text = label };
            b.AddToClassList("studio-cam-btn");
            studioCamBar.Add(b);
            studioCamBtns[id] = b;
        }

        AddPreset("persp", "透视", 28f, 12f, 4.35f);
        AddPreset("front", "正面", 0f, 5f, 4.20f);
        AddPreset("back", "背面", 180f, 5f, 4.20f);
        AddPreset("left", "左侧", -90f, 5f, 4.20f);
        AddPreset("right", "右侧", 90f, 5f, 4.20f);
        AddPreset("top", "顶视", 0f, 75f, 4.60f);

        var exitBtn = new Button(() => SetSkeletonMode(false)) { text = "返回片场" };
        exitBtn.AddToClassList("studio-cam-exit");
        Tip(exitBtn, "退出纯色手K摄影棚并还原原场景镜头 (Esc)");
        studioCamBar.Add(exitBtn);
        RefreshStudioCamButtons();
    }

    void RefreshStudioCamButtons()
    {
        foreach (var pair in studioCamBtns)
            pair.Value.EnableInClassList("on", pair.Key == studioCamPreset);
    }

    void UpdatePoseStudioCamera()
    {
        if (!skeletonMode) return;
        var actor = Acting();
        if (actor == null) return;
        StagePlayback.Route(actor, app.Frame, out var basePos, out float actorYaw);
        float height = 1.7f * actor.Scale;
        Vector3 center = basePos + Vector3.up * (height * 0.52f);
        if (app.Stage.GetActorBounds(actor.id, out var ab))
        {
            height = Mathf.Max(1.3f, ab.size.y);
            center = new Vector3(ab.center.x, basePos.y + height * 0.52f, ab.center.z);
        }

        float worldYaw = actorYaw + studioOrbitYaw;
        Quaternion rot = Quaternion.Euler(-studioOrbitPitch, worldYaw, 0f);
        float dist = studioOrbitDist * (height / 1.7f);
        // 画面瞄点轻微向相机右侧偏移，使角色完整居中落在左侧观察区，与右侧骨骼悬浮窗零遮挡
        Vector3 camForward = -(rot * Vector3.forward);
        Vector3 camRight = Vector3.Cross(Vector3.up, camForward).normalized;
        if (camRight.sqrMagnitude < 1e-4f) camRight = rot * Vector3.right;
        Vector3 aim = center + Vector3.up * studioPanY + camRight * (dist * 0.17f);
        Vector3 camPos = aim + rot * (Vector3.forward * dist);
        app.Stage.SetPoseStudioView(true, actor.id, camPos, aim, 35f);
    }

    static bool IsIkEndEffector(string jointId)
    {
        return jointId == "LeftHand" || jointId == "RightHand" || jointId == "Pelvis";
    }

    Button MakeGizmoButton(string icon, string tip, Action onClick)
    {
        var btn = new Button(() => { tooltip.style.display = DisplayStyle.None; onClick(); }) { text = "" };
        btn.AddToClassList("gizmo-btn");
        btn.Add(Icon(icon));
        Tip(btn, tip);
        gizmoBar.Add(btn);
        return btn;
    }

    void SetGizmoTool(GizmoTool tool)
    {
        gizmoTool = tool;
        RefreshGizmoToolbar();
        gizmoOverlay?.MarkDirtyRepaint();
        if (skeletonMode) FillBoneWindow();
    }

    void ToggleSkeletonMode()
    {
        var actor = Acting();
        if (actor == null)
        {
            statusLabel.text = "请先在场景中选中一名角色";
                return;
            }
        SetSkeletonMode(!skeletonMode);
        }

    void SetSkeletonMode(bool open)
    {
        if (!open && clipPreview && clipApplySheet == null)
        {
            EndHoverPreview();
            return;
        }
        var actor = Acting();
        if (open && actor == null) open = false;
        skeletonMode = open;
        if (open)
        {
            viewportFocus = "actor";
            if (string.IsNullOrEmpty(selectedJoint)) selectedJoint = "RightHand";
            gizmoTool = IsIkEndEffector(selectedJoint) ? GizmoTool.Move : GizmoTool.Rotate;
            EnsureSubTrackOpenAndActive(actor, "pose");
            studioCamPreset = "persp";
            studioOrbitYaw = 28f;
            studioOrbitPitch = 12f;
            studioOrbitDist = 4.35f;
            studioPanY = 0f;
            RefreshStudioCamButtons();
            UpdatePoseStudioCamera();
            PositionBoneWindowAwayFromActor(actor);
            FillBoneWindow();
            statusLabel.text = "纯色手K模式 · 拖手/骨盆直接 IK 联动 · 右键旋转视角 · 滚轮缩放";
        }
        else
        {
            studioOrbiting = false;
            studioPanning = false;
            if (app.Stage.PoseStudioActive)
            {
                app.Stage.SetPoseStudioView(false);
                app.Seek(app.Frame); // 立即还原原场景机位与灯光
            }
        }
        if (boneWindow != null) boneWindow.style.display = open ? DisplayStyle.Flex : DisplayStyle.None;
        if (studioCamBar != null) studioCamBar.style.display = open ? DisplayStyle.Flex : DisplayStyle.None;
        RefreshGizmoToolbar();
        gizmoOverlay?.MarkDirtyRepaint();
    }

    void PositionBoneWindowAwayFromActor(CastActor actor)
    {
        if (boneWindow == null || actor == null) return;
        var vb = viewport.worldBound;
        if (float.IsNaN(vb.width) || vb.width < 460f) return;
        const float winW = 404f;
        boneWindow.style.left = Mathf.Max(12f, vb.width - winW - 12f);
        boneWindow.style.top = 54f;
    }

    void RefreshGizmoToolbar()
    {
        if (gizmoMoveBtn == null) return;
        gizmoMoveBtn.EnableInClassList("on", gizmoTool == GizmoTool.Move);
        gizmoRotateBtn.EnableInClassList("on", gizmoTool == GizmoTool.Rotate);
        gizmoScaleBtn.EnableInClassList("on", gizmoTool == GizmoTool.Scale);
        gizmoBoneBtn.EnableInClassList("bone-on", skeletonMode);
    }

    // ---------- 雷火映画风格悬浮骨骼窗口 ----------
    // 影响范围：设置当前帧姿态键的位移映射宽度（0 = 只影响这一帧）。
    void SetPoseSpread(int w)
    {
        var actor = Acting();
        if (actor == null) return;
        var pose = actor.poses?.Find(k => k.start == app.Frame);
        if (pose == null) { statusLabel.text = "这一帧还没有手调姿态，先拖一根骨头。"; return; }
        app.Edit("改影响范围", () => { pose.displacement = true; pose.displacementWidth = w; });
        FillBoneWindow(); FillTimeline();
    }
    // 局部循环播放：只在影响范围内循环，方便边拖边看顺不顺。
    void ToggleLocalLoop()
    {
        localLoop = !localLoop;
        if (localLoop) { localLoopCenter = app.Frame; if (!app.Playing) app.TogglePlay(); }
        else { localLoopCenter = -1; if (app.Playing) app.TogglePlay(); }
        statusLabel.text = localLoop ? "局部循环：开（只在影响范围内循环）" : "局部循环：关";
    }

    void BuildBoneWindow()
    {
        boneWindow = Box(viewport, "bone-win");
        boneWindow.style.display = DisplayStyle.None;
        boneWindow.RegisterCallback<PointerDownEvent>(e => e.StopPropagation());

        var head = Box(boneWindow, "bone-win-head");
        head.Add(Icon("bone"));
        boneWinTitle = new Label("骨骼") { pickingMode = PickingMode.Ignore };
        boneWinTitle.AddToClassList("bone-win-title");
        head.Add(boneWinTitle);

        head.RegisterCallback<PointerDownEvent>(e =>
        {
            if (e.button != 0) return;
            draggingBoneWin = true;
            boneWinDragStartMouse = e.position;
            boneWinDragStartPos = new Vector2(boneWindow.resolvedStyle.left, boneWindow.resolvedStyle.top);
            root.CapturePointer(e.pointerId);
            e.StopPropagation();
        });

        var closeBtn = new Button(() => SetSkeletonMode(false)) { text = "" };
        closeBtn.AddToClassList("bone-win-close");
        closeBtn.Add(Icon("x"));
        head.Add(closeBtn);

        var body = Box(boneWindow, "bone-win-body");

        // 左栏：搜索 + 层级骨骼树
        var leftCol = Box(body, "bone-tree-col");
        var searchField = new TextField { value = "" };
        searchField.AddToClassList("bone-search");
        searchField.RegisterValueChangedCallback(e =>
        {
            boneSearchFilter = (e.newValue ?? "").Trim();
            FillBoneTree();
        });
        leftCol.Add(searchField);

        var treeScroll = new ScrollView(ScrollViewMode.Vertical);
        treeScroll.AddToClassList("bone-tree-list");
        boneTreeList = treeScroll;
        leftCol.Add(treeScroll);

        // 右栏：仅在被握点阻塞时给出轻提示 + 当前帧改动 + XYZ 步进微调 + 极简重置
        var rightCol = Box(body, "bone-detail-col");
        boneOwnerLabel = new Label();
        boneOwnerLabel.AddToClassList("bone-owner");
        boneOwnerLabel.style.display = DisplayStyle.None;
        rightCol.Add(boneOwnerLabel);

        boneOwnerActions = Box(rightCol, "row");
        boneOwnerActions.style.marginBottom = 4;
        boneOwnerActions.style.display = DisplayStyle.None;

        var modHeader = new Label("当前帧改动");
        modHeader.style.fontSize = 10;
        modHeader.style.color = new Color(0.56f, 0.62f, 0.72f);
        modHeader.style.marginBottom = 2;
        rightCol.Add(modHeader);

        var modScroll = new ScrollView(ScrollViewMode.Vertical);
        modScroll.AddToClassList("bone-mods");
        boneModList = modScroll;
        rightCol.Add(modScroll);

        boneAxesHost = new VisualElement();
        rightCol.Add(boneAxesHost);

        var resetRow = Box(rightCol, "bone-btn-grid");
        AddBoneAction(resetRow, "重置此关节", ResetSelectedBoneAtCurrentFrame);
        AddBoneAction(resetRow, "还原这一帧", ResetCurrentFrameAllBones);

        // 影响范围（位移映射）：改这一帧，改动按 B 样条平滑带起前后几帧；配局部循环播放，边拖边看顺不顺。
        var spreadRow = Box(rightCol, "row");
        spreadRow.style.marginTop = 6;
        var spreadLabel = new Label("影响范围");
        spreadLabel.style.fontSize = 11;
        spreadLabel.style.color = new Color(0.56f, 0.62f, 0.72f);
        spreadRow.Add(spreadLabel);
        boneSpreadField = new TextField { value = "6", isDelayed = true };
        boneSpreadField.AddToClassList("bone-axis-input");
        boneSpreadField.style.width = 44;
        boneSpreadField.RegisterValueChangedCallback(e =>
        {
            if (int.TryParse(e.newValue, out var w)) SetPoseSpread(Mathf.Clamp(w, 0, 60));
            else if (boneSpreadField != null) boneSpreadField.SetValueWithoutNotify("8");
        });
        spreadRow.Add(boneSpreadField);
        var spreadUnit = new Label("帧（0–60）");
        spreadUnit.style.fontSize = 10;
        spreadUnit.style.color = new Color(0.56f, 0.62f, 0.72f);
        spreadRow.Add(spreadUnit);
        var loopBtn = new Button(ToggleLocalLoop) { text = "" };
        loopBtn.AddToClassList("bone-step-btn");
        loopBtn.Add(Icon("player-loop"));
        Tip(loopBtn, "局部循环播放（只看影响范围内的这几帧）");
        spreadRow.Add(loopBtn);

        // 底部帧控制条
        var foot = Box(boneWindow, "bone-win-foot");
        var prevBtn = new Button(() => app.Seek(Mathf.Max(0, app.Frame - 1))) { text = "<" };
        prevBtn.AddToClassList("bone-step-btn");
        foot.Add(prevBtn);

        boneFrameLabel = new Label("0f");
        boneFrameLabel.style.fontSize = 11;
        boneFrameLabel.style.color = new Color(0.84f, 0.88f, 0.94f);
        boneFrameLabel.style.marginLeft = 4;
        boneFrameLabel.style.marginRight = 4;
        foot.Add(boneFrameLabel);

        var nextBtn = new Button(() => app.Seek(Mathf.Min(Mathf.Max(0, app.Project.duration - 1), app.Frame + 1))) { text = ">" };
        nextBtn.AddToClassList("bone-step-btn");
        foot.Add(nextBtn);

        boneKfChips = new VisualElement();
        boneKfChips.style.flexDirection = FlexDirection.Row;
        boneKfChips.style.flexGrow = 1;
        boneKfChips.style.overflow = Overflow.Hidden;
        boneKfChips.style.marginLeft = 6;
        foot.Add(boneKfChips);
    }

    void AddBoneAction(VisualElement parent, string label, Action action)
    {
        var btn = new Button(action) { text = label };
        btn.AddToClassList("bone-act-btn");
        parent.Add(btn);
    }

    void FillBoneWindow()
    {
        if (boneWindow == null || !skeletonMode) return;
            var actor = Acting();
        if (actor == null) { SetSkeletonMode(false); return; }

        boneWinTitle.text = actor.name + " · " + JointLabel(selectedJoint);
        boneFrameLabel.text = app.Frame + "f";
        // 影响范围输入框反映当前帧姿态键的实际宽度（这一帧还没有键时显示默认值 6）。
        if (boneSpreadField != null)
        {
            var cur = actor?.poses?.Find(k => k.start == app.Frame);
            boneSpreadField.SetValueWithoutNotify((cur != null ? cur.displacementWidth : 8).ToString());
        }

        // 1. 仅在真正被握点/交接锁定导致拖不动时提示（平时零干扰）
        string ownerText = app.FightInspectBoneOwner(actor, app.Frame, selectedJoint);
        bool controlledByGrip = ownerText.Contains("当前由握点控制");
        boneOwnerLabel.style.display = controlledByGrip ? DisplayStyle.Flex : DisplayStyle.None;
        boneOwnerActions.Clear();
        if (controlledByGrip)
        {
            boneOwnerLabel.text = "当前由握点控制，拖动前可一键接管";
            boneOwnerLabel.EnableInClassList("warn", true);
            boneOwnerActions.style.display = DisplayStyle.Flex;
            var releaseBtn = new Button(() => ReleaseGripForBone(actor, selectedJoint)) { text = "手调接管此段" };
            releaseBtn.AddToClassList("bone-kf-chip");
            releaseBtn.AddToClassList("on");
            boneOwnerActions.Add(releaseBtn);
        }
        else
        {
            boneOwnerActions.style.display = DisplayStyle.None;
        }

        // 2. 骨骼树
        FillBoneTree();

        // 3. 当前帧改动列表
        boneModList.Clear();
        var currentPose = actor.poses?.Find(k => k.start == app.Frame);
        int modCount = 0;
        if (currentPose != null)
        {
            if (currentPose.pelvisOffset.sqrMagnitude > 1e-6f)
            {
                AddBoneModRow("Pelvis", $"重心 ({currentPose.pelvisOffset.x:0.00}, {currentPose.pelvisOffset.y:0.00}, {currentPose.pelvisOffset.z:0.00})m");
                modCount++;
            }
            if (currentPose.joints != null)
            {
                foreach (var j in currentPose.joints)
                {
                    if (j.degrees.sqrMagnitude < 1e-4f) continue;
                    AddBoneModRow(j.joint, $"({j.degrees.x:0.0}°, {j.degrees.y:0.0}°, {j.degrees.z:0.0}°)");
                    modCount++;
                }
            }
        }
        if (modCount == 0)
        {
            var empty = new Label("当前帧尚未手调，直接在画面拖旋转环或改下方数值");
            empty.style.fontSize = 10;
            empty.style.color = new Color(0.48f, 0.54f, 0.64f);
            empty.style.paddingLeft = 4;
            empty.style.paddingTop = 4;
            boneModList.Add(empty);
        }

        // 4. XYZ 轴微调（骨盆 + W 模式调重心位移，其余调局部旋转）
        boneAxesHost.Clear();
        bool editingPelvisMove = selectedJoint == "Pelvis" && gizmoTool == GizmoTool.Move;
        if (editingPelvisMove)
        {
            Vector3 com = SamplePoseComAtFrame(actor, app.Frame);
            AddBoneAxisRow("重心-X", com.x, -0.35f, 0.35f, 0.02f, "0.00", v => CommitPelvisOffset(actor, new Vector3(v, com.y, com.z)));
            AddBoneAxisRow("重心-Y", com.y, -0.35f, 0.35f, 0.02f, "0.00", v => CommitPelvisOffset(actor, new Vector3(com.x, v, com.z)));
            AddBoneAxisRow("重心-Z", com.z, -0.35f, 0.35f, 0.02f, "0.00", v => CommitPelvisOffset(actor, new Vector3(com.x, com.y, v)));
                }
                else
                {
            Vector3 deg = SampleBoneDegreesAtFrame(actor, app.Frame, selectedJoint);
            AddBoneAxisRow("旋转-X", deg.x, -160f, 160f, 5f, "0.0", v => CommitBoneDegrees(actor, selectedJoint, new Vector3(v, deg.y, deg.z)));
            AddBoneAxisRow("旋转-Y", deg.y, -160f, 160f, 5f, "0.0", v => CommitBoneDegrees(actor, selectedJoint, new Vector3(deg.x, v, deg.z)));
            AddBoneAxisRow("旋转-Z", deg.z, -160f, 160f, 5f, "0.0", v => CommitBoneDegrees(actor, selectedJoint, new Vector3(deg.x, deg.y, v)));
        }

        // 5. 底部已有修改帧快捷芯片
        boneKfChips.Clear();
        if (actor.poses != null && actor.poses.Count > 0)
        {
            var sorted = new List<ActorPoseKey>(actor.poses);
            sorted.Sort((a, b) => a.start.CompareTo(b.start));
            foreach (var pk in sorted)
            {
                int pf = pk.start;
                var chip = new Button(() => { app.Seek(pf); FillBoneWindow(); }) { text = pf + "f" };
                chip.AddToClassList("bone-kf-chip");
                if (pf == app.Frame) chip.AddToClassList("on");
                boneKfChips.Add(chip);
            }
        }
    }

    void FillBoneTree()
    {
        if (boneTreeList == null) return;
        boneTreeList.Clear();
            var actor = Acting();
        if (actor == null) return;
        var available = new HashSet<string>(app.Stage.PoseJointsForActor(actor.id));
        var currentPose = actor.poses?.Find(k => k.start == app.Frame);

        foreach (var spec in SkeletonTree)
        {
            if (available.Count > 0 && !available.Contains(spec.id)) continue;
            string cn = JointLabel(spec.id);
            if (!string.IsNullOrEmpty(boneSearchFilter) &&
                cn.IndexOf(boneSearchFilter, StringComparison.OrdinalIgnoreCase) < 0 &&
                spec.id.IndexOf(boneSearchFilter, StringComparison.OrdinalIgnoreCase) < 0)
                continue;

            bool modified = currentPose != null && (
                (spec.id == "Pelvis" && currentPose.pelvisOffset.sqrMagnitude > 1e-6f) ||
                (currentPose.joints != null && currentPose.joints.Exists(j => j.joint == spec.id && j.degrees.sqrMagnitude > 1e-4f)));

            string bid = spec.id;
            var row = Box(boneTreeList, "bone-node");
            row.style.paddingLeft = 6 + spec.depth * 10;
            if (selectedJoint == bid) row.AddToClassList("sel");

            var lbl = new Label(cn) { pickingMode = PickingMode.Ignore };
            lbl.AddToClassList("bone-node-lbl");
            row.Add(lbl);
            if (modified) Box(row, "bone-dot").pickingMode = PickingMode.Ignore;

            row.RegisterCallback<PointerDownEvent>(e =>
            {
                selectedJoint = bid;
                gizmoTool = IsIkEndEffector(bid) ? GizmoTool.Move : GizmoTool.Rotate;
                RefreshGizmoToolbar();
                FillBoneWindow();
                gizmoOverlay?.MarkDirtyRepaint();
                e.StopPropagation();
            });
        }
    }

    void AddBoneModRow(string jointId, string summary)
    {
        var row = Box(boneModList, "bone-mod-row");
        var name = new Label(JointLabel(jointId)) { pickingMode = PickingMode.Ignore };
        name.AddToClassList("bone-mod-name");
        var val = new Label(summary) { pickingMode = PickingMode.Ignore };
        val.AddToClassList("bone-mod-val");
        row.Add(name);
        row.Add(val);
        row.RegisterCallback<PointerDownEvent>(e =>
        {
            selectedJoint = jointId;
            FillBoneWindow();
            gizmoOverlay?.MarkDirtyRepaint();
            e.StopPropagation();
        });
    }

    void AddBoneAxisRow(string label, float value, float min, float max, float step, string fmt, Action<float> onCommit)
    {
        var row = Box(boneAxesHost, "bone-axis-row");
        var tag = new Label(label);
        tag.AddToClassList("bone-axis-tag");
        row.Add(tag);

        var minus = new Button(() => onCommit(Mathf.Clamp(value - step, min, max))) { text = "-" };
        minus.AddToClassList("bone-step-btn");
        row.Add(minus);

        var field = new TextField { value = value.ToString(fmt, CultureInfo.InvariantCulture) };
        field.AddToClassList("bone-axis-input");
        field.RegisterCallback<FocusOutEvent>(_ =>
        {
            if (float.TryParse(field.value, NumberStyles.Float, CultureInfo.InvariantCulture, out float parsed))
                onCommit(Mathf.Clamp(parsed, min, max));
            else
                field.SetValueWithoutNotify(value.ToString(fmt, CultureInfo.InvariantCulture));
        });
        field.RegisterCallback<KeyDownEvent>(e =>
        {
            if (e.keyCode == KeyCode.Return || e.keyCode == KeyCode.KeypadEnter)
            {
                if (float.TryParse(field.value, NumberStyles.Float, CultureInfo.InvariantCulture, out float parsed))
                    onCommit(Mathf.Clamp(parsed, min, max));
                e.StopPropagation();
            }
        });
        row.Add(field);

        var plus = new Button(() => onCommit(Mathf.Clamp(value + step, min, max))) { text = "+" };
        plus.AddToClassList("bone-step-btn");
        row.Add(plus);

        var slider = new Slider(min, max) { value = Mathf.Clamp(value, min, max) };
        slider.AddToClassList("bone-axis-slider");
        slider.RegisterValueChangedCallback(e => onCommit(e.newValue));
        row.Add(slider);
    }

    Vector3 SampleBoneDegreesAtFrame(CastActor actor, int frame, string jointId)
    {
        if (actor?.poses == null || string.IsNullOrEmpty(jointId)) return Vector3.zero;
        var exact = actor.poses.Find(k => k.start == frame)?.joints?.Find(j => j.joint == jointId);
        if (exact != null) return exact.degrees;
        var list = new List<(int frame, Vector3 value)>();
        foreach (var pk in actor.poses)
        {
            var j = pk.joints?.Find(x => x.joint == jointId);
            if (j != null) list.Add((pk.start, j.degrees));
        }
        return list.Count > 0 ? ActorPoseRig.EvaluateSmoothChannel(list, frame) : Vector3.zero;
    }

    Vector3 SamplePoseComAtFrame(CastActor actor, int frame)
    {
        if (actor?.poses == null) return Vector3.zero;
        var exact = actor.poses.Find(k => k.start == frame);
        if (exact != null && exact.pelvisOffset.sqrMagnitude > 1e-6f) return exact.pelvisOffset;
        var list = new List<(int frame, Vector3 value)>();
        foreach (var pk in actor.poses)
            if (pk.pelvisOffset.sqrMagnitude > 1e-6f) list.Add((pk.start, pk.pelvisOffset));
        return list.Count > 0 ? ActorPoseRig.EvaluateSmoothChannel(list, frame) : Vector3.zero;
    }

    void CommitBoneDegrees(CastActor actor, string jointId, Vector3 degrees)
    {
        if (!CanWriteActorTrack(actor, "pose", out string reason)) { statusLabel.text = reason; return; }
        app.FightSetBoneKey(actor, app.Frame, jointId, degrees);
        FillBoneWindow();
        FillTimeline();
        gizmoOverlay?.MarkDirtyRepaint();
    }

    void CommitPelvisOffset(CastActor actor, Vector3 offset)
    {
        if (!CanWriteActorTrack(actor, "pose", out string reason)) { statusLabel.text = reason; return; }
        app.FightSetComKey(actor, app.Frame, offset);
        FillBoneWindow();
        FillTimeline();
        gizmoOverlay?.MarkDirtyRepaint();
    }

    void ReleaseGripForBone(CastActor actor, string jointId)
    {
        string side = jointId.StartsWith("Left") ? "Left" : "Right";
        app.Edit("手调接管当前握点", () =>
        {
            app.Project.contacts?.RemoveAll(c => c.actor == actor.id && c.hand == side && c.WeightAt(app.Frame) > 0.01f);
            app.Project.handoffs?.RemoveAll(h =>
                (h.giver == actor.id && h.giverHand == side && app.Frame >= h.frame - h.approach && app.Frame <= h.frame + h.release) ||
                (h.receiver == actor.id && h.receiverHand == side && app.Frame >= h.frame - h.approach && app.Frame <= h.frame + h.release));
        });
        statusLabel.text = "已解除当前帧握点约束，可自由手调该手腕";
        FillBoneWindow();
    }

    void ResetSelectedBoneAtCurrentFrame()
    {
        var actor = Acting();
        if (actor == null) return;
        if (!CanWriteActorTrack(actor, "pose", out string reason)) { statusLabel.text = reason; return; }
        app.Edit("重置选中骨骼", () =>
        {
            var pk = actor.poses?.Find(k => k.start == app.Frame);
            if (pk == null) return;
            if (selectedJoint == "Pelvis") pk.pelvisOffset = Vector3.zero;
            pk.joints?.RemoveAll(j => j.joint == selectedJoint);
            CleanupEmptyPoseKey(actor, pk);
        });
        FillBoneWindow();
        FillTimeline();
    }

    void ResetCurrentFrameAllBones()
    {
        var actor = Acting();
        if (actor == null) return;
        if (!CanWriteActorTrack(actor, "pose", out string reason)) { statusLabel.text = reason; return; }
        app.Edit("还原当前帧骨骼改动", () => actor.poses?.RemoveAll(k => k.start == app.Frame));
        FillBoneWindow();
        FillTimeline();
    }

    static void CleanupEmptyPoseKey(CastActor actor, ActorPoseKey pk)
    {
        if (pk.pelvisOffset.sqrMagnitude < 1e-6f && (pk.joints == null || pk.joints.Count == 0))
            actor.poses?.Remove(pk);
    }

    // ---------- 写入目标检查（与时间线双向联动） ----------
    bool CanWriteActorTrack(CastActor actor, string trackKey, out string reason)
    {
        reason = "";
        if (actor == null) { reason = "未选中角色"; return false; }
        if (actor.IsSubTrackLocked(trackKey))
        {
            reason = $"「{actor.name} · {SubTrackLabel(trackKey)}」已锁定，解锁后才能写入";
            return false;
        }
        // 如果该角色展开了子轨且用户明确选定了另一条不相干的子轨，提示切轨而不悄悄误写
        if (expandedActors.Contains(actor.id) &&
            activeWriteActorId == actor.id &&
            !string.IsNullOrEmpty(activeWriteSubTrack) &&
            activeWriteSubTrack != trackKey)
        {
            reason = $"当前选中子轨为「{SubTrackLabel(activeWriteSubTrack)}」（试摆不写入）；点「{SubTrackLabel(trackKey)}」轨可记录关键帧";
            return false;
        }
        return true;
    }

    // ---------- 3D Gizmo 与蓝色骨架绘制（Painter2D） ----------
    bool ProjectWorldToViewport(Vector3 worldPos, out Vector2 localViewportPos)
    {
        localViewportPos = Vector2.zero;
        var cam = app.Stage.FilmCamera;
        if (cam == null) return false;
        var screen = cam.WorldToScreenPoint(worldPos);
        if (screen.z <= cam.nearClipPlane + 0.05f) return false;
        var origin = viewport.worldBound;
        if (float.IsNaN(origin.width) || origin.width < 16f) return false;
        float s = Scale;
        float x = screen.x / s - origin.xMin;
        float y = (Screen.height - screen.y) / s - origin.yMin;
        if (x < -120f || x > origin.width + 120f || y < -120f || y > origin.height + 120f) return false;
        localViewportPos = new Vector2(x, y);
        return true;
    }

    bool TryGetGizmoTarget(out Vector3 pivot, out Vector3 position, out Vector3 rotation, out Vector3 scale, out bool isActor, out bool isSkeleton)
    {
        pivot = position = rotation = Vector3.zero;
        scale = Vector3.one;
        isActor = isSkeleton = false;

        if (app.Playing || app.Exporting || app.Stage.FilmCamera == null) return false;

        if (skeletonMode)
        {
            var actor = Acting();
            if (actor == null) return false;
            if (string.IsNullOrEmpty(selectedJoint)) selectedJoint = "Spine";
            if (!app.Stage.TryGetPoseJoint(actor.id, selectedJoint, out pivot, out var boneRot)) return false;
            isActor = true;
            isSkeleton = true;
            position = SamplePoseComAtFrame(actor, app.Frame);
            rotation = boneRot.eulerAngles;
            return true;
        }

        if (viewportFocus == "camera" || viewportFocus == "camera_aim")
        {
            if (directorViewMode == "film") return false;
            var shot = app.Project.ShotAt(app.Frame);
            StagePlayback.SampleCamera(shot, app.Frame, filmCamGizmoSample);
            position = viewportFocus == "camera" ? filmCamGizmoSample.position : filmCamGizmoSample.aim;
            pivot = position;
            return true;
        }

        if (viewportFocus == "prop" && !string.IsNullOrEmpty(selectedProp))
        {
            var prop = app.Project.props.Find(p => p.id == selectedProp);
            if (prop == null) return false;
            PropAnimation.SampleEuler(prop, app.Frame, out position, out rotation, out scale);
            pivot = app.PropBounds(prop.id, out var pb) ? pb.center : position;
            return true;
        }

        if (viewportFocus == "actor")
        {
        var actor = Acting();
            if (actor == null) return false;
            StagePlayback.Route(actor, app.Frame, out position, out float yaw);
            rotation = new Vector3(0f, yaw, 0f);
            scale = Vector3.one * actor.Scale;
            pivot = app.Stage.GetActorBounds(actor.id, out var ab) ? ab.center : position + Vector3.up * 0.9f;
            isActor = true;
            return true;
        }

        return false;
    }

    Vector3 GizmoToolAxis(int index, Vector3 rotation, GizmoTool tool, bool isSkeleton, CastActor actor)
    {
        if (isSkeleton && actor != null)
        {
            if (tool == GizmoTool.Move)
            {
                StagePlayback.Route(actor, app.Frame, out _, out float yaw);
                return Quaternion.Euler(0f, yaw, 0f) * GizmoAxes[index];
            }
            if (app.Stage.TryGetPoseJoint(actor.id, selectedJoint, out _, out var boneRot))
                return boneRot * GizmoAxes[index];
        }
        if (tool == GizmoTool.Scale) return Quaternion.Euler(rotation) * GizmoAxes[index];
        if (tool == GizmoTool.Rotate && index != 1)
            return Quaternion.Euler(index == 2 ? rotation.x : 0f, rotation.y, 0f) * GizmoAxes[index];
        return GizmoAxes[index];
    }

    void DrawViewportGizmoAndSkeleton(MeshGenerationContext ctx)
    {
        gizmoHits.Clear();
        boneScreenNodes.Clear();
        gizmoVisible = false;

        if (app.Playing || app.Exporting || app.Stage.FilmCamera == null) return;
        var p = ctx.painter2D;

        // 1. 骨骼模式下绘制干净的 DCC 参考地网格 + 雷火映画风格蓝色骨架
        if (skeletonMode)
        {
            var actor = Acting();
            if (actor != null)
            {
                DrawStudioFloorGrid(p, actor);
                DrawBlueSkeleton(p, actor);
            }
        }
        else
        {
            // 仅在选中角色时于脚底地面绘制精致 3D 透视选中光环（替代旧的廉价 2D 底部大括号）
            if (viewportFocus == "actor")
            {
                var selActor = Acting();
                if (selActor != null) DrawActorGroundHalo(p, selActor);
            }
            if (directorViewMode != "film")
            {
                // 非成片视角下绘制场景内的 3D 电影摄影机图标、视锥线与瞄点（支持直接点选拖拽！）
                DrawFilmCameraGizmo(p);
            }
        }

        // 2. 绘制当前选中对象/骨骼的三轴 Gizmo
        if (!TryGetGizmoTarget(out var pivot, out _, out var rotation, out _, out bool isActor, out bool isSkeleton))
            return;
        if (!ProjectWorldToViewport(pivot, out var center)) return;

        var cam = app.Stage.FilmCamera;
        var origin = viewport.worldBound;
        float depth = cam.WorldToViewportPoint(pivot).z;
        if (depth <= cam.nearClipPlane + 0.05f) return;
        float perPixel = Vector3.Distance(
            cam.ViewportToWorldPoint(new Vector3(0f, 0f, depth)),
            cam.ViewportToWorldPoint(new Vector3(0f, 1f, depth))) / Mathf.Max(1f, origin.height);

        gizmoVisible = true;
        gizmoCenterScreen = center;

        // 骨骼模式下：手部/骨盆支持 W 末端 IK 拖拽与 E 旋转；其余骨骼默认旋转球
        GizmoTool effectiveTool = gizmoTool;
        if (isSkeleton)
        {
            if (IsIkEndEffector(selectedJoint))
            {
                if (effectiveTool == GizmoTool.Scale) effectiveTool = GizmoTool.Move;
            }
            else if (effectiveTool != GizmoTool.Rotate)
            {
                effectiveTool = GizmoTool.Rotate;
            }
        }

        var actorObj = isActor ? Acting() : null;

        if (effectiveTool == GizmoTool.Rotate)
        {
            const int segments = 48;
            float baseRadiusPx = isSkeleton ? 48f : 56f;

            // 外圈淡白参考环（雷火映画/Maya 旋转球质感）
            p.strokeColor = new Color(0.88f, 0.92f, 1.0f, 0.28f);
            p.lineWidth = 1.4f;
            p.BeginPath();
            p.Arc(center, baseRadiusPx + 6f, 0f, 360f);
            p.Stroke();

            for (int i = 0; i < 3; i++)
            {
                if (isActor && !isSkeleton && i != 1) continue; // 角色对象模式仅保留 Y 轴转身环
                var axis = GizmoToolAxis(i, rotation, GizmoTool.Rotate, isSkeleton, actorObj);
                bool active = dragGizmoAxis == i || (dragGizmoAxis < 0 && hoverAxis == i);
                var color = active ? GizmoHoverColor : GizmoAxisColors[i];

                var u = Vector3.Cross(axis, Mathf.Abs(axis.y) < 0.85f ? Vector3.up : Vector3.forward).normalized;
                var v = Vector3.Cross(axis, u);
                float radiusWorld = perPixel * (baseRadiusPx - i * 2.5f);

                Vector2 prev = Vector2.zero;
                bool hasPrev = ProjectWorldToViewport(pivot + u * radiusWorld, out prev);
                p.strokeColor = color;
                p.lineWidth = active ? 3.2f : 2.1f;

                for (int j = 1; j <= segments; j++)
                {
                    float ang = j * (Mathf.PI * 2f / segments);
                    Vector3 worldPt = pivot + radiusWorld * (Mathf.Cos(ang) * u + Mathf.Sin(ang) * v);
                    if (!ProjectWorldToViewport(worldPt, out var next)) { hasPrev = false; continue; }
                    if (hasPrev)
                    {
                        p.BeginPath();
                        p.MoveTo(prev);
                        p.LineTo(next);
                        p.Stroke();

                        float segLen = Vector2.Distance(prev, next);
                        if (segLen > 1f)
                        {
                            gizmoHits.Add(new GizmoHitSegment
                            {
                                a = prev,
                                b = next,
                                axis = i,
                                tangent = (next - prev) / segLen,
                                unitsPerPixel = (360f / segments) / segLen
                            });
                        }
                    }
                    prev = next;
                    hasPrev = true;
                }
            }
        }
        else
        {
            float armPx = isSkeleton ? 54f : 68f;
            for (int i = 0; i < 3; i++)
            {
                var axis = GizmoToolAxis(i, rotation, effectiveTool, isSkeleton, actorObj);
                bool active = dragGizmoAxis == i || (dragGizmoAxis < 0 && hoverAxis == i);
                var color = active ? GizmoHoverColor : GizmoAxisColors[i];

                if (!ProjectWorldToViewport(pivot + axis * perPixel * armPx, out var end)) continue;
                var d = end - center;
                float len = d.magnitude;
                float axisUnits = armPx * perPixel / Mathf.Max(len, 1f);

                if (len < 10f)
                {
                    DrawFilledSquare(p, center, 5f, color);
                    gizmoHits.Add(new GizmoHitSegment { a = center + Vector2.down * 4f, b = center + Vector2.up * 4f, axis = i, tangent = Vector2.up, unitsPerPixel = perPixel });
                    continue;
                }

                var dir = d / len;
                var perp = new Vector2(-dir.y, dir.x);
                p.strokeColor = color;
                p.lineWidth = active ? 3.2f : 2.2f;
                p.BeginPath();
                p.MoveTo(center + dir * 7f);
                p.LineTo(end);
                p.Stroke();

                if (effectiveTool == GizmoTool.Move)
                {
                    // 实心三角箭头（Maya / Unity 风格）
                    p.fillColor = color;
                    p.BeginPath();
                    p.MoveTo(end + dir * 4f);
                    p.LineTo(end - dir * 10f + perp * 4.5f);
                    p.LineTo(end - dir * 10f - perp * 4.5f);
                    p.ClosePath();
                    p.Fill();
                }
                else
                {
                    // 实心方块缩放柄
                    DrawFilledSquare(p, end, active ? 5.5f : 4.5f, color);
                }

                gizmoHits.Add(new GizmoHitSegment
                {
                    a = center + dir * 10f,
                    b = end + dir * 4f,
                    axis = i,
                    tangent = dir,
                    unitsPerPixel = axisUnits
                });
            }

            // 中心自由平拖 / 等比缩放手柄
            bool centerActive = dragGizmoAxis == 3 || (dragGizmoAxis < 0 && hoverAxis == 3);
            Color centerCol = centerActive ? GizmoHoverColor : new Color(0.95f, 0.96f, 1.0f, 0.92f);
            if (effectiveTool == GizmoTool.Scale)
            {
                DrawFilledSquare(p, center, centerActive ? 6.5f : 5.5f, centerCol);
            }
            else
            {
                p.fillColor = new Color(centerCol.r, centerCol.g, centerCol.b, 0.25f);
                p.strokeColor = centerCol;
                p.lineWidth = 1.8f;
                p.BeginPath();
                p.Arc(center, 7f, 0f, 360f);
                p.Fill();
                p.Stroke();
            }
        }
    }

    void DrawActorGroundHalo(Painter2D p, CastActor actor)
    {
        // 用演员本帧真实双脚中点与接地底面定位，绝不偏移（无论走位、对战位移还是下蹲都严格落在脚正下方）
        Vector3 center;
        if (app.Stage.GetActorBounds(actor.id, out var bounds))
        {
            center = new Vector3(bounds.center.x, bounds.min.y + 0.008f, bounds.center.z);
            if (app.Stage.TryGetPoseJoint(actor.id, "LeftFoot", out var lf, out _) &&
                app.Stage.TryGetPoseJoint(actor.id, "RightFoot", out var rf, out _))
            {
                center.x = (lf.x + rf.x) * 0.5f;
                center.z = (lf.z + rf.z) * 0.5f;
            }
        }
        else if (app.Stage.GetActorPosition(actor.id, out var livePos))
        {
            center = new Vector3(livePos.x, livePos.y + 0.008f, livePos.z);
        }
        else return;

        float radius = 0.23f * Mathf.Max(0.5f, actor.Scale);
        const int segs = 40;
        p.strokeColor = new Color(0.94f, 0.96f, 1.0f, 0.42f);
        p.lineWidth = 1.25f;
        Vector2 prev = Vector2.zero;
        bool hasPrev = false;
        for (int i = 0; i <= segs; i++)
        {
            float a = i * (Mathf.PI * 2f / segs);
            Vector3 wp = new Vector3(center.x + Mathf.Cos(a) * radius, center.y, center.z + Mathf.Sin(a) * radius);
            if (!ProjectWorldToViewport(wp, out var sp)) { hasPrev = false; continue; }
            if (hasPrev) { p.BeginPath(); p.MoveTo(prev); p.LineTo(sp); p.Stroke(); }
            prev = sp;
            hasPrev = true;
        }
    }

    void DrawFilmCameraGizmo(Painter2D p)
    {
        filmCamIconVisible = false;
        filmAimIconVisible = false;
        var shot = app.Project.ShotAt(app.Frame);
        StagePlayback.SampleCamera(shot, app.Frame, filmCamGizmoSample);
        Vector3 camPos = filmCamGizmoSample.position;
        Vector3 camAim = filmCamGizmoSample.aim;
        if (shot != null && app.Stage.TryCameraTarget(shot.target, out var tracked))
            camAim = tracked + filmCamGizmoSample.targetOffset;

        bool camSel = viewportFocus == "camera";
        bool aimSel = viewportFocus == "camera_aim";
        Color camCol = camSel ? GizmoHoverColor : new Color(0.95f, 0.78f, 0.34f, 0.96f);
        Color aimCol = aimSel ? GizmoHoverColor : new Color(0.45f, 0.82f, 1.0f, 0.90f);

        // 绘制电影摄影机 3D 视锥骨架（4 条视锥射线 + 前框）
        Vector3 fwd = (camAim - camPos);
        if (fwd.sqrMagnitude < 1e-4f) fwd = Vector3.forward;
        fwd.Normalize();
        Vector3 right = Vector3.Cross(Vector3.up, fwd);
        if (right.sqrMagnitude < 1e-4f) right = Vector3.right; else right.Normalize();
        Vector3 up = Vector3.Cross(fwd, right).normalized;

        float coneLen = 0.85f, halfW = 0.44f, halfH = 0.25f;
        Vector3 fc = camPos + fwd * coneLen;
        Vector3[] corners =
        {
            fc - right * halfW + up * halfH,
            fc + right * halfW + up * halfH,
            fc + right * halfW - up * halfH,
            fc - right * halfW - up * halfH,
        };

        if (ProjectWorldToViewport(camPos, out var camPt))
        {
            filmCamIconVisible = true;
            filmCamIconScreen = camPt;

            p.strokeColor = new Color(camCol.r, camCol.g, camCol.b, 0.55f);
            p.lineWidth = 1.4f;
            var sc = new Vector2[4];
            bool allOk = true;
            for (int i = 0; i < 4; i++)
            {
                if (!ProjectWorldToViewport(corners[i], out sc[i])) { allOk = false; break; }
                p.BeginPath(); p.MoveTo(camPt); p.LineTo(sc[i]); p.Stroke();
            }
            if (allOk)
            {
                p.BeginPath();
                p.MoveTo(sc[0]); p.LineTo(sc[1]); p.LineTo(sc[2]); p.LineTo(sc[3]);
                p.ClosePath(); p.Stroke();
            }

            // 连到瞄点的视线参考线
            if (ProjectWorldToViewport(camAim, out var aimPt))
            {
                filmAimIconVisible = true;
                filmAimIconScreen = aimPt;
                p.strokeColor = new Color(aimCol.r, aimCol.g, aimCol.b, 0.42f);
                p.lineWidth = 1.2f;
                p.BeginPath(); p.MoveTo(camPt); p.LineTo(aimPt); p.Stroke();

                // 瞄点十字靶标（可点选拖拽镜头朝向）
                p.strokeColor = aimCol;
                p.lineWidth = aimSel ? 2.4f : 1.6f;
                p.BeginPath(); p.Arc(aimPt, aimSel ? 8f : 6f, 0f, 360f); p.Stroke();
                p.BeginPath(); p.MoveTo(aimPt + Vector2.left * 9f); p.LineTo(aimPt + Vector2.right * 9f); p.Stroke();
                p.BeginPath(); p.MoveTo(aimPt + Vector2.up * 9f); p.LineTo(aimPt + Vector2.down * 9f); p.Stroke();
            }

            // 绘制实体感摄影机图标（机身 + 双胶片盘 + 镜头锥）
            p.fillColor = new Color(0.11f, 0.14f, 0.19f, 0.92f);
            p.strokeColor = camCol;
            p.lineWidth = camSel ? 2.4f : 1.8f;
            // 机身矩形
            p.BeginPath();
            p.MoveTo(new Vector2(camPt.x - 13f, camPt.y - 7f));
            p.LineTo(new Vector2(camPt.x + 7f, camPt.y - 7f));
            p.LineTo(new Vector2(camPt.x + 7f, camPt.y + 8f));
            p.LineTo(new Vector2(camPt.x - 13f, camPt.y + 8f));
            p.ClosePath();
            p.Fill(); p.Stroke();
            // 镜头锥
            p.BeginPath();
            p.MoveTo(new Vector2(camPt.x + 7f, camPt.y - 3f));
            p.LineTo(new Vector2(camPt.x + 15f, camPt.y - 7f));
            p.LineTo(new Vector2(camPt.x + 15f, camPt.y + 8f));
            p.LineTo(new Vector2(camPt.x + 7f, camPt.y + 4f));
            p.ClosePath();
            p.Fill(); p.Stroke();
            // 顶部双胶片盘
            p.BeginPath(); p.Arc(new Vector2(camPt.x - 8f, camPt.y - 11f), 4.2f, 0f, 360f); p.Fill(); p.Stroke();
            p.BeginPath(); p.Arc(new Vector2(camPt.x + 1f, camPt.y - 11f), 4.2f, 0f, 360f); p.Fill(); p.Stroke();
        }
    }

    void DrawStudioFloorGrid(Painter2D p, CastActor actor)
    {
        StagePlayback.Route(actor, app.Frame, out var rootPos, out _);
        float y = rootPos.y;
        const int half = 5;
        const float step = 0.45f;
        var minor = new Color(0.75f, 0.80f, 0.88f, 0.11f);
        var axisX = new Color(0.92f, 0.36f, 0.34f, 0.34f);
        var axisZ = new Color(0.32f, 0.64f, 0.96f, 0.34f);

        for (int i = -half; i <= half; i++)
        {
            float d = i * step;
            var a1 = new Vector3(rootPos.x - half * step, y, rootPos.z + d);
            var b1 = new Vector3(rootPos.x + half * step, y, rootPos.z + d);
            if (ProjectWorldToViewport(a1, out var p1) && ProjectWorldToViewport(b1, out var p2))
            {
                p.strokeColor = i == 0 ? axisX : minor;
                p.lineWidth = i == 0 ? 1.5f : 1f;
                p.BeginPath(); p.MoveTo(p1); p.LineTo(p2); p.Stroke();
            }

            var a2 = new Vector3(rootPos.x + d, y, rootPos.z - half * step);
            var b2 = new Vector3(rootPos.x + d, y, rootPos.z + half * step);
            if (ProjectWorldToViewport(a2, out var q1) && ProjectWorldToViewport(b2, out var q2))
            {
                p.strokeColor = i == 0 ? axisZ : minor;
                p.lineWidth = i == 0 ? 1.5f : 1f;
                p.BeginPath(); p.MoveTo(q1); p.LineTo(q2); p.Stroke();
            }
        }
    }

    void DrawBlueSkeleton(Painter2D p, CastActor actor)
    {
        var projected = new Dictionary<string, Vector2>();
        foreach (var spec in SkeletonTree)
        {
            if (app.Stage.TryGetPoseJoint(actor.id, spec.id, out var wPos, out _) &&
                ProjectWorldToViewport(wPos, out var sp))
            {
                projected[spec.id] = sp;
                boneScreenNodes.Add(new BoneScreenNode { id = spec.id, pos = sp });
            }
        }

        // 绘制蓝色半透明骨锥（参考雷火映画蓝骨视觉）
        var boneFill = new Color(0.16f, 0.42f, 0.98f, 0.36f);
        var boneEdge = new Color(0.32f, 0.62f, 1.00f, 0.85f);
        foreach (var spec in SkeletonTree)
        {
            if (spec.parent == null || !projected.TryGetValue(spec.parent, out var a) || !projected.TryGetValue(spec.id, out var b))
                continue;
            var d = b - a;
            float len = d.magnitude;
            if (len < 3f) continue;
            var dir = d / len;
            var perp = new Vector2(-dir.y, dir.x);
            float w = Mathf.Clamp(len * 0.14f, 3.5f, 9.5f);
            var shoulder = a + dir * Mathf.Min(len * 0.25f, 12f);

            bool sel = selectedJoint == spec.id || selectedJoint == spec.parent;
            p.fillColor = sel ? new Color(0.98f, 0.80f, 0.28f, 0.30f) : boneFill;
            p.strokeColor = sel ? GizmoHoverColor : boneEdge;
            p.lineWidth = sel ? 1.8f : 1.2f;
            p.BeginPath();
            p.MoveTo(a);
            p.LineTo(shoulder + perp * w);
            p.LineTo(b);
            p.LineTo(shoulder - perp * w);
            p.ClosePath();
            p.Fill();
            p.Stroke();
        }

        // 绘制关节圆点（手部与骨盆画青色菱形 IK 拖拽手柄，一眼辨识可直接拖）
        foreach (var node in boneScreenNodes)
        {
            bool sel = selectedJoint == node.id;
            bool hov = hoverBoneId == node.id;
            if (IsIkEndEffector(node.id))
            {
                float d = sel ? 8.5f : hov ? 7.5f : 6.5f;
                p.fillColor = sel ? GizmoHoverColor : new Color(0.20f, 0.88f, 0.96f, 0.92f);
                p.strokeColor = new Color(0.05f, 0.09f, 0.14f, 0.98f);
                p.lineWidth = 1.6f;
                p.BeginPath();
                p.MoveTo(new Vector2(node.pos.x, node.pos.y - d));
                p.LineTo(new Vector2(node.pos.x + d, node.pos.y));
                p.LineTo(new Vector2(node.pos.x, node.pos.y + d));
                p.LineTo(new Vector2(node.pos.x - d, node.pos.y));
                p.ClosePath();
                p.Fill();
                p.Stroke();
            }
            else
            {
                float r = sel ? 5.5f : hov ? 4.8f : 3.6f;
                p.fillColor = sel ? GizmoHoverColor : hov ? new Color(0.62f, 0.86f, 1f, 0.95f) : new Color(0.24f, 0.56f, 1f, 0.92f);
                p.strokeColor = new Color(0.06f, 0.10f, 0.18f, 0.95f);
                p.lineWidth = 1.4f;
                p.BeginPath();
                p.Arc(node.pos, r, 0f, 360f);
                p.Fill();
                p.Stroke();
            }
        }
    }

    static void DrawFilledSquare(Painter2D p, Vector2 c, float half, Color color)
    {
        p.fillColor = color;
        p.BeginPath();
        p.MoveTo(new Vector2(c.x - half, c.y - half));
        p.LineTo(new Vector2(c.x + half, c.y - half));
        p.LineTo(new Vector2(c.x + half, c.y + half));
        p.LineTo(new Vector2(c.x - half, c.y + half));
        p.ClosePath();
        p.Fill();
    }

    Vector2 PanelToViewportLocal(Vector2 panelPoint)
    {
        var origin = viewport.worldBound;
        return new Vector2(panelPoint.x - origin.xMin, panelPoint.y - origin.yMin);
    }

    int HitTestGizmo(Vector2 localMouse, out Vector2 tangent, out float units)
    {
        tangent = Vector2.right;
        units = 0.01f;
        if (!gizmoVisible) return -1;

        // 优先中心点（移动/缩放模式）
        if (gizmoTool != GizmoTool.Rotate && Vector2.Distance(localMouse, gizmoCenterScreen) <= 10f)
            return 3;

        int bestAxis = -1;
        float bestDist = 11f;
        foreach (var seg in gizmoHits)
        {
            var d = seg.b - seg.a;
            float len = d.magnitude;
            if (len < 0.01f) continue;
            var t = d / len;
            float along = Mathf.Clamp(Vector2.Dot(localMouse - seg.a, t), 0f, len);
            float dist = Vector2.Distance(localMouse, seg.a + t * along);
            if (dist < bestDist)
            {
                bestDist = dist;
                bestAxis = seg.axis;
                tangent = seg.tangent;
                units = seg.unitsPerPixel;
            }
        }
        return bestAxis;
    }

    string HitTestBoneNode(Vector2 localMouse)
    {
        if (!skeletonMode) return null;
        string best = null;
        float bestDist = 11f;
        foreach (var node in boneScreenNodes)
        {
            float d = Vector2.Distance(localMouse, node.pos);
            if (d < bestDist) { bestDist = d; best = node.id; }
        }
        return best;
    }

    // ---------- 视口 Gizmo & 骨架指针事件 ----------
    bool TryBeginViewportGizmoOrBoneDown(PointerDownEvent e)
    {
        if (app.Playing || app.Exporting) return false;

        // 纯色手K摄影棚内：右键 / Alt+左键 360° 环绕，中键垂直平移
        if (skeletonMode && (e.button == 1 || (e.button == 0 && e.altKey)))
        {
            studioOrbiting = true;
            studioCamPreset = "custom";
            RefreshStudioCamButtons();
            studioCamDragMouse = e.position;
            studioCamStartYaw = studioOrbitYaw;
            studioCamStartPitch = studioOrbitPitch;
            root.CapturePointer(e.pointerId);
            return true;
        }
        if (skeletonMode && e.button == 2)
        {
            studioPanning = true;
            studioCamDragMouse = e.position;
            studioCamStartPanY = studioPanY;
            root.CapturePointer(e.pointerId);
            return true;
        }

        // 多视角观察模式下（persp/front/back/side/top）：Alt+左键 / 右键 环绕，中键平移（不改工程电影机位）
        if (!skeletonMode && directorViewMode != "film" && !app.Tracing &&
            (e.button == 1 || e.button == 2 || (e.button == 0 && e.altKey)))
        {
            if (e.button == 2)
            {
                dirPanning = true;
                dirCamDragMouse = e.position;
                dirStartTarget = dirOrbitTarget;
            }
            else
            {
                dirOrbiting = true;
                dirCamDragMouse = e.position;
                dirStartYaw = dirOrbitYaw;
                dirStartPitch = dirOrbitPitch;
            }
            root.CapturePointer(e.pointerId);
            return true;
        }

        // 主片场成片机位：Alt+左键 或 右键环绕旋转场景，中键平移场景（与 Maya / Unity 一致）
        if (!skeletonMode && directorViewMode == "film" && !app.Tracing && app.Stage.FilmCamera != null &&
            (e.button == 1 || e.button == 2 || (e.button == 0 && e.altKey)))
        {
            SnapshotSceneCamera();
            sceneCamMode = e.button == 2 ? 2 : 1;
            sceneCamDownMouse = e.position;
            sceneCamDragged = false;
            root.CapturePointer(e.pointerId);
            return true;
        }

        if (e.button != 0) return false;
        var local = PanelToViewportLocal(e.position);

        // 1. 先查 Gizmo 手柄命中
        int hitAxis = HitTestGizmo(local, out var tangent, out float units);
        if (hitAxis >= 0 && TryGetGizmoTarget(out var pivot, out var pos, out var rot, out var scl, out bool isActor, out bool isSkeleton))
        {
            dragGizmoAxis = hitAxis;
            dragGizmoSkeleton = isSkeleton;
            dragGizmoModified = false;
            dragGizmoPreviewOnly = false;
            dragGizmoStartMouse = e.position;
            dragGizmoTangent = tangent;
            dragGizmoUnits = units;
            dragGizmoPlaneOrigin = pivot;
            dragGizmoFrame = app.Frame;
            dragGizmoActor = isActor ? Acting() : null;
            dragGizmoProp = (!isActor && viewportFocus == "prop") ? app.Project.props.Find(p => p.id == selectedProp) : null;
            if (viewportFocus == "camera" || viewportFocus == "camera_aim") SnapshotSceneCamera();
            dragGizmoJoint = selectedJoint;
            dragGizmoStartPos = isSkeleton
                ? (selectedJoint == "Pelvis" ? SamplePoseComAtFrame(dragGizmoActor, app.Frame) : pivot)
                : pos;
            dragGizmoStartRot = isSkeleton ? SampleBoneDegreesAtFrame(dragGizmoActor, app.Frame, selectedJoint) : rot;
            dragGizmoStartScale = scl;
            dragGizmoStartActorScale = dragGizmoActor != null ? dragGizmoActor.Scale : 1f;

            // 检查当前写入目标权限
            if (dragGizmoActor != null)
            {
                string neededTrack = isSkeleton ? "pose" : "route";
                if (!CanWriteActorTrack(dragGizmoActor, neededTrack, out string reason))
                {
                    if (dragGizmoActor.IsSubTrackLocked(neededTrack))
                    {
                        statusLabel.text = reason;
                        dragGizmoAxis = -1;
                        return true;
                    }
                    dragGizmoPreviewOnly = true;
                    statusLabel.text = reason;
                }
            }

            root.CapturePointer(e.pointerId);
            gizmoOverlay?.MarkDirtyRepaint();
            return true;
        }

        // 1.5 非成片视角下点选 3D 电影摄影机图标或瞄点
        if (!skeletonMode && directorViewMode != "film")
        {
            if (filmCamIconVisible && Vector2.Distance(local, filmCamIconScreen) <= 18f)
            {
                viewportFocus = "camera";
                gizmoTool = GizmoTool.Move;
                RefreshGizmoToolbar();
                SelectTab("camera");
                statusLabel.text = "已选中电影摄影机 · 拖三轴箭头移动机位";
                gizmoOverlay?.MarkDirtyRepaint();
                return true;
            }
            if (filmAimIconVisible && Vector2.Distance(local, filmAimIconScreen) <= 14f)
            {
                viewportFocus = "camera_aim";
                gizmoTool = GizmoTool.Move;
                RefreshGizmoToolbar();
                SelectTab("camera");
                statusLabel.text = "已选中摄影机瞄点 · 拖三轴箭头调整镜头朝向";
                gizmoOverlay?.MarkDirtyRepaint();
                return true;
            }
        }

        // 2. 骨骼模式下点选任意关节（点手/骨盆自动切 W 末端 IK 拖拽，其余切 E 旋转）
        if (skeletonMode)
        {
            string hitBone = HitTestBoneNode(local);
            if (!string.IsNullOrEmpty(hitBone))
            {
                selectedJoint = hitBone;
                gizmoTool = IsIkEndEffector(hitBone) ? GizmoTool.Move : GizmoTool.Rotate;
                RefreshGizmoToolbar();
                FillBoneWindow();
                gizmoOverlay?.MarkDirtyRepaint();
                return true;
            }
        }

        return false;
    }

    static void WritePoseJointDegrees(ActorPoseKey pose, string jointId, Vector3 deg)
    {
        var j = pose.joints.Find(x => x.joint == jointId);
        if (j == null) { j = new JointOffset { joint = jointId }; pose.joints.Add(j); }
        j.degrees = deg;
    }

    bool HandleViewportPoseMove(PointerMoveEvent e)
    {
        // 多视角观察相机环绕 / 平移（不影响电影机位）
        if (dirOrbiting)
        {
            var d = (Vector2)e.position - dirCamDragMouse;
            dirOrbitYaw = dirStartYaw + d.x * 0.45f;
            dirOrbitPitch = Mathf.Clamp(dirStartPitch + d.y * 0.35f, -35f, 86f);
            UpdateDirectorObserverCamera();
            gizmoOverlay?.MarkDirtyRepaint();
            return true;
        }
        if (dirPanning)
        {
            var d = (Vector2)e.position - dirCamDragMouse;
            var cam = app.Stage.FilmCamera;
            if (cam != null)
            {
                float scalePan = dirOrbitDist * 0.0018f;
                dirOrbitTarget = dirStartTarget + (-cam.transform.right * d.x + cam.transform.up * d.y) * scalePan;
                UpdateDirectorObserverCamera();
                gizmoOverlay?.MarkDirtyRepaint();
            }
            return true;
        }

        // 主片场相机环绕（Alt+左键/右键）与平移（中键）
        if (sceneCamMode != 0)
        {
            Vector2 d = (Vector2)e.position - sceneCamDownMouse;
            if (!sceneCamDragged && d.sqrMagnitude < 9f) return true;
            if (!sceneCamDragged)
            {
                sceneCamDragged = true;
                if (EditingFocusedCamKey) app.BeginDrag(sceneCamMode == 1 ? "环绕旋转场景" : "平移摄影机");
            }
            if (sceneCamMode == 2)
            {
                var offset = (-sceneCamRight * d.x + sceneCamUp * d.y) * sceneCamMetersPerPixel;
                ReframeSceneCamera(sceneCamEye + offset, sceneCamStartAim + offset);
        }
        else
        {
                var vp = viewport.worldBound;
                float vpW = Mathf.Max(1f, vp.width), vpH = Mathf.Max(1f, vp.height);
                var arm = sceneCamEye - sceneCamFocal;
                float radius = Mathf.Max(0.1f, arm.magnitude);
                float azimuth = Mathf.Atan2(arm.x, arm.z) + d.x / vpW * Mathf.PI * 2f;
                float elevation = Mathf.Clamp(Mathf.Asin(Mathf.Clamp(arm.y / radius, -1f, 1f)) + d.y / vpH * Mathf.PI, -1.55334f, 1.55334f);
                var offset = radius * new Vector3(Mathf.Sin(azimuth) * Mathf.Cos(elevation), Mathf.Sin(elevation), Mathf.Cos(azimuth) * Mathf.Cos(elevation));
                var eye = sceneCamFocal + offset;
                ReframeSceneCamera(eye, eye - offset.normalized * sceneCamAimDist);
            }
            return true;
        }

        // 纯色手K摄影棚相机环绕 / 垂直平移
        if (studioOrbiting)
        {
            var d = (Vector2)e.position - studioCamDragMouse;
            studioOrbitYaw = studioCamStartYaw + d.x * 0.45f;
            studioOrbitPitch = Mathf.Clamp(studioCamStartPitch + d.y * 0.35f, -35f, 82f);
            UpdatePoseStudioCamera();
            gizmoOverlay?.MarkDirtyRepaint();
            return true;
        }
        if (studioPanning)
        {
            var d = (Vector2)e.position - studioCamDragMouse;
            studioPanY = Mathf.Clamp(studioCamStartPanY + d.y * 0.004f, -0.8f, 1.0f);
            UpdatePoseStudioCamera();
            gizmoOverlay?.MarkDirtyRepaint();
            return true;
        }

        // 拖动悬浮骨骼窗口
        if (draggingBoneWin && boneWindow != null)
        {
            var winDelta = (Vector2)e.position - boneWinDragStartMouse;
            var vb = viewport.worldBound;
            float nx = Mathf.Clamp(boneWinDragStartPos.x + winDelta.x, 4f, Mathf.Max(4f, vb.width - 120f));
            float ny = Mathf.Clamp(boneWinDragStartPos.y + winDelta.y, 4f, Mathf.Max(4f, vb.height - 60f));
            boneWindow.style.left = nx;
            boneWindow.style.top = ny;
            return true;
        }

        // 悬停高亮反馈
        if (dragGizmoAxis < 0)
        {
            if (viewport.worldBound.Contains(e.position))
            {
                var local = PanelToViewportLocal(e.position);
                int nextAxis = HitTestGizmo(local, out _, out _);
                string nextBone = skeletonMode ? HitTestBoneNode(local) : null;
                if (nextAxis != hoverAxis || nextBone != hoverBoneId)
                {
                    hoverAxis = nextAxis;
                    hoverBoneId = nextBone;
                    gizmoOverlay?.MarkDirtyRepaint();
                }
            }
            return false;
        }

        // 执行 Gizmo 拖拽
        Vector2 mouseDelta = (Vector2)e.position - dragGizmoStartMouse;
        if (!dragGizmoModified && mouseDelta.sqrMagnitude < 4f) return true;
        if (dragGizmoPreviewOnly) return true;

        if (!dragGizmoModified)
        {
            dragGizmoModified = true;
            string desc = dragGizmoSkeleton
                ? $"调整骨骼 {JointLabel(dragGizmoJoint)}"
                : dragGizmoActor != null ? $"变换 {dragGizmoActor.name}" : $"变换 {dragGizmoProp?.name}";
            app.BeginDrag(desc);
        }

        float pixels = Vector2.Dot(mouseDelta, dragGizmoTangent);
        float delta = pixels * dragGizmoUnits;

        if (dragGizmoSkeleton && dragGizmoActor != null)
        {
            var pose = DirectorApp.FindOrCreatePoseKey(dragGizmoActor, dragGizmoFrame, app.Project.duration, dragGizmoJoint);
            selectedPoseId = pose.id;
            if (dragGizmoJoint == "Pelvis" && gizmoTool == GizmoTool.Move)
            {
                Vector3 nextCom = dragGizmoStartPos;
                if (dragGizmoAxis == 3)
                {
                    nextCom.x = Mathf.Clamp(dragGizmoStartPos.x + mouseDelta.x * 0.0022f, -0.35f, 0.35f);
                    nextCom.y = Mathf.Clamp(dragGizmoStartPos.y - mouseDelta.y * 0.0022f, -0.35f, 0.35f);
        }
        else
        {
                    nextCom[dragGizmoAxis] = Mathf.Clamp(dragGizmoStartPos[dragGizmoAxis] + delta, -0.35f, 0.35f);
                }
                pose.pelvisOffset = nextCom;
                // 压低或偏移重心时自动钉脚、双膝朝前自然弯曲并补偿双脚踝贴平地面
                if (app.Stage.TrySolvePelvisIK(dragGizmoActor.id, nextCom,
                    out var lThigh, out var lShin, out var lFoot,
                    out var rThigh, out var rShin, out var rFoot))
                {
                    WritePoseJointDegrees(pose, "LeftThigh", lThigh);
                    WritePoseJointDegrees(pose, "LeftShin", lShin);
                    WritePoseJointDegrees(pose, "LeftFoot", lFoot);
                    WritePoseJointDegrees(pose, "RightThigh", rThigh);
                    WritePoseJointDegrees(pose, "RightShin", rShin);
                    WritePoseJointDegrees(pose, "RightFoot", rFoot);
                }
                statusLabel.text = $"{dragGizmoActor.name} 重心IK ({nextCom.x:0.00}, {nextCom.y:0.00}, {nextCom.z:0.00})m · 双脚贴地";
            }
            else if ((dragGizmoJoint == "LeftHand" || dragGizmoJoint == "RightHand") && gizmoTool == GizmoTool.Move)
            {
                Vector3 targetWorld = dragGizmoStartPos;
                var cam = app.Stage.FilmCamera;
                if (dragGizmoAxis == 3 && cam != null)
                {
                    // 中心圆沿相机平行平面自由拖拽手部（与 Cascadeur / Blender 手感一致）
                    var ray = cam.ScreenPointToRay(ToScreen(e.position));
                    var camPlane = new Plane(-cam.transform.forward, dragGizmoStartPos);
                    if (camPlane.Raycast(ray, out float enter)) targetWorld = ray.GetPoint(enter);
                }
                else
                {
                    StagePlayback.Route(dragGizmoActor, dragGizmoFrame, out _, out float actorYaw);
                    Vector3 worldAxis = Quaternion.Euler(0f, actorYaw, 0f) * GizmoAxes[dragGizmoAxis];
                    targetWorld = dragGizmoStartPos + worldAxis * delta;
                }
                if (app.Stage.TrySolveHandIK(dragGizmoActor.id, dragGizmoJoint, targetWorld,
                    out string upperId, out var upperDeg, out string midId, out var midDeg))
                {
                    WritePoseJointDegrees(pose, upperId, upperDeg);
                    WritePoseJointDegrees(pose, midId, midDeg);
                    statusLabel.text = $"{dragGizmoActor.name} [{JointLabel(dragGizmoJoint)}] IK 联动完成";
                }
            }
            else
            {
                Vector3 deg = dragGizmoStartRot;
                deg[dragGizmoAxis] = Mathf.Clamp(dragGizmoStartRot[dragGizmoAxis] + delta, -160f, 160f);
                WritePoseJointDegrees(pose, dragGizmoJoint, deg);
                statusLabel.text = $"{dragGizmoActor.name} [{JointLabel(dragGizmoJoint)}] ({deg.x:0.0}°, {deg.y:0.0}°, {deg.z:0.0}°)";
            }
            app.PreviewDrag();
            FillBoneWindow();
            return true;
        }

        if (dragGizmoActor != null)
        {
            if (gizmoTool == GizmoTool.Scale)
            {
                float factor = Mathf.Exp(Mathf.Clamp((dragGizmoAxis == 3 ? mouseDelta.x : pixels) / 90f, -1.5f, 1.5f));
                dragGizmoActor.scale = Mathf.Clamp(dragGizmoStartActorScale * factor, 0.25f, 3.0f);
                statusLabel.text = $"{dragGizmoActor.name} 整体缩放：{dragGizmoActor.scale:0.00}x";
                app.PreviewDrag();
                return true;
            }

            MoveKey key = EnsureActorRouteKey(dragGizmoActor, dragGizmoFrame, dragGizmoStartPos, dragGizmoStartRot.y);
            if (gizmoTool == GizmoTool.Move)
            {
                Vector3 nextPos = dragGizmoStartPos;
                if (dragGizmoAxis == 3)
                {
                    var ray = app.Stage.FilmCamera.ScreenPointToRay(ToScreen(e.position));
                    if (Mathf.Abs(ray.direction.y) > 1e-4f)
                    {
                        float t = (dragGizmoStartPos.y - ray.origin.y) / ray.direction.y;
                        if (t > 0f)
                        {
                            var pt = ray.origin + ray.direction * t;
                            nextPos = new Vector3(Mathf.Clamp(pt.x, -12f, 12f), dragGizmoStartPos.y, Mathf.Clamp(pt.z, -8f, 8f));
                        }
                    }
                }
                else
                {
                    nextPos = dragGizmoStartPos + GizmoAxes[dragGizmoAxis] * delta;
                    nextPos.x = Mathf.Clamp(nextPos.x, -12f, 12f);
                    nextPos.z = Mathf.Clamp(nextPos.z, -8f, 8f);
                    // Y 轴贴地自动吸附（符合 Maya/Unity 引擎直觉）
                    if (dragGizmoAxis == 1)
                    {
                        nextPos.y = Mathf.Clamp(nextPos.y, -0.5f, 6f);
                        if (Mathf.Abs(nextPos.y) < 0.06f) nextPos.y = 0f;
                    }
                }
                if (key != null) key.position = nextPos;
                if (dragGizmoFrame == 0 || dragGizmoActor.path.Count == 0) dragGizmoActor.position = nextPos;
                statusLabel.text = $"{dragGizmoActor.name} 位置 ({nextPos.x:0.00}, {nextPos.y:0.00}, {nextPos.z:0.00})";
            }
            else if (gizmoTool == GizmoTool.Rotate)
            {
                float yaw = dragGizmoStartRot.y + delta;
                if (key != null) key.yaw = yaw;
                if (dragGizmoFrame == 0 || dragGizmoActor.path.Count == 0) dragGizmoActor.yaw = yaw;
                statusLabel.text = $"{dragGizmoActor.name} 朝向 {yaw:0.0}°";
            }
            app.PreviewDrag();
            return true;
        }

        if (viewportFocus == "camera" || viewportFocus == "camera_aim")
        {
            Vector3 nextPos = dragGizmoStartPos;
            if (dragGizmoAxis == 3)
            {
                var ray = app.Stage.FilmCamera.ScreenPointToRay(ToScreen(e.position));
                if (Mathf.Abs(ray.direction.y) > 1e-4f)
                {
                    float t = (dragGizmoStartPos.y - ray.origin.y) / ray.direction.y;
                    if (t > 0f) nextPos = ray.origin + ray.direction * t;
                }
            }
            else
            {
                nextPos = dragGizmoStartPos + GizmoAxes[dragGizmoAxis] * delta;
            }
            var camKey = EditSceneCamKey();
            if (viewportFocus == "camera")
            {
                camKey.position = nextPos;
                statusLabel.text = $"电影摄影机位置 ({nextPos.x:0.00}, {nextPos.y:0.00}, {nextPos.z:0.00})";
            }
            else
            {
                camKey.aim = nextPos;
                statusLabel.text = $"摄影机瞄点 ({nextPos.x:0.00}, {nextPos.y:0.00}, {nextPos.z:0.00})";
            }
            app.PreviewDrag();
            return true;
        }

        if (dragGizmoProp != null)
        {
            var pKey = EnsurePropKey(dragGizmoProp, dragGizmoFrame, dragGizmoStartPos, dragGizmoStartRot, dragGizmoStartScale);
            if (gizmoTool == GizmoTool.Move)
            {
                Vector3 nextPos = dragGizmoStartPos;
                if (dragGizmoAxis == 3)
                {
                    var ray = app.Stage.FilmCamera.ScreenPointToRay(ToScreen(e.position));
                    if (Mathf.Abs(ray.direction.y) > 1e-4f)
                    {
                        float t = (dragGizmoStartPos.y - ray.origin.y) / ray.direction.y;
                        if (t > 0f)
                        {
                            var pt = ray.origin + ray.direction * t;
                            nextPos = new Vector3(Mathf.Clamp(pt.x, -12f, 12f), dragGizmoStartPos.y, Mathf.Clamp(pt.z, -8f, 8f));
                        }
                    }
                }
                else
                {
                    nextPos = dragGizmoStartPos + GizmoAxes[dragGizmoAxis] * delta;
                }
                if (pKey != null) pKey.position = nextPos;
                if (dragGizmoFrame == 0 || pKey == null) dragGizmoProp.position = nextPos;
                statusLabel.text = $"{dragGizmoProp.name} 位置 ({nextPos.x:0.00}, {nextPos.y:0.00}, {nextPos.z:0.00})";
            }
            else if (gizmoTool == GizmoTool.Rotate)
            {
                Vector3 nextRot = dragGizmoStartRot;
                nextRot[dragGizmoAxis] = dragGizmoStartRot[dragGizmoAxis] + delta;
                if (pKey != null) pKey.rotation = nextRot;
                if (dragGizmoFrame == 0 || pKey == null) dragGizmoProp.rotation = nextRot;
                statusLabel.text = $"{dragGizmoProp.name} 旋转 ({nextRot.x:0.0}°, {nextRot.y:0.0}°, {nextRot.z:0.0}°)";
            }
            else
            {
                Vector3 nextScale = dragGizmoStartScale;
                float factor = Mathf.Exp(Mathf.Clamp((dragGizmoAxis == 3 ? mouseDelta.x : pixels) / 80f, -2.5f, 2.5f));
                if (dragGizmoAxis == 3)
                {
                    nextScale = new Vector3(
                        Mathf.Clamp(dragGizmoStartScale.x * factor, 0.05f, 10f),
                        Mathf.Clamp(dragGizmoStartScale.y * factor, 0.05f, 10f),
                        Mathf.Clamp(dragGizmoStartScale.z * factor, 0.05f, 10f));
                }
                else
                {
                    nextScale[dragGizmoAxis] = Mathf.Clamp(dragGizmoStartScale[dragGizmoAxis] * factor, 0.05f, 10f);
                }
                if (pKey != null) pKey.scale = nextScale;
                if (dragGizmoFrame == 0 || pKey == null) dragGizmoProp.scale = nextScale;
                statusLabel.text = $"{dragGizmoProp.name} 缩放 ({nextScale.x:0.00}, {nextScale.y:0.00}, {nextScale.z:0.00})";
            }
            app.PreviewDrag();
            return true;
        }

        return false;
    }

    static MoveKey EnsureActorRouteKey(CastActor actor, int frame, Vector3 pos, float yaw)
    {
        if (actor.path == null) actor.path = new List<MoveKey>();
        if (frame == 0 && actor.path.Count == 0) return null;
        if (actor.path.Count == 0)
            actor.path.Add(new MoveKey { frame = 0, position = actor.position, yaw = actor.yaw, ease = true });
        var key = actor.path.Find(k => k.frame == frame);
        if (key == null)
        {
            key = new MoveKey { frame = frame, position = pos, yaw = yaw, ease = true };
            actor.path.Add(key);
            actor.path.Sort((a, b) => a.frame.CompareTo(b.frame));
        }
        return key;
    }

    static PropTransformKey EnsurePropKey(StageProp prop, int frame, Vector3 pos, Vector3 rot, Vector3 scale)
    {
        if (frame == 0 && (prop.motion == null || prop.motion.Count == 0)) return null;
        if (prop.motion == null) prop.motion = new List<PropTransformKey>();
        var key = prop.motion.Find(k => k.frame == frame);
        if (key == null)
        {
            key = new PropTransformKey { frame = frame, position = pos, rotation = rot, scale = scale, curve = "Smooth" };
            prop.motion.Add(key);
            prop.motion.Sort((a, b) => a.frame.CompareTo(b.frame));
        }
        return key;
    }

    bool EndViewportPoseDrag()
    {
        if (dirOrbiting || dirPanning)
        {
            dirOrbiting = false;
            dirPanning = false;
            return true;
        }
        if (sceneCamMode != 0)
        {
            if (sceneCamDragged)
            {
                if (EditingFocusedCamKey)
                {
                    app.EndDrag();
                    statusLabel.text = "已更新第 " + focusedCamKey.frame + " 帧机位关键帧";
                }
                else statusLabel.text = "取景未落键 · 右键「镜头」轨道写 K";
                seenKey = "";
            }
            sceneCamMode = 0;
            sceneCamDragged = false;
            sceneCamKey = null;
            return true;
        }
        if (studioOrbiting || studioPanning)
        {
            studioOrbiting = false;
            studioPanning = false;
            return true;
        }
        if (draggingBoneWin)
        {
            draggingBoneWin = false;
            return true;
        }
        if (dragGizmoAxis < 0) return false;
        if (dragGizmoModified)
        {
            app.EndDrag();
            seenKey = "";
        }
        dragGizmoAxis = -1;
        dragGizmoModified = false;
        dragGizmoPreviewOnly = false;
        dragGizmoActor = null;
        dragGizmoProp = null;
        gizmoOverlay?.MarkDirtyRepaint();
        return true;
    }

    void UpdateViewportPosePins()
    {
        if (gizmoOverlay == null) return;
        bool hideAll = app.Playing || app.Exporting;
        if (hideAll && clipPreview) CloseClipApply();
        if (hideAll && skeletonMode) SetSkeletonMode(false);
        if (hideAll && directorViewMode != "film") SetDirectorViewMode("film");
        if (gizmoBar != null) gizmoBar.style.display = hideAll ? DisplayStyle.None : DisplayStyle.Flex;
        if (viewAngleBar != null) viewAngleBar.style.display = (!hideAll && !skeletonMode) ? DisplayStyle.Flex : DisplayStyle.None;
        if (boneWindow != null) boneWindow.style.display = (!hideAll && skeletonMode) ? DisplayStyle.Flex : DisplayStyle.None;
        if (studioCamBar != null) studioCamBar.style.display = (!hideAll && skeletonMode) ? DisplayStyle.Flex : DisplayStyle.None;
        if (!hideAll && skeletonMode) UpdatePoseStudioCamera();
        else if (!hideAll && directorViewMode != "film") UpdateDirectorObserverCamera();
        gizmoOverlay.MarkDirtyRepaint();
    }

    void DeleteSelectedSceneItem()
    {
        if (viewportFocus == "prop" && !string.IsNullOrEmpty(selectedProp))
        {
            var prop = app.Project.props.Find(p => p.id == selectedProp);
            if (prop != null)
            {
                string name = prop.name;
                app.FightRemoveProp(prop.id);
                selectedProp = null;
                viewportFocus = null;
                statusLabel.text = "已从场景移除道具「" + name + "」（可 Ctrl+Z 撤销）";
                seenKey = "";
                return;
            }
        }

        if (viewportFocus == "actor" && !string.IsNullOrEmpty(acting))
        {
            var actor = app.FightActor(acting);
            if (actor != null)
            {
                string name = actor.name;
                if (skeletonMode) SetSkeletonMode(false);
                app.FightRemoveActor(actor.id);
                acting = app.Project.actors.Count > 0 ? app.Project.actors[0].id : null;
                viewportFocus = acting != null ? "actor" : null;
                statusLabel.text = "已从场景移除角色「" + name + "」（可 Ctrl+Z 撤销）";
                seenKey = "";
                return;
            }
        }

        if (selectedBeat != null)
        {
            app.FightRemoveBeat(selectedBeat);
            selectedBeat = null;
            seenKey = "";
        }
    }
}
