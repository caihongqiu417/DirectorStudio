using System;
using System.Collections.Generic;
using NpcSandbox.Unity;
using CinematicDirector;

namespace NpcSandbox.SkillStudio
{
    /// <summary>把沙盒技能意图排入已有工作台。预览只读，确认后才改工作台的技能轨。</summary>
    public sealed class SkillStudioBridge
    {
        public struct Placement
        {
            public string skillId, skillName, casterId, targetId;
            public float seconds, duration;
        }

        readonly SkillWorkbench board;
        readonly CastData cast;
        readonly IReadOnlyDictionary<string, string> actorIds;
        readonly List<SkillUse> previous = new List<SkillUse>();

        public SkillStudioBridge(SkillWorkbench board, CastData cast, IReadOnlyDictionary<string, string> actorIds)
        {
            this.board = board ?? throw new ArgumentNullException(nameof(board));
            this.cast = cast ?? throw new ArgumentNullException(nameof(cast));
            this.actorIds = actorIds ?? throw new ArgumentNullException(nameof(actorIds));
        }

        SkillDefinition Definition(string id)
        {
            var skill = board.Data.skills.Find(s => s != null && s.id == id);
            if (skill == null || string.IsNullOrWhiteSpace(id) ||
                !(skill.Duration >= .2f && skill.Duration <= 15f))
                throw new ArgumentException("技能不存在或时长不在 0.2 至 15 秒内 " + id);
            return skill;
        }

        /// <summary>只向生成器提供宿主允许的技能。起势、生效和收势全部计入排演时长。</summary>
        public void Configure(PrepareRequest request, params string[] allow)
        {
            if (request == null) throw new ArgumentNullException(nameof(request));
            if (allow == null || allow.Length > 32) throw new ArgumentException("最多指定 32 项技能");
            var seconds = new Dictionary<string, float>(StringComparer.Ordinal);
            foreach (string id in allow) seconds.Add(id, Definition(id).Duration);
            request.skills = (string[])allow.Clone();
            request.skillSeconds = seconds;
        }

        string Resolve(string npcId)
        {
            if (npcId == null || !actorIds.TryGetValue(npcId, out string id) ||
                string.IsNullOrEmpty(id) || !cast.actors.Exists(a => a != null && a.id == id))
                throw new ArgumentException("找不到对应的片场演员 " + npcId);
            return id;
        }

        public Placement[] Preview(Take take, float atSeconds = 0f)
        {
            if (take == null || take.version != 1 || take.fps != 30 || take.frames < 1 || take.frames > 7200 ||
                take.cues == null || take.cues.Length < 1 || take.cues.Length > 40 ||
                !(atSeconds >= 0 && atSeconds < float.PositiveInfinity))
                throw new ArgumentException("台本或起始秒数无效");
            var result = new List<Placement>();
            int end = 0;
            foreach (var cue in take.cues)
            {
                if (cue == null || cue.frame < end || cue.frames < 1 || cue.frame > take.frames - cue.frames)
                    throw new ArgumentException("台本的动作帧有重叠或超出范围");
                end = cue.frame + cue.frames;
                if (cue.action != "skill") continue;
                var skill = Definition(cue.skill);
                if (take.skills != null && !Array.Exists(take.skills, id => id == cue.skill))
                    throw new ArgumentException("台本未允许这项技能 " + skill.id);
                if (skill.Duration > cue.frames / (float)take.fps + .00001f)
                    throw new ArgumentException("片段放不下技能，请用当前技能时长重新排演 " + skill.id);
                string caster = Resolve(cue.actor), target = Resolve(cue.target);
                if (caster == target) throw new ArgumentException("施法者与对手映射到了同一名演员");
                result.Add(new Placement {
                    skillId = skill.id, skillName = skill.name, casterId = caster, targetId = target,
                    seconds = atSeconds + cue.frame / (float)take.fps, duration = skill.Duration
                });
            }
            return result.ToArray();
        }

        /// <summary>
        /// 用同一实例确认重拍时，只替换本实例上次添加的技能。外部编辑的其他 SkillUse 保留。
        /// SkillWorkbench.Place 不接收目标，实际接触对象由场地、演员走位及技能范围决定。
        /// </summary>
        public SkillUse[] Apply(Take take, float atSeconds = 0f)
        {
            var plans = Preview(take, atSeconds);
            foreach (var old in previous) board.Data.uses.Remove(old);
            previous.Clear();
            foreach (var p in plans)
                previous.Add(board.Place(p.skillId, p.casterId, p.seconds));
            return previous.ToArray();
        }
    }
}
