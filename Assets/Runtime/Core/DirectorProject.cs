using System;
using System.Collections.Generic;
using UnityEngine;

[Serializable]
public class ClipDenoise
{
    public string clip = "";
    public float strength;   // Rokoko 滑块语义 0.5–10，越高越平滑；<=0 不去抖
}

[Serializable]
public class EnvironmentSettings
{
    // 水平风向（单位向量）与强度（米/秒²）。阵风是按时间起伏的强度扰动，0–1。
    public Vector3 windDirection = new Vector3(1, 0, 0);
    public float windStrength;
    public float windGust;
}

[Serializable]
public class DirectorProject
{
    public int version = 1;
    public string title = "未命名作品";
    public ProjectPublication publication;
    public EnvironmentSettings environment = new EnvironmentSettings();
    public int fps = 24, duration = 240;
    public float shutterAngle;
    public int textureDetail=1024;
    public int canvasWidth=1280,canvasHeight=720,pictureSamples=64,movieSamples=64,rayBounces=5;
    public float Aspect => (float)Math.Max(1,canvasWidth)/Math.Max(1,canvasHeight);
    public List<CastActor> actors = new List<CastActor>();
    public List<BodyTake> bodyTakes=new List<BodyTake>();
    public List<ImportedActorSettings> importedCast=new List<ImportedActorSettings>();
    public List<ProjectMotion> importedMotions=new List<ProjectMotion>();
    public List<FilmShot> shots = new List<FilmShot>();
    public List<DialogueCue> dialogue = new List<DialogueCue>();
    public List<ConceptBoard> boards = new List<ConceptBoard>();
    public FilmLook look = new FilmLook();
    public StageSettings stage = new StageSettings();
    public List<StageCue> stageCues = new List<StageCue>();
    // 各动作片段的去抖强度（按片段 id 记；招式与外部 BVH 动作共用）。
    public List<ClipDenoise> clipDenoise = new List<ClipDenoise>();

    public StageSettings StageAt(int frame)
    {
        StageCue active = null;
        if (stageCues != null)
            foreach (var cue in stageCues)
                if (cue.frame <= frame && (active == null || cue.frame >= active.frame)) active=cue;
        return active == null ? stage : active.settings;
    }

    public List<StudioLamp> lamps=new List<StudioLamp>();
    public List<StageProp> props = new List<StageProp>();
    public List<HandContactKey> contacts = new List<HandContactKey>();
    public List<PropHandoff> handoffs = new List<PropHandoff>();
    public List<CombatCue> combatCues=new List<CombatCue>();
    public List<FightBeat> fight=new List<FightBeat>();
    public bool muteProceduralCombatEffects;
    // 道具/技能轨的眼睛：隐藏所有道具与战斗特效。
    public bool hideFx;

    internal DirectorProject PreviewWithCamera(FilmShot source,FilmShot trial)
    {
        var copy=(DirectorProject)MemberwiseClone();
        copy.shots=new List<FilmShot>(shots);
        if(source==null)copy.shots.Add(trial);else copy.shots[copy.shots.IndexOf(source)]=trial;
        return copy;
    }

    internal DirectorProject PreviewWithActorPaths(HashSet<string> actorsWithMarks)
    {
        var copy=(DirectorProject)MemberwiseClone();
        copy.actors=actors.ConvertAll(a=>actorsWithMarks.Contains(a.id)?a.CopyForNewRouteKeys():a);
        return copy;
    }

    internal DirectorProject PreviewWithHandoff(PropHandoff trial)
    {
        var copy=(DirectorProject)MemberwiseClone();
        copy.handoffs=handoffs==null?new List<PropHandoff>():new List<PropHandoff>(handoffs);
        copy.handoffs.Add(trial);
        copy.duration=Math.Max(duration,trial.frame+trial.release+1);
        return copy;
    }

    public FilmShot ShotAt(int frame)
    {
        FilmShot active=null;
        foreach(var shot in shots) if(shot.start<=frame && (active==null || shot.start>=active.start))active=shot;
        return active;
    }
    // 首镜开始第一场。导演可在任意切点开始下一场，天气与对白变化各自独立。
    public FilmShot SceneAt(int frame)
    {
        FilmShot first=null,active=null;
        foreach(var shot in shots)
        {
            if(shot.start>frame)continue;
            if(first==null || shot.start<first.start)first=shot;
            if(shot.beginsScene && (active==null || shot.start>=active.start))active=shot;
        }
        return active??first;
    }

    public FilmLook SceneLookAt(int frame)
    {
        var scene=SceneAt(frame);
        return scene!=null && scene.overrideSceneLook && scene.sceneLook!=null ? scene.sceneLook : look;
    }

    public FilmLook LookAt(int frame)
    {
        var shot=ShotAt(frame);
        return shot!=null && shot.overrideLook && shot.look!=null ? shot.look : SceneLookAt(frame);
    }

    public static string Id() { return Guid.NewGuid().ToString("N"); }
}

[Serializable]
public class CastActor
{
    public string id = "", name = "演员", asset = "Knight";
    public List<string> gear = new List<string>();   // 身上的装备，见 GearLibrary
    public bool muteGearEmission;
    public Vector3 position;
    public float yaw;
    public float scale = 1f;
    public float Scale => scale > 0.05f ? Mathf.Clamp(scale, 0.25f, 3f) : 1f;
    public bool terrainFollow;
    public bool motionMatching;
    public bool continuousRoute;
    public bool keepSourceFeet;
    public string overlayStance = "auto";
    public float copyMotionWeight = 1f;
    public float copyMotionDelay = -1f;
    public ActorRouteSettings routePlanning;
    public List<SolvedWalk> solvedWalks = new List<SolvedWalk>();
    public List<MoveKey> path = new List<MoveKey>();
    public List<ActionCue> actions = new List<ActionCue>();
    public List<ActorChannelBinding> lipMap=new List<ActorChannelBinding>();
    public List<FaceKey> face = new List<FaceKey>();
    public List<GazeCue> gaze=new List<GazeCue>();
    public List<FaceCaptureCurve> faceCurves=new List<FaceCaptureCurve>();
    public List<ActorPoseKey> poses = new List<ActorPoseKey>();
    public List<JointShapeDriver> shapeDrivers=new List<JointShapeDriver>();
    public List<SecondaryChain> secondary=new List<SecondaryChain>();
    public ActorPortraitSettings portrait;
    public string partSource;
    public List<int> hiddenParts=new List<int>();

    /// <summary>三层动作来源状态：native（绿标自带动作）、retarget（蓝标借用动作库）、autorig（黄标自动绑骨生成）。</summary>
    public string motionOrigin = "native";

    /// <summary>角色等效体重（千克），用于统一受力四级反馈计算。</summary>
    public float massKg = 70f;

    /// <summary>挂在该演员身上的持续状态条列表（霸体、着火、迟缓、护盾）。</summary>
    public List<ActorStatusCue> statuses = new List<ActorStatusCue>();

    /// <summary>精修态 4 层轨静音位掩码（Bit 0 基础动作轨、Bit 1 叠加与表情轨、Bit 2 物理录像轨、Bit 3 手调姿势轨）。</summary>
    public int mutedLayers;

    /// <summary>时间线展开的子轨键列表、静音子轨与锁定子轨。</summary>
    public List<string> openSubTracks = new List<string>();
    public List<string> mutedSubTracks = new List<string>();
    // 台词轨的「静音」只关声音/口型，字幕仍在；与子轨的「眼睛（隐藏整层）」是两回事。
    public bool speechMuted;
    // 主轨眼睛：隐藏整个演员（不渲染）。
    public bool hidden;
    public List<string> lockedSubTracks = new List<string>();

    public bool IsLayerMuted(int layerIndex)
    {
        return (mutedLayers & (1 << layerIndex)) != 0;
    }

    public bool IsSubTrackMuted(string trackKey)
    {
        return mutedSubTracks != null && !string.IsNullOrEmpty(trackKey) && mutedSubTracks.Contains(trackKey);
    }

    public bool IsSubTrackLocked(string trackKey)
    {
        return lockedSubTracks != null && !string.IsNullOrEmpty(trackKey) && lockedSubTracks.Contains(trackKey);
    }

    internal CastActor CopyForNewRouteKeys()
    {
        var copy=(CastActor)MemberwiseClone();
        copy.path=new List<MoveKey>(path);
        return copy;
    }
}

[Serializable]
public class MoveKey
{
    public int frame;
    public Vector3 position;
    public float yaw;
    public bool ease;
    // 智能行走：smartWalk 标记起点的关键帧，smartEnd 标记 Motion Matching 求解结束的终点帧。
    // 两者之间的关键帧（含途中点）构成一条整段求解的行走路径。
    public bool smartWalk;
    public bool smartEnd;
}

/* frame 为起拍的作品绝对帧。演员和道具引用实例 id，道具瞄点保存在模型根局部空间。 */
[Serializable]
public sealed class GazeCue
{
    public string id="",target="";
    public Vector3 localPoint;
    public int frame,shiftFrames=4,headDelayFrames=3,headFrames=8;
    public bool eyesOnly;
    // 切成仅眼时，头仍需回到身体动作中的姿势。
    public int SettleFrames=>Math.Max(shiftFrames,headDelayFrames+headFrames);
}

[Serializable]
public class ActionCue
{
    public int start, length = 48, blend = 6;
    public string clip = "Idle";
    public float speed = 1, sourceSeconds;
    // 同期动捕按导演给的站位起演。这个水平校正角把捕捉棚的朝向转到角色的正面。
    public float sourceYawDegrees;
    public bool trimSourceEnd;
    public float sourceEndSeconds;
    public bool upperBody;
    public ActionRegion region;
    public float layerWeight=1;
    public ActionRegion Region=>region==ActionRegion.Legacy?(upperBody?ActionRegion.UpperBody:ActionRegion.FullBody):region;
    public float Weight=>region==ActionRegion.Legacy?1:Mathf.Clamp01(layerWeight);
    public List<ActionTimingPoint> timing=new List<ActionTimingPoint>();
}

[Serializable]
public class FaceKey
{
    public List<SourceShapeWeight> sourceShapes=new List<SourceShapeWeight>();
    public bool driveMappedFaces;
    public int frame;
    public float smile, brow, blink, mouth;
    public string lookAt = "";
    public bool eyesOnly;
    // 眼球相对注视方向的微调角度，正值朝演员右方、上方。
    public float eyeYaw, eyePitch;
}

[Serializable]
public class FilmShot
{
    public string id = "", name = "镜头", target = "";
    // fight：由对战自动取景，镜头键不再使用
    public string auto = "";
    public int start;
    public bool beginsScene, overrideSceneLook, overrideLook;
    public FilmLook sceneLook;
    public FilmLook look;
    public List<CameraKey> keys = new List<CameraKey>();
}

[Serializable]
public class CameraKey
{
    public int frame;
    public Vector3 position = new Vector3(0,2,-6), aim = new Vector3(0,1,0);
    public float focal = 40, focus = 6, aperture = 5.6f, roll;
    public bool bezierMove;
    public Vector3 outHandle,inHandle;
    // 跟踪演员时，相对演员瞄准点的世界空间偏移（米）。
    public Vector3 targetOffset;
    public bool ease = true;
}

[Serializable]
public class DialogueCue
{
    public string id = "", actor = "", listener = "", text = "", audio = "";
    public DialogueLipTrack lips;
    public string audioCredit="";
    public int start, length = 48;
}

[Serializable]
public class StageSettings
{
    public string set = "Studio", weather = "Clear";
    public StageTerrain terrain;
    public string environment="",environmentName="";
    public float environmentYaw,environmentEV;
    public List<WeatherKey> weatherKeys=new List<WeatherKey>();
    public int seed = 17;
    public float hour = 17, intensity = 1, rain, wind = .3f;
    public bool enableDDGI = true;
    public float ddgiIntensity = 1.0f;
}

[Serializable]
public class StageProp
{
    public string id = "", asset = "Crate", name = "道具";
    public Vector3 position, rotation, scale = Vector3.one;
    public bool terrainFollow,walkSurface;
    public List<PropFinish> finishes=new List<PropFinish>();
    public List<PropSocket> sockets=new List<PropSocket>();
    public List<PropTransformKey> motion=new List<PropTransformKey>();
    public PropPhysicsSettings physics;
    public PropPhysicsBake bake;
    public ClothSettings cloth;
    public ClothBake clothBake;
    public List<PropWear> wear = new List<PropWear>();

    /// <summary>物件物理材质：Wood（木质）、Stone（石材）、Iron（铁器）、Cloth（布料）、Glass（玻璃）。</summary>
    public string materialKind = "Wood";

    /// <summary>四级受力结实度反应：Sway（轻晃）、Rebound（弹回）、Displace（移位）、Shatter（碎裂）。</summary>
    public string durabilityTier = "Displace";

    /// <summary>物件等效质量（千克）。</summary>
    public float massKg = 35f;

    /// <summary>在碰撞后是否已碎裂（碎裂后同步放行寻路与移动通路）。</summary>
    public bool shattered;

    /// <summary>发生碎裂或移位的作品帧（-1 表示未发生）。</summary>
    public int shatterFrame = -1;
}

[Serializable]
public class StageCue { public int frame; public StageSettings settings = new StageSettings(); }
