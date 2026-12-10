using UnityEngine;

namespace CinematicDirector
{
    public sealed partial class CastPerformer
    {
        /// <summary>在当前姿态查找距离手脚不超过给定世界米数的可见三角形，返回最近的皮肤或服装位置。</summary>
        internal bool TryVisibleContact(Vector3 source,float radius,out Vector3 point)
        {
            FindContactParts();
            point=default;
            float nearest=radius*radius;
            bool found=false;
            foreach (var part in contactParts)
            {
                if (!part.enabled || !part.gameObject.activeInHierarchy || part.bounds.SqrDistance(source)>nearest) continue;
                var geometry=ReadContactVertices(part,out _);
                if (!geometry) continue;

                // 世界空间的小球换到模型坐标，先用其包围盒跳过远处三角形，再回到世界米计量。
                var inverse=part.transform.worldToLocalMatrix;
                var local=inverse.MultiplyPoint3x4(source);
                Vector3 extent=new Vector3(((Vector3)inverse.GetRow(0)).magnitude,
                    ((Vector3)inverse.GetRow(1)).magnitude,((Vector3)inverse.GetRow(2)).magnitude)*radius;
                Vector3 min=local-extent,max=local+extent;
                var matrix=part.transform.localToWorldMatrix;
                for (int sub=0; sub<geometry.subMeshCount; sub++)
                {
                    if (geometry.GetTopology(sub)!=MeshTopology.Triangles) continue;
                    geometry.GetTriangles(surfaceTriangles,sub);
                    for (int j=0; j<surfaceTriangles.Count; j+=3)
                    {
                        var a=surfaceVertices[surfaceTriangles[j]];
                        var b=surfaceVertices[surfaceTriangles[j+1]];
                        var c=surfaceVertices[surfaceTriangles[j+2]];
                        if ((a.x<min.x && b.x<min.x && c.x<min.x) || (a.x>max.x && b.x>max.x && c.x>max.x) ||
                            (a.y<min.y && b.y<min.y && c.y<min.y) || (a.y>max.y && b.y>max.y && c.y>max.y) ||
                            (a.z<min.z && b.z<min.z && c.z<min.z) || (a.z>max.z && b.z>max.z && c.z>max.z)) continue;

                        var candidate=ClosestOnTriangle(source,matrix.MultiplyPoint3x4(a),matrix.MultiplyPoint3x4(b),matrix.MultiplyPoint3x4(c));
                        float distance=(candidate-source).sqrMagnitude;
                        if (distance>nearest) continue;
                        found=true;nearest=distance;point=candidate;
                    }
                }
            }
            return found;
        }

        static Vector3 ClosestOnTriangle(Vector3 p,Vector3 a,Vector3 b,Vector3 c)
        {
            var n=Vector3.Cross(b-a,c-a);
            if (n.sqrMagnitude>1e-18f)
            {
                var projection=p-n*(Vector3.Dot(p-a,n)/n.sqrMagnitude);
                if (Vector3.Dot(Vector3.Cross(b-a,projection-a),n)>=0 && Vector3.Dot(Vector3.Cross(c-b,projection-b),n)>=0 &&
                    Vector3.Dot(Vector3.Cross(a-c,projection-c),n)>=0) return projection;
            }
            // 投影落在面外，或模型有退化三角形时，最近点位于某条边上。
            var first=ClosestOnEdge(p,a,b);
            var second=ClosestOnEdge(p,b,c);
            var third=ClosestOnEdge(p,c,a);
            if ((second-p).sqrMagnitude<(first-p).sqrMagnitude) first=second;
            return (third-p).sqrMagnitude<(first-p).sqrMagnitude ? third : first;
        }

        static Vector3 ClosestOnEdge(Vector3 p,Vector3 a,Vector3 b)
        {
            var ab=b-a;
            return a+ab*Mathf.Clamp01(Vector3.Dot(p-a,ab)/Mathf.Max(1e-18f,ab.sqrMagnitude));
        }
    }
}
