using System;
using UnityEngine;
using UnityEngine.Playables;

namespace CinematicDirector
{
    public sealed partial class CastPerformer
    {
        struct ShoeBinding
        {
            public Transform bone;
            public Vector3 boneLocal;
            public float weight;
        }

        sealed class Shoe
        {
            public ShoeBinding[][] points;
            public int heel, ball;

            public Vector3 Position(int index)
            {
                Vector3 position = Vector3.zero;
                foreach (var term in points[index])
                    position += term.weight * term.bone.TransformPoint(term.boneLocal);
                return position;
            }
        }

        Shoe leftShoe, rightShoe;
        CastSoleTrack[] slotContacts;
        float soleScale;
        public bool HasFootingProfile { get; private set; }

        void BindFootSupport(CastRig rig, Transform model)
        {
            if (!rig.skeleton || rig.skeleton.soles == null) return;
            var profile = Array.Find(rig.skeleton.soles, item => item && item.prefab == rig.prefab);
            if (!profile || profile.clips == null || profile.measuredScale <= 0) return;
            leftShoe = BindShoe(profile.left, model);
            rightShoe = BindShoe(profile.right, model);
            if (leftShoe == null || rightShoe == null) return;

            soleScale = rig.scale / profile.measuredScale;
            slotContacts = new CastSoleTrack[players.Count];
            for (int i = 0; i < players.Count; i++)
            {
                var clip = players[i].GetAnimationClip();
                var track = Array.Find(profile.clips, t => t != null && t.clip == clip);
                if (track?.left == null || track.left.Length == 0 || track.right == null || track.right.Length == 0) continue;
                slotContacts[i] = track;
                HasFootingProfile = true;
            }
        }

        static Shoe BindShoe(CastSoleShape shape, Transform model)
        {
            if (shape.points == null || (uint)shape.heelIndex >= shape.points.Length ||
                (uint)shape.ballIndex >= shape.points.Length) return null;
            var shoe = new Shoe { points = new ShoeBinding[shape.points.Length][], heel = shape.heelIndex, ball = shape.ballIndex };
            for (int i = 0; i < shape.points.Length; i++)
            {
                var terms = shape.points[i].influences;
                if (terms == null || terms.Length == 0) return null;
                var bindings = new ShoeBinding[terms.Length];
                for (int k = 0; k < terms.Length; k++)
                {
                    var term = terms[k];
                    var bone = model.Find(term.bonePath);
                    if (!bone) return null;
                    bindings[k] = new ShoeBinding { bone = bone, boneLocal = term.boneLocal, weight = term.weight };
                }
                shoe.points[i] = bindings;
            }
            return shoe;
        }

        Shoe ShoeFor(CastLimb limb) => limb == CastLimb.LeftFoot ? leftShoe : limb == CastLimb.RightFoot ? rightShoe : null;
        public int FootSurfacePointCount(CastLimb limb) => ShoeFor(limb)?.points.Length ?? 0;
        public Vector3 FootSurfacePoint(CastLimb limb, int index) => ShoeFor(limb).Position(index);

        /// <summary>按全身混合器当前片段、权重、相位读取这只脚。未标注的全身动作不会新增承重。</summary>
        public bool TryFootSupport(CastLimb limb, out CastFootSupport sample)
        {
            sample = default;
            var shoe = ShoeFor(limb);
            if (!HasFootingProfile || shoe == null) return false;
            ReadFootWeights(limb, ref sample);
            if (sample.trackedWeight <= 0f) return false;
            sample.heel = shoe.Position(shoe.heel);
            sample.ball = shoe.Position(shoe.ball);
            return true;
        }

        internal float SupportPhase(CastLimb limb)
        {
            var sample = new CastFootSupport();
            ReadFootWeights(limb, ref sample);
            return Mathf.Max(sample.heelWeight, sample.ballWeight);
        }

        void ReadFootWeights(CastLimb limb, ref CastFootSupport sample)
        {
            float knownWeight = 0f;
            for (int i = 0; i < slotContacts.Length; i++)
            {
                float weight = mixer.GetInputWeight(i);
                var track = slotContacts[i];
                if (weight <= 0f || track == null) continue;
                var frames = limb == CastLimb.LeftFoot ? track.left : track.right;
                float at = Mathf.Repeat((float)(players[i].GetTime() / lengths[i]), 1f) * frames.Length;
                int a = (int)at % frames.Length;
                var from = frames[a];
                var to = frames[(a + 1) % frames.Length];
                float t = at - Mathf.Floor(at);
                sample.heelWeight += weight * Mathf.Lerp(from.heel, to.heel, t);
                sample.ballWeight += weight * Mathf.Lerp(from.ball, to.ball, t);
                sample.swingClearanceMeters += weight * Mathf.Lerp(from.clearanceMeters, to.clearanceMeters, t);
                knownWeight += weight;
            }
            sample.trackedWeight = knownWeight;
            if (knownWeight > 0f) sample.swingClearanceMeters *= soleScale * Root.lossyScale.y / knownWeight;
        }
    }
}
