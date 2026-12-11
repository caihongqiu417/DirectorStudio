using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using UnityEngine;

/// <summary>
/// 导演台的核心编辑动作入口。
/// 界面上的卡片点选、拖拽、属性框、四轨时间轴以及 AI 副导演全部调用此处的动作，
/// 每一步都写入统一的 JSON 快照撤销栈，保证 100% 可撤销与可重做。
/// </summary>
public sealed partial class DirectorApp
{
    public static readonly string[] FightElements = { "", "fire", "thunder", "frost", "wind", "gold" };

    public static readonly string[] FightForms = { "", "orb", "wave", "strike", "pillar", "spikes", "tornado" };

    public static readonly string[] FightCameras = { "", "close", "low", "orbit", "top", "shoulder" };

    public static readonly string[] FightStatuses = { "super_armor", "fire_aura", "frost_slow", "aegis_shield" };

    public static readonly string[] PropDurabilityTiers = { "Sway", "Rebound", "Displace", "Shatter" };

    /// <summary>返回技能势态的大白话名称。</summary>
    public static string FightFormName(string id)
    {
        switch (id)
        {
            case "orb":
                return "飞弹";

            case "wave":
                return "剑气";

            case "strike":
                return "落雷斩";

            case "pillar":
                return "光柱";

            case "spikes":
                return "突刺";

            case "tornado":
                return "旋风";

            default:
                return "近身武戏";
        }
    }

    /// <summary>返回兼容色调元素的名称。</summary>
    public static string FightElementName(string id)
    {
        switch (id)
        {
            case "fire":
                return "火";

            case "thunder":
                return "雷";

            case "frost":
                return "冰";

            case "wind":
                return "风";

            case "gold":
                return "金";

            default:
                return "无";
        }
    }

    /// <summary>返回机位预设的大白话名称。</summary>
    public static string FightCameraName(string id)
    {
        switch (id)
        {
            case "close":
                return "近景";

            case "low":
                return "低机位";

            case "orbit":
                return "环绕";

            case "top":
                return "俯拍";

            case "shoulder":
                return "过肩";

            default:
                return "全景";
        }
    }

    /// <summary>返回交锋结果分支的大白话名称。</summary>
    public static string FightOutcomeName(string id)
    {
        switch (id)
        {
            case "hit":
                return "命中";

            case "dodge":
                return "闪开";

            case "miss":
                return "落空";

            case "block":
                return "格挡";

            default:
                return "自动";
        }
    }

    /// <summary>返回持续状态（Buff）的大白话名称。</summary>
    public static string FightStatusName(string kind)
    {
        switch (kind)
        {
            case "super_armor":
                return "霸体";

            case "fire_aura":
                return "着火";

            case "frost_slow":
                return "迟缓";

            case "aegis_shield":
                return "护盾";

            default:
                return "常规";
        }
    }

    /// <summary>返回演员动作来源三层透明状态标签。</summary>
    public static string FightOriginName(string origin)
    {
        switch (origin)
        {
            case "retarget":
                return "蓝标 · 借用动作库";

            case "autorig":
                return "黄标 · 自动绑骨校准";

            default:
                return "绿标 · 自带动作";
        }
    }

    /// <summary>返回场景物件物理材质的中文名称。</summary>
    public static string FightMaterialName(string kind)
    {
        switch (kind)
        {
            case "Stone":
                return "石材";

            case "Iron":
                return "黑铁";

            case "Cloth":
                return "布料";

            case "Glass":
                return "玻璃";

            default:
                return "木质";
        }
    }

    /// <summary>返回四级统一受力反馈结果的中文名称。</summary>
    public static string FightDurabilityName(string tier)
    {
        switch (tier)
        {
            case "Sway":
                return "轻晃";

            case "Rebound":
                return "弹回";

            case "Shatter":
                return "碎裂";

            default:
                return "移位";
        }
    }

    /// <summary>切换招式的技能势态。</summary>
    public void FightSetForm(string id, string form)
    {
        FightChange(id, "切换技能势态", beat =>
        {
            beat.form = form;
            beat.ranged = !string.IsNullOrEmpty(form);

            if (beat.ranged && string.IsNullOrEmpty(beat.skill))
            {
                beat.skill = form == "spikes"
                    ? "frost"
                    : form == "tornado"
                        ? "wind"
                        : form == "pillar" || form == "wave"
                            ? "gold"
                            : "thunder";
            }
        });
    }

    public CastActor FightActor(string id)
    {
        return Project.actors.Find(a => a.id == id);
    }

    public FightBeat FightBeatById(string id)
    {
        return Project.fight.Find(b => b.id == id);
    }

    public CastActor FightOpponent(string id)
    {
        var mine = FightActor(id);
        if (mine == null)
        {
            return null;
        }

        CastActor best = null;
        float nearest = float.MaxValue;

        foreach (var other in Project.actors)
        {
            if (other == mine)
            {
                continue;
            }

            float distanceSq = (other.position - mine.position).sqrMagnitude;
            if (distanceSq < nearest)
            {
                nearest = distanceSq;
                best = other;
            }
        }

        return best;
    }

    /// <summary>旧招式卡的时间线预估长度；显式阶段由 CombatCue 负责。</summary>
    public int FightBeatFrames(FightBeat beat)
    {
        var move = FightLibrary.Find(beat?.move);
        return move == null ? Project.fps : Mathf.CeilToInt(move.duration * 1.25f * Project.fps);
    }

    public int FightEndFrame()
    {
        int last = 0;
        foreach (var beat in Project.fight)
        {
            last = Mathf.Max(last, beat.frame + FightBeatFrames(beat));
        }

        return last;
    }

    private void UseFightCamera()
    {
        if (Project.shots.Count == 0)
        {
            Project.shots.Add(new FilmShot
            {
                id = DirectorProject.Id(),
                name = "对战取景",
                auto = "fight"
            });
        }
    }

    private void KeepFightLength()
    {
        Project.duration = Mathf.Max(Project.duration, FightEndFrame() + Project.fps * 2);
    }

    /// <summary>一键开场：两名演员面对面站在夜雨演武台，灯光、胶片调色与自动运镜全部就绪。</summary>
    public void FightOpen()
    {
        var presets = FilmCastPreset.Installed();
        var loaded = new List<ImportedActorSettings>();

        Run(() =>
        {
            foreach (var preset in presets.Take(2))
            {
                loaded.Add(preset.Load());
            }
        });

        Edit("开一场对战", () =>
        {
            for (int i = Project.actors.Count; i < 2; i++)
            {
                var settings = i < loaded.Count ? loaded[i] : null;
                string asset = settings != null ? settings.asset : Stage.ActorAssets().FirstOrDefault() ?? "Knight";
                FilmCastPreset.Register(Project, settings);

                Project.actors.Add(new CastActor
                {
                    id = DirectorProject.Id(),
                    name = settings?.name?.Split('·')[0].Trim() ?? (i == 0 ? "甲" : "乙"),
                    asset = asset,
                    motionOrigin = settings != null ? "retarget" : "native"
                });
            }

            Project.actors[0].position = new Vector3(-1.3f, 0f, 0f);
            Project.actors[0].yaw = 90f;

            Project.actors[1].position = new Vector3(1.3f, 0f, 0f);
            Project.actors[1].yaw = -90f;

            foreach (var actor in Project.actors.Take(2))
            {
                actor.path.Clear();
                actor.terrainFollow = false;
            }

            FightStage("Arena", 21.5f, 0.55f, false);
            UseFightCamera();

            Project.shutterAngle = 180f;
            Project.duration = Mathf.Max(Project.duration, Project.fps * 8);

            if (string.IsNullOrEmpty(Project.title) || Project.title == "未命名作品")
            {
                Project.title = "我的对战";
            }
        });
    }

    public const string MotionCoursePropId = "preset-motion-course";

    /// <summary>切换场地、时间与天气，并同步布光。</summary>
    public void FightStage(string set, float hour, float rain, bool asEdit = true)
    {
        void Apply()
        {
            var stage = Project.stage;
            bool motionCourse = set == "MotionCourse";
            stage.set = motionCourse ? "Studio" : set;
            if (motionCourse)
            {
                string file = System.IO.Path.Combine(Application.streamingAssetsPath, "Stages", "terrain-course.glb");
                if (System.IO.File.Exists(file))
                {
                    string asset = PropGlb.Import(file);
                    var existing = Project.props.Find(p => p.id == MotionCoursePropId);
                    if (existing == null)
                    {
                        Project.props.Add(new StageProp
                        {
                            id = MotionCoursePropId,
                            name = "彩块地形",
                            asset = asset,
                            position = new Vector3(0f, 0.01f, 0f),
                            rotation = Vector3.zero,
                            scale = Vector3.one,
                            terrainFollow = false,
                            walkSurface = true
                        });
                    }
                    else
                    {
                        existing.asset = asset;
                        existing.walkSurface = true;
                    }
                    foreach (var actor in Project.actors)
                    {
                        actor.terrainFollow = true;
                    }
                }
            }
            else
            {
                Project.props.RemoveAll(p => p.id == MotionCoursePropId);
            }
            if (set == "Terrain" && stage.terrain == null)
            {
                stage.terrain = new StageTerrain
                {
                    centerX = 0f,
                    centerZ = 8f,
                    width = 52f,
                    depth = 51f,
                    baseY = -0.14f,
                    relief = 1.6f,
                    ridge = 3.1f,
                    seed = 228,
                    revision = 1,
                    strokes = new List<TerrainStamp>
                    {
                        new TerrainStamp { operation = "raise", x = -9f, z = 13f, radius = 9f, strength = 2.25f },
                        new TerrainStamp { operation = "raise", x = 6.2f, z = 14f, radius = 7f, strength = 2.8f },
                        new TerrainStamp { operation = "raise", x = -2f, z = 2.1f, radius = 5f, strength = 1.35f },
                        new TerrainStamp { operation = "level", x = -1.8f, z = 1.5f, radius = 2.1f, level = 0.85f }
                    }
                };
            }
            stage.hour = hour;
            stage.rain = rain;
            stage.weather = rain > 0.05f ? "Rain" : "Clear";

            bool night = hour >= 19f || hour < 6f;
            stage.intensity = night ? 0.55f : 1f;

            var look = Project.look;
            look.bloom = 0.25f;
            look.vignette = 0.36f;
            look.filmic = true;
            look.exposureEV = night ? 0.32f : 0f;

            Project.lamps.RemoveAll(l => l.id.StartsWith("fight-", StringComparison.Ordinal));
            if (set != "Arena" && !night)
            {
                return;
            }

            Project.lamps.Add(new StudioLamp
            {
                id = "fight-key",
                name = "主光",
                position = new Vector3(-3.5f, 3.6f, -4.5f),
                color = new Color(1f, 0.8f, 0.6f),
                intensity = night ? 2.0f : 0.6f,
                range = 14f
            });

            Project.lamps.Add(new StudioLamp
            {
                id = "fight-rim",
                name = "轮廓光",
                position = new Vector3(4.5f, 3.4f, 5.5f),
                color = new Color(0.45f, 0.62f, 1f),
                intensity = night ? 2.6f : 0.8f,
                range = 14f
            });

            Project.lamps.Add(new StudioLamp
            {
                id = "fight-fill",
                name = "补光",
                position = new Vector3(2f, 1.4f, -5f),
                color = new Color(0.5f, 0.6f, 0.8f),
                intensity = night ? 0.5f : 0.2f,
                range = 12f
            });
        }

        if (asEdit)
        {
            Edit("换场地", Apply);
        }
        else
        {
            Apply();
        }
    }

    public CastActor FightAddActor(string presetName)
    {
        var preset = FilmCastPreset.Installed().FirstOrDefault(p => p.name == presetName);
        ImportedActorSettings settings = null;

        if (preset != null)
        {
            Run(() => settings = preset.Load());
        }

        if (preset != null && settings == null)
        {
            return null;
        }

        CastActor made = null;

        Edit("添加演员", () =>
        {
            int count = Project.actors.Count;
            FilmCastPreset.Register(Project, settings);

            made = new CastActor
            {
                id = DirectorProject.Id(),
                name = (settings?.name ?? presetName).Split('·')[0].Trim(),
                asset = settings != null ? settings.asset : presetName,
                motionOrigin = settings != null ? "retarget" : "native",
                // 入场即用安装步态库的自然站姿；没有双腿映射的演员仍回落到自带 Idle。
                motionMatching = true,
                position = new Vector3(count == 0 ? -1.3f : count == 1 ? 1.3f : (count - 1) * 1.6f, 0f, count < 2 ? 0f : 1.5f),
                yaw = count % 2 == 0 ? 90f : -90f
            };

            Project.actors.Add(made);
        });

        return made;
    }

    public void FightRemoveActor(string id)
    {
        Edit("移除演员", () =>
        {
            Project.actors.RemoveAll(a => a.id == id);
            Project.fight.RemoveAll(b => b.attacker == id || b.defender == id);
        });
    }

    /// <summary>排入一招。不指定帧号时自动接在已有招式之后；不指定对手时瞄准最近的演员。</summary>
    public FightBeat FightAddBeat(string move, string attacker, int frame = -1, string defender = null)
    {
        var info = FightLibrary.Find(move);
        if (info == null || !info.IsAttack)
        {
            Status = "没有这一招";
            return null;
        }

        var by = FightActor(attacker);
        var target = defender != null ? FightActor(defender) : FightOpponent(attacker);

        if (by == null || target == null)
        {
            Status = "先放两名演员";
            return null;
        }

        FightBeat beat = null;

        Edit("排一招　" + info.name, () =>
        {
            int start = frame >= 0
                ? frame
                : Project.fight.Count == 0
                    ? Mathf.RoundToInt(Project.fps * 0.6f)
                    : FightEndFrame();

            beat = new FightBeat
            {
                id = DirectorProject.Id(),
                attacker = by.id,
                defender = target.id,
                move = move,
                frame = start
            };

            if (info.weapon)
            {
                beat.skill = "gold";
            }

            Project.fight.Add(beat);
            UseFightCamera();
            KeepFightLength();
        });

        return Project.fight.Contains(beat) ? beat : null;
    }

    public void FightChange(string id, string label, Action<FightBeat> change)
    {
        var beat = FightBeatById(id);
        if (beat == null)
        {
            return;
        }

        Edit(label, () =>
        {
            change(beat);
            beat.power = Mathf.Clamp(beat.power, 0.5f, 2f);
            beat.frame = Mathf.Max(0, beat.frame);
            KeepFightLength();
        });
    }

    public void FightRemoveBeat(string id)
    {
        if (FightBeatById(id) == null)
        {
            return;
        }

        Edit("删掉这一招", () => Project.fight.RemoveAll(b => b.id == id));
    }

    public void FightClear()
    {
        if (Project.fight.Count == 0)
        {
            return;
        }

        Edit("清空招式", () => Project.fight.Clear());
    }

    /// <summary>查询一招在当前排演中的接触结果（命中/格挡/闪开/落空及发生帧）。</summary>
    public FightImpact FightResult(string beatId)
    {
        var impacts = Stage.FightImpacts(Project);
        if (impacts == null)
        {
            return null;
        }

        FightImpact found = null;
        foreach (var hit in impacts)
        {
            if (hit.beat == beatId || hit.beat.StartsWith(beatId + "#", StringComparison.Ordinal))
            {
                found = hit;
            }
        }

        return found;
    }

    /// <summary>排入一段完整示范戏（含近身连招、技能、闪避、格挡、换镜与重击收尾）。</summary>
    public void FightDemo()
    {
        if (Project.actors.Count < 2)
        {
            FightOpen();
        }

        if (Project.actors.Count < 2)
        {
            return;
        }

        string a = Project.actors[0].id;
        string b = Project.actors[1].id;

        Edit("排一场示范", () =>
        {
            Project.fight.Clear();
            int fps = Project.fps;
            int at = Mathf.RoundToInt(fps * 0.7f);

            void Beat(string who, string move, float gap, Action<FightBeat> more = null)
            {
                var beat = new FightBeat
                {
                    id = DirectorProject.Id(),
                    attacker = who,
                    defender = who == a ? b : a,
                    move = move,
                    frame = at
                };

                more?.Invoke(beat);
                Project.fight.Add(beat);
                at += FightBeatFrames(beat) + Mathf.RoundToInt(gap * fps);
            }

            Beat(a, "combo_box_b", -0.5f);
            Beat(b, "kick_round_r", -0.2f, x => x.camera = "close");
            Beat(a, "cross", -0.2f, x => x.outcome = "dodge");
            Beat(b, "combo_one_two", -0.3f, x => { x.camera = "low"; x.power = 1.1f; });
            Beat(a, "kick_side_r", -0.2f, x => x.outcome = "block");
            Beat(b, "cast_simple", 0.1f, x => { x.form = "strike"; x.ranged = true; x.skill = "thunder"; x.outcome = "dodge"; x.camera = "shoulder"; });
            Beat(a, "blade_draw", -0.3f, x => { x.skill = "fire"; x.camera = "orbit"; x.power = 1.2f; });
            Beat(b, "cast_double", 0.2f, x => { x.form = "spikes"; x.ranged = true; x.skill = "frost"; x.camera = "low"; });
            Beat(a, "cast_simple", 0.1f, x => { x.form = "wave"; x.ranged = true; x.skill = "gold"; });
            Beat(b, "combo_kata_c", -0.2f, x => x.power = 1.1f);
            Beat(a, "kick_spin", 0.6f, x => { x.power = 1.35f; x.skill = "gold"; });

            Project.title = "雨夜演武台";
            Project.duration = at + fps * 3;
            UseFightCamera();
        });
    }

    /// <summary>向片场添加一件带材质与四级结实度属性的场景物件。</summary>
    public StageProp FightAddProp(string asset, string display)
    {
        StageProp made = null;

        Edit("添加物件　" + display, () =>
        {
            int count = Project.props.Count;
            string material = asset == "Rock" || asset == "FloorTile"
                ? "Stone"
                : asset == "ClothFlag"
                    ? "Cloth"
                    : "Wood";

            string tier = asset == "ClothFlag" || asset == "Lantern"
                ? "Sway"
                : asset == "Rock" || asset == "FloorTile"
                    ? "Rebound"
                    : asset == "Crate"
                        ? "Shatter"
                        : "Displace";

            made = new StageProp
            {
                id = DirectorProject.Id(),
                name = display + " " + (count + 1),
                asset = asset,
                walkSurface = asset == "FloorTile",
                materialKind = material,
                durabilityTier = tier,
                position = new Vector3(1.5f + count * 0.8f, 0f, 0.7f)
            };

            if (asset == "ClothFlag")
            {
                made.cloth = new ClothSettings
                {
                    mesh = "旗面",
                    edge = "-X",
                    start = Frame,
                    end = Mathf.Min(Project.duration - 1, Frame + 72)
                };
            }

            Project.props.Add(made);
        });

        return made;
    }

    /// <summary>移除指定 ID 的场景物件。</summary>
    public void FightRemoveProp(string id)
    {
        if (!Project.props.Exists(p => p.id == id))
        {
            return;
        }

        Edit("移除物件及其接触引用", () =>
        {
            Project.props.RemoveAll(prop => prop.id == id);
            Project.handoffs?.RemoveAll(cue => cue.prop == id);
            Project.contacts?.RemoveAll(cue => !cue.actorTarget && cue.target == id);
            foreach (var actor in Project.actors)
            {
                actor.routePlanning?.blockers?.RemoveAll(blocker => blocker == id);
            }
        });
    }

    /// <summary>为演员穿戴或卸下指定 Socket 挂点装备（同槽位自动替换）。</summary>
    public void FightToggleGear(CastActor actor, string gearId)
    {
        if (actor == null)
        {
            return;
        }

        var item = GearLibrary.Find(gearId);
        if (item == null)
        {
            return;
        }

        Edit("挂点装备　" + item.name, () =>
        {
            if (actor.gear == null)
            {
                actor.gear = new List<string>();
            }

            if (actor.gear.Contains(gearId))
            {
                actor.gear.Remove(gearId);
                return;
            }

            actor.gear.RemoveAll(existing =>
            {
                var old = GearLibrary.Find(existing);
                return old != null &&
                       old.slot == item.slot &&
                       (string.IsNullOrEmpty(item.side) || old.side == item.side || old.side == "both" || item.side == "both");
            });

            actor.gear.Add(gearId);
        });
    }

    /// <summary>为演员切换或排入一条持续状态（霸体、着火、迟缓、护盾）。</summary>
    public void FightToggleStatus(CastActor actor, string kind, int startFrame = -1, int durationFrames = -1)
    {
        if (actor == null || string.IsNullOrEmpty(kind))
        {
            return;
        }

        Edit("持续状态　" + FightStatusName(kind), () =>
        {
            if (actor.statuses == null)
            {
                actor.statuses = new List<ActorStatusCue>();
            }

            int at = startFrame >= 0 ? startFrame : Frame;
            int span = durationFrames > 0 ? durationFrames : Mathf.Max(24, Project.fps * 3);

            var existing = actor.statuses.Find(s => s.kind == kind && s.ActiveAt(at));
            if (existing != null)
            {
                actor.statuses.Remove(existing);
                return;
            }

            actor.statuses.Add(new ActorStatusCue
            {
                id = DirectorProject.Id(),
                kind = kind,
                startFrame = at,
                durationFrames = span,
                socket = kind == "aegis_shield" ? "LeftForearm" : "Chest"
            });
        });
    }

    /// <summary>排入独立对白，不覆盖已有的录音或口型轨。</summary>
    public DialogueCue FightSpeak(string actorId, int start, int length, string text)
    {
        if (FightActor(actorId) == null || Exporting || string.IsNullOrWhiteSpace(text))
        {
            return null;
        }

        var cue = new DialogueCue
        {
            id = DirectorProject.Id(),
            actor = actorId,
            start = Mathf.Clamp(start, 0, 86399),
            text = text.Trim()
        };
        cue.length = Mathf.Clamp(length, 1, 86400 - cue.start);

        Edit("排入对白", () =>
        {
            Project.dialogue.Add(cue);
            Project.duration = Mathf.Max(Project.duration, cue.start + cue.length);
        });
        return cue;
    }

    /// <summary>查找或创建当前作品帧的姿态关键帧（支持同时记录多根骨骼、质心偏移与局部节奏）。</summary>
    public static ActorPoseKey FindOrCreatePoseKey(CastActor actor, int frame, int projectDuration, string defaultJoint = null)
    {
        if (actor.poses == null)
        {
            actor.poses = new List<ActorPoseKey>();
        }

        var pose = actor.poses.Find(k => k.start == frame) ??
                   actor.poses.FindLast(k => frame >= k.start && frame < k.start + k.Length);
        if (pose == null)
        {
            pose = new ActorPoseKey
            {
                id = DirectorProject.Id(),
                name = string.IsNullOrEmpty(defaultJoint) ? "精修 " + frame + "f" : "手调 " + defaultJoint,
                start = frame,
                fadeIn = 1,
                hold = 3,
                fadeOut = Mathf.Min(5, Mathf.Max(1, projectDuration - frame - 1)),
                weight = 1f,
                pace = 1f,
                // 默认走位移映射：改这一帧，改动按 B 样条平滑带起前后帧（影响范围 8 帧）。
                displacement = true,
                displacementWidth = 8
            };
            actor.poses.Add(pose);
            actor.poses.Sort((a, b) => a.start.CompareTo(b.start));
        }
        return pose;
    }

    /// <summary>在第 4 层「手调姿势轨」上为指定骨骼写入局部旋转关键帧增量。</summary>
    public void FightSetBoneKey(CastActor actor, int frame, string joint, Vector3 degrees)
    {
        if (actor == null || string.IsNullOrEmpty(joint))
        {
            return;
        }

        Edit("手调骨骼 K 帧 · " + joint, () =>
        {
            var pose = FindOrCreatePoseKey(actor, frame, Project.duration, joint);
            var offset = pose.joints.Find(j => j.joint == joint);
            if (offset == null)
            {
                offset = new JointOffset { joint = joint };
                pose.joints.Add(offset);
            }

            offset.degrees = degrees;
        });
    }

    /// <summary>在指定关键帧上写入角色质心（Pelvis COM）三维偏移。</summary>
    public void FightSetComKey(CastActor actor, int frame, Vector3 pelvisOffset)
    {
        if (actor == null) return;
        Edit("手调质心 K 帧 · " + frame + "f", () =>
        {
            var pose = FindOrCreatePoseKey(actor, frame, Project.duration);
            pose.pelvisOffset = new Vector3(
                Mathf.Clamp(pelvisOffset.x, -0.35f, 0.35f),
                Mathf.Clamp(pelvisOffset.y, -0.35f, 0.35f),
                Mathf.Clamp(pelvisOffset.z, -0.35f, 0.35f));
        });
    }

    /// <summary>调整当前关键帧的局部节奏倍率与淡入/保持/淡出帧长。</summary>
    public void FightSetPoseRhythm(CastActor actor, string poseId, float pace, int fadeIn, int hold, int fadeOut)
    {
        if (actor?.poses == null) return;
        var pose = actor.poses.Find(k => k.id == poseId);
        if (pose == null) return;
        Edit("调整关键帧节奏 · " + pose.start + "f", () =>
        {
            pose.pace = Mathf.Clamp(pace, 0.25f, 3.0f);
            pose.fadeIn = Mathf.Clamp(fadeIn, 0, 120);
            pose.hold = Mathf.Clamp(hold, 1, 240);
            pose.fadeOut = Mathf.Clamp(fadeOut, 0, 120);
        });
    }

    /// <summary>执行 MotionBlink 智能局部抽帧（支持演员或场景物件）。</summary>
    public MotionBlinkDecimator.Report FightExecuteMotionBlink(CastActor actor, StageProp prop,
        int startFrame, int endFrame, float strengthPercent, string scope, string selectedJoint)
    {
        MotionBlinkDecimator.Report report = default;
        if (scope == "prop" && prop != null)
        {
            Edit("MotionBlink 物件局部抽帧", () =>
            {
                report = MotionBlinkDecimator.ExecuteForProp(this, prop, startFrame, endFrame, strengthPercent);
            });
            Status = report.summary;
            return report;
        }

        if (actor == null) return report;
        Edit("MotionBlink 角色局部抽帧", () =>
        {
            report = MotionBlinkDecimator.ExecuteForActor(this, actor, startFrame, endFrame, strengthPercent, scope, selectedJoint);
        });
        Status = report.summary;
        return report;
    }

    /// <summary>恢复 MotionBlink 抽帧前的原始动画曲线。</summary>
    public bool FightRestoreMotionBlink(CastActor actor, StageProp prop, string scope)
    {
        bool ok = false;
        if (scope == "prop" && prop != null && MotionBlinkDecimator.CanRestoreProp(prop.id))
        {
            Edit("恢复物件原动画", () => ok = MotionBlinkDecimator.RestoreProp(prop));
            if (ok) Status = "已恢复物件抽帧前的原始动画曲线";
            return ok;
        }
        if (actor != null && MotionBlinkDecimator.CanRestoreActor(actor.id))
        {
            Edit("恢复角色原动画", () => ok = MotionBlinkDecimator.RestoreActor(actor));
            if (ok) Status = "已恢复角色抽帧前的原始动画与行走";
        }
        return ok;
    }

    /// <summary>切换演员在精修态 4 层子轨中的单轨静音状态。</summary>
    public void FightToggleLayerMute(CastActor actor, int layerIndex)
    {
        if (actor == null || layerIndex < 0 || layerIndex > 3)
        {
            return;
        }

        string[] names = { "基础动作轨", "叠加与表情轨", "物理录像轨", "手调姿势轨" };

        Edit("切换单轨静音 · " + names[layerIndex], () =>
        {
            actor.mutedLayers ^= 1 << layerIndex;
        });
    }

    /// <summary>查验指定帧、指定骨骼当前由哪几条轨道共同驱动，返回大白话诊断说明。</summary>
    public string FightInspectBoneOwner(CastActor actor, int frame, string joint)
    {
        if (actor == null)
        {
            return "请先选择一名演员";
        }

        var contributors = new List<string>();

        if (!actor.IsLayerMuted(0))
        {
            bool moving = actor.path != null && actor.path.Count > 1;
            contributors.Add(moving ? "①基础动作轨（行走步态）" : "①基础动作轨（主动作/架势）");
        }

        if (!actor.IsLayerMuted(1))
        {
            if (actor.actions != null)
            {
                foreach (var cue in actor.actions)
                {
                    if (frame < cue.start || frame >= cue.start + cue.length) continue;
                    var reg = cue.Region;
                    if (actor.IsSubTrackMuted("action")) continue;
                    string regLabel = reg == ActionRegion.FullBody ? "全身" : reg == ActionRegion.UpperBody ? "上身" :
                        reg == ActionRegion.Legs ? "双腿" : reg == ActionRegion.LeftArm ? "左臂" :
                        reg == ActionRegion.RightArm ? "右臂" : reg == ActionRegion.Head ? "头颈" : "下身";
                    contributors.Add("动作·" + regLabel + "（" + cue.clip + "）");
                }
            }

            var activeBeat = Project.fight.Find(b =>
                (b.attacker == actor.id || b.defender == actor.id) &&
                frame >= b.frame &&
                frame <= b.frame + FightBeatFrames(b));

            if (activeBeat != null)
            {
                var move = FightLibrary.Find(activeBeat.move);
                contributors.Add("叠加动作（" + (move?.name ?? activeBeat.move) + "）");
            }

            if (!actor.IsSubTrackMuted("speech"))
            {
                var speech = Project.dialogue.Find(d => d.actor == actor.id && frame >= d.start && frame < d.start + d.length);
                if (speech != null && (joint == "Head" || joint == "Neck"))
                {
                    contributors.Add("台词口型（" + speech.text + "）");
                }
            }
        }

        // 检查手腕/手部是否正由握点或接触约束接管
        if (joint == "LeftHand" || joint == "RightHand" || joint == "LeftForearm" || joint == "RightForearm")
        {
            string side = joint.StartsWith("Left") ? "Left" : "Right";
            var grip = Project.contacts?.Find(c => c.actor == actor.id && c.hand == side && c.WeightAt(frame) > 0.01f);
            if (grip != null)
            {
                contributors.Add("当前由握点控制（接触约束）");
            }
            var handoff = Project.handoffs?.Find(h =>
                frame >= h.carryStart && (h.carryEnd < 0 || frame < h.carryEnd) &&
                ((h.giver == actor.id && h.giverHand == side && frame <= h.frame) ||
                 (h.receiver == actor.id && h.receiverHand == side && frame >= h.frame)));
            if (handoff != null)
            {
                contributors.Add("当前由握点控制（持物交接）");
            }
        }

        if (!actor.IsLayerMuted(2))
        {
            var impacts = Stage.FightImpacts(Project);
            if (impacts != null && impacts.Any(h => h.defender == actor.id && frame >= h.frame && frame <= h.frame + 12))
            {
                contributors.Add("物理受击回弹");
            }
        }

        if (!actor.IsLayerMuted(3) && !actor.IsSubTrackMuted("pose") && actor.poses != null)
        {
            var manual = actor.poses.Find(k =>
                (Mathf.Abs(frame - k.start) <= ActorPoseRig.SmoothFalloffFrames || k.WeightAt(frame) > 0.01f) &&
                ((joint == "Pelvis" && k.pelvisOffset.sqrMagnitude > 1e-6f) ||
                 (k.joints != null && k.joints.Exists(j => j.joint == joint && j.degrees.sqrMagnitude > 1e-4f))));

            if (manual != null)
            {
                contributors.Add("手调姿态（平滑样条）");
            }
        }

        return contributors.Count == 0
            ? actor.name + " [" + joint + "] 第 " + frame + " 帧：全部轨道已静音"
            : actor.name + " [" + joint + "] 第 " + frame + " 帧控制源：" + string.Join(" ＋ ", contributors);
    }

    /// <summary>调整单段交锋的四个作品帧，并保留动作素材上原来的出手姿势。</summary>
    internal bool SetCombatFrames(CombatCue cue, int start, int launch, int impact, int recover)
    {
        if (!Project.combatCues.Contains(cue) || Exporting)
        {
            return false;
        }

        if (start < 0 || start >= launch || launch >= impact || impact >= recover || recover >= 86400)
        {
            Status = "起势、发出、行程结束、收势须依次递增，且在 0–86399 帧以内。";
            return false;
        }

        if (cue.start == start && cue.launch == launch && cue.impact == impact && cue.recover == recover)
        {
            return true;
        }

        Edit("调整交锋时间", () =>
        {
            var take = cue.attackTiming;
            if (take != null && take.enabled && !string.IsNullOrEmpty(cue.sourceClip) && take.releaseAnchor <= 0f)
            {
                take.releaseAnchor = (cue.launch - cue.start) / (float)(cue.recover - cue.start);
                take.authoredSpanSeconds = (cue.recover - cue.start) / (float)Project.fps;
            }

            cue.start = start;
            cue.launch = launch;
            cue.impact = impact;
            cue.recover = recover;
            if (cue.projectile && cue.reaimOnRetime && Stage.TryAimCombat(Project, cue, out var aim))
            {
                cue.aimOffset = aim;
            }

            Project.duration = Math.Max(Project.duration, cue.PerformanceEnd(Project.fps) + 1);
        });
        return Project.combatCues.Contains(cue);
    }

    /// <summary>只移动发出点，保持行程和收势长度，不修改演员或对白轨。</summary>
    internal bool SetCombatRelease(CombatCue cue, int releaseFrame)
    {
        long impact = (long)releaseFrame + cue.impact - cue.launch;
        long recover = (long)releaseFrame + cue.recover - cue.launch;
        if (releaseFrame <= cue.start || impact < 0 || recover >= 86400)
        {
            Status = "发出须晚于起势，且完整收势不能超出 86399 帧。";
            return false;
        }

        return SetCombatFrames(cue, cue.start, releaseFrame, (int)impact, (int)recover);
    }

    /// <summary>在现有走位上排入只作用于上半身的轻量动作。</summary>
    internal CombatCue AddMovingCast(CastActor actor, CastActor target, int start)
    {
        if (actor == null || target == null || actor == target || !Project.actors.Contains(actor) ||
            !Project.actors.Contains(target) || Exporting)
        {
            return null;
        }

        var cue = MakeCombat(actor, target, Mathf.Clamp(start, 0, 86399), true);
        cue.reaimOnRetime = true;
        SetCombatStyle(cue, "crescent");
        cue.attackTiming.upperBodyOnly = true;
        AddCombat(cue, false, Array.Empty<ProjectMotion>(), assignPair: false);
        return Project.combatCues.Contains(cue) ? cue : null;
    }
}
