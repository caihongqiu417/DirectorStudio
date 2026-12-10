using System;
using System.Collections.Generic;
using UnityEngine;

namespace CinematicDirector
{
    [Serializable]
    public struct MapCellMark
    {
        public int cell;
        public MapSurface surface;

        // 归一化位置由图像左下角量起。
        public static MapCellMark At(Vector2 uv,MapSurface surface)
        {
            const int n=MapReference.Size;
            int x=Mathf.Clamp(Mathf.FloorToInt(uv.x*n),0,n-1),y=Mathf.Clamp(Mathf.FloorToInt(uv.y*n),0,n-1);
            return new MapCellMark{cell=y*n+x,surface=surface};
        }
    }

    // 同一色块可属于许多物体。局部标注只覆盖用户选定的网格，之后再应用场景圈画图层。
    internal sealed class MapReferenceCorrections
    {
        const int N = MapReference.Size;
        readonly MapSurface?[] marks = new MapSurface?[N * N];
        readonly bool[] pending = new bool[N * N];
        readonly Queue<int> queue = new Queue<int>();
        readonly List<Vector2> lasso = new List<Vector2>();
        Texture2D overlay;
        bool dirty = true, editing;
        int mode = 0, radius = 6, selectedSurface = (int)MapSurface.Bridge;
        int control;
        float tolerance = .14f;
        public int Count { get; private set; }
        static readonly string[] Modes = { "套索", "矩形", "相似连选" };

        public void Reset()
        {
            if (overlay != null) UnityEngine.Object.Destroy(overlay);
            overlay = null;
            editing = false;
            Restore(null);
        }

        public void Restore(MapCellMark[] entries)
        {
            Array.Clear(marks, 0, marks.Length);
            if (entries != null)
                foreach (var entry in entries)
                    if (entry.cell >= 0 && entry.cell < marks.Length) marks[entry.cell] = entry.surface;
            ClearSelection();
        }

        public MapCellMark[] Records()
        {
            var saved = new List<MapCellMark>();
            for (int i = 0; i < marks.Length; i++)
                if (marks[i].HasValue) saved.Add(new MapCellMark { cell = i, surface = marks[i].Value });
            return saved.ToArray();
        }

        public void ApplyTo(int[] cells)
        {
            for (int i = 0; i < marks.Length; i++) if (marks[i].HasValue) cells[i] = (int)marks[i].Value;
        }

        void ClearSelection()
        {
            Array.Clear(pending, 0, pending.Length);
            lasso.Clear(); Count = 0; dirty = true;
        }

        public void Commit(MapSurface? surface)
        {
            for (int i = 0; i < pending.Length; i++) if (pending[i]) marks[i] = surface;
            ClearSelection();
        }

        public void SelectPolygon(Vector2[] uv)
        {
            ClearSelection();
            if (uv.Length < 3) return;
            for (int y = 0; y < N; y++)
                for (int x = 0; x < N; x++)
                    if (MapLayout.Contains(uv, new Vector2((x + .5f) / N, (y + .5f) / N)))
                        Select(y * N + x);
        }

        void Select(int index)
        {
            if (pending[index]) return;
            pending[index] = true; Count++; dirty = true;
        }

        public void SelectConnected(Texture2D image, Vector2 uv, int maxRadius, float colorTolerance)
        {
            ClearSelection();
            int sx = Mathf.Clamp((int)(uv.x * N), 0, N - 1);
            int sy = Mathf.Clamp((int)(uv.y * N), 0, N - 1);
            int seed = sy * N + sx;
            Color tint = image.GetPixelBilinear((sx + .5f) / N, (sy + .5f) / N);
            queue.Clear(); queue.Enqueue(seed); Select(seed);
            while (queue.Count > 0)
            {
                int i = queue.Dequeue(), x = i % N, y = i / N;
                Try(x + 1, y); Try(x - 1, y); Try(x, y + 1); Try(x, y - 1);
            }

            void Try(int x, int y)
            {
                if (x < 0 || x >= N || y < 0 || y >= N || pending[y * N + x]) return;
                int dx = x - sx, dy = y - sy;
                if (dx * dx + dy * dy > maxRadius * maxRadius) return;
                Color delta = image.GetPixelBilinear((x + .5f) / N, (y + .5f) / N) - tint;
                if (.30f * delta.r * delta.r + .55f * delta.g * delta.g + .15f * delta.b * delta.b > colorTolerance * colorTolerance)
                    return;
                int i = y * N + x;
                Select(i); queue.Enqueue(i);
            }
        }

        void PaintOverlay()
        {
            if (overlay == null)
                overlay = new Texture2D(N, N, TextureFormat.RGBA32, false) { filterMode = FilterMode.Point, wrapMode = TextureWrapMode.Clamp };
            if (!dirty) return;
            var pixels = new Color32[N * N];
            for (int i = 0; i < pixels.Length; i++)
            {
                if (!pending[i] && !marks[i].HasValue) continue;
                bool outline = i % N == 0 || i % N == N - 1 || i < N || i >= pixels.Length - N;
                if (!outline)
                    outline = pending[i] ? !pending[i-1] || !pending[i+1] || !pending[i-N] || !pending[i+N]
                              : marks[i] != marks[i-1] || marks[i] != marks[i+1] || marks[i] != marks[i-N] || marks[i] != marks[i+N];
                pixels[i] = pending[i] ? new Color32(255, 200, 72, outline ? (byte)225 : (byte)78)
                                       : new Color32(80, 234, 225, outline ? (byte)180 : (byte)54);
            }
            overlay.SetPixels32(pixels); overlay.Apply();
            dirty = false;
        }

        // 返回 true 时全局色板让出面板，供导演在较大原图上勾桥面轮廓。
        public bool Draw(MapReference reference, Action<MapSurface?> apply)
        {
            editing = GUILayout.Toggle(editing, "局部标注原画", GUI.skin.button);
            float height = editing ? 264f : 106f;
            Rect row = GUILayoutUtility.GetRect(50f, height, GUILayout.ExpandWidth(true));
            float ratio = reference.Preview.width / (float)reference.Preview.height;
            float width = Mathf.Min(row.width, row.height * ratio);
            var image = new Rect(row.center.x - width * .5f, row.center.y - width / ratio * .5f, width, width / ratio);
            GUI.DrawTexture(image, reference.Preview, ScaleMode.StretchToFill, false);
            PaintOverlay();
            GUI.DrawTexture(image, overlay, ScaleMode.StretchToFill, true);
            if (!editing) return false;

            Handle(image, reference.Preview);
            int nextMode = GUILayout.Toolbar(mode, Modes);
            if (nextMode != mode) { mode = nextMode; ClearSelection(); }
            if (mode == 2)
            {
                GUILayout.Label("连选半径 " + radius + " 格　容差 " + tolerance.ToString("0.00"));
                GUILayout.BeginHorizontal();
                radius = Mathf.RoundToInt(GUILayout.HorizontalSlider(radius, 1, 16));
                tolerance = GUILayout.HorizontalSlider(tolerance, .025f, .4f);
                GUILayout.EndHorizontal();
            }
            GUILayout.Label(mode == 2 ? "点击物体内部，黄色预览只沿邻接近色格扩展。" :
                            mode == 1 ? "在原图上拖出矩形，松开查看黄色选区。" : "沿物体外沿拖画并松开，查看黄色选区。");
            selectedSurface = GUILayout.SelectionGrid(selectedSurface, MapLayout.PaintNames, 3);
            bool enabled = GUI.enabled;
            GUI.enabled = enabled && Count > 0;
            if (GUILayout.Button("将 " + Count + " 格标为" + MapLayout.PaintNames[selectedSurface])) apply(MapLayout.PaintSurfaces[selectedSurface]);
            GUILayout.BeginHorizontal();
            if (GUILayout.Button("移除选内标注")) apply(null);
            if (GUILayout.Button("取消选择")) ClearSelection();
            GUILayout.EndHorizontal();
            GUI.enabled = enabled;
            return true;
        }

        static Vector2 Uv(Rect image, Vector2 mouse)
        {
            return new Vector2(Mathf.Clamp01((mouse.x - image.x) / image.width),
                               Mathf.Clamp01(1 - (mouse.y - image.y) / image.height));
        }

        void Handle(Rect image, Texture2D texture)
        {
            var e = Event.current;
            int id = GUIUtility.GetControlID(158036, FocusType.Passive);
            EventType type = e.GetTypeForControl(id);
            if (type == EventType.MouseDown && e.button == 0 && image.Contains(e.mousePosition))
            {
                if (mode == 2) SelectConnected(texture, Uv(image, e.mousePosition), radius, tolerance);
                else
                {
                    ClearSelection();
                    control = id; GUIUtility.hotControl = id;
                    lasso.Add(Uv(image, e.mousePosition));
                }
                e.Use();
            }
            else if (type == EventType.MouseDrag && control == id)
            {
                Vector2 uv = Uv(image, e.mousePosition);
                if (mode == 1 && lasso.Count > 1) lasso[1] = uv;
                else if ((uv - lasso[lasso.Count-1]).sqrMagnitude > .000035f) lasso.Add(uv);
                e.Use();
            }
            else if (type == EventType.MouseUp && control == id)
            {
                Vector2 uv = Uv(image, e.mousePosition);
                var ring = mode == 1 ? Rectangle(lasso[0], uv) : lasso.ToArray();
                SelectPolygon(ring);
                GUIUtility.hotControl = 0; control = 0; e.Use();
            }
            else if (type == EventType.Repaint && lasso.Count > 1)
            {
                var ring = mode == 1 ? Rectangle(lasso[0], lasso[1]) : lasso.ToArray();
                var old = GUI.matrix;
                var tint = GUI.color;
                GUI.color = new Color(1f, .84f, .28f);
                for (int i = 0; i < ring.Length; i++)
                {
                    Vector2 a = Screen(ring[i]), b = Screen(ring[(i+1) % ring.Length]);
                    GUIUtility.RotateAroundPivot(Vector2.SignedAngle(Vector2.right, b-a), a);
                    GUI.DrawTexture(new Rect(a.x, a.y, (b-a).magnitude, 2), Texture2D.whiteTexture);
                    GUI.matrix = old;
                }
                GUI.color = tint;
            }
            Vector2 Screen(Vector2 p) => new Vector2(image.x + p.x * image.width, image.y + (1 - p.y) * image.height);
        }

        static Vector2[] Rectangle(Vector2 a, Vector2 b) => new[] { a, new Vector2(b.x, a.y), b, new Vector2(a.x, b.y) };
    }
}

