using System;
using System.IO;
using UnityEngine;

public sealed partial class DirectorApp
{
    internal void PickBoard(Action<string> selected, CombatCue referenceFor = null)
    {
        if (picker.Open || Exporting)
        {
            return;
        }

        var document = Project;
        Run(() => picker.Choose(referenceFor == null ? "导入分镜图" : "导入技能参考图",
            "PNG 图像", "png", false, WorkingDirectory(), "", file =>
            {
                if (Project != document || Exporting || referenceFor != null && !Project.combatCues.Contains(referenceFor))
                {
                    return;
                }

                selected(ImportBoard(file, referenceFor).id);
            }));
    }

    internal ConceptBoard ImportBoard(string file, CombatCue referenceFor = null)
    {
        string key = BoardMedia.Import(file, out int width, out int height);
        var board = new ConceptBoard
        {
            id = DirectorProject.Id(),
            name = Path.GetFileNameWithoutExtension(file),
            image = key,
            imageWidth = width,
            imageHeight = height
        };

        Edit(referenceFor == null ? "导入分镜图" : "绑定技能参考图", () =>
        {
            if (referenceFor == null)
            {
                BindBoardCamera(board);
            }
            else
            {
                board.frame = referenceFor.start;
                board.Capture(Stage.FilmCamera, Project.canvasWidth, Project.canvasHeight);
                referenceFor.referenceBoard = board.id;
            }

            Project.boards.Add(board);
        });
        return board;
    }
    internal void RebindBoard(ConceptBoard board)
    {
        StopPlayback();Edit("用当前镜头和帧重新标定分镜图",()=>BindBoardCamera(board));
    }
    void BindBoardCamera(ConceptBoard board)
    {
        var cam=Stage.FilmCamera;
        var shot=Project.ShotAt(Frame);
        if(shot==null){
            // 将排练机位存成稳定镜头，之后打开工程仍可找到当时使用的机位。
            var t=cam.transform;float distance=Mathf.Max(.1f,cam.focusDistance);
            var up=Mathf.Abs(Vector3.Dot(t.forward,Vector3.up))>.999f?Vector3.forward:Vector3.up;
            float roll=Vector3.SignedAngle(Quaternion.LookRotation(t.forward,up)*Vector3.up,t.up,t.forward);
            shot=new FilmShot{id=DirectorProject.Id(),name="分镜机位 "+(Project.shots.Count+1),start=Frame};
            shot.keys.Add(new CameraKey{frame=Frame,position=t.position,aim=t.position+t.forward*distance,
                focus=distance,focal=cam.focalLength,aperture=cam.aperture,roll=roll});
            Project.shots.Add(shot);Project.shots.Sort((a,b)=>a.start.CompareTo(b.start));
        }
        board.shot=shot.id;board.frame=Frame;board.Capture(cam,Project.canvasWidth,Project.canvasHeight);
    }
    internal void SetBoardFoot(ConceptBoard board,CastActor actor,Vector2 uv,bool isEndFoot=false)
    {
        Edit("在分镜图标记"+actor.name+(isEndFoot?"的尾帧脚点":"的首帧脚点"),()=>{
            var foot=board.feet.Find(f=>f.actor==actor.id);
            if(foot==null){foot=new BoardFoot{actor=actor.id,endFrame=Mathf.Max(12,Mathf.RoundToInt(Project.fps*0.75f))};board.feet.Add(foot);}
            foot.actorName=actor.name;
            if(isEndFoot){foot.endUv=uv;foot.hasEnd=true;}
            else foot.uv=uv;
        });
    }
    internal void ApplyBoard(ConceptBoard board)
    {
        if(!board.CanApply(Project,out var reason)){Status=reason;return;}
        Edit("应用分镜图的 "+board.feet.Count+" 个行走",()=>board.WriteKeys(Project));Seek(board.frame);
    }

    private static void DrawTexLine(Texture2D tex, int x0, int y0, int x1, int y1, Color col)
    {
        int w = tex.width, h = tex.height;
        int steps = Mathf.Max(Mathf.Abs(x1 - x0), Mathf.Abs(y1 - y0));
        if (steps <= 0) return;
        for (int s = 0; s <= steps; s++)
        {
            float t = s / (float)steps;
            int px = Mathf.Clamp(Mathf.RoundToInt(Mathf.Lerp(x0, x1, t)), 0, w - 1);
            int py = Mathf.Clamp(Mathf.RoundToInt(Mathf.Lerp(y0, y1, t)), 0, h - 1);
            tex.SetPixel(px, py, Color.Lerp(tex.GetPixel(px, py), col, col.a));
            if (py + 1 < h) tex.SetPixel(px, py + 1, Color.Lerp(tex.GetPixel(px, py + 1), col, col.a * 0.7f));
        }
    }

    /// <summary>在编辑器内直接按当前画幅与机位生成标准 Layout 构图板，并自动提取所有在场演员的首尾帧脚底锚点与动作规格。</summary>
    internal ConceptBoard GenerateLayoutBoard(string customTitle = null)
    {
        if (Exporting) return null;
        StopPlayback();
        if (Project.shots.Count == 0 && Project.actors.Count > 0)
        {
            Vector3 min = new Vector3(float.MaxValue, 0f, float.MaxValue);
            Vector3 max = new Vector3(float.MinValue, 0f, float.MinValue);
            Vector3 sum = Vector3.zero;
            foreach (var a in Project.actors)
            {
                StagePlayback.Route(a, Frame, out var p, out _);
                sum += p;
                min.x = Mathf.Min(min.x, p.x); min.z = Mathf.Min(min.z, p.z);
                max.x = Mathf.Max(max.x, p.x); max.z = Mathf.Max(max.z, p.z);
            }
            Vector3 center = sum / Project.actors.Count;
            float span = Vector2.Distance(new Vector2(min.x, min.z), new Vector2(max.x, max.z));
            float dist = Mathf.Max(5.2f, span * 0.95f + 3.4f);
            var layoutShot = new FilmShot { id = DirectorProject.Id(), name = "Layout 构图机位", start = 0, auto = "fight" };
            layoutShot.keys.Add(new CameraKey
            {
                frame = 0,
                position = center + new Vector3(0f, 1.85f, -dist),
                aim = center + new Vector3(0f, 0.95f, 0f),
                focal = 35f,
                focus = dist,
                aperture = 4f,
                ease = true
            });
            Project.shots.Add(layoutShot);
        }
        EvaluateScene(Project, Frame);

        int width = Mathf.Clamp(Project.canvasWidth > 0 ? Project.canvasWidth : 1280, 320, 1280);
        int height = Mathf.Clamp(Project.canvasHeight > 0 ? Project.canvasHeight : 720, 180, 720);
        var cam = Stage.FilmCamera;
        var rt = RenderTexture.GetTemporary(width, height, 24, RenderTextureFormat.ARGB32, RenderTextureReadWrite.sRGB);
        var tex = new Texture2D(width, height, TextureFormat.RGB24, false);
        var oldTarget = cam.targetTexture;
        var oldRect = cam.rect;
        var oldActive = RenderTexture.active;
        var extractedFeet = new System.Collections.Generic.List<BoardFoot>();

        try
        {
            cam.targetTexture = rt;
            cam.rect = new Rect(0f, 0f, 1f, 1f);
            cam.Render();
            RenderTexture.active = rt;
            tex.ReadPixels(new Rect(0, 0, width, height), 0, 0);

            // 绘制三分构图参考线，方便导演核对 Layout 构图
            Color guide = new Color(0.91f, 0.71f, 0.35f, 0.42f);
            for (int x = 0; x < width; x++)
            {
                tex.SetPixel(x, height / 3, Color.Lerp(tex.GetPixel(x, height / 3), guide, 0.45f));
                tex.SetPixel(x, height * 2 / 3, Color.Lerp(tex.GetPixel(x, height * 2 / 3), guide, 0.45f));
            }
            for (int y = 0; y < height; y++)
            {
                tex.SetPixel(width / 3, y, Color.Lerp(tex.GetPixel(width / 3, y), guide, 0.45f));
                tex.SetPixel(width * 2 / 3, y, Color.Lerp(tex.GetPixel(width * 2 / 3, y), guide, 0.45f));
            }

            int defaultEndFrame = Mathf.Max(12, Mathf.RoundToInt(Project.fps * 0.75f));
            for (int i = 0; i < Project.actors.Count; i++)
            {
                var actor = Project.actors[i];
                StagePlayback.Route(actor, 0, out var startPos, out float startYaw);
                int endF = actor.path != null && actor.path.Count > 1 ? actor.path[actor.path.Count - 1].frame : defaultEndFrame;
                Vector3 endPos;
                if (actor.path != null && actor.path.Count > 1)
                {
                    StagePlayback.Route(actor, endF, out endPos, out _);
                }
                else
                {
                    endPos = startPos + Quaternion.Euler(0f, startYaw, 0f) * Vector3.forward * 1.15f;
                }

                var vpStart = cam.WorldToViewportPoint(startPos);
                var vpEnd = cam.WorldToViewportPoint(endPos);
                if (vpStart.z > 0.05f)
                {
                    float u0 = Mathf.Clamp(vpStart.x, 0.03f, 0.97f);
                    float v0 = Mathf.Clamp(1f - vpStart.y, 0.05f, 0.96f);
                    float u1 = vpEnd.z > 0.05f ? Mathf.Clamp(vpEnd.x, 0.04f, 0.96f) : u0;
                    float v1 = vpEnd.z > 0.05f ? Mathf.Clamp(1f - vpEnd.y, 0.06f, 0.95f) : v0;

                    // 在内置生成的 Layout 图板上绘制首尾帧走位矢量轨迹线
                    Color arrowCol = i % 2 == 0 ? new Color(0.95f, 0.76f, 0.34f, 0.85f) : new Color(0.35f, 0.88f, 0.85f, 0.85f);
                    DrawTexLine(tex, Mathf.RoundToInt(u0 * width), Mathf.RoundToInt((1f - v0) * height),
                        Mathf.RoundToInt(u1 * width), Mathf.RoundToInt((1f - v1) * height), arrowCol);

                    var firstBeat = Project.fight.Find(b => b.attacker == actor.id);
                    var foe = firstBeat != null ? FightActor(firstBeat.defender) : FightOpponent(actor.id);
                    extractedFeet.Add(new BoardFoot
                    {
                        actor = actor.id,
                        actorName = actor.name,
                        uv = new Vector2(u0, v0),
                        hasEnd = true,
                        endUv = new Vector2(u1, v1),
                        startFrame = 0,
                        endFrame = endF,
                        actionMove = firstBeat != null ? firstBeat.move : (i % 2 == 0 ? "blade_draw" : "combo_box_b"),
                        targetActor = foe != null ? foe.id : ""
                    });
                }
            }

            tex.Apply();
            string key = LookReferences.Add(tex.EncodeToPNG());
            var board = new ConceptBoard
            {
                id = DirectorProject.Id(),
                name = string.IsNullOrWhiteSpace(customTitle) ? "Layout 构图 · " + Frame + "f" : customTitle.Trim(),
                image = key,
                imageWidth = width,
                imageHeight = height,
                feet = extractedFeet
            };

            Edit("生成片场 Layout 构图板", () =>
            {
                BindBoardCamera(board);
                Project.boards.Add(board);
            });
            Status = "已生成 Layout 构图板并提取 " + extractedFeet.Count + " 名角色的首尾帧规格";
            return board;
        }
        finally
        {
            cam.targetTexture = oldTarget;
            cam.rect = oldRect;
            RenderTexture.active = oldActive;
            RenderTexture.ReleaseTemporary(rt);
            UnityEngine.Object.Destroy(tex);
        }
    }

    /// <summary>按 Layout 构图板提取的每个角色首尾帧与指定格式动作一键定桩并开拍演戏（Action!）。</summary>
    internal bool ActionFromLayout(ConceptBoard board, bool startPlayback = true)
    {
        if (board == null || board.feet.Count == 0)
        {
            Status = "请先生成或选择一个带角色锚点的 Layout 构图板。";
            return false;
        }

        int applied = 0;
        Edit("Action! 应用 Layout 首尾帧与角色动作", () =>
        {
            foreach (var f in board.feet)
            {
                var actor = Project.actors.Find(a => a.id == f.actor);
                if (actor == null || !board.GroundPoint(f.uv, out var startWorld)) continue;
                int f0 = Mathf.Clamp(f.startFrame, 0, Project.duration - 2);
                int f1 = Mathf.Clamp(f.endFrame > f0 ? f.endFrame : f0 + 18, f0 + 1, Project.duration - 1);
                Vector3 endWorld = startWorld;
                if (f.hasEnd && board.GroundPoint(f.endUv, out var parsedEnd))
                {
                    endWorld = parsedEnd;
                }

                float yaw = actor.yaw;
                var dir = endWorld - startWorld;
                dir.y = 0f;
                if (dir.sqrMagnitude > 0.01f)
                {
                    yaw = Mathf.Atan2(dir.x, dir.z) * Mathf.Rad2Deg;
                }
                else if (!string.IsNullOrEmpty(f.targetActor))
                {
                    var target = Project.actors.Find(a => a.id == f.targetActor);
                    if (target != null)
                    {
                        var toTarget = target.position - startWorld;
                        toTarget.y = 0f;
                        if (toTarget.sqrMagnitude > 0.01f) yaw = Mathf.Atan2(toTarget.x, toTarget.z) * Mathf.Rad2Deg;
                    }
                }

                actor.path.RemoveAll(k => k.frame == f0 || (f.hasEnd && k.frame == f1));
                actor.path.Add(new MoveKey { frame = f0, position = startWorld, yaw = yaw, ease = true });
                if (f.hasEnd && Vector3.Distance(startWorld, endWorld) > 0.05f)
                {
                    actor.path.Add(new MoveKey { frame = f1, position = endWorld, yaw = yaw, ease = true });
                }
                if (f0 == 0)
                {
                    actor.position = startWorld;
                    actor.yaw = yaw;
                }
                actor.motionMatching = true;
                actor.path.Sort((a, b) => a.frame.CompareTo(b.frame));
                applied++;
            }
        });

        Seek(0);
        if (startPlayback && !Playing) TogglePlay();
        Status = "Action! 已按 Layout 驱动 " + applied + " 名角色首尾帧步态与演戏";
        return applied > 0;
    }

    /// <summary>根据自然语言描述或内置构图指令一键输出多角色阵容、场景掩体物件、摄像机位置与标准画幅 Layout 构图板。</summary>
    internal ConceptBoard DraftLayoutFromPrompt(string prompt)
    {
        if (Exporting) return null;
        string text = string.IsNullOrWhiteSpace(prompt) ? "2v2 小队立体掩体突袭 Layout" : prompt.Trim();
        bool wantFour = text.Contains("4") || text.Contains("四") || text.Contains("2v2") || text.Contains("多对多") || text.Contains("小队") || text.Contains("灵笼") || text.Contains("斗破");
        int targetActors = wantFour ? 4 : Mathf.Max(2, Project.actors.Count);

        var presets = FilmCastPreset.Installed();
        string[] fallbackAssets = { "Sakurada", "Shino", "Knight", "Mage" };
        while (Project.actors.Count < targetActors)
        {
            int idx = Project.actors.Count;
            string name = idx < presets.Length ? presets[idx].name : fallbackAssets[idx % fallbackAssets.Length];
            if (FightAddActor(name) == null) break;
        }

        // 斜向立体对角线站位：彻底消除前后排人物在镜头里重叠遮挡
        Vector3[] startFormation =
        {
            new Vector3(-2.65f, 0f, -0.85f),
            new Vector3(2.55f, 0f, -0.75f),
            new Vector3(-1.95f, 0f, 1.35f),
            new Vector3(2.05f, 0f, 1.45f)
        };
        Vector3[] endFormation =
        {
            new Vector3(-1.15f, 0f, -0.65f),
            new Vector3(1.10f, 0f, -0.55f),
            new Vector3(-0.85f, 0f, 1.15f),
            new Vector3(0.95f, 0f, 1.20f)
        };
        int endFrame = Mathf.Max(14, Mathf.RoundToInt(Project.fps * 0.75f));

        Edit("按描述生成场景 Layout：" + text, () =>
        {
            string set = text.Contains("海港") || text.Contains("码头") ? "Harbor" : text.Contains("棚") ? "Studio" : "Arena";
            float hour = text.Contains("白天") ? 13f : text.Contains("黄昏") ? 17.6f : 21f;
            float rain = text.Contains("晴") ? 0f : 0.4f;
            FightStage(set, hour, rain, false);

            for (int i = 0; i < Project.actors.Count; i++)
            {
                var actor = Project.actors[i];
                Vector3 p0 = i < startFormation.Length ? startFormation[i] : new Vector3((i % 2 == 0 ? -2.2f : 2.2f), 0f, (i / 2) * 1.4f - 0.8f);
                Vector3 p1 = i < endFormation.Length ? endFormation[i] : p0 + new Vector3(i % 2 == 0 ? 1.1f : -1.1f, 0f, 0f);
                float yaw = i % 2 == 0 ? 84f : -96f;
                actor.position = p0;
                actor.yaw = yaw;
                actor.motionMatching = true;
                actor.path.Clear();
                actor.path.Add(new MoveKey { frame = 0, position = p0, yaw = yaw, ease = true });
                actor.path.Add(new MoveKey { frame = endFrame, position = p1, yaw = yaw, ease = true });
            }

            if (Project.props.Count == 0)
            {
                Project.props.Add(new StageProp { id = DirectorProject.Id(), name = "左翼掩体岩块", asset = "Rock", materialKind = "Stone", durabilityTier = "Rebound", position = new Vector3(-2.8f, 0f, 2.2f) });
                Project.props.Add(new StageProp { id = DirectorProject.Id(), name = "前线物资箱", asset = "Crate", materialKind = "Wood", durabilityTier = "Shatter", position = new Vector3(1.8f, 0f, -1.55f) });
                Project.props.Add(new StageProp { id = DirectorProject.Id(), name = "战场信号灯塔", asset = "Lantern", materialKind = "Wood", durabilityTier = "Sway", position = new Vector3(0.1f, 0f, 2.85f) });
            }
        });

        Seek(0);
        return GenerateLayoutBoard("Layout · " + (text.Length > 10 ? text.Substring(0, 10) : text));
    }

    /// <summary>将 Layout 构图板上的角色脚点写入指定帧（首帧或尾帧），自动更新朝向以驱动 Motion Matching 走位。</summary>
    internal bool ApplyBoardToFrame(ConceptBoard board, int targetFrame)
    {
        if (board == null || targetFrame < 0 || targetFrame >= Project.duration)
        {
            Status = "请选择有效的 Layout 图板与工程内的帧号。";
            return false;
        }

        if (board.feet.Count == 0)
        {
            Status = "先在 Layout 图上点击标定角色脚底位置。";
            return false;
        }

        int applied = 0;
        Edit("应用 Layout 到第 " + targetFrame + " 帧", () =>
        {
            foreach (var f in board.feet)
            {
                var actor = Project.actors.Find(a => a.id == f.actor);
                if (actor == null || !board.GroundPoint(f.uv, out var world)) continue;
                StagePlayback.Route(actor, targetFrame, out var prevPos, out float yaw);
                if (actor.path.Count == 0 && targetFrame > 0)
                {
                    actor.path.Add(new MoveKey { frame = 0, position = actor.position, yaw = actor.yaw, ease = true });
                }

                var prior = actor.path.FindLast(k => k.frame < targetFrame);
                if (prior != null)
                {
                    var dir = world - prior.position;
                    dir.y = 0f;
                    if (dir.sqrMagnitude > 0.01f)
                    {
                        yaw = Mathf.Atan2(dir.x, dir.z) * Mathf.Rad2Deg;
                        prior.yaw = yaw;
                    }
                }

                var key = actor.path.Find(k => k.frame == targetFrame);
                if (key == null)
                {
                    key = new MoveKey { frame = targetFrame, ease = true };
                    actor.path.Add(key);
                }

                key.position = world;
                key.yaw = yaw;
                if (targetFrame == 0)
                {
                    actor.position = world;
                    actor.yaw = yaw;
                }

                actor.motionMatching = true;
                actor.path.Sort((left, right) => left.frame.CompareTo(right.frame));
                applied++;
            }
        });

        Seek(targetFrame);
        Status = "已将 Layout 中 " + applied + " 名角色的位置写入第 " + targetFrame + " 帧";
        return applied > 0;
    }
}
