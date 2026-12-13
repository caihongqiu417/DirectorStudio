using System;
using UnityEngine;

namespace NpcSandbox.Unity
{
    /// <summary>按演员编号把片段映射到宿主 Animator 状态。位移、技能和实际命中由宿主控制。</summary>
    [RequireComponent(typeof(Animator))]
    public sealed class NpcAnimator : MonoBehaviour
    {
        [Serializable]
        public struct Binding
        {
            public string action;
            [Tooltip("完整状态路径，例如 Base Layer.Talk")]
            public string state;
        }

        public NpcPlayer player;
        public string actor;
        [Min(0)] public int layer;
        public string restingState;
        public Binding[] bindings = Array.Empty<Binding>();
        [Min(0)] public float fadeSeconds = .12f;

        Animator animator;
        NpcPlayer source;
        bool controlling;

        void OnEnable()
        {
            animator = GetComponent<Animator>();
            source = player;
            if (!source) return;
            source.CueStarted += StartCue;
            source.CueEnded += EndCue;
            source.Interrupted += Rest;
        }

        void OnDisable()
        {
            if (!source) return;
            source.CueStarted -= StartCue;
            source.CueEnded -= EndCue;
            source.Interrupted -= Rest;
            Rest();
        }

        void StartCue(Cue cue)
        {
            // 技能须由宿主先判定是否允许释放，再自行选择技能动作。
            if (cue.actor != actor || cue.action == "skill") return;
            foreach (var mapping in bindings)
            {
                if (mapping.action != cue.action) continue;
                controlling = CrossFade(mapping.state, (source.Frame - cue.frame) / (float)source.Fps);
                return;
            }
        }

        void EndCue(Cue cue)
        {
            if (cue.actor == actor) Rest();
        }

        void Rest()
        {
            if (!controlling) return;
            controlling = false;
            CrossFade(restingState, 0);
        }

        bool CrossFade(string state, float offsetSeconds)
        {
            if (!animator || !animator.isActiveAndEnabled || !animator.runtimeAnimatorController ||
                string.IsNullOrEmpty(state) || layer < 0 || layer >= animator.layerCount) return false;
            int hash = Animator.StringToHash(state);
            if (!animator.HasState(layer, hash)) return false;
            animator.CrossFadeInFixedTime(hash, Mathf.Max(0, fadeSeconds), layer, offsetSeconds);
            return true;
        }
    }
}
