using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Rendering;

/* 把同一件布景的几何按材质合并。每个道具仍有自己的根节点与变换，
   各个场地切换时可一起释放这些运行时网格。 */
internal sealed class SetGeometry
{
    sealed class Surface
    {
        public readonly List<Vector3> vertices = new List<Vector3>();
        public readonly List<Vector2> uv = new List<Vector2>();
        public readonly List<int> triangles = new List<int>();
    }

    readonly Dictionary<Material, Surface> surfaces = new Dictionary<Material, Surface>();

    Surface Get(Material material)
    {
        if (!surfaces.TryGetValue(material, out Surface surface))
        {
            surface = new Surface();
            surfaces.Add(material, surface);
        }
        return surface;
    }

    public void Quad(Material material, Vector3 a, Vector3 b, Vector3 c, Vector3 d, float repeat = 2f)
    {
        Surface surface = Get(material);
        int i = surface.vertices.Count;
        surface.vertices.Add(a); surface.vertices.Add(b); surface.vertices.Add(c); surface.vertices.Add(d);
        float u = Vector3.Distance(a,b) / repeat, v = Vector3.Distance(a,d) / repeat;
        surface.uv.Add(Vector2.zero); surface.uv.Add(new Vector2(u,0)); surface.uv.Add(new Vector2(u,v)); surface.uv.Add(new Vector2(0,v));
        surface.triangles.Add(i); surface.triangles.Add(i+1); surface.triangles.Add(i+2);
        surface.triangles.Add(i); surface.triangles.Add(i+2); surface.triangles.Add(i+3);
    }

    public void Tri(Material material, Vector3 a, Vector3 b, Vector3 c)
    {
        Surface s = Get(material); int i=s.vertices.Count;
        s.vertices.Add(a); s.vertices.Add(b); s.vertices.Add(c);
        s.uv.Add(Vector2.zero); s.uv.Add(Vector2.right); s.uv.Add(Vector2.up);
        s.triangles.Add(i); s.triangles.Add(i+1); s.triangles.Add(i+2);
    }

    public void Box(Material m, Vector3 center, Vector3 size, Quaternion rotation)
    {
        Vector3 h=size*.5f;
        Vector3 P(float x,float y,float z) => center + rotation * new Vector3(x*h.x,y*h.y,z*h.z);
        Quad(m,P(-1,1,-1),P(-1,1,1),P(1,1,1),P(1,1,-1));
        Quad(m,P(-1,-1,1),P(-1,-1,-1),P(1,-1,-1),P(1,-1,1));
        Quad(m,P(-1,-1,-1),P(-1,1,-1),P(1,1,-1),P(1,-1,-1));
        Quad(m,P(1,-1,1),P(1,1,1),P(-1,1,1),P(-1,-1,1));
        Quad(m,P(-1,-1,1),P(-1,1,1),P(-1,1,-1),P(-1,-1,-1));
        Quad(m,P(1,-1,-1),P(1,1,-1),P(1,1,1),P(1,-1,1));
    }

    public void Box(Material m, Vector3 center, Vector3 size) => Box(m,center,size,Quaternion.identity);

    public void Beam(Material m, Vector3 a, Vector3 b, float width, float depth)
    {
        Box(m,(a+b)*.5f,new Vector3(width,(b-a).magnitude,depth),Quaternion.FromToRotation(Vector3.up,b-a));
    }

    public void Post(Material m, Vector3 a, Vector3 b, float lower, float upper, int sides=8)
    {
        Quaternion rot=Quaternion.FromToRotation(Vector3.up,b-a);
        for(int i=0;i<sides;i++)
        {
            float p=i*Mathf.PI*2/sides, q=(i+1)*Mathf.PI*2/sides;
            Vector3 u=rot * new Vector3(Mathf.Cos(p),0,Mathf.Sin(p)), v=rot * new Vector3(Mathf.Cos(q),0,Mathf.Sin(q));
            Quad(m,a+u*lower,b+u*upper,b+v*upper,a+v*lower);
            Tri(m,b,b+v*upper,b+u*upper); Tri(m,a,a+u*lower,a+v*lower);
        }
    }

    public void Rope(Material m,Vector3 a,Vector3 b,float radius,float sag)
    {
        Vector3 previous=a;
        for(int i=1;i<=10;i++)
        {
            float u=i*.1f;
            Vector3 point=Vector3.Lerp(a,b,u)-Vector3.up*(4*u*(1-u)*sag);
            Post(m,previous,point,radius,radius,5);
            previous=point;
        }
    }

    public void Build(Transform parent,List<Mesh> owned)
    {
        foreach(KeyValuePair<Material, Surface> item in surfaces)
        {
            var s=item.Value;
            Mesh mesh=new Mesh {name=parent.name+" / "+item.Key.name};
            if(s.vertices.Count>65535) mesh.indexFormat=IndexFormat.UInt32;
            mesh.SetVertices(s.vertices); mesh.SetUVs(0,s.uv); mesh.SetTriangles(s.triangles,0);
            mesh.RecalculateNormals(); mesh.RecalculateTangents(); mesh.RecalculateBounds();
            owned.Add(mesh);
            var part=new GameObject(item.Key.name);
            part.transform.SetParent(parent,false);
            part.AddComponent<MeshFilter>().sharedMesh=mesh;
            part.AddComponent<MeshRenderer>().sharedMaterial=item.Key;
        }
    }
}

