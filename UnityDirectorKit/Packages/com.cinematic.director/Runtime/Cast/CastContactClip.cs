using System;
using UnityEngine;

namespace CinematicDirector
{
    public enum CastLimb { LeftHand, RightHand, LeftFoot, RightFoot }
    public enum CastContactTarget { Actor, Placement, Stage }
    public enum CastContactStatus { Inactive, Reached, Approaching, OutOfReach, MissingTarget, MissingRig, Superseded, Obstructed }

    /// <summary>导演在目标演员的当前蒙皮上选中的一点。换动作后跟随同一个三角形。</summary>
    [Serializable]
    public sealed class CastContactSurface
    {
        public string appearance, rendererPath, meshName;
        public int vertexCount, a, b, c;
        public Vector3 barycentric;
    }

    /// <summary>一只手或脚从 start 到 end 向目标靠拢。时间以作品秒计，偏移以米计。</summary>
    [Serializable]
    public sealed class CastContactClip
    {
        public string id, targetId;
        public CastLimb limb;
        public CastContactTarget targetKind;
        public HumanBodyBones targetBone = HumanBodyBones.Chest;
        public CastContactSurface surface;
        public bool stopAtScenery = true;
        public bool reactOnTouch, customReactionBeat;
        public float reactionBeatOffset;
        public Vector3 localPoint;
        public float start, end;
        public float fadeIn = .12f, fadeOut = .16f;

        public bool HasSurface => !string.IsNullOrEmpty(surface?.rendererPath);
        public float ReactionBeat => start + Mathf.Clamp(customReactionBeat ? reactionBeatOffset : fadeIn,0,Mathf.Max(0,end-start));

        internal float WeightAt(float seconds)
        {
            float enter = fadeIn > 0 ? (seconds - start) / fadeIn : 1f;
            float leave = fadeOut > 0 ? (end - seconds) / fadeOut : 1f;
            return Mathf.SmoothStep(0, 1, Mathf.Min(enter, leave));
        }
    }

    public struct CastContactSample
    {
        public CastContactStatus status;
        public bool hasPoints;
        public Collider obstacle;
        public Vector3 source, target;
        public float gapMeters, weight;
    }
}
