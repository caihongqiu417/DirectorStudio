namespace CinematicDirector
{
    public sealed partial class CastWorkbench
    {
        /// <summary>从当前外观的基础走跑片段量两只鞋的后摆，返回每周期前进的米数。只测量，不修改作品。</summary>
        /// <returns>至少一只鞋量到了低位后摆时返回 true，缺少估值的脚返回 0 米。</returns>
        public bool TryMeasureGaitCycle(string actorId, CastMotion motion, out float leftMeters, out float rightMeters)
        {
            leftMeters = rightMeters = 0f;
            if (motion != CastMotion.Walk && motion != CastMotion.Run) return false;
            return actorId != null && byId.TryGetValue(actorId, out var performer)
                && performer.TryMeasureGait(rigs[performer.Actor.appearance], motion, out leftMeters, out rightMeters);
        }
    }
}
