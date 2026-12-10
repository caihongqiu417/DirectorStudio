using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.SceneManagement;

namespace CinematicDirector
{
    /// <summary>只查询本排演场的实体布景。范围按演员站位判断，碰到的表面来自场景碰撞体。</summary>
    sealed class RehearsalScenery
    {
        readonly Transform stage;
        readonly PhysicsScene world;
        RaycastHit[] hits = new RaycastHit[12];
        Collider[] overlaps = new Collider[4];
        IList<CastPerformer> cast;
        bool synced, hasOrigin;
        Vector3 lastOrigin;
        Collider inside;

        public RehearsalScenery(Transform stage)
        {
            this.stage = stage;
            world = stage.gameObject.scene.GetPhysicsScene();
        }

        public void Begin(IList<CastPerformer> actors)
        {
            cast = actors;
            synced = false;
            hasOrigin = false;
        }

        bool IsScenery(Collider collider)
        {
            Transform t = collider.transform;
            if (!t.IsChildOf(stage)) return false;
            foreach (var actor in cast)
                if (t.IsChildOf(actor.Root)) return false;
            return true;
        }

        public bool Trace(Vector3 origin, Vector3 end, out Collider obstacle, out Vector3 point, out Vector3 normal)
        {
            obstacle = null;
            point = end;
            Vector3 travel = end - origin;
            float distance = travel.magnitude;
            normal = Vector3.up;
            if (distance < .0001f) return false;
            Vector3 direction = travel / distance;
            if (!synced)
            {
                Physics.SyncTransforms();
                synced = true;
            }

            // PhysX 不返回包含起点的碰撞体。贴在箱内释放时，先查重叠，再由外向内找回表面。
            if (!hasOrigin || !lastOrigin.Equals(origin))
            {
                hasOrigin = true;
                lastOrigin = origin;
                inside = null;
                int count;
                while ((count = world.OverlapSphere(origin, .0005f, overlaps, Physics.DefaultRaycastLayers,
                                                    QueryTriggerInteraction.Ignore)) == overlaps.Length)
                    Array.Resize(ref overlaps, overlaps.Length * 2);
                for (int i = 0; i < count; i++)
                {
                    Collider c = overlaps[i];
                    // ClosestPoint 仅支持凸体；地面等非凸网格由下面的线段射线查询。
                    bool solid = c is BoxCollider || c is SphereCollider || c is CapsuleCollider ||
                                 (c is MeshCollider mesh && mesh.convex);
                    if (!solid || !IsScenery(c)) continue;
                    if ((c.ClosestPoint(origin) - origin).sqrMagnitude > 0.00000001f) continue;
                    inside = c;
                    break;
                }
            }
            if (inside != null)
            {
                obstacle = inside;
                float probe = inside.bounds.size.magnitude + .01f;
                if (inside.Raycast(new Ray(origin + direction * probe, -direction), out var surface, probe + .01f))
                {
                    point = surface.point;
                    normal = surface.normal;
                }
                else { point = origin; normal = -direction; }
                return true;
            }

            int total;
            while ((total = world.Raycast(origin, direction, hits, distance, Physics.DefaultRaycastLayers,
                                          QueryTriggerInteraction.Ignore)) == hits.Length)
                Array.Resize(ref hits, hits.Length * 2);
            float nearest = float.PositiveInfinity;
            for (int i = 0; i < total; i++)
            {
                var hit = hits[i];
                if (hit.distance >= nearest || !IsScenery(hit.collider)) continue;
                obstacle = hit.collider;
                nearest = hit.distance;
                point = hit.point;
                normal = hit.normal;
            }
            return obstacle != null;
        }
    }
}
