using System;
using NpcSandbox.Unity;
using UnityEngine;

/// <summary>在排演时把发起者和技能 ID 映射到 Animator。施放授权与命中由游戏处理。</summary>
public sealed class NpcSkillAnimator : MonoBehaviour
{
    [Serializable]
    public struct Binding
    {
        public string actor;
        public string skill;
        public Animator animator;
        [Min(0)] public int layer;
        [Tooltip("包含层名的完整状态路径，例如 Base Layer.Cast")]
        public string state;
        [Tooltip("结束或打断时返回的完整状态路径，例如 Base Layer.Idle")]
        public string restingState;
    }

    [Tooltip("留空时使用同一物体的 NpcPlayer")]
    public NpcPlayer player;
    public Binding[] bindings = Array.Empty<Binding>();
    [Min(0)] public float fadeSeconds = .08f;

    NpcPlayer source;
    Cue active;
    Binding current;

    void OnEnable()
    {
        source = player ? player : GetComponent<NpcPlayer>();
        if (!source) return;
        source.SkillRequested += StartSkill;
        source.CueEnded += EndCue;
        source.Interrupted += StopSkill;
        source.Finished += StopSkill;
    }

    void OnDisable()
    {
        if (source)
        {
            source.SkillRequested -= StartSkill;
            source.CueEnded -= EndCue;
            source.Interrupted -= StopSkill;
            source.Finished -= StopSkill;
        }
        StopSkill();
        source = null;
    }

    static bool CanPlay(Binding row, string path)
    {
        var animator = row.animator;
        return animator && animator.isActiveAndEnabled && animator.runtimeAnimatorController &&
            row.layer >= 0 && row.layer < animator.layerCount && !string.IsNullOrWhiteSpace(path) &&
            animator.HasState(row.layer, Animator.StringToHash(path));
    }

    void StartSkill(Cue cue)
    {
        // 前一个订阅者可能已中断排演。事件只给 Cue，迟到量取自本次播放的音频时钟。
        if (!source || !source.Scheduled || source.Fps <= 0 || cue == null || cue.action != "skill") return;
        int lateFrames = source.Frame - cue.frame;
        if (lateFrames < 0 || lateFrames >= cue.frames) return;
        foreach (var row in bindings ?? Array.Empty<Binding>())
        {
            if (row.actor != cue.actor || row.skill != cue.skill) continue;
            // 必须有可用的退出状态，防止残留在循环施法动作里。
            if (!CanPlay(row, row.state) || !CanPlay(row, row.restingState)) break;
            float offset = lateFrames / (float)source.Fps;
            float fade = Mathf.Clamp(fadeSeconds, 0, (cue.frames - lateFrames) / (float)source.Fps);
            active = cue;
            current = row;
            row.animator.CrossFadeInFixedTime(Animator.StringToHash(row.state), fade, row.layer, offset);
            return;
        }
        Debug.LogWarning($"未绑定可用的技能动画或待机状态，跳过 {cue.actor} / {cue.skill}", this);
    }

    void EndCue(Cue cue)
    {
        if (cue == active) StopSkill();
    }

    void StopSkill()
    {
        if (active == null) return;
        var row = current;
        active = null;
        current = default;
        if (CanPlay(row, row.restingState))
            row.animator.PlayInFixedTime(Animator.StringToHash(row.restingState), row.layer, 0f);
    }
}
