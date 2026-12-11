using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Animations;
using UnityEngine.Playables;

/* 独立 Player 的片场。工作台拥有工程；这里持有演员实例与手动求值的动作图。 */
public sealed partial class StagePlayback : MonoBehaviour
{
    public const string CameraGazeTarget="@camera";
    public Camera FilmCamera { get; private set; }
    readonly Dictionary<string, CastActorAsset> library = new Dictionary<string, CastActorAsset>();
    readonly Dictionary<string, ActorView> actors = new Dictionary<string, ActorView>();
    readonly Dictionary<string,ImportedActorSettings> externalCatalog=new Dictionary<string,ImportedActorSettings>();
    readonly Dictionary<string, Vector3> gazeTargets = new Dictionary<string, Vector3>();
    static readonly string[] FaceControls = { "smile", "brow", "blink", "mouth" };
    // 表情关键帧之间的缓动：Ken Perlin 的 smootherstep，6t⁵−15t⁴+10t³。
    // 两端一阶与二阶导数都为 0（C² 连续），表情起止处不会顿一下；比 smoothstep(C¹) 更平滑。
    static float FaceEase(float t){t=Mathf.Clamp01(t);return t*t*t*(t*(t*6f-15f)+10f);}
    bool loaded;
    SetDesigner groundSet;

    void Awake() { EnsureReady(); }
    void EnsureReady()
    {
        if (loaded) return;
        loaded = true;
        foreach (CastActorAsset asset in Resources.LoadAll<CastActorAsset>("Cast"))
            if (asset.model != null) library[asset.actorKey] = asset;
        var cameraObject = new GameObject("电影摄影机");
        cameraObject.transform.SetParent(transform, false);
        FilmCamera = cameraObject.AddComponent<Camera>();
        FilmCamera.tag = "MainCamera";
        FilmCamera.clearFlags = CameraClearFlags.Skybox;
        FilmCamera.usePhysicalProperties = true;
        FilmCamera.sensorSize = new Vector2(36, 24);
        FilmCamera.gateFit=Camera.GateFitMode.Fill;
        FilmCamera.nearClipPlane = 0.05f;
        FilmCamera.farClipPlane = 300f;
        cameraObject.AddComponent<StageFocus>();
        SetCamera(new Vector3(3,2,-8), new Vector3(0,1,1), 40, 6, 5.6f, 0);
    }
    public string[] ActorAssets()
    {
        EnsureReady();
        var keys = new List<string>(library.Keys);
        keys.AddRange(externalCatalog.Keys);
        keys.Sort(StringComparer.Ordinal);
        if (keys.Remove("Shino")) keys.Insert(0, "Shino");
        if (keys.Remove("Sakurada")) keys.Insert(0, "Sakurada");
        // 旧作品仍按原资源号加载这两位演员，新建角色时不再推荐它们。
        keys.Remove("HarborScholar");
        keys.Remove("HarborPilot");
        return keys.ToArray();
    }
    public string[] ClipsFor(string asset)
    {
        EnsureReady();
        foreach(var v in actors.Values)if(v.externalRig!=null && v.asset.actorKey==asset)return v.externalRig.clips;
        if (!library.TryGetValue(asset ?? "", out var entry)) return Array.Empty<string>();
        if (entry.clipNames == null) entry.clipNames = Array.ConvertAll(entry.clips, c => c.name);
        return entry.clipNames;
    }
    public string[] FaceChannelsFor(string asset)
    {
        EnsureReady();
        foreach(var v in actors.Values)if(v.externalRig!=null && v.asset.actorKey==asset)return v.externalRig.faceControls.ToArray();
        return library.TryGetValue(asset ?? "", out var entry) &&
            (entry.puppetFace || (entry.facialSuffixes!=null && entry.facialSuffixes.Length==4)) ? FaceControls : Array.Empty<string>();
    }
    public bool GetActorBounds(string id,out Bounds bounds)
    {
        bounds=default(Bounds);
        if(!actors.TryGetValue(id??"",out var view))return false;
        bool found=false;
        foreach(var renderer in view.visible)
        {
            if(!renderer.enabled || !renderer.gameObject.activeInHierarchy)continue;
            if(!found){bounds=renderer.bounds;found=true;}
            else bounds.Encapsulate(renderer.bounds);
        }
        return found;
    }
    public bool GetActorPosition(string id,out Vector3 position)
    {
        position=Vector3.zero;
        if(!actors.TryGetValue(id??"",out var view))return false;
        position=view.root.transform.position;return true;
    }
    public bool MeasureActorBounds(string id,out Bounds bounds)
    {
        bounds=default;if(!actors.TryGetValue(id??"",out var v))return false;
        if(v.measured){bounds=v.measuredBounds;return true;}
        var vertices=new List<Vector3>();Mesh baked=null;bool found=false;
        foreach(var renderer in v.visible){
            if(!renderer.enabled || !renderer.gameObject.activeInHierarchy)continue;
            Mesh mesh;
            if(renderer is SkinnedMeshRenderer skin){if(baked==null)baked=new Mesh();skin.BakeMesh(baked,true);mesh=baked;}
            else{var filter=renderer.GetComponent<MeshFilter>();mesh=filter==null?null:filter.sharedMesh;}
            if(mesh==null)continue;
            if(!mesh.isReadable){if(found)bounds.Encapsulate(renderer.bounds);else{bounds=renderer.bounds;found=true;}continue;}
            mesh.GetVertices(vertices);var world=renderer.localToWorldMatrix;
            foreach(var vertex in vertices){
                var p=world.MultiplyPoint3x4(vertex);
                if(found)bounds.Encapsulate(p);else{bounds=new Bounds(p,Vector3.zero);found=true;}
            }
        }
        if(baked!=null)Destroy(baked);v.measured=found;v.measuredBounds=bounds;return found;
    }
    public bool TryGetMotionMatch(string actorId,out MotionMatchState state)
    {
        state=default(MotionMatchState);
        if(!actors.TryGetValue(actorId??"",out var view) || view.motionState.candidateCount==0)return false;
        state=view.motionState;return true;
    }
    public string[] PoseJointsForActor(string id) => actors.TryGetValue(id??"",out var view)?view.poseRig.names:Array.Empty<string>();
    public bool HasTerrainLegs(string id)=>actors.TryGetValue(id??"",out var view) && view.terrainFeet.Available;
    public bool HasPortraitControls(string id)=>actors.TryGetValue(id??"",out var view) && view.portrait.Available;
    public bool TryGetPoseJoint(string id,string joint,out Vector3 position,out Quaternion rotation)
    {
        position=Vector3.zero;rotation=Quaternion.identity;
        return actors.TryGetValue(id??"",out var view) && view.poseRig.GetWorld(joint,out position,out rotation);
    }

    public bool TrySolveHandIK(string id, string handJoint, Vector3 targetWorldPos,
        out string upperId, out Vector3 upperDeg, out string midId, out Vector3 midDeg)
    {
        upperId = midId = null;
        upperDeg = midDeg = Vector3.zero;
        if (!actors.TryGetValue(id ?? "", out var view)) return false;
        bool left = handJoint == "LeftHand";
        if (!left && handJoint != "RightHand") return false;
        upperId = left ? "LeftUpperArm" : "RightUpperArm";
        midId = left ? "LeftForearm" : "RightForearm";
        // 退化兜底仅需角色后方向量，肘部沿自身铰链轴弯折，不扭手腕、零魔数
        return view.poseRig.SolveTwoBoneIK(upperId, midId, handJoint, targetWorldPos, -view.root.transform.forward, false, out upperDeg, out midDeg, out _);
    }

    public bool TrySolvePelvisIK(string id, Vector3 pelvisOffsetLocal,
        out Vector3 lThigh, out Vector3 lShin, out Vector3 lFoot,
        out Vector3 rThigh, out Vector3 rShin, out Vector3 rFoot)
    {
        lThigh = lShin = lFoot = rThigh = rShin = rFoot = Vector3.zero;
        return actors.TryGetValue(id ?? "", out var view) &&
               view.poseRig.SolvePelvisWithPlantedFeet(pelvisOffsetLocal, out lThigh, out lShin, out lFoot, out rThigh, out rShin, out rFoot);
    }

    // 诊断用：取某个演员某根骨头（按角色名，如 Head/Neck/Chest）的世界朝向。
    public bool TryGetBoneRotation(string actorId, string role, out Quaternion world)
    {
        world = Quaternion.identity;
        if (!actors.TryGetValue(actorId ?? "", out var view)) return false;
        var bone = view.SourceJoint(role);
        if (bone == null) return false;
        world = bone.rotation;
        return true;
    }

    // ---------- 导演多视角观察机位（不改工程电影镜头，保留实景，用于拖摄影机图标/反面审片） ----------
    bool directorViewActive;
    Vector3 directorViewPos, directorViewAim;
    float directorViewFocal = 35f;

    public bool DirectorViewActive => directorViewActive;

    public void SetDirectorView(bool active, Vector3 camPos = default, Vector3 camAim = default, float focal = 35f)
    {
        EnsureReady();
        directorViewActive = active;
        if (active)
        {
            directorViewPos = camPos;
            directorViewAim = camAim;
            directorViewFocal = Mathf.Clamp(focal, 18f, 120f);
            if (!poseStudioActive)
                SetCamera(directorViewPos, directorViewAim, directorViewFocal, Vector3.Distance(directorViewPos, directorViewAim), 16f, 0f);
        }
    }

    // ---------- DCC 纯色手 K 摄影棚模式（不改工程镜头与布景，退出自动还原） ----------
    bool poseStudioActive;
    string poseStudioActorId;
    Vector3 poseStudioCamPos, poseStudioCamAim;
    float poseStudioFocal = 45f;
    bool savedFogEnabled;
    readonly List<Renderer> hiddenStudioRenderers = new List<Renderer>();
    Light poseStudioKeyLight, poseStudioRimLight;

    public bool PoseStudioActive => poseStudioActive;

    public void SetPoseStudioView(bool active, string focusActorId = null, Vector3 camPos = default, Vector3 camAim = default, float focal = 45f)
    {
        EnsureReady();
        if (active)
        {
            bool entering = !poseStudioActive || poseStudioActorId != focusActorId;
            poseStudioActive = true;
            poseStudioActorId = focusActorId;
            poseStudioCamPos = camPos;
            poseStudioCamAim = camAim;
            poseStudioFocal = Mathf.Clamp(focal, 18f, 120f);

            if (entering)
            {
                RestoreStudioHiddenRenderers();
                savedFogEnabled = RenderSettings.fog;
                RenderSettings.fog = false;

                // 仅保留当前手 K 角色的网格，隐藏杂乱背景、雨雪和无关道具
                Transform keepRoot = actors.TryGetValue(focusActorId ?? "", out var focusView) ? focusView.root.transform : null;
                foreach (var r in FindObjectsOfType<Renderer>())
                {
                    if (r == null || !r.enabled) continue;
                    if (keepRoot != null && (r.transform == keepRoot || r.transform.IsChildOf(keepRoot))) continue;
                    r.enabled = false;
                    hiddenStudioRenderers.Add(r);
                }
                EnsurePoseStudioLights();
                if (poseStudioKeyLight != null) poseStudioKeyLight.enabled = true;
                if (poseStudioRimLight != null) poseStudioRimLight.enabled = true;
            }

            FilmCamera.clearFlags = CameraClearFlags.SolidColor;
            FilmCamera.backgroundColor = new Color(0.145f, 0.160f, 0.192f, 1f);
            SetCamera(poseStudioCamPos, poseStudioCamAim, poseStudioFocal, Vector3.Distance(poseStudioCamPos, poseStudioCamAim), 16f, 0f);
        }
        else if (poseStudioActive)
        {
            poseStudioActive = false;
            poseStudioActorId = null;
            RestoreStudioHiddenRenderers();
            RenderSettings.fog = savedFogEnabled;
            if (poseStudioKeyLight != null) poseStudioKeyLight.enabled = false;
            if (poseStudioRimLight != null) poseStudioRimLight.enabled = false;
            FilmCamera.clearFlags = CameraClearFlags.Skybox;
        }
    }

    void RestoreStudioHiddenRenderers()
    {
        foreach (var r in hiddenStudioRenderers) if (r != null) r.enabled = true;
        hiddenStudioRenderers.Clear();
    }

    void EnsurePoseStudioLights()
    {
        if (poseStudioKeyLight == null)
        {
            var go = new GameObject("手K摄影棚主光");
            go.transform.SetParent(transform, false);
            go.transform.rotation = Quaternion.Euler(36f, -32f, 0f);
            poseStudioKeyLight = go.AddComponent<Light>();
            poseStudioKeyLight.type = LightType.Directional;
            poseStudioKeyLight.color = new Color(1f, 0.98f, 0.95f);
            poseStudioKeyLight.intensity = 1.35f;
            poseStudioKeyLight.shadows = LightShadows.None;
        }
        if (poseStudioRimLight == null)
        {
            var go = new GameObject("手K摄影棚轮廓光");
            go.transform.SetParent(transform, false);
            go.transform.rotation = Quaternion.Euler(22f, 148f, 0f);
            poseStudioRimLight = go.AddComponent<Light>();
            poseStudioRimLight.type = LightType.Directional;
            poseStudioRimLight.color = new Color(0.76f, 0.86f, 1f);
            poseStudioRimLight.intensity = 0.85f;
            poseStudioRimLight.shadows = LightShadows.None;
        }
    }
    public string ActiveStanceForActor(string id)=>actors.TryGetValue(id??"",out var v) && v.upperBodyLayer!=null?v.upperBodyLayer.ActiveStance:"unarmed";
    public Vector3 ReadJointAnatomicalEuler(string id,string joint)=>actors.TryGetValue(id??"",out var v)?v.poseRig.ReadAnatomicalEuler(joint):Vector3.zero;
    public bool TryGetFootLockState(string id,out Vector3 leftAnkle,out Vector3 rightAnkle,out Vector2 pinWeights,out Vector2 stanceSkate)
    {
        leftAnkle=rightAnkle=Vector3.zero;pinWeights=stanceSkate=Vector2.zero;
        if(!actors.TryGetValue(id??"",out var v) || !v.terrainFeet.Available)return false;
        leftAnkle=v.terrainFeet.LeftAnkleWorld;rightAnkle=v.terrainFeet.RightAnkleWorld;
        pinWeights=v.terrainFeet.PinWeights;stanceSkate=v.terrainFeet.LastStanceSkate;
        return true;
    }
    public bool GetActorFacing(string id,out Vector3 forward,out Vector3 head)
    {
        forward=Vector3.forward;head=Vector3.zero;
        if(!actors.TryGetValue(id??"",out var view))return false;
        forward=view.root.transform.forward;head=view.AimPoint;return true;
    }
    public void Prepare(DirectorProject project)
    {
        combatPaths.Clear();fightDirty=true;
        groundSet=GetComponent<SetDesigner>();
        EnsureReady();
        var retained = new HashSet<string>();
        // 所有作者事务与载入都经过 Prepare。动作、路点或项目变化后重建受影响演员的模拟历史。
        foreach(var view in actors.Values)view.secondary?.Invalidate();
        externalCatalog.Clear();
        if(project.importedCast!=null)foreach(var cfg in project.importedCast)externalCatalog[cfg.asset]=cfg;
        foreach (CastActor actor in project.actors)
        {
            if(ImportedCastGlb.Has(actor.asset)){
                if(!externalCatalog.TryGetValue(actor.asset,out var cfg))continue;
                retained.Add(actor.id);
                string signature=JsonUtility.ToJson(cfg);
                if(actors.TryGetValue(actor.id,out var previous) && previous.mappingSignature==signature){
                    previous.ApplyParts(actor);continue;
                }
                var dynamicEntry=ScriptableObject.CreateInstance<CastActorAsset>();dynamicEntry.actorKey=cfg.asset;
                ActorView loadedView;
                try {loadedView=new ActorView(dynamicEntry,transform,actor.name,cfg);}
                catch {Destroy(dynamicEntry);throw;}
                if(previous!=null)previous.Dispose();
                loadedView.ApplyParts(actor);actors[actor.id]=loadedView;continue;
            }
            if (!library.TryGetValue(actor.asset ?? "", out var asset)) continue;
            retained.Add(actor.id);
            if (actors.TryGetValue(actor.id, out var view) && view.asset == asset) continue;
            if (view != null) view.Dispose();
            actors[actor.id] = new ActorView(asset, transform, actor.name);
        }
        foreach (string id in new List<string>(actors.Keys))
            if (!retained.Contains(id)) { actors[id].Dispose(); actors.Remove(id); }
        foreach(var view in actors.Values){
            view.retarget.Prepare(project);view.terrainMocap.Prepare(project,groundSet);
        }
    }
    string previewActorId, previewFightId;
    ActionCue previewCue;
    float previewTime;

    public void BeginActionPreview(string actorId, string clip, ActionRegion region)
    {
        if (previewActorId != actorId || previewFightId != null || previewCue == null || previewCue.clip != clip) previewTime = 0f;
        previewActorId = actorId;
        previewFightId = null;
        if (previewCue == null) previewCue = new ActionCue();
        previewCue.clip = clip;
        previewCue.region = region;
        previewCue.layerWeight = 1f;
        previewCue.speed = 1f;
        previewCue.blend = 0;
        previewCue.start = 0;
        previewCue.length = 100000;
    }

    public void BeginFightPreview(string actorId, string moveId)
    {
        if (previewActorId != actorId || previewFightId != moveId) previewTime = 0f;
        previewActorId = actorId;
        previewFightId = moveId;
        previewCue = null;
    }

    public void ClearActionPreview()
    {
        previewActorId = null;
        previewFightId = null;
        previewCue = null;
        previewTime = 0f;
    }

    public float ActionPreviewSeconds(string actorId, string clip)
    {
        if (!actors.TryGetValue(actorId ?? "", out var view)) return 2f;
        float seconds = CombatClipDuration(view, clip);
        return seconds > 0.05f ? seconds : 2f;
    }

    float FightPreviewSeconds()
    {
        if (string.IsNullOrEmpty(previewFightId) || !actors.TryGetValue(previewActorId ?? "", out var view)) return 1f;
        var move = FightLibrary.Find(previewFightId);
        if (move == null) return 1f;
        try { return Mathf.Max(0.2f, view.FightClipFor(move).duration); }
        catch { return 1f; }
    }

    public void TickActionPreview()
    {
        if (previewCue == null && string.IsNullOrEmpty(previewFightId)) return;
        float duration = string.IsNullOrEmpty(previewFightId)
            ? ActionPreviewSeconds(previewActorId, previewCue.clip)
            : FightPreviewSeconds();
        previewTime += Time.unscaledDeltaTime;
        if (previewTime >= duration) previewTime %= duration;
    }

    public void Evaluate(DirectorProject project, int frame)
    {
        SyncGear(project);
        EvaluateBodyAndFace(project,frame);
        ApplyGazeDirections(project,frame,null);
        ApplyJointShapes(project);
        PlaceGear(project);
    }
    void EvaluateBodyAndFace(DirectorProject project,int frame,bool performHandoffs=false)
    {
        // 道具/技能轨的眼睛：隐藏战斗时，交接与战斗姿态都不应用。
        if(project.hideFx)performHandoffs=false;
        EnsureReady();
        gazeTargets.Clear();
        foreach (CastActor actor in project.actors)
        {
            if (!actors.TryGetValue(actor.id, out var view)) continue;
            view.RestoreCapturePreview();
            view.correctiveRig?.Restore();
            view.RestoreMouth();
            view.RestoreCapture();
            if(actor.secondary!=null && actor.secondary.Count>0)
                view.Secondary.Ensure(project,actor,frame,f=>SampleBody(project,actor,view,f));
            SampleBody(project,actor,view,frame);
            if(performHandoffs)ApplyActiveExchangeBodies(project,actor,view,frame);
            if(performHandoffs)ApplyCombatPose(project,actor,view,frame,true);
            // 物理模拟已由 Ensure 烘焙到当前帧；这里把该帧的相对旋转写回骨链，否则头发/衣摆不会动。
            if(actor.secondary!=null && actor.secondary.Count>0)
                view.Secondary.Apply(frame);
            // 主轨眼睛：隐藏整个演员（不渲染，但骨骼仍在，镜头跟踪与对视不受影响）。
            if(view.root!=null && view.root.activeSelf==actor.hidden)view.root.SetActive(!actor.hidden);
        }
        if(performHandoffs)ApplyPartnerLoads(project,frame);
        foreach(var pair in actors)gazeTargets[pair.Key]=pair.Value.AimPoint;
        // 在转头前保存对手眼睛与当前镜位，互看时两个演员都读取同一帧的身体姿态。
        EvaluateCamera(project, frame);
        gazeTargets[CameraGazeTarget]=FilmCamera.transform.position;
        foreach (CastActor actor in project.actors)
            if (actors.TryGetValue(actor.id, out var view)){
                if(!actor.IsSubTrackMuted("face")){ApplyFace(actor, view, frame);FightActingFace(project,actor,view,frame);view.ApplyCapture(actor.faceCurves,frame);}
                if(!actor.IsSubTrackMuted("speech"))ApplyLips(project,actor,view,frame);
                view.secondary?.Apply(frame);
            }
    }
    readonly Dictionary<string,Vector3> partnerLoads=new Dictionary<string,Vector3>();
    void ApplyPartnerLoads(DirectorProject project,int frame)
    {
        partnerLoads.Clear();
        if(project.contacts==null)return;
        foreach(var cue in project.contacts){
            if(!cue.actorTarget || !cue.orientToSurface || cue.partnerLoad==0 || cue.actor==cue.target)continue;
            float contact=Mathf.Clamp01(cue.LoadWeightAt(frame));
            if(contact<=0 || !Arm(cue.actor,cue.hand,out var hand) || !Arm(cue.target,cue.targetHand,out var other))continue;

            // 两个身体已取到同一作品帧。对手移出臂展后不再传力，两条手部约束也不会让身体倾两次。
            float reach=hand.Reach;
            float distance=Vector3.Distance(hand.shoulder.position,other.Palm);
            float available=1-Mathf.SmoothStep(0,1,Mathf.InverseLerp(reach*.92f,reach*1.04f,distance));
            var away=Vector3.ProjectOnPlane(actors[cue.actor].root.transform.position-
                                            actors[cue.target].root.transform.position,Vector3.up).normalized;
            var force=away*(Mathf.Clamp(cue.partnerLoad,-1,1)*available);
            AddLoad(cue.actor,force*contact);
            AddLoad(cue.target,force*(contact*contact));
        }
        foreach(var pair in partnerLoads){
            var view=actors[pair.Key];
            float weight=Mathf.Min(1,pair.Value.magnitude);
            if(weight<=0)continue;
            var direction=pair.Value.normalized;
            view.terrainFeet.LeanOnFeet(direction,weight);
            var axis=Vector3.Cross(Vector3.up,direction);
            var spine=view.poseRig.Bone("Spine");var chest=view.poseRig.Bone("Chest");
            // 满幅时躯干倾八度，分到胸腰两节。原动捕的背弓与转肩仍随时间线变化。
            if(spine!=null)spine.rotation=Quaternion.AngleAxis((chest==null?8f:3f)*weight,axis)*spine.rotation;
            if(chest!=null)chest.rotation=Quaternion.AngleAxis((spine==null?8f:5f)*weight,axis)*chest.rotation;
        }
    }
    void AddLoad(string actor,Vector3 force)
    {
        partnerLoads.TryGetValue(actor,out var previous);
        partnerLoads[actor]=previous+force;
    }
    void SampleBody(DirectorProject project,CastActor actor,ActorView view,int frame)
    {
        bool preview = previewActorId == actor.id && (previewCue != null || !string.IsNullOrEmpty(previewFightId));
        view.actionPreview = preview ? previewCue : null;
        view.previewFightId = preview ? previewFightId : null;
        view.actionPreviewTime = previewTime;
        if (preview)
        {
            view.fightPose = null;
                RecordedRoute(actor, frame, project.fps, out var stay, out float faceYaw);
            view.root.transform.localScale = Vector3.one * actor.Scale;
            view.root.transform.SetPositionAndRotation(stay, Quaternion.Euler(0, faceYaw, 0));
            view.Sample(actor, frame, project.fps, 0, project);
            return;
        }
        SetCombatActions(project,actor,view,frame);
        RecordedRoute(actor,frame,project.fps,out var pos,out float yaw);
        var combatShift=Quaternion.Euler(0,yaw,0)*view.combatTravel;
        pos+=combatShift;
        float manualLeg=ManualLegPoseWeight(actor,frame);
        if(FightRoot(project,actor,view,frame,ref pos,ref yaw)){
            view.root.transform.localScale=Vector3.one*actor.Scale;
            view.root.transform.SetPositionAndRotation(pos,Quaternion.Euler(0,yaw,0));
            view.Sample(actor,frame,project.fps,0,project);
            view.ApplyFightLegs();
            FightActingBody(project,actor,view,frame);
            view.ApplyManualPose(actor,frame);
            return;
        }
        var ground=new StageWalkGround(project.StageAt(frame),groundSet,frame);
        float support=ground.RootHeight(actor,project.fps,pos,view.terrainFeet.FootSupportRadius,out bool onModule);pos.y+=support;
        view.root.transform.localScale=Vector3.one*actor.Scale;
        view.root.transform.SetPositionAndRotation(pos,Quaternion.Euler(0,yaw,0));
        RecordedRoute(actor,frame+1,project.fps,out var next,out _);
        next+=combatShift;
        // 平台升降时，演员仍按路点的水平速度选择待机或走跑。
        if(actor.terrainFollow)next.y=pos.y;
        float speed=Vector3.Distance(pos,next)*project.fps;
        view.Sample(actor,frame,project.fps,speed,project);
        if(!actor.keepSourceFeet){
            if(actor.terrainFollow && !view.terrainMocap.FittedWalkingFeet){
                Vector3 stride=Vector3.zero;
                if(ground.HasModules && actor.path.Count>0){
                    // 用走位轨上约四分之一秒的水平行距估计一步范围。静止演员只使用脚掌下方的接触面。
                    int span=Mathf.Max(1,Mathf.RoundToInt(project.fps*.125f));
                    RecordedRoute(actor,Mathf.Max(0,frame-span),project.fps,out var behind,out _);
                    RecordedRoute(actor,frame+span,project.fps,out var ahead,out _);
                    stride=Vector3.ProjectOnPlane(ahead-behind,Vector3.up);
                    stride=Vector3.ClampMagnitude(stride,view.terrainFeet.FootSupportRadius*14);
                }
                float recordedWeight=(view.terrainMocap.UsingSavedWalk || view.terrainMocap.LegacyBlend<1f)?1f-view.terrainMocap.LegacyBlend:0f;
                view.terrainFeet.Apply(ground,support,onModule,stride,view.leftSupportOffset,view.rightSupportOffset,
                    view.footSupportWeight,view.footCaptureWeight,view.footClearance,recordedWeight*(1f-manualLeg));
            }
            // 原地站立/待机/原地出招忠实播原动画；仅在导演手排走位发生实际位移时介入防滑步。
            if(!view.terrainMocap.UsingSavedWalk && speed>=.04f){
                view.terrainFeet.ApplyAntiSkate(frame,project.fps,ground,pos.y,speed,
                    view.motionState.leftContact,view.motionState.rightContact,manualLeg);
            }else{
                view.terrainFeet.ClearAntiSkate();
            }
        }
        view.ApplyManualPose(actor,frame);
    }
    static float ManualLegPoseWeight(CastActor actor,int frame)
    {
        if(actor?.poses==null || actor.IsLayerMuted(3) || actor.IsSubTrackMuted("pose"))return 0f;
        float w=0f;
        foreach(var key in actor.poses){
            if(key.joints==null)continue;
            float prox = Mathf.Clamp01(1f - Mathf.Abs(frame - key.start) / ActorPoseRig.SmoothFalloffFrames);
            if(prox <= 0f && (frame < key.start || frame >= key.start + key.Length))continue;
            foreach(var j in key.joints){
                string n=j.joint??"";
                if(n.EndsWith("Thigh",StringComparison.Ordinal)||n.EndsWith("Shin",StringComparison.Ordinal)||n.EndsWith("Foot",StringComparison.Ordinal))
                    w=Mathf.Max(w, Mathf.Max(prox, key.JointWeight(j,frame)));
            }
        }
        return Mathf.Clamp01(w);
    }
    internal static void RecordedRoute(CastActor actor,int frame,int fps,out Vector3 pos,out float yaw)
    {
        // 行走子轨被隐藏：不走位，停在演员基础位置（连已求解的步态也不播）。
        if(actor.IsSubTrackMuted("route")){pos=actor.position;yaw=actor.yaw;return;}
        if(SolvedWalk.TrySample(actor,frame,fps,out var sample)){pos=sample.root;yaw=sample.yaw;return;}
        Route(actor,frame,out pos,out yaw);
    }
    internal static void Route(CastActor actor, int frame, out Vector3 pos, out float yaw)
    {
        pos=actor.position; yaw=actor.yaw;
        if(actor.IsSubTrackMuted("route"))return;
        MoveKey left=null, right=null;
        foreach (var key in actor.path)
        {
            if (key.frame <= frame && (left==null || key.frame >= left.frame)) left=key;
            if (key.frame > frame && (right==null || key.frame < right.frame)) right=key;
        }
        if (left==null) return;
        pos=left.position; yaw=left.yaw;
        if (right==null) return;
        int span=right.frame-left.frame;
        float t=(frame-left.frame)/(float)span;
        if(actor.continuousRoute){
            MoveKey previous=null,next=null;
            foreach(var key in actor.path){
                if(key.frame<left.frame && (previous==null || key.frame>=previous.frame))previous=key;
                if(key.frame>right.frame && (next==null || key.frame<=next.frame))next=key;
            }
            float Duration(MoveKey a,MoveKey b)=>b.frame-a.frame;
            float Blend(float a,float b,float first,float last)=>a+t*t*(3-2*t)*(b-a)+
                span*t*(1-t)*((1-t)*first-t*last);
            float Tangent(float a,float b,float leftSpan,float rightSpan){
                if(a*b<=0f)return 0f;
                float w1=2*rightSpan+leftSpan,w2=rightSpan+2*leftSpan;
                return (w1+w2)/(w1/a+w2/b);
            }
            float Channel(float a,float b,float prevDelta,float nextDelta){
                float slope=(b-a)/span;
                float m0=previous==null?0f:Tangent(prevDelta/Duration(previous,left),slope,Duration(previous,left),span);
                float m1=next==null?0f:Tangent(slope,nextDelta/Duration(right,next),span,Duration(right,next));
                return Blend(a,b,m0,m1);
            }
            for(int axis=0;axis<3;axis++){
                float a=left.position[axis],b=right.position[axis];
                pos[axis]=Channel(a,b,previous!=null?a-previous.position[axis]:0f,next!=null?next.position[axis]-b:0f);
            }
            yaw=Channel(left.yaw,left.yaw+Mathf.DeltaAngle(left.yaw,right.yaw),
                previous!=null?Mathf.DeltaAngle(previous.yaw,left.yaw):0f,next!=null?Mathf.DeltaAngle(right.yaw,next.yaw):0f);
            return;
        }
        if(right.ease)t=Mathf.SmoothStep(0,1,t);
        pos=Vector3.Lerp(left.position,right.position,t);yaw=Mathf.LerpAngle(left.yaw,right.yaw,t);
    }
    void ApplyFace(CastActor actor, ActorView view, int frame)
    {
        // 表情子轨被隐藏：不应用任何表情关键帧。
        if(actor.IsSubTrackMuted("face")){ if(view.externalRig==null)view.Face(0,0,0,0); return; }
        FaceKey left=null, right=null;
        foreach (var key in actor.face)
        {
            if (key.frame<=frame && (left==null || key.frame>=left.frame)) left=key;
            if (key.frame>frame && (right==null || key.frame<right.frame)) right=key;
        }
        if(left==null) { if(view.externalRig==null)view.Face(0,0,0,0); return; }
        float t=right==null?0:(float)(frame-left.frame)/(right.frame-left.frame);
        right=right??left;
        t=FaceEase(t);
        if(view.externalRig==null)view.Face(Mathf.Lerp(left.smile,right.smile,t),Mathf.Lerp(left.brow,right.brow,t),
            Mathf.Lerp(left.blink,right.blink,t),Mathf.Lerp(left.mouth,right.mouth,t));
        else view.SourceFace(actor.face,frame);
        // 独立视线轨在持物定位之后求值。这一段保留旧工程存于表情键上的眼神。
        if(actor.gaze!=null && actor.gaze.Count>0)return;
        Vector3? target=null;
        if(!string.IsNullOrEmpty(left.lookAt) && left.lookAt!=actor.id && gazeTargets.TryGetValue(left.lookAt,out var aim))
            target=aim;
        view.Gaze(target,left.eyesOnly,Mathf.Lerp(left.eyeYaw,right.eyeYaw,t),Mathf.Lerp(left.eyePitch,right.eyePitch,t));
    }
    readonly CameraKey currentCamera = new CameraKey();
    // 漫游取景的临时机位：导演环绕/平移/推拉只改动这里，不落键；显式写 K 时才变成镜头关键帧。
    CameraKey pendingCamera;
    internal bool HasPendingCamera=>pendingCamera!=null;
    internal CameraKey PendingCamera=>pendingCamera;
    internal void SetPendingCamera(CameraKey camera){pendingCamera=camera;}
    internal void ClearPendingCamera(){pendingCamera=null;}
    internal void ApplyPendingCamera()
    {
        if(pendingCamera==null)return;
        SetCamera(pendingCamera.position,pendingCamera.aim,pendingCamera.focal,pendingCamera.focus,pendingCamera.aperture,pendingCamera.roll);
    }
    // 面部特写机位：调特写材质时临时把画面推到演员脸上；不改工程镜头，清除后自动回到原机位。
    string faceCloseUpActor;
    internal void SetFaceCloseUp(string id){faceCloseUpActor=id;}
    internal void ClearFaceCloseUp(){faceCloseUpActor=null;}
    internal bool FaceCloseUpActive=>!string.IsNullOrEmpty(faceCloseUpActor);
    void EvaluateCamera(DirectorProject project,int frame)
    {
        if(poseStudioActive){
            FilmCamera.clearFlags=CameraClearFlags.SolidColor;
            FilmCamera.backgroundColor=new Color(0.145f,0.160f,0.192f,1f);
            SetCamera(poseStudioCamPos,poseStudioCamAim,poseStudioFocal,Vector3.Distance(poseStudioCamPos,poseStudioCamAim),16f,0f);
            return;
        }
        if(directorViewActive){
            SetCamera(directorViewPos,directorViewAim,directorViewFocal,Vector3.Distance(directorViewPos,directorViewAim),16f,0f);
            return;
        }
        // 面部特写：调特写材质时临时把画面推到演员脸上（不改工程镜头，清除后自动回到原机位）。
        if(!string.IsNullOrEmpty(faceCloseUpActor) && actors.TryGetValue(faceCloseUpActor,out var fa) && fa.head!=null){
            var head=fa.head.position;
            var facing=fa.root.transform.forward;facing.y=0;
            if(facing.sqrMagnitude<.0001f)facing=Vector3.forward;
            facing.Normalize();
            var camPos=head+facing*.72f+Vector3.up*.04f;
            SetCamera(camPos,head+Vector3.up*.02f,58f,Vector3.Distance(camPos,head),5.6f,0f);
            return;
        }
        var shot=project.ShotAt(frame);
        bool fightShot=shot==null?project.shots.Count==0:shot.auto=="fight";
        if(fightShot && project.fight!=null && project.fight.Count>0 && FightCameraSample(project,frame,currentCamera)){
            SetCamera(currentCamera.position,currentCamera.aim,currentCamera.focal,currentCamera.focus,currentCamera.aperture,currentCamera.roll);return;
        }
        SampleCamera(shot,frame,currentCamera);
        if(pendingCamera!=null){
            // 漫游未落键：仅在同一帧有效；跳帧或播放时丢弃，回到已落键的机位。
            if(pendingCamera.frame!=frame)pendingCamera=null;
            else{
                SetCamera(pendingCamera.position,pendingCamera.aim,pendingCamera.focal,pendingCamera.focus,pendingCamera.aperture,pendingCamera.roll);
                return;
            }
        }
        var aim=currentCamera.aim;
        if(shot!=null && TryCameraTarget(shot.target,out var target))aim=target+currentCamera.targetOffset;
        SetCamera(currentCamera.position,aim,currentCamera.focal,currentCamera.focus,currentCamera.aperture,currentCamera.roll);
    }
    internal bool TryCameraTarget(string id,out Vector3 point)
    {
        if(!string.IsNullOrEmpty(id) && actors.TryGetValue(id,out var target)){point=target.AimPoint;return true;}
        point=Vector3.zero;return false;
    }
    // 视口新增关键帧与回放读取相同的插值结果。镜头播放复用 currentCamera，无逐帧分配。
    internal static void SampleCamera(FilmShot shot,int frame,CameraKey sample)
    {
        sample.frame=frame;
        if(shot==null || shot.keys.Count==0){
            sample.position=new Vector3(3,2,-8);sample.aim=new Vector3(0,1,1);sample.focal=40;sample.focus=6;sample.aperture=5.6f;
            sample.roll=0;sample.targetOffset=Vector3.zero;sample.ease=true;return;
        }
        CameraKey a=null,b=null;
        foreach(var key in shot.keys)
        {
            if(key.frame<=frame && (a==null||key.frame>=a.frame)) a=key;
            if(key.frame>frame && (b==null||key.frame<b.frame)) b=key;
        }
        a=a??b; b=b??a;
        float t=a.frame==b.frame?0:Mathf.Clamp01((float)(frame-a.frame)/(b.frame-a.frame));
        if(b.ease)t=Mathf.SmoothStep(0,1,t);
        var pos=Vector3.Lerp(a.position,b.position,t);
        if(a!=b && a.bezierMove)
        {
            float u=1-t;
            pos=u*u*u*a.position+3*u*u*t*(a.position+a.outHandle)+3*u*t*t*(b.position+b.inHandle)+t*t*t*b.position;
        }
        sample.position=pos;sample.aim=Vector3.Lerp(a.aim,b.aim,t);
        sample.focal=Mathf.Lerp(a.focal,b.focal,t);sample.focus=Mathf.Lerp(a.focus,b.focus,t);
        sample.aperture=Mathf.Lerp(a.aperture,b.aperture,t);sample.roll=Mathf.LerpAngle(a.roll,b.roll,t);
        sample.targetOffset=Vector3.Lerp(a.targetOffset,b.targetOffset,t);sample.ease=b.ease;
    }
    void SetCamera(Vector3 pos, Vector3 aim,float focal,float focus,float aperture,float roll)
    {
        var direction=aim-pos;
        if(direction.sqrMagnitude<0.000001f) direction=Vector3.forward;
        var up=Mathf.Abs(Vector3.Dot(direction.normalized,Vector3.up))>.999f?Vector3.forward:Vector3.up;
        FilmCamera.transform.SetPositionAndRotation(pos,Quaternion.LookRotation(direction,up)*Quaternion.Euler(0,0,roll));
        FilmCamera.focalLength=Mathf.Max(1,focal);
        FilmCamera.focusDistance=Mathf.Max(.001f,focus);
        FilmCamera.nearClipPlane=Mathf.Clamp(FilmCamera.focusDistance*.05f,.0005f,.05f);
        FilmCamera.farClipPlane=Mathf.Max(300,FilmCamera.focusDistance*4);
        FilmCamera.aperture=Mathf.Clamp(aperture,.7f,32);
    }
    void OnDestroy() { ReleaseMotionPictures(); foreach(var actor in actors.Values) actor.Dispose(); }

    sealed partial class ActorView
    {
        public readonly CastActorAsset asset;
        public readonly GameObject root;
        public readonly Renderer[] visible;
        public readonly Transform head;
        public Vector3 AimPoint { get {
            if(face!=null)return face.transform.TransformPoint(new Vector3(0,.48f,.30f));
            if(leftEye!=null && rightEye!=null)return (leftEye.position+rightEye.position)*.5f;
            return head!=null?head.TransformPoint(headAimLocal):root.transform.position+Vector3.up*1.4f;
        } }
        readonly PlayableGraph graph;
        readonly AnimationLayerMixerPlayable layers;
        readonly ClipLayer body;
        readonly ClipLayer[] regionLayers=new ClipLayer[ActionRegions.Count];
        readonly AvatarMask[] runtimeMasks=new AvatarMask[ActionRegions.Count];
        readonly ActionRegions regions;
        readonly Transform animationRoot;
        public readonly ActorPoseRig poseRig;
        public readonly ActorTerrainFeet terrainFeet;
        public readonly ActorPortrait portrait;
        public ActorMeshPart[] parts=Array.Empty<ActorMeshPart>();
        public void ApplyParts(CastActor actor){
            foreach(var part in parts){
                bool on=actor.partSource!=actor.asset||actor.hiddenParts==null||!actor.hiddenParts.Contains(part.node);
                foreach(var renderer in part.renderers)renderer.enabled=on;
            }
        }
        public bool measured;
        public Bounds measuredBounds;
        GameObject sourceModel;
        public ActorSecondaryMotion secondary;
        public ActorSecondaryMotion Secondary=>secondary??(secondary=new ActorSecondaryMotion(sourceModel,poseRig));
        internal readonly ActorUpperBodyLayer upperBodyLayer;
        public readonly ImportedActorRig externalRig;
        public readonly ImportedActorAnimation externalAnimation;
        public readonly string mappingSignature;
        public MotionMatchState motionState;
        readonly SkinnedMeshRenderer face;
        readonly Transform leftEye,rightEye;
        public bool HasEyes=>(eyeLook==null||!eyeLook.expressions) && (leftEye!=null||rightEye!=null);
        public Transform SourceJoint(string role)=>role=="LeftEye"?leftEye:role=="RightEye"?rightEye:poseRig.Bone(role);
        readonly List<FaceChannel> channels=new List<FaceChannel>();
        readonly Dictionary<string,List<FaceChannel>> rawShapes=new Dictionary<string,List<FaceChannel>>();
        struct FaceChannel{public SkinnedMeshRenderer renderer;public int shape,channel;}
        Vector3 headAimLocal;
        Quaternion rawHead,rawLeftEye,rawRightEye;
        readonly Quaternion headAxis,leftEyeAxis,rightEyeAxis;
        readonly VrmEyeLook eyeLook;
        bool evaluated;
        internal ActionCue actionPreview;
        internal string previewFightId;
        internal float actionPreviewTime;
        // 用 VRM 人形骨骼推导模型真实正面：明显朝 -Z（如 VRoid 早期样本）时补 180°，玩家无需手动校准。
        static bool DetectModelFacing(ImportedCastInstance instance,out float yaw)
        {
            yaw=0f;
            var digits=instance.humanDigits;
            if(digits==null)return false;
            Transform Find(params string[] keys){foreach(var k in keys)if(digits.TryGetValue(k,out var t)&&t!=null)return t;return null;}
            var hips=Find("hips");var head=Find("head");
            var left=Find("leftUpperArm","leftShoulder");var right=Find("rightUpperArm","rightShoulder");
            if(hips==null||head==null||left==null||right==null)return false;
            var basis=instance.Root.transform;
            Vector3 Local(Transform t)=>basis.InverseTransformPoint(t.position);
            Vector3 up=Local(head)-Local(hips);
            Vector3 across=Local(right)-Local(left);
            if(up.sqrMagnitude<1e-6f||across.sqrMagnitude<1e-6f)return false;
            Vector3 front=Vector3.Cross(across,up);front.y=0f;
            if(front.sqrMagnitude<1e-6f)return false;
            front.Normalize();
            if(front.z<-0.5f){yaw=180f;return true;}
            if(front.z>0.5f){yaw=0f;return true;}
            return false;
        }
        public ActorView(CastActorAsset entry,Transform parent,string name,ImportedActorSettings imported=null)
        {
            asset=entry; root=new GameObject(name);root.transform.SetParent(parent,false);
            GameObject model;Transform[] bones;
            if(imported!=null){
                // 单独放一层朝向校准，源动画重置节点时仍保留导演选定的正面。
                var alignment=new GameObject("模型朝向");alignment.transform.SetParent(root.transform,false);
                alignment.transform.localScale=Vector3.one*(imported.scale>0?imported.scale:1);
                ImportedCastInstance instance;
                try{instance=ImportedCastGlb.Instantiate(imported.asset,alignment.transform);}
                catch{UnityEngine.Object.Destroy(root);throw;}
                // 未手动校准时，按 VRM 人形骨骼自动判定正面，玩家无需操心模型自身朝 -Z 的偏差。
                float alignmentYaw=imported.yaw;
                if(alignmentYaw==0f && DetectModelFacing(instance,out float detected))alignmentYaw=detected;
                alignment.transform.localRotation=Quaternion.Euler(0,alignmentYaw,0);
                eyeLook=instance.eyeLook;
                model=instance.Root;bones=instance.Bones;entry.clips=instance.Clips;
                parts=ActorMeshPart.From(instance);
                mappingSignature=JsonUtility.ToJson(imported);externalRig=new ImportedActorRig(instance,imported);
                poseRig=new ActorPoseRig(root.transform,bones,externalRig);
                head=poseRig.Bone("Head");leftEye=externalRig.Resolve("LeftEye");rightEye=externalRig.Resolve("RightEye");
                regions=new ActionRegions(poseRig);
                externalAnimation=new ImportedActorAnimation(instance,regions);
            }else{
                if(entry.eyeLookProfile!=null)eyeLook=VrmEyeLook.FromSource(JsonUtility.FromJson<VrmEyeLook.Legacy>(entry.eyeLookProfile.text),null);
                model=UnityEngine.Object.Instantiate(entry.model,root.transform);
                model.transform.localRotation=Quaternion.Euler(0,entry.modelYaw,0)*model.transform.localRotation;
                bones=model.GetComponentsInChildren<Transform>(true);
                poseRig=new ActorPoseRig(root.transform,bones);
                regions=new ActionRegions(poseRig);
            }
            if(imported==null)foreach(var t in bones){
                if(t.name.Equals(entry.headBone,StringComparison.OrdinalIgnoreCase))head=t;
                if(t.name==entry.leftEyeBone)leftEye=t;
                if(t.name==entry.rightEyeBone)rightEye=t;
            }
            retarget=new ActorMotionRetarget(poseRig,root.transform,regions);
            terrainFeet=new ActorTerrainFeet(root.transform,poseRig,model);
            upperBodyLayer=new ActorUpperBodyLayer(root.transform,poseRig);
            BindFingerBones(model);
            if(head!=null){
                headAimLocal=head.InverseTransformPoint(head.position+Vector3.up*.12f);
                headAxis=Quaternion.Inverse(head.rotation)*root.transform.rotation;
            }
            if(leftEye!=null)leftEyeAxis=Quaternion.Inverse(leftEye.rotation)*root.transform.rotation;
            if(rightEye!=null)rightEyeAxis=Quaternion.Inverse(rightEye.rotation)*root.transform.rotation;
            foreach(var renderer in model.GetComponentsInChildren<Renderer>(true))
            {
                string mesh=renderer.name.ToLowerInvariant();
                if(imported==null && (mesh.Contains("sword")||mesh.Contains("shield")||mesh.Contains("staff")||mesh.Contains("wand")||
                    (entry.puppetFace && mesh=="knight_head"))) {renderer.enabled=false;continue;}
                if(entry.palette!=null) {
                    var slots=renderer.sharedMaterials;
                    for(int i=0;i<slots.Length;i++)slots[i]=entry.palette;
                    renderer.sharedMaterials=slots;
                }
                if(renderer is SkinnedMeshRenderer skin){
                    skin.updateWhenOffscreen=true;
                    skin.forceMatrixRecalculationPerRender=true;
                    if(externalRig!=null && skin.sharedMesh!=null)for(int shape=0;shape<skin.sharedMesh.blendShapeCount;shape++){
                        string source=skin.sharedMesh.GetBlendShapeName(shape);
                        var channel=new FaceChannel{renderer=skin,shape=shape};
                        if(!rawShapes.TryGetValue(source,out var list))rawShapes[source]=list=new List<FaceChannel>();
                        list.Add(channel);
                        if(externalRig.shapeRoles.TryGetValue(source,out int semantic)){channel.channel=semantic;channels.Add(channel);}
                    }
                    if(entry.facialSuffixes!=null && skin.sharedMesh!=null)
                        for(int shape=0;shape<skin.sharedMesh.blendShapeCount;shape++)
                            for(int c=0;c<entry.facialSuffixes.Length;c++)
                                if(skin.sharedMesh.GetBlendShapeName(shape).EndsWith(entry.facialSuffixes[c],StringComparison.Ordinal))
                                    channels.Add(new FaceChannel{renderer=skin,shape=shape,channel=c});
                    if(head!=null && mesh.EndsWith("_head") && !entry.puppetFace){
                        // 只在角色入场时量一次头部实际网格，特写目标随头骨走。
                        var baked=new Mesh();skin.BakeMesh(baked,true);var v=baked.vertices;
                        if(v.Length>0){
                            var box=new Bounds(skin.transform.TransformPoint(v[0]),Vector3.zero);
                            foreach(var p in v)box.Encapsulate(skin.transform.TransformPoint(p));
                            headAimLocal=head.InverseTransformPoint(box.center+Vector3.up*box.size.y*.025f);
                        }
                        UnityEngine.Object.Destroy(baked);
                    }
                }
            }
            if(entry.puppetFace && entry.faceMesh!=null && head!=null)
            {
                var go=new GameObject("原创表情头像");go.transform.SetParent(head,false);
                go.transform.rotation=root.transform.rotation;
                go.transform.position=head.position;
                // FBX 关节可能带导入缩放，头像网格以模型空间米数制作。
                var scale=go.transform.lossyScale;
                go.transform.localScale=new Vector3(1/Mathf.Abs(scale.x),1/Mathf.Abs(scale.y),1/Mathf.Abs(scale.z));
                face=go.AddComponent<SkinnedMeshRenderer>();face.sharedMesh=entry.faceMesh;
                face.sharedMaterials=entry.faceMaterials;face.updateWhenOffscreen=true;face.forceMatrixRecalculationPerRender=true;
                face.localBounds=entry.faceMesh.bounds;
            }
            visible=model.GetComponentsInChildren<Renderer>(true);
            sourceModel=model;
            portrait=new ActorPortrait(visible,imported!=null);
            if(externalRig!=null)return;
            var animator=model.GetComponentInChildren<Animator>();
            if(animator==null)animator=model.AddComponent<Animator>();
            animator.applyRootMotion=false;animator.cullingMode=AnimatorCullingMode.AlwaysAnimate;
            graph=PlayableGraph.Create("片场演员 "+name);graph.SetTimeUpdateMode(DirectorUpdateMode.Manual);
            animationRoot=animator.transform;
            body=new ClipLayer(graph);
            layers=AnimationLayerMixerPlayable.Create(graph,ActionRegions.Count-1);
            graph.Connect(body.mixer,0,layers,0);layers.SetInputWeight(0,1);
            AnimationPlayableOutput.Create(graph,"蒙皮",animator).SetSourcePlayable(layers);
            graph.Play();
        }
        public void Sample(CastActor actor,int frame,int fps,float metresPerSecond,DirectorProject project=null)
        {
            portrait.Apply(actor.portrait);
            portrait.Skin(actor.portrait);
            measured=false;
            foreach(var hand in grips.Values)hand.Restore();
            secondary?.Restore();
            terrainFeet.Restore();
            poseRig.Restore();
            upperBodyLayer?.Restore();
            if(evaluated && head!=null) head.localRotation=rawHead;
            if(evaluated && leftEye!=null)leftEye.localRotation=rawLeftEye;
            if(evaluated && rightEye!=null)rightEye.localRotation=rawRightEye;
            retarget.Restore();
            SampleTimeline(actor,frame,fps,metresPerSecond);
            RememberPose(project,actor,frame,fps,metresPerSecond);
        }
        internal bool Supports(ActionRegion region)=>regions.Supports(region) ||
            (region==ActionRegion.UpperBody && asset!=null && asset.upperBody!=null);
        ClipLayer Layer(ActionRegion region)
        {
            if(region==ActionRegion.FullBody)return body;
            int index=(int)region;
            if(regionLayers[index]!=null)return regionLayers[index];
            var layer=new ClipLayer(graph);
            graph.Connect(layer.mixer,0,layers,ActionRegions.LayerIndex(region));
            var mask=region==ActionRegion.UpperBody?asset.upperBody:null;
            if(mask==null)mask=runtimeMasks[index]=regions.CreateMask(animationRoot,region);
            layers.SetLayerMaskFromAvatarMask((uint)ActionRegions.LayerIndex(region),mask);
            regionLayers[index]=layer;
            return layer;
        }
        void BeginNativeLayers()
        {
            body.Begin();
            foreach(var layer in regionLayers)layer?.Begin();
        }
        void EvaluateNativeLayers()
        {
            body.End(false);
            for(int i=2;i<regionLayers.Length;i++)
                if(regionLayers[i]!=null)layers.SetInputWeight(ActionRegions.LayerIndex((ActionRegion)i),regionLayers[i].End(true));
            graph.Evaluate(0);
        }
        void SampleNative(CastActor actor,int frame,int fps,float metresPerSecond,bool includeCues)
        {
            if(externalRig!=null){
                externalAnimation.Evaluate(externalRig,frame,fps,metresPerSecond,includeCues?orderedSources:null);
                return;
            }
            BeginNativeLayers();
            string fallback=metresPerSecond>2.3f?"Running_A":metresPerSecond>.04f?"Walking_A":"Idle";
            var baseClip=asset.FindClip(fallback)??asset.FindClip("Idle");
            if(baseClip!=null)body.Add(baseClip,(double)frame/fps,1);
            if(includeCues)foreach(var sample in orderedSources){
                if(sample.external!=null)continue;
                var region=sample.ActiveRegion;
                if(actor.IsSubTrackMuted("action"))continue;
                if(region==ActionRegion.FullBody)motionState.manualOverride=true;
                Layer(region).Add(asset.FindClip(sample.cue.clip),sample.time,sample.weight);
            }
            EvaluateNativeLayers();
        }
        void RememberPose(DirectorProject project,CastActor actor,int frame,int fps,float speed)
        {
            if(head!=null)rawHead=head.localRotation;
            if(leftEye!=null)rawLeftEye=leftEye.localRotation;
            if(rightEye!=null)rawRightEye=rightEye.localRotation;
            // 对战系统（含起手/打完后的战斗架势循环）已有完整上身与双臂动作，绝不再叠加程序化持武欧拉偏置以免双臂二次折弯扭曲。
            if(actionPreview==null && string.IsNullOrEmpty(previewFightId))upperBodyLayer?.Apply(project,actor,frame,fps,speed,grips,fightPose!=null);
            evaluated=true;
        }
        internal void ApplyManualPose(CastActor actor,int frame)
        {
            if(!actor.IsLayerMuted(3) && !actor.IsSubTrackMuted("pose"))poseRig.Apply(actor.poses,frame);
        }
        public void Gaze(Vector3? aim,bool eyesOnly,float yaw,float pitch)
        {
            if(aim.HasValue && head!=null && !eyesOnly){
                // 有眼骨时由头先分担转角，保留对手视线在眼睛里的可见偏移。
                float share=leftEye!=null && rightEye!=null?.62f:1f;
                Turn(head,headAxis,aim,0,0,share,55,25);
            }
            if(HasEyes && (aim.HasValue || yaw!=0 || pitch!=0)){
                if(leftEye!=null)Turn(leftEye,leftEyeAxis,aim,yaw,pitch,1,32,21,eyeLook,true);
                if(rightEye!=null)Turn(rightEye,rightEyeAxis,aim,yaw,pitch,1,32,21,eyeLook,false);
            }
        }
        static void Turn(Transform joint,Quaternion toGaze,Vector3? target,float yaw,float pitch,float share,float maxYaw,float maxPitch,VrmEyeLook profile=null,bool left=false)
        {
            var basis=joint.rotation*toGaze;
            var turn=LookRotation(joint.position,basis,target,yaw,pitch,share,maxYaw,maxPitch,profile,left);
            joint.rotation=basis*turn*Quaternion.Inverse(toGaze);
        }
        static Quaternion LookRotation(Vector3 origin,Quaternion basis,Vector3? target,float yaw,float pitch,float share,float maxYaw,float maxPitch,VrmEyeLook profile,bool left)
        {
            // 目标先换到绑定姿势的脸朝向；每只眼用自己的起点与源模型角度曲线。
            if(target.HasValue){
                var delta=Quaternion.Inverse(basis)*(target.Value-origin);
                if(delta.sqrMagnitude>.000001f){
                    yaw+=share*Mathf.Atan2(delta.x,delta.z)*Mathf.Rad2Deg;
                    pitch+=share*Mathf.Atan2(delta.y,new Vector2(delta.x,delta.z).magnitude)*Mathf.Rad2Deg;
                }
            }
            var angles=profile!=null?profile.Map(left,yaw,pitch):new Vector2(Mathf.Clamp(yaw,-maxYaw,maxYaw),Mathf.Clamp(pitch,-maxPitch,maxPitch));
            return Quaternion.Euler(-angles.y,angles.x,0);
        }
        public void Face(float smile,float brow,float blink,float mouth)
        {
            if(face!=null){
                face.SetBlendShapeWeight(0,Mathf.Clamp01(smile)*100);
                face.SetBlendShapeWeight(1,Mathf.Clamp01(brow)*100);
                face.SetBlendShapeWeight(2,Mathf.Clamp01(blink)*100);
                face.SetBlendShapeWeight(3,Mathf.Clamp01(mouth)*100);
            }
            foreach(var c in channels){
                float value=c.channel==0?smile:c.channel==1?brow:c.channel==2?blink:mouth;
                c.renderer.SetBlendShapeWeight(c.shape,100*Mathf.Clamp01(value));
            }
        }
        public void SourceFace(List<FaceKey> keys,int frame)
        {
            FaceKey a=null,b=null;
            foreach(var key in keys){
                if(!key.driveMappedFaces && key.smile==0 && key.brow==0 && key.blink==0 && key.mouth==0)continue;
                if(key.frame<=frame && (a==null || key.frame>=a.frame))a=key;
                if(key.frame>frame && (b==null || key.frame<b.frame))b=key;
            }
            if(a!=null){
                float t=b==null?0:(float)(frame-a.frame)/(b.frame-a.frame);b=b??a;
                t=FaceEase(t);
                Face(Mathf.Lerp(a.smile,b.smile,t),Mathf.Lerp(a.brow,b.brow,t),Mathf.Lerp(a.blink,b.blink,t),Mathf.Lerp(a.mouth,b.mouth,t));
            }
            // 源形态各自持有关键帧。在中途记录眼神或别的形态，不会截断这个通道。
            foreach(var shape in rawShapes){
                int previous=int.MinValue,next=int.MaxValue;float from=0,to=0;
                foreach(var key in keys){
                    if(key.sourceShapes==null)continue;
                    foreach(var point in key.sourceShapes)if(point.name==shape.Key){
                        if(key.frame<=frame && key.frame>=previous){previous=key.frame;from=point.weight;}
                        if(key.frame>frame && key.frame<next){next=key.frame;to=point.weight;}
                    }
                }
                if(previous==int.MinValue)continue;
                float value=next==int.MaxValue?from:Mathf.Lerp(from,to,(float)(frame-previous)/(next-previous));
                foreach(var dest in shape.Value)dest.renderer.SetBlendShapeWeight(dest.shape,100*Mathf.Clamp01(value));
            }
        }
        public void Dispose(){combatSurface?.Dispose();portrait.Dispose();if(graph.IsValid())graph.Destroy();foreach(var mask in runtimeMasks)if(mask!=null)UnityEngine.Object.Destroy(mask);if(externalRig!=null)UnityEngine.Object.Destroy(asset);if(root!=null){root.SetActive(false);UnityEngine.Object.Destroy(root);}}
    }

    // 一条混合器的输入按照覆盖顺序叠加。倒拖时每条源动作都重新用绝对秒定位。
    sealed class ClipLayer
    {
        readonly PlayableGraph graph;
        internal readonly AnimationMixerPlayable mixer;
        readonly List<AnimationClipPlayable> slots=new List<AnimationClipPlayable>();
        readonly List<float> weights=new List<float>();
        int used;
        public ClipLayer(PlayableGraph graph){this.graph=graph;mixer=AnimationMixerPlayable.Create(graph,0);}
        public void Begin(){used=0;}
        public void Add(AnimationClip clip,double seconds,float alpha)
        {
            if(used==slots.Count){slots.Add(default(AnimationClipPlayable));weights.Add(0);mixer.SetInputCount(used+1);}
            var playable=slots[used];
            if(!playable.IsValid() || playable.GetAnimationClip()!=clip)
            {
                if(playable.IsValid()){graph.Disconnect(mixer,used);graph.DestroyPlayable(playable);}
                playable=AnimationClipPlayable.Create(graph,clip);
                playable.SetSpeed(0);slots[used]=playable;graph.Connect(playable,0,mixer,used);
            }
            bool cycle=clip.isLooping || clip.name.StartsWith("Idle") || clip.name.StartsWith("Walking") || clip.name.StartsWith("Running");
            double len=Math.Max(.00001,clip.length);
            playable.SetTime(cycle?((seconds%len)+len)%len:Math.Max(0,Math.Min(seconds,len)));
            for(int i=0;i<used;i++)weights[i]*=1-alpha;
            weights[used++]=alpha;
        }
        public float End(bool normalize)
        {
            float sum=0;for(int i=0;i<used;i++)sum+=weights[i];
            for(int i=0;i<slots.Count;i++)mixer.SetInputWeight(i,i<used?weights[i]/(normalize&&sum>0?sum:1):0);
            return Mathf.Clamp01(sum);
        }
    }
}
