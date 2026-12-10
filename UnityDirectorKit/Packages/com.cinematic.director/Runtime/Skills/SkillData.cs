using System;
using System.Collections.Generic;
using UnityEngine;

namespace CinematicDirector
{
    public enum SkillArea { Disc, Sector, Lane }
    public enum SkillEffect { Wave, Blade, Bolt }

    [Serializable]
    public sealed class SkillDefinition
    {
        public string id;
        public string name;
        public string motion = "Cast";
        public SkillArea area;
        public SkillEffect effect;
        public Color color = new Color(0.18f, 0.86f, 1f);
        public float range = 3.5f;
        public float angle = 110f;
        public float width = 1.4f;
        public float height = 1.5f;
        public bool blockedByScenery;
        public bool expandWithWave;
        public float blockingHeight = .65f;
        // 老作品没有这个字段；打开遮挡时从离地 65 厘米起调。
        public float ContactHeight => blockingHeight > 0 ? blockingHeight : .65f;
        public float windup = 0.36f;
        public float active = 0.24f;
        public float recovery = 0.46f;
        public float brightness = 1f;
        public SkillReaction reaction;
        public float Duration => windup + active + recovery;
        public bool GrowingWave => expandWithWave && effect == SkillEffect.Wave;
        public float WaveRadius(float timeSinceRelease)
        {
            float duration = GrowingWave ? active : active + Mathf.Min(recovery, .28f);
            float phase = Mathf.Clamp01(timeSinceRelease / Mathf.Max(.001f, duration));
            return Mathf.Lerp(.12f, Mathf.Max(.2f, range), phase * (2f - phase));
        }

        internal float WaveArrival(float distance)
        {
            float fraction = Mathf.InverseLerp(.12f, Mathf.Max(.2f, range), distance);
            float duration = GrowingWave ? active : active + Mathf.Min(recovery, .28f);
            return duration * (1f - Mathf.Sqrt(1f - fraction));
        }
    }

    [Serializable]
    public sealed class SkillUse
    {
        public string id;
        public string skillId;
        public string casterId;
        public float time;
    }

    [Serializable]
    public sealed class SkillData
    {
        public List<SkillDefinition> skills = new List<SkillDefinition>();
        public List<SkillUse> uses = new List<SkillUse>();

        public static SkillData CreateDefault()
        {
            var data = new SkillData();
            data.skills.Add(new SkillDefinition { id = "tide-pulse", name = "潮汐震荡" });
            data.skills.Add(new SkillDefinition {
                id = "amber-arc", name = "流金回斩", motion = "Sweep", area = SkillArea.Sector, effect = SkillEffect.Blade,
                color = new Color(1f, 0.49f, 0.12f), range = 3.2f, angle = 135f, windup = 0.28f, active = 0.29f
            });
            data.skills.Add(new SkillDefinition {
                id = "violet-bolt", name = "星芒贯穿", motion = "Strike", area = SkillArea.Lane, effect = SkillEffect.Bolt,
                color = new Color(0.65f, 0.46f, 1f), range = 5.2f, width = 1.3f, windup = 0.4f, active = 0.18f
            });
            return data;
        }
    }
}

