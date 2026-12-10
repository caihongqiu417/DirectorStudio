using System;
using UnityEngine;

namespace CinematicDirector
{
    [Serializable]
    public struct CastSoleInfluence
    {
        public string bonePath;
        public Vector3 boneLocal;
        public float weight;
    }

    [Serializable]
    public struct CastSoleVertex
    {
        public CastSoleInfluence[] influences;
    }

    [Serializable]
    public struct CastSoleShape
    {
        public CastSoleVertex[] points;
        public int heelIndex, ballIndex;
    }

    [Serializable]
    public struct CastSoleFrame
    {
        [Range(0, 1)] public float heel, ball;
        [Min(0)] public float clearanceMeters;
    }

    [Serializable]
    public sealed class CastSoleTrack
    {
        public AnimationClip clip;
        [Tooltip("均匀分布在一个循环中，最后一项之后回到首项。")]
        public CastSoleFrame[] left, right;
    }

    /// <summary>角色资源里的鞋底蒙皮点及其逐片段支撑曲线。只适用于标定时的鞋型。</summary>
    [CreateAssetMenu(menuName = "Cinematic Director/Sole Profile")]
    public sealed class CastSoleProfile : ScriptableObject
    {
        public GameObject prefab;
        [Min(.001f)] public float measuredScale = 1f;
        public CastSoleShape left, right;
        public CastSoleTrack[] clips = Array.Empty<CastSoleTrack>();
    }

    public struct CastFootSupport
    {
        public Vector3 heel, ball;
        public float heelWeight, ballWeight, swingClearanceMeters;
        public float trackedWeight;
    }
}
