using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Threading;
using UnityEngine;

/* BVH 原件保留自己的骨长与采样率。采样返回 Unity 局部坐标下的旋转和位移通道，
   由演员重定向层决定比例、根运动与时间线的混合方式。 */
internal sealed class BvhClip
{
    internal string[] Names { get; private set; }
    internal int[] Parents { get; private set; }
    internal Vector3[] Offsets { get; private set; }
    internal Vector3[] EndOffsets { get; private set; }
    internal int FrameCount { get; private set; }
    internal float FrameTime { get; private set; }
    internal float Duration => (FrameCount - 1) * FrameTime;

    Quaternion[] keys;
    Vector3[] positions;
    int[] positionSlots;
    int movingJoints;
    // 去抖后的旋转轨道。null 表示用原始数据。每次都从 keys 重新算，绝不叠加。
    Quaternion[] denoised;
    float denoiseStrength = -1f;

    sealed class Joint
    {
        internal string name;
        internal int parent;
        internal Vector3 offset, end;
        internal byte[] channels;
    }

    // 帧数据量大，用同一个字符串的片段解析浮点数。骨名中的冒号按原文保留。
    sealed class Reader
    {
        internal readonly string text;
        internal int at;
        internal Reader(string text) { this.text = text; }
        internal void Skip()
        {
            while (at < text.Length && (char.IsWhiteSpace(text[at]) || text[at] == '\uFEFF')) at++;
        }
        bool Brace(char c) => c == '{' || c == '}';
        internal string Token()
        {
            Skip();
            if (at == text.Length) throw Error("文件提前结束");
            int start = at++;
            if (!Brace(text[start]))
                while (at < text.Length && !char.IsWhiteSpace(text[at]) && !Brace(text[at])) at++;
            return text.Substring(start, at - start);
        }
        internal void Need(string token)
        {
            if (!string.Equals(Token(), token, StringComparison.OrdinalIgnoreCase)) throw Error("需要 " + token);
        }
        internal void Header(string label)
        {
            Skip();
            if (at + label.Length > text.Length || string.Compare(text, at, label, 0, label.Length, StringComparison.OrdinalIgnoreCase) != 0)
                throw Error("需要 " + label);
            at += label.Length;
            Skip();
            if (at == text.Length || text[at++] != ':') throw Error(label + " 后缺少冒号");
        }
        internal int Count()
        {
            if (!int.TryParse(Token(), NumberStyles.None, CultureInfo.InvariantCulture, out int v)) throw Error("数量应为非负整数");
            return v;
        }
        internal float Number()
        {
            Skip();
            int start = at;
            while (at < text.Length && !char.IsWhiteSpace(text[at]) && !Brace(text[at])) at++;
            if (!float.TryParse(text.AsSpan(start, at-start), NumberStyles.Float, CultureInfo.InvariantCulture, out float v)
                || float.IsNaN(v) || float.IsInfinity(v)) throw Error("需要有限数值");
            return v;
        }
        internal Vector3 Offset()
        {
            Need("OFFSET");
            return new Vector3(Number(), Number(), -Number());
        }
        internal InvalidDataException Error(string reason) => new InvalidDataException("BVH 第 " + (at+1) + " 个字符附近：" + reason + "。");
    }

    static readonly string[] ChannelNames = { "Xposition", "Yposition", "Zposition", "Xrotation", "Yrotation", "Zrotation" };
    static void ReadJoint(Reader input, List<Joint> joints, int parent)
    {
        if (joints.Count >= 512) throw input.Error("骨骼超过 512 个");
        string name = input.Token();
        if (name == "{" || name == "}") throw input.Error("关节缺少名称");
        for (string part = input.Token(); part != "{"; part = input.Token())
        {
            if (part == "}" || name.Length + part.Length > 512) throw input.Error("关节名或起始括号有误");
            name += " " + part;
        }
        var joint = new Joint { name = name, parent = parent, offset = input.Offset() };
        int index = joints.Count;
        joints.Add(joint);
        input.Need("CHANNELS");
        int count = input.Count();
        if (count > 6) throw input.Error("单个关节最多有六个位置和旋转通道");
        joint.channels = new byte[count];
        int seen = 0;
        for (int c = 0; c < count; c++)
        {
            string channel = input.Token();
            int type = Array.FindIndex(ChannelNames, value => string.Equals(value, channel, StringComparison.OrdinalIgnoreCase));
            if (type < 0 || (seen & (1 << type)) != 0) throw input.Error("未知或重复的通道 " + channel);
            seen |= 1 << type;
            joint.channels[c] = (byte)type;
        }
        while (true)
        {
            string next = input.Token();
            if (next == "}") return;
            if (next.Equals("JOINT", StringComparison.OrdinalIgnoreCase)) ReadJoint(input, joints, index);
            else if (next.Equals("End", StringComparison.OrdinalIgnoreCase))
            {
                input.Need("Site");
                input.Need("{");
                joint.end = input.Offset();
                input.Need("}");
            }
            else throw input.Error("需要 JOINT、End Site 或右括号");
        }
    }

    internal static BvhClip Parse(string text,CancellationToken cancel=default)
    {
        cancel.ThrowIfCancellationRequested();
        if (string.IsNullOrWhiteSpace(text)) throw new InvalidDataException("BVH 文件为空。");
        var input = new Reader(text);
        var joints = new List<Joint>();
        input.Need("HIERARCHY");
        input.Need("ROOT");
        ReadJoint(input, joints, -1);
        input.Need("MOTION");
        input.Header("Frames");
        int frames = input.Count();
        input.Need("Frame");
        input.Header("Time");
        float step = input.Number();
        if (frames < 1 || step <= 0 || float.IsInfinity((frames-1)*step)) throw input.Error("帧数和每帧秒数须大于零且总时长有限");

        // 防止损坏的帧数在真正读到数据之前耗尽客户端内存。
        long samples = (long)frames * joints.Count;
        if (samples > 4000000) throw input.Error("动作超过 400 万个关节采样，请分段导入");
        var clip = new BvhClip
        {
            Names = joints.ConvertAll(j => j.name).ToArray(),
            Parents = joints.ConvertAll(j => j.parent).ToArray(),
            Offsets = joints.ConvertAll(j => j.offset).ToArray(),
            EndOffsets = joints.ConvertAll(j => j.end).ToArray(),
            FrameCount = frames, FrameTime = step,
            keys = new Quaternion[(int)samples],
            positionSlots = new int[joints.Count]
        };
        for (int j = 0; j < joints.Count; j++)
            clip.positionSlots[j] = Array.Exists(joints[j].channels, c => c < 3) ? clip.movingJoints++ : -1;
        clip.positions = new Vector3[frames * clip.movingJoints];

        for (int f = 0; f < frames; f++)
        {
            if ((f & 31) == 0) cancel.ThrowIfCancellationRequested();
            for (int j = 0; j < joints.Count; j++)
            {
                Quaternion rotation = Quaternion.identity;
                Vector3 position = Vector3.zero;
                foreach (byte channel in joints[j].channels)
                {
                    float v = input.Number();
                    if (channel < 3) position[channel] = channel == 2 ? -v : v;
                    else
                    {
                        // 右手 Y 向上变到 Unity 时反射 Z。旋转是轴向量，X/Y 的角度取反。
                        double half = v * (Math.PI / 360.0);
                        float s = (float)Math.Sin(half), w = (float)Math.Cos(half);
                        Quaternion axis = channel == 3 ? new Quaternion(-s,0,0,w)
                            : channel == 4 ? new Quaternion(0,-s,0,w) : new Quaternion(0,0,s,w);
                        rotation = rotation * axis;
                    }
                }
                clip.keys[f*joints.Count+j] = rotation;
                int slot = clip.positionSlots[j];
                if (slot >= 0) clip.positions[f*clip.movingJoints+slot] = position;
            }
        }
        input.Skip();
        if (input.at != text.Length) throw input.Error("声明的帧数之后还有数据");
        return clip;
    }

    internal void Sample(float seconds, Quaternion[] rotations, Vector3[] translations)
    {
        float frame = seconds >= Duration ? FrameCount-1 : Mathf.Clamp(seconds / FrameTime, 0, FrameCount-1);
        int a = (int)frame, b = Math.Min(a+1,FrameCount-1);
        float t = frame-a;
        var source = denoised ?? keys;
        for (int j = 0; j < Names.Length; j++)
        {
            Quaternion first = source[a*Names.Length+j];
            rotations[j] = t == 0 ? first : Quaternion.SlerpUnclamped(first,source[b*Names.Length+j],t);
            int slot = positionSlots[j];
            translations[j] = slot < 0 ? Vector3.zero : Vector3.LerpUnclamped(positions[a*movingJoints+slot],positions[b*movingJoints+slot],t);
        }
    }

    // 去抖：从原始数据重新处理每条关节旋转轨道（零相位 Butterworth，四元数域）。
    // 铁律：绝不平滑根位移（会制造脚底打滑）；每次从 keys 重算，不叠加滑块结果。
    // strength 用 Rokoko 的滑块语义（0.5–10，越高越平滑）；<=0 表示不去抖。
    internal void Denoise(float strength)
    {
        if (strength <= 0f) { denoised = null; denoiseStrength = -1f; return; }
        int joints = Names.Length;
        if (denoised == null) denoised = new Quaternion[keys.Length];
        double sampleRate = 1.0 / FrameTime;
        double cutoff = Math.Clamp(10.5 - strength, 0.5, 9.5);
        var track = new Quaternion[FrameCount];
        for (int j = 0; j < joints; j++)
        {
            for (int f = 0; f < FrameCount; f++) track[f] = keys[f * joints + j];
            MotionSignal.ButterSmooth(track, cutoff, sampleRate, 2);
            for (int f = 0; f < FrameCount; f++) denoised[f * joints + j] = track[f];
        }
        denoiseStrength = strength;
    }
    internal bool IsDenoised => denoised != null;
    internal float DenoiseStrength => denoiseStrength;
    internal double SampleRate => 1.0 / FrameTime;
    // 取某个关节的整条旋转轨道（原始 / 去抖后），给验收度量用。
    internal Quaternion[] Track(int joint, bool processed)
    {
        var source = processed ? (denoised ?? keys) : keys;
        var track = new Quaternion[FrameCount];
        for (int f = 0; f < FrameCount; f++) track[f] = source[f * Names.Length + joint];
        return track;
    }
}
