using UnityEngine;

namespace CinematicDirector
{
    public sealed partial class CastWorkbench
    {
        // 与作品时钟对齐的支撑判定格。范围内只更新动画权重，真正求骨架仅需两只脚各自的一份参考姿态。
        const int PlantHz = 24;
        const int HalfPlantWindow = 48;
        const float PlantThreshold = .32f;

        void SampleActor(CastPerformer performer, float seconds, bool bones)
        {
            var actor = performer.Actor;
            var pose = Position(actor, seconds, out float distance, out float speed, out var velocity,
                out bool supported, out int segment);
            float? slope = null;
            if (supported && actor.useTerrainGaits && performer.HasTerrainGaits && velocity.sqrMagnitude > .0001f)
            {
                slope = SampleRouteSlope(actor, seconds, out float surfaceLengthPerPlanarMeter);
                if (slope.HasValue) speed = velocity.magnitude * surfaceLengthPerPlanarMeter;
            }
            if (bones) performer.Root.SetPositionAndRotation(pose.position, pose.rotation);
            performer.Sample(seconds, distance, speed, slope, segment, bones);
        }

        struct PlantRange
        {
            public bool active, openEnd;
            public int start, end;
        }

        void PrepareFootPlants(CastPerformer actor, float seconds)
        {
            actor.ClearPlantTargets();
            if (!actor.Actor.lockPlantedFeet || !actor.Actor.adaptFeetToGround || actor.Actor.absoluteHeight ||
                !actor.HasFootingProfile || GroundSurface == null) return;

            var data = actor.Actor;
            float end = data.route.Count == 0 ? 0f : data.route[data.route.Count - 1].seconds;
            foreach (var cue in data.cues) end = Mathf.Max(end, cue.seconds + cue.duration);
            int last = Mathf.CeilToInt(end * PlantHz);
            int frame = Mathf.Clamp(Mathf.RoundToInt(seconds * PlantHz), 0, last);
            SampleActor(actor, (float)frame / PlantHz, false);
            var left = ReadRange(actor, CastLimb.LeftFoot, frame);
            var right = ReadRange(actor, CastLimb.RightFoot, frame);
            if (!left.active && !right.active) return;
            FindEdges(actor, frame, -1, last, ref left, ref right);
            FindEdges(actor, frame, 1, last, ref left, ref right);
            BindPlant(actor, CastLimb.LeftFoot, left, seconds);
            BindPlant(actor, CastLimb.RightFoot, right, seconds);
        }

        static PlantRange ReadRange(CastPerformer actor, CastLimb limb, int frame)
            => new PlantRange {active = actor.SupportPhase(limb) >= PlantThreshold, start = frame, end = frame};

        void FindEdges(CastPerformer actor, int frame, int step, int last, ref PlantRange left, ref PlantRange right)
        {
            bool a = left.active, b = right.active;
            for (int n = 1; (a || b) && n <= HalfPlantWindow; n++)
            {
                int f = frame + step * n;
                if (f < 0 || f > last) return;
                SampleActor(actor, (float)f / PlantHz, false);
                if (a) a = Extend(actor, CastLimb.LeftFoot, ref left, f, step);
                if (b) b = Extend(actor, CastLimb.RightFoot, ref right, f, step);
            }
            if (a && frame + step * HalfPlantWindow > 0 && frame + step * HalfPlantWindow < last) left.openEnd = true;
            if (b && frame + step * HalfPlantWindow > 0 && frame + step * HalfPlantWindow < last) right.openEnd = true;
        }

        static bool Extend(CastPerformer actor, CastLimb limb, ref PlantRange range, int frame, int step)
        {
            if (actor.SupportPhase(limb) < PlantThreshold) return false;
            if (step < 0) range.start = frame;
            else range.end = frame;
            return true;
        }

        void BindPlant(CastPerformer actor, CastLimb limb, PlantRange span, float seconds)
        {
            if (!span.active || span.openEnd) return;
            // 两端都取到才能确认是同一步，避免把很慢的长位移误当成原地支撑。
            float stamp = .5f * (span.start + span.end) / PlantHz;
            SampleActor(actor, stamp, true);
            if (actor.TryFootSupport(limb, out var support))
                actor.SetPlantTargets(limb, support, GroundSurface, stamp, seconds);
        }
    }
}
