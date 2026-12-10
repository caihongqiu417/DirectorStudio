using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Rendering;

namespace CinematicDirector
{
    // 持有这块地图的显示网格和地面碰撞。高度查询沿相同三角形插值。
    internal sealed partial class MapStage
    {
        internal const int Cells = 132;
        internal static float ReliefInset(float width) => Mathf.Sqrt(2f)*width/Cells;
        float Width=24f;
        readonly float[,] elevation = new float[Cells + 1, Cells + 1];
        readonly float[,] relief = new float[Cells + 1, Cells + 1];
        readonly Transform stage;
        readonly GameObject root;
        readonly Material material;
        readonly Material structures;
        readonly MapSurfaceBoundary surfaceBoundary = new MapSurfaceBoundary();
        readonly MapScenery scenery;
        readonly MapRoadDeck roads;
        readonly Mesh terrain;
        readonly Mesh modules;
        readonly MeshCollider collider;
        static readonly Color[] GroundColors = {
            new Color(.34f,.43f,.19f,.15f), new Color(.76f,.63f,.44f,.25f),
            new Color(.022f,.34f,.38f,.70f), new Color(.13f,.27f,.14f,.14f),
            new Color(.37f,.39f,.35f,.25f), new Color(.52f,.32f,.16f,.40f),
            new Color(.57f,.31f,.23f,.37f), new Color(.28f,.40f,.49f,.37f),
            new Color(.23f,.36f,.18f,.14f), new Color(.11f,.56f,.51f,.57f)
        };

        public MapStage(Transform stageRoot)
        {
            stage = stageRoot;
            root = new GameObject("地图");
            root.transform.SetParent(stageRoot, false);
            material = new Material(Resources.Load<Shader>("DirectorMapSurface"));
            structures = new Material(material);
            material.SetFloat("_Terrain",1f);
            scenery=new MapScenery(root.transform,material);
            terrain = AddMesh("地表", out GameObject ground);
            collider = ground.AddComponent<MeshCollider>();
            modules = AddMesh("建筑构件", out var buildings);
            buildings.GetComponent<MeshRenderer>().sharedMaterial=structures;
            roads=new MapRoadDeck(root.transform,RoadHeight);
        }

        Mesh AddMesh(string label, out GameObject piece)
        {
            piece = new GameObject(label);
            piece.transform.SetParent(root.transform, false);
            var mesh = new Mesh { name = label, indexFormat = IndexFormat.UInt32 };
            piece.AddComponent<MeshFilter>().sharedMesh = mesh;
            piece.AddComponent<MeshRenderer>().sharedMaterial = material;
            return mesh;
        }

        public float HeightAtWorld(Vector3 world)
        {
            Vector3 p = stage.InverseTransformPoint(world);
            p.y = HeightLocal(p.x, p.z);
            return roads.Height(world,stage.TransformPoint(p).y);
        }

        internal bool WalkSupport(Vector2 p,out RaycastHit support)
        {
            Vector3 world=stage.TransformPoint(new Vector3(p.x,0f,p.y));
            return roads.Hit(new Ray(world+Vector3.up*100f,Vector3.down),out support);
        }

        internal bool IsSupport(Collider candidate)=>candidate==collider || roads.HasCollider(candidate);

        public Vector2 Local(Vector3 world)
        {
            Vector3 p = stage.InverseTransformPoint(world);
            return new Vector2(p.x,p.z);
        }

        public Vector3 World(Vector2 p)
        {
            var world=stage.TransformPoint(new Vector3(p.x,HeightLocal(p.x,p.y),p.y));
            world.y=roads.Height(world,world.y);return world;
        }

        internal Vector3 TerrainPoint(Vector2 p,float offset)
            => stage.TransformPoint(new Vector3(p.x,HeightLocal(p.x,p.y)+offset,p.y));

        public bool Hit(Ray ray, out Vector2 point)
        {
            bool terrainHit=collider.Raycast(ray,out RaycastHit hit,float.PositiveInfinity);
            bool roadHit=roads.Hit(ray,out var deck);
            if(roadHit && (!terrainHit || deck.distance<hit.distance))
            {
                point=Local(deck.point);return true;
            }
            if (terrainHit)
            {
                point = Local(hit.point);
                return true;
            }
            point = default;
            return false;
        }

        float HeightLocal(float x,float z) => SampleHeight(elevation,x,z);

        float RoadHeight(float x,float z,bool bridge)
        {
            float offset=SampleHeight(relief,x,z);
            return Mathf.Max(bridge ? .10f:0f,HeightLocal(x,z)-offset);
        }

        float SampleHeight(float[,] heights,float x,float z)
        {
            if(Mathf.Abs(x)>Width/2 || Mathf.Abs(z)>Width/2) return 0;
            float u = Mathf.Clamp((x / Width + .5f) * Cells, 0, Cells);
            float v = Mathf.Clamp((z / Width + .5f) * Cells, 0, Cells);
            int a = Mathf.Min((int)u, Cells - 1), b = Mathf.Min((int)v, Cells - 1);
            float fx = u-a, fz = v-b;
            if (fx + fz <= 1)
                return heights[a,b] + fx*(heights[a+1,b]-heights[a,b]) + fz*(heights[a,b+1]-heights[a,b]);
            return heights[a+1,b+1] + (1-fx)*(heights[a,b+1]-heights[a+1,b+1])
                + (1-fz)*(heights[a+1,b]-heights[a+1,b+1]);
        }

        public void Build(MapData data)
        {
            Width=MapLayout.Width(data);
            surfaceBoundary.Build(data,material,GroundColors);
            int stride = Cells + 1;
            var vertices = new Vector3[stride*stride];
            var colors = new Color[vertices.Length];
            var masks = new List<Vector4>(vertices.Length);
            var water = new List<Vector2>(vertices.Length);
            var triangles = new int[Cells*Cells*6];
            var raw = new float[stride,stride];
            float inset=ReliefInset(Width);
            for (int z=0; z<=Cells; z++)
                for (int x=0; x<=Cells; x++)
                {
                    float px = x * Width / Cells - Width/2, pz = z * Width / Cells - Width/2;
                    MapSurface kind=MapLayout.At(data,data.topology,new Vector2(px,pz),out float rise,inset,out relief[x,z]);
                    float noise = Mathf.PerlinNoise(px*.43f + 24, pz*.43f + 17);
                    switch (kind)
                    {
                        case MapSurface.Ridge: raw[x,z]=rise*(.65f+.35f*noise); break;
                        case MapSurface.Water: raw[x,z]=-.26f; break;
                        case MapSurface.Shallows: raw[x,z]=-.07f; break;
                        case MapSurface.Bridge: raw[x,z]=.10f; break;
                    }
                    int i=z*stride+x;
                    vertices[i]=new Vector3(px,0,pz);
                    // 尚未导入地表图的工作区用中性底色，布景从导演放的第一件东西开始。
                    Color c=kind==MapSurface.Ground && data.resolution==0
                        ? new Color(.35f,.36f,.37f,1f) : GroundColors[(int)kind];
                    float variation=.90f+.17f*noise;
                    colors[i]=new Color(c.r*variation,c.g*variation,c.b*variation,variation*.5f);
                    bool aquatic=kind==MapSurface.Water || kind==MapSurface.Shallows;
                    masks.Add(new Vector4(kind==MapSurface.BlueBase || kind==MapSurface.RedBase ? 1:0,
                        kind==MapSurface.Road || kind==MapSurface.BlueBase || kind==MapSurface.RedBase ? 1:0,
                        kind==MapSurface.Ridge ? 1:0, aquatic ? 1:0));
                    water.Add(new Vector2(kind==MapSurface.Shallows ? 1:0,kind==MapSurface.Bridge ? 1:0));
                }
            for (int z=0; z<=Cells; z++)
                for (int x=0; x<=Cells; x++)
                {
                    float total=0, weights=0;
                    for (int dz=-2;dz<=2;dz++)
                        for(int dx=-2;dx<=2;dx++)
                        {
                            int w=(3-Mathf.Abs(dx))*(3-Mathf.Abs(dz));
                            total+=w*raw[Mathf.Clamp(x+dx,0,Cells),Mathf.Clamp(z+dz,0,Cells)];
                            weights+=w;
                        }
                    elevation[x,z]=total/weights;
                    int vi=z*stride+x;
                    if(data.HasTopology && (masks[vi].y>.5f || water[vi].y>.5f))
                    {
                        // 路面或桥头定了标高；相邻山坡平滑出的凸起要在路床处切除。
                        elevation[x,z]=Mathf.Min(elevation[x,z],raw[x,z]);
                    }
                    // 材质交界沿用原地形平滑。米制圈画在这一步之后叠加，保持区外的原三角形。
                    elevation[x,z]+=relief[x,z];
                    vertices[z*stride+x].y=elevation[x,z];
                }
            int t=0;
            for (int z=0; z<Cells; z++)
                for (int x=0; x<Cells; x++)
                {
                    int i=z*stride+x;
                    triangles[t++]=i; triangles[t++]=i+stride; triangles[t++]=i+1;
                    triangles[t++]=i+1; triangles[t++]=i+stride; triangles[t++]=i+stride+1;
                }
            collider.sharedMesh=null;
            terrain.Clear(); terrain.vertices=vertices; terrain.colors=colors; terrain.triangles=triangles;
            terrain.SetUVs(0,masks); terrain.SetUVs(1,water);
            terrain.RecalculateNormals(); terrain.RecalculateBounds(); collider.sharedMesh=terrain;
            roads.Build(data,scenery.Blockout);
            Dress(data);
        }

        public void SetArtKit(MapArtKit kit,bool blockout)
        {
            scenery.SetKit(kit,blockout);
            roads.SetGroundArt(kit);
        }
        public void SetTime(float seconds) => material.SetFloat("_SurfaceTime",seconds);
        public void SetRoadShoulder(float metres) => material.SetFloat("_RoadShoulder",metres);

        void Dress(MapData data)
        {
            var pieces = new Pieces();
            foreach(var deck in paintedBridges)
            {
                deck.enabled=false;
                UnityEngine.Object.Destroy(deck.gameObject);
            }
            paintedBridges.Clear();
            scenery.Begin();
            int sites=Mathf.Clamp(Mathf.CeilToInt(Width/1.04f),20,56);
            float unit=Mathf.Clamp(Width/24f,1f,2.8f);
            float density=MapLayout.ForestDensity(data);
            for (int iz=0; iz<sites; iz++)
                for (int ix=0; ix<sites; ix++)
                {
                    // 每个格子单独取种子，局部重画后，选区外物件仍留在原位。
                    var rng = new System.Random(8311 + ix*193 + iz*12011);
                    float x=(ix+.16f+(float)rng.NextDouble()*.68f)*Width/sites-Width/2;
                    float z=(iz+.16f+(float)rng.NextDouble()*.68f)*Width/sites-Width/2;
                    var p=new Vector3(x,HeightLocal(x,z),z);
                    var kind=MapLayout.At(data,new Vector2(x,z),out _);
                    float chance=(float)rng.NextDouble(), scale=.74f+(float)rng.NextDouble()*.58f;
                    float yaw=(float)rng.NextDouble()*360f;
                    int variant=rng.Next(0,32);
                    bool clear=KeepClear(data.topology,new Vector2(x,z),unit);
                    if(clear) continue;
                    switch (kind)
                    {
                        case MapSurface.Forest:
                        case MapSurface.SparseForest:
                            float grove=Mathf.SmoothStep(.06f,1f,Mathf.InverseLerp(.31f,.67f,
                                Mathf.PerlinNoise(32f+x/(2.3f*unit),17f+z/(2.3f*unit))));
                            if(chance < density*grove*(kind==MapSurface.Forest ? 1.14f : .38f))
                            {
                                PlaceTree(data,p,scale,unit,yaw,variant,rng,pieces);
                            }
                            else if (!scenery.Blockout && chance>1f-density*grove*.31f)
                                scenery.Plant(p,scale*unit*.39f,yaw,variant,true);
                            break;
                        case MapSurface.Ridge:
                            if(chance<.55f)
                            {
                                if(scenery.Blockout) pieces.Rock(p,scale*unit,rng);
                                else scenery.Rock(p-Vector3.up*.12f*unit,scale*unit*.78f,yaw,variant);
                            }
                            break;
                        case MapSurface.Shallows:
                            if(!scenery.Blockout && chance<.10f) scenery.Rock(p,scale*unit*.11f,yaw,variant);
                            break;
                        case MapSurface.Ground:
                            if(data.resolution>0 && !scenery.Blockout && chance<density*.10f)
                                scenery.Plant(p,scale*unit*.26f,yaw,variant,true);
                            break;
                    }
                }
            // 没有手绘路线时，沿参考图中的连续桥区生成桥面。
            var visited = new bool[40,40];
            for(int z=0;z<40;z++)
                for(int x=0;x<40;x++)
                {
                    if(visited[x,z]) continue;
                    MapSurface s=CellSurface(data,x,z);
                    if(s!=MapSurface.Bridge) continue;
                    var pending=new Queue<Vector2Int>();
                    pending.Enqueue(new Vector2Int(x,z)); visited[x,z]=true;
                    Vector2 center=Vector2.zero; var samples=new List<Vector2>();
                    while(pending.Count>0)
                    {
                        var q=pending.Dequeue();
                        Vector2 sample=new Vector2((q.x+.5f)*Width/40-Width/2,(q.y+.5f)*Width/40-Width/2);
                        center+=sample; samples.Add(sample);
                        foreach(var offset in Neighbors)
                        {
                            var v=q+offset;
                            if(v.x<0||v.x>=40||v.y<0||v.y>=40||visited[v.x,v.y]||CellSurface(data,v.x,v.y)!=s) continue;
                            visited[v.x,v.y]=true; pending.Enqueue(v);
                        }
                    }
                    center /= samples.Count;
                    var p=new Vector3(center.x,HeightLocal(center.x,center.y),center.y);
                    if(data.topology==null) pieces.Bridge(p,samples,Width,root.transform,paintedBridges);
                }
            if(data.topology?.HasLegacyLandmarks==true)
            {
                foreach(var tower in data.topology.towers)
                {
                    var p=tower.position;
                    pieces.Watchtower(new Vector3(p.x,HeightLocal(p.x,p.y),p.y),tower.team==1,unit*.77f);
                    scenery.AddObstacle(new Vector3(p.x,HeightLocal(p.x,p.y),p.y),
                        unit*.38f,unit*1.44f,(tower.team==0?"蓝塔 ":"红塔 ")+tower.id);
                }
                var blue=data.topology.blueBase;
                var red=data.topology.redBase;
                DressBase(pieces,data,blue,false,unit);
                DressBase(pieces,data,red,true,unit);
            }
            pieces.Apply(modules);
        }

        void DressBase(Pieces pieces,MapData data,Vector2 center,bool red,float unit)
        {
            var top=data.topology;
            var anchor=new Vector3(center.x,HeightLocal(center.x,center.y),center.y);
            pieces.Court(anchor,red,unit);
            // 基地数据标明可到达的院心。亭子只放在车道以外、地图以内的院边，保留演员进场的净空。
            const int directions=24;
            float best=float.NegativeInfinity;
            Vector2 chosen=default;
            float footprint=.72f*unit;
            for(int ring=0;ring<3;ring++)for(int i=0;i<directions;i++)
            {
                float a=i*Mathf.PI*2/directions;
                var p=center+new Vector2(Mathf.Cos(a),Mathf.Sin(a))*((1.18f+ring*.34f)*unit);
                float edge=Width*.5f-Mathf.Max(Mathf.Abs(p.x),Mathf.Abs(p.y));
                if(edge<footprint+.07f)continue;
                var ground=MapLayout.At(data,p,out _);
                if(ground==MapSurface.Water || ground==MapSurface.Shallows || ground==MapSurface.Bridge ||
                    ground==MapSurface.Ridge)continue;
                float clear=LaneClearance(top,p);
                foreach(var tower in top.towers) clear=Mathf.Min(clear,Vector2.Distance(p,tower.position)-unit*.45f);
                if(clear<footprint+.24f)continue;
                float score=Mathf.Min(clear,1.45f*unit)-ring*.18f*unit;
                if(score>best){best=score;chosen=p;}
            }
            if(float.IsNegativeInfinity(best))return;
            var pavilion=new Vector3(chosen.x,HeightLocal(chosen.x,chosen.y),chosen.y);
            pieces.Beacon(pavilion,red,unit*1.13f);
            scenery.AddObstacle(pavilion,footprint,unit*1.74f,red?"红方基地楼阁":"蓝方基地楼阁");
        }

        static float LaneClearance(MapTopology top,Vector2 p)
        {
            float clearance=float.PositiveInfinity;
            foreach(var lane in top.lanes)
            {
                if(lane.points==null)continue;
                for(int i=1;i<lane.points.Length;i++)
                {
                    Vector2 a=lane.points[i-1],v=lane.points[i]-a;
                    float t=Mathf.Clamp01(Vector2.Dot(p-a,v)/Mathf.Max(.0001f,v.sqrMagnitude));
                    clearance=Mathf.Min(clearance,(p-a-t*v).magnitude-lane.width*.5f);
                }
            }
            return clearance;
        }

        static bool KeepClear(MapTopology top,Vector2 p,float scale)
        {
            if(top==null) return false;
            float clearing=scale*1.25f;
            if(top.HasLegacyLandmarks && ((p-top.blueBase).sqrMagnitude<clearing*clearing || (p-top.redBase).sqrMagnitude<clearing*clearing)) return true;
            foreach(var tower in top.towers)
                if((p-tower.position).sqrMagnitude<scale*scale*.74f) return true;
            return LaneClearance(top,p)<scale*.42f;
        }

        static readonly Vector2Int[] Neighbors={Vector2Int.up,Vector2Int.down,Vector2Int.left,Vector2Int.right};
        MapSurface CellSurface(MapData data,int x,int z) =>
            MapLayout.At(data,new Vector2((x+.5f)*Width/40-Width/2,(z+.5f)*Width/40-Width/2),out _);

        public void Dispose()
        {
            surfaceBoundary.Dispose();
            UnityEngine.Object.Destroy(root);
            UnityEngine.Object.Destroy(terrain); UnityEngine.Object.Destroy(modules); UnityEngine.Object.Destroy(material);
            UnityEngine.Object.Destroy(structures); scenery.Dispose(); roads.Dispose();
        }

        sealed class Pieces
        {
            readonly List<Vector3> vertices=new List<Vector3>();
            readonly List<Color> colors=new List<Color>();
            readonly List<int> indices=new List<int>();

            void Shape(Vector3 p, float wide, float deep, float angle, float[] heights, float[] radii, Color c, int sides)
            {
                int first=vertices.Count;
                for(int k=0;k<heights.Length;k++)
                    for(int j=0;j<sides;j++)
                    {
                        float a=angle+j*Mathf.PI*2/sides;
                        vertices.Add(p+new Vector3(wide*radii[k]*Mathf.Cos(a),heights[k],deep*radii[k]*Mathf.Sin(a)));
                        colors.Add(new Color(c.r*(.92f+.08f*k),c.g*(.92f+.08f*k),c.b*(.92f+.08f*k),c.a));
                    }
                for(int k=0;k<heights.Length-1;k++)
                    for(int j=0;j<sides;j++)
                    {
                        int a=first+k*sides+j,b=first+k*sides+(j+1)%sides;
                        indices.Add(a); indices.Add(a+sides); indices.Add(b);
                        indices.Add(b); indices.Add(a+sides); indices.Add(b+sides);
                    }
                int last=first+(heights.Length-1)*sides;
                for(int j=1;j<sides-1;j++) {indices.Add(last); indices.Add(last+j+1);indices.Add(last+j);}
            }

            public void Tree(Vector3 p,float s,System.Random rng)
            {
                float turn=(float)rng.NextDouble()*6.2f;
                Shape(p,.065f*s,.07f*s,turn,new[]{-.04f,.7f*s},new[]{1f,.65f},new Color(.24f,.19f,.14f,.12f),6);
                float hue=(float)rng.NextDouble();
                Color c=Color.Lerp(new Color(.13f,.24f,.17f,.15f),new Color(.26f,.37f,.21f,.18f),hue);
                for(int n=0;n<3;n++)
                {
                    float a=turn+n*2.15f;
                    Vector3 shift=new Vector3(Mathf.Cos(a)*.16f*s,(.40f+n*.15f)*s,Mathf.Sin(a)*.16f*s);
                    Shape(p+shift,.39f*s,.33f*s,a,new[]{0f,.23f*s,.42f*s,.49f*s},new[]{.55f,1f,.72f,.12f},c,7);
                }
            }

            public void Rock(Vector3 p,float s,System.Random rng)
            {
                float turn=(float)rng.NextDouble()*6f;
                Color c=Color.Lerp(new Color(.28f,.30f,.27f,.20f),new Color(.53f,.50f,.40f,.25f),(float)rng.NextDouble());
                Shape(p,.40f*s,.26f*s,turn,new[]{-.11f*s,.09f*s,.31f*s,.36f*s},new[]{.72f,1f,.77f,.44f},c,6);
            }

            public void Beacon(Vector3 p,bool red,float scale)
            {
                int first=vertices.Count;
                Color stone=new Color(.57f,.55f,.46f,.24f);
                Color wood=red ? new Color(.48f,.17f,.11f,.19f):new Color(.19f,.27f,.33f,.22f);
                Color roof=red ? new Color(.55f,.19f,.105f,.33f) :new Color(.12f,.32f,.42f,.34f);
                Color trim=new Color(.77f,.59f,.28f,.41f);
                Shape(p,.72f,.72f,Mathf.PI*.25f,new[]{-.05f,.09f,.12f,.22f,.25f},new[]{1f,1f,.84f,.84f,.75f},stone,4);
                for(int x=-1;x<=1;x+=2) for(int z=-1;z<=1;z+=2)
                    Shape(p+new Vector3(x*.27f,0,z*.27f),.055f,.055f,0,new[]{.24f,.86f},new[]{1f,.85f},wood,8);
                Shape(p,.54f,.54f,Mathf.PI*.25f,new[]{.79f,.85f,.91f},new[]{.84f,1f,.85f},trim,4);
                Shape(p,.68f,.68f,Mathf.PI*.25f,new[]{.84f,.9f,1.01f,1.23f},new[]{.99f,1f,.62f,.24f},roof,4);
                Shape(p,.25f,.25f,Mathf.PI*.25f,new[]{1.20f,1.32f,1.48f},new[]{1f,.75f,.17f},roof,4);
                Shape(p,.06f,.06f,0,new[]{1.43f,1.51f,1.65f},new[]{.7f,1f,.05f},trim,8);
                for(int v=first;v<vertices.Count;v++) vertices[v]=p+(vertices[v]-p)*scale;
            }

            public void Court(Vector3 p,bool red,float scale)
            {
                Color trim=red ? new Color(.66f,.30f,.18f,.20f):new Color(.22f,.44f,.56f,.20f);
                int first=vertices.Count;
                for(int i=0;i<32;i++)
                {
                    float a=i*Mathf.PI*2f/32;
                    Vector3 side=new Vector3(Mathf.Cos(a),0,Mathf.Sin(a))*scale;
                    vertices.Add(p+side*.85f+Vector3.up*.015f);colors.Add(trim);
                    vertices.Add(p+side*1.02f+Vector3.up*.015f);colors.Add(trim);
                }
                for(int i=0;i<32;i++)
                {
                    int a=first+i*2,b=first+(i+1)%32*2;
                    indices.Add(a);indices.Add(b);indices.Add(a+1);
                    indices.Add(b);indices.Add(b+1);indices.Add(a+1);
                }
            }

            public void Watchtower(Vector3 p,bool red,float scale)
            {
                int first=vertices.Count;
                var block=new Color(.55f,.55f,.49f,.27f);
                var metal=new Color(.78f,.62f,.33f,.38f);
                var team=red ? new Color(.69f,.18f,.10f,.25f):new Color(.13f,.38f,.62f,.30f);
                float corner=Mathf.PI/4f;
                Shape(p,.50f,.50f,corner,new[]{-.035f,.12f,.19f,.30f,.38f},new[]{1f,1f,.80f,.80f,.65f},block,4);
                Shape(p,.34f,.34f,corner,new[]{.30f,.51f,1.10f,1.20f},new[]{1f,.82f,.67f,.97f},block,4);
                Shape(p,.37f,.37f,corner,new[]{.61f,.66f,.70f},new[]{.84f,.87f,.79f},team,4);
                Shape(p,.44f,.44f,corner,new[]{1.16f,1.25f,1.31f},new[]{.90f,1f,.80f},metal,4);
                Shape(p,.32f,.32f,corner,new[]{1.25f,1.40f,1.58f},new[]{.88f,.67f,.40f},team,4);
                Shape(p,.18f,.18f,0,new[]{1.51f,1.68f,2.00f},new[]{.38f,1f,.04f},team,6);
                for(int i=0;i<4;i++)
                {
                    float angle=corner+i*Mathf.PI*.5f;
                    var q=p+new Vector3(Mathf.Cos(angle)*.27f,0f,Mathf.Sin(angle)*.27f);
                    Shape(q,.072f,.072f,angle,new[]{1.26f,1.44f,1.53f},new[]{1f,.80f,.12f},metal,4);
                }
                for(int v=first;v<vertices.Count;v++) vertices[v]=p+(vertices[v]-p)*scale;
            }

            public void Bridge(Vector3 p,List<Vector2> footprint,float mapWidth,Transform parent,List<BoxCollider> supports)
            {
                float xx=0, xz=0, zz=0;
                Vector2 center=new Vector2(p.x,p.z);
                foreach(var sample in footprint)
                {
                    Vector2 d=sample-center;
                    xx+=d.x*d.x; xz+=d.x*d.y; zz+=d.y*d.y;
                }
                float heading=.5f*Mathf.Atan2(2*xz,xx-zz);
                var along=new Vector2(Mathf.Cos(heading),Mathf.Sin(heading));
                var side=new Vector2(-along.y,along.x);
                float margin=mapWidth*.0095f;
                float halfLength=margin,halfWidth=margin;
                foreach(var sample in footprint)
                {
                    halfLength=Mathf.Max(halfLength,Mathf.Abs(Vector2.Dot(sample-center,along))+margin);
                    halfWidth=Mathf.Max(halfWidth,Mathf.Abs(Vector2.Dot(sample-center,side))+margin);
                }
                // 宽阔或不成狭长条的色块先显示为铺木地面，避免横跨大片选区搭出一整张桥面。
                if(halfWidth>mapWidth*.075f || halfLength<halfWidth*1.18f) return;
                Vector3 axis=new Vector3(along.x,0,along.y);
                Vector3 normal=new Vector3(side.x,0,side.y);
                Color wood=new Color(.35f,.25f,.16f,.31f);
                const float plankThickness=.018f;
                // 承重盒与木板的上表面共面。板缝由角色跨过，栏杆不抬高根节点。
                var platform=new GameObject("木桥承重面");
                platform.transform.SetParent(parent,false);
                platform.transform.localPosition=p;
                platform.transform.localRotation=Quaternion.LookRotation(axis,Vector3.up);
                var support=platform.AddComponent<BoxCollider>();
                support.size=new Vector3(2*halfWidth,plankThickness,2*halfLength);
                support.center=Vector3.up*(plankThickness*.5f);
                supports.Add(support);
                int boards=Mathf.Max(2,Mathf.CeilToInt(2*halfLength/.22f));
                for(int i=0;i<boards;i++)
                {
                    Vector3 q=p+((i+.5f)*2/boards-1)*halfLength*axis;
                    Box(q,axis*halfLength/boards*.96f,normal*halfWidth,plankThickness,wood);
                }
                for(int direction=-1;direction<=1;direction+=2)
                {
                    Vector3 basePoint=p+normal*(halfWidth-.055f)*direction;
                    for(int i=0;i<3;i++)
                        Shape(basePoint+axis*halfLength*(i-1)*.91f,.043f,.043f,heading,
                            new[]{.02f,.35f},new[]{1f,.93f},wood,6);
                    Box(basePoint+Vector3.up*.27f,axis*halfLength,normal*.034f,.035f,wood);
                }
            }

            void Box(Vector3 p,Vector3 a,Vector3 b,float h,Color c)
            {
                int first=vertices.Count;
                Vector3[] corners={p-a-b,p-a+b,p+a+b,p+a-b};
                for(int layer=0;layer<2;layer++)
                    for(int i=0;i<4;i++) {vertices.Add(corners[i]+Vector3.up*(h*layer));colors.Add(c);}
                int[] box={4,5,6,4,6,7,0,4,7,0,7,3,1,5,4,1,4,0,2,6,5,2,5,1,3,7,6,3,6,2};
                foreach(int index in box) indices.Add(first+index);
            }

            public void Apply(Mesh mesh)
            {
                mesh.Clear(); mesh.SetVertices(vertices); mesh.SetColors(colors); mesh.SetTriangles(indices,0);
                mesh.RecalculateNormals(); mesh.RecalculateBounds();
            }
        }
    }
}
