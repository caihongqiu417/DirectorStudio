using System;
using System.Collections.Generic;
using UnityEngine;

[Serializable]
public class DirectorProject
{
    public int version = 1;
    public string title = "未命名作品";
    public ProjectPublication publication;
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
    public Vector3 position;
    public float yaw;
    public bool terrainFollow;
    public bool motionMatching;
    public bool keepSourceFeet;
    public ActorRouteSettings routePlanning;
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

    internal CastActor CopyForNewRouteKeys()
    {
        var copy=(CastActor)MemberwiseClone();
        copy.path=new List<MoveKey>(path);
        return copy;
    }
}

[Serializable]
public class MoveKey { public int frame; public Vector3 position; public float yaw; public bool ease; }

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
}

[Serializable]
public class StageCue { public int frame; public StageSettings settings = new StageSettings(); }
