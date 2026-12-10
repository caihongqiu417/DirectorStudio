using System;
using System.Collections.Generic;
using UnityEngine;

namespace CinematicDirector
{
    public struct SkillContact
    {
        public string useId, targetId;
        public float time;
        public Vector3 point, direction;
        public Collider obstacle;
    }

    /// <summary>评估一张演出时间表。施法、命中和受击取样都以同一个演出秒数为准。</summary>
    public sealed partial class SkillWorkbench : IDisposable
    {
        const float ContactHz = 30f;
        const float ImpactSeconds = 0.42f;
        readonly SkillEnergy energy;
        readonly SkillScenery scenery;
        readonly List<SkillContact> contacts = new List<SkillContact>();
        readonly Dictionary<Collider, SkillContact> surfaceHits = new Dictionary<Collider, SkillContact>();
        /// <summary>当前游标评估的接触。obstacle 非空时，point 和 direction 是布景表面位置和外法线。</summary>
        public IReadOnlyList<SkillContact> Contacts => contacts;
        readonly Dictionary<string, Motion> motions = new Dictionary<string, Motion>();
        readonly Dictionary<string, SkillContact> reactions = new Dictionary<string, SkillContact>();
        IList<CastPerformer> actors;
        public SkillData Data { get; private set; }

        // 宿主提供带地面高度的走位求值，避免跳读时用当前站位推算过去的命中。
        public Func<string, float, Pose> SamplePose { get; set; }

        struct Motion
        {
            public CastPerformer caster;
            public SkillDefinition skill;
            public float start;
        }

        public SkillWorkbench(Transform stageRoot)
        {
            scenery = new SkillScenery(stageRoot);
            energy = new SkillEnergy(stageRoot);
            Rebuild(SkillData.CreateDefault());
        }

        public void Rebuild(SkillData data)
        {
            Data = data ?? SkillData.CreateDefault();
            selectedSkill = 0;
            selectedUse = -1;
            selectedActor = 0;
            draggingRange = false;
            contacts.Clear();
            energy.Begin();
            energy.Submit();
        }

        public SkillUse Place(string skillId, string casterId, float time)
        {
            var use = new SkillUse {
                id = Guid.NewGuid().ToString("N"), skillId = skillId, casterId = casterId, time = Mathf.Max(0f, time)
            };
            Data.uses.Add(use);
            return use;
        }

        public void Evaluate(float seconds, IList<CastPerformer> cast, Action<string, float, Vector3> react)
        {
            actors = cast;
            scenery.Begin(cast);
            contacts.Clear();
            energy.Begin();
            motions.Clear();
            reactions.Clear();
            float reactionTail = ImpactSeconds;
            foreach (var actor in cast) reactionTail = Mathf.Max(reactionTail, actor.MaxHitDuration);
            // 同一演员同一时刻只取最后起动的施法，确保重叠的动作不会被叠加两次。
            foreach (var use in Data.uses)
            {
                var definition = Definition(use.skillId);
                if (definition == null || seconds < use.time || seconds > use.time + definition.Duration) continue;
                if (motions.TryGetValue(use.casterId, out var previous) && previous.start > use.time) continue;
                var performer = FindActor(cast, use.casterId);
                if (performer != null)
                    motions[use.casterId] = new Motion { caster = performer, skill = definition, start = use.time };
            }
            foreach (var entry in motions.Values)
                entry.caster.ApplySkillMotion(entry.skill.motion, Mathf.Clamp01((seconds - entry.start) / Mathf.Max(.01f, entry.skill.Duration)));

            foreach (var use in Data.uses)
            {
                var skill = Definition(use.skillId);
                if (skill == null) continue;
                float t = seconds - use.time;
                float end = Mathf.Max(skill.Duration, skill.windup + skill.active + reactionTail);
                if (t < 0 || t > end) continue;

                var caster = FindActor(cast, use.casterId);
                if (caster == null) continue;
                var stagePose = ActorPose(caster, seconds);
                var hand = caster.Hand != null ? caster.Hand.position : stagePose.position + Vector3.up;
                surfaceHits.Clear();
                energy.Cast(skill, stagePose, hand, t, skill.blockedByScenery ? scenery : null, surfaceHits, use);
                if (t < skill.windup) continue;
                float release = use.time + skill.windup;
                foreach (var target in cast)
                {
                    if (target.Id == caster.Id || (caster.Team >= 0 && target.Team == caster.Team))
                        continue;
                    bool exposed = FirstHit(use.id, skill, caster, target, release, seconds, out var hit, out var blocked);
                    if (blocked.obstacle != null)
                    {
                        contacts.Add(blocked);
                        if (!surfaceHits.TryGetValue(blocked.obstacle, out var previous) || blocked.time < previous.time)
                            surfaceHits[blocked.obstacle] = blocked;
                    }
                    if (!exposed) continue;
                    contacts.Add(hit);
                    float age = seconds - hit.time;
                    if (age <= ImpactSeconds) energy.Impact(skill, hit.point, hit.direction, age / ImpactSeconds);
                    if (age > target.MaxHitDuration) continue;
                    if (!reactions.TryGetValue(target.Id, out var other) || hit.time >= other.time)
                        reactions[target.Id] = hit;
                }
                foreach (var blocked in surfaceHits.Values)
                {
                    if (blocked.time > seconds) continue;
                    if (blocked.targetId == null) contacts.Add(blocked);
                    float age = seconds - blocked.time;
                    if (age <= ImpactSeconds)
                        energy.Impact(skill, blocked.point, blocked.direction, age / ImpactSeconds);
                }
            }
            foreach (var reaction in reactions)
                react?.Invoke(reaction.Key, seconds - reaction.Value.time, reaction.Value.direction);
            energy.Submit();
        }

        bool FirstHit(string useId, SkillDefinition skill, CastPerformer caster, CastPerformer target,
                      float release, float cursor, out SkillContact hit, out SkillContact blocked)
        {
            // 生效窗按 30 个取样/秒查询，首尾额外对齐区间边界。同一次施放只取每个目标的首次接触。
            blocked = default;
            float elapsed = Mathf.Min(cursor - release, skill.active);
            int lastStep = Mathf.FloorToInt(Mathf.Max(0, elapsed) * ContactHz + 0.00001f);
            bool includeEnd = cursor >= release + skill.active && lastStep / ContactHz < skill.active - 0.00001f;
            for (int i = 0; i <= lastStep + (includeEnd ? 1 : 0); ++i)
            {
                float when = release + (i > lastStep ? skill.active : i / ContactHz);
                Pose from = ActorPose(caster, when);
                Pose to = ActorPose(target, when);
                Vector3 direction = to.position - from.position;
                if (Mathf.Abs(direction.y) > skill.height) continue;
                direction.y = 0;
                Vector3 facing = Facing(from);
                if (!Contains(skill, direction, facing)) continue;
                float reach = skill.GrowingWave ? skill.WaveRadius(when - release) : skill.range;
                Vector3 point = to.position + Vector3.up * (skill.blockedByScenery ? skill.ContactHeight : 1f);
                if (skill.blockedByScenery && scenery.Trace(from.position + Vector3.up * skill.ContactHeight, point,
                                                            out var obstacle, out var surface, out var normal))
                {
                    if (skill.GrowingWave && TravelDepth(skill, surface - from.position, facing) > reach) continue;
                    if (blocked.obstacle == null)
                        blocked = new SkillContact { useId = useId, targetId = target.Id, time = when,
                            point = surface, direction = normal, obstacle = obstacle };
                    continue;
                }
                if (skill.GrowingWave && TravelDepth(skill, direction, facing) > reach) continue;
                hit = new SkillContact {
                    useId = useId, targetId = target.Id, time = when, point = point,
                    direction = direction.sqrMagnitude > 0.0001f ? direction.normalized : facing
                };
                return true;
            }
            hit = default;
            return false;
        }

        static bool Contains(SkillDefinition skill, Vector3 delta, Vector3 facing)
        {
            if (skill.area == SkillArea.Lane)
            {
                float depth = Vector3.Dot(delta, facing);
                float lateral = Vector3.Dot(delta, Vector3.Cross(Vector3.up, facing));
                return depth >= 0 && depth <= skill.range && Mathf.Abs(lateral) <= skill.width * 0.5f;
            }
            if (delta.sqrMagnitude > skill.range * skill.range) return false;
            return skill.area == SkillArea.Disc || Vector3.Angle(facing, delta) <= skill.angle * 0.5f;
        }

        internal static float TravelDepth(SkillDefinition skill, Vector3 delta, Vector3 facing)
        {
            delta.y = 0f;
            return skill.area == SkillArea.Lane ? Vector3.Dot(delta, facing) : delta.magnitude;
        }

        static Vector3 Facing(Pose pose)
        {
            var facing = Vector3.ProjectOnPlane(pose.rotation * Vector3.forward, Vector3.up);
            return facing.sqrMagnitude < 0.0001f ? Vector3.forward : facing.normalized;
        }

        Pose ActorPose(CastPerformer actor, float t)
        {
            return SamplePose != null ? SamplePose(actor.Id, t) : new Pose(actor.Root.position, actor.Root.rotation);
        }

        SkillDefinition Definition(string id)
        {
            foreach (var skill in Data.skills) if (skill.id == id) return skill;
            return null;
        }

        static CastPerformer FindActor(IList<CastPerformer> cast, string id)
        {
            foreach (var actor in cast) if (actor.Id == id) return actor;
            return null;
        }

        public void Dispose()
        {
            energy.Dispose();
        }
    }
}

