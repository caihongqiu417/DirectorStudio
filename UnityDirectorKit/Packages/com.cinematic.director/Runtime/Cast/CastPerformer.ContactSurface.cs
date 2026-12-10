using System.Collections.Generic;
using UnityEngine;

namespace CinematicDirector
{
    public sealed partial class CastPerformer
    {
        Renderer[] contactParts;
        string[] contactPaths;
        Mesh contactBake;
        Renderer sampledPart;
        readonly List<Vector3> surfaceVertices = new List<Vector3>();
        readonly List<int> surfaceTriangles = new List<int>();

        void FindContactParts()
        {
            if (contactParts != null) return;
            contactParts = Root.GetComponentsInChildren<Renderer>(true);
            contactPaths = new string[contactParts.Length];
            for (int i=0; i<contactParts.Length; i++)
            {
                Transform child = contactParts[i].transform;
                string path = child.name;
                while (child.parent && child.parent != Root)
                {
                    child = child.parent;
                    path = child.name + "/" + path;
                }
                contactPaths[i] = path;
            }
        }

        internal void InvalidateContactSurface() => sampledPart = null;

        internal void ReleaseContactSurface()
        {
            if (contactBake) Object.Destroy(contactBake);
        }

        // BakeMesh 读此刻的骨骼和表情。拾取时遍历可见部分，回放时只采样已选中的部分。
        Mesh ReadContactVertices(Renderer part, out Mesh original)
        {
            original = null;
            if (!part.enabled || !part.gameObject.activeInHierarchy) return null;
            Mesh geometry;
            if (part is SkinnedMeshRenderer skin)
            {
                original = skin.sharedMesh;
                if (!original) return null;
                if (!contactBake) contactBake = new Mesh {name = "排演表面采样"};
                if (sampledPart != part) BakeVisibleSkin(skin,contactBake);
                geometry = contactBake;
            }
            else
            {
                var filter = part.GetComponent<MeshFilter>();
                original = filter ? filter.sharedMesh : null;
                if (!original || !original.isReadable) return null;
                geometry = original;
            }
            if (sampledPart != part)
            {
                geometry.GetVertices(surfaceVertices);
                sampledPart = part;
            }
            return geometry;
        }

        internal bool PickContactSurface(Ray ray, out CastContactSurface hit)
        {
            FindContactParts();
            hit = null;
            float nearest = float.PositiveInfinity;
            for (int i=0; i<contactParts.Length; i++)
            {
                var part = contactParts[i];
                if (!part.bounds.IntersectRay(ray)) continue;
                Mesh geometry = ReadContactVertices(part, out var original);
                if (!geometry) continue;
                // 保留同一个世界射线参数，非均匀模型缩放不会改变不同部件交点的先后。
                Matrix4x4 inverse = part.transform.worldToLocalMatrix;
                Vector3 origin = inverse.MultiplyPoint3x4(ray.origin);
                Vector3 direction = inverse.MultiplyVector(ray.direction);
                for (int sub=0; sub<geometry.subMeshCount; sub++)
                {
                    if (geometry.GetTopology(sub) != MeshTopology.Triangles) continue;
                    geometry.GetTriangles(surfaceTriangles, sub);
                    for (int j=0; j<surfaceTriangles.Count; j+=3)
                    {
                        int a=surfaceTriangles[j], b=surfaceTriangles[j+1], c=surfaceTriangles[j+2];
                        if (!Intersect(origin, direction, surfaceVertices[a], surfaceVertices[b], surfaceVertices[c],
                            out float distance, out Vector3 weights) || distance >= nearest) continue;
                        nearest = distance;
                        hit ??= new CastContactSurface();
                        hit.appearance=Actor.appearance; hit.rendererPath=contactPaths[i]; hit.meshName=original.name;
                        hit.vertexCount=original.vertexCount; hit.a=a; hit.b=b; hit.c=c; hit.barycentric=weights;
                    }
                }
            }
            return hit != null;
        }

        // Möller–Trumbore 求交。重心坐标随作品保存，镜头转到另一侧时仍是同一片表面。
        static bool Intersect(Vector3 origin, Vector3 direction, Vector3 a, Vector3 b, Vector3 c,
            out float distance, out Vector3 weights)
        {
            Vector3 ab=b-a, ac=c-a, p=Vector3.Cross(direction,ac);
            float determinant=Vector3.Dot(ab,p);
            distance=0; weights=default;
            if (Mathf.Abs(determinant) <= 1e-7f*ab.magnitude*p.magnitude) return false;
            Vector3 t=origin-a;
            float u=Vector3.Dot(t,p)/determinant;
            if (u<0 || u>1) return false;
            Vector3 q=Vector3.Cross(t,ab);
            float v=Vector3.Dot(direction,q)/determinant;
            if (v<0 || u+v>1) return false;
            distance=Vector3.Dot(ac,q)/determinant;
            weights=new Vector3(1-u-v,u,v);
            return distance>=0;
        }

        internal bool ReadContactSurface(CastContactSurface hit, out Vector3 point)
        {
            point = default;
            if (hit.appearance != Actor.appearance) return false;
            FindContactParts();
            for (int i=0; i<contactParts.Length; i++)
            {
                if (contactPaths[i] != hit.rendererPath) continue;
                Mesh geometry = ReadContactVertices(contactParts[i], out var original);
                if (!geometry || original.name != hit.meshName || geometry.vertexCount != hit.vertexCount) continue;
                int n = surfaceVertices.Count;
                if ((uint)hit.a >= (uint)n || (uint)hit.b >= (uint)n || (uint)hit.c >= (uint)n) return false;
                Vector3 w = hit.barycentric;
                Vector3 position = surfaceVertices[hit.a]*w.x + surfaceVertices[hit.b]*w.y + surfaceVertices[hit.c]*w.z;
                point = contactParts[i].transform.TransformPoint(position);
                return true;
            }
            return false;
        }
    }
}
