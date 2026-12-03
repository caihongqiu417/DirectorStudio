using System.Linq;
using UnityEngine;

public sealed partial class DirectorWorkbench
{
    string ensembleSource;
    readonly Vector3 ensembleStep = new Vector3(0.8f, 0, 0);

    void EnsembleInspector(DirectorDeskColumn c, StageProp prop)
    {
        bool open = ensembleSource == prop.id;
        if (B(c.Row(29), "成组排演 · 错峰运动", open))
        {
            ensembleSource = open ? null : prop.id;
            open = !open;
        }
        if (!open) return;
        if (prop.motion == null || prop.motion.Count == 0)
        {
            Small(c, "这件道具目前静止。可以先给它排一段动作。");
            if (B(c.Row(28), "从当前帧升高 2 米 · 两秒"))
                Commit("已写入两个升空关键帧", () => PropEnsemble.Rise(P, prop, Frame));
        }
        else Small(c, "沿用原件的 " + prop.motion.Count + " 个变换关键帧");
        Small(c, "视口白点标记副本在这帧的位置。");
        var row = c.Row(45);
        Int(Part(row, 0, 2), "ensCount", "总件数（含原件）", 5);
        Int(Part(row, 1, 2), "ensDelay", "每件延后 / 帧", 6);
        Vector(c, "ensStep", "相邻道具间隔 / 米", ensembleStep);
        Num(c.Row(45), "ensTurn", "排到下一件时转向 / 度", 0);
        int count = I("ensCount", 5, 2, 32), delay = I("ensDelay", 6, 0, 600);
        var step = ReadVector("ensStep", ensembleStep);
        float turn = F("ensTurn", 0, -180, 180);
        if (prop.wear?.Count > 0 || prop.physics?.enabled == true || (prop.cloth?.enabled == true && !string.IsNullOrEmpty(prop.cloth.mesh))
            || P.contacts.Any(k => k.target == prop.id) || P.handoffs.Any(k => k.prop == prop.id))
            Small(c, "穿戴、交互和模拟仅作用于原件。");
        if (B(c.Row(30), "生成 " + (count - 1) + " 件可单独修改的道具", false, true))
        {
            if (m_Invalid.Count > 0) { Remember("请检查" + m_Invalid[0]); return; }
            Commit("已生成 " + (count - 1) + " 件道具，可在左栏逐件修改", () =>
                PropEnsemble.Arrange(P, prop, count, step, turn, delay));
            ensembleSource = null;
        }
    }

    void EnsembleOverlay()
    {
        if (Event.current.type != EventType.Repaint || m_View != View.Prop || Prop == null ||
            ensembleSource != Prop.id || m_App.Playing || Cam == null) return;
        int count = I("ensCount", 5, 2, 32), delay = I("ensDelay", 6, 0, 600);
        Vector3 step = ReadVector("ensStep", ensembleStep);
        float turn = F("ensTurn", 0, -180, 180);
        var source = Prop;
        for (int i = 1; i < count; i++)
        {
            PropAnimation.SampleEuler(source, Mathf.Max(0, Frame - i * delay), out var sample, out _, out _);
            var position = source.position + PropEnsemble.Offset(i, step, turn)
                + Quaternion.AngleAxis(i * turn, Vector3.up) * (sample - source.position);
            StageTerrainGrid.Ground(P.StageAt(Frame), source.terrainFollow, ref position);
            var p = Cam.WorldToViewportPoint(position);
            if (p.z <= Cam.nearClipPlane || p.x <= 0 || p.x >= 1 || p.y <= 0 || p.y >= 1) continue;
            float x = m_Film.x + p.x * m_Film.width, y = m_Film.yMax - p.y * m_Film.height;
            Fill(new Rect(x-4, y-4, 8, 8), Color.black);
            Fill(new Rect(x-2, y-2, 4, 4), Color.white);
        }
    }
}
