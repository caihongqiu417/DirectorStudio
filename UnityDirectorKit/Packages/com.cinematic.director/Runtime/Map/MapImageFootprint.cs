using System;
using UnityEngine;

namespace CinematicDirector
{
    // 原图在方形舞台上的覆盖范围。位置和长边以场宽为单位，调整全图尺寸时各层一起缩放。
    [Serializable]
    public struct MapImageFootprint
    {
        public Vector2Int pixels;
        public bool preserveAspect;
        public float longEdge;
        public Vector2 center;
        // 作者最近一次采用的标尺。两端为原图 UV，米数保留当时输入的依据。
        public Vector2 rulerStart, rulerEnd;
        public float rulerMeters;

        internal Vector2 Size
        {
            get
            {
                if (!preserveAspect) return Vector2.one;
                return (Vector2)pixels * (longEdge / Mathf.Max(pixels.x, pixels.y));
            }
        }

        // 舞台左下角为 (0,0)，图像 UV 与舞台平面的正 Z 方向一致。
        internal Rect Bounds
        {
            get
            {
                Vector2 size = Size;
                return new Rect(Vector2.one * .5f + (preserveAspect ? center : Vector2.zero) - size * .5f, size);
            }
        }

        internal int[] Project(int[] source, int[] underlay)
        {
            const int n = MapReference.Size;
            if (!preserveAspect) return source;
            int[] result = underlay?.Length == n * n ? (int[])underlay.Clone() : new int[n * n];
            Rect bounds = Bounds;
            for (int z = 0; z < n; z++)
                for (int x = 0; x < n; x++)
                {
                    var point = new Vector2((x + .5f) / n, (z + .5f) / n);
                    if (!bounds.Contains(point)) continue;
                    int col = Mathf.Clamp(Mathf.FloorToInt((point.x - bounds.xMin) / bounds.width * n), 0, n - 1);
                    int row = Mathf.Clamp(Mathf.FloorToInt((point.y - bounds.yMin) / bounds.height * n), 0, n - 1);
                    result[z * n + x] = source[row * n + col];
                }
            return result;
        }
    }
}
