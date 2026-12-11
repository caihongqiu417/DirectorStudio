using System;
using UnityEngine;

/* 一次光追工作只持有当前全景的 GPU 质量树。电影切帧复用同一张图，
   改曝光或旋转不改变光源相对亮度；换图才重建，无 GPU→CPU 读回。 */
internal sealed class TraceEnvironment : IDisposable
{
    ComputeBuffer tree;
    ComputeShader builder;
    Texture previous;
    uint revision;
    int width,height;
    internal int Builds {get;private set;}

    static int GridSize(int pixels,int limit)
    {
        int count=1;
        while(count*2<=Math.Min(pixels,limit))count*=2;
        return count;
    }

    internal void Bind(ComputeShader tracer,int kernel,Texture source,bool importance=true)
    {
        if(tree==null || source!=previous || (source && source.updateCount!=revision))
        {
            tree?.Release();tree=null;previous=null;
            width=source?GridSize(source.width,512):1;
            height=source?GridSize(source.height,256):1;
            int leaves=width*height;
            tree=new ComputeBuffer(leaves*2,sizeof(float));
            if(source)
            {
                if(!builder)builder=Resources.Load<ComputeShader>("PathTracing/FilmEnvironmentImportance");
                if(!builder)throw new InvalidOperationException("缺少环境图光照采样着色器。");
                int weigh=builder.FindKernel("Weigh"),reduce=builder.FindKernel("Reduce");
                builder.SetInt("_Width",width);builder.SetInt("_Height",height);
                builder.SetInt("_SourceWidth",source.width);builder.SetInt("_SourceHeight",source.height);
                builder.SetTexture(weigh,"_Panorama",source);builder.SetBuffer(weigh,"_Weights",tree);
                builder.Dispatch(weigh,(width+7)/8,(height+7)/8,1);
                builder.SetBuffer(reduce,"_Weights",tree);
                for(int n=leaves/2;n>0;n/=2)
                {
                    builder.SetInt("_Parents",n);
                    builder.Dispatch(reduce,(n+63)/64,1,1);
                }
                Builds++;revision=source.updateCount;previous=source;
            }
            else tree.SetData(new float[2]);
        }
        tracer.SetInt("_HasEnvironment",source?1:0);
        tracer.SetInt("_UseEnvironmentSampling",source&&importance?1:0);
        tracer.SetInt("_EnvWidth",width);tracer.SetInt("_EnvHeight",height);
        tracer.SetTexture(kernel,"_Environment",source?source:Texture2D.blackTexture);
        tracer.SetBuffer(kernel,"_EnvTree",tree);
    }

    public void Dispose()
    {
        tree?.Release();tree=null;previous=null;
    }
}
