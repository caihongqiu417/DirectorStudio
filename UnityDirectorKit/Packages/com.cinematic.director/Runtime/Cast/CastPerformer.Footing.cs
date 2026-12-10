using UnityEngine;

namespace CinematicDirector
{
    public sealed partial class CastPerformer
    {
        // 一条腿保存本帧的原始关节和待抵达的踝点。两脚的目标先算完，再用同一个骨盆高度解双腿。
        sealed class FootingLeg
        {
            public Transform hip, knee, ankle;
            public Quaternion hipLocal, kneeLocal, ankleLocal, ankleRotation;
            public Vector3 ankleStart, goal, pole, soleLow;
            public float thighLength, shinLength, stance, lift;
            public bool supported, fixedShoe;

            public void Capture(Transform upper, Transform middle, Transform end, Vector3 facing)
            {
                hip = upper;
                knee = middle;
                ankle = end;
                hipLocal = hip.localRotation;
                kneeLocal = knee.localRotation;
                ankleLocal = ankle.localRotation;
                ankleRotation = ankle.rotation;
                ankleStart = goal = ankle.position;
                thighLength = Vector3.Distance(hip.position, knee.position);
                shinLength = Vector3.Distance(knee.position, ankleStart);
                var axis = (ankleStart - hip.position).normalized;
                pole = Vector3.ProjectOnPlane(knee.position - hip.position, axis);
                if (pole.sqrMagnitude < 1e-8f) pole = facing;
                supported = fixedShoe = false;
                stance = lift = 0f;
            }

            public void Restore()
            {
                if (!supported) return;
                hip.localRotation = hipLocal;
                knee.localRotation = kneeLocal;
                ankle.localRotation = ankleLocal;
            }

            public float ReachablePelvisShift()
            {
                var delta = goal - hip.position;
                float reach = Reach;
                float acrossSquared = delta.x * delta.x + delta.z * delta.z;
                return delta.y + Mathf.Sqrt(Mathf.Max(0f, reach * reach - acrossSquared));
            }

            // 给要水平固定的脚留出少量屈膝空间。脚跟继续接地优先于够到过远的原踩点。
            float Reach => (thighLength + shinLength) * (fixedShoe ? .985f : 1f);

            public void KeepReachable(ICastGround ground)
            {
                if (!fixedShoe) return;
                for (int pass = 0; pass < 3; pass++)
                {
                    var delta = goal - hip.position;
                    var across = new Vector3(delta.x, 0f, delta.z);
                    float radius = Mathf.Sqrt(Mathf.Max(0f, Reach * Reach - delta.y * delta.y));
                    if (across.magnitude <= radius + .0001f) break;
                    var slide = Vector3.ClampMagnitude(across, radius) - across;
                    if (!ground.TryAt(soleLow, out var from) || !ground.TryAt(soleLow + slide, out var to)) break;
                    goal += slide + Vector3.up * (to.point.y - from.point.y);
                    soleLow += slide;
                }
            }

            public void Solve(Vector3 facing)
            {
                Vector3 delta = goal - hip.position;
                if (thighLength < .00001f || shinLength < .00001f || delta.sqrMagnitude < 1e-10f) return;
                Vector3 axis = delta.normalized;
                Vector3 bend = Vector3.ProjectOnPlane(pole, axis);
                if (bend.sqrMagnitude < 1e-8f) bend = Vector3.ProjectOnPlane(facing, axis);
                // 余弦定理求出膝点，保留原动作的弯膝方向与两段骨长。最后恢复单独求出的脚踝朝向。
                float d = Mathf.Clamp(delta.magnitude, Mathf.Abs(thighLength - shinLength) + .000001f,
                    thighLength + shinLength - .000001f);
                float along = (thighLength * thighLength + d * d - shinLength * shinLength) / (2f * d);
                float away = Mathf.Sqrt(Mathf.Max(0f, thighLength * thighLength - along * along));
                Vector3 newKnee = hip.position + axis * along + bend.normalized * away;
                hip.rotation = Quaternion.FromToRotation(knee.position - hip.position, newKnee - hip.position) * hip.rotation;
                knee.rotation = Quaternion.FromToRotation(ankle.position - knee.position, goal - knee.position) * knee.rotation;
                ankle.rotation = ankleRotation;
            }
        }

        readonly FootingLeg[] footingLegs = { new FootingLeg(), new FootingLeg() };
        Transform footingPelvis;
        Vector3 originalPelvis;
        bool appliedFooting;

        void RestoreFootingPose()
        {
            if (!appliedFooting) return;
            footingPelvis.localPosition = originalPelvis;
            foreach (var leg in footingLegs) leg.Restore();
            appliedFooting = false;
        }

        internal void AdaptFeet(ICastGround ground)
        {
            if (appliedFooting) RestoreContactPose();
            if (!Actor.adaptFeetToGround || !HasFootingProfile || Actor.absoluteHeight || ground == null ||
                !TryBone(HumanBodyBones.Hips, out footingPelvis) || !ground.TryAt(Root.position, out var floor)) return;

            // 正常站在地上时为零。作品里抬高或压低的相对高度同时加到两个目标上。
            float authoredHeight = Root.position.y - floor.point.y;
            float weightedLift = 0f, totalWeight = 0f, shortest = float.PositiveInfinity;
            bool any = false;
            for (int i = 0; i < footingLegs.Length; i++)
            {
                var limb = i == 0 ? CastLimb.LeftFoot : CastLimb.RightFoot;
                var leg = footingLegs[i];
                leg.supported = false;
                var chain = chains[(int)limb];
                if (!chain.upper || !chain.middle || !chain.end || !chain.upper.IsChildOf(footingPelvis) ||
                    !TryFootSupport(limb, out var support)) continue;
                leg.Capture(chain.upper, chain.middle, chain.end, Root.forward);
                PlanFoot(leg, limb, support, ground, authoredHeight);
                if (!leg.supported) continue;
                any = true;
                shortest = Mathf.Min(shortest, leg.thighLength + leg.shinLength);
                weightedLift += leg.lift * leg.stance;
                totalWeight += leg.stance;
            }
            if (!any) return;

            float shift = totalWeight > 0f ? weightedLift / Mathf.Max(1f, totalWeight) : 0f;
            foreach (var leg in footingLegs)
                if (leg.supported) shift = Mathf.Min(shift, leg.ReachablePelvisShift());
            // 沿用原版 ActorTerrainFeet 的可适配高度，一步超过四分之一腿长时保留可见的可达极限。
            shift = Mathf.Clamp(shift, -.25f * shortest, .25f * shortest);
            originalPelvis = footingPelvis.localPosition;
            footingPelvis.position += Vector3.up * shift;
            foreach (var leg in footingLegs)
                if (leg.supported)
                {
                    leg.KeepReachable(ground);
                    leg.Solve(Root.forward);
                }
            appliedFooting = true;
        }

        void PlanFoot(FootingLeg leg, CastLimb limb, CastFootSupport support, ICastGround ground, float authoredHeight)
        {
            bool onHeel = ground.TryAt(support.heel, out var heel);
            bool onBall = ground.TryAt(support.ball, out var ball);
            leg.stance = Mathf.Max(onHeel ? support.heelWeight : 0f, onBall ? support.ballWeight : 0f);

            // 跟掌都承重时按真实踏面摆平鞋。单点承重时保留原动作的落跟、蹬趾与脚掌滚动。
            Quaternion turn = Quaternion.identity;
            if (onHeel && onBall)
            {
                Vector3 normal = (heel.normal + ball.normal).normalized;
                Vector3 soleForward = support.ball - support.heel;
                Vector3 soleNormal = Vector3.ProjectOnPlane(Vector3.up, soleForward).normalized;
                if (normal.y > 0f && soleNormal.sqrMagnitude > .5f)
                    turn = Quaternion.Slerp(Quaternion.identity, Quaternion.FromToRotation(soleNormal, normal),
                        Mathf.Min(support.heelWeight, support.ballWeight));
            }

            Vector3 lateral = PlantOffset(leg, limb, support, heel, ball, ground, ref turn);
            leg.fixedShoe = lateral.sqrMagnitude > .000001f;
            float gap = float.PositiveInfinity;
            float authoredClearance = float.PositiveInfinity;
            void Measure(Vector3 point)
            {
                authoredClearance = Mathf.Min(authoredClearance, point.y - Root.position.y);
                Vector3 rotated = leg.ankleStart + lateral + turn * (point - leg.ankleStart);
                if (!ground.TryAt(rotated, out var hit)) return;
                float distance = rotated.y - hit.point.y - authoredHeight;
                if (distance < gap)
                {
                    gap = distance;
                    leg.soleLow = hit.point;
                }
            }
            Measure(support.heel);
            Measure(support.ball);
            int count = FootSurfacePointCount(limb);
            for (int i = 0; i < count; i++) Measure(FootSurfacePoint(limb, i));
            if (float.IsPositiveInfinity(gap)) return;

            float swing = 1f - Mathf.Clamp01(leg.stance / support.trackedWeight);
            // 混合后的实际抬脚有时低于单条动捕。两者取较低值，避免过渡时两只脚被同时垫高。
            float clearance = Mathf.Max(0f, Mathf.Min(support.swingClearanceMeters, authoredClearance)) * swing;
            // 摆动脚只补足净空，不把高抬的脚拉回地面。支撑越充分，越接近贴地。
            float shift = Mathf.Max(-gap * leg.stance, (clearance - gap) * support.trackedWeight);
            float limit = (leg.thighLength + leg.shinLength) * .25f;
            leg.lift = Mathf.Clamp(shift, -limit, limit);
            leg.goal += lateral + Vector3.up * leg.lift;
            leg.ankleRotation = turn * leg.ankleRotation;
            leg.supported = true;
        }
    }
}
