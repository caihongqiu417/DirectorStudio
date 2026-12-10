using System;
using System.IO;
using UnityEditor;
using UnityEditor.Build.Reporting;
using UnityEditor.SceneManagement;
using UnityEngine;

namespace CinematicDirector.EditorTools
{
    public static class DirectorBuild
    {
        [MenuItem("GameObject/影视/导演工作台",false,10)]
        public static void AddWorkspace()
        {
            var obj=new GameObject("导演工作台");
            Undo.RegisterCreatedObjectUndo(obj,"创建导演工作台");
            obj.AddComponent<DirectorWorkbench>();
            Selection.activeGameObject=obj;
        }

        public static void BuildWindows()
        {
            var scene=EditorSceneManager.NewScene(NewSceneSetup.EmptyScene);
            var host=new GameObject("宿主相机").AddComponent<Camera>();
            host.clearFlags=CameraClearFlags.SolidColor;
            host.backgroundColor=new Color(.07f,.09f,.11f);
            new GameObject("导演工作台").AddComponent<DirectorWorkbench>();
            const string sceneFile="Assets/DirectorClient.unity";
            EditorSceneManager.SaveScene(scene,sceneFile);
            PlayerSettings.companyName="CinematicDirector";
            PlayerSettings.productName="导演工作台";
            PlayerSettings.defaultScreenWidth=1400; PlayerSettings.defaultScreenHeight=870;
            PlayerSettings.fullScreenMode=FullScreenMode.Windowed;
            PlayerSettings.resizableWindow=true;
            PlayerSettings.runInBackground=true;
            var file = Environment.GetEnvironmentVariable("DIRECTOR_CLIENT_OUTPUT");
            Directory.CreateDirectory(Path.GetDirectoryName(file));
            var result=BuildPipeline.BuildPlayer(new BuildPlayerOptions {
                scenes=new[]{sceneFile},locationPathName=file,target=BuildTarget.StandaloneWindows64
            });
            if(result.summary.result!=BuildResult.Succeeded) throw new InvalidOperationException(result.summary.result.ToString());
        }
    }
}
