using System;
using UnityEngine;
using MathNet.Filtering;

/* 动捕信号处理。滤波器全部来自 MathNet.Filtering（MIT/X11），这里只做四元数那层薄胶水：
   符号连续化 → 逐分量零相位滤波 → 归一化。
   铁律：只在四元数域滤波（绝不碰欧拉角）；离线只用零相位（前向+反向），不用因果滤波；
   绝不平滑根位移（会制造脚底打滑）；每次从原始数据重算，不叠加滑块结果。 */
internal static class MotionSignal
{
    // q 与 -q 是同一个旋转。相邻帧点积 < 0 就取 -q，否则逐分量滤波会在翻面处炸出假旋转。
    internal static void MakeSignContinuous(Quaternion[] q)
    {
        for (int i = 1; i < q.Length; i++)
            if (Quaternion.Dot(q[i - 1], q[i]) < 0f)
                q[i] = new Quaternion(-q[i].x, -q[i].y, -q[i].z, -q[i].w);
    }

    // 零相位低通：正反各滤一遍（filtfilt），幅频响应平方、相位严格为零。
    // 用 MathNet.Filtering 的 FIR 低通（ImpulseResponse.Finite）：实测它的 IIR（Infinite）会放大十几倍、
    // 四元数分量发散导致演员僵住，FIR 单位增益、不发散。截止频率传 Hz（与采样率同单位）。
    internal static double[] ZeroPhaseButterworth(double[] x, double cutoffHz, double sampleRate, int order = 2)
    {
        if (x == null || x.Length < 4) return (double[])(x ?? Array.Empty<double>()).Clone();
        var filter = OnlineFilter.CreateLowpass(ImpulseResponse.Finite, sampleRate, cutoffHz, order);
        var forward = new double[x.Length];
        for (int i = 0; i < x.Length; i++) forward[i] = filter.ProcessSample(x[i]);
        filter.Reset();
        var backward = new double[x.Length];
        for (int i = x.Length - 1; i >= 0; i--) backward[i] = filter.ProcessSample(forward[i]);
        return backward;
    }

    // 对四元数序列去抖：符号连续化 → 逐分量零相位 Butterworth → 归一化。
    internal static void ButterSmooth(Quaternion[] q, double cutoffHz, double sampleRate, int order = 2)
    {
        if (q == null || q.Length < 4) return;
        MakeSignContinuous(q);
        int n = q.Length;
        var x = new double[n]; var y = new double[n]; var z = new double[n]; var w = new double[n];
        for (int i = 0; i < n; i++) { x[i] = q[i].x; y[i] = q[i].y; z[i] = q[i].z; w[i] = q[i].w; }
        x = ZeroPhaseButterworth(x, cutoffHz, sampleRate, order);
        y = ZeroPhaseButterworth(y, cutoffHz, sampleRate, order);
        z = ZeroPhaseButterworth(z, cutoffHz, sampleRate, order);
        w = ZeroPhaseButterworth(w, cutoffHz, sampleRate, order);
        for (int i = 0; i < n; i++) q[i] = Normalize(x[i], y[i], z[i], w[i]);
    }

    static Quaternion Normalize(double x, double y, double z, double w)
    {
        double len = Math.Sqrt(x * x + y * y + z * z + w * w);
        if (len < 1e-9) return Quaternion.identity;
        return new Quaternion((float)(x / len), (float)(y / len), (float)(z / len), (float)(w / len));
    }

    // ---------- 验收度量（标准定义，非自创算法） ----------
    // 角速度（度/秒）与角加速度（度/秒²）：用来量「去抖量」和「出拳峰值保留率」。
    internal static void AngularKinematics(Quaternion[] q, double sampleRate, out float[] speed, out float[] accel)
    {
        int n = q.Length;
        speed = new float[n]; accel = new float[n];
        if (n < 2) return;
        double dt = 1.0 / sampleRate;
        for (int i = 1; i < n; i++) speed[i] = (float)(Quaternion.Angle(q[i - 1], q[i]) / dt);
        for (int i = 1; i < n; i++) accel[i] = (float)((speed[i] - speed[i - 1]) / dt);
    }
    internal static float MeanAbs(float[] v)
    {
        if (v == null || v.Length == 0) return 0f;
        double s = 0; for (int i = 0; i < v.Length; i++) s += Math.Abs(v[i]);
        return (float)(s / v.Length);
    }
    internal static float Peak(float[] v)
    {
        if (v == null || v.Length == 0) return 0f;
        float m = 0f; for (int i = 0; i < v.Length; i++) if (Math.Abs(v[i]) > m) m = Math.Abs(v[i]);
        return m;
    }
    // 滤波前后同一帧的最大姿态偏离角（度）。
    internal static float MaxDeviation(Quaternion[] before, Quaternion[] after)
    {
        if (before == null || after == null) return 0f;
        int n = Math.Min(before.Length, after.Length);
        float worst = 0f;
        for (int i = 0; i < n; i++) worst = Math.Max(worst, Quaternion.Angle(before[i], after[i]));
        return worst;
    }
}
