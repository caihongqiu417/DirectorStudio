using System;
using System.Collections.Generic;
using CinematicDirector;
using NpcSandbox.Unity;
using NpcSandbox.SkillStudio;
using UnityEngine;

public sealed partial class CheckPlayer
{
    partial void VerifySkills()
    {
        using (var workbench = new SkillWorkbench(transform))
        {
            var data = SkillData.CreateDefault();
            workbench.Rebuild(data);
            var original = workbench.Place("amber-arc", "cast2", 0f);
            var cast = new CastData();
            cast.actors.Add(new CastActorData { id = "cast1" });
            cast.actors.Add(new CastActorData { id = "cast2" });
            var bridge = new SkillStudioBridge(workbench, cast,
                new Dictionary<string, string> { ["a"] = "cast2", ["b"] = "cast1" });
            var edit = new EditRequest {
                beats = new[] { new Beat { actor = "a", target = "b", action = "skill", skill = "tide-pulse", text = "演示" } }
            };
            bridge.Configure(edit, "tide-pulse");
            Check(edit.skills.Length == 1 && edit.skillSeconds["tide-pulse"] == data.skills[0].Duration &&
                  edit.ToJson().Contains("\"beats\"") && edit.ToJson().Contains("\"skillSeconds\""), "技能请求时长或改戏序列化无效");
            var take = JsonUtility.FromJson<Take>(player.LastJson);
            take.skills = edit.skills;
            take.cues[2].skill = "tide-pulse";
            var preview = bridge.Preview(take, 3f);
            Check(preview.Length == 1 && preview[0].targetId == "cast1" && data.uses.Count == 1, "预览误改原工程");
            var placed = bridge.Apply(take, 3f);
            Check(placed.Length == 1 && placed[0].casterId == "cast2" && data.uses.Count == 2 &&
                  Mathf.Abs(placed[0].time - 5.6f) < .0001f, "技能起点或演员映射错误");
            data.skills[0].recovery += 1;
            bool rejected = false;
            try { bridge.Apply(take); }
            catch (ArgumentException) { rejected = true; }
            Check(rejected && data.uses.Contains(placed[0]), "未拒绝过长技能，或校验失败后覆盖了已确认内容");
            data.skills[0].recovery -= 1;
            bridge.Apply(take, 2f);
            Check(data.uses.Count == 2 && data.uses.Contains(original) && !data.uses.Contains(placed[0]), "重拍误删或重复施法");
            Debug.Log("NPC_TEST_SKILLS_OK actor=" + placed[0].casterId + " seconds=" + placed[0].time);
        }
    }
}
