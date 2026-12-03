using UnityEngine;

public sealed partial class SetDesigner
{
    // 只在导演点下时读取所选实例的三角面。点击窗洞可落在洞后真正可见的木框。
    public bool TryPickPropSurface(string id,Ray ray,out Vector3 localPoint,out Vector3 localNormal)
    {
        localPoint=localNormal=Vector3.zero;
        if(!TryGetPropTransform(id,out var root))return false;
        float nearest=float.PositiveInfinity;
        foreach(var filter in root.GetComponentsInChildren<MeshFilter>())
        {
            var mesh=filter.sharedMesh;
            var renderer=filter.GetComponent<MeshRenderer>();
            if(mesh==null||!mesh.isReadable||renderer==null||!renderer.enabled||!renderer.bounds.IntersectRay(ray))continue;
            var toMesh=filter.transform.worldToLocalMatrix;
            var origin=toMesh.MultiplyPoint3x4(ray.origin);
            var direction=toMesh.MultiplyVector(ray.direction);
            var vertices=mesh.vertices;
            var indices=mesh.triangles;
            for(int i=0;i+2<indices.Length;i+=3)
            {
                var a=vertices[indices[i]];var ab=vertices[indices[i+1]]-a;var ac=vertices[indices[i+2]]-a;
                var cross=Vector3.Cross(direction,ac);float det=Vector3.Dot(ab,cross);
                if(Mathf.Abs(det)<1e-10f)continue;
                var offset=origin-a;float u=Vector3.Dot(offset,cross)/det;
                if(u<0||u>1)continue;
                var q=Vector3.Cross(offset,ab);float v=Vector3.Dot(direction,q)/det;
                if(v<0||u+v>1)continue;
                float distance=Vector3.Dot(ac,q)/det;
                if(distance<0||distance>=nearest)continue;

                // 射线转到网格局部后没有归一化，交距仍以输入射线的米数计。
                nearest=distance;
                localPoint=root.InverseTransformPoint(ray.GetPoint(distance));
                var normal=toMesh.transpose.MultiplyVector(Vector3.Cross(ab,ac)).normalized;
                if(Vector3.Dot(normal,ray.direction)>0)normal=-normal;
                localNormal=root.localToWorldMatrix.transpose.MultiplyVector(normal).normalized;
            }
        }
        return !float.IsInfinity(nearest);
    }
}
