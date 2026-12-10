using UnityEngine;

namespace CinematicDirector
{
    public sealed partial class SkillWorkbench
    {
        readonly Vector3[] outline = new Vector3[70];

        /// <summary>范围在演员朝向的地面上以米显示。拖末端方块可直接改半径或距离。</summary>
        public void DrawViewport(Rect rect, Camera cam)
        {
            if (!showRange || actors == null || actors.Count == 0 || Data.skills.Count == 0 ||
                cam == null || rect.width < 1 || rect.height < 1) return;
            var actor = actors[Mathf.Clamp(selectedActor, 0, actors.Count - 1)];
            var skill = Data.skills[Mathf.Clamp(selectedSkill, 0, Data.skills.Count - 1)];
            Vector3 origin = actor.Root.position + Vector3.up * .04f;
            Vector3 forward = Facing(new Pose(origin, actor.Root.rotation));
            Vector3 right = Vector3.Cross(Vector3.up, forward);
            int count;
            if (skill.area == SkillArea.Lane)
            {
                Vector3 half = right * (skill.width * .5f);
                outline[0] = origin - half; outline[1] = origin + half;
                outline[2] = origin + forward * skill.range + half;
                outline[3] = origin + forward * skill.range - half;
                outline[4] = outline[0];
                count = 5;
            }
            else
            {
                bool sector = skill.area == SkillArea.Sector;
                float angle = sector ? skill.angle : 360f;
                int n = sector ? 32 : 48;
                int offset = sector ? 1 : 0;
                if (sector) outline[0] = origin;
                for (int i = 0; i <= n; i++)
                {
                    float radians = Mathf.Deg2Rad * angle * ((float)i / n - .5f);
                    outline[i + offset] = origin + skill.range * (Mathf.Cos(radians) * forward + Mathf.Sin(radians) * right);
                }
                count = n + 1 + offset;
                if (sector) outline[count++] = origin;
            }

            Vector3 handle3 = origin + (skill.area == SkillArea.Disc ? right : forward) * skill.range;
            Vector3 projected = OnPanel(handle3, rect, cam);
            Vector2 handle = new Vector2(projected.x, projected.y);
            var hit = new Rect(handle.x - 11, handle.y - 11, 22, 22);
            Vector2 mouse = Event.current.mousePosition - rect.position;
            int control = GUIUtility.GetControlID(138108, FocusType.Passive);
            if (projected.z > 0 && rect.Contains(Event.current.mousePosition) && hit.Contains(mouse) &&
                Event.current.type == EventType.MouseDown && Event.current.button == 0)
            {
                GUIUtility.hotControl = control;
                draggingRange = true;
                Event.current.Use();
            }
            if (draggingRange && GUIUtility.hotControl == control)
            {
                if (Event.current.type == EventType.MouseDrag)
                {
                    var ray = cam.ViewportPointToRay(new Vector3(mouse.x / rect.width, 1 - mouse.y / rect.height));
                    if (new Plane(Vector3.up, origin).Raycast(ray, out float distance))
                    {
                        Vector3 delta = ray.GetPoint(distance) - origin;
                        skill.range = Mathf.Clamp(skill.area == SkillArea.Disc ? delta.magnitude : Vector3.Dot(delta, forward), .3f, 12f);
                    }
                    Event.current.Use();
                }
                else if (Event.current.rawType == EventType.MouseUp)
                {
                    GUIUtility.hotControl = 0;
                    draggingRange = false;
                    Event.current.Use();
                }
            }

            if (Event.current.type != EventType.Repaint) return;
            Color baseColor = skill.color;
            baseColor.a = .88f;
            Color previous = GUI.color;
            GUI.BeginGroup(rect);
            for (int i = 1; i < count; i++)
            {
                Vector3 a = OnPanel(outline[i-1], rect, cam), b = OnPanel(outline[i], rect, cam);
                if (a.z > cam.nearClipPlane && b.z > cam.nearClipPlane)
                    Line(a, b, baseColor, 1.8f);
            }
            if (projected.z > cam.nearClipPlane)
            {
                GUI.color = Color.black;
                GUI.DrawTexture(new Rect(handle.x - 6, handle.y - 6, 12, 12), Texture2D.whiteTexture);
                GUI.color = baseColor;
                GUI.DrawTexture(new Rect(handle.x - 4, handle.y - 4, 8, 8), Texture2D.whiteTexture);
            }
            GUI.color = previous;
            GUI.EndGroup();
        }

        static Vector3 OnPanel(Vector3 world, Rect panel, Camera cam)
        {
            var vp = cam.WorldToViewportPoint(world);
            return new Vector3(vp.x * panel.width, (1 - vp.y) * panel.height, vp.z);
        }

        static void Line(Vector2 a, Vector2 b, Color tint, float width)
        {
            Vector2 delta = b - a;
            var old = GUI.matrix;
            GUIUtility.RotateAroundPivot(Mathf.Atan2(delta.y, delta.x) * Mathf.Rad2Deg, a);
            GUI.color = tint;
            GUI.DrawTexture(new Rect(a.x, a.y - width * .5f, delta.magnitude, width), Texture2D.whiteTexture);
            GUI.matrix = old;
        }
    }
}

