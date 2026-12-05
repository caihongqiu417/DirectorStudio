using System.Collections.Generic;
using System.Linq;
using UnityEngine;

/* 从第一件道具的变换轨生成普通道具。作品只保存可分别修改的结果，共用原模型资源。 */
internal static class PropEnsemble
{
    internal static Vector3 Offset(int index, Vector3 step, float turn)
    {
        Vector3 result = Vector3.zero;
        for (int i = 0; i < index; i++)
            result += Quaternion.AngleAxis(i * turn, Vector3.up) * step;
        return result;
    }

    internal static void Arrange(DirectorProject project, StageProp source, int count, Vector3 step, float turn, int delay)
    {
        var keys = source.motion ?? new List<PropTransformKey>();
        bool keyedAtZero = keys.Any(k => k.frame == 0);
        var names = new HashSet<string>(project.props.Select(p => p.name));
        int suffix = 2;
        PropAnimation.SampleEuler(source, 0, out var firstPosition, out var firstAngles, out var firstScale);
        for (int i = 1; i < count; i++)
        {
            int shift = checked(i * delay);
            var yaw = Quaternion.AngleAxis(i * turn, Vector3.up);
            Vector3 origin = source.position + Offset(i, step, turn);
            Vector3 Place(Vector3 p) => origin + yaw * (p - source.position);
            var angleOffset = Vector3.up * (i * turn);
            string name;
            do { name = source.name + " " + suffix++; } while (!names.Add(name));
            var copy = new StageProp {
                id = DirectorProject.Id(), name = name, asset = source.asset,
                position = Place(firstPosition), rotation = firstAngles + angleOffset, scale = firstScale,
                terrainFollow = source.terrainFollow, walkSurface = source.walkSurface
            };
            if (source.sockets != null) copy.sockets.AddRange(source.sockets);
            if (source.finishes != null)
                foreach (var f in source.finishes)
                    copy.finishes.Add(new PropFinish { slot = f.slot, tint = f.tint, roughness = f.roughness,
                        metallic = f.metallic, keepPattern = f.keepPattern, fiberOverride = f.fiberOverride, fiberStrength = f.fiberStrength, fiberDegrees = f.fiberDegrees });

            // 首个显式键可能在第 0 帧之后。把隐含起势补在错峰后的起点，等待时模型才会真正静止。
            if (shift > 0 && keys.Count > 0 && !keyedAtZero)
                copy.motion.Add(new PropTransformKey { frame = shift, position = copy.position,
                    rotation = copy.rotation, scale = copy.scale, curve = "Smooth" });
            foreach (var k in keys)
            {
                int frame = checked(k.frame + shift);
                copy.motion.Add(new PropTransformKey { frame = frame, position = Place(k.position),
                    rotation = k.rotation + angleOffset, scale = k.scale, curve = k.curve,
                    inHandle = yaw * k.inHandle, outHandle = yaw * k.outHandle });
                project.duration = Mathf.Max(project.duration, checked(frame + 1));
            }
            project.props.Add(copy);
        }
    }

    internal static void Rise(DirectorProject project, StageProp source, int frame)
    {
        if (source.motion == null) source.motion = new List<PropTransformKey>();
        int end = frame + project.fps * 2;
        source.motion.Add(new PropTransformKey { frame = frame, position = source.position,
            rotation = source.rotation, scale = source.scale, curve = "Smooth" });
        source.motion.Add(new PropTransformKey { frame = end, position = source.position + Vector3.up * 2,
            rotation = source.rotation + Vector3.up * 35, scale = source.scale });
        project.duration = Mathf.Max(project.duration, end + 1);
    }
}
