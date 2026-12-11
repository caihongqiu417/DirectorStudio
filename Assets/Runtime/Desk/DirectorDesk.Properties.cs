using System;
using System.Collections.Generic;
using System.Globalization;
using UnityEngine;
using UnityEngine.UIElements;

public sealed partial class DirectorDesk
{
    private static readonly CultureInfo Num = CultureInfo.InvariantCulture;
    private static readonly string[] PropModels = { "Crate", "Lantern", "Bench", "Boat", "Rock", "FloorTile", "ClothFlag", "Wall", "Table" };
    private string selectedProp, selectedSocket, selectedCombat, selectedBoard, selectedSpeech, selectedJoint;
    private string wearActor, wearJoint = "LeftHand", selectedWear;
    private bool layoutMarkEnd;
    private string layoutPromptDraft = "2v2 小队立体掩体突袭 Layout";

    private CastActor walkActor;
    private DirectorProject walkProject;
    private int walkStart, walkEnd, walkRevision;
    private Vector2? walkDestination;
    private bool walkPicking, walkRehearsalStarted;
    private string walkMessage;
    private DirectorApp.RouteDraft walkDraft;
    private System.Threading.CancellationTokenSource walkCancel;

    private void CancelWalkPreview()
    {
        var task = walkDraft?.calculation;
        if (app != null) app.CancelRouteRehearsal(walkDraft);
        walkCancel?.Cancel();
        walkCancel?.Dispose();
        if (task != null)
            _ = task.ContinueWith(t => { _ = t.Exception; }, System.Threading.Tasks.TaskContinuationOptions.OnlyOnFaulted);
        walkCancel = null;
        walkDraft = null;
        walkRehearsalStarted = false;
    }

    private void StopWalkPreview()
    {
        CancelWalkPreview();
        walkPicking = false;
        walkMessage = "已取消预演，保留原行走。";
        FillInspector();
    }

    private void CheckWalkPreview()
    {
        if (walkActor == null) return;
        bool rehearsing = app.IsRouteRehearsing(walkDraft);
        if (walkProject != app.Project || walkRevision != app.Revision || tab != "cast" || Acting() != walkActor ||
            (!rehearsing && (walkStart != app.Frame || app.Playing || app.Exporting || app.Tracing)))
        {
            CancelWalkPreview();
            walkActor = null;
            walkPicking = false;
            return;
        }
        if (walkRehearsalStarted && !rehearsing)
        {
            walkRehearsalStarted = false;
            walkMessage = string.IsNullOrEmpty(app.PlayblastIssue) ? "预演已结束，保留原行走。" : "步态预演未完成：" + app.PlayblastIssue;
            FillInspector();
        }
        if (walkDraft?.calculation.IsCompleted == true && walkMessage == null)
        {
            var task = walkDraft.calculation;
            if (task.IsFaulted || task.IsCanceled)
            {
                walkMessage = task.IsFaulted ? task.Exception.GetBaseException().Message : "已取消。";
                CancelWalkPreview();
            }
            else if (app.CanRehearseRoute(walkActor))
            {
                try
                {
                    app.BeginRouteRehearsal(walkDraft);
                    walkRehearsalStarted = true;
                    walkMessage = "正在求解步态…";
                }
                catch (Exception e) { walkMessage = "步态预演未完成：" + e.Message; }
            }
            else walkMessage = $"几何路线 {task.Result.length:0.0} 米 · {task.Result.keys.Count} 个行走键";
            FillInspector();
        }
    }

    private VisualElement walkOverlay;
    private bool walkOverlayDirty;

    private void DrawWalkPreview(MeshGenerationContext context)
    {
        if (walkDraft?.calculation.Status != System.Threading.Tasks.TaskStatus.RanToCompletion ||
            (app.Exporting && !app.IsRouteRehearsing(walkDraft)) || app.Tracing || app.PlayblastBusy) return;
        var painter = context.painter2D;
        painter.lineWidth = 3f;
        if (app.IsRouteRehearsing(walkDraft) && app.PlayblastReady)
        {
            var rehearsal = walkDraft.rehearsal;
            var box = rehearsalPreview.layout;
            Vector2 Local(Vector3 screen) => box.position + new Vector2(screen.x * box.width, (1f - screen.y) * box.height);
            // 帧的投影和 JPG 来自同一台审片机位，不拿当前（正式）摄影机套预演画格。
            painter.strokeColor = new Color(.41f, .87f, .96f, .85f);
            painter.BeginPath();
            painter.MoveTo(Local(rehearsal.screenRoots[0]));
            for (int i = 1; i < rehearsal.screenRoots.Length; ++i) painter.LineTo(Local(rehearsal.screenRoots[i]));
            painter.Stroke();
            var goal = Local(rehearsal.screenGoal);
            painter.strokeColor = new Color(.98f, .72f, .27f);
            painter.BeginPath();
            painter.MoveTo(goal + new Vector2(-6, 0)); painter.LineTo(goal + new Vector2(6, 0));
            painter.MoveTo(goal + new Vector2(0, -6)); painter.LineTo(goal + new Vector2(0, 6));
            painter.Stroke();
            return;
        }
        painter.strokeColor = new Color(.98f, .72f, .27f);
        painter.BeginPath();
        bool started = false;
        foreach (var point in walkDraft.calculation.Result.preview)
        {
            if (!ProjectWorldToViewport(point, out var local)) { started = false; continue; }
            if (started) painter.LineTo(local); else painter.MoveTo(local);
            started = true;
        }
        painter.Stroke();
    }

    private void AdoptWalk(bool saveSteps)
    {
        try
        {
            app.ApplyRoute(walkDraft, saveSteps);
            walkActor = null;
            CancelWalkPreview();
        }
        catch (Exception e)
        {
            CancelWalkPreview();
            walkMessage = e.Message;
        }
        FillInspector();
    }

    private void FillWalkDirection(CastActor actor)
    {
        if (app.IsRouteRehearsing(walkDraft))
        {
            Note("使用片场画面中的步态预演控件；采用前不改变工程。");
            return;
        }
        if (app.Frame >= app.Project.duration - 1 || app.Playing || app.Exporting || app.Tracing) return;
        if (walkActor != actor || walkStart != app.Frame || walkProject != app.Project)
        {
            ActionButton("从这一帧开始走", () =>
            {
                CancelWalkPreview();
                walkActor = actor;
                walkProject = app.Project;
                walkStart = app.Frame;
                walkRevision = app.Revision;
                walkEnd = actor.routePlanning?.originFrame == walkStart && actor.routePlanning.targetFrame > walkStart
                    ? Mathf.Min(actor.routePlanning.targetFrame, app.Project.duration - 1) : app.Project.duration - 1;
                walkDestination = null;
                walkMessage = null;
                walkPicking = true;
                FillInspector();
            });
            return;
        }
        ActionButton(walkPicking ? "在片场画面点选终点" : "重新选择终点", () =>
        {
            CancelWalkPreview(); walkPicking = true; walkMessage = null; FillInspector();
        }, walkPicking);
        FrameField("到达帧", walkEnd, value =>
        {
            if (value <= walkStart || value >= app.Project.duration) return false;
            CancelWalkPreview(); walkEnd = value; walkMessage = null; FillInspector(); return true;
        });
        if (walkDestination.HasValue)
        {
            var goal = walkDestination.Value;
            Note($"终点 X {goal.x:0.00} · Z {goal.y:0.00} 米");
            ActionButton(app.CanRehearseRoute(actor) ? "预演真实步态" : "预览路线", () =>
            {
                CancelWalkPreview();
                walkPicking = false;
                walkMessage = null;
                try
                {
                    walkCancel = new System.Threading.CancellationTokenSource();
                    walkDraft = app.PlanRoute(actor, app.RouteSettingsFor(actor), goal, walkEnd, walkCancel.Token);
                }
                catch (Exception e) { CancelWalkPreview(); walkMessage = e.Message; }
                FillInspector();
            });
        }
        if (walkDraft?.calculation.Status == System.Threading.Tasks.TaskStatus.RanToCompletion)
        {
            ActionButton("只写入行走键", () => AdoptWalk(false));
            if (!app.CanRehearseRoute(actor))
                Note("此演员还没有可用的双腿骨架，只能写入行走键。");
            if (walkDraft.movingObstacles > 0) Note("活动道具仅按起始帧规划。");
        }
        else if (walkDraft != null) Note("正在规划路线…");
        if (walkMessage != null) Note(walkMessage);
        if (walkDraft != null && !walkDraft.calculation.IsCompleted) ActionButton("取消路线搜索", StopWalkPreview);
        ActionButton("放弃这次行走", () => { CancelWalkPreview(); walkPicking = false; walkActor = null; FillInspector(); });
    }

    // 智能行走（多点）：在走位轨上 K 出起点、途中点、终点，标记起止后整段离线求解。
    private void FillSmartWalk(CastActor actor)
    {
        Section("智能行走 · 多点");
        var start = actor.path?.Find(k => k.smartWalk);
        var end = actor.path?.Find(k => k.smartEnd);
        if (start == null || end == null)
        {
            Note("在走位轨上右键 K 出起点、途中点、终点；再点某个路点，标记「智能行走起点」和「智能行走终点」。");
            return;
        }
        if (end.frame <= start.frame) { Note("终点须晚于起点。"); return; }
        var keys = new List<MoveKey>();
        foreach (var k in actor.path) if (k.frame >= start.frame && k.frame <= end.frame) keys.Add(k);
        keys.Sort((a, b) => a.frame.CompareTo(b.frame));
        if (keys.Count < 2) { Note("起点和终点之间至少要两个关键帧。"); return; }
        Note("第 " + start.frame + " → " + end.frame + " 帧 · " + keys.Count + " 个路径点");
        ActionButton("离线求解智能行走", () => StartSmartWalk(actor, start, end, keys), true);
    }

    private void StartSmartWalk(CastActor actor, MoveKey start, MoveKey end, List<MoveKey> keys)
    {
        CancelWalkPreview();
        try
        {
            walkCancel = new System.Threading.CancellationTokenSource();
            walkActor = actor; walkProject = app.Project; walkRevision = app.Revision;
            walkStart = start.frame; walkEnd = end.frame;
            walkDestination = null; walkMessage = null; walkPicking = false; walkRehearsalStarted = false;
            app.Seek(start.frame);
            walkDraft = app.PlanRouteKeys(actor, app.RouteSettingsFor(actor), keys, walkCancel.Token);
        }
        catch (Exception e) { CancelWalkPreview(); walkMessage = e.Message; }
        FillInspector();
    }

    private bool PickWalkDestination(PointerDownEvent evt)
    {
        if (!walkPicking || evt.button != 0 || app.Playing || app.Exporting) return false;
        var cam = app.Stage.FilmCamera;
        if (cam == null || !cam.pixelRect.Contains(ToScreen(evt.position))) return false;
        var ray = cam.ScreenPointToRay(ToScreen(evt.position));
        if (!app.WalkSurfaceHit(ray, out var point) && !app.TerrainHit(ray, out point))
        {
            var plane = new Plane(Vector3.up, Vector3.zero);
            if (!plane.Raycast(ray, out float distance)) return true;
            point = ray.GetPoint(distance);
        }
        CancelWalkPreview();
        walkDestination = new Vector2(point.x, point.z);
        walkPicking = false;
        walkMessage = null;
        FillInspector();
        return true;
    }

    private void FillContextInspector()
    {
        var head = Box(inspector, "insp-head");
        head.Add(Icon("adjustments"));
        var title = new Label("属性");
        title.AddToClassList("insp-title");
        head.Add(title);

        switch (tab)
        {
            case "props": FillPropInspector(); break;
            case "combat": FillCombatInspector(); break;
            case "cast": FillActorInspector(); break;
            case "camera": FillCameraInspector(); break;
            case "stage": FillStageInspector(); break;
            case "lighting": FillLightingInspector(); break;
            case "environment": FillEnvironmentInspector(); break;
            default: Note("在时间线上选一段表演，或在左栏选一个物件。"); break;
        }
    }

    private void FillPropCards()
    {
        drawerTitle.text = "物件与挂点";
        Card("导入模型", null, "plus", false, () => app.PickProp(prop => SelectProp(prop.id)));
        foreach (string asset in PropModels)
        {
            string label = PropSockets.Title(asset);
            Card(label, null, "box", false, () =>
            {
                var prop = app.FightAddProp(asset, label);
                if (prop != null) SelectProp(prop.id);
            });
        }

        foreach (var prop in app.Project.props)
        {
            Card(prop.name, null, "box", selectedProp == prop.id, () => SelectProp(prop.id)).AddToClassList("wide");
        }
    }

    private void SelectProp(string id)
    {
        selectedProp = id;
        selectedSocket = null;
        selectedWear = null;
        SetInspector(true);
        SelectTab("props");
    }

    private void FillPropInspector()
    {
        var prop = app.Project.props.Find(item => item.id == selectedProp);
        if (prop == null)
        {
            Note("从左栏加入或选一个场景物件。演员的随身装备在演员页。");
            return;
        }

        Section("物件 · " + prop.name);
        Field("名称", prop.name, value => app.Edit("改物件名称", () => prop.name = value));
        ActionButton("更换模型", () => app.ReplacePropModel(prop));
        VectorFields("初始位置 / 米", prop.position, value => app.Edit("移动物件", () => prop.position = value));
        VectorFields("初始旋转 / 度", prop.rotation, value => app.Edit("旋转物件", () => prop.rotation = value));
        VectorFields("初始缩放", prop.scale, value => app.Edit("缩放物件", () => prop.scale = value), .001f, 1000f);
        ActionButton("可行走表面", () => app.Edit("切换可行走表面", () => prop.walkSurface = !prop.walkSurface), prop.walkSurface);

        Section("变换关键帧");
        Row("视口工具",
            Button("移动 W", gizmoTool == GizmoTool.Move, () => { viewportFocus = "prop"; SetGizmoTool(GizmoTool.Move); }),
            Button("旋转 E", gizmoTool == GizmoTool.Rotate, () => { viewportFocus = "prop"; SetGizmoTool(GizmoTool.Rotate); }),
            Button("缩放 R", gizmoTool == GizmoTool.Scale, () => { viewportFocus = "prop"; SetGizmoTool(GizmoTool.Scale); }));
        int frame = app.Frame;
        var key = prop.motion?.Find(item => item.frame == frame);
        if (key == null)
        {
            ActionButton("记录当前变换 · " + frame + " 帧", () => app.WritePropKey(prop, frame));
        }
        else
        {
            VectorFields("位置 / 米", key.position, value => app.Edit("改道具位置键", () => key.position = value));
            VectorFields("旋转 / 度", key.rotation, value => app.Edit("改道具旋转键", () => key.rotation = value));
            VectorFields("缩放", key.scale, value => app.Edit("改道具缩放键", () => key.scale = value), .001f, 1000f);
            Choice("到下一键", key.curve, new List<string> { "Smooth", "Linear", "Hold", "Bezier" },
                value => value == "Smooth" ? "缓入缓出" : value == "Linear" ? "匀速" : value == "Hold" ? "保持" : "贝塞尔",
                value => app.Edit("改道具插值", () => key.curve = value));
            ActionButton("删除当前关键帧", () => app.Edit("删除道具关键帧", () => prop.motion.Remove(key)));
        }

        if (prop.motion != null && prop.motion.Count > 0)
        {
            var propKeyRow = Box(inspector, "row");
            foreach (var pk in prop.motion)
            {
                int kf = pk.frame;
                propKeyRow.Add(Button(kf + "f", kf == frame, () => app.Seek(kf)));
            }
        }

        PropTransformKey previous = null, next = null;
        if (prop.motion != null)
        {
            foreach (var item in prop.motion)
            {
                if (item.frame < frame && (previous == null || item.frame > previous.frame)) previous = item;
                if (item.frame > frame && (next == null || item.frame < next.frame)) next = item;
            }
        }
        if (previous != null) ActionButton("上一键 · " + previous.frame + " 帧", () => app.Seek(previous.frame));
        if (next != null) ActionButton("下一键 · " + next.frame + " 帧", () => app.Seek(next.frame));
        if (prop.physics?.enabled == true && prop.bake != null) Note("已烘焙的帧以物理位置为准。");

        Section("挂点");
        var sockets = PropSockets.For(prop);
        var ids = new List<string>();
        foreach (var socket in sockets) ids.Add(socket.id);
        if (ids.Count > 0)
        {
            if (!ids.Contains(selectedSocket)) selectedSocket = ids[0];
            Choice("选择挂点", selectedSocket, ids,
                id => PropSockets.Find(prop, id, out var item) ? item.label : id,
                id => { selectedSocket = id; FillInspector(); });
            if (PropSockets.Find(prop, selectedSocket, out var point))
            {
                VectorFields("局部位置 / 米", point.position, value =>
                {
                    var changed = point;
                    changed.position = value;
                    app.Edit("校准物件挂点", () => PropSockets.Set(prop, changed));
                });
                VectorFields("局部方向", point.forward, value =>
                {
                    if (value.sqrMagnitude < .0001f) return;
                    var changed = point;
                    changed.forward = value.normalized;
                    app.Edit("校准挂点方向", () => PropSockets.Set(prop, changed));
                }, -1f, 1f);
            }
        }

        ActionButton("添加自定义挂点", () =>
        {
            string id = "Anchor-" + DirectorProject.Id().Substring(0, 8);
            app.Edit("添加物件挂点", () => PropSockets.Set(prop, new PropSocket(id, "自定义挂点", Vector3.zero, Vector3.up)));
            selectedSocket = id;
        });

        FillPropWear(prop, frame);
        Section("道具交接");
        var giver = app.FightActor(app.HandoffHolder(prop, frame)) ?? Acting();
        if (giver != null)
        {
            foreach (var receiver in app.Project.actors)
            {
                if (receiver != giver)
                {
                    ActionButton(giver.name + " 交给 " + receiver.name, () => app.PlaceHandoff(prop, giver, receiver));
                }
            }
        }

        foreach (var handoff in app.Project.handoffs)
        {
            if (handoff.prop != prop.id) continue;
            ActionButton("查看交接 · " + handoff.frame + " 帧", () => app.Seek(handoff.frame));
            if (app.Stage.TryGetContact(handoff.id, out var state)) Note(state.description);
        }

        ActionButton("移除物件", () => app.FightRemoveProp(prop.id));
    }

    private void FillPropWear(StageProp prop, int frame)
    {
        if (app.Project.actors.Count == 0) return;
        Section("持有 / 穿戴");
        var actorIds = app.Project.actors.ConvertAll(actor => actor.id);
        if (!actorIds.Contains(wearActor)) wearActor = Acting()?.id ?? actorIds[0];
        Choice("持有人", wearActor, actorIds, ActorName, id => { wearActor = id; FillInspector(); });
        var joints = new List<string>(StagePlayback.WearJoints);
        joints.RemoveAll(joint => !app.Stage.TryWearAnchor(wearActor, joint, out _));
        if (joints.Count > 0)
        {
            if (!joints.Contains(wearJoint)) wearJoint = joints[0];
            Choice("挂到", wearJoint, joints, JointLabel, joint => wearJoint = joint);
            void Add(bool keep)
            {
                int end = app.Project.duration - 1;
                foreach (var later in prop.wear)
                    if (later.start > frame) end = Mathf.Min(end, later.start - 1);
                if (app.AddWear(prop, wearActor, wearJoint, keep, frame, end, out string issue))
                    selectedWear = prop.wear.FindLast(item => item.start == frame)?.id;
                else
                    statusLabel.text = issue;
            }
            Row("从当前帧开始", Button("贴到关节", false, () => Add(false)),
                Button("保留当前摆法", false, () => Add(true)));
        }

        var wear = prop.wear.Find(item => item.id == selectedWear) ?? PropWear.At(prop, frame) ??
            (prop.wear.Count > 0 ? prop.wear[0] : null);
        if (wear == null) return;
        Choice("持有区间", wear.id, prop.wear.ConvertAll(item => item.id), id =>
        {
            var item = prop.wear.Find(value => value.id == id);
            return item.start + "–" + item.end + " 帧 · " + ActorName(item.actor) + " / " + JointLabel(item.joint);
        }, id => { selectedWear = id; FillInspector(); });
        bool SetRange(int start, int end)
        {
            if (start < 0 || end < start || end >= app.Project.duration || PropWear.Overlaps(prop, start, end, wear.id))
            {
                statusLabel.text = "持有区间须在作品内，且不能与同一物件的其他区间重叠。";
                return false;
            }
            app.Edit("调整持有区间", () => { wear.start = start; wear.end = end; });
            return true;
        }
        FrameField("起始帧（含）", wear.start, start => SetRange(start, wear.end));
        FrameField("结束帧（含）", wear.end, end => SetRange(wear.start, end));
        if (!wear.surfaceGrip)
        {
            VectorFields("挂点偏移 / 米", wear.offset, value => app.Edit("调整持物偏移", () => wear.offset = value));
            VectorFields("挂点旋转 / 度", wear.rotation, value => app.Edit("调整持物旋转", () => wear.rotation = value));
        }
        else
        {
            if (app.Stage.TrySurfaceGrip(prop.id, out var grip)) Note(grip.detail);
            ActionButton("用相对身体的握位提物", () =>
            {
                if (!wear.guidedCarry && frame != wear.start)
                {
                    statusLabel.text = "请先到持有起始帧，在该帧记录提物握位。";
                    return;
                }
                if (wear.guidedCarry)
                {
                    app.Edit("恢复跟随手掌", () => wear.guidedCarry = false);
                    return;
                }
                if (!app.CaptureCarryGuide(prop, wear, out var gripPoint, out var gripRotation))
                {
                    statusLabel.text = "无法读取当前演员和物件的握点。";
                    return;
                }
                app.Edit("记录提物握位", () =>
                {
                    wear.offset = gripPoint;
                    wear.rotation = gripRotation;
                    wear.carryBlendFrames = Mathf.Min(wear.end - wear.start + 1, Mathf.RoundToInt(app.Project.fps * .3f));
                    wear.guidedCarry = true;
                });
            }, wear.guidedCarry);
            if (wear.guidedCarry)
            {
                VectorFields("持有点 · 相对身体 / 米", wear.offset, value => app.Edit("调整提物握位", () => wear.offset = value));
                VectorFields("道具朝向 · 相对身体 / 度", wear.rotation, value => app.Edit("调整提物朝向", () => wear.rotation = value));
                FrameField("提物过渡帧数", wear.carryBlendFrames, value =>
                {
                    if (value < 0 || value > wear.end - wear.start + 1) return false;
                    app.Edit("调整提物过渡", () => wear.carryBlendFrames = value);
                    return true;
                });
            }
        }
        Row("检查", Button("到起始帧", false, () => app.Seek(wear.start)),
            Button("移除持有区间", false, () => app.Edit("移除持有区间", () => prop.wear.Remove(wear))));
    }

    private void FillCombatCards()
    {
        drawerTitle.text = "交锋与释放";
        Card("行进小动作", null, "run", false, () =>
        {
            var actor = Acting();
            var target = actor == null ? null : app.FightOpponent(actor.id);
            var cue = app.AddMovingCast(actor, target, app.Frame);
            if (cue != null) SelectCombat(cue);
            else if (target == null) statusLabel.text = "先放入两名演员，再选发起者。";
        });
        Card("沿用表演", null, "plus", false, () =>
        {
            var actor = Acting();
            var target = actor == null ? null : app.FightOpponent(actor.id);
            if (target == null) { statusLabel.text = "先放入两名演员。"; return; }
            var cue = app.MakeCombat(actor, target, app.Frame, false, true);
            DirectorApp.SetCombatStyle(cue, "practical");
            app.AddCombat(cue, false, Array.Empty<ProjectMotion>(), assignPair: false);
            if (app.Project.combatCues.Contains(cue)) SelectCombat(cue);
        });

        foreach (var cue in app.Project.combatCues)
        {
            Card(cue.start + " 帧 · " + ActorName(cue.attacker) + " → " + ActorName(cue.defender), null,
                cue.projectile ? "sparkles" : "karate", cue.id == selectedCombat, () => SelectCombat(cue)).AddToClassList("wide");
        }
    }

    private string ActorName(string id) => app.FightActor(id)?.name ?? "缺少演员";

    private void SelectCombat(CombatCue cue)
    {
        selectedCombat = cue.id;
        SetInspector(true);
        app.EndCombatRehearsal();
        app.Seek(cue.start);
        SelectTab("combat");
    }

    private void FillCombatInspector()
    {
        var p = app.Project;
        var cue = p.combatCues.Find(item => item.id == selectedCombat);
        if (cue == null)
        {
            Note("选择已有交锋并编辑出手、接招动作，或保留演员原表演安排接触。");
            return;
        }

        Section(ActorName(cue.attacker) + " → " + ActorName(cue.defender));
        if (app.Stage.TryGetCombat(cue.id, out var result))
        {
            Note("求值结果：" + DirectorApp.CombatOutcome(result.kind) + " · " + result.impact + " 帧");
        }

        var actorIds = p.actors.ConvertAll(actor => actor.id);
        Choice("发起者", cue.attacker, actorIds.FindAll(id => id != cue.defender), ActorName,
            id => app.Edit("更换发起者", () => cue.attacker = id));
        Choice("对手", cue.defender, actorIds.FindAll(id => id != cue.attacker), ActorName,
            id => app.Edit("更换对手", () => cue.defender = id));
        FrameField("起势帧", cue.start, value => app.SetCombatFrames(cue, value, cue.launch, cue.impact, cue.recover));
        FrameField("发出帧（保持行程和收势长度）", cue.launch, value => app.SetCombatRelease(cue, value), "combat-release-frame");
        FrameField("行程结束帧", cue.impact, value => app.SetCombatFrames(cue, cue.start, cue.launch, value, cue.recover));
        FrameField("收势帧", cue.recover, value => app.SetCombatFrames(cue, cue.start, cue.launch, cue.impact, value));
        Row("定位", Button("看发出", false, () => app.Seek(cue.launch)), Button("看接触", false, () =>
        {
            app.Seek(cue.launch);
            app.Seek(app.Stage.TryGetCombat(cue.id, out var resolved) ? resolved.impact : cue.impact);
        }));
        Row("回放", Button("原速试演", false, () => app.PlayCombat(cue, false)), Button("全身素排", false, () => app.PlayCombat(cue, true)));
        if (app.InCombatRehearsal)
        {
            Row("素排观察", Button("反面机位", false, () => app.SetRehearsalAngle(app.RehearsalAngle + 180)),
                Button("返回拍摄", false, () => { app.EndCombatRehearsal(); app.Seek(app.Frame); }));
        }

        Section("表演与判定");
        ActionButton("沿用演员表演", () => app.Edit("切换交锋动作来源", () => cue.useActorPerformance = !cue.useActorPerformance), cue.useActorPerformance);
        if (!cue.useActorPerformance)
        {
            CombatMotionChoice(cue, true);
            CombatMotionChoice(cue, false);
            if (!string.IsNullOrEmpty(cue.sourceClip))
            {
                NumberField("收势后继续表演 / 秒", cue.attackTiming?.settleSeconds ?? 0f, seconds =>
                    app.Edit("调整收势续演", () =>
                    {
                        if (cue.attackTiming == null) cue.attackTiming = new CombatTakeTiming();
                        cue.attackTiming.enabled = true;
                        cue.attackTiming.settleSeconds = seconds;
                        p.duration = Mathf.Max(p.duration, cue.PerformanceEnd(p.fps) + 1);
                    }), 0f, 5f);
            }

            ActionButton("只动上身，保留行走", () => app.Edit("切换交锋动作范围", () =>
            {
                if (cue.attackTiming == null) cue.attackTiming = new CombatTakeTiming();
                cue.attackTiming.enabled = true;
                cue.attackTiming.upperBodyOnly = !cue.attackTiming.upperBodyOnly;
            }), cue.attackTiming?.upperBodyOnly == true);
        }

        string mode = cue.projectile ? "飞行体" : cue.HandContact ? "徒手接触" : "技能范围";
        Choice("接触方式", mode, new List<string> { "徒手接触", "技能范围", "飞行体" }, value => value, value =>
        {
            app.Edit("更改接触方式", () =>
            {
                cue.projectile = value == "飞行体";
                cue.reach = value == "徒手接触" ? 0f : Mathf.Max(cue.reach, cue.projectile ? 2.5f : 1.1f);
                if (!cue.HandContact && app.Stage.TryAimCombat(p, cue, out var aim)) cue.aimOffset = aim;
            });
        });
        JointChoice("发起手", cue.sourceJoint, new[] { "RightHand", "LeftHand" }, value => app.Edit("选择发起手", () => cue.sourceJoint = value));
        JointChoice("格挡手", cue.guardJoint, new[] { "LeftHand", "RightHand" }, value => app.Edit("选择格挡手", () => cue.guardJoint = value));
        if (!cue.HandContact)
        {
            JointChoice("瞄准部位", cue.targetJoint, new[] { "Chest", "Head", "Pelvis" }, value => app.Edit("选择瞄准部位", () => cue.targetJoint = value));
            NumberField("行程 / 米", cue.reach, value => app.Edit("改技能行程", () => cue.reach = value), .01f, 200f);
            NumberField("接触半径 / 米", cue.radius, value => app.Edit("改接触半径", () => cue.radius = value), .001f, 20f);
            NumberField("弧高 / 米", cue.arcHeight, value => app.Edit("改轨迹弧高", () => cue.arcHeight = value), -100f, 100f);
            ActionButton("重新瞄准", () => app.Edit("重新瞄准对手", () =>
            {
                if (app.Stage.TryAimCombat(p, cue, out var aim)) cue.aimOffset = aim;
            }));
        }
        NumberField("受力强度", cue.strength, value => app.Edit("改交锋强度", () => cue.strength = value), 0f, 3f);
        ActionButton("对手可格挡", () => app.Edit("切换格挡", () => cue.block = !cue.block), cue.block);

        Section("技能参考");
        ReferenceImage(p.boards.Find(board => board.id == cue.referenceBoard), "＋ 上传技能参考图", () => app.PickBoard(_ => { }, cue));
        Field("技能说明", cue.description, value => app.Edit("更新技能说明", () => cue.description = value));
        ActionButton("保存技能演出", () => app.ChooseCombatRecipe(cue, null, null, false, false, null));
        ActionButton("从起势拍横移镜头", () =>
        {
            var shot = app.AddCombatCamera(cue);
            if (shot != null)
            {
                selectedBeat = null;
                app.Seek(shot.start);
                SelectTab("camera");
            }
        });
        ActionButton("移除交锋", () => app.Edit("移除交锋", () => p.combatCues.Remove(cue)));
    }

    private void CombatMotionChoice(CombatCue cue, bool attacking)
    {
        var project = app.Project;
        var actor = app.FightActor(attacking ? cue.attacker : cue.defender);
        if (actor == null) return;

        var labels = new Dictionary<string, string> { [""] = "程序表演" };
        foreach (var item in CombatMotionLibrary.Installed) labels[item.motion.asset] = item.motion.name;
        foreach (var item in project.importedMotions) labels[item.asset] = item.name;
        foreach (var clip in app.Stage.ClipsFor(actor.asset)) labels[clip] = clip;
        string current = attacking ? cue.sourceClip : cue.reactionClip;
        if (!string.IsNullOrEmpty(current) && !labels.ContainsKey(current)) labels[current] = current;
        Choice(attacking ? "出手动作" : "接招动作", current ?? "", new List<string>(labels.Keys), key => labels[key], key =>
        {
            void Apply(ProjectMotion motion)
            {
                if (project != app.Project || !project.combatCues.Contains(cue)) return;
                app.Edit("更换交锋动作", () =>
                {
                    if (motion != null && MotionBvhMedia.Settings(project, key) == null) project.importedMotions.Add(motion);
                    CombatMotionLibrary.SetClip(cue, attacking, key);
                    var take = attacking ? cue.attackTiming : cue.reactionTiming;
                    if (take != null)
                    {
                        take.releaseAnchor = -1f;
                        take.authoredSpanSeconds = 0f;
                    }
                    if (cue.projectile && app.Stage.TryAimCombat(project, cue, out var aim)) cue.aimOffset = aim;
                    project.duration = Mathf.Max(project.duration, cue.PerformanceEnd(project.fps) + 1);
                });
            }

            var stock = Array.Find(CombatMotionLibrary.Installed, item => item.motion.asset == key);
            if (stock != null && MotionBvhMedia.Settings(project, key) == null)
            {
                if (!app.ImportingBvh) app.PrepareCombatMoves(new[] { stock.motion }, prepared => Apply(prepared[0]));
            }
            else
            {
                Apply(null);
            }
        });
    }

    private string actorSubTab = "look"; // "look" | "walk" | "face" | "speech"
    private string selectedFaceActorId;
    private int selectedFaceIndex = -1;
    private string selectedSourceShape = "";
    private string fiberSlot = "", skinSlot = "";
    private int portraitTracedRevision = -1;
    // 特写材质打开时自动开路径追踪校样：皮肤通透感等只在光追下可见，这样调参能实时看到结果。
    private void RetracePortrait()
    {
        if (app.Tracing) return;
        showTracePreview = true;
        portraitTracedRevision = app.Revision;
        app.TraceStill();
    }
    // 打开「头发／布料」或「皮肤」时临时把机位推到演员面部；两个都收起时恢复原机位。
    private void SyncFaceCloseUp()
    {
        if (app.Stage == null) return;
        bool hasActor = !string.IsNullOrEmpty(acting) && app.Project.actors.Exists(a => a.id == acting);
        // 只在「正看着特写材质分区」时用特写机位；播放/导出/切走/换演员/新建场景一律恢复原机位，
        // 否则成片会一直对着脸。
        bool want = (hairClothOpen || skinOpen) && tab == "cast" && actorSubTab == "look"
            && !app.Playing && !app.Exporting && hasActor;
        if (want) app.Stage.SetFaceCloseUp(acting);
        else app.Stage.ClearFaceCloseUp();
    }

    // 表情：与行走/台词同级的演员属性分区。记表情键、改四个基础通道、排视线、移除。
    private void FillFaceInspector(CastActor actor)
    {
        var available = app.Stage == null ? new string[0] : app.Stage.FaceChannelsFor(actor.asset);
        Section("表情 · 第 " + app.Frame + " 帧");
        Note(available.Length == 0 ? "此模型没有已映射的形变通道。" : "模型通道　" + string.Join(" · ", available));
        ActionButton("＋ 在当前帧记表情", () =>
        {
            app.Edit("记表情关键帧", () =>
            {
                var k = actor.face.Find(x => x.frame == app.Frame);
                if (k == null) { k = new FaceKey { frame = app.Frame }; actor.face.Add(k); }
                selectedFaceActorId = actor.id; selectedFaceIndex = actor.face.IndexOf(k);
            });
            FillInspector(); FillTimeline();
        });
        if (actor.face != null && actor.face.Count > 0)
        {
            var row = Box(inspector, "row");
            for (int i = 0; i < actor.face.Count; i++)
            {
                int idx = i;
                row.Add(Button(actor.face[i].frame + "f", selectedFaceActorId == actor.id && selectedFaceIndex == i, () =>
                {
                    selectedFaceActorId = actor.id; selectedFaceIndex = idx;
                    app.Seek(actor.face[idx].frame);
                    FillInspector(); FillTimeline();
                }));
            }
        }
        if (selectedFaceActorId != actor.id || selectedFaceIndex < 0 || actor.face == null || selectedFaceIndex >= actor.face.Count) return;
        var f = actor.face[selectedFaceIndex];
        if (Array.IndexOf(available, "smile") >= 0) NumberField("微笑 0–1", f.smile, v => app.Edit("改表情", () => { f.smile = v; f.driveMappedFaces = true; }), 0f, 1f);
        if (Array.IndexOf(available, "brow") >= 0) NumberField("眉形 0–1", f.brow, v => app.Edit("改表情", () => { f.brow = v; f.driveMappedFaces = true; }), 0f, 1f);
        if (Array.IndexOf(available, "blink") >= 0) NumberField("闭眼 0–1", f.blink, v => app.Edit("改表情", () => { f.blink = v; f.driveMappedFaces = true; }), 0f, 1f);
        if (Array.IndexOf(available, "mouth") >= 0) NumberField("张口 0–1", f.mouth, v => app.Edit("改表情", () => { f.mouth = v; f.driveMappedFaces = true; }), 0f, 1f);
        if (app.Stage != null && app.Stage.HasGaze(actor.id, out bool eyeBones))
        {
            var ids = new List<string> { "" };
            foreach (var other in app.Project.actors) if (other != actor) ids.Add(other.id);
            Choice("视线目标", f.lookAt ?? "", ids,
                v => string.IsNullOrEmpty(v) ? "面向前方" : app.Project.actors.Find(t => t.id == v)?.name ?? "面向前方",
                v => app.Edit("改视线目标", () => f.lookAt = v));
            if (eyeBones)
            {
                ActionButton(f.eyesOnly ? "仅转动双眼" : "眼神联动头部", () => { app.Edit("改头眼联动", () => f.eyesOnly = !f.eyesOnly); FillInspector(); }, f.eyesOnly);
                NumberField("左右眼神 °", f.eyeYaw, v => app.Edit("改眼神角度", () => f.eyeYaw = v), -30f, 30f);
                NumberField("上下眼神 °", f.eyePitch, v => app.Edit("改眼神角度", () => f.eyePitch = v), -20f, 20f);
            }
            else Note("此素材通过头骨看向目标。");
        }
        // 导入模型的原始形态键（BlendShape 直连）
        if (app.Stage != null)
        {
            var shapes = app.Stage.SourceShapes(actor.id);
            if (shapes.Length > 0)
            {
                Section("原始形态键");
                if (Array.IndexOf(shapes, selectedSourceShape) < 0) selectedSourceShape = shapes[0];
                Choice("源通道", selectedSourceShape, new List<string>(shapes), s => s, s => { selectedSourceShape = s; FillInspector(); });
                var existing = f.sourceShapes?.Find(x => x.name == selectedSourceShape);
                NumberField("权重 0–1", existing?.weight ?? 0f, v => app.Edit("改源形态权重", () =>
                {
                    if (f.sourceShapes == null) f.sourceShapes = new List<SourceShapeWeight>();
                    var k = f.sourceShapes.Find(x => x.name == selectedSourceShape);
                    if (k == null) { k = new SourceShapeWeight { name = selectedSourceShape }; f.sourceShapes.Add(k); }
                    k.weight = v;
                }), 0f, 1f);
                if (existing != null) ActionButton("移除此源通道", () => { app.Edit("移除源形态键", () => f.sourceShapes.Remove(existing)); FillInspector(); });
            }
        }
        ActionButton("移除所选表情", () =>
        {
            app.Edit("移除表情", () => actor.face.Remove(f));
            selectedFaceIndex = -1;
            FillInspector(); FillTimeline();
        });
    }

    private static string ChainLeaf(string path)
    {
        if (string.IsNullOrEmpty(path)) return "未选";
        var parts = path.Split('/');
        return parts[parts.Length - 1];
    }

    // 骨链属于哪一类（头发/裙摆/饰带…）；认不出的（GUID 乱名之类）返回 null。
    private static string ChainPart(string leaf)
    {
        if (string.IsNullOrEmpty(leaf)) return null;
        string s = leaf.ToLowerInvariant();
        if (s.Contains("hair") || s.Contains("发")) return "头发";
        if (s.Contains("skirt") || s.Contains("裙")) return "裙摆";
        if (s.Contains("ribbon") || s.Contains("饰带") || s.Contains("带")) return "饰带";
        if (s.Contains("tail") || s.Contains("尾")) return "尾巴";
        if (s.Contains("cape") || s.Contains("披")) return "披风";
        if (s.Contains("braid") || s.Contains("辫")) return "辫子";
        if (s.Contains("cloth") || s.Contains("衣")) return "衣摆";
        if (s.Contains("wing") || s.Contains("翼")) return "翅膀";
        if (s.Contains("ear") || s.Contains("耳")) return "耳朵";
        return null;
    }

    // 带左右/前后的完整显示名（如「左后裙摆」）；认不出返回 null。
    private static string FriendlyChain(string leaf)
    {
        var part = ChainPart(leaf);
        if (part == null) return null;
        string s = leaf.ToLowerInvariant();
        string side = (s.Contains("left") || s.Contains("_l_") || s.EndsWith("_l") || s.StartsWith("l_")) ? "左"
            : (s.Contains("right") || s.Contains("_r_") || s.EndsWith("_r") || s.StartsWith("r_")) ? "右" : "";
        string fb = s.Contains("front") ? "前" : s.Contains("back") ? "后" : "";
        return side + fb + part;
    }

    private string selectedChainId = "", simQuery = "", simNewRoot = "", simNewTip = "";
    private bool simAdvanced, simManual;

    // 模拟：头发 / 衣摆 / 饰带 / 挂件的自然摆动。默认只给「一键加 + 幅度/快慢」，物理细项收进高级。
    private void FillPoseInspector(CastActor actor)
    {
        var stage = app.Stage;
        Note("头发 · 衣摆 · 饰带 · 挂件，让它们自然动起来。");
        var active = actor.secondary;
        if (active != null)
            foreach (var item in active)
                ActionButton((item.enabled ? "● " : "○ ") + (FriendlyChain(ChainLeaf(item.root)) ?? ChainLeaf(item.root)), () => { selectedChainId = item.id; FillInspector(); }, selectedChainId == item.id);
        var q = active?.Find(x => x.id == selectedChainId);
        if (q != null)
        {
            NumberField("幅度 0–1", q.weight, v => app.Edit("改模拟幅度", () => q.weight = v), 0f, 1f);
            NumberField("快慢 Hz", q.frequency, v => app.Edit("改模拟快慢", () => q.frequency = v), .25f, 9f);
            ActionButton(q.enabled ? "已启用" : "已关闭", () => app.Edit("切换模拟", () => q.enabled = !q.enabled), q.enabled);
            ActionButton("删除这条", () => { app.Edit("删除模拟", () => active.Remove(q)); selectedChainId = ""; FillInspector(); });
            ActionButton(simAdvanced ? "收起高级" : "高级设置", () => { simAdvanced = !simAdvanced; FillInspector(); }, simAdvanced);
            if (simAdvanced)
            {
                string problem = stage.SecondaryIssue(actor.id, q.id);
                if (problem != "") Note(problem);
                NumberField("停下快慢（阻尼）", q.damping, v => app.Edit("改阻尼", () => q.damping = v), .05f, 2f);
                NumberField("甩动力度（惯性）", q.inertia, v => app.Edit("改惯性", () => q.inertia = v), 0f, 1f);
                NumberField("受风程度 0–1", q.windSensitivity, v => app.Edit("改受风程度", () => q.windSensitivity = v), 0f, 1f);
                Choice("别穿进身体", q.collision, new List<string> { "无", "Head", "Chest" }, s => s == "Head" ? "头" : s == "Chest" ? "胸" : "无", s => app.Edit("改身体碰撞", () => q.collision = s));
                if (q.collision != "无") NumberField("身体厚度（米）", q.colliderRadius, v => app.Edit("改身体厚度", () => q.colliderRadius = v), 0f, 2f);
            }
        }
        Section("添加");
        var suggested = stage.SecondaryRoots(actor.id, true);
        var have = new HashSet<string>();
        if (active != null) foreach (var item in active) have.Add(item.root);
        // 按类型归并：同一类（比如 20 条头发）合成一个按钮，一点全加；认不出的乱名不进推荐。
        var order = new List<string>();
        var groups = new Dictionary<string, List<string>>();
        foreach (var r in suggested)
        {
            if (have.Contains(r)) continue;
            var part = ChainPart(ChainLeaf(r));
            if (part == null) continue;
            if (!groups.TryGetValue(part, out var list)) { groups[part] = list = new List<string>(); order.Add(part); }
            list.Add(r);
        }
        if (order.Count == 0)
            Note("没识别到头发/裙摆/饰带这类骨链，可在下面手选。");
        else
        {
            var row = Box(inspector, "row");
            foreach (var part in order)
            {
                var roots = groups[part];
                string p = part;
                row.Add(Button("＋ " + p + (roots.Count > 1 ? "（" + roots.Count + " 条）" : ""), false, () =>
                {
                    int addedCount = 0;
                    app.Edit("添加模拟", () =>
                    {
                        if (actor.secondary == null) actor.secondary = new List<SecondaryChain>();
                        foreach (var root in roots)
                        {
                            string tip = stage.SuggestedTip(actor.id, root);
                            if (string.IsNullOrEmpty(tip)) { var tips = stage.SecondaryTips(actor.id, root); tip = tips.Length > 0 ? tips[0] : ""; }
                            if (string.IsNullOrEmpty(tip)) continue;
                            var added = new SecondaryChain { id = DirectorProject.Id(), root = root, tip = tip };
                            actor.secondary.Add(added); selectedChainId = added.id; addedCount++;
                        }
                    });
                    if (addedCount == 0) statusLabel.text = "这类骨链没有可用的末骨。";
                    FillInspector();
                }));
            }
        }
        ActionButton(simManual ? "收起手选" : "手选其他骨骼", () => { simManual = !simManual; simQuery = ""; simNewRoot = ""; FillInspector(); }, simManual);
        if (simManual)
        {
            var roots = stage.SecondaryRoots(actor.id, false);
            if (roots.Length == 0) { Note("源模型没有蒙皮骨骼。"); return; }
            Field("按骨名筛选", simQuery, v => { simQuery = v; FillInspector(); });
            if (!string.IsNullOrEmpty(simQuery)) roots = Array.FindAll(roots, x => ChainLeaf(x).IndexOf(simQuery, StringComparison.OrdinalIgnoreCase) >= 0);
            if (roots.Length == 0) { Note("没有匹配项。"); return; }
            if (Array.IndexOf(roots, simNewRoot) < 0) simNewRoot = roots[0];
            Choice("首骨（" + roots.Length + " 项）", simNewRoot, new List<string>(roots), ChainLeaf, s => { simNewRoot = s; simNewTip = ""; FillInspector(); });
            var tips = stage.SecondaryTips(actor.id, simNewRoot);
            if (tips.Length == 0) { Note("所选骨没有蒙皮后代，换一个首骨。"); return; }
            if (Array.IndexOf(tips, simNewTip) < 0) { string preferred = stage.SuggestedTip(actor.id, simNewRoot); simNewTip = Array.IndexOf(tips, preferred) >= 0 ? preferred : tips[0]; }
            Choice("末骨", simNewTip, new List<string>(tips), ChainLeaf, s => { simNewTip = s; FillInspector(); });
            ActionButton("添加这条", () =>
            {
                app.Edit("添加模拟", () =>
                {
                    if (actor.secondary == null) actor.secondary = new List<SecondaryChain>();
                    var added = new SecondaryChain { id = DirectorProject.Id(), root = simNewRoot, tip = simNewTip };
                    actor.secondary.Add(added); selectedChainId = added.id;
                });
                FillInspector();
            }, true);
        }
    }

    // 材质预览：显示材质本身的主贴图，比只看名字直观。
    private void MaterialPreview(string slot)
    {
        var tex = app.Stage?.PortraitPreview(acting, slot);
        if (tex == null) return;
        var sw = new VisualElement { pickingMode = PickingMode.Ignore };
        sw.style.height = 56;
        sw.style.marginTop = 4; sw.style.marginBottom = 4;
        sw.style.backgroundImage = new StyleBackground(Background.FromTexture2D(tex));
        sw.style.backgroundSize = new BackgroundSize(BackgroundSizeType.Contain);
        sw.style.backgroundRepeat = new BackgroundRepeat(Repeat.NoRepeat, Repeat.NoRepeat);
        sw.style.backgroundPositionX = new BackgroundPosition(BackgroundPositionKeyword.Center);
        sw.style.backgroundPositionY = new BackgroundPosition(BackgroundPositionKeyword.Center);
        inspector.Add(sw);
    }

    // 特写材质：头发／布料高光 + 皮肤（通透感与眼部光学）。两个分区各自收起，材质按类型过滤并自动选中。
    private bool hairClothOpen, skinOpen;
    // 材质名去掉前缀和编号后缀，让下拉更好认（如 "Einar metal_rust2.002" → "metal_rust2"）。
    private static string MaterialLabel(string slot)
    {
        if (string.IsNullOrEmpty(slot)) return "未选";
        string s = slot;
        int dot = s.LastIndexOf('.');
        if (dot > 0 && s.Length - dot <= 4) s = s.Substring(0, dot);
        int space = s.IndexOf(' ');
        if (space >= 0 && space < s.Length - 1) s = s.Substring(space + 1);
        return s;
    }
    private static bool IsHairOrCloth(string slot)
    {
        string s = (slot ?? "").ToLowerInvariant();
        return s.Contains("hair") || s.Contains("cloth") || s.Contains("fabric") || s.Contains("skirt") || s.Contains("ribbon") ||
            s.Contains("cape") || s.Contains("tail") || s.Contains("sash") || s.Contains("tassel") || s.Contains("dress") ||
            s.Contains("shirt") || s.Contains("coat") || s.Contains("scarf") || s.Contains("tie") || s.Contains("belt");
    }
    private static bool IsSkin(string slot)
    {
        string s = (slot ?? "").ToLowerInvariant();
        return s.Contains("skin") || s.Contains("face") || s.Contains("body");
    }
    private void FillPortraitSection(CastActor actor)
    {
        var stage = app.Stage;
        if (stage == null) return;
        var s = actor.portrait ?? new ActorPortraitSettings();

        // —— 头发／布料 ——
        var fibers = stage.FiberSlots(actor.id);
        if (fibers.Length > 0)
        {
            ActionButton(hairClothOpen ? "收起 头发／布料" : "头发／布料", () => { hairClothOpen = !hairClothOpen; SyncFaceCloseUp(); if (hairClothOpen) RetracePortrait(); FillInspector(); }, hairClothOpen);
            if (hairClothOpen)
            {
                Note("让头发、丝绸这类有方向性的高光更明显。");
                var list = new List<string>();
                foreach (var f in fibers) if (IsHairOrCloth(f)) list.Add(f);
                if (list.Count == 0) foreach (var f in fibers) list.Add(f);   // 认不出就全列
                if (list.IndexOf(fiberSlot) < 0) fiberSlot = list[0];
                Choice("哪个材质", fiberSlot, list, MaterialLabel, x => { fiberSlot = x; FillInspector(); });
                MaterialPreview(fiberSlot);
                var edit = s.fibers?.Find(item => item.slot == fiberSlot);
                var source = stage.SourceFiber(actor.id, fiberSlot);
                float strength = edit == null ? source.x : edit.strength, degrees = edit == null ? source.y * Mathf.Rad2Deg : edit.degrees;
                NumberField("高光强度 0–1", strength, v => app.Edit("改高光强度", () =>
                {
                    if (s.fibers == null) s.fibers = new List<ActorFiber>();
                    var next = s.fibers.Find(item => item.slot == fiberSlot);
                    if (next == null) { next = new ActorFiber { slot = fiberSlot }; s.fibers.Add(next); }
                    next.strength = v; actor.portrait = s;
                }), 0f, 1f);
                NumberField("高光方向 °", degrees, v => app.Edit("改高光方向", () =>
                {
                    if (s.fibers == null) s.fibers = new List<ActorFiber>();
                    var next = s.fibers.Find(item => item.slot == fiberSlot);
                    if (next == null) { next = new ActorFiber { slot = fiberSlot }; s.fibers.Add(next); }
                    next.degrees = v; actor.portrait = s;
                }), -360f, 360f);
                if (edit != null) ActionButton("恢复默认高光", () => { app.Edit("恢复高光", () => s.fibers.Remove(edit)); FillInspector(); });
            }
        }

        // —— 皮肤 ——
        var slots = stage.PortraitSlots(actor.id);
        if (slots.Length > 0 || stage.HasEyeOptics(actor.id))
        {
            ActionButton(skinOpen ? "收起 皮肤" : "皮肤", () => { skinOpen = !skinOpen; SyncFaceCloseUp(); if (skinOpen) RetracePortrait(); FillInspector(); }, skinOpen);
            if (skinOpen)
            {
                Note("皮肤通透感：让皮肤有透光感、不再像塑料。只在路径追踪校样时可见。");
                if (stage.HasEyeOptics(actor.id))
                {
                    ActionButton(s.eyeSurface ? "眼表反光与虹膜深度：开" : "眼表反光与虹膜深度：关", () => { app.Edit("切换眼部光学层", () => { s.eyeSurface = !s.eyeSurface; actor.portrait = s; }); FillInspector(); }, s.eyeSurface);
                    NumberField("虹膜深度 mm", s.irisDepthMm, v => app.Edit("改虹膜深度", () => { s.irisDepthMm = v; actor.portrait = s; }), 0f, 2.5f);
                    NumberField("眼表粗糙度", s.corneaRoughness, v => app.Edit("改眼表粗糙度", () => { s.corneaRoughness = v; actor.portrait = s; }), .06f, .5f);
                    NumberField("皮肤细节强度 0–2", s.skinRelief, v => app.Edit("改皮肤微法线", () => { s.skinRelief = v; actor.portrait = s; }), 0f, 2f);
                }
                if (slots.Length > 0)
                {
                    var list = new List<string>();
                    foreach (var x in slots) if (IsSkin(x)) list.Add(x);
                    if (list.Count == 0) foreach (var x in slots) list.Add(x);
                    if (list.IndexOf(skinSlot) < 0) skinSlot = list[0];
                    Choice("哪个材质是皮肤", skinSlot, list, MaterialLabel, x => { skinSlot = x; FillInspector(); });
                    MaterialPreview(skinSlot);
                    bool marked = s.skinSlots != null && s.skinSlots.Contains(skinSlot);
                    ActionButton(marked ? "已标记为皮肤" : "标记为皮肤", () =>
                    {
                        app.Edit("更改皮肤材质槽", () =>
                        {
                            if (s.skinSlots == null) s.skinSlots = new List<string>();
                            if (marked) s.skinSlots.Remove(skinSlot); else s.skinSlots.Add(skinSlot);
                            actor.portrait = s;
                        });
                        FillInspector();
                    }, marked);
                }
                ActionButton(s.skinDiffusion ? "通透感已开启" : "开启通透感", () => { app.Edit("切换皮肤扩散", () => { s.skinDiffusion = !s.skinDiffusion; actor.portrait = s; }); FillInspector(); }, s.skinDiffusion);
                if (s.skinDiffusion)
                {
                    NumberField("通透程度 0–1", s.diffusionWeight, v => app.Edit("改扩散比例", () => { s.diffusionWeight = v; actor.portrait = s; }), 0f, 1f);
                    VectorFields("透光距离 mm", s.diffusionMm, v => app.Edit("改散射距离", () => { s.diffusionMm = v; actor.portrait = s; }), .05f, 12f);
                }
            }
        }
    }

    // 接触：手部接触（扶住道具或另一位演员）+ 道具交接。
    private string contactMode = "手部接触";
    private string selectedContactId = "", selectedTransferId = "";
    private static readonly string[] HandSides = { "Left", "Right" };
    private static string HandTitle(string h) => h == "Left" ? "左手" : "右手";
    private string ActorNameOf(string id) => app.Project.actors.Find(a => a.id == id)?.name ?? id;
    private string PropNameOf(string id) => app.Project.props.Find(p => p.id == id)?.name ?? id;
    private int LastFrame => Mathf.Max(0, app.Project.duration - 1);

    private void FillContactInspector(CastActor actor)
    {
        var p = app.Project;
        int last = LastFrame;
        Section("接触 · 第 " + app.Frame + " 帧");
        var tabs = Box(inspector, "row");
        tabs.Add(Button("手部接触", contactMode == "手部接触", () => { contactMode = "手部接触"; FillInspector(); }));
        tabs.Add(Button("道具交接", contactMode == "道具交接", () => { contactMode = "道具交接"; FillInspector(); }));
        if (contactMode == "道具交接") { FillTransferInspector(actor, last); return; }

        var targets = new List<StageProp>();
        foreach (var prop in p.props) { foreach (var s in PropSockets.For(prop)) if (!s.join) { targets.Add(prop); break; } }
        var others = new List<CastActor>();
        foreach (var a in p.actors) if (a.id != actor.id) others.Add(a);

        ActionButton("＋ 在当前帧扶住目标", () =>
        {
            if (targets.Count == 0 && others.Count == 0) { statusLabel.text = "先给道具加接点，或加入第二位演员。"; return; }
            var key = new HandContactKey { id = DirectorProject.Id(), actor = actor.id, fadeIn = Mathf.Min(5, app.Frame) };
            key.start = app.Frame - key.fadeIn; key.hold = Mathf.Min(18, last - app.Frame + 1); key.fadeOut = Mathf.Min(5, last - key.start - key.hold + 1);
            key.actorTarget = targets.Count == 0;
            if (key.actorTarget) key.target = others[0].id;
            else { key.target = targets[0].id; foreach (var s in PropSockets.For(targets[0])) if (!s.join) { key.socket = s.id; break; } }
            app.Edit("添加手部接触", () => { if (p.contacts == null) p.contacts = new List<HandContactKey>(); p.contacts.Add(key); });
            selectedContactId = key.id; FillInspector(); FillTimeline();
        }, true);

        if (p.contacts != null)
            foreach (var q in p.contacts)
            {
                if (q.actor != actor.id) continue;
                ActionButton(q.start + " f · " + HandTitle(q.hand) + " → " + (q.actorTarget ? ActorNameOf(q.target) : PropNameOf(q.target)),
                    () => { selectedContactId = q.id; app.Seek(Mathf.Min(last, q.start + q.fadeIn)); FillInspector(); }, selectedContactId == q.id);
            }
        var v1 = p.contacts?.Find(x => x.id == selectedContactId && x.actor == actor.id);
        if (v1 == null) return;
        Choice("接触手", v1.hand, new List<string>(HandSides), HandTitle, h => { app.Edit("切换接触手", () => v1.hand = h); FillInspector(); });
        if (others.Count > 0 && targets.Count > 0)
            ActionButton(v1.actorTarget ? "目标类型 · 演员的手" : "目标类型 · 道具接点", () =>
            {
                app.Edit("切换接触目标类型", () =>
                {
                    v1.actorTarget = !v1.actorTarget;
                    v1.target = v1.actorTarget ? others[0].id : targets[0].id;
                    if (!v1.actorTarget) foreach (var s in PropSockets.For(targets[0])) if (!s.join) { v1.socket = s.id; break; }
                });
                FillInspector();
            });
        if (v1.actorTarget)
        {
            var ids = new List<string>(); foreach (var a in others) ids.Add(a.id);
            Choice("目标演员", v1.target, ids, ActorNameOf, x => { app.Edit("修改目标演员", () => v1.target = x); FillInspector(); });
            Choice("目标手", v1.targetHand, new List<string>(HandSides), HandTitle, x => { app.Edit("修改目标手", () => v1.targetHand = x); FillInspector(); });
            ActionButton(v1.orientToSurface ? "掌面接触" : "仅对齐掌心点", () => { app.Edit("改接触方式", () => v1.orientToSurface = !v1.orientToSurface); FillInspector(); }, v1.orientToSurface);
        }
        else
        {
            var ids = new List<string>(); foreach (var t in targets) ids.Add(t.id);
            Choice("固定道具", v1.target, ids, PropNameOf, id =>
            {
                app.Edit("修改接触道具", () => { v1.target = id; var prop = p.props.Find(x => x.id == id); if (prop != null) foreach (var s in PropSockets.For(prop)) if (!s.join) { v1.socket = s.id; break; } });
                FillInspector();
            });
            var prop = p.props.Find(x => x.id == v1.target);
            if (prop != null)
            {
                var sockets = new List<PropSocket>(); foreach (var s in PropSockets.For(prop)) if (!s.join) sockets.Add(s);
                var sids = new List<string>(); foreach (var s in sockets) sids.Add(s.id);
                Choice("接点", v1.socket, sids, id => { foreach (var s in sockets) if (s.id == id) return s.label; return id; }, id => { app.Edit("修改道具接点", () => v1.socket = id); FillInspector(); });
            }
            ActionButton("掌心贴向表面", () => { app.Edit("修改手掌朝向", () => v1.orientToSurface = !v1.orientToSurface); FillInspector(); }, v1.orientToSurface);
        }
        NumberField("开始帧", v1.start, v => { app.Edit("改接触开始帧", () => v1.start = Mathf.Clamp(Mathf.RoundToInt(v), 0, last)); FillInspector(); }, 0f, last);
        NumberField("伸手权重 0–1", v1.weight, v => app.Edit("改伸手权重", () => v1.weight = v), 0f, 1f);
        NumberField("伸手帧", v1.fadeIn, v => { app.Edit("改伸手帧", () => v1.fadeIn = Mathf.Clamp(Mathf.RoundToInt(v), 0, last)); FillInspector(); }, 0f, last);
        NumberField("保持帧", v1.hold, v => { app.Edit("改保持帧", () => v1.hold = Mathf.Clamp(Mathf.RoundToInt(v), 1, last + 1)); FillInspector(); }, 1f, last + 1);
        NumberField("收手帧", v1.fadeOut, v => { app.Edit("改收手帧", () => v1.fadeOut = Mathf.Clamp(Mathf.RoundToInt(v), 0, last)); FillInspector(); }, 0f, last);
        ActionButton("删除此次接触", () => { app.Edit("删除手部接触", () => p.contacts.Remove(v1)); selectedContactId = ""; FillInspector(); FillTimeline(); });
    }

    private void FillTransferInspector(CastActor actor, int last)
    {
        var p = app.Project;
        var others = new List<CastActor>();
        foreach (var a in p.actors) if (a.id != actor.id) others.Add(a);
        ActionButton("＋ 从当前帧开始递物", () =>
        {
            if (p.props.Count == 0 || others.Count == 0) { statusLabel.text = "需要至少一件道具和另一位演员。"; return; }
            var cue = new PropHandoff { id = DirectorProject.Id(), giver = actor.id, receiver = others[0].id, prop = p.props[0].id, frame = app.Frame, carryStart = Mathf.Max(0, app.Frame - 8) };
            app.Edit("添加道具交接", () => { if (p.handoffs == null) p.handoffs = new List<PropHandoff>(); p.handoffs.Add(cue); });
            selectedTransferId = cue.id; FillInspector(); FillTimeline();
        }, true);
        if (p.handoffs != null)
            foreach (var q in p.handoffs)
            {
                if (q.giver != actor.id) continue;
                ActionButton(q.frame + " f · " + PropNameOf(q.prop) + " → " + ActorNameOf(q.receiver), () => { selectedTransferId = q.id; app.Seek(q.frame); FillInspector(); }, selectedTransferId == q.id);
            }
        var t = p.handoffs?.Find(x => x.id == selectedTransferId && x.giver == actor.id);
        if (t == null) return;
        var propIds = new List<string>(); foreach (var x in p.props) propIds.Add(x.id);
        var actorIds = new List<string>(); foreach (var x in others) actorIds.Add(x.id);
        Choice("交接的道具", t.prop, propIds, PropNameOf, x => { app.Edit("切换交接道具", () => t.prop = x); FillInspector(); });
        Choice("给出手", t.giverHand, new List<string>(HandSides), HandTitle, x => { app.Edit("修改给出手", () => t.giverHand = x); FillInspector(); });
        Choice("接收演员", t.receiver, actorIds, ActorNameOf, x => { app.Edit("修改接收演员", () => t.receiver = x); FillInspector(); });
        Choice("接收手", t.receiverHand, new List<string>(HandSides), HandTitle, x => { app.Edit("修改接收手", () => t.receiverHand = x); FillInspector(); });
        ActionButton("允许接收者补步", () => { app.Edit("更改交接步法", () => t.stepToReach = !t.stepToReach); FillInspector(); }, t.stepToReach);
        ActionButton("这次让交接落空", () => { app.Edit("更改交接结果", () => t.missOnPurpose = !t.missOnPurpose); FillInspector(); }, t.missOnPurpose);
        NumberField("身体参与权重 0–1", t.bodyWeight, v => app.Edit("改身体参与权重", () => t.bodyWeight = v), 0f, 1f);
        NumberField("开始持有帧", t.carryStart, v => { app.Edit("改开始持有帧", () => t.carryStart = Mathf.Clamp(Mathf.RoundToInt(v), 0, last)); FillInspector(); }, 0f, last);
        NumberField("交接帧", t.frame, v => { app.Edit("改交接帧", () => t.frame = Mathf.Clamp(Mathf.RoundToInt(v), t.carryStart, last)); FillInspector(); }, 0f, last);
        NumberField("结束帧（-1 到片尾）", t.carryEnd, v => { app.Edit("改结束帧", () => { int e = Mathf.RoundToInt(v); t.carryEnd = e < 0 ? -1 : Mathf.Max(e, t.frame + 1); }); FillInspector(); }, -1f, last + 1);
        NumberField("提前伸手帧", t.approach, v => { app.Edit("改提前伸手帧", () => t.approach = Mathf.Clamp(Mathf.RoundToInt(v), 0, last)); FillInspector(); }, 0f, last);
        NumberField("收回帧", t.release, v => { app.Edit("改收回帧", () => t.release = Mathf.Clamp(Mathf.RoundToInt(v), 0, last)); FillInspector(); }, 0f, last);
        NumberField("容差 cm", t.tolerance * 100f, v => app.Edit("改交接容差", () => t.tolerance = Mathf.Clamp(v, .1f, 10f) * .01f), .1f, 10f);
        VectorFields("道具局部握点（米）", t.gripLocal, v => app.Edit("改握点", () => t.gripLocal = v));
        ActionButton("接收人使用独立握点", () => { app.Edit("切换接收握点", () => t.separateGrips = !t.separateGrips); FillInspector(); }, t.separateGrips);
        if (t.separateGrips) VectorFields("接收握点（道具局部米）", t.receiverGripLocal, v => app.Edit("改接收握点", () => t.receiverGripLocal = v));
        ActionButton("删除此次交接", () => { app.Edit("删除道具交接", () => p.handoffs.Remove(t)); selectedTransferId = ""; FillInspector(); FillTimeline(); });
    }

    // 环境交互：全局风（方向 / 强度 / 阵风）。以后可在此加重力、湿度、雨水等。
    private void FillEnvironmentInspector()
    {
        var env = app.Project.environment ?? (app.Project.environment = new EnvironmentSettings());
        Section("风");
        Note("全局风会吹动所有头发、衣摆、饰带。每条骨链的「受风程度」在 演员 › 模拟 › 高级设置 里调。");
        float yaw = Mathf.Atan2(env.windDirection.x, env.windDirection.z) * Mathf.Rad2Deg;
        NumberField("风向 °（0 朝 +Z，90 朝 +X）", yaw, v =>
        {
            app.Edit("改风向", () => { float r = v * Mathf.Deg2Rad; env.windDirection = new Vector3(Mathf.Sin(r), 0f, Mathf.Cos(r)); });
            FillInspector();
        }, -180f, 180f);
        NumberField("风力（米/秒²）", env.windStrength, v => { app.Edit("改风力", () => env.windStrength = v); FillInspector(); }, 0f, 30f);
        NumberField("阵风起伏 0–1", env.windGust, v => { app.Edit("改阵风", () => env.windGust = v); FillInspector(); }, 0f, 1f);
        Section("预设");
        var row = Box(inspector, "row");
        row.Add(Button("无风", false, () => { app.Edit("设无风", () => { env.windStrength = 0f; env.windGust = 0f; }); FillInspector(); }));
        row.Add(Button("微风", false, () => { app.Edit("设微风", () => { env.windStrength = 3f; env.windGust = .3f; }); FillInspector(); }));
        row.Add(Button("大风", false, () => { app.Edit("设大风", () => { env.windStrength = 12f; env.windGust = .6f; }); FillInspector(); }));
    }

    // 动作片段对应的 BvhClip：外部 BVH 动作走 MotionBvhMedia，招式走 FightLibrary。都不是就返回 null。
    BvhClip DenoiseClip(string clip)
    {
        if (string.IsNullOrEmpty(clip)) return null;
        if (MotionBvhMedia.IsReference(clip)) return MotionBvhMedia.Get(clip);
        if (FightLibrary.Find(clip) != null) return FightLibrary.Clip(clip);
        return null;
    }

    private void FillActorInspector()
    {
        var actor = Acting();
        if (actor == null) { Note("在左侧点击加入一名演员。"); return; }

        int frame = app.Frame;

        // 若刚点选了时间线上的某段动作片段，顶部弹出精简 3 项设置卡（与角色走位互不干扰）
        if (selectedActionActorId == actor.id && actor.actions != null &&
            selectedActionCueIndex >= 0 && selectedActionCueIndex < actor.actions.Count)
        {
            var act = actor.actions[selectedActionCueIndex];
            var head = Box(inspector, "insp-head");
            head.Add(Icon("karate"));
            var title = new Label("动作 · " + act.clip); title.AddToClassList("insp-title"); head.Add(title);
            var close = Tool(head, "x", "关闭", () => { selectedActionCueIndex = -1; FillInspector(); });
            close.style.marginLeft = StyleKeyword.Auto;

            var regionChoices = new List<string> { "FullBody", "UpperBody", "Legs", "LeftArm", "RightArm", "Head" };
            string RegionLabel(string r) => r == "FullBody" ? "全身" :
                r == "UpperBody" ? "仅上身" : r == "Legs" ? "仅双腿" :
                r == "LeftArm" ? "仅左臂" : r == "RightArm" ? "仅右臂" : "仅头颈";
            Choice("影响部位", act.Region.ToString(), regionChoices, RegionLabel, rName => app.Edit("改动作影响部位", () =>
            {
                var r = (ActionRegion)Enum.Parse(typeof(ActionRegion), rName);
                act.region = r;
                act.upperBody = r == ActionRegion.UpperBody;
                act.layerWeight = act.Weight;
            }));
            NumberField("影响强度 %", Mathf.Round(act.Weight * 100f), v => app.Edit("改动作强度", () =>
            {
                if (act.region == ActionRegion.Legacy) act.region = act.Region;
                act.layerWeight = Mathf.Clamp01(v / 100f);
            }), 0f, 100f);
            NumberField("过渡帧数", act.blend, v => app.Edit("改动作过渡帧", () => act.blend = Mathf.Clamp(Mathf.RoundToInt(v), 0, 60)), 0f, 60f);

            // 去抖：外部 BVH 动作与招式都是 BVH，都可滤波；内置模型的 AnimationClip 没有四元数轨道，不行。
            var denoiseClip = DenoiseClip(act.clip);
            if (denoiseClip != null)
            {
                var entry = app.Project.clipDenoise?.Find(c => c.clip == act.clip);
                float strength = entry?.strength ?? 0f;
                Section("去抖");
                Note("零相位 Butterworth，只在四元数域滤波，不动根位移（避免脚底打滑）。越高越平滑。");
                NumberField("去抖强度 0–10", strength, v => app.Edit("改动作去抖", () =>
                {
                    float s = Mathf.Clamp(v, 0f, 10f);
                    if (entry == null)
                    {
                        entry = new ClipDenoise { clip = act.clip };
                        if (app.Project.clipDenoise == null) app.Project.clipDenoise = new List<ClipDenoise>();
                        app.Project.clipDenoise.Add(entry);
                    }
                    entry.strength = s;
                    denoiseClip.Denoise(s);
                }), 0f, 10f);
                ActionButton("量一下去抖效果", () =>
                {
                    double sr = denoiseClip.SampleRate;
                    double accBefore = 0, accAfter = 0, peakBefore = 0, peakAfter = 0;
                    float maxDev = 0f;
                    int joints = denoiseClip.Names.Length;
                    for (int j = 0; j < joints; j++)
                    {
                        var before = denoiseClip.Track(j, false);
                        var after = denoiseClip.Track(j, true);
                        MotionSignal.AngularKinematics(before, sr, out var sb, out var ab);
                        MotionSignal.AngularKinematics(after, sr, out var sa, out var aa);
                        accBefore += MotionSignal.MeanAbs(ab); accAfter += MotionSignal.MeanAbs(aa);
                        peakBefore = Math.Max(peakBefore, MotionSignal.Peak(sb));
                        peakAfter = Math.Max(peakAfter, MotionSignal.Peak(sa));
                        maxDev = Math.Max(maxDev, MotionSignal.MaxDeviation(before, after));
                    }
                    accBefore /= joints; accAfter /= joints;
                    double denoised = accBefore > 0 ? 100 * (1 - accAfter / accBefore) : 0;
                    double retained = peakBefore > 0 ? 100 * peakAfter / peakBefore : 100;
                    statusLabel.text = string.Format("去抖 {0:0.#}%　峰值保留 {1:0.#}%　最大偏离 {2:0.#}°", denoised, retained, maxDev)
                        + (retained < 90 ? "　峰值保留低于 90%，动作偏软" : "");
                });
            }
            return;
        }

        // 外观 / 行走 / 台词：底线页签，不用系统按钮的厚边框。
        var tabs = Box(inspector, "insp-tabs");
        void SubTab(string id, string icon, string label)
        {
            var b = new VisualElement();
            b.AddToClassList("insp-tab");
            if (actorSubTab == id) b.AddToClassList("on");
            b.Add(Icon(icon));
            b.Add(Text(label));
            b.RegisterCallback<ClickEvent>(_ => { actorSubTab = id; FillInspector(); });
            tabs.Add(b);
        }
        SubTab("look", "user", "外观");
        SubTab("walk", "walk", "行走");
        SubTab("pose", "wind", "模拟");
        SubTab("face", "mood-smile", "表情");
        SubTab("contact", "karate", "接触");
        SubTab("speech", "microphone", "台词");

        if (actorSubTab == "look")
        {
            Field("名字", actor.name, value => app.Edit("改演员名字", () => actor.name = value));

            var castChoices = new List<string>();
            var castNames = new Dictionary<string, string>();
            string currentModel = actor.asset;
            foreach (var preset in FilmCastPreset.Installed())
            {
                castChoices.Add(preset.name);
                castNames[preset.name] = preset.name;
                if (preset.Asset == actor.asset) currentModel = preset.name;
            }
            foreach (string asset in app.Stage.ActorAssets())
            {
                if (castChoices.Contains(asset)) continue;
                castChoices.Add(asset);
                castNames[asset] = asset == "Shino" ? "志乃 · 日系" : asset == "Sakurada" ? "樱田 · 日系" : asset;
            }
            if (!castChoices.Contains(currentModel))
            {
                castChoices.Add(currentModel);
                castNames[currentModel] = "导入模型";
            }
            Choice("更换模型", currentModel, castChoices, value => castNames[value], value => app.ReplaceActorModel(actor, value));
            ActionButton("导入模型 (VRM / GLB / FBX)", () => app.PickCast(_ => { }, actor));

            NumberField("体型缩放", actor.Scale, value => app.Edit("缩放角色", () => actor.scale = Mathf.Clamp(value, 0.25f, 3f)), 0.25f, 3f);

            Section("武器与挂件");
            var gearRow = Box(inspector, "row");
            foreach (var item in GearLibrary.All)
                gearRow.Add(Button(item.name, actor.gear.Contains(item.id), () => app.FightToggleGear(actor, item.id)));
            if (actor.gear.Count > 0)
                ActionButton("装备只受场景光", () => app.Edit("切换装备自发光", () =>
                    actor.muteGearEmission = !actor.muteGearEmission), actor.muteGearEmission);
            FillPortraitSection(actor);
        }
        else if (actorSubTab == "walk")
        {
            StagePlayback.Route(actor, frame, out var position, out var yaw);
            Section("当前位置 · 第 " + frame + " 帧");
            VectorFields("位置 / 米", position, value =>
            {
                StagePlayback.Route(actor, frame, out _, out float facing);
                app.WriteRouteKey(actor, frame, value, facing);
            });
            NumberField("朝向 / 度", yaw, value =>
            {
                StagePlayback.Route(actor, frame, out var at, out _);
                app.WriteRouteKey(actor, frame, at, value);
            });

            Section("智能行走");
            FillWalkDirection(actor);

            if (actor.path != null && actor.path.Count > 0)
            {
                Section("行走关键帧");
                var routeRow = Box(inspector, "row");
                foreach (var key in actor.path)
                {
                    int kf = key.frame;
                    string mark = key.smartWalk ? "·起" : key.smartEnd ? "·终" : "";
                    routeRow.Add(Button(kf + "f" + mark, kf == frame, () => app.Seek(kf)));
                }
                // 当前帧的路点：可标记为智能行走的起点 / 终点。
                var here = actor.path.Find(k => k.frame == frame);
                if (here != null)
                {
                    ActionButton("设为智能行走起点" + (here.smartWalk ? "（已设）" : ""), () =>
                    {
                        app.Edit("标记智能行走起点", () => { here.smartWalk = !here.smartWalk; if (here.smartWalk) here.smartEnd = false; });
                        FillInspector(); FillTimeline();
                    }, here.smartWalk);
                    ActionButton("设为智能行走终点" + (here.smartEnd ? "（已设）" : ""), () =>
                    {
                        app.Edit("标记智能行走终点", () => { here.smartEnd = !here.smartEnd; if (here.smartEnd) here.smartWalk = false; });
                        FillInspector(); FillTimeline();
                    }, here.smartEnd);
                }
            }
            FillSmartWalk(actor);
        }
        else if (actorSubTab == "pose")
        {
            FillPoseInspector(actor);
        }
        else if (actorSubTab == "face")
        {
            FillFaceInspector(actor);
        }
        else if (actorSubTab == "contact")
        {
            FillContactInspector(actor);
        }
        else
        {
            Section("角色台词与口型");
            var dialogue = app.Project.dialogue;
            var cue = dialogue.Find(item => item.id == selectedSpeech && item.actor == actor.id)
                ?? dialogue.FindLast(item => item.actor == actor.id && frame >= item.start && (long)frame < (long)item.start + item.length);
            if (cue == null)
            {
                var draft = new TextField { name = "dialogue-draft" };
                draft.AddToClassList("field-input");
                inspector.Add(draft);
                ActionButton("从第 " + frame + " 帧添加台词", () => selectedSpeech = app.FightSpeak(actor.id, frame, app.Project.fps * 2, draft.value)?.id);
            }
            else
            {
                Field("台词", cue.text, value => app.Edit("改台词", () => cue.text = value));
                Note(cue.start + " 帧起 · 时长 " + cue.length + " 帧" + (cue.lips == null ? "" : " · 已有口型"));
                ActionButton("导入配音 WAV", () => app.AttachAudio(cue));
                if (!string.IsNullOrEmpty(cue.audio)) ActionButton("从录音生成口型", () => app.GenerateLips(cue));
                ActionButton("移除此段台词", () =>
                {
                    app.Edit("移除对白", () => dialogue.Remove(cue));
                    selectedSpeech = null;
                });
            }
        }
    }

    private void RecordCameraKeyAtCurrentFrame()
    {
        var project = app.Project;
        var cam = app.Stage.FilmCamera;
        if (cam == null) return;
        var pending = app.Stage.HasPendingCamera ? app.Stage.PendingCamera : null;
        int frame = app.Frame;
        app.Edit("记录第 " + frame + " 帧机位", () =>
        {
            var targetShot = project.ShotAt(frame);
            if (targetShot == null || targetShot.auto == "fight")
            {
                if (targetShot != null) targetShot.auto = "";
                else
                {
                    targetShot = new FilmShot { id = DirectorProject.Id(), name = "机位 " + (project.shots.Count + 1), start = 0 };
                    project.shots.Add(targetShot);
                }
            }
            // 落键前先取这一帧的真实机位：有漫游取景就用临时机位，否则按现有键插值。
            // 绝不用「位置 + 朝向 × 焦距」重算瞄准点——那会把瞄准点距离错当成对焦距离，键一多插值就跑偏。
            CameraKey source = pending;
            if (source == null) { source = new CameraKey(); StagePlayback.SampleCamera(targetShot, frame, source); }
            var existing = targetShot.keys.Find(k => k.frame == frame);
            if (existing == null)
            {
                existing = new CameraKey();
                targetShot.keys.Add(existing);
                targetShot.keys.Sort((a, b) => a.frame.CompareTo(b.frame));
            }
            existing.frame = frame;
            existing.position = source.position;
            existing.aim = source.aim;
            existing.focal = source.focal;
            existing.focus = source.focus;
            existing.aperture = source.aperture;
            existing.roll = source.roll;
            existing.targetOffset = source.targetOffset;
            existing.ease = source.ease;
        });
        statusLabel.text = "已记录第 " + frame + " 帧机位关键帧";
    }

    private void ApplyCameraPreset(string preset)
    {
        if (directorViewMode != "film") SetDirectorViewMode("film");
        var project = app.Project;
        var actor = Acting();
        Vector3 center = new Vector3(0f, 1.0f, 0f);
        Vector3 forward = Vector3.forward;
        float height = 1.65f;
        if (actor != null && app.Stage.GetActorBounds(actor.id, out var b))
        {
            center = b.center;
            height = Mathf.Max(0.8f, b.size.y);
            StagePlayback.Route(actor, app.Frame, out _, out float ayaw);
            forward = Quaternion.Euler(0f, ayaw, 0f) * Vector3.forward;
        }
        Vector3 right = Vector3.Cross(Vector3.up, forward).normalized;
        Vector3 pos, aim = center;
        float focal = 36f, aperture = 5.6f;

        switch (preset)
        {
            case "mid":
                aim = center + Vector3.up * (height * 0.12f);
                pos = aim + (forward * 0.7f - right * 0.7f).normalized * (height * 1.65f) + Vector3.up * 0.12f;
                focal = 50f; aperture = 4.0f; break;
            case "close":
                aim = center + Vector3.up * (height * 0.34f);
                pos = aim + (forward * 0.85f - right * 0.35f).normalized * (height * 0.95f) + Vector3.up * 0.04f;
                focal = 72f; aperture = 2.8f; break;
            case "low":
                aim = center + Vector3.up * (height * 0.05f);
                pos = aim + (forward * 0.55f - right * 0.85f).normalized * (height * 2.1f) - Vector3.up * (height * 0.34f);
                focal = 32f; aperture = 4.0f; break;
            case "shoulder":
                aim = center + Vector3.up * (height * 0.20f);
                pos = aim - forward * (height * 1.35f) + right * (height * 0.48f) + Vector3.up * (height * 0.18f);
                focal = 52f; aperture = 3.2f; break;
            case "top":
                aim = center;
                pos = aim + Vector3.up * (height * 3.4f) - right * (height * 0.9f);
                focal = 35f; aperture = 8.0f; break;
            default: // wide
                aim = EstimateStageCenter();
                pos = aim + new Vector3(0f, 0.45f, -4.6f);
                focal = 36f; aperture = 8.0f; break;
        }

        app.Edit("切换机位预设", () =>
        {
            var shot = project.ShotAt(app.Frame);
            if (shot == null || shot.auto == "fight")
            {
                if (shot != null) shot.auto = "";
                else { shot = new FilmShot { id = DirectorProject.Id(), name = "镜头 " + (project.shots.Count + 1), start = 0 }; project.shots.Add(shot); }
            }
            var key = shot.keys.Find(k => k.frame == app.Frame);
            if (key == null)
            {
                key = new CameraKey { frame = app.Frame, ease = true };
                shot.keys.Add(key);
                shot.keys.Sort((a, b) => a.frame.CompareTo(b.frame));
            }
            key.position = pos;
            key.aim = aim;
            key.focal = focal;
            key.focus = Mathf.Max(0.4f, Vector3.Distance(pos, aim));
            key.aperture = aperture;
        });
        statusLabel.text = "已应用构图预设 · 第 " + app.Frame + " 帧";
    }

    private void FillCameraInspector()
    {
        var project = app.Project;
        Section("快捷构图");
        Row("按当前演员构图",
            Button("全景", false, () => ApplyCameraPreset("wide")),
            Button("中景", false, () => ApplyCameraPreset("mid")),
            Button("特写", false, () => ApplyCameraPreset("close")),
            Button("低机位", false, () => ApplyCameraPreset("low")));

        Section("机位关键帧");
        ActionButton("＋ 记录第 " + app.Frame + " 帧机位", RecordCameraKeyAtCurrentFrame);

        var shot = project.ShotAt(app.Frame);
        if (shot == null)
        {
            Note("直接用 Alt+左键/右键环绕、中键平移、滚轮推拉调整画面，或点上方预设一键构图。");
            return;
        }

        Field("镜头名称", shot.name, value => app.Edit("改镜头名称", () => shot.name = value));
        var followChoices = new List<string> { "" };
        foreach (var a in project.actors) followChoices.Add(a.id);
        Choice("跟随目标", shot.target ?? "", followChoices,
            id => string.IsNullOrEmpty(id) ? "固定瞄点" : ActorName(id),
            id => app.Edit("改镜头跟随目标", () => shot.target = id));

        if (shot.keys.Count > 0)
        {
            var camKeysRow = Box(inspector, "row");
            foreach (var ck in shot.keys)
            {
                int cf = ck.frame;
                camKeysRow.Add(Button(cf + "f", cf == app.Frame, () => app.Seek(cf)));
            }
        }

        var key = shot.keys.Find(k => k.frame == app.Frame);
        if (key == null)
        {
            Note("提示：Alt+左键/右键环绕 · 中键平移 · 滚轮推拉；点右上角透视图标可在3D画面直接拖拽摄影机。");
            return;
        }

        Section("参数 · 第 " + key.frame + " 帧");
        NumberField("焦距 / mm", key.focal, value => app.Edit("改焦距", () => key.focal = value), 12f, 200f);
        NumberField("光圈 f/", key.aperture, value => app.Edit("改光圈", () => key.aperture = value), 1.4f, 22f);
        NumberField("对焦距离 / m", key.focus, value => app.Edit("改对焦距离", () => key.focus = value), 0.2f, 100f);
        NumberField("画面滚转 / °", key.roll, value => app.Edit("改滚转", () => key.roll = value), -180f, 180f);
        VectorFields("机位坐标 / m", key.position, value => app.Edit("改机位坐标", () => key.position = value));
        VectorFields("瞄准点 / m", key.aim, value => app.Edit("改瞄准点", () => key.aim = value));
        ActionButton("缓入缓出过渡", () => app.Edit("切换缓入缓出", () => key.ease = !key.ease), key.ease);

        CameraKey next = null;
        foreach (var candidate in shot.keys)
            if (candidate.frame > key.frame && (next == null || candidate.frame < next.frame)) next = candidate;
        if (next != null)
        {
            ActionButton("到下一机位 · 贝塞尔曲线", () => app.Edit("切换贝塞尔运镜", () =>
            {
                if (!key.bezierMove && key.outHandle == Vector3.zero && next.inHandle == Vector3.zero)
                {
                    key.outHandle = (next.position - key.position) / 3f;
                    next.inHandle = -key.outHandle;
                }
                key.bezierMove = !key.bezierMove;
            }), key.bezierMove);
        }
        if (shot.keys.Count > 1)
        {
            ActionButton("删除此机位关键帧", () => app.Edit("删除机位关键帧", () => shot.keys.Remove(key)));
        }
    }

    string selectedLampId = "";

    private void FillStageInspector()
    {
        var project = app.Project;
        var stage = project.StageAt(app.Frame);
        string activeSet = project.props.Exists(x => x.id == DirectorApp.MotionCoursePropId) ? "MotionCourse" : stage.set;
        Section("片场环境");
        Row("时间", Button("白天", Mathf.Abs(stage.hour - 13f) < .2f, () => app.FightStage(activeSet, 13f, stage.rain)),
            Button("夜晚", stage.hour >= 19f, () => app.FightStage(activeSet, 21.5f, stage.rain)));
        Row("天气", Button("晴", stage.rain <= .05f, () => app.FightStage(activeSet, stage.hour, 0f)),
            Button("雨", stage.rain > .05f, () => app.FightStage(activeSet, stage.hour, .55f)));
        Note("灯光、DDGI 实时间接光、路径追踪与后处理已归类到左侧「灯光」独立页签。");
    }

    private void FillLightingInspector()
    {
        var project = app.Project;
        var stage = project.StageAt(app.Frame);

        Section("DDGI 全局间接光与路径追踪");
        ActionButton(stage.enableDDGI ? "DDGI 实时间接光：已开启" : "DDGI 实时间接光：已关闭",
            () => app.Edit("切换 DDGI 间接光", () => stage.enableDDGI = !stage.enableDDGI), stage.enableDDGI);
        if (stage.enableDDGI)
        {
            NumberField("DDGI 反弹强度", stage.ddgiIntensity <= 0f ? 1f : stage.ddgiIntensity,
                v => app.Edit("调整 DDGI 强度", () => stage.ddgiIntensity = Mathf.Clamp(v, 0.1f, 3f)), 0.1f, 3f);
        }
        Row("GPU 路径追踪",
            Button(app.Tracing ? "取消校样" : "路径追踪校样", app.Tracing, () =>
            {
                if (app.Tracing) app.CancelTrace();
                else { showTracePreview = true; app.TraceStill(); }
            }),
            Button("导出光追定稿", false, () => app.ExportTraced()));

        Section("片场灯光");
        if (project.lamps != null && project.lamps.Count > 0)
        {
            var cur = project.lamps.Find(l => l.id == selectedLampId) ?? project.lamps[0];
            selectedLampId = cur.id;
            Field("灯名", cur.name, v => app.Edit("改灯名", () => cur.name = v));
            ActionButton(cur.enabled ? "当前灯：开启" : "当前灯：关闭", () => app.Edit("开关片场灯", () => cur.enabled = !cur.enabled), cur.enabled);
            VectorFields("位置 / 米", cur.position, v => app.Edit("移动片场灯", () => cur.position = v));
            NumberField("光照强度", cur.intensity, v => app.Edit("调灯光强度", () => cur.intensity = Mathf.Max(0f, v)), 0f, 30f);
            NumberField("发光半径 / 米", cur.radius, v => app.Edit("调灯光半径", () => cur.radius = Mathf.Clamp(v, 0.05f, 5f)), 0.05f, 5f);
            Row("灯光颜色 (R/G/B)",
                NumberField("红", Mathf.Round(cur.color.r * 255f), v => app.Edit("调灯色", () => cur.color.r = Mathf.Clamp01(v / 255f)), 0f, 255f, false),
                NumberField("绿", Mathf.Round(cur.color.g * 255f), v => app.Edit("调灯色", () => cur.color.g = Mathf.Clamp01(v / 255f)), 0f, 255f, false),
                NumberField("蓝", Mathf.Round(cur.color.b * 255f), v => app.Edit("调灯色", () => cur.color.b = Mathf.Clamp01(v / 255f)), 0f, 255f, false));
            ActionButton("删除此灯", () => app.Edit("删除片场灯", () => { project.lamps.Remove(cur); selectedLampId = ""; }));
        }
        else
        {
            Note("在左侧点击「＋ 柔光灯」或「三点布光」添加片场灯。");
        }

        Section("后处理与画风");
        var look = project.LookAt(app.Frame);
        if (look != null)
        {
            ActionButton(look.filmic ? "电影色调映射 (Filmic)：开" : "电影色调映射 (Filmic)：关",
                () => app.Edit("切换电影色调", () => look.filmic = !look.filmic), look.filmic);
            NumberField("曝光 EV", look.exposureEV, value => app.Edit("调整曝光", () => look.exposureEV = value), -6f, 6f);
            NumberField("泛光 Bloom", look.bloom, value => app.Edit("调整泛光", () => look.bloom = value), 0f, 4f);
            NumberField("暗角 Vignette", look.vignette, value => app.Edit("调整暗角", () => look.vignette = value), 0f, 1f);
        }
        ActionButton("关闭程序战斗特效", () => app.Edit("切换程序战斗特效", () =>
            project.muteProceduralCombatEffects = !project.muteProceduralCombatEffects), project.muteProceduralCombatEffects);
    }

    private StudioLamp CreateStudioLamp(string name, Vector3 local, Color color, float brightness, float radius)
    {
        var actor = Acting();
        Vector3 origin = actor != null && app.Stage.GetActorBounds(actor.id, out var bounds) ? bounds.center : new Vector3(0f, 1f, 0f);
        var cam = app.Stage.FilmCamera;
        var forward = cam == null ? Vector3.forward : Vector3.ProjectOnPlane(cam.transform.forward, Vector3.up).normalized;
        if (forward.sqrMagnitude < 0.0001f) forward = Vector3.forward;
        var right = Vector3.Cross(Vector3.up, forward);
        return new StudioLamp
        {
            id = DirectorProject.Id(),
            name = name,
            position = origin + local.x * right + local.y * Vector3.up + local.z * forward,
            color = color,
            intensity = brightness,
            radius = radius
        };
    }

    private void UploadStoryboard() => app.PickBoard(id => { selectedBoard = id; SelectTab("camera"); });

    private void ReferenceImage(ConceptBoard board, string action, Action upload)
    {
        var button = new Button(upload) { text = board == null ? action : "＋ 更换参考图" };
        button.AddToClassList("reference-image");
        if (board != null)
        {
            try
            {
                string key = "board:" + board.image;
                if (!thumbs.TryGetValue(key, out var texture))
                {
                    texture = new Texture2D(2, 2, TextureFormat.RGBA32, false);
                    string file = LookReferences.Resolve(board.image, app.ProjectPath);
                    if (!texture.LoadImage(System.IO.File.ReadAllBytes(file), true))
                    {
                        Destroy(texture);
                        texture = null;
                    }
                    thumbs[key] = texture;
                }
                if (texture != null) button.style.backgroundImage = texture;
            }
            catch (System.IO.IOException)
            {
                Note("找不到原参考图，可以重新上传。");
            }
        }

        inspector.Add(button);
        Note("PNG · 不超过 32 MiB · 单边 1–8192 像素");
    }

    private void LayoutBoardCanvas(ConceptBoard board)
    {
        var canvas = new VisualElement();
        canvas.AddToClassList("reference-image");
        canvas.style.height = 118;
        canvas.style.position = Position.Relative;
        try
        {
            string key = "board:" + board.image;
            if (!thumbs.TryGetValue(key, out var texture))
            {
                texture = new Texture2D(2, 2, TextureFormat.RGBA32, false);
                string file = LookReferences.Resolve(board.image, app.ProjectPath);
                if (!texture.LoadImage(System.IO.File.ReadAllBytes(file), true))
                {
                    Destroy(texture);
                    texture = null;
                }
                thumbs[key] = texture;
            }
            if (texture != null) canvas.style.backgroundImage = texture;
        }
        catch (System.IO.IOException)
        {
            Note("找不到原 Layout 图，可以重新生成。");
        }

        foreach (var foot in board.feet)
        {
            var actor = app.FightActor(foot.actor);
            string label = Short(actor?.name ?? foot.actorName);
            var pin = new Label("⊕ " + label) { pickingMode = PickingMode.Ignore };
            pin.style.position = Position.Absolute;
            pin.style.left = Length.Percent(Mathf.Clamp(foot.uv.x * 100f - 6f, 1f, 84f));
            pin.style.top = Length.Percent(Mathf.Clamp(foot.uv.y * 100f - 8f, 2f, 84f));
            pin.style.fontSize = 11;
            pin.style.color = actor != null && actor == Acting() ? new Color(0.95f, 0.78f, 0.42f) : new Color(0.45f, 0.90f, 0.88f);
            pin.style.backgroundColor = new Color(0.06f, 0.08f, 0.10f, 0.82f);
            pin.style.paddingLeft = 3;
            pin.style.paddingRight = 3;
            pin.style.borderTopLeftRadius = 4;
            pin.style.borderTopRightRadius = 4;
            pin.style.borderBottomLeftRadius = 4;
            pin.style.borderBottomRightRadius = 4;
            canvas.Add(pin);

            if (foot.hasEnd && Vector2.Distance(foot.uv, foot.endUv) > 0.02f)
            {
                var endPin = new Label("➔ " + label + "(" + foot.endFrame + "f)") { pickingMode = PickingMode.Ignore };
                endPin.style.position = Position.Absolute;
                endPin.style.left = Length.Percent(Mathf.Clamp(foot.endUv.x * 100f - 6f, 1f, 78f));
                endPin.style.top = Length.Percent(Mathf.Clamp(foot.endUv.y * 100f - 8f, 2f, 84f));
                endPin.style.fontSize = 10;
                endPin.style.color = new Color(0.68f, 0.96f, 0.76f);
                endPin.style.backgroundColor = new Color(0.06f, 0.08f, 0.10f, 0.72f);
                endPin.style.paddingLeft = 2;
                endPin.style.paddingRight = 2;
                canvas.Add(endPin);
            }
        }

        canvas.RegisterCallback<PointerDownEvent>(evt =>
        {
            var who = Acting();
            if (who == null) return;
            var rect = canvas.worldBound;
            if (rect.width < 8f || rect.height < 8f) return;
            float u = Mathf.Clamp01((evt.position.x - rect.xMin) / rect.width);
            float v = Mathf.Clamp01((evt.position.y - rect.yMin) / rect.height);
            app.SetBoardFoot(board, who, new Vector2(u, v), layoutMarkEnd);
            evt.StopPropagation();
        });
        inspector.Add(canvas);
    }

    private void JointChoice(string label, string value, string[] joints, Action<string> commit)
        => Choice(label, value, new List<string>(joints), JointLabel, commit);

    private static string JointLabel(string name)
    {
        switch (name)
        {
            case "LeftHand": return "左手";
            case "RightHand": return "右手";
            case "LeftForearm": return "左前臂";
            case "RightForearm": return "右前臂";
            case "LeftUpperArm": return "左上臂";
            case "RightUpperArm": return "右上臂";
            case "LeftShoulder": return "左肩";
            case "RightShoulder": return "右肩";
            case "LeftThigh": return "左大腿";
            case "RightThigh": return "右大腿";
            case "LeftShin": return "左小腿";
            case "RightShin": return "右小腿";
            case "LeftFoot": return "左脚";
            case "RightFoot": return "右脚";
            case "Spine": return "脊柱";
            case "Chest": return "胸口";
            case "Neck": return "颈部";
            case "Head": return "头部";
            case "Pelvis": return "骨盆";
            default: return name;
        }
    }

    private void Choice(string label, string value, List<string> options, Func<string, string> format, Action<string> commit, string inputName = null)
    {
        if (options.Count == 0) return;
        var field = new PopupField<string>(options, options.Contains(value) ? value : options[0], format, format);
        if (inputName != null) field.name = inputName;
        var box = FieldBox(label);
        box.Add(field);
        field.RegisterValueChangedCallback(evt => commit(evt.newValue));
    }

    private void FrameField(string label, int value, Func<int, bool> commit, string inputName = null)
    {
        var box = ScrubNumber(label, value, v => { if (!commit(Mathf.RoundToInt(v))) seenKey = ""; }, 0, 86400, true);
        if (inputName != null) box.Q<TextField>().name = inputName;
    }

    private VisualElement NumberField(string label, float value, Action<float> commit, float min = -10000f,
        float max = 10000f, bool attach = true)
    {
        return ScrubNumber(label, value, commit, min, max, false, attach);
    }

    /// <summary>数值输入：仍可点击后键入；在数值上按住左右拖动按当前量级自适应步长实时增减。</summary>
    private VisualElement ScrubNumber(string label, float value, Action<float> commit, float min, float max,
        bool integral, bool attach = true)
    {
        var box = Box(attach ? inspector : null, "field");
        // 上方标签可拖动改值（参考 UE / Unity）：在标签上左右拖；数字处只用于点击编辑。
        var caption = new Label(label);
        caption.AddToClassList("field-label");
        box.Add(caption);
        var owner = app.Project;
        var display = new Label(FormatNum(value, integral));
        display.AddToClassList("field-input");
        box.Add(display);
        var input = new TextField { isDelayed = true };
        input.AddToClassList("field-input");
        input.style.display = DisplayStyle.None;
        box.Add(input);
        bool editing = false;
        void SetDisplay(float v)
        {
            v = Mathf.Clamp(v, min, max);
            if (integral) v = Mathf.Round(v);
            display.text = FormatNum(v, integral);
            if (owner == app.Project) commit(v);
        }
        void BeginEdit()
        {
            if (editing) return;
            editing = true;
            input.SetValueWithoutNotify(display.text);
            display.style.display = DisplayStyle.None;
            input.style.display = DisplayStyle.Flex;
            input.Focus();
        }
        // isDelayed：回车或失焦时才提交，evt.newValue 是最终值。
        // 不能在 KeyDown 里读 input.value —— 那时文本框还没提交，读到的是旧值，表现为「打了字存不进去」。
        input.RegisterValueChangedCallback(evt =>
        {
            if (!editing) return;
            editing = false;
            input.style.display = DisplayStyle.None;
            display.style.display = DisplayStyle.Flex;
            if (float.TryParse(evt.newValue, NumberStyles.Float, Num, out float parsed) && float.IsFinite(parsed)) SetDisplay(parsed);
            else seenKey = "";
        });
        // 没改内容就失焦：只换回显示，不提交。
        input.RegisterCallback<FocusOutEvent>(_ =>
        {
            if (!editing) return;
            editing = false;
            input.style.display = DisplayStyle.None;
            display.style.display = DisplayStyle.Flex;
        });
        // 标签上拖动：实时改值；悬停/拖动时标签变金色，给出「可拖」的反馈。
        Color hot = new Color(.98f, .72f, .27f);
        float? downX = null; float startValue = 0f; bool scrubbing = false;
        caption.RegisterCallback<PointerEnterEvent>(_ => caption.style.color = hot);
        caption.RegisterCallback<PointerLeaveEvent>(_ => { if (!scrubbing) caption.style.color = StyleKeyword.Null; });
        caption.RegisterCallback<PointerDownEvent>(evt =>
        {
            if (evt.button != 0) return;
            if (!float.TryParse(display.text, NumberStyles.Float, Num, out float cur)) cur = 0f;
            startValue = cur; downX = evt.localPosition.x; scrubbing = false;
            caption.CapturePointer(evt.pointerId);
        });
        caption.RegisterCallback<PointerMoveEvent>(evt =>
        {
            if (!downX.HasValue) return;
            float dx = evt.localPosition.x - downX.Value;
            if (!scrubbing) { if (Mathf.Abs(dx) < 4) return; scrubbing = true; caption.style.color = hot; }
            // 每像素改「当前量级的百分之一」：约 100 像素走完一个数量级，拖起来更细更可控。
            float step = integral ? 1f : Mathf.Max(.001f, Mathf.Pow(10f, Mathf.Floor(Mathf.Log10(Mathf.Max(1e-6f, Mathf.Abs(startValue)))) - 2f));
            SetDisplay(startValue + dx * step);
        });
        caption.RegisterCallback<PointerUpEvent>(evt =>
        {
            downX = null; scrubbing = false;
            if (caption.HasPointerCapture(evt.pointerId)) caption.ReleasePointer(evt.pointerId);
            caption.style.color = StyleKeyword.Null;
        });
        // 数字处：单击进入文本编辑。
        display.RegisterCallback<PointerUpEvent>(evt => { if (evt.button == 0) BeginEdit(); });
        return box;
    }

    private static string FormatNum(float v, bool integral) => integral ? v.ToString("0", Num) : v.ToString("0.###", Num);

    private void VectorFields(string label, Vector3 value, Action<Vector3> commit, float min = -10000f, float max = 10000f)
    {
        VisualElement Axis(string name, int index)
        {
            return NumberField(name, value[index], number =>
            {
                var changed = value;
                changed[index] = number;
                commit(changed);
            }, min, max, false);
        }

        Row(label, Axis("X", 0), Axis("Y", 1), Axis("Z", 2));
    }

    private void Section(string text)
    {
        var label = new Label(text) { pickingMode = PickingMode.Ignore };
        label.AddToClassList("insp-section");
        inspector.Add(label);
    }

    private void Note(string text)
    {
        var label = new Label(text) { pickingMode = PickingMode.Ignore };
        label.AddToClassList("result");
        label.style.whiteSpace = WhiteSpace.Normal;
        inspector.Add(label);
    }

    private void Row(string label, params VisualElement[] controls)
    {
        var group = FieldBox(label);
        var pair = Box(group, "field-pair");
        foreach (var control in controls) pair.Add(control);
    }

    private void ActionButton(string text, Action click, bool on = false) => inspector.Add(Button(text, on, click));

    private VisualElement Button(string text, bool on, Action click)
    {
        var button = new Button(click) { text = text };
        button.AddToClassList("chip");
        button.EnableInClassList("on", on);
        return button;
    }

    private VisualElement FieldBox(string label, bool attach = true)
    {
        var box = Box(attach ? inspector : null, "field");
        var caption = new Label(label) { pickingMode = PickingMode.Ignore };
        caption.AddToClassList("field-label");
        box.Add(caption);
        return box;
    }

    private VisualElement Field(string label, string value, Action<string> commit, bool attach = true)
    {
        var box = FieldBox(label, attach);
        var input = new TextField { isDelayed = true, value = value };
        input.AddToClassList("field-input");
        box.Add(input);
        var owner = app.Project;
        input.RegisterValueChangedCallback(evt =>
        {
            if (owner == app.Project) commit(evt.newValue);
        });
        return box;
    }
}
