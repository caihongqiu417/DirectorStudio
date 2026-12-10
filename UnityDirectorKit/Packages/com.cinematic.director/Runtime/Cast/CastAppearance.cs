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
        public CastMotionClip[] motions = Array.Empty<CastMotionClip>();
        public float scale = 1f;
        public float forwardOffset;
    }
}
