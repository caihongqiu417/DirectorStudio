using System;
using System.Collections.Generic;
using System.IO;
using UnityEngine;

namespace CinematicDirector
{
    public sealed partial class SkillWorkbench
    {
        static readonly string[] MotionNames = { "刺击", "施法", "横扫" };
        static readonly string[] MotionKeys = { "Strike", "Cast", "Sweep" };
        static readonly string[] EffectNames = { "冲击波", "弧形刃光", "电弧" };
        static readonly string[] AreaNames = { "圆形", "扇形", "直线" };
        static readonly string[] SceneryModes = { "穿过布景", "受布景阻挡" };
        static readonly string[] WaveModes = { "整片起效", "随波扩展" };
        static readonly string[] ReactionStyles = { "原有", "轻击", "重击" };
        static readonly string[] ReactionPoses = { "按来向", "正面受击", "侧身受击", "格挡", "后撤" };
        static readonly Color[] Palette = {
            new Color(.16f,.88f,1f), new Color(1f,.50f,.12f), new Color(.65f,.44f,1f),
            new Color(.28f,1f,.59f), new Color(1f,.27f,.37f)
        };

        int selectedSkill, selectedActor, selectedUse = -1;
        bool tuning, showLibrary, showRange = true, draggingRange, editReaction;
        string libraryStatus;
        readonly List<SkillDefinition> localSkills = new List<SkillDefinition>();
        static string LibraryPath => Path.Combine(Application.persistentDataPath, "SkillLibrary");

        public void DrawEditor(IList<CastPerformer> cast, float cursorSeconds)
        {
            actors = cast;
            GUILayout.BeginHorizontal();
            if (GUILayout.Button("新建技能"))
            {
                var created = new SkillDefinition { id = Guid.NewGuid().ToString("N"), name = "新技能" };
                Data.skills.Add(created);
                selectedSkill = Data.skills.Count - 1;
            }
            if (GUILayout.Button(showLibrary ? "收起本机库" : "打开本机库"))
            {
                showLibrary = !showLibrary;
                if (showLibrary) ReadLibrary();
            }
            GUILayout.EndHorizontal();
            if (showLibrary) DrawLibrary();

            if (Data.skills.Count == 0)
            {
                GUILayout.Label("新建一个技能，再选择演员施放。");
                return;
            }
            selectedSkill = Mathf.Clamp(selectedSkill, 0, Data.skills.Count - 1);
            string[] names = Data.skills.ConvertAll(skill => skill.name).ToArray();
            selectedSkill = GUILayout.SelectionGrid(selectedSkill, names, Mathf.Min(3, names.Length));
            var current = Data.skills[selectedSkill];

            GUILayout.BeginHorizontal();
            current.name = GUILayout.TextField(current.name, 40);
            if (GUILayout.Button("存入本机库", GUILayout.Width(97))) SaveLocal(current);
            GUILayout.EndHorizontal();
            if (!string.IsNullOrEmpty(libraryStatus)) GUILayout.Label(libraryStatus);
            if (selectedUse >= 0 && selectedUse < Data.uses.Count)
            {
                var use = Data.uses[selectedUse];
                if (use.skillId == current.id)
                {
                    bool shared = Data.uses.Exists(other => other != use && other.skillId == current.id);
                    GUILayout.Label(shared ? "多次施放共用此技能" : "仅此段使用  ·  " + use.time.ToString("0.00") + " s");
                }
            }

            GUILayout.Label("演员动作");
            int motion = GUILayout.SelectionGrid(Mathf.Max(0, Array.IndexOf(MotionKeys, current.motion)), MotionNames, 3);
            current.motion = MotionKeys[motion];
            DrawReaction(current);
            GUILayout.Label("释放特效");
            current.effect = (SkillEffect)GUILayout.SelectionGrid((int)current.effect, EffectNames, 3);
            if (current.effect == SkillEffect.Wave)
                current.expandWithWave = GUILayout.SelectionGrid(current.expandWithWave ? 1 : 0, WaveModes, 2) == 1;
            GUILayout.Label("作用范围");
            current.area = (SkillArea)GUILayout.SelectionGrid((int)current.area, AreaNames, 3);
            current.range = Slider(current.area == SkillArea.Disc ? "半径" : "距离", current.range, .3f, 12f, "m");
            if (current.area == SkillArea.Sector)
                current.angle = Slider("张角", current.angle, 10f, 300f, "°");
            if (current.area == SkillArea.Lane)
                current.width = Slider("宽度", current.width, .25f, 6f, "m");

            current.blockedByScenery = GUILayout.SelectionGrid(current.blockedByScenery ? 1 : 0, SceneryModes, 2) == 1;
            if (current.blockedByScenery)
            {
                float height = Slider("判定离地", current.ContactHeight, .05f, 3f, "m");
                if (height != current.ContactHeight) current.blockingHeight = height;
            }

            GUILayout.BeginHorizontal();
            showRange = GUILayout.Toggle(showRange, "视口范围");
            tuning = GUILayout.Toggle(tuning, "调时序与颜色");
            GUILayout.EndHorizontal();
            if (tuning)
            {
                current.windup = Slider("起效延迟", current.windup, .02f, 2f, "s");
                current.active = Slider("生效时长", current.active, .04f, 2f, "s");
                current.recovery = Slider("收势", current.recovery, .05f, 2f, "s");
                current.height = Slider("上下高度", current.height, .2f, 5f, "m");
                current.brightness = Slider("亮度", current.brightness, .25f, 2.5f, "×");
                GUILayout.BeginHorizontal();
                GUILayout.Label("光色", GUILayout.Width(36));
                Color old = GUI.backgroundColor;
                foreach (var color in Palette)
                {
                    GUI.backgroundColor = color;
                    bool match = Mathf.Abs(color.r-current.color.r) + Mathf.Abs(color.g-current.color.g) +
                                 Mathf.Abs(color.b-current.color.b) < .10f;
                    if (GUILayout.Button(match ? "●" : " ", GUILayout.MinWidth(22))) current.color = color;
                }
                GUI.backgroundColor = old;
                GUILayout.EndHorizontal();
            }

            GUILayout.Space(6);
            if (cast.Count == 0)
            {
                GUILayout.Label("先添加演员，再把技能放入演出。");
                return;
            }
            var actorNames = new string[cast.Count];
            for (int i = 0; i < cast.Count; i++) actorNames[i] = cast[i].Label;
            GUILayout.Label("施法演员");
            selectedActor = GUILayout.SelectionGrid(Mathf.Clamp(selectedActor, 0, cast.Count - 1), actorNames,
                                                    Mathf.Min(3, cast.Count));
            if (GUILayout.Button("用在演出  ·  " + cursorSeconds.ToString("0.00") + " s"))
            {
                Place(current.id, cast[selectedActor].Id, cursorSeconds);
                selectedUse = Data.uses.Count - 1;
            }
            DrawUses(cast, cursorSeconds);
        }

        void DrawReaction(SkillDefinition skill)
        {
            GUILayout.BeginHorizontal();
            GUILayout.Label("对手受击");
            if (skill.reaction != null && skill.reaction.style != ReactionStyle.Original)
                editReaction = GUILayout.Toggle(editReaction, "调受击", GUI.skin.button, GUILayout.Width(92));
            GUILayout.EndHorizontal();
            var before = skill.reaction?.style ?? ReactionStyle.Original;
            var choice = (ReactionStyle)GUILayout.SelectionGrid((int)before, ReactionStyles, 3);
            if (choice != before) skill.reaction = SkillReaction.Preset(choice);
            if (choice == ReactionStyle.Original || !editReaction) return;

            var response = skill.reaction;
            response.pose = (ReactionPose)GUILayout.SelectionGrid((int)response.pose, ReactionPoses, 3);
            response.weight = Slider("峰值权重", response.weight, 0, 1, "");
            response.duration = Slider("总时长", response.duration, .12f, 2.5f, "s");
            response.attack = Slider("进入", response.attack, 0, .6f, "s");
            response.release = Slider("收回", response.release, 0, .8f, "s");
        }

        void DrawUses(IList<CastPerformer> cast, float cursorSeconds)
        {
            if (Data.uses.Count == 0) return;
            var labels = new string[Data.uses.Count];
            for (int i = 0; i < labels.Length; i++)
            {
                var use = Data.uses[i];
                var actor = FindActor(cast, use.casterId);
                var skill = Data.skills.Find(s => s.id == use.skillId);
                labels[i] = use.time.ToString("0.00") + " s   " + (actor?.Label ?? "缺少演员") + "  ·  " + (skill?.name ?? "缺少技能");
            }
            GUILayout.Label("演出里的施放");
            int clicked = GUILayout.SelectionGrid(selectedUse, labels, 1);
            if (clicked >= 0 && clicked != selectedUse)
            {
                selectedUse = clicked;
                var use = Data.uses[clicked];
                int index = Data.skills.FindIndex(s => s.id == use.skillId);
                if (index >= 0) selectedSkill = index;
                for (int i = 0; i < cast.Count; i++)
                    if (cast[i].Id == use.casterId) selectedActor = i;
            }
            if (selectedUse < 0 || selectedUse >= Data.uses.Count) return;
            string useId = Data.uses[selectedUse].id;
            if (GUILayout.Button("仅调整这次"))
            {
                var variant = MakeUseVariant(useId);
                if (variant != null)
                {
                    selectedSkill = Data.skills.IndexOf(variant);
                    GUI.ScrollTo(new Rect(0, 0, 1, 1));
                }
            }
            if (finishedUses.TryGetValue(useId, out int hits) && hits == 0)
                GUILayout.Label("本次落空 · 无目标受击");
            foreach (var contact in contacts)
            {
                if (contact.useId != Data.uses[selectedUse].id) continue;
                var target = FindActor(cast, contact.targetId);
                string result = contact.obstacle != null ? "被布景挡住" : "受击";
                string description = target != null ? target.Label + "  ·  " + result : "冲击波触及布景";
                GUILayout.Label(contact.time.ToString("0.00") + " s   " + description);
            }
            foreach (var pair in reactions)
                if (pair.Value.contact.useId == useId && !pair.Value.clipAvailable)
                    GUILayout.Label((FindActor(cast, pair.Key)?.Label ?? "演员") + "缺少所选受击动作");
            GUILayout.BeginHorizontal();
            if (GUILayout.Button("移到游标")) Data.uses[selectedUse].time = Mathf.Max(0, cursorSeconds);
            if (GUILayout.Button("改施法者")) Data.uses[selectedUse].casterId = cast[selectedActor].Id;
            if (GUILayout.Button("移除此段"))
            {
                Data.uses.RemoveAt(selectedUse);
                selectedUse = -1;
            }
            GUILayout.EndHorizontal();
        }

        static float Slider(string label, float current, float min, float max, string unit)
        {
            GUILayout.BeginHorizontal();
            GUILayout.Label(label, GUILayout.Width(68));
            float value = GUILayout.HorizontalSlider(current, min, max);
            GUILayout.Label(value.ToString(unit == "°" ? "0" : "0.00") + unit, GUILayout.Width(60));
            GUILayout.EndHorizontal();
            return value;
        }

        void SaveLocal(SkillDefinition skill)
        {
            if (string.IsNullOrWhiteSpace(skill.name)) { libraryStatus = "请先填写名称。"; return; }
            try
            {
                Directory.CreateDirectory(LibraryPath);
                string file = Path.Combine(LibraryPath, Hash128.Compute(skill.id).ToString() + ".json");
                File.WriteAllText(file, JsonUtility.ToJson(skill, true));
                if (showLibrary) ReadLibrary();
                libraryStatus = "已保存「" + skill.name + "」";
            }
            catch (IOException e) { libraryStatus = e.Message; }
            catch (UnauthorizedAccessException e) { libraryStatus = e.Message; }
        }

        void ReadLibrary()
        {
            localSkills.Clear();
            if (!Directory.Exists(LibraryPath)) return;
            try
            {
                foreach (var path in Directory.GetFiles(LibraryPath, "*.json"))
                {
                    var skill = JsonUtility.FromJson<SkillDefinition>(File.ReadAllText(path));
                    if (skill != null && !string.IsNullOrEmpty(skill.id)) localSkills.Add(skill);
                }
                localSkills.Sort((a, b) => string.Compare(a.name, b.name, StringComparison.CurrentCulture));
            }
            catch (Exception e) when (e is IOException || e is UnauthorizedAccessException || e is ArgumentException)
            { libraryStatus = e.Message; }
        }

        void DrawLibrary()
        {
            if (localSkills.Count == 0) GUILayout.Label("本机库为空。选好技能后点「存入本机库」。");
            foreach (var stored in localSkills)
            {
                if (!GUILayout.Button("载入  ·  " + stored.name)) continue;
                var copy = JsonUtility.FromJson<SkillDefinition>(JsonUtility.ToJson(stored));
                int index = Data.skills.FindIndex(s => s.id == copy.id);
                if (index < 0) { index = Data.skills.Count; Data.skills.Add(copy); }
                else Data.skills[index] = copy;
                selectedSkill = index;
                showLibrary = false;
                libraryStatus = "已载入「" + copy.name + "」";
                break;
            }
        }
    }
}

