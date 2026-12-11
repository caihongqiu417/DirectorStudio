using System;
using System.IO;
using System.Linq;
using CinematicDirector;
using UnityEngine;
using UnityEngine.Rendering;

/* 只进入专项测试包。在电影相机已经求值的第一次真正渲染读取蒙皮顶点。 */
public static class FoxFilmSkinProbe
{
    [Serializable] class Input { public string output; }
    [Serializable] class Skin { public string[] bones; public Vector3[] verticesMeters; }
    static string destination;

    [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.AfterSceneLoad)]
    static void Register()
    {
        string[] args = Environment.GetCommandLineArgs();
        int job = Array.IndexOf(args, "-film-job");
        if (job < 0) return;
        var input = JsonUtility.FromJson<Input>(File.ReadAllText(args[job + 1]));
        destination = Path.Combine(input.output, "skin.json");
        RenderPipelineManager.beginCameraRendering += Sample;
    }

    static void Sample(ScriptableRenderContext context, Camera camera)
    {
        if (!camera.GetComponent<DirectorFilmWorker>()) return;
        var work = UnityEngine.Object.FindFirstObjectByType<DirectorWorkbench>();
        var actor = work.Cast.Performers.Single();
        if (actor.Actor.appearance != "khronos-fox-v1") return;
        RenderPipelineManager.beginCameraRendering -= Sample;
        var part = actor.Root.GetComponentsInChildren<SkinnedMeshRenderer>().Single();
        var mesh = new Mesh();
        part.BakeMesh(mesh, false);
        var local = mesh.vertices;
        for (int i = 0; i < local.Length; ++i)
            local[i] = actor.Root.InverseTransformPoint(part.transform.TransformPoint(local[i]));
        var sample = new Skin { bones = part.bones.Select(b => b.name).ToArray(), verticesMeters = local };
        File.WriteAllText(destination, JsonUtility.ToJson(sample));
        UnityEngine.Object.Destroy(mesh);
    }
}
