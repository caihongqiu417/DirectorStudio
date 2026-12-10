using System;
using UnityEngine;

namespace CinematicDirector
{
    public enum CastMotion { Idle, Walk, Run, Strike, Sweep, Cast, Hit, HitSide, Dodge, Block }

    [Serializable]
    public struct CastMotionClip
    {
        public CastMotion motion;
        public AnimationClip clip;
    }

    /// <summary>宿主提供角色、与其骨架相配的动作，以及特效在手上的挂点。</summary>
    [CreateAssetMenu(menuName = "Cinematic Director/Cast Appearance")]
    public sealed class CastAppearance : ScriptableObject
    {
        public string appearanceId;
        public string displayName;
        public GameObject prefab;
        public string handPath;
        [Tooltip("Generic 模型的骨骼对应关系；Humanoid 可用此资源单独标定掌心和鞋底。")]
        public CastSkeleton skeleton;
        public CastMotionClip[] motions = Array.Empty<CastMotionClip>();
        [Tooltip("将有来源、步相已标定的上坡、平地或下坡动作用于这副骨架。")]
        public CastGaitSample[] terrainGaits = Array.Empty<CastGaitSample>();
        public float scale = 1f;
        [Tooltip("静止鞋底相对演员地面的校准（米）。正值抬高可见模型，演员走位与腾空高度仍由作品决定。")]
        public float groundOffsetMeters;
        public float forwardOffset;
    }
}
