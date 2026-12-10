using UnityEngine;

namespace CinematicDirector
{
    public sealed partial class CastPerformer
    {
        struct PlantMark
        {
            public Vector3 position;
            public Collider surface;
        }

        struct PlantPair
        {
            public PlantMark heel, ball;
        }

        readonly PlantPair[] plantTargets = new PlantPair[2];

        internal void ClearPlantTargets()
        {
            plantTargets[0] = default;
            plantTargets[1] = default;
        }

        internal void SetPlantTargets(CastLimb limb, CastFootSupport pose, ICastGround ground, float plant, float now)
        {
            PlantMark Target(Vector3 point)
            {
                if (ground is ICastPlantSurface moving)
                {
                    if (!moving.TryCarryPlant(point, plant, now, out var carried, out var surface)) return default;
                    return new PlantMark {position = carried, surface = surface};
                }
                if (!ground.TryAt(point, out var hit) || hit.collider.attachedRigidbody) return default;
                return new PlantMark {position = hit.point, surface = hit.collider};
            }

            plantTargets[limb == CastLimb.LeftFoot ? 0 : 1] = new PlantPair {heel = Target(pose.heel), ball = Target(pose.ball)};
        }

        // 支撑强到 0.65 时固定已登记的标点。只有跟和掌都承重时才限制鞋的水平朝向，单点承重仍可滚动。
        static float PlantWeight(float support) => Mathf.SmoothStep(0f, 1f, Mathf.InverseLerp(.32f, .65f, support));

        Vector3 PlantOffset(FootingLeg leg, CastLimb limb, CastFootSupport source, RaycastHit heelHit,
            RaycastHit ballHit, ICastGround ground, ref Quaternion turn)
        {
            if (!Actor.lockPlantedFeet) return Vector3.zero;
            var plant = plantTargets[limb == CastLimb.LeftFoot ? 0 : 1];
            float h = Match(plant.heel, heelHit) ? PlantWeight(source.heelWeight) : 0f;
            float b = Match(plant.ball, ballHit) ? PlantWeight(source.ballWeight) : 0f;
            if (h + b <= 0f) return Vector3.zero;

            Vector3 forward = Vector3.ProjectOnPlane(turn * (source.ball - source.heel), Vector3.up);
            if (h * b > 0f && forward.sqrMagnitude > 1e-8f)
            {
                var fixedForward = Vector3.ProjectOnPlane(plant.ball.position - plant.heel.position, Vector3.up);
                float yaw = Vector3.SignedAngle(forward, fixedForward, Vector3.up);
                // 急转时允许鞋松开部分朝向，避免固定前掌把踝向后拧。
                turn = Quaternion.AngleAxis(Mathf.Clamp(yaw, -45f, 45f) * Mathf.Min(h, b), Vector3.up) * turn;
            }
            Vector3 pivot = leg.ankleStart;
            Vector3 heel = pivot + turn * (source.heel - pivot);
            Vector3 ball = pivot + turn * (source.ball - pivot);
            var shift = (h * (plant.heel.position - heel) + b * (plant.ball.position - ball)) / (h + b);
            shift.y = 0f;
            return Vector3.ClampMagnitude(shift, .45f * (leg.thighLength + leg.shinLength)) * Mathf.Max(h, b);

            bool Match(PlantMark mark, RaycastHit current)
            {
                // 跳到另一座踏板或平台已经移离时，不把鞋拖回旧物体。
                return mark.surface && current.collider == mark.surface &&
                    ground.TryAt(mark.position, out var hit) && hit.collider == mark.surface;
            }
        }
    }
}
