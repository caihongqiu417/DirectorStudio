using UnityEngine;
using UnityEngine.SceneManagement;

namespace CinematicDirector
{
    public sealed partial class LightingWorkbench
    {
        static readonly string[] TypeNames = { "方向光", "点光源", "聚光灯" };
        static readonly Color[] Swatches = { Color.white, new Color(1,.78f,.50f), new Color(.54f,.72f,1) };
        static readonly string[] SwatchNames = { "白光", "暖光", "冷光" };
        bool showRgb, showTransform;
        Vector3 grabOffset;
        string aimLamp;

        public void DrawEditor()
        {
            GUILayout.Label("添加灯光");
            GUILayout.BeginHorizontal();
            for (int i = 0; i < TypeNames.Length; i++)
                if (GUILayout.Button(TypeNames[i])) Add((DirectorLightKind)i, new Vector3(0,3,-2));
            GUILayout.EndHorizontal();
            if (Data.lights.Count == 0)
            {
                if (GUILayout.Button("使用三点布光"))
                    foreach(var lamp in LightingData.ThreePoint().lights) Apply(lamp);
                return;
            }

            var labels = Data.lights.ConvertAll(lamp => lamp.name + (lamp.enabled ? "" : "（关）")).ToArray();
            int index = Data.lights.FindIndex(lamp => lamp.id == selected);
            index = GUILayout.SelectionGrid(Mathf.Max(0,index), labels, Mathf.Min(3,labels.Length));
            var light = Data.lights[index];
            selected = light.id;

            bool previous = GUI.changed;
            GUI.changed = false;
            light.name = GUILayout.TextField(light.name, 40);
            GUILayout.BeginHorizontal();
            light.enabled = GUILayout.Toggle(light.enabled, "开灯");
            light.shadows = GUILayout.Toggle(light.shadows, "投射阴影");
            GUILayout.EndHorizontal();
            light.intensity = Slider("亮度", light.intensity, 0, 12, "×");
            if (light.kind != DirectorLightKind.Directional)
                light.range = Slider("照射距离", light.range, .1f, 60, "m");
            if (light.kind == DirectorLightKind.Spot)
            {
                light.spotAngle = Slider("锥角", light.spotAngle, 1, 179, "°");
                if (GUILayout.Button(aimLamp == light.id ? "取消瞄准" : "在画面点选照射目标"))
                    aimLamp = aimLamp == light.id ? null : light.id;
            }

            GUILayout.BeginHorizontal();
            for (int i = 0; i < Swatches.Length; i++)
                if (GUILayout.Button(SwatchNames[i])) { light.color = Swatches[i]; GUI.changed = true; }
            GUILayout.EndHorizontal();

            bool changedFields = GUI.changed;
            showRgb = GUILayout.Toggle(showRgb,"调颜色",GUI.skin.button);
            GUI.changed = changedFields;
            if (showRgb)
            {
                var color = light.color;
                color.r = Slider("红", color.r, 0, 1, "");
                color.g = Slider("绿", color.g, 0, 1, "");
                color.b = Slider("蓝", color.b, 0, 1, "");
                light.color = color;
            }
            changedFields = GUI.changed;
            showTransform = GUILayout.Toggle(showTransform, "位置与朝向",GUI.skin.button);
            GUI.changed = changedFields;
            if (showTransform)
            {
                Vector3 p = light.position;
                p.x = Slider("横向 X",p.x,-30,30,"m");
                p.y = Slider("高度 Y",p.y,-5,30,"m");
                p.z = Slider("纵深 Z",p.z,-30,30,"m");
                light.position = p;
                if (light.kind != DirectorLightKind.Point)
                {
                    Vector3 r = light.rotation;
                    r.x = Slider("俯仰",r.x,-180,180,"°");
                    r.y = Slider("水平转向",r.y,-180,180,"°");
                    light.rotation = r;
                }
            }
            if (GUI.changed) Apply(light);
            GUI.changed |= previous;

            GUILayout.Label(light.kind == DirectorLightKind.Directional ?
                "转动方向光可改变日照和影子方向。" : "在画面拖动灯标可平移；高度可在上方调整。");
            if (GUILayout.Button("移除这盏灯")) Remove(light.id);
        }

        static float Slider(string title,float value,float low,float high,string unit)
        {
            GUILayout.BeginHorizontal();
            GUILayout.Label(title,GUILayout.Width(83));
            float next = GUILayout.HorizontalSlider(value,Mathf.Min(low,value),Mathf.Max(high,value));
            GUILayout.Label(next.ToString("0.##")+unit,GUILayout.Width(84));
            GUILayout.EndHorizontal();
            return next;
        }

        public void DrawViewport(Rect rect, Camera camera)
        {
            if (!camera || rect.width < 1 || rect.height < 1) return;
            var e = Event.current;
            int control = GUIUtility.GetControlID(0x4c4d50,FocusType.Passive);
            var mouse = e.mousePosition;
            Ray ray = camera.ViewportPointToRay(new Vector3((mouse.x-rect.x)/rect.width,1-(mouse.y-rect.y)/rect.height,0));

            if (aimLamp == selected && aimLamp != null && e.type == EventType.MouseDown &&
                e.button == 0 && rect.Contains(mouse))
            {
                var scene = root.gameObject.scene.GetPhysicsScene();
                if (scene.Raycast(ray.origin,ray.direction,out var hit,camera.farClipPlane,1<<layer,QueryTriggerInteraction.Ignore))
                {
                    var lamp = Data.lights.Find(item => item.id == selected);
                    Vector3 direction = root.InverseTransformPoint(hit.point) - lamp.position;
                    if (direction.sqrMagnitude > .0001f)
                    {
                        lamp.rotation = Quaternion.LookRotation(direction).eulerAngles;
                        Apply(lamp);
                    }
                    aimLamp = null;
                }
                e.Use();
                return;
            }

            Vector3 Projection(Vector3 world)
            {
                var vp = camera.WorldToViewportPoint(world);
                return new Vector3(rect.x+vp.x*rect.width, rect.y+(1-vp.y)*rect.height, vp.z);
            }

            // 几盏灯可能在同一处，优先拖动导演刚从列表选中的那盏。
            if (e.type == EventType.MouseDown && e.button == 0 && rect.Contains(mouse))
            {
                SceneLightData picked = null;
                float closest = 12f*12f;
                foreach (var lamp in Data.lights)
                {
                    Vector3 marker = Projection(root.TransformPoint(lamp.position));
                    float d = ((Vector2)marker-mouse).sqrMagnitude;
                    if (marker.z < camera.nearClipPlane || d > 12f*12f) continue;
                    if (lamp.id == selected) { picked = lamp; break; }
                    if (d <= closest) { picked = lamp; closest = d; }
                }
                if (picked != null)
                {
                    selected = picked.id;
                    Vector3 world = root.TransformPoint(picked.position);
                    var plane = new Plane(root.up,world);
                    if (plane.Raycast(ray,out float distance))
                    {
                        grabOffset = world-ray.GetPoint(distance);
                        GUIUtility.hotControl = control;
                    }
                    e.Use();
                }
            }
            foreach (var lamp in Data.lights)
            {
                Vector3 world = root.TransformPoint(lamp.position);
                Vector3 point = Projection(world);
                if (point.z < camera.nearClipPlane || !rect.Contains((Vector2)point)) continue;
                var marker = new Rect(point.x-9,point.y-9,18,18);
                if (e.type != EventType.Repaint) continue;
                Color saved = GUI.color;
                GUI.color = lamp.id == selected ? Color.white : new Color(.25f,.28f,.29f);
                GUI.DrawTexture(marker,Texture2D.whiteTexture);
                GUI.color = lamp.enabled ? lamp.color : new Color(.16f,.16f,.16f);
                GUI.DrawTexture(new Rect(point.x-6,point.y-6,12,12),Texture2D.whiteTexture);
                GUI.color = saved;
                if (lamp.id == selected && point.x+100 < rect.xMax)
                    GUI.Label(new Rect(point.x+12,point.y-15,100,30),lamp.name);
            }
            if (GUIUtility.hotControl != control) return;
            if (e.type == EventType.MouseDrag)
            {
                var item = Data.lights.Find(lamp => lamp.id == selected);
                if (item != null)
                {
                    var plane = new Plane(root.up,root.TransformPoint(item.position));
                    if (plane.Raycast(ray,out float distance))
                    {
                        item.position = root.InverseTransformPoint(ray.GetPoint(distance)+grabOffset);
                        Apply(item);
                    }
                }
                e.Use();
            }
            else if (e.rawType == EventType.MouseUp)
            {
                GUIUtility.hotControl = 0;
                e.Use();
            }
        }
    }
}
