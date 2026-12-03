using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Rendering;

/* 镜头里一条雨丝用实际的世界坐标记录头尾。预览与路径追踪在各自的相机右方
   展开相同的半宽，屋外的雨可以被演员、屋檐和窗框遮住。 */
public sealed class StageRain : MonoBehaviour
{
    public const float HalfWidth = .013f;
    public int Revision { get; private set; }
    struct Drop { public Vector3 basePoint; public float phase,speed; }
    readonly List<Drop> drops = new List<Drop>();
    readonly List<Vector3> centers = new List<Vector3>();
    readonly List<Vector2> opacity = new List<Vector2>();
    Mesh mesh;
    bool indoors;
    float lastSeconds=float.NaN,lastWind,lastWet;

    public Mesh Create(int seed,bool cabin)
    {
        indoors=cabin;
        var random=new System.Random(seed^9167);
        float Range(float a,float b) => Mathf.Lerp(a,b,(float)random.NextDouble());
        var sides=new List<Vector2>();
        var indices=new List<int>();
        for(int i=0;i<620;i++)
        {
            float x=Range(-13,13),z=Range(-8,17);
            if(cabin && Mathf.Abs(x)<4.15f && z<4f) continue;
            drops.Add(new Drop{basePoint=new Vector3(x,-.66f,z),phase=Range(0,1),speed=Range(0,1)});
            int first=centers.Count;
            for(int k=0;k<4;k++){centers.Add(Vector3.zero);opacity.Add(Vector2.zero);}
            sides.Add(Vector2.left);sides.Add(Vector2.left);sides.Add(Vector2.right);sides.Add(Vector2.right);
            indices.Add(first);indices.Add(first+1);indices.Add(first+2);
            indices.Add(first);indices.Add(first+2);indices.Add(first+3);
        }
        mesh=new Mesh{name="雨丝中心线"};mesh.MarkDynamic();
        mesh.SetVertices(centers);mesh.SetUVs(0,sides);mesh.SetUVs(1,opacity);mesh.SetTriangles(indices,0,false);
        mesh.bounds=new Bounds(new Vector3(0,3.3f,4.5f),new Vector3(34,10,30));
        return mesh;
    }

    public float Alpha(int vertex) => opacity[vertex].x;

    public void Evaluate(float seconds,float wind,float wet)
    {
        if(seconds==lastSeconds && wind==lastWind && wet==lastWet)return;
        lastSeconds=seconds;lastWind=wind;lastWet=wet;
        for(int i=0;i<drops.Count;i++)
        {
            Drop d=drops[i];
            float h=Mathf.Repeat(d.phase-seconds*(.68f+.32f*d.speed),1)*7f;
            Vector3 tail=d.basePoint+new Vector3(h*wind*.21f,h,0);
            Vector3 tip=tail+new Vector3(.02f*wind,.14f+d.phase*.08f,0);
            float alpha=(.17f+.22f*d.phase)*wet*Mathf.Clamp01(wet*2.5f-d.speed);
            // 侧向风可能把原本落在屋外的雨吹到檐下。到达屋顶下沿时按实际位置截去整条雨丝。
            if(indoors && tail.z>=-3.57f && tail.z<=4.69f && tail.y<Mathf.Lerp(4.22f,3f,Mathf.Abs(tail.x)/4.5f)+.02f &&
                tip.x>=-4.53f && tail.x<=4.53f)alpha=0;
            int first=i*4;
            centers[first]=centers[first+3]=tail;centers[first+1]=centers[first+2]=tip;
            Vector2 value=new Vector2(alpha,0);
            for(int k=0;k<4;k++)opacity[first+k]=value;
        }
        mesh.SetVertices(centers,0,centers.Count,MeshUpdateFlags.DontRecalculateBounds);
        mesh.SetUVs(1,opacity);Revision++;
    }
}
