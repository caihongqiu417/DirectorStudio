using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using UnityEngine;

[Serializable]
internal sealed class SceneBoardDraft
{
    public string first="",second="";
    public int rate=5,gap;
    public bool placeFeet=true;
    public List<SceneBoardPanel> panels=new List<SceneBoardPanel>();

    internal SceneBoardPanel Add(ConceptBoard source,int fps)
    {
        var panel=new SceneBoardPanel{id=DirectorProject.Id(),title=source.name,holdFrames=2*fps,
            board=JsonUtility.FromJson<ConceptBoard>(JsonUtility.ToJson(source))};
        panels.Add(panel);
        return panel;
    }
}

[Serializable]
internal sealed class SceneBoardPanel
{
    public string id="",title="",script="",framing="board";
    public int holdFrames;
    public ConceptBoard board;
}

/* 新机位、图板与台词只在导演采用后进入工程。每条记录沿用普通时间线的数据结构。 */
internal sealed class SceneBoardPlan
{
    internal DirectorProject owner,staging;
    internal int revision,start,end;
    internal string draftJson="",issue="";
    internal readonly List<FilmShot> shots=new List<FilmShot>();
    internal readonly List<ConceptBoard> boards=new List<ConceptBoard>();
    internal readonly List<DialogueCue> dialogue=new List<DialogueCue>();
    internal readonly Dictionary<string,List<MoveKey>> moves=new Dictionary<string,List<MoveKey>>();
    internal bool Ready=>issue.Length==0 && shots.Count!=0;
}

public sealed partial class DirectorApp
{
    internal void PickSceneBoardImages(bool folder,Action<ConceptBoard[]> ready)
    {
        if(picker.Open||Exporting)return;
        var owner=Project;
        Run(()=>picker.Choose(folder?"选择含多张分镜 PNG 的文件夹":"加入一张分镜 PNG",folder?"文件夹":"PNG 图像",
            folder?"@folder":"png",false,WorkingDirectory(),"",path=>{
                if(Project!=owner)return;
                ready(ReadSceneBoardImages(path,folder));
            }));
    }

    internal ConceptBoard[] ReadSceneBoardImages(string path,bool folder)
    {
        var files=folder?Directory.GetFiles(path,"*.png").OrderBy(p=>p,StringComparer.OrdinalIgnoreCase).ToArray():new[]{path};
        if(files.Length==0)throw new InvalidDataException("这个文件夹里没有 PNG 图像。");
        var boards=new List<ConceptBoard>();
        foreach(string file in files){
            string image=BoardMedia.Import(file,out int w,out int h);
            var board=new ConceptBoard{name=Path.GetFileNameWithoutExtension(file),image=image,imageWidth=w,imageHeight=h};
            board.Capture(Stage.FilmCamera,Project.canvasWidth,Project.canvasHeight);
            boards.Add(board);
        }
        return boards.ToArray();
    }

    internal int SceneBoardStart()
    {
        bool authored=Project.shots.Count+Project.boards.Count+Project.dialogue.Count+Project.stageCues.Count+
            Project.combatCues.Count+Project.handoffs.Count+Project.contacts.Count+Project.bodyTakes.Count>0 ||
            Project.actors.Any(a=>a.actions.Count+a.path.Count+a.face.Count+a.poses.Count+a.gaze.Count+a.faceCurves.Count>0||
                a.routePlanning!=null&&a.routePlanning.configured) ||
            Project.props.Any(p=>p.motion.Count+p.wear.Count>0||p.physics!=null||p.cloth!=null) ||
            Project.lamps.Any(l=>l.start>0||l.end>0) || Project.stage.weatherKeys?.Count>0;
        return authored?Project.duration:Frame;
    }

    internal SceneBoardPlan PreviewBoardScene(SceneBoardDraft draft)
    {
        int start=SceneBoardStart();
        var plan=new SceneBoardPlan{owner=Project,revision=Revision,start=start,end=start,draftJson=JsonUtility.ToJson(draft)};
        if(draft.panels.Count==0){plan.issue="先加入至少一张分镜图。";return plan;}
        var first=Project.actors.Find(a=>a.id==draft.first);
        var second=Project.actors.Find(a=>a.id==draft.second);
        // 预排走位只改副本。帧靠近旧场结尾时，旧场也要保持原来的停留姿态。
        var marked=new HashSet<string>();
        if(draft.placeFeet)foreach(var p in draft.panels)if(p.board!=null)
            foreach(var foot in p.board.feet)marked.Add(foot.actor);
        var stage=marked.Count==0?Project:Project.PreviewWithActorPaths(marked);
        plan.staging=stage;
        Vector3 axis=Vector3.zero;
        try{
            foreach(var panel in draft.panels){
                int cut=plan.end;
                if(panel.board==null||panel.holdFrames<1||(long)cut+panel.holdFrames>86400)
                    throw new InvalidOperationException("图板需要至少一帧，整份工程上限为 86400 帧。");
                var board=JsonUtility.FromJson<ConceptBoard>(JsonUtility.ToJson(panel.board));
                if(!string.IsNullOrWhiteSpace(panel.script)){
                    var part=DirectorDialogueScript.Preview(Project,first,second,panel.script,true,cut,draft.rate,draft.gap);
                    if(!part.Writable)throw new InvalidOperationException(panel.title+" · "+part.issue);
                    foreach(var line in part.lines){
                        line.id=DirectorProject.Id();
                        line.listener=line.actor==first.id?second.id:first.id;
                        plan.dialogue.Add(line);
                    }
                    plan.end=part.end;
                }
                plan.end=Mathf.Max(cut+panel.holdFrames,plan.end);
                if(draft.placeFeet){
                    foreach(var foot in board.feet){
                        var actor=stage.actors.Find(a=>a.id==foot.actor);
                        if(actor==null||!board.GroundPoint(foot.uv,out var point))
                            throw new InvalidOperationException(panel.title+" 的脚点无法投到地面。请改标记或关闭写入走位。");
                        if(!plan.moves.TryGetValue(actor.id,out var keys)){
                            keys=new List<MoveKey>();plan.moves.Add(actor.id,keys);
                            if(start>0&&!actor.path.Any(m=>m.frame==start-1)){
                                StagePlayback.Route(actor,start-1,out var hold,out float facing);
                                var key=new MoveKey{frame=start-1,position=hold,yaw=facing};
                                actor.path.Add(key);keys.Add(key);
                            }
                        }
                        StagePlayback.Route(actor,cut,out _,out float yaw);
                        var placement=new MoveKey{frame=cut,position=point,yaw=yaw};
                        keys.Add(placement);actor.path.Add(placement);
                    }
                }
                FilmShot shot;
                if(panel.framing=="board"){
                    var forward=board.cameraRotation*Vector3.forward;
                    var up=Mathf.Abs(Vector3.Dot(forward,Vector3.up))>.999f?Vector3.forward:Vector3.up;
                    float roll=Vector3.SignedAngle(Quaternion.LookRotation(forward,up)*Vector3.up,board.cameraRotation*Vector3.up,forward);
                    float focus=board.focus>0?board.focus:Stage.FilmCamera.focusDistance;
                    shot=new FilmShot{id=DirectorProject.Id(),start=cut};
                    shot.keys.Add(new CameraKey{frame=cut,position=board.cameraPosition,aim=board.cameraPosition+forward*focus,
                        focus=focus,focal=board.focal,aperture=board.aperture>0?board.aperture:Stage.FilmCamera.aperture,roll=roll});
                }else{
                    if(first==null||second==null||first==second)throw new InvalidOperationException("双人机位需要选择两位不同的演员。");
                    int framing=Array.IndexOf(new[]{"pair","first","second"},panel.framing);
                    if(framing<0)throw new InvalidOperationException("请选择图板机位、双人全景或角色反打。");
                    EvaluateScene(stage,cut);
                    var film=Stage.FilmCamera;
                    float gate=Mathf.Min(film.sensorSize.y,film.sensorSize.x/Project.Aspect);
                    shot=ConversationCamera(first,second,framing,cut,gate,board.cameraPosition,false,ref axis);
                    var preview=stage.PreviewWithCamera(null,shot);
                    EvaluateScene(preview,cut);
                    // 已画脚点的原图继续使用当时的标定。拍摄反打可以换机位，原图上的脚不应随之移动。
                    if(board.feet.Count==0)board.Capture(film,Project.canvasWidth,Project.canvasHeight);
                }
                board.id=DirectorProject.Id();board.shot=shot.id;board.frame=cut;board.cut=cut;board.separateCut=true;
                shot.name=board.name=string.IsNullOrWhiteSpace(panel.title)?board.name:panel.title.Trim();
                shot.beginsScene=plan.shots.Count==0;
                plan.shots.Add(shot);plan.boards.Add(board);
            }
        }catch(Exception ex){plan.issue=ex.Message;}
        finally{EvaluateScene(Project,Frame);}
        return plan;
    }

    internal Texture2D PreviewSceneBoardCamera(SceneBoardPlan plan,int index)
    {
        var shot=plan.shots[index];
        var stage=plan.staging.PreviewWithCamera(null,shot);
        stage.duration=Mathf.Max(stage.duration,plan.end);
        var photos=CaptureMonitors(1,600,500,i=>EvaluateScene(stage,shot.start));
        return photos!=null&&photos.Count>0?photos[0]:null;
    }

    internal bool ApplyBoardScene(SceneBoardDraft draft,SceneBoardPlan plan)
    {
        if(Exporting||!plan.Ready||plan.owner!=Project||plan.revision!=Revision||plan.draftJson!=JsonUtility.ToJson(draft)||
            plan.start!=SceneBoardStart()){Status="草案或时间线已有改动，请再预览一次。";return false;}
        Edit("按分镜与剧本排入整场",()=>{
            Project.shots.AddRange(plan.shots);Project.boards.AddRange(plan.boards);
            Project.dialogue.AddRange(plan.dialogue);Project.duration=Mathf.Max(Project.duration,plan.end);
            foreach(var move in plan.moves){
                var actor=Project.actors.Find(a=>a.id==move.Key);
                actor.path.AddRange(move.Value);
                actor.path.Sort((a,b)=>a.frame.CompareTo(b.frame));
                if(move.Value[0].frame==0)actor.position=move.Value[0].position;
            }
        });
        return Project.shots.Contains(plan.shots[0]);
    }
}
