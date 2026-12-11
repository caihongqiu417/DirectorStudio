using System;
using System.Collections.Generic;
using UnityEngine;

namespace CinematicDirector
{
    [Serializable]
    public sealed class CastData
    {
        public List<CastActorData> actors = new List<CastActorData>();
        public string heroId;
    }

    [Serializable]
    public sealed partial class CastActorData
    {
        public string id;
        public string label;
        public string appearance;
        public int team;
        // 手工添加的演员可以和任何其他演员对戏。非负编号用于成组排演。
        public const int Ungrouped=-1;
        public Vector3 start;
        public MapReferenceAnchor startImageAnchor;
        // 默认将起点及走位点的 Y 当作离地高度。启用后直接按布景局部坐标排演。
        public bool absoluteHeight;
        public string targetId;
        public List<CastWaypoint> route = new List<CastWaypoint>();
        public List<CastCue> cues = new List<CastCue>();
        public List<CastContactClip> contacts = new List<CastContactClip>();
    }

    [Serializable]
    public sealed class CastWaypoint
    {
        public float seconds;
        public Vector3 position;
        public MapReferenceAnchor imageAnchor;
        // 此走位点是该段的终点。引用外观内的动作编号，调整到达时刻或路点位置仍沿用原选择。
        public string gaitAppearance;
        public string gaitSample;
    }

    [Serializable]
    public sealed class CastCue
    {
        public float seconds;
        public float duration = 1f;
        public CastMotion motion;
        public bool reactOnContact;
        public float contactPhase = .5f;
        public float reach = 1.95f;
    }
}
