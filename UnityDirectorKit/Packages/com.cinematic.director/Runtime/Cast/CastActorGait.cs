using System;
using System.Collections.Generic;

namespace CinematicDirector
{
    // 每个覆盖值属于作品中的一名演员、一个外观和一款步态，距离按完整的左右脚周期计。
    [Serializable]
    public sealed class CastGaitCycle
    {
        public string appearance;
        public CastMotion motion;
        public float meters;
    }

    public sealed partial class CastActorData
    {
        public bool useTerrainGaits;
        // 开启后在演员动作与手动接触之间，根据每只脚当时踩到的舞台表面调整腿姿。
        public bool adaptFeetToGround;
        // 支撑阶段把鞋跟或前掌留在承重面上的同一位置。旧作品默认关闭。
        public bool lockPlantedFeet;
        // 没有对手引导视线时，起步和停下沿路线切向站立。旧作品仍使用原先的阵营朝向。
        public bool faceRouteAtRest;
        public List<CastGaitCycle> gaitCycles = new List<CastGaitCycle>();

        internal CastGaitCycle FindGaitCycle(CastMotion motion)
        {
            if (gaitCycles != null)
                foreach (var cycle in gaitCycles)
                    if (cycle != null && cycle.appearance == appearance && cycle.motion == motion) return cycle;
            return null;
        }

        public float GaitCycleMeters(CastMotion motion)
        {
            // 0.2.1 工作台以步行 1.35 米、跑步 2.4 米推进一个循环。旧作品沿用这两个值。
            float original = motion == CastMotion.Walk ? 1.35f :
                motion == CastMotion.Run ? 2.4f : throw new ArgumentOutOfRangeException(nameof(motion));
            var cycle = FindGaitCycle(motion);
            return cycle != null && cycle.meters > 0f && !float.IsInfinity(cycle.meters) ? cycle.meters : original;
        }

        /// <summary>设置当前外观完整步态周期前进的米数。传 0 恢复工作台默认值。</summary>
        public void SetGaitCycleMeters(CastMotion motion, float meters)
        {
            if (motion != CastMotion.Walk && motion != CastMotion.Run)
                throw new ArgumentOutOfRangeException(nameof(motion));
            if (meters < 0f || float.IsNaN(meters) || float.IsInfinity(meters))
                throw new ArgumentOutOfRangeException(nameof(meters));
            var cycle = FindGaitCycle(motion);
            if (meters == 0f)
            {
                if (cycle != null) gaitCycles.Remove(cycle);
                return;
            }

            if (cycle == null)
            {
                if (gaitCycles == null) gaitCycles = new List<CastGaitCycle>();
                cycle = new CastGaitCycle { appearance = appearance, motion = motion };
                gaitCycles.Add(cycle);
            }
            cycle.meters = meters;
        }
    }
}
