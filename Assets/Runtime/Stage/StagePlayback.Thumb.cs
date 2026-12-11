using System;
using System.Collections.Generic;
using System.IO;
using UnityEngine;

public sealed partial class StagePlayback
{
    readonly Dictionary<string, Texture2D> motionPictures = new Dictionary<string, Texture2D>();

    public Texture2D MotionPicture(CastActor actor, string key)
    {
        if (string.IsNullOrEmpty(key)) return null;
        bool shared = FightLibrary.Find(key) != null || MotionBvhMedia.IsReference(key);
        string cacheId = shared ? key : (actor?.asset ?? "") + "|" + key;
        if (motionPictures.TryGetValue(cacheId, out var cached)) return cached;
        Texture2D made = null;
        bool tried = false;
        try
        {
            var move = FightLibrary.Find(key);
            if (move != null)
            {
                tried = true;
                float at = move.contact > .01f ? move.contact : move.duration * .5f;
                made = MotionThumb.FromBvh(FightLibrary.Clip(key), at, move.limb);
            }
            else if (MotionBvhMedia.IsReference(key))
            {
                tried = true;
                var clip = OpenMotion(key);
                made = MotionThumb.FromBvh(clip, clip.Duration * .5f, null);
            }
            else if (actor != null && actors.TryGetValue(actor.id, out var view))
            {
                tried = true;
                made = view.Picture(key);
            }
        }
        catch (Exception) { made = null; tried = true; }
        if (tried) motionPictures[cacheId] = made;
        return made;
    }

    BvhClip OpenMotion(string key)
    {
        if (MotionBvhMedia.IsLoaded(key)) return MotionBvhMedia.Get(key);
        var installed = LocomotionLibrary.Installed?.motions;
        if (installed != null)
        {
            var entry = Array.Find(installed, item => item.asset == key);
            if (entry != null)
            {
                string path = Path.Combine(LocomotionLibrary.Folder, entry.file);
                if (File.Exists(path)) return BvhClip.Parse(File.ReadAllText(path));
            }
        }
        return MotionBvhMedia.Get(key);
    }

    void ReleaseMotionPictures()
    {
        foreach (var tex in motionPictures.Values) if (tex != null) Destroy(tex);
        motionPictures.Clear();
    }

    sealed partial class ActorView
    {
        internal Texture2D Picture(string key)
        {
            var clip = asset?.FindClip(key);
            if (clip == null || sourceModel == null) return null;
            var transforms = sourceModel.GetComponentsInChildren<Transform>(true);
            var skins = sourceModel.GetComponentsInChildren<SkinnedMeshRenderer>(true);
            var local = new (Vector3 p, Quaternion r, Vector3 s)[transforms.Length];
            for (int i = 0; i < transforms.Length; i++)
                local[i] = (transforms[i].localPosition, transforms[i].localRotation, transforms[i].localScale);
            var shapes = new float[skins.Length][];
            for (int i = 0; i < skins.Length; i++)
            {
                var mesh = skins[i].sharedMesh;
                int count = mesh != null ? mesh.blendShapeCount : 0;
                shapes[i] = new float[count];
                for (int s = 0; s < count; s++) shapes[i][s] = skins[i].GetBlendShapeWeight(s);
            }
            try
            {
                float at = clip.length > .05f ? Mathf.Min(clip.length * .4f, clip.length - .001f) : 0f;
                clip.SampleAnimation(sourceModel, at);
                return MotionThumb.FromRig(poseRig);
            }
            finally
            {
                for (int i = 0; i < transforms.Length; i++)
                {
                    transforms[i].localPosition = local[i].p;
                    transforms[i].localRotation = local[i].r;
                    transforms[i].localScale = local[i].s;
                }
                for (int i = 0; i < skins.Length; i++)
                    for (int s = 0; s < shapes[i].Length; s++) skins[i].SetBlendShapeWeight(s, shapes[i][s]);
            }
        }
    }
}
