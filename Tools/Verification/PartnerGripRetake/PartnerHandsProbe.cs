using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using UnityEngine;

public sealed partial class StagePlayback
{
    internal static Vector3 QaReadPalm(PalmSurface surface)
    {
#if QA_RENDER_SKIN_WEIGHTS
        surface.Read(out var point,out _,out _,true);
#else
        surface.Read(out var point,out _,out _);
#endif
        return point;
    }

    internal PalmSurface QaPalmPatch(string actor)
    {
        var view=actors[actor];
        var wrist=view.poseRig.Bone("RightHand");
        return new PalmSurface(wrist,view.poseRig.arms["Right"],view.root.transform,false);
    }

    internal Vector3 QaExistingPalmPoint(string actor)
    {
        if (!actors[actor].palmSurfaces.TryGetValue("RightHand", out var surface))
            return new Vector3(float.NaN, float.NaN, float.NaN);
        return QaReadPalm(surface);
    }
}

// 私有验收 Player 在正常 Seek 求出两位演员的姿势后，导出实际皮肤与手套的右手区域。
public class PartnerHandsProbe : MonoBehaviour
{
    class Patch
    {
        public SkinnedMeshRenderer renderer;
        public string material;
        public int[] vertices, faces, roles;
        public Mesh baked = new Mesh();
        public PalmSurface reference;
        public Vector3 bary;
    }

    static List<Patch> HandMesh(DirectorApp app, string actor, string side, bool allMaterials)
    {
        var parts = new List<Patch>();
        var regions = app.Stage.GripQaRoles(actor, side);
        int Region(Transform bone)
        {
            while (bone != null)
            {
                if (regions.TryGetValue(bone, out int role)) return role;
                if (!allMaterials) break;
                bone=bone.parent;
            }
            return -1;
        }
        foreach (var renderer in app.Stage.GripQaActor(actor).GetComponentsInChildren<SkinnedMeshRenderer>())
        {
            if (!renderer.enabled) continue;
            var mesh = renderer.sharedMesh;
            var materials = renderer.sharedMaterials;
            for (int sub = 0; sub < mesh.subMeshCount; ++sub)
            {
                string name = materials[sub].name.ToLowerInvariant();
                if (!allMaterials && !name.Contains("skin") && !name.Contains("glove")) continue;
                var bones = renderer.bones.Select(Region).ToArray();
                if (!bones.Any(role => role >= 0)) continue;
                var weights = mesh.boneWeights;
                int[] roles = new int[weights.Length];
                float[] scores = new float[16];
                for (int i = 0; i < weights.Length; ++i)
                {
                    Array.Clear(scores, 0, scores.Length);
                    float handWeight = 0;
                    void Add(int index, float w)
                    {
                        if (w <= 0 || bones[index] < 0) return;
                        handWeight += w;
                        scores[bones[index]] += w;
                    }
                    var w = weights[i];
                    Add(w.boneIndex0, w.weight0);
                    Add(w.boneIndex1, w.weight1);
                    Add(w.boneIndex2, w.weight2);
                    Add(w.boneIndex3, w.weight3);
                    roles[i] = handWeight >= .5f ? Array.IndexOf(scores, scores.Max()) : -1;
                }

                var source = mesh.GetTriangles(sub);
                var indices = new Dictionary<int,int>();
                var verts = new List<int>();
                var faces = new List<int>();
                for (int i = 0; i < source.Length; i += 3)
                {
                    if (roles[source[i]] < 0 || roles[source[i+1]] < 0 || roles[source[i+2]] < 0) continue;
                    for (int j = i; j < i+3; ++j)
                    {
                        int vertex = source[j];
                        if (!indices.TryGetValue(vertex, out int local))
                        {
                            local = verts.Count;
                            verts.Add(vertex);
                            indices.Add(vertex, local);
                        }
                        faces.Add(local);
                    }
                }
                if (faces.Count == 0) continue;
                var patch = new Patch {renderer = renderer, material = materials[sub].name, vertices = verts.ToArray(),
                    faces = faces.ToArray(), roles = verts.Select(i => roles[i]).ToArray()};
                parts.Add(patch);
            }
        }
        if (parts.Count == 0) throw new InvalidDataException("没有找到手部蒙皮：" + actor + " / " + side);
        if (!allMaterials) parts.Add(PalmPatch(app.Stage.QaPalmPatch(actor)));
        return parts;
    }

    static T Field<T>(object value, string name) => (T)value.GetType().GetField(name,
        System.Reflection.BindingFlags.Instance | System.Reflection.BindingFlags.NonPublic |
        System.Reflection.BindingFlags.Public).GetValue(value);

    static Patch PalmPatch(PalmSurface reference)
    {
        var skin = Field<SkinnedMeshRenderer>(reference,"skin");
        if (!reference.Calibrated) throw new InvalidDataException("该演员没有校准到实际网格的掌垫。");
        var mesh=skin.sharedMesh;
        var vertices=mesh.vertices;
        var weights=mesh.boneWeights;
        object[] selected={Field<object>(reference,"a"),Field<object>(reference,"b"),Field<object>(reference,"c")};
        var points=selected.Select(v=>Field<Vector3>(v,"point")).ToArray();
        var influences=selected.Select(v=>Field<BoneWeight>(v,"weights")).ToArray();
        bool Match(int index,int corner) => vertices[index].Equals(points[corner]) && weights[index].Equals(influences[corner]);
        int sub=Array.FindIndex(skin.sharedMaterials,m=>m.name==reference.Material);
        var triangles=mesh.GetTriangles(sub);
        int seed=-1;
        for (int i=0;i<triangles.Length;i+=3)
            if (Match(triangles[i],0) && Match(triangles[i+1],1) && Match(triangles[i+2],2)) {seed=i;break;}
        if (seed<0) throw new InvalidDataException("无法找回校准时的原始掌垫三角面。");

        var patch=new Patch{renderer=skin,material=reference.Material,reference=reference,bary=Field<Vector3>(reference,"bary")};
        skin.BakeMesh(patch.baked,false);
        var world=skin.localToWorldMatrix;
        var baked=patch.baked.vertices.Select(v=>world.MultiplyPoint3x4(v)).ToArray();
        Vector3 Vertex(int i) => baked[triangles[i]];
        Vector3 Direction(int i) => Vector3.Cross(Vertex(i+1)-Vertex(i),Vertex(i+2)-Vertex(i)).normalized;
        var center=Vertex(seed)*patch.bary.x+Vertex(seed+1)*patch.bary.y+Vertex(seed+2)*patch.bary.z;
        var normal=Direction(seed);
        // 从校准面本身向周围取 12 mm 的同侧网格。腕部影响跨过筛选权重边界时，原校准面仍完整保留。
        var faces=new List<int>{triangles[seed],triangles[seed+1],triangles[seed+2]};
        for (int i=0;i<triangles.Length;i+=3)
        {
            if(i==seed)continue;
            var midpoint=(Vertex(i)+Vertex(i+1)+Vertex(i+2))/3;
            if((midpoint-center).sqrMagnitude>.012f*.012f || Vector3.Dot(Direction(i),normal)<=.30f)continue;
            faces.Add(triangles[i]);faces.Add(triangles[i+1]);faces.Add(triangles[i+2]);
        }
        patch.vertices=faces.Distinct().ToArray();
        var local=patch.vertices.Select((source,index)=>(source,index)).ToDictionary(entry=>entry.source,entry=>entry.index);
        patch.faces=faces.Select(index=>local[index]).ToArray();
        patch.roles=new int[patch.vertices.Length];
        return patch;
    }

    static void Topology(BinaryWriter output, List<Patch> patches)
    {
        output.Write(patches.Count);
        foreach (var part in patches)
        {
            output.Write(part.material);
            output.Write(part.vertices.Length);
            output.Write(part.faces.Length);
            foreach (int role in part.roles) output.Write((byte)role);
            foreach (int index in part.faces) output.Write(index);
        }
    }

    static void WritePose(BinaryWriter output, List<Patch> patches)
    {
        SkinnedMeshRenderer previous = null;
        Vector3[] points = null;
        Matrix4x4 world = Matrix4x4.identity;
        foreach (var part in patches)
        {
            // 保留渲染器局部空间蒙皮，只在这一处应用一次局部到世界的缩放和旋转。
            if (part.renderer != previous)
            {
                part.renderer.BakeMesh(part.baked, false);
                points = part.baked.vertices;
                world = part.renderer.localToWorldMatrix;
                previous = part.renderer;
            }
            foreach (int vertex in part.vertices)
            {
                var p = world.MultiplyPoint3x4(points[vertex]);
                output.Write(p.x);
                output.Write(p.y);
                output.Write(p.z);
            }
        }
    }

    static void WriteJoint(BinaryWriter output, Transform joint)
    {
        var position = joint.position;
        var rotation = joint.rotation;
        output.Write(position.x);
        output.Write(position.y);
        output.Write(position.z);
        output.Write(rotation.x);
        output.Write(rotation.y);
        output.Write(rotation.z);
        output.Write(rotation.w);
    }

    // 两遍按相反顺序求同一工程，记录最终局部指形。骨骼顺序按拇指到小指，每指从根到末节。
    static Transform[][] FingerJoints(DirectorApp app)
    {
        var hands = app.Project.actors.Select(actor => app.Stage.GripQaRoles(actor.id, "Right")
            .Where(entry => entry.Value > 0).OrderBy(entry => entry.Value).Select(entry => entry.Key).ToArray()).ToArray();
        if (hands.Any(hand => hand.Length != 15)) throw new InvalidDataException("复拍演员必须有 15 节可读指骨");
        return hands;
    }

    static void WriteFingerRotations(BinaryWriter file, Transform[][] hands)
    {
        foreach (var hand in hands)
        foreach (var joint in hand)
        {
            var q = joint.localRotation;
            file.Write(q.x); file.Write(q.y); file.Write(q.z); file.Write(q.w);
        }
    }

    IEnumerator Start()
    {
        yield return null;
        try
        {
            var app = GetComponent<DirectorApp>();
            app.Seek(0);
            var actors = app.Project.actors;
            string fingerFile = Environment.GetEnvironmentVariable("PARTNER_FINGERS");
            var fingerJoints = String.IsNullOrEmpty(fingerFile) ? null : FingerJoints(app);
            string selection = Environment.GetEnvironmentVariable("PARTNER_SAMPLE_FRAMES");
            int[] frames = String.IsNullOrEmpty(selection) ? Enumerable.Range(0,app.Project.duration).ToArray() :
                selection.Split(',').Select(Int32.Parse).ToArray();
            string otherHands = Environment.GetEnvironmentVariable("PARTNER_OTHER_HANDS");
            if (!String.IsNullOrEmpty(otherHands))
            {
                var surfaces=actors.SelectMany(actor=>new[]{"Right","Left"}.Select(side=>HandMesh(app,actor.id,side,true))).ToArray();
                string basisFile=Environment.GetEnvironmentVariable("PARTNER_LEFT_ARM_BASIS");
                var leftRig=app.Stage.PoseRigForActor(actors[0].id);
                using (var basis=String.IsNullOrEmpty(basisFile)?null:new BinaryWriter(File.Create(basisFile)))
                using (var file=new BinaryWriter(File.Create(otherHands)))
                {
                    foreach (var hand in surfaces) Topology(file,hand);
                    file.Write(frames.Length);
                    foreach (int frame in frames)
                    {
                        app.Seek(frame);
                        foreach (var hand in surfaces) WritePose(file,hand);
                        if (basis!=null)
                        {
                            var arm=leftRig.Bone("LeftUpperArm");
                            leftRig.WearAnchor("LeftUpperArm",out var anchor);
                            var axis=Quaternion.Inverse(arm.rotation)*anchor.rotation;
                            var transform=arm.localToWorldMatrix*Matrix4x4.Rotate(axis);
                            for (int row=0;row<4;row++)
                            for (int col=0;col<4;col++) basis.Write(transform[row,col]);
                        }
                    }
                }
                foreach (var surface in surfaces.SelectMany(h=>h)) Destroy(surface.baked);
                Application.Quit(0);
                yield break;
            }
            if (String.IsNullOrEmpty(Environment.GetEnvironmentVariable("PARTNER_HANDS")))
            {
                using (var rotations = new BinaryWriter(File.Create(fingerFile)))
                {
                    rotations.Write(frames.Length);
                    foreach (int frame in frames.Concat(frames.Reverse()))
                    {
                        app.Seek(frame);
                        WriteFingerRotations(rotations, fingerJoints);
                    }
                }
                Application.Quit(0);
                yield break;
            }
            var hands = actors.Select(a => HandMesh(app, a.id, "Right", false)).ToArray();
            var rigs = actors.Select(a => app.Stage.PoseRigForActor(a.id)).ToArray();
            using (var rotations = fingerJoints == null ? null : new BinaryWriter(File.Create(fingerFile)))
            using (var file = new BinaryWriter(File.Create(Environment.GetEnvironmentVariable("PARTNER_HANDS"))))
            {
                rotations?.Write(frames.Length);
                foreach (var hand in hands) Topology(file, hand);
                // 私有测量另建掌垫参照以便定位可见网格。保持正式求解器的首次取样时机。
                foreach (var hand in hands)
                {
                    var patch=hand[hand.Count-1];
                    file.Write(patch.bary.x);
                    file.Write(patch.bary.y);
                    file.Write(patch.bary.z);
                }
                file.Write(frames.Length);
                foreach (int frame in frames)
                {
                    app.Seek(frame);
                    if (rotations != null) WriteFingerRotations(rotations, fingerJoints);
                    foreach (var rig in rigs)
                    {
                        WriteJoint(file, rig.Bone("RightHand"));
                        WriteJoint(file, rig.Bone("RightForearm"));
                        WriteJoint(file, rig.Bone("RightUpperArm"));
                    }
                    foreach (var actor in actors)
                    {
                        Vector3 point=app.Stage.QaExistingPalmPoint(actor.id);
                        file.Write(point.x);
                        file.Write(point.y);
                        file.Write(point.z);
                    }
                    foreach (var hand in hands)
                    {
                        var point=StagePlayback.QaReadPalm(hand[hand.Count-1].reference);
                        file.Write(point.x);file.Write(point.y);file.Write(point.z);
                    }
                    foreach (var hand in hands) WritePose(file, hand);
                }
                if (rotations != null)
                    for (int i = frames.Length-1; i >= 0; i--)
                    {
                        app.Seek(frames[i]);
                        WriteFingerRotations(rotations, fingerJoints);
                    }
            }
            foreach (var part in hands.SelectMany(h => h)) Destroy(part.baked);
            Application.Quit(0);
        }
        catch (Exception error)
        {
            Debug.LogException(error);
            Application.Quit(1);
        }
    }
}
