using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Rendering;

/// <summary>
/// 实时动态漫反射全局光照（DDGI · Dynamic Diffuse Global Illumination）：
/// 参考 Majercik et al. (JCGT 2019) 辐照度探针场思路，结合 Built-in 管线 L2 球谐探针与实时反弹补光，
/// 依据天空/日照、地面反照率与片场动态灯光（StudioLamp）实时求解并写入间接漫反射光照，带时间滞回平滑防闪烁。
/// </summary>
internal sealed class StudioDDGI
{
    readonly List<Light> bounceLights = new List<Light>();
    SphericalHarmonicsL2 smoothedProbe;
    bool initialized;
    const float Hysteresis = 0.72f;

    public void Evaluate(Transform host, DirectorProject project, int frame, Light sun, Color skyTop, Color skyHorizon, Color groundAlbedo)
    {
        if (project == null || project.stage == null) return;
        var stage = project.StageAt(frame);
        bool enabled = stage.enableDDGI;
        float strength = Mathf.Clamp(stage.ddgiIntensity <= 0f ? 1f : stage.ddgiIntensity, 0f, 3f);

        if (!enabled || strength <= 0.001f)
        {
            SetBounceLightsActive(false);
            return;
        }

        // 1. 构造实时 L2 球谐辐照度探针（整合天空半球、地面单次反弹、太阳漫反射反弹与所有活跃片场灯）
        var target = new SphericalHarmonicsL2();
        target.Clear();

        // 天空穹顶与地平线间接辐照
        target.AddAmbientLight(skyHorizon * (0.28f * strength));
        target.AddDirectionalLight(Vector3.up, skyTop, 0.55f * strength);

        // 太阳直射地面后向上的暖色漫反射反弹（模拟一阶地面反弹）
        if (sun != null && sun.enabled && sun.intensity > 0.01f)
        {
            Vector3 sunDir = -sun.transform.forward;
            float nDotL = Mathf.Clamp01(sunDir.y);
            Color floorBounce = new Color(
                sun.color.r * groundAlbedo.r,
                sun.color.g * groundAlbedo.g,
                sun.color.b * groundAlbedo.b) * (sun.intensity * nDotL * 0.42f * strength);
            target.AddDirectionalLight(Vector3.down, floorBounce, 1f);
            // 侧向空气散射补光
            Vector3 horiz = Vector3.ProjectOnPlane(-sunDir, Vector3.up);
            if (horiz.sqrMagnitude > 1e-4f)
                target.AddDirectionalLight(horiz.normalized, sun.color * 0.22f * strength, sun.intensity * 0.5f);
        }
        else
        {
            target.AddDirectionalLight(Vector3.down, groundAlbedo * 0.22f * strength, 1f);
        }

        // 片场动态灯（StudioLamp）产生的实时周围漫反射间接光反弹
        Vector3 subjectCenter = EstimateSubjectCenter(project, frame);
        string shotId = project.ShotAt(frame)?.id;
        Color bounceSum = Color.black;
        Vector3 bounceDirSum = Vector3.zero;
        if (project.lamps != null)
        {
            foreach (var lamp in project.lamps)
            {
                if (lamp == null || !lamp.ActiveAt(frame, shotId)) continue;
                Vector3 toLamp = lamp.position - subjectCenter;
                float dist = Mathf.Max(0.6f, toLamp.magnitude);
                float atten = 1f / (1f + 0.18f * dist * dist);
                float lampPower = lamp.intensity * (lamp.previewPowerScale > 0f ? lamp.previewPowerScale : 1f);
                Color indirect = lamp.color * (lampPower * atten * 0.36f * strength);
                // 反弹方向：灯照向角色对侧地面/墙面后反弹回暗部（-toLamp 偏下方向）
                Vector3 bounceDir = (-toLamp.normalized + Vector3.down * 0.35f).normalized;
                target.AddDirectionalLight(bounceDir, indirect, 1f);
                bounceSum += indirect;
                bounceDirSum += bounceDir * indirect.grayscale;
            }
        }

        // 时间滞回平滑（DDGI Hysteresis），保证推拉灯光或跳帧时柔和过渡不闪烁
        if (!initialized)
        {
            smoothedProbe = target;
            initialized = true;
        }
        else
        {
            for (int rgb = 0; rgb < 3; rgb++)
                for (int c = 0; c < 9; c++)
                    smoothedProbe[rgb, c] = Mathf.Lerp(target[rgb, c], smoothedProbe[rgb, c], Hysteresis);
        }

        RenderSettings.ambientMode = AmbientMode.Custom;
        RenderSettings.ambientProbe = smoothedProbe;

        // 2. 轻量定向低频反弹补光（保证 Built-in 管线非 Lightmapped 动态蒙皮角色也能清晰呈现 DDGI 地面/灯具彩光溢色）
        EnsureBounceLight(host);
        if (bounceLights.Count > 0)
        {
            var bounce = bounceLights[0];
            bounce.enabled = true;
            Vector3 dir = bounceDirSum.sqrMagnitude > 1e-4f ? bounceDirSum.normalized : Vector3.down;
            bounce.transform.rotation = Quaternion.LookRotation(-dir, Vector3.forward);
            Color c = bounceSum.maxColorComponent > 0.02f
                ? bounceSum
                : new Color(groundAlbedo.r * skyHorizon.r, groundAlbedo.g * skyHorizon.g, groundAlbedo.b * skyHorizon.b) * 0.45f;
            float peak = Mathf.Max(0.001f, c.maxColorComponent);
            bounce.color = c / peak;
            bounce.intensity = Mathf.Clamp(peak * 0.55f * strength, 0.06f, 0.95f);
        }
    }

    static Vector3 EstimateSubjectCenter(DirectorProject project, int frame)
    {
        if (project.actors == null || project.actors.Count == 0) return new Vector3(0f, 1f, 0f);
        Vector3 sum = Vector3.zero;
        int n = 0;
        foreach (var a in project.actors)
        {
            StagePlayback.Route(a, frame, out var p, out _);
            sum += p + Vector3.up * 0.95f;
            n++;
        }
        return n > 0 ? sum / n : new Vector3(0f, 1f, 0f);
    }

    void EnsureBounceLight(Transform host)
    {
        if (bounceLights.Count > 0 && bounceLights[0] != null) return;
        bounceLights.Clear();
        var go = new GameObject("DDGI 实时间接反弹光");
        go.transform.SetParent(host, false);
        var l = go.AddComponent<Light>();
        l.type = LightType.Directional;
        l.shadows = LightShadows.None;
        l.renderMode = LightRenderMode.ForcePixel;
        bounceLights.Add(l);
    }

    void SetBounceLightsActive(bool active)
    {
        foreach (var l in bounceLights) if (l != null) l.enabled = active;
    }

    public void Reset()
    {
        initialized = false;
        SetBounceLightsActive(false);
    }
}
