using System;
using UnityEngine;

namespace CinematicDirector
{
    [Serializable]
    public struct CastBoneBinding
    {
        public HumanBodyBones bone;
        [Tooltip("相对演员预制体的路径，或层级内唯一的完整骨名。")]
        public string path;
    }

    [Serializable]
    public struct CastContactAnchor
    {
        public CastLimb limb;
        [Tooltip("可选，手腕或脚踝下的相对路径，例如鞋尖随脚趾弯曲。留空时使用腕踝。")]
        public string childPath;
        [Tooltip("掌垫或鞋面相对所选骨骼的局部坐标，使用模型自身的单位与轴向。")]
        public Vector3 localPoint;
    }

    /// <summary>美术可让共用骨架的外观引用同一份对应表，也可以按鞋型、手型另存接触点。</summary>
    [CreateAssetMenu(menuName="Cinematic Director/Cast Skeleton")]
    public sealed class CastSkeleton : ScriptableObject
    {
        public CastBoneBinding[] bones = Array.Empty<CastBoneBinding>();
        public CastContactAnchor[] anchors = Array.Empty<CastContactAnchor>();
        [Tooltip("各预制体的鞋型、鞋底点和动作支撑相位。换鞋型可单独重新标定。")]
        public CastSoleProfile[] soles = Array.Empty<CastSoleProfile>();
    }
}
