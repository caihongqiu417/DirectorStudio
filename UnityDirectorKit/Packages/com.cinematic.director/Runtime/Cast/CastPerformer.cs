using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Animations;
using UnityEngine.Playables;

namespace CinematicDirector
{
    internal sealed class CastRig
    {
        public string id, label, hand;
        public GameObject prefab;
        public CastSkeleton skeleton;
        public CastGaitSample[] terrainGaits;
        public Material palette;
        public float scale, yaw, groundOffsetMeters;
        public Dictionary<CastMotion, AnimationClip> clips = new Dictionary<CastMotion, AnimationClip>();
    }

    public sealed partial class CastPerformer : IDisposable
    {
        public string Id => Actor.id;
        public string Label => Actor.label;
        public int Team => Actor.team;
        public Transform Root { get; }
        public Transform Hand { get; }
        public CastActorData Actor { get; }
        public float MaxHitDuration => Mathf.Max(ClipLength(CastMotion.Hit), ClipLength(CastMotion.HitSide));

        readonly PlayableGraph graph;
        readonly AnimationMixerPlayable mixer;
        readonly Dictionary<CastMotion, int> slots = new Dictionary<CastMotion, int>();
        readonly List<AnimationClipPlayable> players = new List<AnimationClipPlayable>();
        readonly List<float> lengths = new List<float>();
        readonly float phase;

        internal float ClipLength(CastMotion motion) => slots.TryGetValue(motion, out int i) ? lengths[i] : 0f;

        internal CastPerformer(CastActorData data, CastRig rig, Transform stage)
        {
            Actor = data;
            Root = new GameObject(data.label).transform;
            Root.SetParent(stage, false);
            var model = UnityEngine.Object.Instantiate(rig.prefab, Root);
            model.transform.localPosition += Vector3.up * rig.groundOffsetMeters;
            model.transform.localScale *= rig.scale;
            model.transform.localRotation *= Quaternion.Euler(0f, rig.yaw, 0f);
            if (rig.palette != null)
                foreach (Renderer part in model.GetComponentsInChildren<Renderer>(true))
                    part.sharedMaterial = rig.palette;

            var animator = model.GetComponentInChildren<Animator>();
            if (animator == null) animator = model.AddComponent<Animator>();
            animator.applyRootMotion = false;
            animator.cullingMode = AnimatorCullingMode.AlwaysAnimate;
            Hand = FindHand(model.transform, animator, rig.hand);
            BindContactSkeleton(model.transform, animator, rig.skeleton);

            graph = PlayableGraph.Create("群戏 / " + data.label);
            graph.SetTimeUpdateMode(DirectorUpdateMode.Manual);
            mixer = AnimationMixerPlayable.Create(graph, rig.clips.Count);
            foreach (var item in rig.clips)
                slots.Add(item.Key, AddClip(item.Value));
            BindTerrainGaits(rig);
            BindFootSupport(rig, model.transform);
            AnimationPlayableOutput.Create(graph, "演员姿态", animator).SetSourcePlayable(mixer);
            graph.Play();
            uint hash = 17;
            foreach (char c in Id) hash = unchecked(hash * 31u + c);
            phase = (hash % 997) / 997f;
            Sample(0f, 0f, 0f);
            CaptureFramingBounds();
        }

        static Transform FindHand(Transform model, Animator animator, string path)
        {
            if (!string.IsNullOrEmpty(path))
            {
                var exact = model.Find(path);
                if (exact != null) return exact;
                foreach (Transform child in model.GetComponentsInChildren<Transform>(true))
                    if (child.name == path) return child;
            }
            if (animator.isHuman)
            {
                var hand = animator.GetBoneTransform(HumanBodyBones.RightHand);
                if (hand != null) return hand;
            }
            return model;
        }

        int AddClip(AnimationClip clip)
        {
            int index = players.Count;
            if (mixer.GetInputCount() <= index) mixer.SetInputCount(index + 1);
            var playable = AnimationClipPlayable.Create(graph, clip);
            playable.SetApplyFootIK(false);
            playable.SetSpeed(0);
            graph.Connect(playable, 0, mixer, index);
            players.Add(playable);
            lengths.Add(clip.length);
            return index;
        }

        internal void Sample(float seconds, float distance, float speed, float? slopeDegrees = null, int segment = -1,
            bool evaluatePose = true)
        {
            RestoreContactPose();
            GaitHasSupport = slopeDegrees.HasValue;
            GaitSlopeDegrees = slopeDegrees.GetValueOrDefault();
            GaitSpeedMetersPerSecond = speed;
            for (int i = 0; i < players.Count; i++) mixer.SetInputWeight(i, 0f);
            float move = Mathf.SmoothStep(0f, 1f, Mathf.Clamp01(speed / .7f));
            float requestedMove = move;
            bool walk = slots.ContainsKey(CastMotion.Walk) || (GaitHasSupport && walkGaits.Count > 0);
            bool run = slots.ContainsKey(CastMotion.Run) || (GaitHasSupport && runGaits.Count > 0);
            if (!walk && !run) move = 0f;
            float runWeight = !run ? 0f : !walk ? 1f : Mathf.SmoothStep(0f,1f,Mathf.InverseLerp(1.55f,2.95f,speed));
            SetLoop(CastMotion.Idle, seconds + phase, 1f - move);
            // Motion phase follows travelled metres so pausing or dragging backwards restores the same step.
            SetGait(CastMotion.Walk, walkGaits, distance / Actor.GaitCycleMeters(CastMotion.Walk) + phase, move * (1f - runWeight));
            SetGait(CastMotion.Run, runGaits, distance / Actor.GaitCycleMeters(CastMotion.Run) + phase, move * runWeight);
            ApplySegmentGait(segment, seconds, distance, requestedMove);
            foreach (var cue in Actor.cues)
            {
                if (cue.duration <= 0f || seconds < cue.seconds || seconds > cue.seconds + cue.duration) continue;
                Overlay(cue.motion, (seconds - cue.seconds) / cue.duration);
            }
            if (evaluatePose) graph.Evaluate(0f);
        }

        void SetLoop(CastMotion motion, float t, float weight, bool cycles = false)
        {
            if (weight <= 0f || !slots.TryGetValue(motion, out int i)) return;
            players[i].SetTime(Mathf.Repeat(cycles ? t * lengths[i] : t, Mathf.Max(.001f, lengths[i])));
            mixer.SetInputWeight(i, weight);
        }

        void Overlay(CastMotion motion, float normalizedTime)
        {
            float t = Mathf.Clamp01(normalizedTime);
            float blend = Mathf.SmoothStep(0f, 1f, Mathf.Min(1f, t * 9f, (1f - t) * 7f));
            BlendPose(motion, t, blend);
        }

        void BlendPose(CastMotion motion, float t, float blend)
        {
            if (!slots.TryGetValue(motion, out int index)) return;
            for (int i = 0; i < players.Count; i++)
                mixer.SetInputWeight(i, mixer.GetInputWeight(i) * (1f - blend));
            players[index].SetTime(t * lengths[index]);
            mixer.SetInputWeight(index, mixer.GetInputWeight(index) + blend);
        }

        internal void ApplyReaction(CastMotion motion, float phase, float weight)
        {
            RestoreContactPose();
            BlendPose(motion, phase, weight);
            graph.Evaluate(0f);
        }

        public void ApplySkillMotion(string motion, float normalizedTime)
        {
            if (!Enum.TryParse(motion, true, out CastMotion action)) return;
            RestoreContactPose();
            Overlay(action, normalizedTime);
            graph.Evaluate(0f);
        }

        internal void React(float elapsed, Vector3 direction)
        {
            var motion = Vector3.Dot(Root.right, direction) > .3f && slots.ContainsKey(CastMotion.HitSide)
                ? CastMotion.HitSide : CastMotion.Hit;
            React(elapsed,motion);
        }

        internal void React(float elapsed, CastMotion motion)
        {
            if (!slots.TryGetValue(motion, out int slot) || elapsed < 0f || elapsed >= lengths[slot]) return;
            RestoreContactPose();
            Overlay(motion, elapsed / Mathf.Max(.001f, lengths[slot]));
            graph.Evaluate(0f);
        }

        public void Dispose()
        {
            ReleaseContactSurface();
            if (graph.IsValid()) graph.Destroy();
            if (Root)
            {
                Root.gameObject.SetActive(false);
                UnityEngine.Object.Destroy(Root.gameObject);
            }
        }
    }
}
