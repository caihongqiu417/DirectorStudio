using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Rendering;

namespace CinematicDirector
{
    // 按玩家已保存的车道点铺路。铺装面和桥面使用同一个可拾取网格，角色脚底也查这份碰撞。
    internal sealed class MapRoadDeck : IDisposable
    {
        readonly Mesh mesh;
        readonly MeshCollider collider;
        readonly Mesh deckMesh,railMesh;
        readonly MeshCollider rails;
        readonly Material material;
        readonly List<Vector3> vertices=new List<Vector3>();
        readonly List<Vector2> uv=new List<Vector2>();
        readonly List<Color> colors=new List<Color>();
        readonly List<int> triangles=new List<int>();
        readonly List<int> railTriangles=new List<int>();
        static readonly float[] CrossSection={-1f,-.88f,0,.88f,1f};
        readonly Func<float,float,bool,float> heightAt;
        readonly Transform stage;

        public MapRoadDeck(Transform root,Func<float,float,bool,float> height)
        {
            stage=root;
            heightAt=height;
            var obj=new GameObject("车道铺装与桥面");
            obj.transform.SetParent(root,false);
            mesh=new Mesh {name="路面与桥头",indexFormat=IndexFormat.UInt32};
            obj.AddComponent<MeshFilter>().sharedMesh=mesh;
            material=new Material(Resources.Load<Shader>("DirectorLanePaving"));
            material.mainTexture=Resources.Load<Texture2D>("DirectorMapArt/Gravel");
            obj.AddComponent<MeshRenderer>().sharedMaterial=material;
            collider=obj.AddComponent<MeshCollider>();
            rails=obj.AddComponent<MeshCollider>();
            deckMesh=new Mesh{name="可站立的路桥面",indexFormat=IndexFormat.UInt32};
            railMesh=new Mesh{name="路桥栏杆",indexFormat=IndexFormat.UInt32};
        }

        public void SetGroundArt(MapArtKit kit)
        {
            material.mainTexture=kit && kit.road ? kit.road : Resources.Load<Texture2D>("DirectorMapArt/Gravel");
        }

        public void Build(MapData data,bool blockout)
        {
            vertices.Clear(); uv.Clear(); colors.Clear(); triangles.Clear(); railTriangles.Clear();
            collider.sharedMesh=null;
            rails.sharedMesh=null;
            mesh.Clear();
            if(!data.HasTopology) return;
            material.SetFloat("_Blockout",blockout ? 1f:0f);
            foreach(var lane in data.topology.lanes)
            {
                if(lane.points==null || lane.points.Length<2 || lane.width<=0f) continue;
                AddLane(data,lane);
            }
            if(triangles.Count==0) return;
            if(data.regions.Exists(r=>r.sculptHeight)) SculptRoads(data);
            // 同一组顶点生成显示和碰撞。栏杆可阻挡道具，但沿桥缘排演时不会抬高演员。
            if(railTriangles.Count>0)
            {
                deckMesh.Clear();deckMesh.SetVertices(vertices);deckMesh.SetTriangles(triangles,0);
                railMesh.Clear();railMesh.SetVertices(vertices);railMesh.SetTriangles(railTriangles,0);
                collider.sharedMesh=deckMesh;rails.sharedMesh=railMesh;
                triangles.AddRange(railTriangles);
            }
            mesh.SetVertices(vertices); mesh.SetUVs(0,uv); mesh.SetColors(colors); mesh.SetTriangles(triangles,0);
            mesh.RecalculateNormals(); mesh.RecalculateBounds();
            if(railTriangles.Count==0) collider.sharedMesh=mesh;
        }

        void SculptRoads(MapData data)
        {
            // 路床保持原横坡。升降按每个铺装顶点的真实坐标求，否则沿圈外的路肩也会被路中心带动。
            var spans=new float[vertices.Count];
            Measure(triangles);Measure(railTriangles);
            float floor=MapStage.ReliefInset(MapLayout.Width(data));
            for(int i=0;i<vertices.Count;i++)
            {
                var v=vertices[i];var p=new Vector2(v.x,v.z);
                MapLayout.At(data,data.topology,p,out _,Mathf.Max(floor,Mathf.Sqrt(spans[i])),out float delta);
                v.y+=delta;vertices[i]=v;
            }

            void Measure(List<int> indices)
            {
                for(int i=0;i<indices.Count;i+=3)
                {
                    Edge(indices[i],indices[i+1]);
                    Edge(indices[i+1],indices[i+2]);
                    Edge(indices[i+2],indices[i]);
                }
            }
            void Edge(int a,int b)
            {
                Vector3 d=vertices[a]-vertices[b];
                float squared=d.x*d.x+d.z*d.z;
                spans[a]=Mathf.Max(spans[a],squared);spans[b]=Mathf.Max(spans[b],squared);
            }
        }

        void AddLane(MapData data,MapLane lane)
        {
            int rows=Mathf.Max(2,Mathf.CeilToInt(lane.length/Mathf.Clamp(lane.width*.18f,.20f,.65f)));
            int previous=-1;
            bool wasBridge=false;
            for(int i=-1;i<=rows+1;i++)
            {
                float t=Mathf.Clamp01((float)i/rows);
                Vector2 p=MapTopology.Sample(lane,t,out var tangent);
                var kind=MapLayout.At(data,p,out _);
                if(kind!=MapSurface.Road && kind!=MapSurface.Bridge &&
                    kind!=MapSurface.BlueBase && kind!=MapSurface.RedBase)
                {
                    previous=-1; wasBridge=false; continue;
                }
                Vector2 n=new Vector2(-tangent.y,tangent.x).normalized;
                float half=lane.width*.5f;
                // 起点和终点均位于接驳铺装内部，双脚不会精确落在 PhysX 三角形的单边界上。
                float apron=i<0 ? -half:i>rows ? half:0f;
                p+=tangent*apron;
                int row=vertices.Count;
                bool bridge=kind==MapSurface.Bridge;
                float top=heightAt(p.x,p.y,bridge);
                for(int j=0;j<CrossSection.Length;j++)
                {
                    float u=CrossSection[j];
                    Vector2 xz=p+n*(u*half);
                    // 一个横断面沿道路中心的纵坡铺设，外侧山体不能单独把左脚或右脚抬起来。
                    float crown=(1f-Mathf.Abs(u))*.025f;
                    vertices.Add(new Vector3(xz.x,top+.023f+crown,xz.y));
                    uv.Add(new Vector2((u+1f)*half,t*lane.length+apron));
                    colors.Add(new Color(Mathf.Abs(u),0,0,bridge?1f:0f));
                }
                if(previous>=0)
                {
                    for(int j=0;j<CrossSection.Length-1;j++)
                    {
                        int a=previous+j,b=row+j;
                        triangles.Add(a);triangles.Add(a+1);triangles.Add(b);
                        triangles.Add(b);triangles.Add(a+1);triangles.Add(b+1);
                    }
                    if(bridge && wasBridge)
                    {
                        Rail(vertices[previous],vertices[row],half);
                        Rail(vertices[previous+4],vertices[row+4],half);
                    }
                }
                previous=row;
                wasBridge=bridge;
            }
        }

        void Rail(Vector3 a,Vector3 b,float half)
        {
            float height=Mathf.Clamp(half*.27f,.18f,.52f);
            Vector3 along=(b-a).normalized;
            Vector3 across=Vector3.Cross(Vector3.up,along).normalized*Mathf.Clamp(half*.055f,.033f,.09f);
            int first=vertices.Count;
            for(int k=0;k<2;k++)
            {
                Vector3 lift=Vector3.up*(height*k);
                vertices.Add(a-across+lift); vertices.Add(a+across+lift);
                vertices.Add(b-across+lift); vertices.Add(b+across+lift);
            }
            for(int i=0;i<8;i++)
            {
                uv.Add(new Vector2(i%2*.2f,(i/2)%2*Vector3.Distance(a,b)));
                colors.Add(new Color(1,0,0,.48f));
            }
            int[] faces={4,6,5,5,6,7,0,2,4,4,2,6,1,5,3,3,5,7,0,4,1,1,4,5,2,3,6,6,3,7};
            for(int i=0;i<faces.Length;i++) railTriangles.Add(first+faces[i]);
        }

        public bool Hit(Ray ray,out RaycastHit hit)=>collider.Raycast(ray,out hit,float.PositiveInfinity);
        public bool HasCollider(Collider value)=>value==collider || value==rails;
        public float TopY => collider.bounds.max.y;

        public float Height(Vector3 world,float ground)
        {
            if(!collider.sharedMesh) return ground;
            var origin=new Vector3(world.x,Mathf.Max(world.y,stage.position.y)+100f,world.z);
            return Hit(new Ray(origin,Vector3.down),out var hit) ? Mathf.Max(ground,hit.point.y):ground;
        }

        public void Dispose()
        {
            UnityEngine.Object.Destroy(material);
            UnityEngine.Object.Destroy(mesh);
            UnityEngine.Object.Destroy(deckMesh);
            UnityEngine.Object.Destroy(railMesh);
        }
    }
}
