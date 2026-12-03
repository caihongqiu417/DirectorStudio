using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Rendering;

internal sealed partial class TraceScene
{
    // 每个槽只分配本组实际使用的层。小道具不会因为远景有一张 4K 贴图而占用同样的空间。
    static readonly int[] MapSizes={256,512,1024,2048,4096};
    readonly RenderTexture[,] mapPages=new RenderTexture[3,5];
    readonly string[] mapNames={"_BasePage","_NormalPage","_RoughPage"};
    readonly int textureLimit;
    long textureBytes;

    void PrepareTexturePages()
    {
        int[] color=FillPages(0,colors,true),normal=FillPages(1,normals,false),rough=FillPages(2,roughness,false);
        float Encoded(float index,int[] ids)=>index<0?-1:ids[(int)index];
        for(int i=0;i<values.Count;i++)
        {
            var m=values[i];m.maps.x=Encoded(m.maps.x,color);m.maps.y=Encoded(m.maps.y,normal);
            m.fiber.z=Encoded(m.fiber.z,rough);m.maps.z=Encoded(m.maps.z,rough);m.extra.x=Encoded(m.extra.x,color);values[i]=m;
        }
        Debug.Log("PT_TEXTURE_PAGES max="+textureLimit+" estimatedMipMiB="+(textureBytes/1048576)+" textures="+TextureCount);
    }

    int[] FillPages(int channel,List<Texture> sources,bool srgb)
    {
        var pages=new List<Texture>[MapSizes.Length];
        for(int i=0;i<pages.Length;i++)pages[i]=new List<Texture>();
        var ids=new int[sources.Count];
        for(int i=0;i<sources.Count;i++)
        {
            var src=sources[i];
            int desired=Math.Min(textureLimit,Math.Max(src.width,src.height)),p=0;
            while(p+1<MapSizes.Length && MapSizes[p]<desired)p++;
            ids[i]=p*2048+pages[p].Count;pages[p].Add(src);
        }
        for(int page=0;page<pages.Length;page++)
        {
            var images=pages[page];int size=images.Count==0?1:MapSizes[page];
            var info=new RenderTextureDescriptor(size,size,RenderTextureFormat.ARGB32,0){
                dimension=TextureDimension.Tex2DArray,volumeDepth=Math.Max(1,images.Count),sRGB=srgb,
                useMipMap=size>1,autoGenerateMips=false};
            var map=new RenderTexture(info){wrapMode=TextureWrapMode.Repeat,filterMode=FilterMode.Trilinear};
            mapPages[channel,page]=map;
            if(!map.Create())throw new InvalidOperationException("无法创建 "+size+" 像素纹理组，可在静帧面板降低贴图上限。");
            textureBytes+=(long)size*size*4*info.volumeDepth*(size>1?4:3)/3;
            for(int i=0;i<images.Count;i++)
            {
                var old=RenderTexture.active;
                var rt=RenderTexture.GetTemporary(size,size,0,RenderTextureFormat.ARGB32,srgb?RenderTextureReadWrite.sRGB:RenderTextureReadWrite.Linear);
                try
                {
                    if(channel==1 && packedNormals.Contains(images[i]))Graphics.Blit(images[i],rt,decodeNormal);
                    else Graphics.Blit(images[i],rt);
                    Graphics.CopyTexture(rt,0,0,map,i,0);
                }
                finally{RenderTexture.active=old;RenderTexture.ReleaseTemporary(rt);}
            }
            if(size>1)map.GenerateMips();
        }
        return ids;
    }
    void BindTexturePages(ComputeShader shader,int kernel)
    {
        for(int c=0;c<3;c++)for(int i=0;i<MapSizes.Length;i++)shader.SetTexture(kernel,mapNames[c]+i,mapPages[c,i]);
    }
    void ReleaseTexturePages()
    {
        foreach(var map in mapPages)if(map!=null){map.Release();UnityEngine.Object.Destroy(map);}
    }
}