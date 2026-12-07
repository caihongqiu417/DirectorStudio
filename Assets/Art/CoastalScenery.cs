using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Rendering;

public sealed partial class SetDesigner
{
    internal const float CoastHalfWidth=57f;
    const int SandCellsX=176,SandCellsZ=134;
    Vector3[] sandVertices;
    internal bool TrySandSurface(StageSettings stage,Vector3 at,out float y,out Vector3 normal)
    {
        y=0;normal=Vector3.up;
        if(sandVertices==null || stage.set!=currentSet || stage.seed!=currentSeed ||
            Mathf.Abs(at.x)>CoastHalfWidth || at.z< -40 || at.z>32)return false;
        float u=Mathf.Sign(at.x)*Mathf.Pow(Mathf.Abs(at.x)/CoastHalfWidth,1/1.32f);
        int x=Mathf.Clamp(Mathf.FloorToInt((u+1)*.5f*SandCellsX),0,SandCellsX-1);
        int z=Mathf.Clamp(Mathf.FloorToInt((at.z+40)/72*SandCellsZ),0,SandCellsZ-1);
        int i=z*(SandCellsX+1)+x;
        var a=sandVertices[i];var right=sandVertices[i+1];var top=sandVertices[i+SandCellsX+1];var corner=sandVertices[i+SandCellsX+2];
        float fx=(at.x-a.x)/(right.x-a.x),fz=(at.z-a.z)/(top.z-a.z);
        normal=(fz>=fx?Vector3.Cross(top-a,corner-a):Vector3.Cross(corner-a,right-a)).normalized;
        y=a.y-((at.x-a.x)*normal.x+(at.z-a.z)*normal.z)/normal.y;
        return true;
    }
    static Vector3 V(float x,float y,float z) => new Vector3(x,y,z);
    static float Range(System.Random r,float a,float b) => a+(b-a)*(float)r.NextDouble();

    void BuildStage(string set,int seed)
    {
        if(set=="Terrain")return;
        if(set=="Arena"){Arena(seed);return;}
        if(set=="Studio")
        {
            var floor=new SetGeometry();floor.Box(studio,V(0,-.13f,0),V(62,.26f,62));
            floor.Build(Child(stageRoot,"中性摄影棚"),stageMeshes);return;
        }
        var random=new System.Random(seed);
        var sea=new SetGeometry();sea.Quad(ocean,V(-155,-.64f,-155),V(-155,-.64f,155),V(155,-.64f,155),V(155,-.64f,-155));
        Transform water=Child(stageRoot,"海湾");
        sea.Build(water,stageMeshes);water.GetChild(0).gameObject.AddComponent<CoastalReflection>().Bind(ocean);
        Coast(random);
        var pier=new SetGeometry();Dock(pier);
        Boat(pier,V(-9.4f,-.64f,11.5f),55,1,true);
        Boat(pier,V(8.7f,-.64f,17.6f),-57,.79f,true);
        pier.Build(Child(stageRoot,"木栈桥与渔船"),stageMeshes);
        var cabin=new SetGeometry();
        if(set=="Cabin")
        {
            Cabin(cabin);cabin.Build(Child(stageRoot,"守灯人的木屋"),stageMeshes);
            Lamp(stageRoot,V(2.49f,2.54f,1.1f),5.3f,2.6f);
            Lamp(stageRoot,V(-3.3f,1.32f,2.7f),3f,1.1f);
            LanternAssembly(stageRoot,V(2.49f,2.17f,1.1f),.78f,24);
            LanternAssembly(stageRoot,V(-3.4f,.905f,2.7f),.68f,-23);
            ScanInstance(stageRoot,tableModel,tableSkin,0,V(-3.35f,.004f,2.65f),1.52f,1,18);
            ScanInstance(stageRoot,stoolModel,stoolSkin,0,V(-2.40f,.004f,2.51f),.56f,1,11);
            ScanInstance(stageRoot,stoolModel,stoolSkin,0,V(2.58f,.005f,2.66f),.59f,1,-23);
        }
        else
        {
            Harbor(cabin);cabin.Build(Child(stageRoot,"码头灯与遮雨棚"),stageMeshes);
            LanternAssembly(stageRoot,V(-4.11f,1.91f,2.82f),.74f,-27);
            Lamp(stageRoot,V(-4.11f,2.23f,2.82f),4.6f,2.1f);
        }
    }

    float ShoreEdge(float x,float n) => 5.45f+1.0f*Mathf.Sin(x*.28f+n)+.55f*Mathf.Sin(x*.73f-n);
    void Coast(System.Random r)
    {
        const int nx=SandCellsX,nz=SandCellsZ;
        float phase=Range(r,-3,3);
        PlaceCoastalScans(r,phase);
        Vector3[] positions=new Vector3[(nx+1)*(nz+1)];
        Vector2[] uv=new Vector2[positions.Length];
        int[] indices=new int[nx*nz*6];
        // 沙面从片场近处一直伸到礁湾下方的海床，每个交点只保留一个顶点和法线。
        for(int j=0;j<=nz;j++)
        {
            float z=Mathf.Lerp(-40,32,j/(float)nz);
            for(int i=0;i<=nx;i++)
            {
                float u=i*2f/nx-1,x=Mathf.Sign(u)*Mathf.Pow(Mathf.Abs(u),1.32f)*CoastHalfWidth;
                float edge=ShoreEdge(x,phase);
                float tide=Mathf.SmoothStep(0,1,Mathf.InverseLerp(edge-4.0f,edge+2.6f,z));
                float offshore=Mathf.Max(0,z-edge-1.3f);
                float y=-.014f-1.58f*tide-offshore*.145f;
                float height=sandHeight.GetPixelBilinear(x*.49f,z*.49f).r-.5f;
                float outsideStage=Mathf.Clamp01(Mathf.Max(Mathf.Abs(x)-2f,z-.8f));
                y+=height*.13f*outsideStage;
                y+=Mathf.SmoothStep(0,1,Mathf.InverseLerp(4.5f,14,Mathf.Abs(x)))*
                    (1-tide)*Mathf.PerlinNoise(x*.23f+phase,z*.25f+12)*.53f;
                if(currentSet=="Cabin" && Mathf.Abs(x)<4.65f && z<4.65f) y=Mathf.Min(y,-.31f);
                int id=j*(nx+1)+i;positions[id]=V(x,y,z);uv[id]=new Vector2(x,z)*.5f;
                if(i==nx||j==nz)continue;
                int k=(j*nx+i)*6,n=id+nx+1;
                indices[k]=id;indices[k+1]=n;indices[k+2]=n+1;
                indices[k+3]=id;indices[k+4]=n+1;indices[k+5]=id+1;
            }
        }
        sandVertices=positions;
        Mesh mesh=new Mesh{name="从沙岸延伸至海底的连续地表"};
        mesh.vertices=positions;mesh.uv=uv;mesh.triangles=indices;
        mesh.RecalculateNormals();mesh.RecalculateTangents();mesh.RecalculateBounds();stageMeshes.Add(mesh);
        Transform surfaceRoot=Child(stageRoot,"潮间带沙岸");
        surfaceRoot.gameObject.AddComponent<MeshFilter>().sharedMesh=mesh;
        surfaceRoot.gameObject.AddComponent<MeshRenderer>().sharedMaterial=ground;
    }

    StageRain BuildRain(Transform parent,bool indoors,int seed)
    {
        Transform root=Child(parent,"逐帧采样的雨丝");
        var field=root.gameObject.AddComponent<StageRain>();
        Mesh mesh=field.Create(seed,indoors);
        root.gameObject.AddComponent<MeshFilter>().sharedMesh=mesh;stageMeshes.Add(mesh);
        var renderer=root.gameObject.AddComponent<MeshRenderer>();renderer.sharedMaterial=rainMat;
        renderer.shadowCastingMode=ShadowCastingMode.Off;renderer.receiveShadows=false;
        return field;
    }
}
