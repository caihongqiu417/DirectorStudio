using System;
using System.IO;
using System.Linq;
using CinematicDirector;
using UnityEditor;
using UnityEditor.Build;
using UnityEditor.Build.Reporting;
using UnityEngine;

/* 只放进测试宿主，打包时用实际导入的三个片段与四足模型生成独立外观。 */
public sealed class FoxFilmAssets : IPreprocessBuildWithReport
{
    public int callbackOrder => -100;

    public void OnPreprocessBuild(BuildReport report)
    {
        const string art = "Assets/FilmContent/Fox/";
        const string profiles = "Assets/FilmContent/Resources/DirectorCastProfiles/";
        Directory.CreateDirectory(profiles);
        AssetDatabase.Refresh();
        var model = AssetDatabase.LoadAssetAtPath<GameObject>(art + "Fox.fbx");
        var clips = AssetDatabase.LoadAllAssetsAtPath(art + "Fox.fbx").OfType<AnimationClip>().ToArray();
        var fox = UnityEngine.Object.Instantiate(model);
        fox.name = "Khronos Fox";
        var palette = new Material(Shader.Find("Standard"));
        palette.mainTexture = AssetDatabase.LoadAssetAtPath<Texture2D>(art + "FoxColor.png");
        palette.SetFloat("_Glossiness", .15f);
        AssetDatabase.CreateAsset(palette, art + "FoxPalette.mat");
        foreach (var part in fox.GetComponentsInChildren<SkinnedMeshRenderer>(true))
            part.sharedMaterial = palette;
        var prefab = PrefabUtility.SaveAsPrefabAsset(fox, art + "KhronosFox.prefab");
        UnityEngine.Object.DestroyImmediate(fox);

        var profile = ScriptableObject.CreateInstance<CastAppearance>();
        profile.appearanceId = "khronos-fox-v1";
        profile.displayName = "Fox";
        profile.scale = .01f;
        profile.prefab = prefab;
        string[] takes = { "Survey", "Walk", "Run" };
        profile.motions = new CastMotionClip[takes.Length];
        for (int i = 0; i < takes.Length; ++i)
        {
            string take = takes[i];
            var clip = clips.Single(c => c.name == take || c.name.EndsWith("|" + take, StringComparison.Ordinal));
            profile.motions[i] = new CastMotionClip { motion = (CastMotion)i, clip = clip };
            Debug.Log("Fox take " + clip.name + " " + clip.length + " s");
        }
        AssetDatabase.CreateAsset(profile, profiles + "KhronosFox.asset");
        AssetDatabase.SaveAssets();
    }
}
