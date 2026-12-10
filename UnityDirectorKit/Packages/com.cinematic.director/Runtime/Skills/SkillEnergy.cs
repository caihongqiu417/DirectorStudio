using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Rendering;

namespace CinematicDirector
{
    // 每次按当前时间重新生成能量带。材质在相机空间展开横截面，可从侧面或背面审片。
    sealed class SkillEnergy : IDisposable
    {
        readonly GameObject root;
        readonly Mesh mesh;
        readonly Material material;
        readonly MeshRenderer renderer;
        readonly Light light;
        readonly List<Vector3> vertices = new List<Vector3>();
        readonly List<Vector4> tangents = new List<Vector4>();
        readonly List<Vector2> uv = new List<Vector2>();
        readonly List<Color> colors = new List<Color>();
        readonly List<int> indices = new List<int>();
        readonly Vector3[] path = new Vector3[65];
        Matrix4x4 toLocal;
        float lightLevel;
        RehearsalScenery scenery;
        Vector3 releaseOrigin;
        SkillDefinition wave;
        SkillUse use;
        Vector3 waveForward;
        Dictionary<Collider, SkillContact> surfaces;

        public SkillEnergy(Transform parent)
        {
            root = new GameObject("技能光效");
            root.transform.SetParent(parent, false);
            mesh = new Mesh { name = "技能能量带", indexFormat = IndexFormat.UInt32 };
            mesh.MarkDynamic();
            root.AddComponent<MeshFilter>().sharedMesh = mesh;
            renderer = root.AddComponent<MeshRenderer>();
            renderer.shadowCastingMode = ShadowCastingMode.Off;
            renderer.receiveShadows = false;
            material = new Material(Resources.Load<Shader>("DirectorEffects/SkillEnergy"));
            renderer.sharedMaterial = material;
            var glow = new GameObject("技能补光");
            glow.transform.SetParent(root.transform, false);
            light = glow.AddComponent<Light>();
            light.type = LightType.Point;
            light.shadows = LightShadows.None;
            light.enabled = false;
        }

        public void Begin()
        {
            vertices.Clear(); tangents.Clear(); uv.Clear(); colors.Clear(); indices.Clear();
            toLocal = root.transform.worldToLocalMatrix;
            lightLevel = 0;
        }

        public void Cast(SkillDefinition ability, Pose pose, Vector3 hand, float time, RehearsalScenery obstacles,
                         Dictionary<Collider, SkillContact> surfaceHits, SkillUse release)
        {
            scenery = null;
            wave = null;
            Vector3 forward = Vector3.ProjectOnPlane(pose.rotation * Vector3.forward, Vector3.up).normalized;
            Vector3 right = Vector3.Cross(Vector3.up, forward);
            Color color = ability.color;
            color.a = ability.brightness;
            if (time < ability.windup)
            {
                float phase = time / Mathf.Max(0.001f, ability.windup);
                color.a *= Mathf.SmoothStep(0, 0.8f, phase);
                for (int k = 0; k < 2; k++)
                {
                    float phi = (k + phase) * Mathf.PI;
                    float radius = Mathf.Lerp(.26f, .10f, phase);
                    Arc(hand, right, Vector3.up, radius, phi, phi + Mathf.PI * 1.28f, .028f, color, 14);
                }
                Glow(hand, color, phase * 1.4f);
                return;
            }

            float lifetime = ability.active + Mathf.Min(ability.recovery, 0.28f);
            float t = (time - ability.windup) / Mathf.Max(.025f, lifetime);
            if (t < 0 || t > 1) return;
            scenery = obstacles;
            releaseOrigin = pose.position + Vector3.up * ability.ContactHeight;
            float ease = 1f - (1f - t) * (1f - t);
            color.a *= Mathf.SmoothStep(1, 0, t);
            float extent = Mathf.Max(.2f, ability.range);
            Vector3 ground = pose.position + Vector3.up * .10f;

            if (ability.effect == SkillEffect.Wave)
            {
                wave = ability;
                use = release;
                surfaces = surfaceHits;
                waveForward = forward;
                float radius = ability.WaveRadius(time - ability.windup);
                var trailing = color;
                trailing.a *= .6f;
                if (ability.area == SkillArea.Lane)
                {
                    Vector3 span = right * ability.width * .5f;
                    Vector3 leading = ground + forward * radius;
                    WaveFront(leading, span, .11f, color);
                    WaveFront(leading - forward * .2f, span, .05f, trailing);
                    Glow(VisiblePosition(leading) + Vector3.up * .3f, color, color.a * 2.6f);
                    return;
                }
                float spread = ability.area == SkillArea.Sector ? Mathf.Deg2Rad * ability.angle : Mathf.PI * 2;
                Arc(ground, forward, right, radius, -.5f * spread, .5f * spread, .11f, color, 48);
                Arc(ground + Vector3.up * .08f, forward, right, radius * .88f, -.5f * spread, .5f * spread, .045f, trailing, 48);
                for (int i = 0; i < 12; ++i)
                {
                    float phi = (i / 12f - .5f) * spread;
                    Vector3 radial = forward * Mathf.Cos(phi) + right * Mathf.Sin(phi);
                    Vector3 tip = ground + radial * radius;
                    Streak(tip - radial * .19f, tip + Vector3.up * .12f * (1 - t), .038f, trailing);
                }
            }
            else if (ability.effect == SkillEffect.Blade)
            {
                float sweep = Mathf.Deg2Rad * (ability.area == SkillArea.Sector ? ability.angle : 140);
                float head = -sweep * .5f + sweep * ease;
                float tail = Mathf.Max(-sweep * .5f, head - .72f - .5f * (1 - t));
                Vector3 center = pose.position + Vector3.up * .88f;
                for (int k = 0; k < 3; k++)
                {
                    float r = extent * (.87f + .045f * k);
                    for (int i = 0; i <= 24; i++)
                    {
                        float a = Mathf.Lerp(tail, head, i / 24f);
                        path[i] = center + r * (Mathf.Cos(a) * forward + Mathf.Sin(a) * right)
                                         + Vector3.up * (.4f * Mathf.Sin(a) + .045f * k);
                    }
                    Strip(25, k == 1 ? .11f : .034f, color, true);
                }
            }
            else
            {
                Vector3 origin = hand;
                float reach = extent * Mathf.Clamp01(t * 6 + .08f);
                for (int k = 0; k < 2; k++)
                {
                    for (int i = 0; i <= 18; i++)
                    {
                        float f = i / 18f;
                        float envelope = Mathf.Sin(Mathf.PI * f);
                        float wave = Mathf.Sin(i * 2.71f + t * 14 + k * .85f);
                        float second = Mathf.Sin(i * 4.08f - t * 10 + k * .55f);
                        path[i] = origin + forward * (reach * f)
                            + envelope * (.12f * wave * right + .1f * second * Vector3.up)
                            + Vector3.up * (.04f * k);
                    }
                    Strip(19, k == 0 ? .095f : .035f, color, false);
                }
            }
            Glow(pose.position + Vector3.up, color, color.a * 2.6f);
        }

        public void Impact(SkillDefinition skill, Vector3 center, Vector3 normal, float t)
        {
            scenery = null;
            t = Mathf.Clamp01(t);
            Color color = skill.color;
            color.a = (1 - t) * skill.brightness;
            Vector3 right = Vector3.Cross(Mathf.Abs(normal.y) > .95f ? Vector3.forward : Vector3.up, normal).normalized;
            Vector3 up = Vector3.Cross(normal, right);
            for (int i = 0; i < 10; ++i)
            {
                float phi = i * 2.39996f;
                Vector3 dir = (right * Mathf.Cos(phi) + up * Mathf.Sin(phi) + normal * (0.25f + (i % 3) * .18f)).normalized;
                float distance = (.36f + (i % 4) * .11f) * (1 - (1 - t) * (1 - t));
                Vector3 tip = center + dir * (.06f + distance) + Vector3.down * (.18f * t * t);
                Streak(tip - dir * (.035f + .11f * (1 - t)), tip, .038f * (1 - t * .65f), color);
            }
            if (t < .55f)
                Arc(center + normal * .005f, right, up, .07f + .37f * t, 0, Mathf.PI * 2, .045f, color, 28);
            Glow(center, color, 3.3f * (1 - t) * skill.brightness);
        }

        void Glow(Vector3 position, Color color, float intensity)
        {
            if (intensity <= lightLevel) return;
            lightLevel = intensity;
            light.transform.position = position;
            light.color = new Color(color.r, color.g, color.b);
            light.intensity = intensity;
            light.range = 3.2f;
        }

        void Arc(Vector3 origin, Vector3 x, Vector3 y, float radius, float start, float end,
                 float halfWidth, Color color, int segments)
        {
            for (int i = 0; i <= segments; i++)
            {
                float theta = Mathf.Lerp(start, end, i / (float)segments);
                path[i] = origin + radius * (Mathf.Cos(theta) * x + Mathf.Sin(theta) * y);
            }
            Strip(segments + 1, halfWidth, color, false);
        }

        void Streak(Vector3 a, Vector3 b, float halfWidth, Color color)
        {
            path[0] = a; path[1] = b;
            Strip(2, halfWidth, color, false);
        }

        void WaveFront(Vector3 center, Vector3 span, float width, Color color)
        {
            int segments = scenery == null ? 1 : 16;
            for (int i = 0; i <= segments; i++)
                path[i] = center + span * (2f * i / segments - 1f);
            Strip(segments + 1, width, color, false);
        }

        Vector3 VisiblePosition(Vector3 position)
        {
            if (scenery == null) return position;
            // 冲击波仍贴地，电弧与刃光仍保留动画的高度。沿技能的判定平面收住被挡住的部分。
            Vector3 end = new Vector3(position.x, releaseOrigin.y, position.z);
            if (!scenery.Trace(releaseOrigin, end, out var obstacle, out var surface, out var normal)) return position;
            if (wave != null)
            {
                float depth = SkillWorkbench.TravelDepth(wave, surface - releaseOrigin, waveForward);
                float when = use.time + wave.windup + wave.WaveArrival(depth);
                if (!surfaces.TryGetValue(obstacle, out var earlier) || when < earlier.time)
                    surfaces[obstacle] = new SkillContact { useId = use.id, obstacle = obstacle, time = when,
                        point = surface, direction = normal };
            }
            Vector3 clipped = surface + .009f * normal;
            clipped.y = position.y;
            return clipped;
        }

        void Strip(int count, float halfWidth, Color color, bool taperTail)
        {
            int start = vertices.Count;
            if (scenery != null)
                for (int i = 0; i < count; i++) path[i] = VisiblePosition(path[i]);
            for (int i = 0; i < count; i++)
            {
                float fraction = i / (float)(count - 1);
                Vector3 tangent = toLocal.MultiplyVector(path[Mathf.Min(count - 1, i + 1)] - path[Mathf.Max(0, i - 1)]).normalized;
                Vector3 position = toLocal.MultiplyPoint3x4(path[i]);
                float w = taperTail ? halfWidth * Mathf.Lerp(.06f, 1, fraction) : halfWidth;
                for (int side = 0; side < 2; side++)
                {
                    float sign = side == 0 ? -1 : 1;
                    vertices.Add(position);
                    tangents.Add(new Vector4(tangent.x, tangent.y, tangent.z, sign * w));
                    colors.Add(color);
                    uv.Add(new Vector2(sign, fraction));
                }
                if (i == 0) continue;
                int n = start + i * 2;
                indices.Add(n - 2); indices.Add(n - 1); indices.Add(n);
                indices.Add(n); indices.Add(n - 1); indices.Add(n + 1);
            }
        }

        public void Submit()
        {
            renderer.enabled = vertices.Count > 0;
            light.enabled = lightLevel > .001f;
            if (vertices.Count == 0) return;
            mesh.Clear(false);
            mesh.SetVertices(vertices); mesh.SetTangents(tangents);
            mesh.SetUVs(0, uv); mesh.SetColors(colors);
            mesh.SetTriangles(indices, 0);
            var bounds = mesh.bounds;
            bounds.Expand(.7f);
            mesh.bounds = bounds;
        }

        public void Dispose()
        {
            UnityEngine.Object.Destroy(root);
            UnityEngine.Object.Destroy(mesh);
            UnityEngine.Object.Destroy(material);
        }
    }
}

