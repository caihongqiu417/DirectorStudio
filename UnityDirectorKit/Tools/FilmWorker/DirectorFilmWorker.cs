using System;
using System.Collections.Generic;
using System.IO;
using System.Reflection;
using CinematicDirector;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.Rendering.HighDefinition;

[DefaultExecutionOrder(10000)]
public sealed class DirectorFilmWorker : MonoBehaviour
{
    public Volume volume;
    public Shader lit, terrainBake;
    public Shader[] sourceShaders;
    // HDRP 的正常贴图/裁切关键字来自运行时材质，构建期用代表材质保留对应变体。
    public Material[] materialVariants;

    [Serializable] public class Job { public string project, output; public int width, height, fps, firstFrame, frameCount, samples; }
    [Serializable] class Progress { public string state, message; public int done, total; }
    [Serializable] class Frame
    {
        public int frame, firstIteration, lastIteration, enabledLights, skillTriangles;
        public float seconds, verticalFov, exposureEV;
        public Vector3 camera, angles;
        public Vector3[] actorRoots, actorHands;
    }
    [Serializable] class Report
    {
        public string unity, device, api, source, state, message;
        public bool rayShaders, hdrpRayTracing, sky;
        public int skinnedParts, lights, terrainTextures, projectCast, hardwareMemoryMB, samples;
        public double elapsedSeconds;
        public List<string> conversions = new List<string>();
        public List<Frame> frames = new List<Frame>();
    }

    Job job;
    readonly Report report = new Report();
    readonly System.Diagnostics.Stopwatch timer = new System.Diagnostics.Stopwatch();
    Camera film;
    DirectorWorkbench work;
    FilmMaterials materials;
    RenderTexture buffer;
    Texture2D readback;
    HDRenderPipeline pipeline;
    HDCamera cameraState;
    PathTracing tracing;
    RenderPipeline.StandardRequest renderRequest;
    FieldInfo manager, iteration;
    MethodInfo cameraData;
    int warmup, draws, first, last;
    bool recording, finished, ownsOutput;

    void Start()
    {
        try
        {
            Application.runInBackground = true;
            Application.targetFrameRate = -1;
            QualitySettings.vSyncCount = 0;
            timer.Start();
            string[] args = Environment.GetCommandLineArgs();
            int index = Array.IndexOf(args,"-film-job");
            if (index < 0 || index+1 == args.Length) throw new InvalidDataException("请用导演工作台的「电影渲染」启动。");
            job = JsonUtility.FromJson<Job>(File.ReadAllText(args[index+1]));
            if (job == null || string.IsNullOrEmpty(job.output) || !Path.IsPathRooted(job.output))
                throw new InvalidDataException("输出目录须为完整路径。");
            Directory.CreateDirectory(job.output);
            if (File.Exists(At("report.json")) || File.Exists(At("progress.json")) || Directory.GetFiles(job.output,"*.png").Length != 0)
                throw new IOException("请选择没有影片或既有任务回执的新目录。");
            ownsOutput = true;
            if (job.width <= 0 || job.height <= 0 || job.width > SystemInfo.maxTextureSize || job.height > SystemInfo.maxTextureSize ||
                job.samples < 1 || job.samples > 4096 || job.fps < 1 || job.fps > 120 || job.firstFrame < 0 || job.frameCount < 1 ||
                (long)job.firstFrame+job.frameCount>int.MaxValue)
                throw new InvalidDataException("电影的尺寸、帧段、帧率或取样次数无效。");

            report.unity = Application.unityVersion;
            report.device = SystemInfo.graphicsDeviceName;
            report.api = SystemInfo.graphicsDeviceType.ToString();
            report.hardwareMemoryMB = SystemInfo.graphicsMemorySize;
            report.rayShaders = SystemInfo.supportsRayTracingShaders;
            report.samples = job.samples;
            report.source = Path.GetFileName(job.project);
            if (SystemInfo.graphicsDeviceType != GraphicsDeviceType.Direct3D12 || !report.rayShaders)
                throw new NotSupportedException("这台电脑的图形设备未提供 Direct3D 12 硬件光追。");
            Status("rendering","正在准备工程、材质和路径追踪。");
            work = DirectorWorkbench.Open();
            work.ExternalFrameControl = true;
            foreach (var prefab in Resources.LoadAll<GameObject>("DirectorFilmPlacements"))
                work.Map.RegisterPlacementPrefab(prefab.name,prefab.name,prefab);
            if (!work.TryOpenProject(job.project,out string reason)) throw new InvalidDataException(reason);
            var appearances = new HashSet<string>(work.Cast.AppearanceIds);
            foreach (var actor in work.Cast.Data.actors)
                if (!appearances.Contains(actor.appearance))
                    throw new InvalidDataException("电影组件缺少演员外观："+actor.appearance+"（"+actor.label+"）。");
            foreach (var placed in work.Map.Data.placements)
                if (!work.Map.HasPlacementAsset(placed.assetId))
                    throw new InvalidDataException("电影组件缺少摆件："+placed.assetId+"。");
            foreach (var block in work.Map.Data.referenceBlocks)
                if (!string.IsNullOrEmpty(block.assetId) && !work.Map.HasReferenceBlockModel(block.assetId))
                    throw new InvalidDataException("电影组件缺少体块所用的场景模型："+block.assetId+"。");
            report.projectCast = work.Cast.Performers.Count;
            film = GetComponent<Camera>();
            film.cullingMask = work.ShotCamera.cullingMask;
            film.allowHDR = true;
            buffer = new RenderTexture(job.width,job.height,24,RenderTextureFormat.ARGB32,RenderTextureReadWrite.sRGB);
            if (!buffer.Create()) throw new InvalidOperationException("创建影片缓冲失败。");
            film.targetTexture = buffer;
            // Standalone 的 -batchmode 不推进普通相机渲染。后台与窗口模式都显式画一次同样的请求。
            film.enabled = false;
            renderRequest = new RenderPipeline.StandardRequest {destination=buffer};
            readback = new Texture2D(job.width,job.height,TextureFormat.RGB24,false);
            materials = new FilmMaterials(work,film,volume,lit,terrainBake,report.conversions);
            volume.profile.TryGet(out tracing);
            // 空白 HDRP 配置仍可能自带动态模糊。在只取某一时刻的快门模式中禁止模板叠影。
            volume.profile.Add<MotionBlur>(true).intensity.Override(0f);
            volume.profile.Add<DepthOfField>(true).focusMode.Override(DepthOfFieldMode.Off);
            tracing.enable.Override(true);
            tracing.maximumSamples.Override(job.samples);
            RenderPipelineManager.beginCameraRendering += BeginCamera;
            RenderPipelineManager.endCameraRendering += EndCamera;
        }
        catch (Exception error) { Finish("failed",error.Message,2); }
    }

    void Update()
    {
        if (finished || job == null) return;
        try
        {
            if (File.Exists(At("cancel.request"))) { Finish("cancelled","已取消。已写完的 PNG 保留。",3); return; }
            if (warmup++ < 4) return;
            if (pipeline == null)
            {
                if (!RenderPipeline.SupportsRenderRequest(film,renderRequest))
                    throw new NotSupportedException("当前渲染管线无法向影片贴图提交相机绘制。");
                pipeline = RenderPipelineManager.currentPipeline as HDRenderPipeline;
                if (pipeline == null || !pipeline.rayTracingSupported) throw new NotSupportedException("HDRP 无法启用硬件光追。");
                report.hdrpRayTracing = true;
                // StandardRequest 在 HDRP 17.2 使用 CustomUserHistory0，不能读取屏幕视口的历史栈。
                var channel=typeof(HDCamera).GetNestedType("HistoryChannel",BindingFlags.NonPublic);
                var create=typeof(HDCamera).GetMethod("GetOrCreate",BindingFlags.NonPublic|BindingFlags.Static,
                    null,new[]{typeof(Camera),typeof(int),channel},null);
                cameraState=(HDCamera)create.Invoke(null,new[]{(object)film,0,Enum.Parse(channel,"CustomUserHistory0")});
                // 17.2 没有公开实际积分次数。读取其相机记录，防止把仅渲染过的栅格帧写成光追结果。
                manager = typeof(HDRenderPipeline).GetField("m_SubFrameManager",BindingFlags.Instance|BindingFlags.NonPublic);
                cameraData = manager.FieldType.GetMethod("GetCameraData",BindingFlags.Instance|BindingFlags.NonPublic|BindingFlags.Public);
                iteration = cameraData.ReturnType.GetField("currentIteration");
                StartFrame();
                return;
            }
            if (draws > job.samples+12) throw new InvalidOperationException("HDRP 没有完成该帧要求的路径取样。");
            if (last < job.samples || !pipeline.IsFrameCompleted(cameraState))
            {
                RenderPipeline.SubmitRenderRequest(film,renderRequest);
                return;
            }
            if (first != 1 || !cameraState.volumeStack.GetComponent<PathTracing>().enable.value)
                throw new InvalidOperationException("无法确认 HDRP 从第一份路径样本开始了本帧。");
            WriteFrame();
            if (report.frames.Count == job.frameCount) { Finish("completed","电影帧已全部写完。",0); return; }
            StartFrame();
        }
        catch (Exception error) { Finish("failed",error.ToString(),2); }
    }

    void StartFrame()
    {
        int index = job.firstFrame+report.frames.Count;
        work.EvaluateExportFrame(index/(float)job.fps);
        Camera shot = work.ShotCamera;
        film.transform.SetPositionAndRotation(shot.transform.position,shot.transform.rotation);
        film.fieldOfView = shot.fieldOfView;
        film.nearClipPlane = shot.nearClipPlane;
        film.farClipPlane = shot.farClipPlane;
        film.aspect = job.width/(float)job.height;
        materials.Prepare();
        report.sky = materials.HasSky;
        report.terrainTextures = materials.TerrainCount;
        report.skinnedParts = materials.SkinnedParts;
        report.lights = materials.Lights;

        pipeline.ResetPathTracing(cameraState);
        draws = last = 0;
        first = -1;
        Time.captureDeltaTime = 1f/job.fps;
        pipeline.BeginRecording(job.samples,0);
        recording = true;
    }

    void BeginCamera(ScriptableRenderContext context, Camera camera)
    {
        if (recording && camera == film) pipeline.PrepareNewSubFrame();
    }

    void EndCamera(ScriptableRenderContext context, Camera camera)
    {
        if (!recording || camera != film) return;
        try
        {
            ++draws;
            object data = cameraData.Invoke(manager.GetValue(pipeline),new object[]{film.GetInstanceID()});
            last = (int)(uint)iteration.GetValue(data);
            if (first < 0) first = last;
        }
        catch (Exception error) { Finish("failed",error.ToString(),2); }
    }

    void WriteFrame()
    {
        recording = false;
        int index = report.frames.Count;
        var previous = RenderTexture.active;
        RenderTexture.active = buffer;
        try { readback.ReadPixels(new Rect(0,0,job.width,job.height),0,0); readback.Apply(); }
        finally { RenderTexture.active = previous; }
        string destination = At(index.ToString("D6")+".png");
        File.WriteAllBytes(destination+".tmp",readback.EncodeToPNG());
        File.Move(destination+".tmp", destination);
        pipeline.EndRecording();

        var actors = work.Cast.Performers;
        var frame = new Frame {frame=job.firstFrame+index,seconds=(job.firstFrame+index)/(float)job.fps,
            camera=film.transform.position,angles=film.transform.eulerAngles,verticalFov=film.fieldOfView,
            exposureEV=cameraState.volumeStack.GetComponent<Exposure>().fixedExposure.value,
            firstIteration=first,lastIteration=last,enabledLights=materials.EnabledLights,skillTriangles=materials.SkillTriangles,
            actorRoots=new Vector3[actors.Count],actorHands=new Vector3[actors.Count]};
        for (int i=0; i<actors.Count; ++i)
        {
            frame.actorRoots[i] = actors[i].Root.position;
            frame.actorHands[i] = actors[i].Hand.position;
        }
        report.frames.Add(frame);
        Status("rendering","已写入电影帧。");
    }

    string At(string leaf) => Path.Combine(job.output,leaf);
    void Status(string state,string message) => ReplaceJson("progress.json",new Progress{state=state,message=message,done=report.frames.Count,total=job.frameCount});
    void ReplaceJson(string name,object value)
    {
        string path = At(name);
        File.WriteAllText(path+".tmp",JsonUtility.ToJson(value,true));
        if (File.Exists(path)) File.Replace(path+".tmp",path,null);
        else File.Move(path+".tmp",path);
    }

    void Finish(string state,string message,int code)
    {
        if (finished) return;
        finished = true;
        RenderPipelineManager.beginCameraRendering -= BeginCamera;
        RenderPipelineManager.endCameraRendering -= EndCamera;
        if (recording) { recording=false; pipeline.EndRecording(); }
        report.state=state; report.message=message; report.elapsedSeconds=timer.Elapsed.TotalSeconds;
        try { if (ownsOutput) { ReplaceJson("report.json",report); Status(state,message); } }
        finally
        {
            if (code != 0) Debug.LogWarning(message);
            Application.Quit(code);
        }
    }
}
