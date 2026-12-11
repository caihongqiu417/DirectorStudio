using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.UIElements;

/* 剪映 / PR 风格折叠多轨时间线：每名角色默认占一行，点击展开按需添加子轨，
   选中子轨即为视口写入目标，折叠只隐藏界面，静音才不参与播放，锁定防误改。 */
public sealed partial class DirectorDesk
{
    VisualElement timeline, laneCam, laneA, laneB, laneFx, playhead, actorTrackHost, addTrackMenu, rulerLane;
    ScrollView timelineScroll;
    readonly Dictionary<string, VisualElement> actorMasterLanes = new Dictionary<string, VisualElement>();
    readonly List<(string id, VisualElement row)> actorDropRows = new List<(string, VisualElement)>();
    int bandStyle = 0;          // 「影响范围」色带样式：0 渐变山形 / 1 细描边 / 2 刻度 / 3 实心胶囊
    bool bandStylePreview;      // 样式预览：并排画四种
    readonly HashSet<string> expandedActors = new HashSet<string>();
    string activeWriteActorId, activeWriteSubTrack;
    int selectedActionCueIndex = -1;
    string selectedActionActorId;

    bool scrubbing;
    VisualElement dragBlock;
    string dragBeat;
    ActionCue dragActionCue;
    DialogueCue dragSpeechCue;
    FaceKey dragFaceKey;
    MoveKey dragRouteKey;
    float dragStartX;
    int dragStartFrame;
    int dragTrim, dragStartLength; // 0 整体移动 · 1 左缘裁剪起点 · 2 右缘裁剪终点
    bool blockMoved;
    TextField promptField;

    static readonly (string key, string label, string icon)[] AllSubTrackDefs =
    {
        ("route", "行走", "walk"),
        ("action", "动作", "karate"),
        ("face", "表情／视线", "mood-smile"),
        ("speech", "台词", "microphone"),
        ("pose", "手调姿态", "bone"),
    };

    static string SubTrackLabel(string key)
    {
        foreach (var def in AllSubTrackDefs) if (def.key == key) return def.label;
        return key ?? "";
    }

    static string SubTrackIcon(string key)
    {
        foreach (var def in AllSubTrackDefs) if (def.key == key) return def.icon;
        return "circle-dot";
    }

    void EnsureSubTrackOpenAndActive(CastActor actor, string trackKey)
    {
        if (actor == null || string.IsNullOrEmpty(trackKey)) return;
        if (actor.openSubTracks == null) actor.openSubTracks = new List<string>();
        if (!actor.openSubTracks.Contains(trackKey)) actor.openSubTracks.Add(trackKey);
        activeWriteActorId = actor.id;
        activeWriteSubTrack = trackKey;
    }

    VisualElement CreateTrackRow(VisualElement parent, string icon, string labelText, string tip, out Label headLabel, Action onHeadClick = null, Action<int> onRightClick = null, Action eyeToggle = null, bool eyeOn = false)
    {
        var track = Box(parent, "track");
        var h = Box(track, "track-head");
        // 眼睛（最左侧，可选）：控制这条轨的显示。
        if (eyeToggle != null)
        {
            var eyeBtn = new Button(eyeToggle) { text = "" };
            eyeBtn.AddToClassList("track-mini-btn");
            if (eyeOn) eyeBtn.AddToClassList("on");
            eyeBtn.Add(Icon(eyeOn ? "eye-off" : "eye"));
            Tip(eyeBtn, eyeOn ? "已隐藏（点击恢复显示）" : "隐藏这条轨");
            h.Add(eyeBtn);
        }
        h.Add(Icon(icon));
        // 没有眼睛的轨（镜头）：补一个与演员轨「眼睛」等宽的隐形占位，
        // 让图标对齐演员的展开箭头、名字也就左对齐——镜头与演员看起来是平级的，不是父级。
        if (eyeToggle == null)
        {
            var pad = new VisualElement { pickingMode = PickingMode.Ignore };
            pad.AddToClassList("track-mini-btn");
            pad.style.visibility = Visibility.Hidden;
            h.Insert(0, pad);
        }
        headLabel = new Label(labelText) { pickingMode = PickingMode.Ignore };
        headLabel.AddToClassList("track-name");
        headLabel.style.marginLeft = 6;
        h.Add(headLabel);
        if (!string.IsNullOrEmpty(tip)) Tip(h, tip);
        if (onHeadClick != null) h.RegisterCallback<ClickEvent>(_ => onHeadClick());
        var lane = Box(track, "lane");
        lane.RegisterCallback<PointerDownEvent>(e =>
        {
            // 右键写 K 对任意落点生效（点在片段/关键帧上也要能落键）。
            if (e.button == 1 && onRightClick != null) { CloseAddTrackMenu(); onRightClick(FrameAtLane(e.position)); e.StopPropagation(); return; }
            if (e.target != lane) return;
            CloseAddTrackMenu();
            scrubbing = true;
            root.CapturePointer(e.pointerId);
            Scrub(e.position);
        });
        return lane;
    }

    void BuildTimeline()
    {
        timeline = Box(root, "timeline");
        var transport = Box(timeline, "transport");
        Tool(transport, "player-skip-back", "回到开头", () => app.Seek(0));
        var play = Tool(transport, "player-play", "播放 / 暂停（空格）", () => app.TogglePlay());
        play.AddToClassList("on");
        playIcon = play.Q<Label>(className: "icon");
        frameLabel = new Label();
        frameLabel.AddToClassList("frame-label");
        transport.Add(frameLabel);
        var spacer = new VisualElement();
        spacer.style.flexGrow = 1;
        transport.Add(spacer);
        Tool(transport, "trash", "清空全部招式", () => { selectedBeat = null; app.FightClear(); });

        var rulerRow = Box(timeline, "ruler-row");
        var rHead = Box(rulerRow, "ruler-head");
        var rLbl = new Label("时间标尺 (帧)"); rLbl.AddToClassList("ruler-head-lbl"); rHead.Add(rLbl);
        rulerLane = Box(rulerRow, "ruler-lane");
        rulerLane.generateVisualContent += DrawTimelineRuler;
        rulerLane.RegisterCallback<PointerDownEvent>(e =>
        {
            CloseAddTrackMenu();
            scrubbing = true;
            root.CapturePointer(e.pointerId);
            Scrub(e.position);
        });

        timelineScroll = new ScrollView(ScrollViewMode.Vertical);
        timelineScroll.horizontalScrollerVisibility = ScrollerVisibility.Hidden;
        timelineScroll.AddToClassList("timeline-scroll");
        timeline.Add(timelineScroll);

        laneCam = CreateTrackRow(timelineScroll, "video", "镜头", "镜头与相机关键帧轨迹（右键写 K）", out _, null, WriteCameraKeyAt);
        actorTrackHost = new VisualElement();
        timelineScroll.Add(actorTrackHost);
        laneFx = CreateTrackRow(timelineScroll, "flame", "技能／道具", "技能命中与道具关键帧", out _, null, null, () =>
        {
            bool hidden = app.Project.hideFx;
            app.Edit(hidden ? "显示道具与特效" : "隐藏道具与特效", () => app.Project.hideFx = !hidden);
            FillTimeline();
        }, app.Project.hideFx);

        // 保留 laneA 指向有效轨道以供像素换算
        laneA = laneCam;
        laneB = laneFx;

        playhead = Box(timeline, "playhead");
        playhead.pickingMode = PickingMode.Ignore;
        Box(playhead, "playhead-cap").pickingMode = PickingMode.Ignore;
    }

    void DrawTimelineRuler(MeshGenerationContext ctx)
    {
        if (app == null || app.Project == null || rulerLane == null) return;
        float w = rulerLane.worldBound.width, h = rulerLane.worldBound.height;
        if (float.IsNaN(w) || w < 16f) return;
        int dur = Mathf.Max(1, app.Project.duration);
        int fps = Mathf.Max(1, app.Project.fps);
        float ppf = w / dur;
        int major = ppf * fps >= 48f ? fps : fps * 2;
        if (ppf * major < 42f) major = fps * 5;
        int minor = Mathf.Max(1, major / 4);

        var p = ctx.painter2D;
        for (int f = 0; f <= dur; f += minor)
        {
            float x = f * ppf;
            bool isMajor = (f % major) == 0;
            p.strokeColor = isMajor ? new Color(0.54f, 0.60f, 0.72f, 0.65f) : new Color(0.42f, 0.48f, 0.58f, 0.28f);
            p.lineWidth = isMajor ? 1.2f : 1f;
            p.BeginPath();
            p.MoveTo(new Vector2(x, isMajor ? h * 0.35f : h * 0.65f));
            p.LineTo(new Vector2(x, h));
            p.Stroke();
        }
    }

    float PixelsPerFrame => Mathf.Max(0.5f, laneCam.worldBound.width / Mathf.Max(1, app.Project.duration));

    void Scrub(Vector2 panelPoint)
    {
        float x = panelPoint.x - laneCam.worldBound.xMin;
        app.Seek(Mathf.RoundToInt(x / PixelsPerFrame));
    }

    int FrameAtLane(Vector2 panelPoint)
    {
        float x = panelPoint.x - laneCam.worldBound.xMin;
        return Mathf.Clamp(Mathf.RoundToInt(x / PixelsPerFrame), 0, Mathf.Max(0, app.Project.duration - 2));
    }

    // 轨道右键写 K：只有这个手势才落键。走位轨写行走关键帧，其余子轨暂不落键。
    void WriteSubTrackKey(CastActor actor, string trackKey, int frame)
    {
        if (actor == null || frame < 0 || frame >= app.Project.duration) return;
        if (trackKey != "route") return;
        StagePlayback.Route(actor, frame, out var pos, out float yaw);
        app.WriteRouteKey(actor, frame, pos, yaw);
        acting = actor.id; viewportFocus = "actor";
        activeWriteActorId = actor.id; activeWriteSubTrack = "route";
        app.Seek(frame);
        FillTimeline(); FillInspector();
        statusLabel.text = "已写入第 " + frame + " 帧行走关键帧";
    }

    void WriteCameraKeyAt(int frame)
    {
        if (app.Stage.HasPendingCamera)
        {
            // 有漫游取景：取景绑在当前播放头帧，直接在此帧落键。
            // 若按点击位置跳帧，临时机位会因换帧被丢弃，取景就退回原来的机位。
            RecordCameraKeyAtCurrentFrame();
            app.Stage.ClearPendingCamera();
            return;
        }
        if (frame < 0 || frame >= app.Project.duration) return;
        app.Seek(frame);
        RecordCameraKeyAtCurrentFrame();
    }

    // 统一的焦点关键帧：点哪个关键帧，播放头跳到它、属性面板跳到它的分区，
    // 并把它记为视口手势的编辑目标。机位键被聚焦时，环绕/平移/推拉直接改这个键的属性。
    string focusKind;
    object focusKey;
    string focusActorId, focusPropId;
    CameraKey focusedCamKey;

    // 统一标出「正在编辑的轨道」：任何关键帧被聚焦，它所在的轨道都用同一套视觉提示。
    static void MarkEditingLane(VisualElement lane, bool editing)
    {
        lane.EnableInClassList("write-target", editing);
        lane.style.backgroundColor = editing ? new Color(.98f, .72f, .27f, .12f) : StyleKeyword.Null;
    }

    // 清掉聚焦的关键帧：改选轨道/演员/物件时调用，保证 Delete 删的是当前选中的东西。
    void ClearFocusKey()
    {
        focusKey = null; focusKind = null; focusActorId = null; focusPropId = null; focusedCamKey = null;
    }

    // 统一删除：按当前聚焦/选中的东西删——关键帧 → 轨道 → 场景里的演员/道具。
    void DeleteSelection()
    {
        if (focusKey != null) { DeleteFocusedKey(); return; }
        if (!string.IsNullOrEmpty(activeWriteSubTrack) && !string.IsNullOrEmpty(activeWriteActorId))
        {
            var actor = app.FightActor(activeWriteActorId);
            if (actor != null) { DeleteSubTrack(actor, activeWriteSubTrack); return; }
        }
        DeleteSelectedSceneItem();
    }

    // 通用删除：删掉当前聚焦的关键帧（按类型分派），走 app.Edit 可撤销。
    void DeleteFocusedKey()
    {
        if (focusKey == null || string.IsNullOrEmpty(focusKind)) return;
        string kind = focusKind; object key = focusKey; string actorId = focusActorId, propId = focusPropId;
        bool removed = false;
        app.Edit("删除关键帧", () =>
        {
            switch (kind)
            {
                case "camera":
                    var shot = app.Project.ShotAt(app.Frame);
                    if (shot != null) removed = shot.keys.RemoveAll(k => k.frame == app.Frame) > 0;
                    break;
                case "route":
                    var ar = app.FightActor(actorId);
                    if (ar != null && ar.path != null) removed = ar.path.Remove(key as MoveKey);
                    break;
                case "face":
                    var af = app.FightActor(actorId);
                    if (af != null && af.face != null) removed = af.face.Remove(key as FaceKey);
                    break;
                case "pose":
                    var ap = app.FightActor(actorId);
                    if (ap != null && ap.poses != null) removed = ap.poses.Remove(key as ActorPoseKey);
                    break;
                case "speech":
                    removed = app.Project.dialogue.Remove(key as DialogueCue);
                    break;
                case "prop":
                    var prop = app.Project.props.Find(x => x.id == propId);
                    if (prop != null && prop.motion != null) removed = prop.motion.Remove(key as PropTransformKey);
                    break;
            }
        });
        focusKey = null; focusKind = null; focusedCamKey = null;
        statusLabel.text = removed ? "已删除关键帧（可 Ctrl+Z 撤销）" : "这里没有可删除的关键帧。";
        seenKey = "";
        FillTimeline(); FillInspector();
    }

    // 通用删除轨道：移除该演员的一条子轨（连同其数据），走 app.Edit 可撤销。
    void DeleteSubTrack(CastActor actor, string trackKey)
    {
        if (actor == null) return;
        string label = SubTrackLabel(trackKey);
        app.Edit("删除轨道 · " + label, () =>
        {
            if (actor.openSubTracks != null) actor.openSubTracks.RemoveAll(k => k == trackKey || (k != null && k.StartsWith("action") && trackKey == "action"));
            switch (trackKey)
            {
                case "route": actor.path?.Clear(); break;
                case "action": actor.actions?.Clear(); break;
                case "face": actor.face?.Clear(); actor.gaze?.Clear(); break;
                case "speech": app.Project.dialogue.RemoveAll(d => d.actor == actor.id); break;
                case "pose": actor.poses?.Clear(); break;
            }
        });
        if (activeWriteActorId == actor.id && activeWriteSubTrack == trackKey) activeWriteSubTrack = null;
        if (focusActorId == actor.id && focusKind == trackKey) { focusKey = null; focusKind = null; focusedCamKey = null; }
        statusLabel.text = "已删除「" + label + "」轨道（可 Ctrl+Z 撤销）";
        seenKey = "";
        FillTimeline(); FillInspector();
    }

    void FocusKey(string kind, object key, int frame, string actorId = null, string propId = null)
    {
        // 点关键帧即结束文本编辑：否则输入框还留着焦点，删除键会被当成删文字。
        if (root != null && root.focusController.focusedElement is TextField editing) editing.Blur();
        focusKind = kind; focusKey = key; focusActorId = actorId; focusPropId = propId;
        focusedCamKey = kind == "camera" ? key as CameraKey : null;
        app.Seek(frame);
        switch (kind)
        {
            case "camera":
                selectedBeat = null;
                SetInspector(true);
                SelectTab("camera");
                break;
            case "route":
                acting = actorId; viewportFocus = "actor";
                activeWriteActorId = actorId; activeWriteSubTrack = "route";
                actorSubTab = "walk";
                SetInspector(true);
                SelectTab("cast");
                break;
            case "face":
                acting = actorId; viewportFocus = "actor";
                activeWriteActorId = actorId; activeWriteSubTrack = "face";
                actorSubTab = "face";
                SetInspector(true);
                SelectTab("cast");
                break;
            case "pose":
                acting = actorId; viewportFocus = "actor";
                activeWriteActorId = actorId; activeWriteSubTrack = "pose";
                SetSkeletonMode(true);
                SetInspector(true);
                SelectTab("cast");
                break;
            case "speech":
                acting = actorId;
                activeWriteActorId = actorId; activeWriteSubTrack = "speech";
                actorSubTab = "speech";
                SetInspector(true);
                SelectTab("cast");
                break;
            case "prop":
                selectedProp = propId; viewportFocus = "prop";
                selectedBeat = null;
                SetInspector(true);
                SelectTab("props");
                break;
        }
    }

    void PlacePlayhead()
    {
        float x = laneCam.worldBound.xMin - timeline.worldBound.xMin + app.Frame * PixelsPerFrame;
        playhead.style.left = x;
    }

    VisualElement Block(VisualElement lane, float from, float frames, string kind, string label, bool trimmable = false)
    {
        var b = Box(lane, "block");
        b.AddToClassList(kind);
        b.style.left = from * PixelsPerFrame;
        b.style.width = Mathf.Max(6, frames * PixelsPerFrame - 2);
        if (label != null) b.Add(Text(label));
        // 可裁剪的片段：两侧画可见的裁剪把手，让玩家看得见「边缘可以拖」。
        if (trimmable && frames * PixelsPerFrame >= 22)
        {
            for (int side = 0; side < 2; side++)
            {
                var grip = new VisualElement { pickingMode = PickingMode.Ignore };
                grip.style.position = Position.Absolute;
                grip.style.top = Length.Percent(22);
                grip.style.height = Length.Percent(56);
                grip.style.width = 3;
                grip.style.borderTopLeftRadius = 2; grip.style.borderTopRightRadius = 2;
                grip.style.borderBottomLeftRadius = 2; grip.style.borderBottomRightRadius = 2;
                grip.style.backgroundColor = new Color(1, 1, 1, .45f);
                if (side == 0) grip.style.left = 2; else grip.style.right = 2;
                b.Add(grip);
            }
        }
        return b;
    }

    VisualElement Diamond(VisualElement lane, int frame, string kind, bool selected, string tip)
    {
        var d = Box(lane, "kf-diamond");
        d.AddToClassList(kind);
        if (selected) d.AddToClassList("sel");
        d.style.left = frame * PixelsPerFrame;
        if (!string.IsNullOrEmpty(tip)) Tip(d, tip);
        return d;
    }

    void CloseAddTrackMenu()
    {
        if (addTrackMenu != null) { addTrackMenu.RemoveFromHierarchy(); addTrackMenu = null; }
    }

    void ShowAddTrackMenu(CastActor actor, VisualElement anchor)
    {
        CloseAddTrackMenu();
        addTrackMenu = Box(root, "add-track-menu");
        var b = anchor.worldBound;
        var all = root.worldBound;
        addTrackMenu.style.left = Mathf.Clamp(b.xMin, 8f, Mathf.Max(8f, all.width - 190f));
        addTrackMenu.style.bottom = Mathf.Clamp(all.height - b.yMin + 4f, 40f, Mathf.Max(40f, all.height - 260f));

        foreach (var def in AllSubTrackDefs)
        {
            string key = def.key;
            var item = new Button(() =>
            {
                CloseAddTrackMenu();
                expandedActors.Add(actor.id);
                app.Edit("添加子轨 · " + def.label, () =>
                {
                    if (actor.openSubTracks == null) actor.openSubTracks = new List<string>();
                    if (!actor.openSubTracks.Contains(key)) actor.openSubTracks.Add(key);
                });
                activeWriteActorId = actor.id;
                activeWriteSubTrack = key;
                acting = actor.id;
                viewportFocus = "actor";
                if (key == "pose") SetSkeletonMode(true);
                FillTimeline();
                FillInspector();
            }) { text = "" };
            item.AddToClassList("add-track-item");
            item.Add(Icon(def.icon));
            item.Add(Text(def.label));
            addTrackMenu.Add(item);
        }
    }

    List<string> VisibleSubTracksFor(CastActor actor, DirectorProject project)
    {
        var list = new List<string>();
        void Include(string k) { if (!list.Contains(k)) list.Add(k); }

        if (actor.openSubTracks != null)
            foreach (var k in actor.openSubTracks)
                Include(k != null && k.StartsWith("action") ? "action" : k);

        // 若该角色已有对应轨道数据，展开时自动呈现
        if (actor.path != null && actor.path.Count > 0) Include("route");
        if (actor.actions != null && actor.actions.Count > 0) Include("action");
        if ((actor.face != null && actor.face.Count > 0) || (actor.gaze != null && actor.gaze.Count > 0)) Include("face");
        if (project.dialogue != null && project.dialogue.Exists(d => d.actor == actor.id)) Include("speech");
        if (actor.poses != null && actor.poses.Count > 0) Include("pose");

        // 展开空角色时默认只给最常用的行走，其余子轨用「＋」按需加。
        if (list.Count == 0) { Include("route"); }
        return list;
    }

    void FillTimeline()
    {
        var p = app.Project;
        laneCam.Clear();
        laneFx.Clear();
        actorTrackHost.Clear();
        actorMasterLanes.Clear();
        actorDropRows.Clear();

        if (float.IsNaN(laneCam.worldBound.width) || laneCam.worldBound.width < 8) return;

        // 1. 构造每个角色的主轨（默认 1 行）及按需展开的子轨
        for (int i = 0; i < p.actors.Count; i++)
        {
            var actor = p.actors[i];
            string aid = actor.id;
            bool expanded = expandedActors.Contains(aid);

            var masterRow = Box(actorTrackHost, "track");
            masterRow.AddToClassList("actor-master");
            if (acting == aid && viewportFocus == "actor") masterRow.AddToClassList("sel");

            var head = Box(masterRow, "track-head");
            // 眼睛（最左侧）：隐藏整个演员。
            var eyeBtn = new Button(() =>
            {
                bool hidden = actor.hidden;
                app.Edit(hidden ? "显示演员" : "隐藏演员", () => actor.hidden = !hidden);
                FillTimeline();
            }) { text = "" };
            eyeBtn.AddToClassList("track-mini-btn");
            if (actor.hidden) eyeBtn.AddToClassList("on");
            eyeBtn.Add(Icon(actor.hidden ? "eye-off" : "eye"));
            Tip(eyeBtn, actor.hidden ? "已隐藏（点击恢复显示）" : "隐藏该演员");
            head.Add(eyeBtn);
            var expBtn = new Button(() =>
            {
                if (expandedActors.Contains(aid)) expandedActors.Remove(aid);
                else expandedActors.Add(aid);
                FillTimeline();
            }) { text = "" };
            expBtn.AddToClassList("track-expand");
            expBtn.Add(Icon(expanded ? "chevron-down" : "chevron-right"));
            Tip(expBtn, expanded ? "折叠子轨（不影响播放）" : "展开子轨");
            head.Add(expBtn);

            var nameLbl = new Label(actor.name) { pickingMode = PickingMode.Ignore };
            nameLbl.AddToClassList("track-name");
            head.Add(nameLbl);

            var addBtn = new Button(() => ShowAddTrackMenu(actor, expBtn)) { text = "" };
            addBtn.AddToClassList("track-mini-btn");
            addBtn.Add(Icon("plus"));
            Tip(addBtn, "添加子轨（行走 / 动作 / 表情 / 台词 / 手调姿态）。动作片段从左侧拖到这一行。");
            head.Add(addBtn);

            head.RegisterCallback<PointerDownEvent>(e =>
            {
                if (e.target == eyeBtn || e.target == expBtn || e.target == addBtn) return;
                if (root != null && root.focusController.focusedElement is TextField editing) editing.Blur();
                ClearFocusKey();
                acting = aid;
                viewportFocus = "actor";
                activeWriteActorId = aid;
                activeWriteSubTrack = null;
                selectedBeat = null;
                SetInspector(true);
                FillDrawer();
                FillInspector();
                FillTimeline();
            });

            var masterLane = Box(masterRow, "lane");
            masterLane.RegisterCallback<PointerDownEvent>(e =>
            {
                if (e.button == 1) { CloseAddTrackMenu(); WriteSubTrackKey(actor, "route", FrameAtLane(e.position)); e.StopPropagation(); return; }
                if (e.target != masterLane) return;
                CloseAddTrackMenu();
                scrubbing = true;
                root.CapturePointer(e.pointerId);
                Scrub(e.position);
            });
            actorMasterLanes[aid] = masterLane;
            actorDropRows.Add((aid, masterRow));
            MarkEditingLane(masterLane, focusKind == "route" && focusActorId == aid && !expanded);

            if (i == 0) laneA = masterLane;
            if (i == 1) laneB = masterLane;

            // 折叠态在主轨中给出摘要彩带，展开态则在各子轨精准编辑
            if (!expanded)
            {
                FillActorCollapsedSummary(actor, p, masterLane);
            }
            else
            {
                var subTracks = VisibleSubTracksFor(actor, p);
                foreach (var trackKey in subTracks)
                    BuildActorSubTrackRow(actor, p, trackKey);
            }
        }

        // 2. 镜头、对战招式、道具与技能轨
        FillPerformanceTracks(p);
        FillFightBeats(p);
        MarkEditingLane(laneCam, focusKind == "camera");
        MarkEditingLane(laneFx, focusKind == "prop");
    }

    void FillActorCollapsedSummary(CastActor actor, DirectorProject project, VisualElement lane)
    {
        if (actor.actions != null)
        {
            for (int i = 0; i < actor.actions.Count; i++)
            {
                var cue = actor.actions[i];
                var b = Block(lane, cue.start, Mathf.Max(2, cue.length), cue.Region == ActionRegion.FullBody ? "a" : "b", cue.clip + " · " + ActionRegionName(cue.Region));
                int idx = i;
                b.RegisterCallback<PointerDownEvent>(e =>
                {
                    if (e.button != 0) return;
                    SelectActionCue(actor, idx);
                    e.StopPropagation();
                });
            }
        }
        if (project.dialogue != null)
        {
            foreach (var speech in project.dialogue)
            {
                if (speech.actor != actor.id) continue;
                var sb = Block(lane, speech.start, Mathf.Max(6, speech.length), "clip-speech", speech.text);
                sb.style.top = 5; sb.style.height = 22;
                Tip(sb, "台词 · " + speech.text);
            }
        }
        // 走位与手调关键帧全部用居中菱形展示，不再画长横线
        if (actor.path != null)
        {
            foreach (var mk in actor.path)
            {
                int f = mk.frame;
                var d = Diamond(lane, f, "route", focusKey == mk, $"{actor.name} · 行走关键帧 {f}f");
                d.AddToClassList("master");
                d.RegisterCallback<PointerDownEvent>(e => { if (e.button != 0) return; FocusKey("route", mk, f, actor.id); e.StopPropagation(); });
            }
        }
        // 影响范围色带：骨架模式下，以当前帧为中心覆盖影响范围的几帧（边拖边看改动带起多少帧）。
        if (skeletonMode)
        {
            var cur = actor.poses?.Find(k => k.start == app.Frame);
            int half = cur != null ? cur.displacementWidth : 8;
            if (bandStylePreview)
            {
                // 样式预览：并排画几种，帧位错开方便对比。
                for (int s = 0; s < 4; s++) DrawSpreadBand(lane, 40 + s * 70, 8 + s * 4, s);
            }
            else if (half > 0) DrawSpreadBand(lane, app.Frame, half, bandStyle);
        }
        if (actor.poses != null)
        {
            foreach (var pk in actor.poses)
            {
                int f = pk.start;
                var d = Diamond(lane, f, "pose", focusKey == pk, $"{actor.name} · 手调姿态 {f}f");
                d.AddToClassList("master");
                d.RegisterCallback<PointerDownEvent>(e => { if (e.button != 0) return; FocusKey("pose", pk, f, actor.id); e.StopPropagation(); });
            }
        }
    }

    void BuildActorSubTrackRow(CastActor actor, DirectorProject project, string trackKey)
    {
        string aid = actor.id;
        bool isTarget = activeWriteActorId == aid && activeWriteSubTrack == trackKey;
        bool muted = actor.IsSubTrackMuted(trackKey);
        bool locked = actor.IsSubTrackLocked(trackKey);

        var row = Box(actorTrackHost, "track");
        row.AddToClassList("subtrack");
        actorDropRows.Add((aid, row));
        if (isTarget) row.AddToClassList("write-target");
        if (muted) row.AddToClassList("muted");

        var head = Box(row, "track-head");
        // 眼睛（最左侧，通用）：隐藏这一层。
        var eyeBtn = new Button(() =>
        {
            app.Edit(muted ? "显示子轨" : "隐藏子轨", () =>
            {
                if (actor.mutedSubTracks == null) actor.mutedSubTracks = new List<string>();
                if (muted) actor.mutedSubTracks.Remove(trackKey);
                else actor.mutedSubTracks.Add(trackKey);
            });
            FillTimeline();
        }) { text = "" };
        eyeBtn.AddToClassList("track-mini-btn");
        if (muted) eyeBtn.AddToClassList("on");
        eyeBtn.Add(Icon(muted ? "eye-off" : "eye"));
        Tip(eyeBtn, muted ? "已隐藏（点击恢复显示）" : "隐藏这一层");
        head.Add(eyeBtn);

        var ic = Icon(SubTrackIcon(trackKey));
        ic.style.fontSize = 11;
        head.Add(ic);

        var lbl = new Label(SubTrackLabel(trackKey)) { pickingMode = PickingMode.Ignore };
        lbl.AddToClassList("subtrack-name");
        head.Add(lbl);

        // 静音只给台词轨：只关声音/口型，字幕仍在。
        VisualElement muteBtn = null;
        if (trackKey == "speech")
        {
            bool speechMuted = actor.speechMuted;
            muteBtn = new Button(() =>
            {
                app.Edit(speechMuted ? "取消台词静音" : "静音台词", () => actor.speechMuted = !speechMuted);
                FillTimeline();
            }) { text = "" };
            muteBtn.AddToClassList("track-mini-btn");
            if (speechMuted) muteBtn.AddToClassList("on");
            muteBtn.Add(Icon(speechMuted ? "volume-off" : "volume"));
            Tip(muteBtn, speechMuted ? "已静音（点击恢复声音）" : "静音（只关声音，字幕仍在）");
            head.Add(muteBtn);
        }

        // 锁定开关（防止误改）
        var lockBtn = new Button(() =>
        {
            app.Edit(locked ? "解锁子轨" : "锁定子轨", () =>
            {
                if (actor.lockedSubTracks == null) actor.lockedSubTracks = new List<string>();
                if (locked) actor.lockedSubTracks.Remove(trackKey);
                else actor.lockedSubTracks.Add(trackKey);
            });
            FillTimeline();
        }) { text = "" };
        lockBtn.AddToClassList("track-mini-btn");
        if (locked) lockBtn.AddToClassList("lock-on");
        lockBtn.Add(Icon(locked ? "lock" : "lock-open"));
        Tip(lockBtn, locked ? "已锁定（防止误改）" : "锁定此子轨");
        head.Add(lockBtn);

        // 删除此轨道（连同其数据，可撤销）
        var delBtn = new Button(() => DeleteSubTrack(actor, trackKey)) { text = "" };
        delBtn.AddToClassList("track-mini-btn");
        delBtn.Add(Icon("x"));
        Tip(delBtn, "删除此轨道（连同其数据，可 Ctrl+Z 撤销）");
        head.Add(delBtn);

        // 点击轨头 -> 设为当前写入目标
        head.RegisterCallback<PointerDownEvent>(e =>
        {
            if (e.target == eyeBtn || e.target == muteBtn || e.target == lockBtn || e.target == delBtn) return;
            if (root != null && root.focusController.focusedElement is TextField editing) editing.Blur();
            ClearFocusKey();
            acting = aid;
            viewportFocus = "actor";
            activeWriteActorId = aid;
            activeWriteSubTrack = trackKey;
            if (trackKey == "pose") SetSkeletonMode(true);
            else if (skeletonMode) SetSkeletonMode(false);
            statusLabel.text = $"写入目标：{actor.name} · {SubTrackLabel(trackKey)}";
            FillTimeline();
            FillInspector();
        });

        var lane = Box(row, "lane");
        lane.RegisterCallback<PointerDownEvent>(e =>
        {
            if (e.button == 1) { CloseAddTrackMenu(); WriteSubTrackKey(actor, trackKey, FrameAtLane(e.position)); e.StopPropagation(); return; }
            if (e.target != lane) return;
            CloseAddTrackMenu();
            scrubbing = true;
            root.CapturePointer(e.pointerId);
            Scrub(e.position);
        });
        MarkEditingLane(lane, focusKind == trackKey && focusActorId == aid);

        // 按子轨类型绘制片段与关键帧（纯菱形关键帧，无长连接横线）
        if (trackKey == "route")
        {
            var keys = new List<MoveKey>(actor.path ?? new List<MoveKey>());
            keys.Sort((a, b) => a.frame.CompareTo(b.frame));
            foreach (var mk in keys)
            {
                var keyRef = mk;
                var d = Diamond(lane, mk.frame, "route", focusKey == keyRef, $"行走 {mk.frame}f · 朝向 {mk.yaw:0}°（拖动改时机）");
                d.RegisterCallback<PointerDownEvent>(e =>
                {
                    if (e.button != 0) return;
                    FocusKey("route", keyRef, keyRef.frame, aid);
                    if (!locked) { dragRouteKey = keyRef; dragBlock = d; dragStartX = e.position.x; dragStartFrame = keyRef.frame; blockMoved = false; root.CapturePointer(e.pointerId); }
                    e.StopPropagation();
                });
            }
        }
        else if (trackKey == "action")
        {
            if (actor.actions != null)
            {
                for (int i = 0; i < actor.actions.Count; i++)
                {
                    var cue = actor.actions[i];
                    int idx = i;
                    var clip = Block(lane, cue.start, Mathf.Max(4, cue.length), cue.Region == ActionRegion.FullBody ? "clip-full" : "clip-part", cue.clip + " · " + ActionRegionName(cue.Region), true);
                    if (selectedActionActorId == aid && selectedActionCueIndex == idx) clip.AddToClassList("sel");
                    Tip(clip, $"{cue.clip} · 强度 {Mathf.RoundToInt(cue.Weight * 100)}% · 淡入/出 {cue.blend}f（拖动移时机，点击调参数）");
                    clip.RegisterCallback<PointerDownEvent>(e =>
                    {
                        if (e.button != 0) return;
                        SelectActionCue(actor, idx);
                        activeWriteActorId = aid; activeWriteSubTrack = trackKey;
                        if (!locked) { dragActionCue = cue; dragBlock = clip; dragStartX = e.position.x; dragStartFrame = cue.start; dragTrim = DetectTrim(clip, e); dragStartLength = cue.length; blockMoved = false; root.CapturePointer(e.pointerId); }
                        e.StopPropagation();
                    });
                }
            }
        }
        else if (trackKey == "face")
        {
            if (actor.face != null)
            {
                foreach (var fk in actor.face)
                {
                    var fkRef = fk;
                    var d = Diamond(lane, fk.frame, "face", focusKey == fkRef, $"表情/视线 {fk.frame}f（拖动改时机，不动脚步与台词）");
                    d.RegisterCallback<PointerDownEvent>(e =>
                    {
                        if (e.button != 0) return;
                        FocusKey("face", fkRef, fkRef.frame, aid);
                        if (!locked) { dragFaceKey = fkRef; dragBlock = d; dragStartX = e.position.x; dragStartFrame = fkRef.frame; blockMoved = false; root.CapturePointer(e.pointerId); }
                        e.StopPropagation();
                    });
                }
            }
        }
        else if (trackKey == "speech")
        {
            if (project.dialogue != null)
            {
                foreach (var sp in project.dialogue)
                {
                    if (sp.actor != aid) continue;
                    var spRef = sp;
                    var blk = Block(lane, sp.start, Mathf.Max(6, sp.length), "clip-speech", sp.text, true);
                    if (selectedSpeech == sp.id) blk.AddToClassList("sel");
                    Tip(blk, $"台词「{sp.text}」（拖动整体移动录音、字幕与口型）");
                    blk.RegisterCallback<PointerDownEvent>(e =>
                    {
                        if (e.button != 0) return;
                        selectedSpeech = spRef.id;
                        FocusKey("speech", spRef, spRef.start, aid);
                        if (!locked) { dragSpeechCue = spRef; dragBlock = blk; dragStartX = e.position.x; dragStartFrame = spRef.start; dragTrim = DetectTrim(blk, e); dragStartLength = spRef.length; blockMoved = false; root.CapturePointer(e.pointerId); }
                        e.StopPropagation();
                    });
                }
            }
        }
        else if (trackKey == "pose")
        {
            if (actor.poses != null)
            {
                foreach (var pk in actor.poses)
                {
                    int pf = pk.start;
                    string pid = pk.id;
                    var pkRef = pk;
                    var d = Diamond(lane, pf, "pose", focusKey == pkRef, $"手调姿态 {pf}f（自动平滑插值 · 点击编辑骨骼）");
                    d.RegisterCallback<PointerDownEvent>(e =>
                    {
                        if (e.button != 0) return;
                        selectedPoseId = pid;
                        FocusKey("pose", pkRef, pf, aid);
                        e.StopPropagation();
                    });
                }
            }
        }
    }

    static string ActionRegionName(ActionRegion region)
    {
        switch (region)
        {
            case ActionRegion.UpperBody: return "上身";
            case ActionRegion.LeftArm: return "左臂";
            case ActionRegion.RightArm: return "右臂";
            case ActionRegion.Legs: return "双腿";
            case ActionRegion.Head: return "头颈";
            default: return "全身";
        }
    }

    bool clipPreview, hoverStudio, motionPinned;
    string hoverKey;
    int hoverSerial;
    Vector2 lastPanelPointer;
    VisualElement clipApplySheet;
    CastActor clipApplyActor;
    string clipApplyKey, clipApplyLabel;
    int clipApplyFrame;
    ActionRegion clipApplyRegion = ActionRegion.FullBody;
    readonly List<VisualElement> clipApplyParts = new List<VisualElement>();

    bool ClipFitsActor(CastActor actor, string key)
    {
        if (actor == null || string.IsNullOrEmpty(key)) return false;
        if (MotionBvhMedia.IsReference(key)) return true;
        foreach (var name in app.Stage.ClipsFor(actor.asset))
            if (name == key) return true;
        return false;
    }

    // 「影响范围」色带的四种样式。style: 0 渐变拱形 / 1 细描边拱形 / 2 刻度拱形 / 3 实心胶囊。
    void DrawSpreadBand(VisualElement lane, int center, int half, int style)
    {
        float left = (center - half) * PixelsPerFrame, width = half * 2 * PixelsPerFrame;
        var line = new Color(0.60f, 0.85f, 1f, 1f);
        VisualElement Box(float l, float w, float top, float bottom, Color fill)
        {
            var b = new VisualElement { pickingMode = PickingMode.Ignore };
            b.style.position = Position.Absolute;
            b.style.left = l; b.style.width = w; b.style.top = top; b.style.bottom = bottom;
            b.style.backgroundColor = fill;
            return b;
        }
        void Arch(VisualElement b, float radius)
        {
            b.style.borderTopLeftRadius = radius; b.style.borderTopRightRadius = radius;
        }
        void Outline(VisualElement b, float w)
        {
            b.style.borderLeftWidth = w; b.style.borderRightWidth = w; b.style.borderTopWidth = w; b.style.borderBottomWidth = 0;
            b.style.borderLeftColor = line; b.style.borderRightColor = line; b.style.borderTopColor = line;
        }
        void Tag(VisualElement b, string text)
        {
            var t = new Label(text) { pickingMode = PickingMode.Ignore };
            t.style.fontSize = 9; t.style.color = new Color(0.92f, 0.97f, 1f, 1f);
            t.style.position = Position.Absolute; t.style.left = 4; t.style.top = 1;
            b.Add(t);
        }
        if (style == 0)
        {
            // 渐变山形：逐帧竖条画出 B 样条衰减——条高 = 该帧权重，颜色随权重变亮。
            // 形状是山形（比圆角矩形好看），层次随权重自然丰富，直接对应位移映射的衰减。
            const float H = 16f;
            float knot = Mathf.Max(1f, half * 0.5f);
            for (int f = -half; f <= half; f++)
            {
                float w = Mathf.Clamp01(ActorPoseKey.CubicBSpline(f / knot) * 1.5f);   // 归一化到峰值 1
                if (w <= 0.02f) continue;
                var bar = new VisualElement { pickingMode = PickingMode.Ignore };
                bar.style.position = Position.Absolute;
                bar.style.left = (center + f) * PixelsPerFrame;
                bar.style.width = PixelsPerFrame + 0.5f;
                bar.style.bottom = 0;
                bar.style.height = H * w;
                bar.style.backgroundColor = new Color(0.20f + 0.20f * w, 0.52f + 0.30f * w, 1f, 0.20f + 0.70f * w);
                bar.style.borderTopLeftRadius = 2; bar.style.borderTopRightRadius = 2;
                lane.Add(bar);
            }
        }
        else if (style == 1)
        {
            // 细描边拱形：只有轮廓线，极简。
            var b = Box(left, width, 0, 0, new Color(0, 0, 0, 0)); Arch(b, 18); Outline(b, 2f); lane.Add(b);
        }
        else if (style == 2)
        {
            // 刻度拱形：淡底 + 两侧实线刻度，边界硬朗。
            var b = Box(left, width, 0, 0, new Color(0.24f, 0.60f, 1f, 0.16f)); Arch(b, 18); lane.Add(b);
            lane.Add(Box(left, 2f, 0, 0, line));
            lane.Add(Box(left + width - 2f, 2f, 0, 0, line));
        }
        else
        {
            // 实心胶囊：圆润实心 + 标注，最醒目。
            var b = Box(left, width, 3, 3, new Color(0.24f, 0.60f, 1f, 0.55f));
            b.style.borderTopLeftRadius = 12; b.style.borderTopRightRadius = 12;
            b.style.borderBottomLeftRadius = 12; b.style.borderBottomRightRadius = 12;
            Tag(b, "影响 ±" + half + "f"); lane.Add(b);
        }
    }

    bool TryReceiveDrop(Vector2 panelPoint, out CastActor actor, out int frame)
    {
        if (TryDropOnActor(panelPoint, out actor, out frame)) return true;
        actor = ActorAt(panelPoint);
        if (actor != null) { frame = app.Frame; return true; }
        if (viewport != null && viewport.worldBound.Contains(panelPoint))
        {
            actor = Acting();
            frame = app.Frame;
            return actor != null;
        }
        actor = null;
        frame = app.Frame;
        return false;
    }

    void ShowClipHover(CastActor actor, string key)
    {
        if (actor == null || motionPinned || clipApplySheet != null || dragClipKey != null || dragMove != null) return;
        string token = "clip:" + actor.id + ":" + key;
        if (hoverKey == token && clipPreview) return;
        hoverSerial++;
        hoverKey = token;
        BeginHoverStudio(actor);
        app.Stage.BeginActionPreview(actor.id, key, ActionRegion.FullBody);
    }

    void ShowFightHover(CastActor actor, string moveId)
    {
        if (actor == null || motionPinned || clipApplySheet != null || dragClipKey != null || dragMove != null) return;
        string token = "fight:" + actor.id + ":" + moveId;
        if (hoverKey == token && clipPreview) return;
        hoverSerial++;
        hoverKey = token;
        BeginHoverStudio(actor);
        app.Stage.BeginFightPreview(actor.id, moveId);
    }

    void ScheduleEndHover()
    {
        if (motionPinned || clipApplySheet != null || dragClipKey != null || dragMove != null) return;
        int serial = hoverSerial;
        root.schedule.Execute(() =>
        {
            if (motionPinned || serial != hoverSerial || clipApplySheet != null || dragClipKey != null || dragMove != null) return;
            if (PointerOverMoveCard()) return;
            EndHoverPreview();
        }).ExecuteLater(48);
    }

    bool PointerOverMoveCard()
    {
        if (grid == null) return false;
        bool sized = false;
        bool Hit(VisualElement ve)
        {
            if (ve.ClassListContains("card"))
            {
                var b = ve.worldBound;
                if (b.width > 1f) sized = true;
                if (b.Contains(lastPanelPointer)) return true;
            }
            foreach (var child in ve.Children())
                if (Hit(child)) return true;
            return false;
        }
        if (Hit(grid)) return true;
        return !sized;
    }

    void BeginHoverStudio(CastActor actor)
    {
        clipPreview = true;
        acting = actor.id;
        viewportFocus = "actor";
        if (hoverStudio) return;
        hoverStudio = true;
        if (!skeletonMode) SetSkeletonMode(true);
    }

    void PinClip(CastActor actor, string key)
    {
        if (actor == null || string.IsNullOrEmpty(key)) return;
        motionPinned = true;
        hoverSerial++;
        hoverKey = "clip:" + actor.id + ":" + key;
        BeginHoverStudio(actor);
        app.Stage.BeginActionPreview(actor.id, key, ActionRegion.FullBody);
    }

    void PinFight(CastActor actor, string moveId)
    {
        if (actor == null || string.IsNullOrEmpty(moveId)) return;
        motionPinned = true;
        hoverSerial++;
        hoverKey = "fight:" + actor.id + ":" + moveId;
        BeginHoverStudio(actor);
        app.Stage.BeginFightPreview(actor.id, moveId);
    }

    void PauseHoverStudio()
    {
        if (clipApplySheet != null || !clipPreview) return;
        motionPinned = false;
        hoverStudio = false;
        clipPreview = false;
        app.Stage.ClearActionPreview();
        app.Stage.Evaluate(app.Project, app.Frame);
        if (skeletonMode) SetSkeletonMode(false);
    }

    void EndHoverPreview()
    {
        if (clipApplySheet != null || dragClipKey != null || dragMove != null) return;
        if (!hoverStudio && !clipPreview) return;
        motionPinned = false;
        hoverKey = null;
        hoverStudio = false;
        clipPreview = false;
        if (app != null)
        {
            app.Stage.ClearActionPreview();
            app.Stage.Evaluate(app.Project, app.Frame);
        }
        if (skeletonMode) SetSkeletonMode(false);
    }

    void PlaceFightDrop(string moveId, Vector2 panelPoint)
    {
        if (!TryReceiveDrop(panelPoint, out var landed, out int frame))
        {
            statusLabel.text = "拖到角色身上，或拖到他的时间线上";
            return;
        }
        var by = Acting();
        CastActor attacker, defender;
        if (by != null && by != landed)
        {
            attacker = by;
            defender = landed;
        }
        else if (app.Project.actors.Count == 2)
        {
            attacker = landed;
            defender = app.Project.actors.Find(a => a != landed);
        }
        else
        {
            statusLabel.text = app.Project.actors.Count < 2
                ? "用于别人需要再放一个对手"
                : "先点选出手的人，再拖到对手身上或对手的时间线上";
            return;
        }
        if (attacker == null || defender == null)
        {
            statusLabel.text = "用于别人需要再放一个对手";
            return;
        }
        expandedActors.Add(attacker.id);
        expandedActors.Add(defender.id);
        var made = app.FightAddBeat(moveId, attacker.id, frame, defender.id);
        if (made != null)
        {
            selectedBeat = made.id;
            app.Seek(made.frame);
            statusLabel.text = attacker.name + " 打向 " + defender.name;
        }
    }

    bool TryDropOnActor(Vector2 panelPoint, out CastActor actor, out int frame)
    {
        actor = null;
        frame = app.Frame;
        if (timeline == null || !timeline.worldBound.Contains(panelPoint)) return false;
        frame = Mathf.Clamp(Mathf.RoundToInt((panelPoint.x - laneCam.worldBound.xMin) / PixelsPerFrame), 0, Mathf.Max(0, app.Project.duration - 2));
        foreach (var item in actorDropRows)
        {
            if (!item.row.worldBound.Contains(panelPoint)) continue;
            actor = app.FightActor(item.id);
            return actor != null;
        }
        return false;
    }

    void OpenClipApply(CastActor actor, string key, string label, int frame)
    {
        CloseClipApply();
        clipApplyActor = actor;
        clipApplyKey = key;
        clipApplyLabel = string.IsNullOrEmpty(label) ? key : label;
        clipApplyFrame = frame;
        clipApplyRegion = ActionRegion.FullBody;
        clipPreview = true;
        skeletonMode = true;
        acting = actor.id;
        viewportFocus = "actor";
        expandedActors.Add(actor.id);
        app.Stage.BeginActionPreview(actor.id, key, clipApplyRegion);
        studioCamPreset = "persp";
        studioOrbitYaw = 28f;
        studioOrbitPitch = 12f;
        studioOrbitDist = 4.35f;
        studioPanY = 0f;

        clipApplySheet = Box(root, "clip-apply");
        clipApplySheet.RegisterCallback<PointerDownEvent>(e => e.StopPropagation());
        var title = new Label(clipApplyLabel);
        title.AddToClassList("clip-apply-title");
        clipApplySheet.Add(title);
        var note = new Label(actor.name + "  第 " + frame + " 帧");
        note.AddToClassList("clip-apply-note");
        clipApplySheet.Add(note);
        var parts = Box(clipApplySheet, "clip-apply-parts");
        clipApplyParts.Clear();
        void Part(ActionRegion region)
        {
            var chip = Chip(parts, null, ActionRegionName(region), region == clipApplyRegion, null, () =>
            {
                clipApplyRegion = region;
                foreach (var item in clipApplyParts) item.EnableInClassList("on", item.userData is ActionRegion picked && picked.Equals(region));
                app.Stage.BeginActionPreview(actor.id, key, region);
            });
            chip.userData = region;
            clipApplyParts.Add(chip);
        }
        Part(ActionRegion.FullBody);
        Part(ActionRegion.UpperBody);
        Part(ActionRegion.LeftArm);
        Part(ActionRegion.RightArm);
        Part(ActionRegion.Legs);
        Part(ActionRegion.Head);
        var row = Box(clipApplySheet, "row");
        row.style.marginBottom = 0;
        row.Add(Button("加入轨道", true, CommitClipApply));
        row.Add(Button("取消", false, CloseClipApply));
        clipApplySheet.BringToFront();
    }

    void CommitClipApply()
    {
        var actor = clipApplyActor;
        string key = clipApplyKey;
        int frame = clipApplyFrame;
        var region = clipApplyRegion;
        if (actor == null || string.IsNullOrEmpty(key)) { CloseClipApply(); return; }
        int length = Mathf.Max(4, Mathf.RoundToInt(app.Stage.ActionPreviewSeconds(actor.id, key) * Mathf.Max(1, app.Project.fps)));
        app.Edit("加入动作", () =>
        {
            if (actor.actions == null) actor.actions = new List<ActionCue>();
            actor.actions.Add(new ActionCue
            {
                clip = key,
                start = frame,
                length = length,
                blend = 6,
                region = region,
                layerWeight = 1f,
                speed = 1f
            });
            if (actor.openSubTracks == null) actor.openSubTracks = new List<string>();
            if (!actor.openSubTracks.Contains("action")) actor.openSubTracks.Add("action");
        });
        expandedActors.Add(actor.id);
        selectedActionActorId = actor.id;
        selectedActionCueIndex = actor.actions.Count - 1;
        activeWriteActorId = actor.id;
        activeWriteSubTrack = "action";
        CloseClipApply();
        statusLabel.text = "已加入 " + actor.name + " 的动作轨 · " + ActionRegionName(region);
    }

    void CloseClipApply()
    {
        bool was = clipPreview || clipApplySheet != null;
        clipPreview = false;
        skeletonMode = false;
        clipApplyActor = null;
        clipApplyKey = null;
        if (clipApplySheet != null) { clipApplySheet.RemoveFromHierarchy(); clipApplySheet = null; }
        clipApplyParts.Clear();
        if (!was || app == null) return;
        app.Stage.ClearActionPreview();
        app.Stage.Evaluate(app.Project, app.Frame);
        app.Stage.SetPoseStudioView(false);
    }

    void SelectActionCue(CastActor actor, int cueIndex)
    {
        acting = actor.id;
        viewportFocus = "actor";
        selectedActionActorId = actor.id;
        selectedActionCueIndex = cueIndex;
        selectedBeat = null;
        SetInspector(true);
        if (tab != "cast") SelectTab("cast");
        else FillInspector();
    }

    void FillFightBeats(DirectorProject p)
    {
        var ordered = new List<FightBeat>(p.fight);
        ordered.Sort((x, y) => x.frame.CompareTo(y.frame));
        for (int i = 0; i < ordered.Count; i++)
        {
            var beat = ordered[i];
            var move = FightLibrary.Find(beat.move);
            if (move == null) continue;
            string id = beat.id;
            int attackerIdx = p.actors.FindIndex(a => a.id == beat.attacker);
            bool first = attackerIdx < 0 || attackerIdx % 2 == 0;
            int frames = app.FightBeatFrames(beat);
            var attackerLane = ActorLane(beat.attacker) ?? laneA;
            string foeShort = Short(app.FightActor(beat.defender)?.name);
            string blockText = !string.IsNullOrEmpty(foeShort) && p.actors.Count > 2 ? move.name + "→" + foeShort : move.name;
            var block = Block(attackerLane, beat.frame, frames, first ? "a" : "b", blockText);
            if (id == selectedBeat) block.AddToClassList("sel");
            block.RegisterCallback<PointerDownEvent>(e =>
            {
                selectedBeat = id; viewportFocus = "beat"; dragBlock = block; dragBeat = id;
                dragStartX = e.position.x; dragStartFrame = app.FightBeatById(id).frame; blockMoved = false;
                if (tab != "skills" && tab != "camera") SelectTab("moves");
                root.CapturePointer(e.pointerId);
                e.StopPropagation();
            });
            Tip(block, (app.FightActor(beat.attacker)?.name ?? "") + " → " + (app.FightActor(beat.defender)?.name ?? "") + " · 拖动改时机");
            int until = i + 1 < ordered.Count ? ordered[i + 1].frame : Mathf.Min(p.duration, beat.frame + frames);
            if (until > beat.frame)
            {
                var cam = Block(laneCam, beat.frame, Mathf.Max(4, until - beat.frame), "cam", DirectorApp.FightCameraName(beat.camera));
                cam.RegisterCallback<PointerDownEvent>(e => { selectedBeat = id; SelectTab("camera"); e.StopPropagation(); });
            }
            var hit = app.FightResult(id);
            if (hit == null || hit.frame < 0) continue;
            bool landed = hit.kind != "miss" && hit.kind != "dodge";
            string outcome = hit.kind == "hit" ? (hit.power >= 1.5f ? "倒地" : "受击") : hit.kind == "dodge" ? "闪开" : hit.kind == "miss" ? "落空" : hit.kind == "ground" ? "躲过" : hit.kind == "block" ? "格挡" : "对拼";
            var defenderLane = ActorLane(beat.defender) ?? (first ? laneB : laneA);
            Block(defenderLane, hit.frame, p.fps * .8f, "react", outcome).pickingMode = PickingMode.Ignore;
            if (!string.IsNullOrEmpty(hit.skill))
            {
                var fx = Block(laneFx, beat.frame, Mathf.Max(6, hit.frame - beat.frame), "fx", DirectorApp.FightElementName(hit.skill) + (hit.launch >= 0 ? " · " + DirectorApp.FightFormName(hit.form) : ""));
                fx.RegisterCallback<PointerDownEvent>(e => { selectedBeat = id; SelectTab("skills"); e.StopPropagation(); });
            }
            if (hit.stop > 0 && landed) Block(laneFx, hit.frame, hit.stop, "stop", null).pickingMode = PickingMode.Ignore;
            var hitDiamond = Diamond(laneFx, hit.frame, landed ? "fx" : "miss", false, landed ? $"命中 {hit.frame}f" : $"落空/闪避 {hit.frame}f");
            hitDiamond.AddToClassList("master");
            hitDiamond.pickingMode = PickingMode.Ignore;
        }
    }

    private void FillPerformanceTracks(DirectorProject project)
    {
        rulerLane?.MarkDirtyRepaint();
        var shots = new List<FilmShot>(project.shots);
        shots.Sort((left, right) => left.start.CompareTo(right.start));
        for (int i = 0; i < shots.Count; i++)
        {
            var shot = shots[i];
            if (shot.auto == "fight") continue;
            int end = i + 1 < shots.Count ? shots[i + 1].start : project.duration;
            var block = Block(laneCam, shot.start, end - shot.start, "cam", shot.name);
            block.RegisterCallback<PointerDownEvent>(evt =>
            {
                if (evt.button != 0) return;
                selectedBeat = null;
                app.Seek(shot.start);
                SelectTab("camera");
                evt.StopPropagation();
            });
            foreach (var ck in shot.keys)
            {
                int kf = ck.frame;
                var ckRef = ck;
                var kmark = Diamond(laneCam, kf, "cam", focusedCamKey == ck, $"机位关键帧 {kf}f · 焦距 {ck.focal:0}mm");
                kmark.AddToClassList("master");
                kmark.RegisterCallback<PointerDownEvent>(evt =>
                {
                    if (evt.button != 0) return;
                    FocusKey("camera", ckRef, kf);
                    evt.StopPropagation();
                });
            }
        }

        foreach (var prop in project.props)
        {
            if (prop.motion == null || prop.motion.Count == 0) continue;
            foreach (var pk in prop.motion)
            {
                int pf = pk.frame;
                string propId = prop.id;
                var pkRef = pk;
                var pmark = Diamond(laneFx, pf, "fx", focusKey == pkRef, $"道具「{prop.name}」关键帧 {pf}f");
                pmark.AddToClassList("master");
                pmark.RegisterCallback<PointerDownEvent>(evt =>
                {
                    if (evt.button != 0) return;
                    FocusKey("prop", pkRef, pf, null, propId);
                    evt.StopPropagation();
                });
            }
        }

        foreach (var cue in project.combatCues)
        {
            var block = Block(laneFx, cue.start, cue.PerformanceEnd(project.fps) - cue.start + 1,
                "fx", cue.projectile ? "施法" : "交锋");
            block.EnableInClassList("sel", cue.id == selectedCombat && tab == "combat");
            block.RegisterCallback<PointerDownEvent>(evt => { if (evt.button != 0) return; SelectCombat(cue); evt.StopPropagation(); });
            var marker = Diamond(laneFx, cue.launch, "fx", cue.launch == app.Frame, "第 " + cue.launch + " 帧发出");
            marker.AddToClassList("master");
            marker.RegisterCallback<PointerDownEvent>(evt => { if (evt.button != 0) return; SelectCombat(cue); app.Seek(cue.launch); evt.StopPropagation(); });
        }
    }

    private VisualElement ActorLane(string id)
    {
        return !string.IsNullOrEmpty(id) && actorMasterLanes.TryGetValue(id, out var lane) ? lane : null;
    }

    static string Short(string name) => string.IsNullOrEmpty(name) ? "" : name.Length <= 3 ? name : name.Substring(0, 3);

    // 片段左右边缘：靠近哪边就进入裁剪，否则整体移动（参考剪映 / PR）。
    static int DetectTrim(VisualElement block, PointerDownEvent e)
    {
        var b = block.worldBound;
        if (b.width < 16f) return 0;
        float local = e.position.x - b.xMin;
        if (local <= 6f) return 1;
        if (local >= b.width - 6f) return 2;
        return 0;
    }

    void DragBlock(Vector2 panelPoint)
    {
        float dx = panelPoint.x - dragStartX;
        int delta = Mathf.RoundToInt(dx / PixelsPerFrame);
        int lastFrame = Mathf.Max(0, app.Project.duration - 2);

        if (!blockMoved)
        {
            if (Mathf.Abs(dx) < 5) return;
            blockMoved = true;
            string label = dragTrim == 1 ? "裁剪片段起点" : dragTrim == 2 ? "裁剪片段终点" :
                dragBeat != null ? "挪动招式" : dragActionCue != null ? "挪动动作片段" :
                dragSpeechCue != null ? "挪动台词" : dragFaceKey != null ? "挪动表情关键帧" : "挪动行走关键帧";
            app.BeginDrag(label);
        }

        if (dragTrim == 1 && (dragActionCue != null || dragSpeechCue != null))
        {
            // 左缘裁剪：改起点，保持终点不变。
            int end = dragStartFrame + dragStartLength;
            int newStart = Mathf.Clamp(dragStartFrame + delta, 0, Mathf.Max(0, end - 1));
            if (dragActionCue != null) { dragActionCue.start = newStart; dragActionCue.length = end - newStart; }
            else { dragSpeechCue.start = newStart; dragSpeechCue.length = end - newStart; }
            if (dragBlock != null) { dragBlock.style.left = newStart * PixelsPerFrame; dragBlock.style.width = Mathf.Max(6, (end - newStart) * PixelsPerFrame - 2); }
            app.PreviewDrag();
            return;
        }
        if (dragTrim == 2 && (dragActionCue != null || dragSpeechCue != null))
        {
            // 右缘裁剪：改时长（终点）。
            int newLength = Mathf.Clamp(dragStartLength + delta, 1, Mathf.Max(1, lastFrame - dragStartFrame + 1));
            if (dragActionCue != null) dragActionCue.length = newLength; else dragSpeechCue.length = newLength;
            if (dragBlock != null) dragBlock.style.width = Mathf.Max(6, newLength * PixelsPerFrame - 2);
            app.PreviewDrag();
            return;
        }

        int nextFrame = Mathf.Clamp(dragStartFrame + delta, 0, lastFrame);
        if (dragBeat != null)
        {
            var beat = app.FightBeatById(dragBeat);
            if (beat != null) beat.frame = nextFrame;
        }
        else if (dragActionCue != null) dragActionCue.start = nextFrame;
        else if (dragSpeechCue != null) dragSpeechCue.start = nextFrame;
        else if (dragFaceKey != null) dragFaceKey.frame = nextFrame;
        else if (dragRouteKey != null) dragRouteKey.frame = nextFrame;

        if (dragBlock != null) dragBlock.style.left = nextFrame * PixelsPerFrame;
        app.PreviewDrag();
    }

    void EndBlockDrag()
    {
        if (blockMoved)
        {
            app.EndDrag();
        }
        else
        {
            if (dragBeat != null) { var beat = app.FightBeatById(dragBeat); if (beat != null) app.Seek(beat.frame); }
            else if (dragActionCue != null) app.Seek(dragActionCue.start);
            else if (dragSpeechCue != null) app.Seek(dragSpeechCue.start);
            else if (dragFaceKey != null) app.Seek(dragFaceKey.frame);
            else if (dragRouteKey != null) app.Seek(dragRouteKey.frame);
        }
        dragBlock = null;
        dragBeat = null;
        dragActionCue = null;
        dragSpeechCue = null;
        dragFaceKey = null;
        dragRouteKey = null;
        dragTrim = 0;
        seenKey = "";
    }

    // ---------- 选中一招后的控件 ----------
    void FillInspector()
    {
        inspector.Clear();
        var beat = selectedBeat == null ? null : app.FightBeatById(selectedBeat);
        if (beat == null || tab == "props" || tab == "combat" || tab == "cast" || tab == "stage" || tab == "lighting")
        {
            FillContextInspector();
            return;
        }
        var move = FightLibrary.Find(beat.move);
        string id = beat.id;
        var head = Box(inspector, "insp-head");
        head.Add(Icon(move != null && move.weapon ? "sword" : "karate"));
        var title = new Label(move?.name ?? beat.move);
        title.AddToClassList("insp-title");
        head.Add(title);
        var close = Tool(head, "x", "收起", () => selectedBeat = null);
        close.style.marginLeft = StyleKeyword.Auto;

        var hit = app.FightResult(id);
        var result = new Label(app.FightActor(beat.attacker)?.name + " → " + app.FightActor(beat.defender)?.name +
            (hit != null && hit.frame >= 0 ? "　第 " + hit.frame + " 帧 " + DirectorApp.FightOutcomeName(hit.kind == "ground" ? "dodge" : hit.kind) : ""));
        result.AddToClassList("result");
        inspector.Add(result);

        var actorIds = app.Project.actors.ConvertAll(a => a.id);
        if (actorIds.Count >= 2)
        {
            Choice("发起者", beat.attacker, actorIds.FindAll(a => a != beat.defender), ActorName,
                val => app.FightChange(id, "换发起者", b => b.attacker = val));
            Choice("目标对手", beat.defender, actorIds.FindAll(a => a != beat.attacker), ActorName,
                val => app.FightChange(id, "换目标对手", b => b.defender = val));
        }
        FrameField("起势帧", beat.frame, val => { app.FightChange(id, "改起势帧", b => b.frame = Mathf.Max(0, val)); return true; });

        var power = Box(inspector, "row");
        var powerIcon = Icon("bolt"); power.Add(powerIcon); Tip(powerIcon, "力度");
        var slider = new Slider(.6f, 2f) { value = beat.power }; slider.AddToClassList("slider"); power.Add(slider);
        bool sliding = false;
        slider.RegisterValueChangedCallback(e =>
        {
            var b = app.FightBeatById(id); if (b == null) return;
            if (!sliding) { sliding = true; app.BeginDrag("调力度"); }
            b.power = e.newValue; app.PreviewDrag();
        });
        slider.RegisterCallback<PointerCaptureOutEvent>(_ => { if (sliding) { sliding = false; app.EndDrag(); } }, TrickleDown.TrickleDown);

        var pace = Box(inspector, "row");
        var paceIcon = Icon("hourglass"); pace.Add(paceIcon); Tip(paceIcon, "快慢");
        var paceSlider = new Slider(.6f, 1.8f) { value = beat.pace <= 0 ? 1 : beat.pace }; paceSlider.AddToClassList("slider"); pace.Add(paceSlider);
        bool pacing = false;
        paceSlider.RegisterValueChangedCallback(e =>
        {
            var b = app.FightBeatById(id); if (b == null) return;
            if (!pacing) { pacing = true; app.BeginDrag("调快慢"); }
            b.pace = e.newValue; app.PreviewDrag();
        });
        paceSlider.RegisterCallback<PointerCaptureOutEvent>(_ => { if (pacing) { pacing = false; app.EndDrag(); } }, TrickleDown.TrickleDown);

        var outcome = Box(inspector, "row");
        void Outcome(string value, string icon, string tip) => Chip(outcome, icon, null, beat.outcome == value || (value == "hit" && (beat.outcome == "auto" || beat.outcome == "")), tip,
            () => app.FightChange(id, "改结果", b => b.outcome = value));
        Outcome("hit", "target", "命中"); Outcome("block", "shield", "被格挡"); Outcome("dodge", "wind", "被闪开"); Outcome("miss", "x", "落空");
        Chip(outcome, "run", null, beat.chase, "追上去打", () => app.FightChange(id, "是否追击", b => b.chase = !b.chase));

        var forms = Box(inspector, "row");
        string[] formIcons = { "hand-stop", "circle-dot", "sword", "bolt", "bulb", "snowflake", "tornado" };
        string current = beat.ranged ? (string.IsNullOrEmpty(beat.form) ? "orb" : beat.form) : "";
        for (int i = 0; i < DirectorApp.FightForms.Length; i++)
        {
            string form = DirectorApp.FightForms[i];
            Chip(forms, formIcons[i], null, current == form, DirectorApp.FightFormName(form), () => app.FightSetForm(id, form));
        }

        var cameras = Box(inspector, "row");
        string[] camIcons = { "users", "zoom-in", "arrow-up", "rotate-360", "eye", "user" };
        for (int i = 0; i < DirectorApp.FightCameras.Length; i++)
        {
            string camera = DirectorApp.FightCameras[i];
            Chip(cameras, camIcons[i], null, beat.camera == camera, DirectorApp.FightCameraName(camera), () => app.FightChange(id, "换机位", b => b.camera = camera));
        }
        var actions = Box(inspector, "row");
        Chip(actions, "arrows-move", null, false, "攻守互换", () => app.FightChange(id, "攻守互换", b => { var t = b.attacker; b.attacker = b.defender; b.defender = t; }));
        Chip(actions, "copy", null, false, "再来一次", () => { var made = app.FightAddBeat(beat.move, beat.attacker); if (made != null) selectedBeat = made.id; });
        Chip(actions, "trash", null, false, "删掉这一招", () => { app.FightRemoveBeat(id); selectedBeat = null; });
    }

    // ---------- 一句话：副导演 ----------
    void BuildPrompt()
    {
        var bar = Box(root, "prompt");
        var spark = Icon("sparkles"); bar.Add(spark);
        promptField = new TextField(); promptField.AddToClassList("prompt-field");
        Label promptHint = null;
#if UNITY_6000_0_OR_NEWER
        promptField.textEdition.placeholder = "两人打三个回合，最后一脚把对手踢倒　／　这一招再重一点";
#else
        promptHint = new Label("例：两人打三个回合，最后一脚把对手踢倒　／　这一招再重一点");
        promptHint.AddToClassList("prompt-hint");
        promptField.RegisterCallback<ChangeEvent<string>>(e => promptHint.style.display = e.newValue.Length > 0 ? DisplayStyle.None : DisplayStyle.Flex);
#endif
        promptField.RegisterCallback<KeyDownEvent>(e => { if (e.keyCode == KeyCode.Return || e.keyCode == KeyCode.KeypadEnter) { e.StopPropagation(); Ask(); } }, TrickleDown.TrickleDown);
        bar.Add(promptField);
        if (promptHint != null) root.Add(promptHint);
        Tool(bar, "settings", "副导演用哪个模型", ToggleAiSettings);
        var send = Tool(bar, "arrow-up", "让副导演起草", Ask); send.AddToClassList("on");
    }

    DirectorAI.Plan pending;
    void Ask()
    {
        string text = promptField.value?.Trim();
        if (string.IsNullOrEmpty(text)) return;
        ClosePlan();
        statusLabel.text = "副导演在想…";
        DirectorAI.Draft(app, text, selectedBeat, plan =>
        {
            if (plan == null || plan.steps.Count == 0) { statusLabel.text = plan?.note ?? "没听懂，换个说法试试"; return; }
            pending = plan; ShowPlan(plan); statusLabel.text = plan.fromModel ? "模型给了一份草案" : "按内置规则给了一份草案";
        });
    }
    void ShowPlan(DirectorAI.Plan plan)
    {
        planBox = Box(viewport, "plan");
        var head = Box(planBox, "insp-head"); head.Add(Icon("sparkles"));
        var title = new Label("副导演的草案"); title.AddToClassList("insp-title"); head.Add(title);
        var checks = new List<Toggle>();
        foreach (var step in plan.steps)
        {
            var row = Box(planBox, "row"); row.style.flexWrap = Wrap.NoWrap;
            var toggle = new Toggle { value = true }; checks.Add(toggle); row.Add(toggle);
            var line = new Label(step.label); line.AddToClassList("plan-line"); line.style.flexShrink = 1; row.Add(line);
        }
        var actions = Box(planBox, "row");
        var accept = Tool(actions, "circle-dot", null, () =>
        {
            for (int i = 0; i < plan.steps.Count; i++) if (checks[i].value) plan.steps[i].apply(app);
            ClosePlan(); promptField.value = ""; statusLabel.text = "已采用，可以撤销";
        }, "采用勾选的"); accept.AddToClassList("primary");
        Tool(actions, "x", "放弃", ClosePlan);
    }
    void ClosePlan()
    {
        if (planBox != null) { planBox.RemoveFromHierarchy(); planBox = null; }
        pending = null;
    }

    VisualElement aiSettings;
    void ToggleAiSettings()
    {
        if (aiSettings != null) { aiSettings.RemoveFromHierarchy(); aiSettings = null; return; }
        aiSettings = Box(viewport, "plan"); aiSettings.style.bottom = 12;
        var head = Box(aiSettings, "insp-head"); head.Add(Icon("settings"));
        var title = new Label("副导演的模型"); title.AddToClassList("insp-title"); head.Add(title);
        TextField Field(string label, string value, bool secret = false)
        {
            var f = new TextField(label) { value = value }; f.isPasswordField = secret; f.style.marginBottom = 6; aiSettings.Add(f); return f;
        }
        var url = Field("地址", DirectorAI.Endpoint); var model = Field("模型", DirectorAI.Model); var key = Field("密钥", DirectorAI.Key, true);
        var note = new Label("留空密钥时只用内置规则，不联网。密钥只在本次运行期间保存。"); note.AddToClassList("plan-line"); aiSettings.Add(note);
        var row = Box(aiSettings, "row");
        Tool(row, "circle-dot", null, () => { DirectorAI.Configure(url.value, model.value, key.value); ToggleAiSettings(); }, "好").AddToClassList("primary");
    }
}
