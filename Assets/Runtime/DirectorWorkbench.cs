using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using UnityEngine;

/* 独立 Windows Player 的编辑入口。所有作者修改经 DirectorApp 写入工程。
   拍摄相机直接绘制中央视口；工作台面板不参与离屏成片。 */
[DisallowMultipleComponent]
public sealed partial class DirectorWorkbench : MonoBehaviour
{
    enum View { Project, Cast, Shot, Dialogue, Prop, Stage, Picture, Lamps, Combat }
    enum Place { None, Move, Actor, Prop, Socket, RouteGoal, Handoff, WholeRoute }
    enum Modal { None, Cast, New, Clip, Examples, Angles, DialogueScript, Motion, BodyReview, CastComparison, Handoff }
    DirectorApp m_App;
    DirectorProject m_ShownProject;
    DirectorWorkbenchSkin m_Skin;
    View m_View=View.Project;
    Place m_Place;
    Modal m_Modal;
    string m_Actor="",m_Shot="",m_Cue="",m_Prop="",m_Tab="走位",m_LeftTab="片场";
    int m_Move=-1,m_Action=-1,m_Face=-1,m_CamKey=-1;
    string m_Hint="";
    float m_HintUntil, m_UIScale, m_Width, m_Height, m_LeftHeight=510,m_RightHeight=700;
    Vector2 m_LeftScroll,m_RightScroll;
    Rect m_Left,m_Right,m_Center,m_Film,m_Time;
    bool m_Bare;
    string m_CastFamily="全部";
    FilmCastPreset[] filmCast;
    CastActor replaceCast;
    Vector2 m_CastScroll;
    static string FamilyOf(string asset)
    {
        if(string.IsNullOrEmpty(asset))return "待选角";
        if(ImportedCastGlb.Has(asset))return "外部";
        if(asset=="HarborPilot" || asset=="HarborScholar")return "写实";
        if(asset=="Sakurada" || asset=="Shino")return "日系";
        return "简模";
    }
    readonly Dictionary<string,string> m_Drafts=new Dictionary<string,string>();
    DirectorProject P => m_App.Project;
    CastActor Actor => P.actors.Find(x=>x.id==m_Actor);
    FilmShot Shot => P.shots.Find(x=>x.id==m_Shot);
    DialogueCue Cue => P.dialogue.Find(x=>x.id==m_Cue);
    StageProp Prop => P.props.Find(x=>x.id==m_Prop);
    Camera Cam => m_App.Stage == null ? null : m_App.Stage.FilmCamera;
    int Last => Mathf.Max(0,P.duration-1);
    int Frame => Mathf.Clamp(m_App.Frame,0,Last);
    static readonly CultureInfo CI=CultureInfo.InvariantCulture;
    static readonly Color ShotColor=DirectorWorkbenchSkin.Hex(0x5e857d),
        MoveColor=DirectorWorkbenchSkin.Hex(0x4f8f74), ActColor=DirectorWorkbenchSkin.Hex(0x8a704f),
        VoiceColor=DirectorWorkbenchSkin.Hex(0x696e95);
    static Rect Part(Rect r,int i,int n) => DirectorDeskColumn.Part(r,i,n);
    static void Fill(Rect r,Color color) => DirectorWorkbenchSkin.Fill(r,color);

    void Awake(){m_App=GetComponent<DirectorApp>();}
    void OnDestroy(){CloseSceneBoards();CloseRetake();CloseHandoffDraft();CloseCastComparison();CloseBodyReview();CloseReactionMonitor();CloseGaze();CloseCapture();CloseSurfaceGrip();ClearJointProof();ClearPropVisibility();EndLimb();CancelRoute();ClearSilhouette();ClearAngles();CloseExamplePictures();ClearBoardImage();ClearSheet();if(m_Skin!=null)m_Skin.Dispose();}
    void Remember(string message){m_Hint=message;m_HintUntil=Time.unscaledTime+5;}
    void Select(View v,string id="",bool clear=true)
    {
        if(v!=View.Combat && m_App.InCombatRehearsal)m_App.EndCombatRehearsal();
        if(routeOpen&&(v!=View.Cast||routeActor?.id!=id)){CancelRoute();routeOpen=false;}
        m_View=v;
        if(v==View.Cast)m_Actor=id;
        if(v==View.Shot)m_Shot=id;
        if(v==View.Dialogue)m_Cue=id;
        if(v==View.Prop)m_Prop=id;
        if(clear){m_Drafts.Clear();m_RightScroll=Vector2.zero;m_Place=Place.None;if(Event.current!=null)GUI.FocusControl(null);}
    }
    void Commit(string label,Action fn){m_App.Edit(label,fn);m_Drafts.Clear();Remember(label);}
    void RestoreAction(Action action)
    {
        action();m_Drafts.Clear();m_Place=Place.None;GUI.FocusControl(null);
        if((m_View==View.Cast&&Actor==null)||(m_View==View.Shot&&Shot==null)||
           (m_View==View.Dialogue&&Cue==null)||(m_View==View.Prop&&Prop==null))m_View=View.Project;
    }
    void LayoutDesk()
    {
        float fit=Mathf.Min(Screen.width/1130f,Screen.height/645f);
        float dpi=Screen.dpi>0 ? Mathf.Clamp(Screen.dpi/105f,.95f,1.5f) : 1f;
        m_UIScale=Mathf.Min(Mathf.Max(.45f,fit),Mathf.Max(1,dpi));
        m_Width=Screen.width/m_UIScale;m_Height=Screen.height/m_UIScale;
        float left=Mathf.Clamp(m_Width*.17f,178,245),right=Mathf.Clamp(m_Width*.21f,244,320);
        if(CaptureActive||GazeActive)right=Mathf.Clamp(m_Width*.32f,338,470);
        float bottom=Mathf.Clamp(m_Height*.245f,164,212);
        if(ExpandedTracks)bottom=Mathf.Min(m_Height*.45f,360);
        m_Left=new Rect(0,54,left,m_Height-54);
        m_Right=new Rect(m_Width-right,54,right,m_Height-54);
        m_Time=new Rect(left+1,m_Height-bottom,m_Width-left-right-2,bottom);
        m_Center=new Rect(left+1,54,m_Width-left-right-2,m_Time.y-54);
        var space=new Rect(m_Center.x,m_Center.y+38,m_Center.width,m_Center.height-65);
        float w=Mathf.Min(space.width,space.height*P.Aspect),h=w/P.Aspect;
        m_Film=new Rect(space.center.x-w/2,space.center.y-h/2,w,h);
        if(m_Bare){
            float height=m_Height-(m_App.Reviewing?131:0);
            w=Mathf.Min(m_Width,height*P.Aspect);h=w/P.Aspect;
            m_Film=new Rect((m_Width-w)/2,(height-h)/2,w,h);
        }
        var camera=Cam;
        if(camera!=null&&!m_App.Exporting&&camera.targetTexture==null)
            camera.rect=new Rect(m_Film.x/m_Width,1-m_Film.yMax/m_Height,m_Film.width/m_Width,m_Film.height/m_Height);
    }
    void OnGUI()
    {
        if(m_App==null||m_App.Project==null)return;
        if(gazeDraft!=null&&(!GazeActive||gazeRevision!=m_App.Revision||m_App.Playing||m_App.Exporting||m_App.Tracing))CloseGaze();
        if(captureActor!=null&&(!CaptureActive||m_App.Revision!=captureRevision||m_App.Playing||m_App.Tracing||m_App.Exporting))CloseCapture();
        if(heldDraft!=null&&(m_View!=View.Prop||heldProp!=Prop||m_App.Revision!=heldRevision||m_App.Playing||m_App.Exporting||m_App.Tracing))CloseSurfaceGrip();
        if(limbOpen&&(m_View!=View.Cast||m_Tab!="姿势"||limbDraft!=null&&(limbDraft.actor!=Actor||!m_App.CurrentLimbPose(limbDraft))))EndLimb();
        if(m_ShownProject!=P){
            CloseRetake();
            if(m_Modal==Modal.CastComparison && !P.actors.Contains(auditionRole))CancelCastComparison();
            m_ShownProject=P;m_Trails=null;m_Drafts.Clear();m_Place=Place.None;m_StageCue=-1;
            if(routeOpen&&routeActor!=Actor){CancelRoute();routeOpen=false;}
            if((m_View==View.Cast&&Actor==null)||(m_View==View.Shot&&Shot==null)||
                (m_View==View.Dialogue&&Cue==null)||(m_View==View.Prop&&Prop==null))m_View=View.Project;
        }
        if(m_Skin==null)m_Skin=new DirectorWorkbenchSkin();
        if(P.boards.Count==0)storyboardView=0;
        LayoutDesk();var original=GUI.matrix;
        GUI.matrix=Matrix4x4.Scale(new Vector3(m_UIScale,m_UIScale,1));
        try{
            if(reactionOpen){ReactionWindow();return;}
            if(jointProof.Count>0){JointProofWindow();return;}
            if(sceneBoardOpen){SceneBoardsWindow();return;}
            if(m_BoardOpen){BoardWindow();return;}
            if(m_LookOpen)
            {
                if(Event.current.type==EventType.KeyDown&&Event.current.keyCode==KeyCode.Escape){
                    if(cutMonitorOpen)cutMonitorOpen=false;else m_LookOpen=false;
                    Event.current.Use();
                }
                else LookWindow();
                return;
            }
            HandleKeys();
            if(m_Bare){
                Fill(new Rect(0,0,m_Width,m_Film.y),Color.black);
                Fill(new Rect(0,m_Film.yMax,m_Width,m_Height-m_Film.yMax),Color.black);
                Fill(new Rect(0,m_Film.y,m_Film.x,m_Film.height),Color.black);
                Fill(new Rect(m_Film.xMax,m_Film.y,m_Width-m_Film.xMax,m_Film.height),Color.black);
                if(m_App.TracePreview!=null&&m_App.TraceFrame==Frame){
                    if(m_ShowTrace&&Event.current.type==EventType.Repaint)GUI.DrawTexture(m_Film,m_App.TracePreview,ScaleMode.ScaleToFit,false);
                    if(B(new Rect(m_Width-242,12,108,30),m_ShowTrace?"查看实时":"查看校样",m_ShowTrace))m_ShowTrace=!m_ShowTrace;
                }
                if(m_App.WatchingPlayblast)GUI.DrawTexture(m_Film,m_App.PlayblastImage,ScaleMode.ScaleToFit,false);
                else{
                    if(storyboardView!=0)ShowAnimatic(m_Film);
                    if(!m_App.PlayblastBusy)DrawCombatRehearsal();
                }
                DrawDialoguePreview();
                if(m_App.Reviewing)ClipReviewControls();
                else if(B(new Rect(m_Width-126,12,112,30),"返回工作台"))m_Bare=false;
                return;
            }
            bool panelEnabled=GUI.enabled;GUI.enabled=panelEnabled&&m_Modal==Modal.None&&!m_App.Exporting;
            Header();Left();Viewport();DrawPropPhysicsGuides();Right();Timeline();
            GUI.enabled=panelEnabled;
            if(m_Modal!=Modal.None)Dialog();
            if(m_App.Exporting)ExportOverlay();
        }finally{GUI.matrix=original;}
    }
    bool B(Rect r,string text,bool selected=false,bool primary=false,string tip=null)
        => m_Skin.Hit(r,text,selected,primary,tip);
    void Text(Rect r,string s,GUIStyle style=null){GUI.Label(r,s??"",style??m_Skin.Label);}
    void Surface(Rect r){Fill(r,DirectorWorkbenchSkin.Panel);}
    void Header()
    {
        Fill(new Rect(0,0,m_Width,54),DirectorWorkbenchSkin.Background);
        Fill(new Rect(0,53,m_Width,1),DirectorWorkbenchSkin.Line);
        Text(new Rect(15,6,142,39),"导演工作台",m_Skin.ProjectTitle);
        if(B(new Rect(153,10,Mathf.Clamp(m_Width*.17f,150,242),33),P.title,m_View==View.Project))Select(View.Project);
        float x=m_Width-10;
        if(HeaderButton(ref x,99,"高质量导出",true))m_App.ExportTraced();
        if(HeaderButton(ref x,80,"快速导出"))m_App.Export();
        if(HeaderButton(ref x,66,"另存为"))m_App.SaveAs();
        if(HeaderButton(ref x,55,"保存"))m_App.Save();
        if(HeaderButton(ref x,55,"打开"))RestoreAction(m_App.Open);
        if(HeaderButton(ref x,55,"新建"))m_Modal=Modal.New;
        x-=8;
        if(HeaderButton(ref x,52,"重做"))RestoreAction(m_App.Redo);
        if(HeaderButton(ref x,52,"撤销"))RestoreAction(m_App.Undo);
        if(HeaderButton(ref x,62,"画风")){m_LookOpen=true;m_SheetStart=0;cutPair=false;RebuildSheet();}
        if(HeaderButton(ref x,60,"静帧"))Select(View.Picture);
    }
    bool HeaderButton(ref float x,float w,string label,bool primary=false)
    {x-=w;bool hit=B(new Rect(x,10,w,33),label,false,primary);x-=5;return hit;}
    void Left()
    {
        Surface(m_Left);var tabs=new Rect(m_Left.x+9,m_Left.y+8,m_Left.width-18,32);
        for(int i=0;i<2;i++){string v=i==0?"片场":"分镜";if(B(Part(tabs,i,2),v,m_LeftTab==v))m_LeftTab=v;}
        var area=new Rect(m_Left.x+8,m_Left.y+48,m_Left.width-16,m_Left.height-55);
        var c=StartScroll(area,ref m_LeftScroll,m_LeftHeight);
        if(m_LeftTab=="片场"){
            Section(c,"场景");if(B(c.Row(),"布景 · 灯光 · 天气",m_View==View.Stage))Select(View.Stage);
            if(B(c.Row(),"分镜图 · 脚点走位"))OpenBoards();
            if(B(c.Row(),"片场灯光 · 摆灯",m_View==View.Lamps))Select(View.Lamps);
            if(B(c.Row(),"双人战斗 · 技能",m_View==View.Combat))Select(View.Combat);
            Section(c,"演员  "+P.actors.Count);
            if(B(c.Row(),"＋ 添加演员",false,P.actors.Count==0))OpenCastLibrary();
            foreach(var a in P.actors.ToArray()){
                var row=c.Row(28,3);
                if(GUI.enabled && draggedProp!=null && Event.current.type==EventType.MouseUp && row.Contains(Event.current.mousePosition))
                    DropPropOnActor(a);
                if(B(row,string.IsNullOrEmpty(a.asset)?a.name+" · 待选角":a.name,m_View==View.Cast&&a==Actor)){
                    Select(View.Cast,a.id);m_Tab="走位";m_Move=-1;m_Action=-1;m_Face=-1;}
            }
            Section(c,"道具  "+P.props.Count);
            if(B(c.Row(28),"＋ 导入道具模型"))m_App.PickProp(p=>Select(View.Prop,p.id));
            if(B(c.Row(28),"＋ 旗布")){AddProp("ClothFlag","旗布");m_ClothPanel=true;}
            var props=c.Row();if(B(Part(props,0,3),"＋ 木箱"))AddProp("Crate","木箱");
            if(B(Part(props,1,3),"灯笼"))AddProp("Lantern","灯笼");if(B(Part(props,2,3),"小船"))AddProp("Boat","小船");
            if(m_App.ImportingModel && B(c.Row(27),"取消读取模型"))m_App.CancelModelImport();
            ModulePalette(c);
            foreach(var p in P.props.ToArray()){
                var row=c.Row(27,3);
                if(GUI.enabled && Event.current.type==EventType.MouseDown && Event.current.button==0 && row.Contains(Event.current.mousePosition))
                    draggedProp=p;
                if(B(row,p.name,m_View==View.Prop&&p==Prop,false,"拖给演员可预演递物"))Select(View.Prop,p.id);
            }
            Section(c,"对白  "+P.dialogue.Count);
            if(B(c.Row(),"＋ 写对白"))AddDialogue();
            if(B(c.Row(),"粘贴双人对白本"))OpenDialogueScript();
            foreach(var d in P.dialogue.ToArray())if(B(c.Row(26,3),(d.start+" f　"+DialogueLabel(d)),m_View==View.Dialogue&&d==Cue)){
                Select(View.Dialogue,d.id);m_App.Seek(d.start);}
        }else{
            Section(c,"镜头  "+P.shots.Count);
            if(B(c.Row(),"＋ 新增机位",false,P.shots.Count==0))AddShot();
            if(B(c.Row(),"多图与剧本起场"))OpenSceneBoards();
            ConversationControls(c);
            foreach(var s in P.shots.OrderBy(s=>s.start).ToArray())if(B(c.Row(32),s.start+" f　"+s.name,m_View==View.Shot&&Shot==s)){
                Select(View.Shot,s.id);m_CamKey=-1;m_App.Seek(s.start);}
            Small(c,"镜头从切点持续到下一镜。");
        }
        m_LeftHeight=c.Y+8;GUI.EndScrollView();
        if(draggedProp!=null && Event.current.rawType==EventType.MouseUp){
            if(GUI.enabled && m_Film.Contains(Event.current.mousePosition) && !m_ShowTrace && storyboardView==0){
                var mouse=Event.current.mousePosition;
                var uv=new Vector2((mouse.x-m_Film.x)/m_Film.width,(m_Film.yMax-mouse.y)/m_Film.height);
                if(m_App.TryPickGazeTarget("",uv,out var id,out _)){
                    var actor=P.actors.Find(a=>a.id==id);
                    if(actor!=null)DropPropOnActor(actor);
                }
            }
            draggedProp=null;
        }
    }
    DirectorDeskColumn StartScroll(Rect area,ref Vector2 scroll,float contentHeight)
    {
        var w=area.width-17;
        scroll=GUI.BeginScrollView(area,scroll,new Rect(0,0,w,Mathf.Max(area.height-1,contentHeight)));
        return new DirectorDeskColumn(w);
    }
    void Section(DirectorDeskColumn c,string s){var r=c.Row(28,2);Text(r,s,m_Skin.Heading);}
    void Small(DirectorDeskColumn c,string s){Text(c.Row(21,2),s,m_Skin.Detail);}
    FilmShot LiveShot()=>P.shots.Where(s=>s.start<=Frame).OrderBy(s=>s.start).LastOrDefault();
    void Viewport()
    {
        var top=new Rect(m_Center.x,m_Center.y,m_Center.width,38);
        var foot=new Rect(m_Center.x,m_Center.yMax-27,m_Center.width,27);
        Fill(top,DirectorWorkbenchSkin.Well);Fill(foot,DirectorWorkbenchSkin.Well);
        var live=LiveShot();
        Text(new Rect(top.x+12,top.y,top.width-317,38),m_App.InCombatRehearsal?"全身素排 · "+m_App.RehearsalAngle+"°":live==null?"片场视口 · 排练机位":"拍摄视口  /  "+live.name,m_Skin.Heading);
        if(B(new Rect(top.xMax-94,top.y+5,83,28),"全屏预览"))m_Bare=true;
        Fill(new Rect(m_Center.x,top.yMax,m_Center.width,m_Film.y-top.yMax),Color.black);
        Fill(new Rect(m_Center.x,m_Film.yMax,m_Center.width,foot.y-m_Film.yMax),Color.black);
        Fill(new Rect(m_Center.x,m_Film.y,m_Film.x-m_Center.x,m_Film.height),Color.black);
        Fill(new Rect(m_Film.xMax,m_Film.y,m_Center.xMax-m_Film.xMax,m_Film.height),Color.black);
        string msg=m_Place==Place.None?(Time.unscaledTime<m_HintUntil?m_Hint:m_App.Status):"在画面中的地面点击放置　·　Esc 取消";
        if(m_Place==Place.Socket)msg=(m_MissedProp?"未点中，请重新点选表面 · ":"请点选当前道具的表面 · ")+m_PlacingSocket.id+"　·　Esc 取消";
        if(m_Place==Place.Handoff)msg="点画面定交接位置 · 保持标记到摄影机的深度 · Esc 取消";
        if(m_Place==Place.WholeRoute)msg="点地面水平移动此帧的演员，保留整条走位的高度　·　Esc 取消";
        if(string.IsNullOrEmpty(msg))msg=P.actors.Count==0?"从左侧添加演员，在下方时间线安排第一镜。":"拖动时间尺回看当前场次。";
        TraceTools(top);
        if(P.boards.Count>0&&B(new Rect(top.xMax-320,top.y+5,103,28),storyboardView==0?"看动态分镜":storyboardView==1?"并看分镜 / 3D":"回到 3D",storyboardView>0))storyboardView=(storyboardView+1)%3;
        if(storyboardView==0){ModuleOverlay();EnsembleOverlay();SilhouetteOverlay();TrailOverlay();}else ShowAnimatic(m_Film);
        DrawCombatRehearsal();
        DrawDialoguePreview();
        if(P.actors.Count==0&&P.props.Count==0&&P.shots.Count==0 && !m_App.ImportingModel && !m_App.Tracing && !m_ShowTrace && m_View==View.Project){
            var row=new Rect(m_Film.center.x-205,m_Film.yMax-56,410,34);
            if(B(Part(row,0,3),"排第一场戏",false,true))OpenCastLibrary();
            if(B(Part(row,1,3),"拍自己的模型"))m_App.PickProp(p=>{Select(View.Prop,p.id);FrameProp(p,true);});
            if(B(Part(row,2,3),"从示例开始"))m_Modal=Modal.Examples;
        }
        if(m_App.Tracing)msg=m_App.TraceStatus;
        else if(m_ShowTrace)msg="当前帧路径追踪校样　·　"+m_App.TraceStatus;
        Text(new Rect(foot.x+8,foot.y,foot.width-108,foot.height),msg,m_Skin.Detail);
        CameraGuides(foot);
        if(storyboardView==2)boardWipe=GUI.HorizontalSlider(new Rect(foot.center.x-60,foot.y+8,120,18),boardWipe,.04f,.96f);
        if(m_ShowTrace||storyboardView!=0||m_App.InCombatRehearsal)return;
        if(GazeViewport())return;
        if(SurfaceGripViewport())return;
        if(FaceCaptureViewport())return;
        if(LimbViewport())return;
        if(ViewportHandoff())return;
        DrawRoutePreview();ViewportTerrain();ViewportCamera();
        if(m_Place==Place.Socket){ViewportSocket();return;}
        ViewportTransform();
        ViewportActors();
        if(!GUI.enabled||m_Place==Place.None||Event.current.type!=EventType.MouseDown||
           Event.current.button!=0||!m_Film.Contains(Event.current.mousePosition)||Cam==null)return;
        var mouse=Event.current.mousePosition;
        var ray=Cam.ViewportPointToRay(new Vector3((mouse.x-m_Film.x)/m_Film.width,1-(mouse.y-m_Film.y)/m_Film.height,0));
        var ground=new Plane(Vector3.up,Vector3.zero);
        Event.current.Use();
        bool land=StageTerrainGrid.IsLand(P.StageAt(Frame));
        Vector3 floor=default,pos;
        bool module=m_Place!=Place.Prop && m_App.WalkSurfaceHit(ray,out floor);
        bool groundHit;
        if(land)groundHit=m_App.TerrainHit(ray,out pos);
        else {groundHit=ground.Raycast(ray,out float distance) && distance<=220;pos=ray.GetPoint(distance);}
        if(module && (!groundHit || (floor-ray.origin).sqrMagnitude<(pos-ray.origin).sqrMagnitude))pos=floor;
        else if(!groundHit){Remember(land?"请点选可塑外景边界内的地面。":"请选择画面中较近的地面。");return;}
        pos.y=0;
        if(m_Place==Place.RouteGoal && Actor!=null)SetRouteGoal(pos);
        if(m_Place==Place.WholeRoute && Actor!=null){
            StagePlayback.Route(Actor,Frame,out var current,out _);
            ShiftWholeRoute(Actor,new Vector3(pos.x-current.x,0,pos.z-current.z));
        }
        if(m_Place==Place.Move&&Actor!=null)WriteMove(Actor,pos,land || module);
        if(m_Place==Place.Actor&&Actor!=null){var a=Actor;Commit("已移动演员起点",()=>{if(land || module)a.terrainFollow=true;a.position=pos;var first=a.path.Find(k=>k.frame==0);if(first!=null)first.position=pos;});}
        if(m_Place==Place.Prop&&Prop!=null){var p=Prop;Commit("已摆放道具",()=>{if(land)p.terrainFollow=true;p.position=pos;});}
        m_Place=Place.None;
    }
    void Dialog()
    {
        Fill(new Rect(0,0,m_Width,m_Height),new Color(0,0,0,.62f));
        if(m_Modal==Modal.Examples){ExampleDialog();return;}
        if(m_Modal==Modal.Angles){AngleDialog();return;}
        if(m_Modal==Modal.BodyReview){BodyReviewDialog();return;}
        if(m_Modal==Modal.CastComparison){CastComparisonDialog();return;}
        if(m_Modal==Modal.Handoff){HandoffDialog();return;}
        if(m_Modal==Modal.DialogueScript){DialogueScriptDialog();return;}
        if(m_Modal==Modal.Motion){MotionDialog();return;}
        var assets=m_App.Stage==null?new string[0]:m_App.Stage.ActorAssets().OrderBy(a=>a=="Knight"||a=="Mage"||a=="Puppet"?1:0).ToArray();
        int installed=filmCast?.Length??0;
        float h=m_Modal==Modal.New?159:m_Modal==Modal.Clip?Mathf.Min(490,m_Height-45):Mathf.Min(m_Height-60,157+36*(assets.Length+installed));
        var r=new Rect((m_Width-390)/2,(m_Height-h)/2,390,h);Surface(r);
        Text(new Rect(r.x+16,r.y+10,r.width-32,32),m_Modal==Modal.New?"新建空白工程":m_Modal==Modal.Clip?"选择角色动作":replaceCast!=null?"为"+replaceCast.name+"换模型":"从角色库添加演员",m_Skin.Heading);
        if(m_Modal==Modal.New){
            Text(new Rect(r.x+16,r.y+47,r.width-32,26),"请先保存需要保留的作品。",m_Skin.Detail);
            if(B(new Rect(r.x+16,r.yMax-49,177,34),"新建空工程",false,true)){
                m_Modal=Modal.None;RestoreAction(m_App.NewProject);Select(View.Project);m_LeftTab="片场";}
        }else if(m_Modal==Modal.Clip)ClipDialog(r);else{
            float y=r.y+49;
            var families=installed>0?new[]{"全部","片库","日系","简模","外部"}:new[]{"全部","日系","简模","外部"};
            for(int j=0;j<families.Length;j++)
                if(B(Part(new Rect(r.x+16,y,r.width-32,28),j,families.Length),families[j],families[j]==m_CastFamily))m_CastFamily=families[j];
            y+=36;
            if(B(new Rect(r.x+16,y,r.width-32,30),"导入演员模型",false,true)){
                bool empty=P.actors.Count==0 && P.shots.Count==0;
                m_Modal=Modal.None;m_App.PickCast(a=>{Select(View.Cast,a.id);m_Tab="映射";m_Drafts.Clear();
                    if(empty && P.actors.Count==1 && P.shots.Count==0)FrameActor(a);},replaceCast);
            }
            y+=36;
            var list=assets.Where(s=>!filmCast.Any(p=>p.Asset==s)
                && (m_CastFamily=="全部"||FamilyOf(s)==m_CastFamily)).ToArray();
            var area=new Rect(r.x+16,y,r.width-32,Mathf.Max(20,r.yMax-47-y));
            int presetCount=m_CastFamily=="全部"||m_CastFamily=="片库"?installed:0;
            m_CastScroll=GUI.BeginScrollView(area,m_CastScroll,new Rect(0,0,area.width-20,(list.Length+presetCount)*34));
            for(int i=0;i<presetCount;i++){
                var preset=filmCast[i];
                if(B(new Rect(0,i*34,area.width-20,30),preset.name+"  /  片库")){
                    try{ChooseCastModel(null,preset.Load());}
                    catch(Exception e){Remember(e.Message);}
                }
            }
            for(int i=0;i<list.Length;i++){
                string asset=list[i],label=AssetDisplayName(asset)+"  /  "+FamilyOf(asset);
                if(B(new Rect(0,(i+presetCount)*34,area.width-20,30),label))ChooseCastModel(asset,null);
            }
            GUI.EndScrollView();
        }
        if(B(new Rect(r.xMax-135,r.yMax-49,119,34),"取消"))m_Modal=Modal.None;
    }
    static string AssetName(string a)
    {switch(a){case "HarborPilot":return "沈渡  ·  领航人";case "HarborScholar":return "闻绫  ·  海图绘师";case "Sakurada":return "樱田  ·  Sakurada";case "Shino":return "志乃  ·  Shino";case "Knight":return "骑士  ·  Knight";case "Mage":return "法师  ·  Mage";case "Puppet":return "表演人偶  ·  Puppet";default:return a;}}
    static string DialogueLabel(DialogueCue d)=>string.IsNullOrWhiteSpace(d.text)?"待填台词":d.text;
    void ExportOverlay()
    {
        float w=Mathf.Min(560,m_Width-40);var r=new Rect((m_Width-w)/2,m_Height-66,w,52);Surface(r);
        Text(new Rect(r.x+10,r.y+6,w-105,40),m_App.Status,m_Skin.Detail);
        if(B(new Rect(r.xMax-89,r.y+10,79,32),"取消导出"))m_App.CancelExport();
    }
    void HandleKeys()
    {
        Event e=Event.current;if(e.type!=EventType.KeyDown)return;
        if(e.keyCode==KeyCode.Escape && m_Modal!=Modal.None){
            if(m_Modal==Modal.CastComparison)CloseCastComparison();
            else if(m_Modal==Modal.Handoff)CloseHandoffDraft();
            else if(m_Modal==Modal.Angles)ClearAngles();
            else if(m_Modal==Modal.BodyReview)CloseBodyReview();
            m_Modal=Modal.None;e.Use();return;
        }
        if(e.keyCode==KeyCode.Escape&&GazeActive){if(gazePicking)gazePicking=false;else CloseGaze();e.Use();return;}
        if(e.keyCode==KeyCode.Escape&&CaptureActive){CloseCapture();m_RightScroll=Vector2.zero;e.Use();return;}
        if(e.keyCode==KeyCode.Escape&&heldDraft!=null){CloseSurfaceGrip();e.Use();return;}
        if(e.keyCode==KeyCode.Escape&&limbOpen){EndLimb();e.Use();return;}
        if(e.keyCode==KeyCode.Escape){if(m_App.Reviewing)LeaveClipReview();else if(m_Bare)m_Bare=false;else m_Place=Place.None;e.Use();return;}
        if(m_Modal!=Modal.None||m_App.Exporting)return;
        if((e.control||e.command)&&e.keyCode==KeyCode.S){if(e.shift)m_App.SaveAs();else m_App.Save();e.Use();return;}
        if((e.control||e.command)&&e.keyCode==KeyCode.O){RestoreAction(m_App.Open);e.Use();return;}
        if(!string.IsNullOrEmpty(GUI.GetNameOfFocusedControl()))return;
        if((e.control||e.command)&&e.keyCode==KeyCode.Z){if(e.shift)RestoreAction(m_App.Redo);else RestoreAction(m_App.Undo);e.Use();}
        else if(e.keyCode==KeyCode.Space){m_App.TogglePlay();e.Use();}
        else if(e.keyCode==KeyCode.LeftArrow||e.keyCode==KeyCode.RightArrow){
            int frames=(e.keyCode==KeyCode.LeftArrow?-1:1)*(e.shift?P.fps:1);
            if(m_App.Reviewing)m_App.ReviewStep(frames);else m_App.Seek(Mathf.Clamp(Frame+frames,0,Last));
            e.Use();
        }
    }
}
