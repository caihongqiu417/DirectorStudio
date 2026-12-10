using System;
using System.Collections.Generic;
using UnityEngine;

namespace CinematicDirector
{
    public sealed partial class CastPerformer
    {
        sealed class ContactChain
        {
            public Transform upper, middle, end, contactSpace;
            public Vector3 localPoint;
            public Quaternion authoredUpper, authoredMiddle;
            public bool solved;

            public void Restore()
            {
                if (!solved) return;
                upper.localRotation = authoredUpper;
                middle.localRotation = authoredMiddle;
                solved = false;
            }
        }

        readonly Transform[] contactBones = new Transform[(int)HumanBodyBones.LastBone];
        readonly ContactChain[] chains = new ContactChain[4];

        void BindContactSkeleton(Transform model, Animator animator, CastSkeleton skeleton)
        {
            if (animator.isHuman)
                for (int i = 0; i < contactBones.Length; i++)
                    contactBones[i] = animator.GetBoneTransform((HumanBodyBones)i);

            if (skeleton && skeleton.bones.Length > 0)
            {
                // 重名骨骼必须给预制体相对路径，避免同名道具骨骼抢走手臂。
                var names = new Dictionary<string, Transform>(StringComparer.Ordinal);
                foreach (var node in model.GetComponentsInChildren<Transform>(true))
                    names[node.name] = names.ContainsKey(node.name) ? null : node;
                foreach (var binding in skeleton.bones)
                {
                    if (string.IsNullOrEmpty(binding.path) || (uint)binding.bone >= contactBones.Length) continue;
                    Transform node;
                    if (binding.path.IndexOf('/') >= 0) node = model.Find(binding.path);
                    else names.TryGetValue(binding.path, out node);
                    if (node) contactBones[(int)binding.bone] = node;
                }
            }

            BindChain(CastLimb.LeftHand, HumanBodyBones.LeftUpperArm, HumanBodyBones.LeftLowerArm, HumanBodyBones.LeftHand, HumanBodyBones.LeftMiddleProximal, .6f);
            BindChain(CastLimb.RightHand, HumanBodyBones.RightUpperArm, HumanBodyBones.RightLowerArm, HumanBodyBones.RightHand, HumanBodyBones.RightMiddleProximal, .6f);
            BindChain(CastLimb.LeftFoot, HumanBodyBones.LeftUpperLeg, HumanBodyBones.LeftLowerLeg, HumanBodyBones.LeftFoot, HumanBodyBones.LeftToes, 1f);
            BindChain(CastLimb.RightFoot, HumanBodyBones.RightUpperLeg, HumanBodyBones.RightLowerLeg, HumanBodyBones.RightFoot, HumanBodyBones.RightToes, 1f);
            if (skeleton)
                foreach (var anchor in skeleton.anchors)
                {
                    if ((uint)anchor.limb >= chains.Length) continue;
                    var chain = chains[(int)anchor.limb];
                    if (chain.end && !string.IsNullOrEmpty(anchor.childPath)) chain.contactSpace = chain.end.Find(anchor.childPath);
                    chain.localPoint = anchor.localPoint;
                }
        }

        void BindChain(CastLimb limb, HumanBodyBones upper, HumanBodyBones middle, HumanBodyBones end, HumanBodyBones marker, float fraction)
        {
            var chain = new ContactChain { upper = contactBones[(int)upper], middle = contactBones[(int)middle], end = contactBones[(int)end] };
            chain.contactSpace = chain.end;
            // 未标定的 Humanoid 用掌骨内的点或趾根估算；缺少选配指趾时显示腕踝原点。
            if (chain.end && contactBones[(int)marker])
                chain.localPoint = chain.end.InverseTransformPoint(contactBones[(int)marker].position) * fraction;
            chains[(int)limb] = chain;
        }

        /// <summary>返回当前演员的 Avatar 骨骼，或美术在 Generic 骨架里指定的对应骨骼。</summary>
        public bool TryBone(HumanBodyBones bone, out Transform result)
        {
            result = (uint)bone < contactBones.Length ? contactBones[(int)bone] : null;
            return result != null;
        }

        public bool TryContactPoint(CastLimb limb, out Vector3 worldPoint)
        {
            var chain = (uint)limb < chains.Length ? chains[(int)limb] : null;
            if (chain != null && chain.contactSpace)
            {
                worldPoint = chain.contactSpace.TransformPoint(chain.localPoint);
                return true;
            }
            worldPoint = default;
            return false;
        }

        void RestoreContactPose()
        {
            foreach (var chain in chains) chain.Restore();
            RestoreFootingPose();
        }

        internal bool TryContactSegments(CastLimb limb,out Vector3 upper,out Vector3 joint,out Vector3 end)
        {
            var chain=(uint)limb<chains.Length ? chains[(int)limb] : null;
            upper=joint=end=default;
            if (chain==null || !chain.upper || !chain.middle || !TryContactPoint(limb,out end)) return false;
            upper=chain.upper.position;
            joint=chain.middle.position;
            return true;
        }

        /// <summary>在本帧表演上旋转肩肘或髋膝，再测掌垫或前鞋底到世界目标的剩余距离。</summary>
        /// <returns>骨链完整可计算时为 true。够不到的目标仍返回实际间隙（米），缺骨则为正无穷。</returns>
        public bool SolveContact(CastLimb limb, Vector3 worldPoint, float weight, out float gapMeters)
        {
            var chain = (uint)limb < chains.Length ? chains[(int)limb] : null;
            gapMeters = float.PositiveInfinity;
            if (chain == null || !chain.upper || !chain.middle || !chain.contactSpace ||
                !chain.middle.IsChildOf(chain.upper) || !chain.end.IsChildOf(chain.middle)) return false;

            chain.Restore();
            var start = chain.upper.position;
            var elbow = chain.middle.position;
            var tip = chain.contactSpace.TransformPoint(chain.localPoint);
            float upperLength = Vector3.Distance(start, elbow);
            float lowerLength = Vector3.Distance(elbow, tip);
            if (upperLength < .00001f || lowerLength < .00001f) return false;

            gapMeters = Vector3.Distance(tip, worldPoint);
            weight = Mathf.Clamp01(weight);
            if (weight == 0f || gapMeters < .000001f) return true;

            var delta = worldPoint - start;
            var oldAxis = (tip - start).normalized;
            Vector3 axis = delta.sqrMagnitude > 1e-10f ? delta.normalized : oldAxis;
            if (axis.sqrMagnitude < .5f) axis = (elbow - start).normalized;

            // 将原动作的肘膝平面一起转向目标。骨链完全伸直时用演员左右或朝向确定弯曲一侧。
            var pole = Quaternion.FromToRotation(oldAxis, axis) * Vector3.ProjectOnPlane(elbow - start, oldAxis);
            if (pole.sqrMagnitude < 1e-8f)
            {
                Vector3 hint = limb == CastLimb.LeftHand ? -Root.right : limb == CastLimb.RightHand ? Root.right : Root.forward;
                pole = Vector3.ProjectOnPlane(hint, axis);
                if (pole.sqrMagnitude < 1e-8f) pole = Vector3.ProjectOnPlane(Root.up, axis);
                if (pole.sqrMagnitude < 1e-8f) pole = Vector3.ProjectOnPlane(Root.right, axis);
            }

            // 余弦定理给出肘膝沿目标方向的投影。超出两段骨长时只伸到极限，绝不拉长骨骼。
            float reach = Mathf.Clamp(delta.magnitude, Mathf.Max(.000001f, Mathf.Abs(upperLength - lowerLength)), upperLength + lowerLength);
            float along = (upperLength * upperLength - lowerLength * lowerLength + reach * reach) / (2f * reach);
            var joint = start + axis * along + pole.normalized * Mathf.Sqrt(Mathf.Max(0f, upperLength * upperLength - along * along));
            var goal = start + axis * reach;
            chain.authoredUpper = chain.upper.localRotation;
            chain.authoredMiddle = chain.middle.localRotation;
            chain.solved = true;
            chain.upper.rotation = Quaternion.FromToRotation(elbow - start, joint - start) * chain.upper.rotation;
            chain.middle.rotation = Quaternion.FromToRotation(chain.contactSpace.TransformPoint(chain.localPoint) - chain.middle.position, goal - chain.middle.position) * chain.middle.rotation;

            var solvedMiddle = chain.middle.localRotation;
            chain.upper.localRotation = Quaternion.Slerp(chain.authoredUpper, chain.upper.localRotation, weight);
            chain.middle.localRotation = Quaternion.Slerp(chain.authoredMiddle, solvedMiddle, weight);
            gapMeters = Vector3.Distance(chain.contactSpace.TransformPoint(chain.localPoint), worldPoint);
            return true;
        }
    }
}
