using System;
using System.Collections.Generic;
using UnityEngine;

// 实时相机、路径追踪校样和导出共用此处的节点顺序。一个全屏 Pass 最多绑定一张 3D 表。
public sealed class FilmLookPass : MonoBehaviour
{
    sealed class Lut
    {
        internal Texture3D texture;
        internal Vector3 low, high;
    }
    sealed class Batch
    {
        internal Material material;
        internal readonly Vector4[] ops=new Vector4[16];
        internal int count;
        internal Lut cube;
    }
    readonly List<Batch> batches=new List<Batch>();
    readonly Dictionary<string,Lut> tables=new Dictionary<string,Lut>();
    Shader shader;
    int used;
    string projectPath;
    void Awake(){shader=Resources.Load<Shader>("Looks/FilmGrade");}
    internal void UseProject(string file)
    {
        foreach(var entry in tables.Values)Destroy(entry.texture);
        tables.Clear();projectPath=file;
    }
    Lut GetLut(string key)
    {
        if(tables.TryGetValue(key,out var saved))return saved;
        var data=FilmCube.Parse(FilmCube.ReadFile(FilmCube.Resolve(key,projectPath)));
        var tex=new Texture3D(data.size,data.size,data.size,TextureFormat.RGBAFloat,false);
        tex.wrapMode=TextureWrapMode.Clamp;tex.filterMode=FilterMode.Point;
        tex.SetPixels(data.colors);tex.Apply(false,true);
        var table=new Lut{texture=tex,low=data.low,high=data.high};tables.Add(key,table);
        return table;
    }
    Batch StartBatch()
    {
        if(used==batches.Count)batches.Add(new Batch{material=new Material(shader)});
        var batch=batches[used++];batch.count=0;batch.cube=null;
        return batch;
    }
    internal void SelectLook(FilmLook look)
    {
        used=0;
        post.bloom=look==null?0:Mathf.Clamp(look.bloom,0,4);post.vignette=look==null?0:Mathf.Clamp01(look.vignette);
        post.filmic=look!=null && look.filmic;post.exposure=look==null?1:Mathf.Pow(2,Mathf.Clamp(look.exposureEV,-6,6));
        if(look==null||look.nodes==null)return;
        Batch batch=null;
        for(int i=0;i<look.nodes.Count&&i<16;i++){
            var node=look.nodes[i];
            if(node==null||!node.enabled)continue;
            int op=Array.IndexOf(FilmLook.Kinds,node.kind);if(op<0)continue;
            bool cube=node.kind=="Cube";
            if(cube&&(string.IsNullOrEmpty(node.cube)||node.amount<=0))continue;
            if(batch==null || (cube&&batch.cube!=null))batch=StartBatch();
            if(cube)batch.cube=GetLut(node.cube);
            batch.ops[batch.count++]=new Vector4(op,node.amount,0,0);
        }
        for(int i=0;i<used;i++){
            var b=batches[i];var m=b.material;
            m.SetVectorArray("_Stages",b.ops);m.SetInt("_Count",b.count);
            m.SetColor("_ShadowTint",look.shadow.linear);m.SetColor("_HighlightTint",look.highlight.linear);
            m.SetFloat("_Skin",Mathf.Clamp01(look.protectSkin));
            if(b.cube!=null){
                m.SetTexture("_FilmCube",b.cube.texture);m.SetFloat("_CubeSize",b.cube.texture.width);
                m.SetVector("_CubeMin",b.cube.low);m.SetVector("_CubeMax",b.cube.high);
            }
        }
    }
    internal readonly FilmPost post=new FilmPost();
    void OnRenderImage(RenderTexture src,RenderTexture dst)
    {
        if(!post.Active){GradeImage(src,dst);return;}
        var lens=RenderTexture.GetTemporary(src.width,src.height,0,RenderTextureFormat.DefaultHDR,RenderTextureReadWrite.Linear);
        try{post.Render(src,lens);GradeImage(lens,dst);}
        finally{RenderTexture.ReleaseTemporary(lens);}
    }
    internal void GradeImage(RenderTexture src,RenderTexture dst)
    {
        if(used==0){Graphics.Blit(src,dst);return;}
        var original=RenderTexture.active;
        RenderTexture last=null;
        try{
            for(int i=0;i<used;i++){
                var next=i==used-1?dst:RenderTexture.GetTemporary(src.width,src.height,0,RenderTextureFormat.ARGBFloat,RenderTextureReadWrite.Linear);
                Graphics.Blit(last!=null?last:src,next,batches[i].material,0);
                if(last!=null)RenderTexture.ReleaseTemporary(last);
                last=i==used-1?null:next;
            }
        }finally{
            RenderTexture.active=original;
            if(last!=null)RenderTexture.ReleaseTemporary(last);
        }
    }
    void OnDestroy()
    {
        UseProject(null);post.Dispose();
        foreach(var batch in batches)Destroy(batch.material);
    }
}
