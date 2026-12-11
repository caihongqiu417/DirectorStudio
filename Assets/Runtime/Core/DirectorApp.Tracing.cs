using System;
using System.IO;
using System.Threading.Tasks;
using UnityEngine.Rendering;
using UnityEngine;

public sealed partial class DirectorApp
{
    public Texture TracePreview => pathDisplay;
    public bool Tracing { get; private set; }
    public float TraceProgress => pathSamples/(float)Math.Max(1,desiredSamples);
    public int TraceFrame { get; private set; } = -1;
    public string TraceStatus { get; private set; } = "";
    public int StillSamples = 64, MovieSamples = 64, PathBounces = 5;
    public int StillWidth = 960, StillHeight = 540;

    private TraceScene pathScene;
    private TraceEnvironment pathEnvironment;
    private ComputeShader tracer;
    private RenderTexture pathAccum, pathDisplay, pathResolved;
    private int pathSamples, desiredSamples, traceKernel, resolveKernel;
    private bool tracedMovie, commandStill;
    private string stillFile, hdrFile;
    private Task<float[]> pendingDenoise;
    private bool useDenoise=true;
    private Material hdrDisplay;
    private Texture2D hdrUpload;
    private string previousSet;
    private int previousSeed;
    private StageTerrain previousTerrain;

    public void TraceStill()
    {
        if(Exporting || Tracing)return;
        Run(() => {
            StopPlayback(); Evaluate();
            tracedMovie=false;
            StartTrace(StillWidth,StillHeight,StillSamples,Project,Frame);
            stillFile=null;
        });
    }

    public void ExportTraced()
    {
        if(Exporting || Tracing)return;
        Run(()=>picker.Choose("路径追踪影片 · MP4","MP4 影片","mp4",true,WorkingDirectory(),SafeTitle()+"-定稿.mp4",ExportTracedPath));
    }

    public void ExportTracedPath(string file)
    {
        if(Exporting || Tracing)return;
        ExportPath(file);
        if(!Exporting)return;
        Run(()=>{
            tracedMovie=true;
            PrepareMovieFrame();
            StartTrace(ExportWidth,ExportHeight,MovieSamples,outputSnapshot,0);
        });
    }

    private static RenderTexture TraceTexture(int width,int height,RenderTextureFormat format)
    {
        var t=new RenderTexture(width,height,0,format,RenderTextureReadWrite.Linear){enableRandomWrite=true};
        if(!t.Create())throw new InvalidOperationException("显卡无法建立路径追踪画幅。");
        return t;
    }
    private void StartTrace(int width,int height,int samples,DirectorProject doc,int frame)
    {
        if(!SystemInfo.supportsComputeShaders)throw new NotSupportedException("这台设备不支持计算着色器路径追踪。");
        ReleaseTrace();
        tracer=Resources.Load<ComputeShader>("PathTracing/FilmLightTransport");
        if(tracer==null)throw new InvalidOperationException("缺少路径追踪着色器。");
        traceKernel=tracer.FindKernel("Trace");resolveKernel=tracer.FindKernel("Resolve");
        Tracing=true;
        pathScene=new TraceScene(master!=null,doc.textureDetail);
        pathAccum=TraceTexture(width,height,RenderTextureFormat.ARGBFloat);
        pathDisplay=TraceTexture(width,height,RenderTextureFormat.ARGBHalf);
        pathResolved=TraceTexture(width,height,RenderTextureFormat.ARGBHalf);
        pathSamples=0;desiredSamples=Mathf.Clamp(samples,1,4096);TraceFrame=frame;
        var stage=doc.StageAt(frame);previousSet=stage.set;previousSeed=stage.seed;previousTerrain=stage.terrain;
        SetupTraceFrame(doc,frame);
    }

    private void SetupTraceFrame(DirectorProject doc,int frame)
    {
        BindShutter(doc,frame,Stage.FilmCamera);
        pathScene.Bind(tracer,traceKernel);
        Texture seaSlopes=scenery.WaveSlopes;
        if(!seaSlopes)seaSlopes=Texture2D.grayTexture;
        tracer.SetTexture(traceKernel,"_SeaSlopes",seaSlopes);
        tracer.SetFloat("_SeaSlopesWidth",seaSlopes.width);
        tracer.SetFloat("_SeaCoastPhase",Shader.GetGlobalFloat("_DirectorCoastPhase"));
        tracer.SetFloat("_SeaCoastHalfWidth",SetDesigner.CoastHalfWidth);
        tracer.SetInt("_Width",pathAccum.width);tracer.SetInt("_Height",pathAccum.height);
        tracer.SetInt("_Bounces",Mathf.Clamp(PathBounces,1,12));tracer.SetInt("_Frame",frame);tracer.SetInt("_Salt",doc.StageAt(frame).seed);
        Texture env=scenery.EnvironmentMap;
        if(pathEnvironment==null)pathEnvironment=new TraceEnvironment();
        pathEnvironment.Bind(tracer,traceKernel,env);
        tracer.SetFloat("_EnvYaw",scenery.EnvironmentYawDegrees);tracer.SetFloat("_EnvExposure",scenery.EnvironmentExposure);
        tracer.SetVector("_SkyTop",RenderSettings.ambientSkyColor.linear);tracer.SetVector("_SkyHorizon",RenderSettings.fogColor.linear);
        tracer.SetTexture(traceKernel,"_Accum",pathAccum);tracer.SetTexture(resolveKernel,"_Accum",pathAccum);tracer.SetTexture(resolveKernel,"_Display",pathResolved);
        var look=doc.LookAt(frame);
        tracer.SetFloat("_AirDensity",look==null?0:Mathf.Clamp01(look.atmosphere)*Mathf.Max(0,look.airDensity));
        tracer.SetVector("_AirLight",RenderSettings.fogColor.linear);
        filmStyle.SelectLook(look);
        Debug.Log("PT_FRAME frame="+frame+" triangles="+pathScene.TriangleCount+" nodes="+pathScene.NodeCount+" textures="+pathScene.TextureCount+" hdri="+(env?env.name:"gradient")+" bounces="+PathBounces+" samples="+desiredSamples);
    }

    private void PrepareMovieFrame()
    {
        int f=output.NextFrame;
        EvaluateScene(outputSnapshot,f);
    }

    private void AdvanceTrace()
    {
        if(pendingDenoise!=null)
        {
            if(!pendingDenoise.IsCompleted)return;
            var completed=pendingDenoise;
            pendingDenoise=null;
            ResolveDenoised(completed.GetAwaiter().GetResult());
            FinishTracedFrame();
            return;
        }
        int gx=(pathAccum.width+7)/8,gy=(pathAccum.height+7)/8;
        // 每次积累使用一个快门时刻，直接光、反射和阴影都读取这个时刻的同一几何。
        tracer.SetFloat("_ShutterTime",Mathf.Repeat(.5f+pathSamples*.61803398875f,1f));
        tracer.SetInt("_Sample",pathSamples);
        tracer.Dispatch(traceKernel,gx,gy,1);
        pathSamples++;
        tracer.SetInt("_Sample",pathSamples);tracer.Dispatch(resolveKernel,gx,gy,1);
        filmStyle.GradeImage(pathResolved,pathDisplay);
        TraceStatus="路径追踪　"+pathSamples+" / "+desiredSamples+" 采样　"+PathBounces+" 次反弹";
        if(tracedMovie)TraceStatus="第 "+(output.NextFrame+1)+" / "+outputSnapshot.duration+" 帧　"+TraceStatus;
        if(master!=null)TraceStatus="EXR 母版 "+(TraceFrame+1)+" / "+masterProject.duration+" 帧　"+TraceStatus;
        Status=TraceStatus;
        if(pathSamples<desiredSamples)return;
        if(useDenoise || master!=null || !string.IsNullOrEmpty(hdrFile))
        {
            int width=pathAccum.width,height=pathAccum.height;
            var rgb=ReadLinearRadiance(width,height);
            if(!string.IsNullOrEmpty(hdrFile))
            {
                var bytes=new byte[checked(rgb.Length*sizeof(float))];
                Buffer.BlockCopy(rgb,0,bytes,0,bytes.Length);
                File.WriteAllBytes(hdrFile,bytes);hdrFile=null;
            }
            if(useDenoise)
            {
                pendingDenoise=Task.Run(()=>DirectorDenoiser.Filter(rgb,width,height));
                TraceStatus="正在为第 "+(TraceFrame+1)+" 帧去噪";Status=TraceStatus;
                return;
            }
            if(master!=null)ResolveDenoised(rgb);
        }
        FinishTracedFrame();
    }

    private float[] ReadLinearRadiance(int width,int height)
    {
        var request=AsyncGPUReadback.Request(pathAccum,0,TextureFormat.RGBAFloat);
        request.WaitForCompletion();
        if(request.hasError)throw new InvalidOperationException("无法读取路径追踪积累的辐亮度。");
        var colors=request.GetData<Color>();
        var result=new float[checked(width*height*3)];
        float inv=1f/pathSamples;
        for(int i=0;i<colors.Length;i++)
        {
            var color=colors[i];
            result[3*i]=color.r*inv;result[3*i+1]=color.g*inv;result[3*i+2]=color.b*inv;
        }
        return result;
    }

    private void ResolveDenoised(float[] rgb)
    {
        int w=pathAccum.width,h=pathAccum.height;
        if(hdrUpload==null)hdrUpload=new Texture2D(w,h,TextureFormat.RGBAFloat,false,true);
        if(hdrDisplay==null)hdrDisplay=new Material(Resources.Load<Shader>("PathTracing/LinearTone"));
        var pixels=hdrUpload.GetRawTextureData<Color>();
        for(int i=0;i<pixels.Length;i++)pixels[i]=new Color(rgb[i*3],rgb[i*3+1],rgb[i*3+2],1);
        hdrUpload.Apply(false,false);
        Graphics.Blit(hdrUpload,pathResolved,hdrDisplay);
        filmStyle.GradeImage(pathResolved,pathDisplay);
    }

    private void FinishTracedFrame()
    {
        if(master!=null){WriteMasterFrame();return;}
        if(!tracedMovie)
        {
            pathScene.Dispose();pathScene=null;pathEnvironment?.Dispose();pathEnvironment=null;Tracing=false;
            TraceStatus="校样完成　"+desiredSamples+" 采样／像素 · "+PathBounces+" 次反弹";Status=TraceStatus;
            if(!string.IsNullOrEmpty(stillFile))
            {
                var file=stillFile;stillFile=null;
                if(Path.GetExtension(file).Equals(".exr",StringComparison.OrdinalIgnoreCase))
                {
                    if(hdrUpload==null)ResolveDenoised(ReadLinearRadiance(pathAccum.width,pathAccum.height));
                    SavePictureBytes(file,hdrUpload.EncodeToEXR(Texture2D.EXRFlags.CompressZIP));
                }
                else SaveTraceImage(file);
                TraceStatus="已导出 "+Path.GetFileName(file)+"　"+pathDisplay.width+" × "+pathDisplay.height;Status=TraceStatus;
                Debug.Log("DIRECTOR_STILL "+file);
                if(commandStill)Application.Quit(0);
            }
            return;
        }
        output.WriteImage(pathDisplay,outputSnapshot,ProjectPath,audioPlayer);
        if(output.NextFrame>=outputSnapshot.duration)
        {
            output.Finish(outputSnapshot);ReleaseTrace();tracedMovie=false;
            FinishOutput();Status="已导出路径追踪影片　"+Path.GetFileName(outputFile);
            if(commandRender) { Debug.Log("DIRECTOR_EXPORT_PT "+outputFile);Application.Quit(0); }
            return;
        }
        PrepareMovieFrame();
        var setting=outputSnapshot.StageAt(output.NextFrame);
        if(setting.set!=previousSet || setting.seed!=previousSeed || (setting.set=="Terrain" && setting.terrain!=previousTerrain) || !pathScene.Refit())
        {
            pathScene.Dispose();pathScene=new TraceScene(false,outputSnapshot.textureDetail);previousSet=setting.set;previousSeed=setting.seed;previousTerrain=setting.terrain;
        }
        TraceFrame=output.NextFrame;pathSamples=0;SetupTraceFrame(outputSnapshot,TraceFrame);
    }
    private void SaveTraceImage(string file)
    {
        var old=RenderTexture.active;
        var converted=RenderTexture.GetTemporary(pathDisplay.width,pathDisplay.height,0,RenderTextureFormat.ARGB32,RenderTextureReadWrite.sRGB);
        var img=new Texture2D(pathDisplay.width,pathDisplay.height,TextureFormat.RGB24,false,false);
        try
        {
            Graphics.Blit(pathDisplay,converted); RenderTexture.active=converted;
            img.ReadPixels(new Rect(0,0,img.width,img.height),0,0,false);
            Directory.CreateDirectory(Path.GetDirectoryName(Path.GetFullPath(file)));
            SavePictureBytes(file,img.EncodeToPNG());
        }
        finally {RenderTexture.active=old;RenderTexture.ReleaseTemporary(converted);Destroy(img);}
    }
    public void CancelTrace()
    {
        if(master!=null){EndMaster("已暂停母版，已写完整的帧可续算。");return;}
        bool movie=tracedMovie;tracedMovie=false;stillFile=null;ReleaseTrace();
        if(movie && output!=null)FinishOutput();
        TraceStatus="校样已关闭";
    }
    private void ReleaseTrace()
    {
        pendingDenoise=null;
        if(RenderTexture.active==pathAccum || RenderTexture.active==pathResolved || RenderTexture.active==pathDisplay)RenderTexture.active=null;
        if(hdrUpload!=null){Destroy(hdrUpload);hdrUpload=null;}
        if(hdrDisplay!=null){Destroy(hdrDisplay);hdrDisplay=null;}
        pathScene?.Dispose();pathScene=null;pathEnvironment?.Dispose();pathEnvironment=null;Tracing=false;TraceFrame=-1;
        if(pathAccum!=null){pathAccum.Release();Destroy(pathAccum);pathAccum=null;}
        if(pathResolved!=null){pathResolved.Release();Destroy(pathResolved);pathResolved=null;}
        if(pathDisplay!=null){pathDisplay.Release();Destroy(pathDisplay);pathDisplay=null;}
    }
    private void InvalidateTrace() { if(!tracedMovie && (Tracing||pathDisplay!=null))ReleaseTrace(); }
}
