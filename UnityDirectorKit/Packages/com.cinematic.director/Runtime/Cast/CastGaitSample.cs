using System;
using UnityEngine;

namespace CinematicDirector
{
    /// <summary>作者给一个完整步态循环登记实测条件。坡度为沿前进方向的角度，上坡为正。</summary>
    [Serializable]
    public struct CastGaitSample
    {
        [Tooltip("用于导演手选的稳定编号；留空的样本只参与自动匹配。")]
        public string id;
        public CastMotion motion;
        public AnimationClip clip;
        [Range(-75f, 75f)] public float slopeDegrees;
        [Tooltip("沿承重面前进的速度（米/秒）；使用跑步机时填传送带速度。")]
        [Min(.01f)] public float speedMetersPerSecond;
        [Tooltip("一个循环中左脚首次落地的位置，0 到 1；各素材用同一只脚对拍。")]
        [Range(0f, 1f)] public float leftPlantPhase;
    }
}
