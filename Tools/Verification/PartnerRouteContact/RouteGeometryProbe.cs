using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using UnityEngine;

public sealed partial class StagePlayback
{
    internal Transform RouteProbeActor(string id) => actors[id].root.transform;

    internal Vector3 RouteProbePalm(string id)
    {
        actors[id].Surface("RightHand").Read(out var point, out _, out _, true);
        return point;
    }
}

/* 私有验收 Player 用正常 Seek 求出演员姿势，再从同一批可见网格烘焙胸衣、肩带和腰胯。 */
public class RouteGeometryProbe : MonoBehaviour
{
    class Part
    {
        public SkinnedMeshRenderer renderer;
        public int[] vertices, faces;
        public Mesh baked = new Mesh();
    }

    static bool FollowsTorso(Transform bone, HashSet<Transform> torso, HashSet<Transform> limbs)
    {
        for (var parent = bone; parent != null; parent = parent.parent)
        {
            if (limbs.Contains(parent)) return false;
            if (torso.Contains(parent)) return true;
        }
        return false;
    }

    static List<Part> Collect(DirectorApp app, string actor)
    {
        var rig = app.Stage.PoseRigForActor(actor);
        HashSet<Transform> Bones(params string[] names) =>
            new HashSet<Transform>(names.Select(rig.Bone).Where(b => b != null));

        var torso = Bones("Pelvis", "Spine", "Chest", "LeftShoulder", "RightShoulder");
        var limbs = Bones("LeftUpperArm", "RightUpperArm", "LeftThigh", "RightThigh", "Neck", "Head");
        var parts = new List<Part>();

        foreach (var skin in app.Stage.RouteProbeActor(actor).GetComponentsInChildren<SkinnedMeshRenderer>())
        {
            if (!skin.enabled || !skin.gameObject.activeInHierarchy) continue;
            var mesh = skin.sharedMesh;
            var weights = mesh.boneWeights;
            var bodyBones = skin.bones.Select(b => FollowsTorso(b, torso, limbs)).ToArray();
            if (weights.Length != mesh.vertexCount || !bodyBones.Any(value => value)) continue;

            float Body(int bone, float weight) => bodyBones[bone] ? weight : 0;
            var include = weights.Select(w => Body(w.boneIndex0, w.weight0) + Body(w.boneIndex1, w.weight1) +
                Body(w.boneIndex2, w.weight2) + Body(w.boneIndex3, w.weight3) >= .5f).ToArray();

            var remap = new Dictionary<int, int>();
            var faces = new List<int>();
            var original = mesh.triangles;
            for (int i = 0; i < original.Length; i += 3)
            {
                if (!include[original[i]] || !include[original[i + 1]] || !include[original[i + 2]]) continue;
                for (int j = i; j < i + 3; j++)
                {
                    int vertex = original[j];
                    if (!remap.ContainsKey(vertex)) remap.Add(vertex, remap.Count);
                    faces.Add(remap[vertex]);
                }
            }
            if (faces.Count > 0)
                parts.Add(new Part { renderer = skin, vertices = remap.Keys.OrderBy(k => remap[k]).ToArray(), faces = faces.ToArray() });
        }
        return parts;
    }

    static void Write(BinaryWriter writer, Vector3 point)
    {
        writer.Write(point.x);
        writer.Write(point.y);
        writer.Write(point.z);
    }

    IEnumerator Start()
    {
        yield return null;
        try
        {
            var app = GetComponent<DirectorApp>();
            var actors = app.Project.actors.Select(a => a.id).ToArray();
            var parts = actors.Select(actor => Collect(app, actor)).ToArray();
            using (var writer = new BinaryWriter(File.Create(Environment.GetEnvironmentVariable("ROUTE_GEOMETRY"))))
            {
                foreach (var actor in parts)
                {
                    writer.Write(actor.Sum(p => p.vertices.Length));
                    writer.Write(actor.Sum(p => p.faces.Length));
                    int offset = 0;
                    foreach (var p in actor)
                    {
                        foreach (int index in p.faces) writer.Write(offset + index);
                        offset += p.vertices.Length;
                    }
                }

                writer.Write(app.Project.duration);
                for (int frame = 0; frame < app.Project.duration; ++frame)
                {
                    app.Seek(frame);
                    for (int i = 0; i < actors.Length; ++i)
                    {
                        var rig = app.Stage.PoseRigForActor(actors[i]);
                        var arm = rig.arms["Right"];
                        foreach (var joint in new[] { rig.Bone("Chest"), arm.shoulder, arm.elbow, arm.hand })
                            Write(writer, joint.position);
                        Write(writer, app.Stage.RouteProbePalm(actors[i]));

                        foreach (var p in parts[i])
                        {
                            p.renderer.BakeMesh(p.baked);
                            var positions = p.baked.vertices;
                            foreach (int vertex in p.vertices)
                                Write(writer, p.renderer.transform.TransformPoint(positions[vertex]));
                        }
                    }
                }
            }
            Application.Quit(0);
        }
        catch (Exception ex)
        {
            Debug.LogException(ex);
            Application.Quit(1);
        }
    }
}
