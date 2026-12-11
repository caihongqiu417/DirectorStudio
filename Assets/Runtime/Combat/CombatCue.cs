using System;
using UnityEngine;

// 四个时间点使用绝对作品帧。射程、横向偏移、弧高和触碰半径均以米计。
[Serializable]
public sealed partial class CombatCue
{
    public string id="",attacker="",defender="",sourceJoint="RightHand",targetJoint="Chest",guardJoint="LeftHand";
    public string sourceClip="",reactionClip="";

    public string referenceBoard = "";
    public string description = "";

    // 新建行进间施法允许重排发出点时自动重新取景内的弹道方向。
    public bool reaimOnRetime;

    public int start,launch=10,impact=18,recover=34;
    // 一个旧作品中明确保存的正行程仍表示技能范围。徒手片段的零行程表示从手的实际表面取接触。
    public float reach=1.1f,radius=.13f,arcHeight,strength=1;
    internal bool HandContact=>!projectile && reach==0;
    public Vector3 aimOffset;
    public bool block,projectile;
    // 只从演员现有的最终姿势读取接触。摄影机和粒子仍跟随现场，走位与骨架由身体轨控制。
    public bool useActorPerformance;
    // 主动防守从起势帧演到收势；受击片段等到现场真的发生接触才开始。
    public bool defenseFromStart;
}

public struct CombatResult
{
    public string kind,surface,other;
    public int impact;
    public Vector3 origin,end,tip,point,normal;
    public float reactionWeight;
    public bool resolved;
}
