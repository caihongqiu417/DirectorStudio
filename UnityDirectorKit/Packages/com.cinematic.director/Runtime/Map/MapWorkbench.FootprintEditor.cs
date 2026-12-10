using UnityEngine;

namespace CinematicDirector
{
    public sealed partial class MapWorkbench
    {
        MapImageFootprint pendingFootprint;
        bool showFootprint, measuringImage;
        int rulerPoints;
        Vector2 rulerStart, rulerEnd;
        string footprintLength, rulerDistance = "2";
        static readonly string[] ImageFits = { "保持原图比例", "铺满方台" };

        void ResetFootprintEditor()
        {
            pendingFootprint = reference.Footprint;
            footprintLength = (pendingFootprint.longEdge * WidthMeters).ToString("G7");
            showFootprint = false;
            measuringImage = pendingFootprint.rulerMeters > 0f;
            rulerPoints = measuringImage ? 2 : 0;
            rulerStart = pendingFootprint.rulerStart;
            rulerEnd = pendingFootprint.rulerEnd;
            rulerDistance = measuringImage ? pendingFootprint.rulerMeters.ToString("G7") : "2";
        }

        bool FootprintInputValid()
            => !pendingFootprint.preserveAspect ||
               (float.TryParse(footprintLength, out float length) && float.IsFinite(length) && length > 0f);

        void DrawFootprintEditor()
        {
            Rect frame = GUILayoutUtility.GetRect(80, 116, GUILayout.ExpandWidth(true));
            Texture2D texture = reference.Preview;
            float scale = Mathf.Min(frame.width / texture.width, frame.height / texture.height);
            var size = new Vector2(texture.width, texture.height) * scale;
            var image = new Rect(frame.center - size * .5f, size);
            GUI.DrawTexture(image, texture);
            if (showFootprint && measuringImage && pendingFootprint.preserveAspect) DrawImageRuler(image);

            Vector2 meters = pendingFootprint.Size * WidthMeters;
            showFootprint = GUILayout.Toggle(showFootprint, $"图幅与标尺　{meters.x:0.##} × {meters.y:0.##} 米", GUI.skin.button);
            if (!showFootprint) return;
            pendingFootprint.preserveAspect = GUILayout.Toolbar(pendingFootprint.preserveAspect ? 0 : 1, ImageFits) == 0;
            if (!pendingFootprint.preserveAspect) return;

            GUILayout.BeginHorizontal();
            GUILayout.Label("图像长边（米）", GUILayout.Width(105));
            string input = GUILayout.TextField(footprintLength);
            if (input != footprintLength)
            {
                footprintLength = input;
                if (FootprintInputValid()) pendingFootprint.longEdge = float.Parse(input) / WidthMeters;
            }
            GUILayout.EndHorizontal();
            if (!FootprintInputValid()) GUILayout.Label("请输入大于零的米数。");
            measuringImage = GUILayout.Toggle(measuringImage, "用图中两点标尺", GUI.skin.button);
            if (measuringImage)
            {
                GUILayout.Label(rulerPoints == 0 ? "点原图上的起点。" : rulerPoints == 1 ? "再点已知长度的终点。" : "再点原图可以重新量取。");
                GUILayout.BeginHorizontal();
                GUILayout.Label("两点间距（米）", GUILayout.Width(105));
                rulerDistance = GUILayout.TextField(rulerDistance);
                bool enabled = GUI.enabled;
                float edge = 0f;
                float distance = 0f;
                GUI.enabled = enabled && rulerPoints == 2 && float.TryParse(rulerDistance, out distance) &&
                    TryCalibratedEdge(rulerStart, rulerEnd, distance, out edge);
                if (GUILayout.Button("采用标尺"))
                {
                    pendingFootprint.longEdge = edge / WidthMeters;
                    pendingFootprint.rulerStart = rulerStart;
                    pendingFootprint.rulerEnd = rulerEnd;
                    pendingFootprint.rulerMeters = distance;
                    footprintLength = edge.ToString("G7");
                }
                GUI.enabled = enabled;
                GUILayout.EndHorizontal();
                if (rulerPoints == 2)
                {
                    float current = Vector2.Scale(rulerEnd - rulerStart, pendingFootprint.Size * WidthMeters).magnitude;
                    GUILayout.Label($"当前图幅中两点相距 {current:0.###} 米");
                }
            }
            DrawStagePlacement();
        }

        void DrawImageRuler(Rect image)
        {
            Event e = Event.current;
            if (e.type == EventType.MouseDown && e.button == 0 && image.Contains(e.mousePosition))
            {
                var uv = Rect.PointToNormalized(image, e.mousePosition);
                uv.y = 1f - uv.y;
                if (rulerPoints == 1) { rulerEnd = uv; rulerPoints = 2; }
                else { rulerStart = uv; rulerPoints = 1; }
                e.Use();
            }
            if (rulerPoints == 0 || e.type != EventType.Repaint) return;
            Vector2 ToGui(Vector2 p) => Rect.NormalizedToPoint(image, new Vector2(p.x, 1f - p.y));
            Vector2 start = ToGui(rulerStart);
            Fill(new Rect(start.x - 3, start.y - 3, 6, 6), Accent);
            if (rulerPoints == 2) Stroke(new[] { rulerStart, rulerEnd }, ToGui, Accent, false);
        }

        void DrawStagePlacement()
        {
            GUILayout.BeginHorizontal();
            GUILayout.Label("点平面图放置图心");
            if (GUILayout.Button("居中", GUILayout.Width(64))) pendingFootprint.center = Vector2.zero;
            GUILayout.EndHorizontal();

            Rect row = GUILayoutUtility.GetRect(80, 128, GUILayout.ExpandWidth(true));
            float side = Mathf.Min(row.width, row.height);
            var square = new Rect(row.center.x - side * .5f, row.y, side, side);
            Event e = Event.current;
            if (e.type == EventType.MouseDown && e.button == 0 && square.Contains(e.mousePosition))
            {
                Vector2 uv = Rect.PointToNormalized(square, e.mousePosition);
                pendingFootprint.center = new Vector2(uv.x - .5f, .5f - uv.y);
                e.Use();
            }
            GUI.BeginGroup(square);
            GUI.DrawTexture(new Rect(0, 0, side, side), board);
            Rect bounds = pendingFootprint.Bounds;
            var area = new Rect(bounds.x * side, (1f - bounds.yMax) * side, bounds.width * side, bounds.height * side);
            Color before = GUI.color;
            GUI.color = new Color(1, 1, 1, .76f);
            GUI.DrawTexture(area, reference.Preview);
            GUI.color = before;
            Stroke(new[] { area.min, new Vector2(area.xMax, area.yMin), area.max, new Vector2(area.xMin, area.yMax) }, p => p, Accent, true);
            GUI.EndGroup();
        }

        void DrawFootprintInScene(Rect viewport, Camera camera)
        {
            if (Event.current.type != EventType.Repaint) return;
            Rect bounds = pendingFootprint.Bounds;
            var corners = new[] { bounds.min, new Vector2(bounds.xMax, bounds.yMin), bounds.max, new Vector2(bounds.xMin, bounds.yMax) };
            Vector2 Project(Vector2 uv)
            {
                Vector3 world = stage.World((uv - Vector2.one * .5f) * WidthMeters);
                Vector3 view = camera.WorldToViewportPoint(world);
                return view.z < camera.nearClipPlane ? new Vector2(float.NaN, float.NaN) : new Vector2(view.x * viewport.width, (1f - view.y) * viewport.height);
            }
            GUI.BeginGroup(viewport);
            Stroke(corners, Project, Accent, true);
            GUI.EndGroup();
        }
    }
}
