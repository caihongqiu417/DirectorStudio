using System;
using System.IO;
using System.Reflection;
using UnityEditor;
using UnityEditor.Build.Reporting;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.HighDefinition;

public static class DirectorFilmBuild
{
    public static void Build()
    {
        PlayerSettings.productName = "Director Film";
        PlayerSettings.runInBackground = true;
        PlayerSettings.defaultScreenWidth = 320;
        PlayerSettings.defaultScreenHeight = 180;
        PlayerSettings.fullScreenMode = FullScreenMode.Windowed;
        PlayerSettings.SetUseDefaultGraphicsAPIs(BuildTarget.StandaloneWindows64, false);
        PlayerSettings.SetGraphicsAPIs(BuildTarget.StandaloneWindows64, new[] { GraphicsDeviceType.Direct3D12 });
        PlayerSettings.colorSpace = ColorSpace.Linear;
        PlayerSettings.allowHDRDisplaySupport = false;

        const string assetPath = "Assets/FilmPipeline.asset";
        var asset = AssetDatabase.LoadAssetAtPath<HDRenderPipelineAsset>(assetPath);
        if (!asset)
        {
            asset = ScriptableObject.CreateInstance<HDRenderPipelineAsset>();
            var settings = asset.currentPlatformRenderPipelineSettings;
            settings.supportRayTracing = true;
            settings.supportVFXRayTracing = false;
            settings.supportedRayTracingMode = RenderPipelineSettings.SupportedRayTracingMode.Quality;
            asset.currentPlatformRenderPipelineSettings = settings;
            AssetDatabase.CreateAsset(asset, assetPath);
        }
        GraphicsSettings.defaultRenderPipeline = asset;
        for (int i = 0; i < QualitySettings.names.Length; ++i)
        {
            QualitySettings.SetQualityLevel(i, false);
            QualitySettings.renderPipeline = asset;
        }
        typeof(HDRenderPipeline).Assembly.GetType("UnityEngine.Rendering.HighDefinition.HDRenderPipelineGlobalSettings")
            .GetMethod("Ensure", BindingFlags.NonPublic | BindingFlags.Static).Invoke(null, new object[]{true});

        var scene = EditorSceneManager.NewScene(NewSceneSetup.EmptyScene);
        var camera = new GameObject("电影相机").AddComponent<Camera>();
        var hd = camera.gameObject.AddComponent<HDAdditionalCameraData>();
        hd.clearColorMode = HDAdditionalCameraData.ClearColorMode.Color;
        hd.customRenderingSettings = true;
        hd.renderingPathCustomFrameSettingsOverrideMask.mask[(uint)FrameSettingsField.RayTracing] = true;
        hd.renderingPathCustomFrameSettings.SetEnabled(FrameSettingsField.RayTracing, true);
        hd.volumeLayerMask = ~0;
        hd.antialiasing = HDAdditionalCameraData.AntialiasingMode.None;

        var volume = new GameObject("电影取样").AddComponent<Volume>();
        volume.isGlobal = true;
        volume.priority = 1000;
        var profile = AssetDatabase.LoadAssetAtPath<VolumeProfile>("Assets/FilmVolume.asset");
        if (!profile)
        {
            profile = ScriptableObject.CreateInstance<VolumeProfile>();
            AssetDatabase.CreateAsset(profile,"Assets/FilmVolume.asset");
            var path = profile.Add<PathTracing>(true);
            path.enable.value = true;
            path.maximumDepth.value = 5;
            path.seedMode.value = SeedMode.Repeating;
            AssetDatabase.AddObjectToAsset(path,profile);
            var exposure = profile.Add<Exposure>(true);
            exposure.mode.value = ExposureMode.Fixed;
            exposure.fixedExposure.value = 10;
            AssetDatabase.AddObjectToAsset(exposure,profile);
        }
        volume.sharedProfile = profile;
        var worker = camera.gameObject.AddComponent<DirectorFilmWorker>();
        worker.volume = volume;
        worker.lit = Shader.Find("HDRP/Lit");
        worker.terrainBake = AssetDatabase.LoadAssetAtPath<Shader>("Assets/FilmTerrain.shader");
        worker.sourceShaders = new[]{Shader.Find("Standard"),Shader.Find("Standard (Specular setup)"),Shader.Find("Sprites/Default"),Shader.Find("Unlit/Color")};
        if (!worker.lit || !worker.terrainBake || !worker.sourceShaders[0]) throw new InvalidDataException("缺少材质转换的着色器。");
        worker.materialVariants = new Material[4];
        for (int variant = 0; variant < worker.materialVariants.Length; ++variant)
        {
            string file = "Assets/FilmLit"+variant+".mat";
            var material = AssetDatabase.LoadAssetAtPath<Material>(file);
            if (!material)
            {
                material = new Material(worker.lit);
                if ((variant & 1) != 0) material.SetTexture("_NormalMap",Texture2D.normalTexture);
                if ((variant & 2) != 0)
                {
                    material.SetFloat("_AlphaCutoffEnable",1);
                    material.SetFloat("_DoubleSidedEnable",1);
                }
                HDMaterial.ValidateMaterial(material);
                AssetDatabase.CreateAsset(material,file);
            }
            worker.materialVariants[variant] = material;
        }

        EditorUtility.SetDirty(profile);
        AssetDatabase.SaveAssets();
        EditorSceneManager.SaveScene(scene,"Assets/DirectorFilm.unity");
        string output = Environment.GetEnvironmentVariable("DIRECTOR_FILM_EXE");
        Directory.CreateDirectory(Path.GetDirectoryName(output));
        var result = BuildPipeline.BuildPlayer(new[]{"Assets/DirectorFilm.unity"},output,
            BuildTarget.StandaloneWindows64,BuildOptions.CompressWithLz4);
        if (result.summary.result != BuildResult.Succeeded) throw new Exception("Windows 电影渲染器构建失败。");
    }
}
