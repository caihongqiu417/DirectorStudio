using System;
using System.Collections.Generic;
using System.IO;
using UnityEngine;

public sealed partial class DirectorApp : MonoBehaviour
{
    public DirectorProject Project { get; private set; }
    public int Frame { get; private set; }
    public int Revision {get; private set;}
    public bool Playing { get; private set; }
    public StagePlayback Stage { get; private set; }
    public string Status { get; private set; } = "";
    public string ProjectPath { get; private set; }
    // 预演和电影导出共用片场求值，不能同时启动会接管相机或场景的操作。
    public bool Exporting => output != null || master!=null || PlayblastBusy || RouteRehearsing;
    public int ExportWidth = 1280, ExportHeight = 720;

    private StudioLighting studioLighting;
    private SetDesigner scenery;
    private FilmLookPass filmStyle;
    private FightEffects fightEffects;
    private DirectorAudio audioPlayer;
    private readonly NativeFiles picker=new NativeFiles();
    private FilmExport output;
    private DirectorProject outputSnapshot;
    private int outputReturnFrame;
    private string outputFile;
    private double playStart;
    private readonly List<string> undo = new List<string>();
    private readonly List<string> redo = new List<string>();
    private string beforeGesture, gestureName;
    private bool dirty, draftPending;
    private bool commandRender;
    private double draftTime;

    private void Awake()
    {
        Application.runInBackground = true;
        Application.targetFrameRate = 60;
        Directory.CreateDirectory(ProjectFiles.Documents);
        scenery = gameObject.AddComponent<SetDesigner>();
        studioLighting=gameObject.AddComponent<StudioLighting>();
        Stage = gameObject.AddComponent<StagePlayback>();
        filmStyle=Stage.FilmCamera.gameObject.AddComponent<FilmLookPass>();
        fightEffects=new GameObject("对战特效").AddComponent<FightEffects>();fightEffects.transform.SetParent(transform,false);
        audioPlayer = new DirectorAudio(gameObject);
        audioPlayer.extra=doc=>Stage.FightSounds(doc);
        if (GetComponent<AudioListener>() == null) gameObject.AddComponent<AudioListener>();
        SetProject(new DirectorProject(), null);
        var args = Environment.GetCommandLineArgs();
        for (int i=1; i<args.Length; i++)
        {
            if(args[i].EndsWith(".directorpack",StringComparison.OrdinalIgnoreCase)&&File.Exists(args[i])){OpenPackagePath(args[i]);break;}
            if (args[i].EndsWith(".director",StringComparison.OrdinalIgnoreCase) && File.Exists(args[i]))
            { OpenPath(args[i]); break; }
        }
        // 打开源工程时可直接定位到动态回放里记下的帧，供导演复拍或图形调试器复查。
        int frameArg=Array.IndexOf(args,"--frame");
        if(ProjectPath!=null && frameArg>=0 && frameArg+1<args.Length && int.TryParse(args[frameArg+1],out int requestedFrame))
            Seek(requestedFrame);
        if(TryCommandCloth(args)||TryCommandPropVisibility(args)||TryCommandCarryReview(args))return;
        // 从空工程排出示范对战并导出影片：--fight-demo 输出.mp4 [--save 工程.director]
        int demo=Array.IndexOf(args,"--fight-demo");
        if(demo>=0 && demo+1<args.Length){
            commandRender=true;FightDemo();
            int keep=Array.IndexOf(args,"--save");if(keep>=0 && keep+1<args.Length)SavePath(args[keep+1]);
            int wide=Array.IndexOf(args,"--width");
            if(wide>=0 && wide+1<args.Length && int.TryParse(args[wide+1],out int w)){ExportWidth=w/2*2;ExportHeight=Mathf.RoundToInt(w/Project.Aspect)/2*2;}
            ExportPath(args[demo+1]);
            if(!Exporting){Debug.LogError(Status);Application.Quit(3);}
            return;
        }
        for (int i=1;i+2<args.Length;i++)
        {
            if (args[i] != "--render" && args[i]!="--trace-movie" && args[i]!="--trace-still" && args[i]!="--exr-sequence" && args[i]!="--animatic" && args[i]!="--pose-contours") continue;
            commandRender=true;
            string source=Path.GetFullPath(args[i+1]);
            if (!string.Equals(ProjectPath,source,StringComparison.OrdinalIgnoreCase))
            { Debug.LogError("无法载入待导出的工程 "+source); Application.Quit(2); return; }
            useDenoise=Array.IndexOf(args,"--no-denoise")<0;
            for(int j=1;j+1<args.Length;j++)
            {
                if(args[j]=="--dump-hdr")hdrFile=Path.GetFullPath(args[j+1]);
                if(args[j]=="--samples" && int.TryParse(args[j+1],out int samples))StillSamples=MovieSamples=Mathf.Clamp(samples,1,4096);
                if(args[j]=="--width" && int.TryParse(args[j+1],out int width))
                {
                    StillWidth=ExportWidth=Mathf.Clamp(width,64,8192)/2*2;
                    StillHeight=ExportHeight=Mathf.Max(2,Mathf.RoundToInt(StillWidth/Project.Aspect)/2*2);
                }
                if(args[j]=="--bounces" && int.TryParse(args[j+1],out int bounces))PathBounces=Mathf.Clamp(bounces,1,12);
            }
            int hi=Array.IndexOf(args,"--height");
            if(hi>=0 && hi+1<args.Length && int.TryParse(args[hi+1],out int h))
                StillHeight=ExportHeight=Mathf.Clamp(h,64,8192)/2*2;
            if(args[i]=="--pose-contours"){
                int ai=Array.IndexOf(args,"--actor"),si=Array.IndexOf(args,"--spacing");
                string actor=ai>=0&&ai+1<args.Length?args[ai+1]:Project.actors.Count>0?Project.actors[0].id:"";
                int span=si>=0&&si+1<args.Length&&int.TryParse(args[si+1],out var gap)?Mathf.Clamp(gap,1,Project.fps):4;
                try{
                    var sheet=PoseContours(actor,span);
                    try{SavePictureBytes(args[i+2],sheet.EncodeToPNG());}finally{Destroy(sheet);}
                    Application.Quit(0);
                }catch(Exception e){Debug.LogError(e.Message);Application.Quit(3);}
                return;
            }
            if(args[i]=="--trace-still"){commandStill=true;TraceStillTo(args[i+2],StillWidth,StillHeight);}
            else if(args[i]=="--trace-movie")ExportTracedPath(args[i+2]);
            else if(args[i]=="--exr-sequence")ExportMasterPath(args[i+2]);
            else if(args[i]=="--animatic")ExportAnimatic(args[i+2]);
            else ExportPath(args[i+2]);
            if (!Exporting&&!Tracing) { Debug.LogError(Status); Application.Quit(3); }
            return;
        }
        gameObject.AddComponent<DirectorDesk>();
    }

    public void NewProject()
    {
        if (Exporting) return;
        Run(() => {
            ArchiveIfDirty();
            SetProject(new DirectorProject(), null);
            Status = "已新建空工程";
        });
    }

    public void Save()
    {
        if (Exporting) return;
        if (string.IsNullOrEmpty(ProjectPath)) SaveAs(); else SavePath(ProjectPath);
    }

    public void SaveAs()
    {
        if (Exporting) return;
        Run(() => {
            picker.Choose("保存剧情工程","导演工程","director",true,WorkingDirectory(),SafeTitle()+".director",SavePath);
        });
    }

    public void SavePath(string path)
    {
        if (Exporting) return;
        Run(() => {
            path = Path.GetFullPath(path);
            ProjectFiles.Save(Project, path, ProjectPath);
            ProjectPath = path;
            dirty = draftPending = false;
            Status = "已保存　"+Path.GetFileName(path);
        });
    }

    public void Open()
    {
        if (Exporting) return;
        Run(() => {
            picker.Choose("打开剧情工程或作品包","导演工程和可编辑作品包","director;directorpack",false,WorkingDirectory(),"",OpenPath);
        });
    }

    public void OpenPath(string path)
    {
        if (Exporting) return;
        if(string.Equals(Path.GetExtension(path),".directorpack",StringComparison.OrdinalIgnoreCase)){OpenPackagePath(path);return;}
        Run(() => {
            path = Path.GetFullPath(path);
            var project = ProjectFiles.Read(path);
            ArchiveIfDirty();
            SetProject(project,path);
            Status = "已打开　"+Path.GetFileName(path);
        });
    }

    public void RecoverDraft()
    {
        if (Exporting) return;
        if (!File.Exists(ProjectFiles.Draft)) { Status="还没有可恢复的草稿"; return; }
        Run(() => {
            var doc = ProjectFiles.Read(ProjectFiles.Draft);
            ArchiveIfDirty();
            SetProject(doc,ProjectFiles.Draft);
            ProjectPath = null;
            // 草稿目录里的独立音频进入当前会话，另存到任何位置都能解析。
            foreach (var c in doc.dialogue)
                if (!string.IsNullOrEmpty(c.audio)) ProjectFiles.ImportWav(ProjectFiles.ResolveMedia(c.audio,ProjectFiles.Draft));
            LookReferences.CacheProject(doc,ProjectFiles.Draft);
            BoardMedia.Cache(doc,ProjectFiles.Draft);
            MarkDirty(); Status="已恢复草稿，可以另存为新工程";
        });
    }

    public void AttachAudio(DialogueCue cue)
    {
        if (Exporting || cue == null) return;
        Run(() => {
            picker.Choose("为这句对白选声音","WAV 音频","wav",false,WorkingDirectory(),"",file => {
            string uri=ProjectFiles.ImportWav(file);
            var sound=DirectorAudio.ReadFile(file);
            Edit("配音", () => {
                if(cue.audio!=uri)cue.audioCredit="";
                cue.audio=uri;
                cue.length=Math.Max(1,(int)Math.Ceiling(sound.Frames*(double)Project.fps/sound.rate));
                Project.duration=Math.Max(Project.duration,cue.start+cue.length);
            });
            });
        });
    }

    public void Edit(string label, Action change)
    {
        if(RouteRehearsing)CancelRouteRehearsal(routePlayblast);
        if (Exporting) return;
        if (beforeGesture != null) EndDrag();
        StopPlayback();
        string previous=JsonUtility.ToJson(Project);
        try { change(); }
        catch (Exception e) { Restore(previous); Status=e.Message; return; }
        Commit(previous,label);
    }

    public void BeginDrag(string label)
    {
        if(RouteRehearsing)CancelRouteRehearsal(routePlayblast);
        if (Exporting || beforeGesture != null) return;
        StopPlayback(); beforeGesture=JsonUtility.ToJson(Project); gestureName=label;
    }

    public void PreviewDrag()
    {
        if (beforeGesture == null)return;
        scenery.InvalidateCloth();Stage.InvalidateWalkingRoutes();Stage.InvalidateCombat();
        Evaluate();
    }

    public void EndDrag()
    {
        if (beforeGesture == null) return;
        string before=beforeGesture; beforeGesture=null;
        Commit(before,gestureName);
    }

    private void Commit(string previous, string label)
    {
        if (JsonUtility.ToJson(Project) == previous) return;
        undo.Add(previous);
        if (undo.Count>100) undo.RemoveAt(0);
        redo.Clear();
        UseProjectCanvas();
        scenery.InvalidateCloth();
        Stage.Prepare(Project);
        Evaluate();
        MarkDirty(); Status=label;
    }

    public void Undo() { StepHistory(undo,redo,"已撤销"); }
    public void Redo() { StepHistory(redo,undo,"已重做"); }
    private void StepHistory(List<string> from,List<string> to,string label)
    {
        if(RouteRehearsing)CancelRouteRehearsal(routePlayblast);
        if (Exporting || from.Count==0) return;
        StopPlayback(); beforeGesture=null;
        int n=from.Count-1; to.Add(JsonUtility.ToJson(Project));
        Restore(from[n]); from.RemoveAt(n); MarkDirty(); Status=label;
    }

    private void Restore(string snapshot)
    {
        DiscardPlayblast();
        reviewOwner=null;
        EndCombatRehearsal();
        CancelCloth();
        CancelModelImport();
        Project=JsonUtility.FromJson<DirectorProject>(snapshot);
        MotionBvhMedia.Retain(Project);
        UseProjectCanvas();
        Stage.Prepare(Project); Evaluate();
    }

    private void SetProject(DirectorProject project,string path)
    {
        DiscardPlayblast();
        reviewOwner=null;
        EndCombatRehearsal();
        CancelBvh();MotionBvhMedia.Retain(project);
        CancelCloth();
        StopPlayback();
        InvalidateTrace(); CancelLookJob(); CancelModelImport(); referenceKey=null;
        audioPlayer.Clear(); undo.Clear(); redo.Clear();
        dirty=draftPending=false; beforeGesture=null;
        Project=project; ProjectPath=path; Frame=0;Revision++;
        // 一次性迁移：导入模型的材质统一改为融入片场光（PBR）。
        // 受光方式开关已从界面移除，老工程里存过「自带材质（自发光）」的演员在此统一改成受光。
        if (Project.actors != null)
            foreach (var actor in Project.actors)
                if (actor.portrait != null) actor.portrait.sceneLighting = true;
        UseProjectCanvas();
        filmStyle.UseProject(path);
        Stage.Prepare(Project);
        Evaluate();
    }

    private void MarkDirty()
    {
        InvalidateTrace();
        Revision++;dirty=draftPending=true; draftTime=Time.realtimeSinceStartupAsDouble+1.5;
    }

    private void ArchiveIfDirty()
    {
        if (!dirty) return;
        string file=Path.Combine(Path.GetDirectoryName(ProjectFiles.Draft),
            SafeTitle()+"-"+DateTime.Now.ToString("yyyyMMdd-HHmmss-fff")+".director");
        ProjectFiles.Save(Project,file,ProjectPath);
    }

    private void StopPlayback() { Playing=false;combatPlayEnd=-1; audioPlayer?.Stop(); }
    public void TogglePlay()
    {
        if(PlayblastBusy||(!RouteRehearsing&&Exporting)||(RouteRehearsing&&!PlayblastReady))return;
        if (Playing) { StopPlayback(); return; }
        InvalidateTrace();
        if(RouteRehearsing){
            if(Frame>=routePlayblast.end)Frame=routePlayblast.start;
        }else if(Reviewing){
            if(Frame<ReviewIn||Frame>=ReviewOut)Frame=ReviewIn;
        }else if(InCombatRehearsal){
            if(Frame<rehearsalCue.start||Frame>=rehearsalEnd)Frame=rehearsalCue.start;
            combatPlayEnd=rehearsalEnd;
        }
        else if (Frame>=Project.duration-1) Frame=0;
        Playing=true;ReviewSkipped=0;AlignPlaybackClock();
        Evaluate();
    }
    public void Seek(int frame)
    {
        if(RouteRehearsing&&(!PlayblastReady||frame<routePlayblast.start||frame>routePlayblast.end))CancelRouteRehearsal(routePlayblast);
        if(PlayblastBusy||(!RouteRehearsing&&Exporting)||(RouteRehearsing&&!PlayblastReady))return;
        if(WatchingPlayblast&&(frame<playblast.first||frame>playblast.last))SwitchPlayblast(false);
        if (frame!=Frame) InvalidateTrace();
        StopPlayback(); Frame=Mathf.Clamp(frame,0,Math.Max(0,Project.duration-1)); Evaluate();
    }

    private void Evaluate()
    {
        Frame=Mathf.Clamp(Frame,0,Math.Max(0,Project.duration-1));
        if(WatchingPlayblast)playblast.Read(Frame);else EvaluateScene(Project,Frame);
        audioPlayer.Sync(playblastSuggestion!=null&&RouteRehearsing?playblastSuggestion:Project,ProjectPath,Frame,
            Playing&&!(WatchingPlayblast&&ReviewEveryFrame),PlayRate);
    }

    private void EvaluateScene(DirectorProject doc,int frame)
    {
        scenery.Evaluate(doc,frame);
        EvaluateFinishes(doc);
        PropPhysics.Apply(doc,frame,scenery);
        Stage.Evaluate(doc,frame,scenery.PropTransform,scenery.TryGetContactAnchor);
        scenery.ApplyCombatEffects(doc,Stage,frame);
        fightEffects.Evaluate(doc,Stage,filmStyle,frame);
        scenery.ApplyCloth(doc,frame);
        studioLighting.Evaluate(doc,frame);
        filmStyle.SelectLook(doc.LookAt(frame));
        // 道具/技能轨的眼睛：隐藏所有道具与战斗特效。
        foreach(var p in doc.props)
        {
            var t=scenery.PropTransform(p.id);
            if(t!=null && t.gameObject.activeSelf==doc.hideFx)t.gameObject.SetActive(!doc.hideFx);
        }
        if(fightEffects!=null && fightEffects.gameObject.activeSelf==doc.hideFx)fightEffects.gameObject.SetActive(!doc.hideFx);
    }

    private void Update()
    {
        PollPackage();
        if (picker.Open) Run(picker.Poll);
        PollLook(); PollModel();PollCloth();PollBvh();
        if(RouteRehearsing&&Tracing)CancelRouteRehearsal(routePlayblast);
        PollRouteSolve();
        if (Tracing) { Run(AdvanceTrace); return; }
        if (master!=null) { Run(AdvanceMaster); return; }
        if(AdvancePlayblast())return;
        if (output!=null) { Run(WriteOutputFrame); return; }
        if (!RouteRehearsing && draftPending && Time.realtimeSinceStartupAsDouble>draftTime)
        {
            draftPending=false;
            Run(() => ProjectFiles.Save(Project,ProjectFiles.Draft,ProjectPath));
        }
        if (!Playing) return;
        AdvancePlayback();
    }

    public void Export()
    {
        if (Exporting) return;
        Run(() => {
            picker.Choose("导出带声音的影片","MP4 影片","mp4",true,WorkingDirectory(),SafeTitle()+".mp4",ExportPath);
        });
    }

    public void ExportPath(string file)
    {
        if (Exporting) return;
        Run(() => {
            StopPlayback(); EndDrag(); outputReturnFrame=Frame;
            outputSnapshot=JsonUtility.FromJson<DirectorProject>(JsonUtility.ToJson(Project));
            outputFile=Path.GetFullPath(file);
            Directory.CreateDirectory(Path.GetDirectoryName(outputFile));
            output=new FilmExport(outputFile,ExportWidth,ExportHeight,outputSnapshot.fps);
            Stage.Prepare(outputSnapshot);
            Status="正在导出　0 / "+outputSnapshot.duration;
        });
    }

    private void WriteOutputFrame()
    {
        int f=output.NextFrame;
        if(animaticOutput!=null)output.WriteImage(animaticOutput.Frame(outputSnapshot,ProjectPath,f),outputSnapshot,ProjectPath,audioPlayer);
        else if(outputSnapshot.shutterAngle>1 && outputSnapshot.fight!=null && outputSnapshot.fight.Count>0){
            output.WriteBlurred(Stage.FilmCamera,6,Mathf.Clamp(outputSnapshot.shutterAngle,0,360)/360f,
                sub=>{Stage.fightSubframe=sub;EvaluateScene(outputSnapshot,f);},outputSnapshot,ProjectPath,audioPlayer);
        }
        else {EvaluateScene(outputSnapshot,f);output.Write(Stage.FilmCamera,outputSnapshot,ProjectPath,audioPlayer);}
        Status="正在导出　"+output.NextFrame+" / "+outputSnapshot.duration;
        if (output.NextFrame < outputSnapshot.duration) return;
        output.Finish(outputSnapshot);
        FinishOutput();
        Status="已导出　"+Path.GetFileName(outputFile);
        if (commandRender) { Debug.Log("DIRECTOR_EXPORT "+outputFile); Application.Quit(0); }
    }

    public void CancelExport()
    {
        if(RouteRehearsing||PlayblastBusy){CancelPlayblast();return;}
        if (!Exporting) return;
        if(master!=null){EndMaster("已暂停母版，已写完整的帧可续算。");return;}
        if(tracedMovie)CancelTrace();else FinishOutput(); Status="已取消导出";
    }

    private void FinishOutput()
    {
        var old=output; output=null; outputSnapshot=null;
        animaticOutput?.Dispose();animaticOutput=null;
        try { old?.Dispose(); }
        finally { Stage.Prepare(Project); Frame=outputReturnFrame; Evaluate(); }
    }

    private string SafeTitle()
    {
        string s=Project.title ?? ""; foreach(char c in Path.GetInvalidFileNameChars()) s=s.Replace(c,'_');
        return string.IsNullOrWhiteSpace(s) ? "未命名作品" : s.Trim();
    }
    private string WorkingDirectory() { return ProjectPath==null ? ProjectFiles.Documents : Path.GetDirectoryName(ProjectPath); }
    private void Run(Action operation)
    {
        try { operation(); }
        catch(Exception e)
        {
            if(master!=null)EndMaster("母版已暂停");
            else if (Tracing) CancelTrace();
            if (output!=null) FinishOutput();
            Status=e.Message; Debug.LogWarning("导演片场　"+e);
            if(commandRender) Application.Quit(3);
        }
    }
    private void OnApplicationQuit()
    {
        DiscardPlayblast();
        EndCombatRehearsal();
        StopPackage();
        CancelBvh();
        CancelCloth();
        animaticOutput?.Dispose();animaticOutput=null;
        picker.Dispose(); CancelLipAnalysis(); CancelModelImport(); CancelTrace(); CancelLookJob(); DirectorDenoiser.Release();
        if (output!=null) { output.Dispose(); output=null; }
        if (dirty) Run(() => ProjectFiles.Save(Project,ProjectFiles.Draft,ProjectPath));
    }
}
