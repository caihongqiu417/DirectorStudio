using System;
using System.Collections.Generic;
using System.IO;
using UnityEngine;
using UnityEngine.SceneManagement;

namespace CinematicDirector
{
    [AddComponentMenu("Cinematic Director/导演工作台")]
    public sealed partial class DirectorWorkbench : MonoBehaviour
    {
        [Tooltip("宿主预留给排演替身的层，工作台打开时其他现存相机临时隐藏该层。")]
        [Range(0,31)] public int previewLayer = 30;
        GameObject stage;
        Scene rehearsal;
        Camera output;
        readonly Dictionary<Camera,int> masks = new Dictionary<Camera,int>();
        MapWorkbench map;
        CastWorkbench cast;
        SkillWorkbench skills;
        LightingWorkbench lighting;
        DirectorLightingGuide lightGuide;
        DirectorCamera lens;
        RenderTexture view;
        DirectorProject project;
        string folder, filePath, status, recordingFolder;
        float cursor;
        int page, recordedFrames;
        bool playing, recording, showProjects;
        Vector2 scroll;
        Vector2[] pageScroll = new Vector2[5];
        Texture2D capture;
        const int Fps = 24;
        const int MovieWidth = 960, MovieHeight = 540;
        readonly string[] pages = { "地图", "演员", "技能", "镜头", "灯光" };
        public static DirectorWorkbench Open() { return new GameObject("导演工作台").AddComponent<DirectorWorkbench>(); }
        public CastWorkbench Cast => cast;
        public MapWorkbench Map => map;
        public LightingWorkbench Lighting => lighting;
        public SkillWorkbench Skills => skills;
        public Camera ShotCamera => output;

        void OnEnable()
        {
            folder = Path.Combine(Application.persistentDataPath, "作品");
            var args = Environment.GetCommandLineArgs();
            var index = Array.IndexOf(args, "-director-workspace");
            if(index >= 0 && index + 1 < args.Length) folder = Path.GetFullPath(args[index+1]);
            Directory.CreateDirectory(folder);
            rehearsal = SceneManager.CreateScene("Director-" + GetInstanceID(), new CreateSceneParameters(LocalPhysicsMode.Physics3D));
            stage = new GameObject("排演场");
            SceneManager.MoveGameObjectToScene(stage, rehearsal);
            foreach(var cam in Camera.allCameras)
            {
                masks[cam] = cam.cullingMask;
                cam.cullingMask &= ~(1 << previewLayer);
            }
            output = Child("导演相机").AddComponent<Camera>();
            output.enabled = false;
            output.cullingMask = 1 << previewLayer;
            output.clearFlags = CameraClearFlags.SolidColor;
            output.backgroundColor = new Color(.098f,.139f,.172f);
            output.nearClipPlane = .07f;
            output.farClipPlane = 220;
            output.allowHDR = true;
            lighting = new LightingWorkbench(stage.transform,previewLayer);
            lighting.AttachSkyCamera(output);
            lightGuide = new DirectorLightingGuide(lighting);
            map = new MapWorkbench(stage.transform);
            map.SetReferenceCamera(output);
            cast = new CastWorkbench(stage.transform){ GroundSurface=map, ContactMap=map };
            map.ReferenceCast=cast;
            skills = new SkillWorkbench(stage.transform);
            skills.SamplePose = cast.SamplePose;
            lens = new DirectorCamera(output) {Cast=cast.Performers};
            map.ApplyReferenceVerticalFov = fov => {
                lens.pose=lens.Sample(cursor,project.cameraKeys).Copy();
                lens.useKeys=false;
                lens.pose.focalLength=Camera.FieldOfViewToFocalLength(fov,DirectorCamera.SensorHeightMm);
                lens.Apply(cursor,project.cameraKeys);
            };
            StartBlank();
        }

        GameObject Child(string label)
        {
            var obj = new GameObject(label);
            obj.transform.SetParent(stage.transform,false);
            obj.layer = previewLayer;
            return obj;
        }

        void StartBlank()
        {
            filePath = null;
            var fresh = new DirectorProject { map=MapData.ForNewMap(), skills=SkillData.CreateDefault(), lighting=LightingData.Empty() };
            BindProject(fresh);
            page = 0;
            status = "空白工程已打开";
        }

        void BindProject(DirectorProject value)
        {
            lightGuide.Reset();
            lighting.Rebuild(value.lighting);
            project = value;
            map.Rebuild(project.map);
            cast.Rebuild(project.cast);
            skills.Rebuild(project.skills);
            lens.pose = project.viewPose != null ? project.viewPose.Copy() : new ShotPose { pitch=58, yaw=0, distance=map.WidthMeters*1.54f, focalLength=30 };
            lens.useKeys = project.viewPose == null ? project.cameraKeys.Count > 0 : project.followCameraTrack;
            cursor = 0;
            playing = false;
        }

        void Update()
        {
            if (!recording && playing)
            {
                cursor = Mathf.Min(project.duration, cursor + Time.unscaledDeltaTime);
                if (cursor >= project.duration) playing = false;
            }
        }

        void LateUpdate()
        {
            if (recording) cursor = (float)recordedFrames / Fps;
            cast.EvaluatePerformance(cursor,map.HeightAt,skills,map.SetTime);
            SetView(recording ? capture.width : MovieWidth, recording ? capture.height : MovieHeight);
            lens.Apply(cursor,project.cameraKeys);
            ApplyLayer(stage.transform);
            output.Render();
            if (recording) WriteFrame();
        }

        void ApplyLayer(Transform parent)
        {
            // 新建的演员、环境物件和特效要在同一次渲染中进入专用层。
            if(parent.gameObject.layer != previewLayer) parent.gameObject.layer = previewLayer;
            for(int i=0; i<parent.childCount; i++) ApplyLayer(parent.GetChild(i));
        }

        void SetView(int width, int height)
        {
            if (view && width == view.width && height == view.height) return;
            if(view) { output.targetTexture = null; view.Release(); Destroy(view); }
            view = new RenderTexture(width, height, 24, RenderTextureFormat.ARGB32) { antiAliasing = 2 };
            view.Create();
            output.targetTexture = view;
        }

        public void SaveProject()
        {
            project.map = map.Data;
            project.lighting = lighting.Data;
            project.cast = cast.Data;
            project.skills = skills.Data;
            project.viewPose = StorePose(lens.pose);
            project.followCameraTrack = lens.useKeys;
            try {
                if (filePath == null)
                {
                    string name = string.IsNullOrWhiteSpace(project.title) ? "排演" : project.title.Trim();
                    foreach(char c in Path.GetInvalidFileNameChars()) name = name.Replace(c,'_');
                    filePath = Path.Combine(folder,name+".director.json");
                    for(int i=2;File.Exists(filePath);++i) filePath=Path.Combine(folder,name+"-"+i+".director.json");
                }
                string next = filePath+".tmp";
                File.WriteAllText(next, JsonUtility.ToJson(project,true));
                if (File.Exists(filePath)) File.Replace(next,filePath,null);
                else File.Move(next,filePath);
                status = "已保存  " + Path.GetFileName(filePath);
            } catch (IOException e) { status = e.Message; } catch (UnauthorizedAccessException e) { status=e.Message; }
        }

        public void OpenProject(string path)
        {
            try {
                var next = JsonUtility.FromJson<DirectorProject>(File.ReadAllText(path));
                if(next == null || next.version != 1 || next.map == null || next.cast == null || next.skills == null || next.cameraKeys == null)
                    throw new InvalidDataException("工程缺少可读取的场景、演员、技能或镜头。");
                BindProject(next);
                filePath = path;
                showProjects = false;
                status = "已打开  " + Path.GetFileName(path);
            } catch(Exception e) { status = e.Message; }
        }

        void StartRecording()
        {
            lightGuide.Reset();
            SaveProject();
            if (filePath == null || !File.Exists(filePath)) return;
            playing = false;
            recordedFrames = 0;
            recordingFolder = Path.Combine(folder,"预演",DateTime.Now.ToString("yyyyMMdd-HHmmss-fff"));
            Directory.CreateDirectory(recordingFolder);
            // 编辑视口保持原来的像素数，录制由同一相机按作品指定的尺寸重新绘制。
            int height = project.outputSize == DirectorFrameSize.UHD2160 ? 2160 :
                project.outputSize == DirectorFrameSize.FullHD1080 ? 1080 : MovieHeight;
            capture = new Texture2D(height*16/9,height,TextureFormat.RGB24,false);
            recording = true;
            status = "正在录制原速排演";
        }

        void WriteFrame()
        {
            var previous = RenderTexture.active;
            RenderTexture.active = view;
            capture.ReadPixels(new Rect(0,0,capture.width,capture.height),0,0);
            capture.Apply(false);
            RenderTexture.active = previous;
            try {
                string name = recordedFrames.ToString("D05") + (project.losslessFrames ? ".png" : ".jpg");
                var bytes = project.losslessFrames ? capture.EncodeToPNG() : capture.EncodeToJPG(90);
                File.WriteAllBytes(Path.Combine(recordingFolder,name),bytes);
            } catch (Exception e) when (e is IOException || e is UnauthorizedAccessException) {
                recording=false; Destroy(capture); capture=null;
                status="录制停在第 "+recordedFrames+" 帧  "+e.Message;
                return;
            }
            ++recordedFrames;
            if (recordedFrames >= Mathf.CeilToInt(project.duration * Fps)) {
                recording = false; Destroy(capture); capture = null;
                FinishTake();
            }
        }

        void OnDisable()
        {
            recording = false;
            StopMovieExport();
            if(capture) Destroy(capture);
            if (skills != null) skills.Dispose();
            if (cast != null) cast.Dispose();
            if (lightGuide != null) lightGuide.Dispose();
            if (lighting != null) lighting.Dispose();
            if (map != null) map.Dispose();
            if(view) { if(output) output.targetTexture=null; view.Release(); Destroy(view); }
            foreach(var entry in masks) if(entry.Key) {
                int bit = 1 << previewLayer;
                entry.Key.cullingMask = (entry.Key.cullingMask & ~bit) | (entry.Value & bit);
            }
            masks.Clear();
            if(rehearsal.IsValid() && rehearsal.isLoaded) SceneManager.UnloadSceneAsync(rehearsal);
            if (skin) Destroy(skin);
            if (font) Destroy(font);
            foreach (var item in surfaces) if(item) Destroy(item);
            surfaces.Clear();
        }
    }
}
