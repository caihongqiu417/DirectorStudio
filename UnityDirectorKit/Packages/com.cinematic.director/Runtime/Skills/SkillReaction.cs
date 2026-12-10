using System;
using UnityEngine;

namespace CinematicDirector
{
    public enum ReactionStyle { Original, Light, Heavy }
    public enum ReactionPose { Direction, Front, Side, Brace, Dodge }

    /// <summary>技能作者设定的受击。动作槽由每名演员的外观资产绑定，时间用演出秒数。</summary>
    [Serializable]
    public sealed class SkillReaction
    {
        public ReactionStyle style;
        public ReactionPose pose;
        public float weight, duration, attack, release;

        public static SkillReaction Preset(ReactionStyle style)
        {
            if (style == ReactionStyle.Light)
                return new SkillReaction { style = style, pose = ReactionPose.Side,
                    weight = .48f, duration = .42f, attack = .035f, release = .14f };
            if (style == ReactionStyle.Heavy)
                return new SkillReaction { style = style, pose = ReactionPose.Front,
                    weight = 1f, duration = .88f, attack = .045f, release = .24f };
            return new SkillReaction();
        }

        internal CastMotion Motion(float side)
        {
            switch (pose)
            {
                case ReactionPose.Front: return CastMotion.Hit;
                case ReactionPose.Side: return CastMotion.HitSide;
                case ReactionPose.Brace: return CastMotion.Block;
                case ReactionPose.Dodge: return CastMotion.Dodge;
                default: return Mathf.Abs(side) > .5f ? CastMotion.HitSide : CastMotion.Hit;
            }
        }

        internal float WeightAt(float seconds)
        {
            float enter = attack > 0 ? Mathf.Clamp01(seconds / attack) : 1f;
            float exit = release > 0 ? Mathf.Clamp01((duration - seconds) / release) : 1f;
            return Mathf.Clamp01(weight) * Mathf.SmoothStep(0, 1, Mathf.Min(enter, exit));
        }
    }

    public struct SkillReactionSample
    {
        public SkillContact contact;
        public CastMotion motion;
        public float duration, phase, weight;
        public bool clipAvailable;
    }
}
