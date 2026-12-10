using System;
using System.IO;
using CinematicDirector;
using UnityEditor;
using UnityEditor.Build.Reporting;
using UnityEditor.PackageManager;
using UnityEditor.SceneManagement;
using UnityEngine;

public static class HostBuild
{
    [Serializable] class Installation { public string version, packageId, resolved, source, unity; }

    public static void Run()
    {
        string output=Environment.GetEnvironmentVariable("DIRECTOR_UPM_TRIAL");
        var package=PackageInfo.FindForAssembly(typeof(DirectorWorkbench).Assembly);
        var receipt=new Installation {version=package.version,packageId=package.packageId,
            resolved=package.resolvedPath,source=package.source.ToString(),unity=Application.unityVersion};
        File.WriteAllText(Path.Combine(output,"installation.json"),JsonUtility.ToJson(receipt,true));
        if(!receipt.source.Equals("LocalTarball",StringComparison.OrdinalIgnoreCase) ||
            !receipt.packageId.EndsWith(".tgz",StringComparison.OrdinalIgnoreCase))
            throw new InvalidOperationException("The runtime did not resolve from a UPM tarball: "+receipt.packageId);

        var scene=EditorSceneManager.NewScene(NewSceneSetup.EmptyScene);
        if(Environment.GetEnvironmentVariable("DIRECTOR_UPM_HOST")=="existing")
        {
            var camera=new GameObject("Existing camera").AddComponent<Camera>();
            camera.cullingMask=HostProbe.OriginalMask;
            camera.transform.position=new Vector3(0,0,-10);
            var prop=GameObject.CreatePrimitive(PrimitiveType.Cube);
            prop.name="Existing prop";prop.transform.position=new Vector3(30,0,0);
        }
        new GameObject("Runtime SDK consumer").AddComponent<HostProbe>();
        const string entry="Assets/Host.unity";
        EditorSceneManager.SaveScene(scene,entry);
        PlayerSettings.runInBackground=true;
        var build=BuildPipeline.BuildPlayer(new BuildPlayerOptions {scenes=new[]{entry},
            locationPathName=Path.Combine(output,"Player","Host.exe"),target=BuildTarget.StandaloneWindows64});
        if(build.summary.result!=BuildResult.Succeeded)throw new InvalidOperationException(build.summary.result.ToString());
    }
}
