using System.Collections.Generic;
using System.Globalization;
using UnityEngine;

namespace CinematicDirector
{
    public sealed partial class CastWorkbench
    {
        bool editGait, gaitMeasured, editRouteGait;
        int gaitLeg;
        CastMotion gaitMotion = CastMotion.Walk;
        CastPerformer gaitPerformer;
        CastMotion displayedGait;
        float displayedMeters, leftEstimate, rightEstimate;
        string gaitMetersText;
        readonly HashSet<AnimationClip> displayedGaitClips = new HashSet<AnimationClip>();

        void DrawGait(CastPerformer performer)
        {
            var actor = performer.Actor;
            var rig = rigs[actor.appearance];
            GUILayout.Label(actor.label + " · " + rig.label);
            bool faceRoute=GUILayout.Toggle(actor.faceRouteAtRest,"停步时沿路线朝向");
            if(faceRoute!=actor.faceRouteAtRest)actor.faceRouteAtRest=faceRoute;
            if (performer.HasFootingProfile)
            {
                bool adaptFeet = GUILayout.Toggle(actor.adaptFeetToGround, "双脚随地面高低调整");
                if (adaptFeet != actor.adaptFeetToGround) actor.adaptFeetToGround = adaptFeet;
                if (actor.adaptFeetToGround)
                    actor.lockPlantedFeet = GUILayout.Toggle(actor.lockPlantedFeet, "落脚时固定脚掌位置");
            }
            else GUILayout.Label("此外观尚未登记鞋底与支撑动作。");
            if (performer.HasTerrainGaits)
            {
                actor.useTerrainGaits = GUILayout.Toggle(actor.useTerrainGaits, "按地形选动作");
                if (actor.useTerrainGaits && performer.GaitHasSupport)
                    GUILayout.Label($"行进坡度 {performer.GaitSlopeDegrees:0.#}°　速度 {performer.GaitSpeedMetersPerSecond:0.##} 米/秒");
                displayedGaitClips.Clear();
                foreach (var sample in rig.terrainGaits)
                {
                    if (!sample.clip || !displayedGaitClips.Add(sample.clip)) continue;
                    float weight = performer.GetGaitWeight(sample.clip);
                    if (weight >= .01f) GUILayout.Label($"{sample.clip.name}　{weight:P0}");
                }
            }

            if (actor.route.Count > 0 && (performer.HasTerrainGaits || actor.route.Exists(p => !string.IsNullOrEmpty(p.gaitSample))))
            {
                editRouteGait = GUILayout.Toggle(editRouteGait, "指定一段走位的动作", GUI.skin.button);
                if (editRouteGait) DrawRouteGait(performer);
            }

            gaitMotion = GUILayout.Toolbar(gaitMotion == CastMotion.Walk ? 0 : 1, new[] { "步行", "跑步" }) == 0
                ? CastMotion.Walk : CastMotion.Run;
            if (!rig.clips.TryGetValue(gaitMotion, out var clip))
            {
                GUILayout.Label("此外观未登记此基础动作。");
                return;
            }
            float current = actor.GaitCycleMeters(gaitMotion);
            if (gaitPerformer != performer || displayedGait != gaitMotion || current != displayedMeters)
            {
                if (gaitPerformer != performer || displayedGait != gaitMotion) gaitMeasured = false;
                gaitPerformer = performer;
                displayedGait = gaitMotion;
                displayedMeters = current;
                gaitMetersText = current.ToString("0.####", CultureInfo.InvariantCulture);
            }

            GUILayout.Label(clip.name + "　·　左脚落地到下次左脚落地");
            GUILayout.BeginHorizontal();
            GUILayout.Label("前进距离（米）");
            gaitMetersText = GUILayout.TextField(gaitMetersText, GUILayout.Width(82));
            GUILayout.EndHorizontal();
            bool valid = float.TryParse(gaitMetersText, NumberStyles.Float, CultureInfo.InvariantCulture, out float meters)
                && meters > 0f && !float.IsInfinity(meters);
            bool enabled = GUI.enabled;
            GUILayout.BeginHorizontal();
            GUI.enabled = enabled && valid && meters != current &&
                gaitMetersText != current.ToString("0.####", CultureInfo.InvariantCulture);
            if (GUILayout.Button("应用步幅")) actor.SetGaitCycleMeters(gaitMotion, meters);
            GUI.enabled = enabled && actor.FindGaitCycle(gaitMotion) != null;
            if (GUILayout.Button("恢复默认")) actor.SetGaitCycleMeters(gaitMotion, 0f);
            GUI.enabled = enabled;
            GUILayout.EndHorizontal();

            if (GUILayout.Button("从鞋底测步幅"))
            {
                TryMeasureGaitCycle(actor.id, gaitMotion, out leftEstimate, out rightEstimate);
                gaitMeasured = true;
            }
            if (!gaitMeasured) return;
            if (leftEstimate <= 0f && rightEstimate <= 0f)
            {
                GUILayout.Label("没有量到鞋底后摆，可手动填写距离。");
                return;
            }
            GUILayout.Label("选择一只脚的估值，原速播放查看着地效果。");
            GUILayout.BeginHorizontal();
            if (leftEstimate > 0f && GUILayout.Button($"用左脚 {leftEstimate:0.###} 米"))
                actor.SetGaitCycleMeters(gaitMotion, leftEstimate);
            if (rightEstimate > 0f && GUILayout.Button($"用右脚 {rightEstimate:0.###} 米"))
                actor.SetGaitCycleMeters(gaitMotion, rightEstimate);
            GUILayout.EndHorizontal();
        }

        void DrawRouteGait(CastPerformer performer)
        {
            var actor = performer.Actor;
            gaitLeg = Mathf.Clamp(gaitLeg, 0, actor.route.Count - 1);
            GUILayout.BeginHorizontal();
            if (GUILayout.Button("‹", GUILayout.Width(36))) gaitLeg = Mathf.Max(0, gaitLeg - 1);
            float startTime = gaitLeg == 0 ? 0f : actor.route[gaitLeg - 1].seconds;
            GUILayout.Label($"第 {gaitLeg + 1} 段　{startTime:0.##} 至 {actor.route[gaitLeg].seconds:0.##} 秒");
            if (GUILayout.Button("›", GUILayout.Width(36))) gaitLeg = Mathf.Min(actor.route.Count - 1, gaitLeg + 1);
            GUILayout.EndHorizontal();
            var leg = actor.route[gaitLeg];
            bool specified = !string.IsNullOrEmpty(leg.gaitSample);
            if (GUILayout.Toggle(!specified, "随演员步态", GUI.skin.button) && specified)
            {
                leg.gaitSample = null;
                leg.gaitAppearance = null;
                specified = false;
            }
            bool available = false;
            foreach (var sample in performer.SelectableGaits)
            {
                bool active = specified && leg.gaitAppearance == actor.appearance && leg.gaitSample == sample.id;
                available |= active;
                if (GUILayout.Toggle(active, sample.clip.name, GUI.skin.button) && !active)
                {
                    leg.gaitSample = sample.id;
                    leg.gaitAppearance = actor.appearance;
                    available = true;
                }
            }
            if (specified && !available) GUILayout.Label("已保存的动作在当前外观中不可用，播放沿用演员步态。");
        }
    }
}
