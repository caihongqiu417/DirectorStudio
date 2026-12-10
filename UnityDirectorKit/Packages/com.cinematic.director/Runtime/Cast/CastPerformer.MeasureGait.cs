using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Animations;
using UnityEngine.Playables;

namespace CinematicDirector
{
    public sealed partial class CastPerformer
    {
        // 只在导演点击测量时采样。使用无渲染器、碰撞体和脚本的骨架副本，保留原演员的表演姿势。
        internal bool TryMeasureGait(CastRig rig, CastMotion motion, out float leftMeters, out float rightMeters)
        {
            leftMeters = rightMeters = 0f;
            var left = chains[(int)CastLimb.LeftFoot];
            var right = chains[(int)CastLimb.RightFoot];
            if (!rig.clips.TryGetValue(motion, out var clip) || !clip || clip.length <= 0f ||
                !left.contactSpace || !right.contactSpace) return false;

            var model = Root.GetChild(0);
            var sourceAnimator = model.GetComponentInChildren<Animator>();
            var holder = new GameObject("步幅测量") { hideFlags = HideFlags.HideAndDontSave };
            holder.transform.localScale = Root.lossyScale;
            var measurement = PlayableGraph.Create("测量基础步态");
            try
            {
                Transform copy = CopyRigPose(rig.prefab.transform, holder.transform);
                copy.localPosition += Vector3.up * rig.groundOffsetMeters;
                copy.localScale *= rig.scale;
                copy.localRotation *= Quaternion.Euler(0f, rig.yaw, 0f);
                var leftShoe = CopyOfBone(left.contactSpace, model, copy);
                var rightShoe = CopyOfBone(right.contactSpace, model, copy);
                var animatorNode = CopyOfBone(sourceAnimator.transform, model, copy);
                if (!leftShoe || !rightShoe || !animatorNode) return false;

                var animator = animatorNode.gameObject.AddComponent<Animator>();
                animator.avatar = sourceAnimator.avatar;
                animator.applyRootMotion = false;
                animator.fireEvents = false;
                animator.cullingMode = AnimatorCullingMode.AlwaysAnimate;
                measurement.SetTimeUpdateMode(DirectorUpdateMode.Manual);
                var player = AnimationClipPlayable.Create(measurement, clip);
                player.SetApplyFootIK(false);
                player.SetSpeed(0);
                AnimationPlayableOutput.Create(measurement, "鞋底", animator).SetSourcePlayable(player);
                measurement.Play();

                // 与已发行步态实验使用相同的 240 个相位区间，仅插值原片的动画曲线。
                const int intervals = 240;
                var leftPath = new Vector3[intervals + 1];
                var rightPath = new Vector3[intervals + 1];
                for (int i = 0; i <= intervals; i++)
                {
                    player.SetTime(clip.length * (double)i / intervals);
                    measurement.Evaluate(0);
                    leftPath[i] = leftShoe.TransformPoint(left.localPoint);
                    rightPath[i] = rightShoe.TransformPoint(right.localPoint);
                }
                leftMeters = BackwardTravel(leftPath);
                rightMeters = BackwardTravel(rightPath);
                return leftMeters > 0f || rightMeters > 0f;
            }
            finally
            {
                measurement.Destroy();
                UnityEngine.Object.Destroy(holder);
            }
        }

        static Transform CopyRigPose(Transform source, Transform parent)
        {
            var copy = new GameObject(source.name).transform;
            copy.SetParent(parent, false);
            copy.localPosition = source.localPosition;
            copy.localRotation = source.localRotation;
            copy.localScale = source.localScale;
            for (int i = 0; i < source.childCount; i++) CopyRigPose(source.GetChild(i), copy);
            return copy;
        }

        static Transform CopyOfBone(Transform bone, Transform sourceRoot, Transform copyRoot)
        {
            if (bone == sourceRoot) return copyRoot;
            if (!bone) return null;
            var parent = CopyOfBone(bone.parent, sourceRoot, copyRoot);
            int index = bone.GetSiblingIndex();
            if (!parent || index >= parent.childCount) return null;
            var child = parent.GetChild(index);
            return child.name == bone.name ? child : null;
        }

        static float BackwardTravel(Vector3[] path)
        {
            int steps = path.Length - 1;
            var heights = new float[steps];
            for (int i = 0; i < steps; i++) heights[i] = (path[i].y + path[i + 1].y) * .5f;
            Array.Sort(heights);
            // 取鞋底最低 35% 内的后摆区间。左右脚独立估算，导演可以试用各自的结果。
            float rank = (steps - 1) * .35f;
            float limit = Mathf.Lerp(heights[(int)rank], heights[Mathf.CeilToInt(rank)], rank % 1f);
            var distances = new List<float>();
            for (int i = 0; i < steps; i++)
            {
                float backward = (path[i].z - path[i + 1].z) * steps;
                if (backward > 0f && (path[i].y + path[i + 1].y) * .5f <= limit) distances.Add(backward);
            }
            if (distances.Count < 2) return 0f;
            distances.Sort();
            return .5f * (distances[(distances.Count - 1) / 2] + distances[distances.Count / 2]);
        }
    }
}
