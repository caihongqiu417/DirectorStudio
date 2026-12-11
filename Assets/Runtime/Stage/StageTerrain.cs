using System;
using System.Collections.Generic;
using System.Runtime.CompilerServices;
using UnityEngine;

/* 每个布景切点独立保存地形边界与有序笔触，以米为单位。缓存只持有可重建的采样点。 */
[Serializable]
public sealed class StageTerrain
{
    public float centerX,centerZ=10,width=44,depth=48,baseY=-.12f,relief=1.25f,ridge=3.8f;
    public int seed=17;
    public List<TerrainStamp> strokes=new List<TerrainStamp>();
    public int revision;
}
[Serializable]
public sealed class TerrainStamp
{
    public string operation="raise";
    public float x,z,radius=2,strength=.55f,level;
}

public sealed class StageTerrainGrid
{
    public const int Cells=96;
    public const int Side=Cells+1;
    static readonly ConditionalWeakTable<StageTerrain,StageTerrainGrid> cache=new ConditionalWeakTable<StageTerrain,StageTerrainGrid>();
    public readonly Vector3[] vertices=new Vector3[Side*Side];
    public readonly Vector2[] uv=new Vector2[Side*Side];
    public float minX,minZ,width,depth;
    public int Version {get;private set;}
    float baseY,relief,ridge,centerX,centerZ;int seed,count,revision;bool made;
    public static bool IsLand(StageSettings s) => s!=null && s.set=="Terrain";
    public static StageTerrainGrid Read(StageSettings stage)
    {
        if(!IsLand(stage)||stage.terrain==null)return null;
        var t=stage.terrain;var grid=cache.GetValue(t,_=>new StageTerrainGrid());grid.Update(t);return grid;
    }
    float BaseHeight(float x,float z)
    {
        float u=(x-minX)/width,v=(z-minZ)/depth;
        float sx=(seed%3001)*.047f+4.17f,sz=(seed%599)*.133f+8.5f;
        float noise=Mathf.PerlinNoise(x*.071f+sx,z*.071f+sz);
        float finer=Mathf.PerlinNoise(x*.19f+sx,z*.19f+sz);
        float line=.69f+.11f*Mathf.Sin(u*7.8f+sx)+.055f*Mathf.Sin(u*18.4f+sz);
        float distance=(v-line)/.17f;
        float edge=Mathf.SmoothStep(0,1,Mathf.Clamp01(Mathf.Min(u,1-u,v,1-v)*11));
        return baseY+edge*(relief*(1.4f*(noise-.47f)+.35f*(finer-.5f))+
            ridge*Mathf.Exp(-distance*distance)*( .32f+.68f*noise));
    }
    void Update(StageTerrain t)
    {
        float w=Mathf.Clamp(t.width,6,160),d=Mathf.Clamp(t.depth,6,160);
        int n=t.strokes==null?0:t.strokes.Count;
        bool reset=!made||centerX!=t.centerX||centerZ!=t.centerZ||width!=w||depth!=d||seed!=t.seed||
            baseY!=t.baseY||relief!=t.relief||ridge!=t.ridge||n<count||(n==count&&revision!=t.revision);
        if(!reset&&count==n&&revision==t.revision)return;
        if(reset)
        {
            made=true;width=w;depth=d;centerX=t.centerX;centerZ=t.centerZ;minX=centerX-width*.5f;minZ=centerZ-depth*.5f;
            seed=t.seed;baseY=t.baseY;relief=t.relief;ridge=t.ridge;
            for(int j=0;j<Side;j++)for(int i=0;i<Side;i++)
            {
                float x=minX+i*width/Cells,z=minZ+j*depth/Cells;int k=j*Side+i;
                vertices[k]=new Vector3(x,BaseHeight(x,z),z);uv[k]=new Vector2(x,z)*.39f;
            }
            count=0;
        }
        for(int k=count;k<n;k++)AddStroke(t.strokes[k]);
        count=n;revision=t.revision;Version++;
    }
    void AddStroke(TerrainStamp s)
    {
        if(s==null||s.radius<=0)return;
        int minI=Mathf.Max(0,Mathf.FloorToInt((s.x-s.radius-minX)*Cells/width)),maxI=Mathf.Min(Cells,Mathf.CeilToInt((s.x+s.radius-minX)*Cells/width));
        int minJ=Mathf.Max(0,Mathf.FloorToInt((s.z-s.radius-minZ)*Cells/depth)),maxJ=Mathf.Min(Cells,Mathf.CeilToInt((s.z+s.radius-minZ)*Cells/depth));
        for(int j=minJ;j<=maxJ;j++)for(int i=minI;i<=maxI;i++)
        {
            int k=j*Side+i;var p=vertices[k];float dx=p.x-s.x,dz=p.z-s.z;
            float t=1-Mathf.Sqrt(dx*dx+dz*dz)/s.radius;if(t<=0)continue;
            float falloff=t*t*(3-2*t);
            if(s.operation=="level")p.y=Mathf.Lerp(p.y,s.level,falloff);
            else p.y+=falloff*s.strength*(s.operation=="lower"?-1:1);
            vertices[k]=p;
        }
    }
    public bool Sample(float x,float z,out float y)
    {
        y=0;float gx=(x-minX)*Cells/width,gz=(z-minZ)*Cells/depth;
        if(gx<0||gz<0||gx>Cells||gz>Cells)return false;
        int i=Math.Min(Cells-1,Mathf.FloorToInt(gx)),j=Math.Min(Cells-1,Mathf.FloorToInt(gz));int k=j*Side+i;
        float u=gx-i,v=gz-j,a=vertices[k].y,b=vertices[k+1].y,c=vertices[k+Side].y,d=vertices[k+Side+1].y;
        // 与网格使用相同的左下—右上对角线，避免沿山脊走路时落进双线性插值面。
        y=u>=v?(1-u)*a+(u-v)*b+v*d:(1-v)*a+(v-u)*c+u*d;return true;
    }
    public static void Ground(StageSettings stage,bool follow,ref Vector3 point)
    {
        if(follow&&Read(stage) is StageTerrainGrid grid&&grid.Sample(point.x,point.z,out float y))point.y+=y;
    }
    internal float HighestVertex(float x0,float z0,float x1,float z1)
    {
        if(x1<minX || z1<minZ || x0>minX+width || z0>minZ+depth)return float.NegativeInfinity;
        int a=Mathf.Clamp(Mathf.FloorToInt((x0-minX)*Cells/width),0,Cells);
        int b=Mathf.Clamp(Mathf.CeilToInt((x1-minX)*Cells/width),0,Cells);
        int c=Mathf.Clamp(Mathf.FloorToInt((z0-minZ)*Cells/depth),0,Cells);
        int d=Mathf.Clamp(Mathf.CeilToInt((z1-minZ)*Cells/depth),0,Cells);
        float highest=float.NegativeInfinity;
        // 每个渲染三角形内线性插值的高度不超过它的三个顶点。
        for(int j=c;j<=d;j++)for(int i=a;i<=b;i++)highest=Mathf.Max(highest,vertices[j*Side+i].y);
        return highest;
    }
}
