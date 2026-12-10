using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Playables;

namespace CinematicDirector
{
    public sealed partial class CastPerformer
    {
        struct Entry
        {
            public CastGaitSample sample;
            public int slot;
        }

        sealed class Band
        {
            public float slope;
            public readonly List<Entry> entries = new List<Entry>();
        }

        readonly List<Band> walkGaits = new List<Band>();
        readonly List<Band> runGaits = new List<Band>();
        readonly Dictionary<string, Entry> namedGaits = new Dictionary<string, Entry>();
        internal IEnumerable<CastGaitSample> SelectableGaits
        {
            get { foreach (var entry in namedGaits.Values) yield return entry.sample; }
        }
        public bool HasTerrainGaits => walkGaits.Count > 0 || runGaits.Count > 0;
        public bool GaitHasSupport { get; private set; }
        public float GaitSlopeDegrees { get; private set; }
        public float GaitSpeedMetersPerSecond { get; private set; }

        /// <summary>该片段在当前全身混合器的实际权重，包含动作段或受击对步态的覆盖。</summary>
        public float GetGaitWeight(AnimationClip clip)
        {
            float weight = 0f;
            for (int i = 0; i < players.Count; i++)
                if (players[i].GetAnimationClip() == clip) weight += mixer.GetInputWeight(i);
            return weight;
        }

        void BindTerrainGaits(CastRig rig)
        {
            if (rig.terrainGaits == null) return;
            foreach (CastGaitSample sample in rig.terrainGaits)
            {
                if (!sample.clip || sample.clip.length <= 0f || sample.speedMetersPerSecond <= 0f) continue;
                if (sample.motion != CastMotion.Walk && sample.motion != CastMotion.Run) continue;
                var bands = sample.motion == CastMotion.Walk ? walkGaits : runGaits;
                var band = bands.Find(item => item.slope == sample.slopeDegrees);
                if (band == null)
                {
                    band = new Band { slope = sample.slopeDegrees };
                    bands.Add(band);
                }
                bool sameSpeed = band.entries.Exists(entry => entry.sample.speedMetersPerSecond == sample.speedMetersPerSecond);
                bool named = !string.IsNullOrWhiteSpace(sample.id);
                if (named && namedGaits.ContainsKey(sample.id))
                {
                    Debug.LogWarning($"步态编号 {sample.id} 在外观 {rig.id} 中重复，手选时使用首项。");
                    named = false;
                }
                if (sameSpeed && !named) continue;
                var registered = new Entry { sample = sample, slot = AddClip(sample.clip) };
                if (!sameSpeed) band.entries.Add(registered);
                if (named) namedGaits.Add(sample.id, registered);
            }
            PrepareBands(rig, CastMotion.Walk, walkGaits);
            PrepareBands(rig, CastMotion.Run, runGaits);
        }

        void PrepareBands(CastRig rig, CastMotion motion, List<Band> bands)
        {
            if (bands.Count == 0) return;
            if (!bands.Exists(item => item.slope == 0f) && slots.TryGetValue(motion, out int slot))
            {
                // 仅有斜坡素材时，平地仍使用原角色同槽位的动作。
                var flat = new Band();
                var sample = new CastGaitSample { motion = motion, clip = rig.clips[motion] };
                flat.entries.Add(new Entry { sample = sample, slot = slot });
                bands.Add(flat);
            }
            bands.Sort((a, b) => a.slope.CompareTo(b.slope));
            foreach (var band in bands)
                band.entries.Sort((a, b) => a.sample.speedMetersPerSecond.CompareTo(b.sample.speedMetersPerSecond));
        }

        void SetGait(CastMotion motion, List<Band> bands, float cycles, float weight)
        {
            if (!GaitHasSupport || bands.Count == 0)
            {
                SetLoop(motion, cycles, weight, true);
                return;
            }
            if (weight <= 0f) return;

            int high = 0;
            while (high < bands.Count - 1 && bands[high].slope < GaitSlopeDegrees) high++;
            int low = Math.Max(0, high - 1);
            float mix = Mathf.InverseLerp(bands[low].slope, bands[high].slope, GaitSlopeDegrees);
            SetBand(bands[low], cycles, weight * (1f - mix));
            if (mix > 0f) SetBand(bands[high], cycles, weight * mix);
        }

        void SetBand(Band band, float cycles, float weight)
        {
            if (weight <= 0f) return;
            var entries = band.entries;
            int high = 0;
            while (high < entries.Count - 1 && entries[high].sample.speedMetersPerSecond < GaitSpeedMetersPerSecond) high++;
            int low = Math.Max(0, high - 1);
            float mix = Mathf.InverseLerp(entries[low].sample.speedMetersPerSecond,
                                          entries[high].sample.speedMetersPerSecond, GaitSpeedMetersPerSecond);
            SetEntry(entries[low], cycles, weight * (1f - mix));
            if (mix > 0f) SetEntry(entries[high], cycles, weight * mix);
        }

        void SetEntry(Entry entry, float cycles, float weight)
        {
            players[entry.slot].SetTime(Mathf.Repeat(cycles + entry.sample.leftPlantPhase, 1f) * lengths[entry.slot]);
            mixer.SetInputWeight(entry.slot, weight);
        }

        bool ManualAt(int segment, out Entry entry)
        {
            entry = default;
            if (segment < 0 || segment >= Actor.route.Count) return false;
            var waypoint = Actor.route[segment];
            return waypoint.gaitAppearance == Actor.appearance && !string.IsNullOrEmpty(waypoint.gaitSample)
                && namedGaits.TryGetValue(waypoint.gaitSample, out entry);
        }

        void ApplySegmentGait(int segment, float seconds, float distance, float move)
        {
            if (move <= 0f || !ManualAt(segment, out var current)) return;
            const float fadeSeconds = .15f;
            float start = segment == 0 ? 0f : Actor.route[segment-1].seconds;
            float end = Actor.route[segment].seconds;
            float window = Mathf.Min(fadeSeconds, (end-start)*.5f);
            if (window <= 0f) return;

            // 两段均指定了动作时，穿过交界处直接在两段之间淡变。
            // 只有本段指定动作时，保持相邻自由走位或自动地形步态。
            float currentWeight = 1f, otherWeight = 0f;
            Entry other = default;
            if (seconds < start+window)
            {
                float enter = Mathf.SmoothStep(0f,1f,(seconds-start)/window);
                if (ManualAt(segment-1,out other)) otherWeight = (1f-enter)*.5f;
                currentWeight = otherWeight>0f ? 1f-otherWeight : enter;
            }
            else if (seconds > end-window)
            {
                float leave = Mathf.SmoothStep(0f,1f,(end-seconds)/window);
                if (ManualAt(segment+1,out other)) otherWeight = (1f-leave)*.5f;
                currentWeight = otherWeight>0f ? 1f-otherWeight : leave;
            }
            float total = currentWeight + otherWeight;
            for (int i = 0; i < players.Count; i++) mixer.SetInputWeight(i,mixer.GetInputWeight(i)*(1f-total));
            if (slots.TryGetValue(CastMotion.Idle,out int idle))
                mixer.SetInputWeight(idle,mixer.GetInputWeight(idle)+(1f-move)*total);
            AddManual(current,distance,move*currentWeight);
            if (otherWeight>0f) AddManual(other,distance,move*otherWeight);
        }

        void AddManual(Entry entry,float distance,float weight)
        {
            float cycles=distance/Actor.GaitCycleMeters(entry.sample.motion)+phase;
            SetEntry(entry,cycles,mixer.GetInputWeight(entry.slot)+weight);
        }
    }
}
