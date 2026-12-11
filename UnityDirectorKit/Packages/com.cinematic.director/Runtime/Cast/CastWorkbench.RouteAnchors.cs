using UnityEngine;

namespace CinematicDirector
{
    public sealed partial class CastWorkbench
    {
        MapData RouteMap => (ContactMap ?? GroundSurface as MapWorkbench)?.Data;

        static MapReferenceAnchor RouteAnchor(CastActorData actor, int index)
            => index < 0 ? actor.startImageAnchor : actor.route[index].imageAnchor;

        static void WriteRouteAnchor(CastActorData actor, int index, MapReferenceAnchor anchor)
        {
            if (index < 0) actor.startImageAnchor = anchor;
            else actor.route[index].imageAnchor = anchor;
        }

        static void WritePoint(CastActorData actor, int index, Vector3 position)
        {
            if (index < 0) actor.start = position;
            else actor.route[index].position = position;
        }

        Vector3 Point(CastActorData actor, int index)
        {
            Vector3 position = index < 0 ? actor.start : actor.route[index].position;
            var anchor = RouteAnchor(actor, index);
            if (anchor.IsBound && anchor.TryPosition(RouteMap, out var xz))
            {
                position.x = xz.x;
                position.z = xz.y;
                WritePoint(actor, index, position);
            }
            return position;
        }

        CastActorData ActorWithPoint(string actorId, int index)
        {
            if (string.IsNullOrEmpty(actorId) || !byId.TryGetValue(actorId, out var performer)) return null;
            var actor = performer.Actor;
            return index >= -1 && index < actor.route.Count ? actor : null;
        }

        /// <summary>绑定当前演员的起点（-1）或当前列表中的一个走位点。保留到达时间、离地高度与绑前站位。</summary>
        public bool BindRoutePointToReference(string actorId, int pointIndex, string sourceId)
        {
            var actor = ActorWithPoint(actorId, pointIndex);
            if (actor == null) return false;
            var p = Point(actor, pointIndex);
            if (!MapReferenceAnchor.TryCreate(RouteMap, sourceId, new Vector2(p.x, p.z), out var anchor))
                return false;
            WriteRouteAnchor(actor, pointIndex, anchor);
            return true;
        }

        /// <summary>在当前已解析的舞台位置解绑，此后改原图标尺不会移动这个点。</summary>
        public bool UnbindRoutePointReference(string actorId, int pointIndex)
        {
            var actor = ActorWithPoint(actorId, pointIndex);
            if (actor == null || !RouteAnchor(actor, pointIndex).IsBound) return false;
            Point(actor, pointIndex);
            WriteRouteAnchor(actor, pointIndex, default);
            return true;
        }

        /// <summary>按舞台局部 XYZ 米移动起点或走位点。已绑定的点同时更新其在原图上的位置。</summary>
        public bool MoveRoutePoint(string actorId, int pointIndex, Vector3 localPosition)
        {
            var actor = ActorWithPoint(actorId, pointIndex);
            if (actor == null) return false;
            var anchor = RouteAnchor(actor, pointIndex);
            if (anchor.IsBound)
            {
                var xz = new Vector2(localPosition.x, localPosition.z);
                if (!MapReferenceAnchor.TryCreate(RouteMap, anchor.sourceId, xz, out var updated)) return false;
                WriteRouteAnchor(actor, pointIndex, updated);
            }
            WritePoint(actor, pointIndex, localPosition);
            return true;
        }
    }
}
