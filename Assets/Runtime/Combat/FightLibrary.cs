using System;
using System.Collections.Generic;
using System.IO;
using System.Text;
using UnityEngine;

/// <summary>
/// 持续状态条目（借鉴 UE GAS 的状态标签与持续演出，无 RPG 五行属性槽）。
/// 同时驱动角色材质外观、动作倍速、等效质量与受击反应。
/// </summary>
[Serializable]
public sealed class ActorStatusCue
{
    /// <summary>状态唯一标识。</summary>
    public string id = "";

    /// <summary>状态类型：super_armor（霸体）、fire_aura（着火）、frost_slow（迟缓）、aegis_shield（护盾）。</summary>
    public string kind = "super_armor";

    /// <summary>生效起始帧（作品绝对帧）。</summary>
    public int startFrame;

    /// <summary>持续帧数。</summary>
    public int durationFrames = 72;

    /// <summary>绑定的骨骼挂点名称（例如护盾绑在 LeftForearm 或 Chest）。</summary>
    public string socket = "Chest";

    /// <summary>判断在指定作品帧该持续状态是否处于激活区间。</summary>
    public bool ActiveAt(int frame)
    {
        int span = Mathf.Max(1, durationFrames);
        return frame >= startFrame && frame < startFrame + span;
    }
}

/// <summary>
/// 招式卡的一拍。保留旧工程的全身动作求值；独立阶段和分层施法由 CombatCue 表达。
/// 补步、对位、受击、顿帧、特效、镜头均由片场确定性推算。
/// </summary>
[Serializable]
public sealed class FightBeat
{
    public string id = "";

    public string attacker = "";

    public string defender = "";

    public string move = "";

    /// <summary>招式起势起始帧。</summary>
    public int frame;

    /// <summary>期望结果：auto 自动判定，hit 命中，block 被格挡，dodge 被闪开，miss 落空。</summary>
    public string outcome = "auto";

    /// <summary>发力强度倍率（影响蓄力张力、顿帧帧数与受击退距）。</summary>
    public float power = 1f;

    /// <summary>出手节奏快慢（大于 1 更慢，仅改变挥击段，不改起始帧）。</summary>
    public float pace = 1f;

    /// <summary>是否追步贴近目标；关闭时原地或沿自身走位出手。</summary>
    public bool chase = true;

    /// <summary>是否为远程投射或范围场技能。</summary>
    public bool ranged;

    /// <summary>技能形态：空串为近身武戏，orb 飞弹，wave 剑气，strike 落雷斩，pillar 光柱，spikes 突刺，tornado 旋风。</summary>
    public string form = "";

    /// <summary>视觉色调标识（兼容旧存档）。</summary>
    public string skill = "";

    /// <summary>机位偏好：close 近景，low 低机位，orbit 环绕，top 俯拍，shoulder 过肩，空串为全景。</summary>
    public string camera = "";

}

/// <summary>
/// 连招中的单次打击时标与发力部位。
/// </summary>
[Serializable]
public sealed class FightHit
{
    public float t;

    public string limb = "";
}

/// <summary>
/// 招式库中的单条武学动作定义。
/// </summary>
[Serializable]
public sealed class FightMove
{
    public string id = "";

    public string name = "";

    public string kind = "";

    public string limb = "";

    public string pair = "";

    public string pairOf = "";

    public string result = "";

    public string height = "mid";

    public string credit = "";

    public float duration;

    public float standHip;

    public float ankle;

    public float windup;

    public float contact;

    public float recover;

    public float power = 1f;

    public bool loop;

    public bool weapon;

    public bool combo;

    /// <summary>连招里的每一次出手：源动作的秒数和发力的手脚。</summary>
    public List<FightHit> hits = new List<FightHit>();

    public bool IsAttack => kind == "attack";
}

/// <summary>
/// 排演求值出的单次接触事件：发生帧、世界位置、冲量强度与结果分支。
/// 特效、镜头、音效与物件破坏统一读取此结构。
/// </summary>
public sealed class FightImpact
{
    public int frame;

    public float time;

    public float power;

    public string attacker;

    public string defender;

    public string kind;

    public string limb;

    public string move;

    public string beat;

    public string skill;

    public string height;

    public Vector3 point;

    public Vector3 direction;

    public int stop;

    public bool weapon;

    /// <summary>远程技能离手的对战秒；近身招式为 -1。</summary>
    public float launch = -1f;

    public float ground;

    public Vector3 origin;

    public string form = "";
}

/// <summary>
/// 出手前的一段冲步轨迹，供地面扬尘与速度线采样。
/// </summary>
public sealed class FightDash
{
    public string actor;

    public float start;

    public float end;

    public float ground;

    public Vector3 from;

    public Vector3 to;
}

/// <summary>
/// 随客户端分发的招式动作库。按需读取目录与 BVH 动捕数据。
/// </summary>
internal static class FightLibrary
{
    [Serializable]
    private sealed class Catalog
    {
        public int fps = 60;

        public List<FightMove> moves = new List<FightMove>();
    }

    private static Dictionary<string, FightMove> moves;

    private static List<FightMove> ordered;

    private static readonly Dictionary<string, BvhClip> clips = new Dictionary<string, BvhClip>();

    internal static string Folder => Path.Combine(Application.streamingAssetsPath, "Fight");

    private static void Load()
    {
        if (moves != null)
        {
            return;
        }

        moves = new Dictionary<string, FightMove>();
        ordered = new List<FightMove>();

        string file = Path.Combine(Folder, "moves.json");
        if (!File.Exists(file))
        {
            return;
        }

        var catalog = JsonUtility.FromJson<Catalog>(File.ReadAllText(file, Encoding.UTF8));
        foreach (var move in catalog.moves)
        {
            moves[move.id] = move;
            ordered.Add(move);
        }
    }

    internal static IReadOnlyList<FightMove> All
    {
        get
        {
            Load();
            return ordered;
        }
    }

    internal static FightMove Find(string id)
    {
        Load();
        return id != null && moves.TryGetValue(id, out var move) ? move : null;
    }

    internal static BvhClip Clip(string id)
    {
        if (!clips.TryGetValue(id, out var clip))
        {
            string path = Path.Combine(Folder, "Moves", id + ".bvh");
            clip = BvhClip.Parse(File.ReadAllText(path, Encoding.ASCII));
            clips.Add(id, clip);
        }

        return clip;
    }
}
