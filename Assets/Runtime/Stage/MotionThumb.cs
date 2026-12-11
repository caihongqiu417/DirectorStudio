using System;
using System.Collections.Generic;
using UnityEngine;

/* 动作卡上的白骨架。招式 BVH 与演员自己的片段都从这里画，取接触或中段的一帧。 */
internal static class MotionThumb
{
    const int Size = 192;
    static readonly string[] Body = {
        "Pelvis","Spine","Chest","Neck","Head",
        "LeftShoulder","LeftUpperArm","LeftForearm","LeftHand",
        "RightShoulder","RightUpperArm","RightForearm","RightHand",
        "LeftThigh","LeftShin","LeftFoot","RightThigh","RightShin","RightFoot"
    };
    static readonly string[] BodyParent = {
        null,"Pelvis","Spine","Chest","Neck",
        "Chest","LeftShoulder","LeftUpperArm","LeftForearm",
        "Chest","RightShoulder","RightUpperArm","RightForearm",
        "Pelvis","LeftThigh","LeftShin","Pelvis","RightThigh","RightShin"
    };
    static readonly Dictionary<string, string[]> Limbs = new Dictionary<string, string[]> {
        {"lhand", new[]{"LeftHand"}}, {"rhand", new[]{"RightHand"}},
        {"lfoot", new[]{"LeftFoot","LeftToeBase"}}, {"rfoot", new[]{"RightFoot","RightToeBase"}},
        {"lthigh", new[]{"LeftUpLeg"}}, {"rthigh", new[]{"RightUpLeg"}},
        {"head", new[]{"Head"}}
    };

    internal static Texture2D FromBvh(BvhClip clip, float seconds, string limb)
    {
        if (clip == null || clip.Names == null || clip.Names.Length == 0) return null;
        int n = clip.Names.Length;
        var world = new Vector3[n];
        var rot = new Quaternion[n];
        var localRot = new Quaternion[n];
        var localPos = new Vector3[n];
        clip.Sample(Mathf.Clamp(seconds, 0f, clip.Duration), localRot, localPos);
        for (int j = 0; j < n; j++)
        {
            int parent = clip.Parents[j];
            Vector3 offset = clip.Offsets[j] + localPos[j];
            if (parent < 0) { rot[j] = localRot[j]; world[j] = offset; }
            else { rot[j] = rot[parent] * localRot[j]; world[j] = world[parent] + rot[parent] * offset; }
        }
        int head = Find(clip.Names, "Head");
        Vector3 headEnd = Vector3.zero;
        bool hasEnd = head >= 0 && clip.EndOffsets[head].sqrMagnitude > 1e-8f;
        if (hasEnd) headEnd = world[head] + rot[head] * clip.EndOffsets[head];
        return Draw(world, clip.Parents, Find(clip.Names, "LeftUpLeg"), Find(clip.Names, "RightUpLeg"), head, headEnd, hasEnd, Find(clip.Names, Limbs.TryGetValue(limb ?? "", out var names) ? names : Array.Empty<string>()));
    }

    internal static Texture2D FromRig(ActorPoseRig rig)
    {
        var world = new List<Vector3>();
        var parents = new List<int>();
        var index = new Dictionary<string, int>();
        for (int i = 0; i < Body.Length; i++)
        {
            if (!rig.GetWorld(Body[i], out var position, out _)) continue;
            index[Body[i]] = world.Count;
            string up = BodyParent[i];
            while (!string.IsNullOrEmpty(up) && !index.ContainsKey(up))
            {
                int at = Array.IndexOf(Body, up);
                up = at >= 0 ? BodyParent[at] : null;
            }
            world.Add(position);
            parents.Add(string.IsNullOrEmpty(up) ? -1 : index[up]);
        }
        if (world.Count < 4) return null;
        int head = index.TryGetValue("Head", out var h) ? h : -1;
        Vector3 end = Vector3.zero;
        bool hasEnd = false;
        if (head >= 0 && index.TryGetValue("Neck", out var neck))
        {
            var span = world[head] - world[neck];
            if (span.sqrMagnitude > 1e-6f) { end = world[head] + span.normalized * span.magnitude * .8f; hasEnd = true; }
        }
        return Draw(world.ToArray(), parents.ToArray(),
            index.TryGetValue("LeftThigh", out var left) ? left : -1,
            index.TryGetValue("RightThigh", out var right) ? right : -1,
            head, end, hasEnd, -1);
    }

    static int Find(string[] names, params string[] aliases)
    {
        if (aliases == null) return -1;
        for (int i = 0; i < names.Length; i++)
        {
            string bone = names[i] ?? "";
            int cut = bone.LastIndexOf(':');
            if (cut >= 0) bone = bone.Substring(cut + 1);
            foreach (var alias in aliases)
                if (bone.Equals(alias, StringComparison.OrdinalIgnoreCase)) return i;
        }
        return -1;
    }

    static Texture2D Draw(Vector3[] world, int[] parents, int left, int right, int head, Vector3 headEnd, bool hasEnd, int mark)
    {
        int n = world.Length;
        Vector3 front = Vector3.forward;
        if (left >= 0 && right >= 0)
        {
            front = Vector3.Cross(Vector3.up, world[right] - world[left]);
            front.y = 0f;
            if (front.sqrMagnitude < 1e-8f) front = Vector3.forward;
            else front.Normalize();
        }
        float a = -62f * Mathf.Deg2Rad;
        var axis = new Vector3(front.x * Mathf.Cos(a) - front.z * Mathf.Sin(a), 0f, front.x * Mathf.Sin(a) + front.z * Mathf.Cos(a));
        var root = world[0];
        var x = new float[n];
        var y = new float[n];
        float x0 = float.MaxValue, x1 = float.MinValue, y0 = 0f, y1 = float.MinValue;
        for (int j = 0; j < n; j++)
        {
            var p = world[j] - new Vector3(root.x, 0f, root.z);
            x[j] = Vector3.Dot(p, axis);
            y[j] = p.y;
            x0 = Mathf.Min(x0, x[j]); x1 = Mathf.Max(x1, x[j]);
            y0 = Mathf.Min(y0, y[j]); y1 = Mathf.Max(y1, y[j]);
        }
        float hx = 0f, hy = 0f;
        if (hasEnd)
        {
            var p = headEnd - new Vector3(root.x, 0f, root.z);
            hx = Vector3.Dot(p, axis); hy = p.y;
            x0 = Mathf.Min(x0, hx); x1 = Mathf.Max(x1, hx);
            y0 = Mathf.Min(y0, hy); y1 = Mathf.Max(y1, hy);
        }
        float k = (Size * .8f) / Mathf.Max(y1 - y0, x1 - x0, 1e-6f);
        float mid = (x0 + x1) * .5f;
        Vector2 Project(float px, float py) => new Vector2(Size * .5f + (px - mid) * k, Size * .92f - (py - y0) * k);
        var pts = new Vector2[n];
        for (int j = 0; j < n; j++) pts[j] = Project(x[j], y[j]);
        float width = Mathf.Max(6f, k * (y1 - y0) * .055f);
        var pix = new Color32[Size * Size];
        var bone = new Color32(255, 255, 255, 255);
        var hit = new Color32(255, 196, 92, 255);
        for (int j = 0; j < n; j++)
            if (parents[j] >= 0) Stroke(pix, pts[parents[j]], pts[j], width, bone);
        for (int j = 0; j < n; j++) Disc(pix, pts[j], width * .5f, bone);
        if (head >= 0)
        {
            Vector2 top = hasEnd ? Project(hx, hy) : pts[head];
            var center = (pts[head] + top) * .5f;
            Disc(pix, center, width * 1.25f, bone);
        }
        if (mark >= 0 && mark < n) Disc(pix, pts[mark], width, hit);
        var tex = new Texture2D(Size, Size, TextureFormat.RGBA32, false) { name = "动作骨架", filterMode = FilterMode.Bilinear, wrapMode = TextureWrapMode.Clamp };
        tex.SetPixels32(pix);
        tex.Apply(false, true);
        return tex;
    }

    static void Stroke(Color32[] pix, Vector2 a, Vector2 b, float width, Color32 color)
    {
        float span = Vector2.Distance(a, b);
        int steps = Mathf.Max(1, Mathf.CeilToInt(span));
        float radius = width * .5f;
        for (int i = 0; i <= steps; i++) Disc(pix, Vector2.Lerp(a, b, i / (float)steps), radius, color);
    }

    static void Disc(Color32[] pix, Vector2 p, float radius, Color32 color)
    {
        int x0 = Mathf.Max(0, Mathf.FloorToInt(p.x - radius));
        int x1 = Mathf.Min(Size - 1, Mathf.CeilToInt(p.x + radius));
        int y0 = Mathf.Max(0, Mathf.FloorToInt(p.y - radius));
        int y1 = Mathf.Min(Size - 1, Mathf.CeilToInt(p.y + radius));
        float r2 = radius * radius;
        for (int y = y0; y <= y1; y++)
            for (int x = x0; x <= x1; x++)
                if ((x - p.x) * (x - p.x) + (y - p.y) * (y - p.y) <= r2) pix[(Size - 1 - y) * Size + x] = color;
    }
}
