using UnityEngine;

public sealed partial class SetDesigner
{
    Mesh terrainMesh;MeshCollider terrainCollider;StageTerrainGrid shownGrid;int shownVersion;
    Material terrainMaterial;
    public bool TerrainHit(Ray ray,out Vector3 point)
    {
        point=Vector3.zero;
        if(!terrainCollider||!terrainCollider.gameObject.activeInHierarchy||!terrainCollider.Raycast(ray,out var hit,500))return false;
        point=hit.point;return true;
    }
    void UpdateTerrain(StageSettings stage)
    {
        if(!StageTerrainGrid.IsLand(stage))return;
        var grid=StageTerrainGrid.Read(stage);if(grid==null)return;
        if(!terrainCollider)
        {
            var land=Child(stageRoot,"导演雕刻的外景地面");terrainMesh=new Mesh{name="外景地形 · 雕刻网格"};stageMeshes.Add(terrainMesh);
            land.gameObject.AddComponent<MeshFilter>().sharedMesh=terrainMesh;
            if(!terrainMaterial){
                terrainMaterial=Own(surface,"外景层岩与砂砾");
                terrainMaterial.SetColor("_Color",new Color(.84f,.81f,.72f));
                terrainMaterial.SetTexture("_MainTex",Resources.Load<Texture2D>("Sets/Surfaces/ShoreGravelColor"));
                terrainMaterial.SetTexture("_NormalMap",Resources.Load<Texture2D>("Sets/Surfaces/ShoreGravelNormal"));
                terrainMaterial.SetTexture("_RoughMap",Resources.Load<Texture2D>("Sets/Surfaces/ShoreGravelRough"));
                terrainMaterial.SetFloat("_MapStrength",1);terrainMaterial.SetFloat("_NormalStrength",.53f);terrainMaterial.SetFloat("_Roughness",.86f);
            }
            land.gameObject.AddComponent<MeshRenderer>().sharedMaterial=terrainMaterial;terrainCollider=land.gameObject.AddComponent<MeshCollider>();shownGrid=null;
        }
        if(shownGrid==grid&&shownVersion==grid.Version)return;
        terrainMesh.vertices=grid.vertices;terrainMesh.uv=grid.uv;
        if(shownGrid==null){
            int cells=StageTerrainGrid.Cells,side=cells+1;var tri=new int[cells*cells*6];
            for(int j=0;j<cells;j++)for(int i=0;i<cells;i++){
                int a=j*side+i,k=(j*cells+i)*6;tri[k]=a;tri[k+1]=a+side;tri[k+2]=a+side+1;
                tri[k+3]=a;tri[k+4]=a+side+1;tri[k+5]=a+1;
            }
            terrainMesh.triangles=tri;
        }
        terrainMesh.RecalculateNormals();terrainMesh.RecalculateTangents();terrainMesh.RecalculateBounds();
        terrainCollider.sharedMesh=null;terrainCollider.sharedMesh=terrainMesh;shownGrid=grid;shownVersion=grid.Version;
    }
    void ReleaseTerrain(){terrainCollider=null;terrainMesh=null;shownGrid=null;}
}

public sealed partial class DirectorApp
{
    public bool TerrainHit(Ray ray,out Vector3 point) => scenery.TerrainHit(ray,out point);
}
