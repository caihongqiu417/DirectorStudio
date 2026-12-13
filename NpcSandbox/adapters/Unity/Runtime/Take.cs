using System;
using System.Collections.Generic;
using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using UnityEngine;

namespace NpcSandbox.Unity
{
    [Serializable]
    public sealed class CastMember
    {
        public string id, name, role;
    }

    [Serializable]
    public class PrepareRequest
    {
        public string story, intervention, history, reference;
        public CastMember[] cast;
        public string[] skills, images;
        public Pin[] pins;
        [NonSerialized] public Dictionary<string, float> skillSeconds;

        // Unity 的 JsonUtility 无法直接写字典。只允许协议中的技能编号，并固定小数点格式。
        public string ToJson()
        {
            string json = JsonUtility.ToJson(this);
            if (skillSeconds == null || skillSeconds.Count == 0) return json;
            var body = new StringBuilder(json, 0, json.Length - 1, json.Length + 80);
            body.Append(",\"skillSeconds\":{");
            bool first = true;
            foreach (var pair in skillSeconds)
            {
                if (!Regex.IsMatch(pair.Key, @"\A[a-zA-Z0-9_.-]{1,64}\z") ||
                    !(pair.Value >= .2f && pair.Value <= 15f))
                    throw new ArgumentException("技能编号或时长无效");
                if (!first) body.Append(',');
                first = false;
                body.Append('"').Append(pair.Key).Append("\":")
                    .Append(pair.Value.ToString("R", CultureInfo.InvariantCulture));
            }
            return body.Append("}}").ToString();
        }
    }

    [Serializable]
    public sealed class Pin
    {
        public int shot;
        public string actor, action;
    }

    // 手动改戏时只传意图。服务重新计算语音、每拍起点和总长。
    [Serializable]
    public sealed class EditRequest : PrepareRequest
    {
        public Beat[] beats;
    }

    [Serializable]
    public sealed class Beat
    {
        public string actor, target, action, text, skill;
    }

    [Serializable]
    public sealed class Cue
    {
        public int frame, frames;
        public string actor, target, action, text, skill, pcm, camera;
    }

    [Serializable]
    public sealed class Take
    {
        public int version, fps, frames;
        public CastMember[] cast;
        public string[] skills;
        public Cue[] cues;
    }

    // 在播放前完成校验和语音解码。每段台词从其绝对帧开始，避免累积取整误差。
    internal sealed class PreparedTake
    {
        internal const int SampleRate = 24000;
        internal readonly Take Take;
        internal readonly float[] Audio;

        internal PreparedTake(string json, CancellationToken cancel)
        {
            if (string.IsNullOrWhiteSpace(json) || json.Length > 16 * 1024 * 1024)
                throw new FormatException("台本为空或超过 16 Mi 字符");
            cancel.ThrowIfCancellationRequested();
            var t = Take = JsonUtility.FromJson<Take>(json);
            if (t == null || t.version != 1 || t.fps != 30 ||
                t.frames < 1 || t.frames > 7200 || t.cast == null || t.cast.Length < 2 || t.cast.Length > 8 ||
                t.cues == null || t.cues.Length == 0 || t.cues.Length > 40)
                throw new FormatException("需要 30 fps 的 v1 台本，2 至 8 人、1 至 40 拍，最长四分钟");

            var ids = new HashSet<string>(StringComparer.Ordinal);
            foreach (var member in t.cast)
                if (member == null || string.IsNullOrWhiteSpace(member.id) || !ids.Add(member.id) || member.name == null)
                    throw new FormatException("演员编号为空或重复");

            int previousEnd = 0;
            foreach (var cue in t.cues)
            {
                cancel.ThrowIfCancellationRequested();
                if (cue == null || !ids.Contains(cue.actor) || !ids.Contains(cue.target) || cue.target == cue.actor ||
                    cue.frame < previousEnd || cue.frames < 1 || cue.frame > t.frames - cue.frames)
                    throw new FormatException("演员、目标或片段帧范围无效，片段须有序且不能重叠");
                switch (cue.action)
                {
                    case "speak": case "listen": case "approach": case "retreat":
                    case "guard": case "react": break;
                    case "skill":
                        if (string.IsNullOrWhiteSpace(cue.skill) || (t.skills != null && !Array.Exists(t.skills, id => id == cue.skill)))
                            throw new FormatException("缺少技能编号或技能不在台本允许列表中");
                        break;
                    default: throw new FormatException("未知动作 " + cue.action);
                }
                previousEnd = cue.frame + cue.frames;
                if (string.IsNullOrEmpty(cue.pcm)) continue;
                int offset = cue.frame * SampleRate / t.fps;
                int limit = previousEnd * SampleRate / t.fps;
                byte[] bytes = Convert.FromBase64String(cue.pcm);
                if (bytes.Length == 0 || (bytes.Length & 1) != 0 || bytes.Length / 2 > limit - offset)
                    throw new FormatException("第 " + cue.frame + " 帧的 PCM 长度无效或超出片段");
                if (Audio == null) Audio = new float[t.frames * SampleRate / t.fps];
                for (int i = 0; i < bytes.Length; i += 2)
                {
                    short sample = unchecked((short)(bytes[i] | bytes[i + 1] << 8));
                    Audio[offset++] = sample / 32768f;
                }
                cue.pcm = null; // 回调传动作和文字，音频已进整段缓冲。
            }
        }
    }
}
