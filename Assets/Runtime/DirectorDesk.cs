using System;
using System.Collections.Generic;
using System.IO;
using UnityEngine;
using UnityEngine.UIElements;

/* 导演台：玩家默认看到的界面。左边选卡片，中间是片场，下面是时间线，底部一句话让副导演起草。
   这里只负责显示和手势；所有修改都经 DirectorApp 的对战编辑动作，和 AI 走同一个入口。 */
public sealed partial class DirectorDesk : MonoBehaviour
{
    DirectorApp app;
    DirectorWorkbench classic;
    UIDocument document;
    PanelSettings panel;
    Font textFont,iconFont;
    Camera backdrop;
    VisualElement root,viewport,grid,inspector,hint,ghost,ringA,ringB,planBox,whoRow;
    Label frameLabel,statusLabel,titleLabel,drawerTitle,tooltip,playIcon;
    readonly Dictionary<string,Button> railButtons=new Dictionary<string,Button>();
    readonly Dictionary<string,Texture2D> thumbs=new Dictionary<string,Texture2D>();
    string tab="moves",selectedBeat,acting,inspectorBeat;
    int seenRevision=-1;string seenKey="";
    public bool Showing{get;private set;}=true;

    void Awake()
    {
        app=GetComponent<DirectorApp>();classic=GetComponent<DirectorWorkbench>();
        // UI Toolkit 的文本走 TextCore，读不到系统字体里的字形数据。必须先要工程自带的中文字体，
        // 只有在编辑器里缺资源时才退回系统字体，免得发布后满屏「Can't Generate Mesh」。
        textFont=Resources.Load<Font>("Desk/NotoSansSC");
        if(textFont==null){
            textFont=Font.CreateDynamicFontFromOSFont(new[]{"Microsoft YaHei UI","Microsoft YaHei","DengXian","SimHei","Noto Sans CJK SC","PingFang SC","Arial"},16);
            Debug.LogWarning("导演台缺少 Resources/Desk/NotoSansSC，回退到系统字体；发布版本会丢中文字形。");
        }
        iconFont=Resources.Load<Font>("Desk/tabler-icons");
        // 面板设置是工程资产，主题随它一起保存；运行时临时造面板会在赋主题前触发一次「未设置主题」告警。
        panel=Resources.Load<PanelSettings>("Desk/DeskPanel");
        if(panel==null){
            Debug.LogError("导演台缺少 Resources/Desk/DeskPanel，控件会失去默认外观。");
            panel=ScriptableObject.CreateInstance<PanelSettings>();
            panel.themeStyleSheet=Resources.Load<ThemeStyleSheet>("Desk/DeskTheme");
            panel.scaleMode=PanelScaleMode.ConstantPixelSize;panel.sortingOrder=10;
        }
        document=gameObject.AddComponent<UIDocument>();document.panelSettings=panel;
        var clear=new GameObject("导演台底色");clear.transform.SetParent(transform,false);
        backdrop=clear.AddComponent<Camera>();backdrop.clearFlags=CameraClearFlags.SolidColor;backdrop.backgroundColor=new Color(.035f,.042f,.05f);
        backdrop.cullingMask=0;backdrop.depth=-100;backdrop.allowHDR=false;
    }

    void Start()
    {
        root=document.rootVisualElement;
        root.styleSheets.Add(Resources.Load<StyleSheet>("Desk/Desk"));
        root.AddToClassList("desk-root");root.style.unityFontDefinition=FontDefinition.FromFont(textFont);
        root.pickingMode=PickingMode.Ignore;
        BuildBar();
        var middle=Box(root,"middle");middle.pickingMode=PickingMode.Ignore;
        BuildRail(middle);BuildDrawer(middle);BuildViewport(middle);
        inspector=Box(middle,"inspector");
        BuildTimeline();BuildPrompt();
        tooltip=new Label{pickingMode=PickingMode.Ignore};tooltip.AddToClassList("tooltip");tooltip.style.display=DisplayStyle.None;root.Add(tooltip);
        root.RegisterCallback<PointerMoveEvent>(OnPointerMove);
        root.RegisterCallback<PointerUpEvent>(OnPointerUp);
        Show(Array.IndexOf(Environment.GetCommandLineArgs(),"--classic")<0);
        SelectTab(tab);
        var args=Environment.GetCommandLineArgs();int shot=Array.IndexOf(args,"--desk-shot");
        if(shot>=0 && shot+1<args.Length)StartCoroutine(SelfCheck(args[shot+1],Array.IndexOf(args,"--desk-demo")>=0));
    }

    // 自检：按玩家的路径点一遍（开场、排三招、选中一招），把界面存成图片后退出。
    System.Collections.IEnumerator SelfCheck(string file,bool demo)
    {
        for(int i=0;i<20;i++)yield return null;
        if(demo){
            app.FightOpen();
            for(int i=0;i<30;i++)yield return null;
            var p=app.Project;
            if(p.actors.Count>=2){
                acting=p.actors[0].id;
                app.FightAddBeat("combo_box_b",p.actors[0].id);
                var second=app.FightAddBeat("kick_round_r",p.actors[1].id);
                var third=app.FightAddBeat("sword_c",p.actors[0].id);
                if(third!=null)app.FightChange(third.id,"技能",b=>{b.skill="fire";b.camera="low";});
                if(second!=null){selectedBeat=second.id;var hit=app.FightResult(second.id);app.Seek(hit!=null&&hit.frame>=0?hit.frame+2:second.frame+10);}
            }
        }
        var args=Environment.GetCommandLineArgs();int ask=Array.IndexOf(args,"--desk-ask");
        // --desk-cast：不选招式，停在演员页，看合并后的属性面板。
        if(Array.IndexOf(args,"--desk-cast")>=0){
            app.FightDemo();
            for(int i=0;i<20;i++)yield return null;
            if(app.Project.actors.Count>0)acting=app.Project.actors[0].id;
            selectedBeat=null;SelectTab("cast");
        }
        // --desk-tab：停在指定页签（camera/stage/skills），同样不选招式。
        int tabAt=Array.IndexOf(args,"--desk-tab");
        if(tabAt>=0 && tabAt+1<args.Length){
            app.FightDemo();
            for(int i=0;i<20;i++)yield return null;
            selectedBeat=null;SelectTab(args[tabAt+1]);
        }
        if(ask>=0 && ask+1<args.Length){
            // 走一遍一句话起草：出草案、全部采用
            promptField.value=args[ask+1];
            bool answered=false;
            DirectorAI.Draft(app,args[ask+1],selectedBeat,plan=>{
                answered=true;
                if(plan==null)return;
                Debug.Log("DESK_PLAN "+plan.steps.Count+" 步　"+string.Join(" / ",plan.steps.ConvertAll(x=>x.label)));
                foreach(var step in plan.steps)step.apply(app);
            });
            for(int i=0;i<600 && !answered;i++){DirectorAI.Pump();yield return null;}
            for(int i=0;i<20;i++)yield return null;
            if(app.Project.fight.Count>0){
                var ordered=new List<FightBeat>(app.Project.fight);ordered.Sort((x,y)=>x.frame.CompareTo(y.frame));
                var lastBeat=ordered[ordered.Count-1];selectedBeat=lastBeat.id;
                var hit=app.FightResult(lastBeat.id);app.Seek(hit!=null&&hit.frame>=0?hit.frame+3:lastBeat.frame);
            }
        }
        // --desk-edit：验证属性面板的写入是真编辑（可撤销），而不是只改了界面。
        if(Array.IndexOf(args,"--desk-edit")>=0){
            app.FightDemo();
            for(int i=0;i<20;i++)yield return null;
            var actor=app.Project.actors.Count>0?app.Project.actors[0]:null;
            if(actor==null){Debug.Log("DESK_EDIT 没有演员");}
            else{
                string id=actor.id;float before=actor.yaw;
                acting=id;selectedBeat=null;SelectTab("cast");
                for(int i=0;i<6;i++)yield return null;
                app.Edit("改起始朝向",()=>actor.yaw=before+37f);
                for(int i=0;i<4;i++)yield return null;
                float after=app.FightActor(id).yaw;
                app.Undo();
                for(int i=0;i<4;i++)yield return null;
                float back=app.FightActor(id).yaw;
                Debug.Log("DESK_EDIT yaw 前="+before+" 改后="+after+" 撤销后="+back
                    +" →"+((Mathf.Abs(after-(before+37f))<.01f && Mathf.Abs(back-before)<.01f)?"通过":"失败"));
            }
        }
        for(int i=0;i<40;i++)yield return null;
        yield return new WaitForEndOfFrame();
        var image=new Texture2D(Screen.width,Screen.height,TextureFormat.RGB24,false);
        image.ReadPixels(new Rect(0,0,Screen.width,Screen.height),0,0);image.Apply();
        File.WriteAllBytes(file,image.EncodeToPNG());Destroy(image);
        Debug.Log("DESK_SHOT "+file+" 状态："+app.Status);
        Application.Quit(0);
    }

    void OnDestroy()
    {
        // 面板与字体都可能来自 Resources 资产，只清理运行时临时造出来的。
        if(panel && !panel.name.StartsWith("DeskPanel"))Destroy(panel);
        if(textFont && textFont.name!="NotoSansSC")Destroy(textFont);
        foreach(var t in thumbs.Values)if(t)Destroy(t);
    }

    // 导演台是唯一界面。--classic 仅保留给旧的命令行排查，不再出现在正常使用中。
    public void Show(bool desk)
    {
        Showing=true;
        if(root!=null)root.style.display=DisplayStyle.Flex;
        if(classic!=null)classic.enabled=!desk;
        backdrop.enabled=true;
    }

    // ---------- 小部件 ----------
    static VisualElement Box(VisualElement parent,string name)
    {
        var e=new VisualElement();e.AddToClassList(name);parent?.Add(e);return e;
    }
    Label Icon(string name)
    {
        var l=new Label(Glyph.TryGetValue(name,out var g)?g:"?"){pickingMode=PickingMode.Ignore};
        l.AddToClassList("icon");l.style.unityFontDefinition=FontDefinition.FromFont(iconFont);return l;
    }
    static Label Text(string text)
    {
        var l=new Label(text){pickingMode=PickingMode.Ignore};l.AddToClassList("tool-text");return l;
    }
    void Tip(VisualElement e,string text)
    {
        e.RegisterCallback<PointerEnterEvent>(_=>{
            tooltip.text=text;tooltip.style.display=DisplayStyle.Flex;
            var b=e.worldBound;var all=root.worldBound;
            float x=Mathf.Clamp(b.xMin,4,all.width-140),y=b.yMax+4;
            if(y>all.height-30)y=b.yMin-28;
            tooltip.style.left=x;tooltip.style.top=y;tooltip.BringToFront();
        });
        e.RegisterCallback<PointerLeaveEvent>(_=>tooltip.style.display=DisplayStyle.None);
    }
    Button Tool(VisualElement parent,string icon,string tip,Action action,string label=null)
    {
        var b=new Button(()=>{tooltip.style.display=DisplayStyle.None;action();}){text=""};
        b.AddToClassList("tool");b.Add(Icon(icon));
        if(label!=null)b.Add(Text(label));
        if(tip!=null)Tip(b,tip);
        parent.Add(b);return b;
    }
    // 顶栏「属性」：收起或展开右栏。选中招式时自动展开，收起后仍可从顶栏叫回来。
    Button inspectorButton;
    bool inspectorOpen=true;
    void SetInspector(bool open)
    {
        inspectorOpen=open;
        if(inspector!=null)inspector.style.display=open?DisplayStyle.Flex:DisplayStyle.None;
        if(inspectorButton!=null)inspectorButton.EnableInClassList("on",open);
    }
    void ToggleInspector()
    {
        SetInspector(!inspectorOpen);
        if(inspectorOpen)FillInspector();
    }
    VisualElement Chip(VisualElement parent,string icon,string label,bool on,string tip,Action action)
    {
        var c=new VisualElement();c.AddToClassList("chip");if(on)c.AddToClassList("on");
        if(icon!=null)c.Add(Icon(icon));if(label!=null)c.Add(Text(label));
        c.RegisterCallback<ClickEvent>(_=>action());
        if(tip!=null)Tip(c,tip);
        parent.Add(c);return c;
    }
    Texture2D Thumb(string move)
    {
        if(thumbs.TryGetValue(move,out var t))return t;
        string file=Path.Combine(FightLibrary.Folder,"Thumbs",move+".png");
        if(File.Exists(file)){t=new Texture2D(2,2,TextureFormat.RGBA32,false);t.LoadImage(File.ReadAllBytes(file),true);}
        thumbs[move]=t;return t;
    }

    // ---------- 顶栏 ----------
    void BuildBar()
    {
        var bar=Box(root,"bar");
        var brand=new Label("导演片场");brand.AddToClassList("brand");bar.Add(brand);
        Tool(bar,"arrow-back-up","撤销",()=>app.Undo());
        Tool(bar,"arrow-forward-up","重做",()=>app.Redo());
        titleLabel=new Label();titleLabel.AddToClassList("bar-title");bar.Add(titleLabel);
        Tool(bar,"file-plus","新建",()=>{selectedBeat=null;app.NewProject();});
        Tool(bar,"folder-open","打开",()=>app.Open());
        Tool(bar,"device-floppy","保存",()=>app.Save());
        inspectorButton=Tool(bar,"adjustments","属性",ToggleInspector);
        var export=Tool(bar,"movie","导出影片",()=>app.Export(),"导出");export.AddToClassList("primary");
    }

    // ---------- 左侧：图标栏和卡片 ----------
    void BuildRail(VisualElement parent)
    {
        var rail=Box(parent,"rail");
        void Add(string id,string icon,string name){
            railButtons[id]=Tool(rail,icon,name,()=>SelectTab(id));
            var l=new Label(name){pickingMode=PickingMode.Ignore};l.AddToClassList("rail-label");rail.Add(l);
        }
        Add("cast","users","演员");Add("moves","swords","招式");Add("skills","flame","技能");Add("stage","building-arch","场景");Add("camera","video","镜头");
    }
    void BuildDrawer(VisualElement parent)
    {
        var drawer=Box(parent,"drawer");
        drawerTitle=new Label();drawerTitle.AddToClassList("drawer-title");drawer.Add(drawerTitle);
        whoRow=Box(drawer,"who");
        var scroll=new ScrollView(ScrollViewMode.Vertical);scroll.style.flexGrow=1;drawer.Add(scroll);
        scroll.verticalScrollerVisibility=ScrollerVisibility.Hidden;scroll.horizontalScrollerVisibility=ScrollerVisibility.Hidden;
        grid=Box(scroll.contentContainer,"grid");
    }
    void SelectTab(string id)
    {
        tab=id;
        foreach(var pair in railButtons)pair.Value.EnableInClassList("on",pair.Key==id);
        FillDrawer();
        FillInspector();
    }
    VisualElement Card(string name,Texture2D image,string icon,bool on,Action click)
    {
        var card=Box(grid,"card");if(on)card.AddToClassList("on");
        if(image!=null){var thumb=Box(card,"card-thumb");thumb.style.backgroundImage=image;thumb.pickingMode=PickingMode.Ignore;}
        else{var i=Icon(icon??"star");i.AddToClassList("card-icon");card.Add(i);}
        var label=new Label(name){pickingMode=PickingMode.Ignore};label.AddToClassList("card-name");card.Add(label);
        if(click!=null)card.RegisterCallback<ClickEvent>(_=>click());
        return card;
    }

    void FillDrawer()
    {
        if(grid==null)return;
        grid.Clear();whoRow.Clear();
        var p=app.Project;var beat=selectedBeat==null?null:app.FightBeatById(selectedBeat);
        whoRow.style.display=tab=="moves"&&p.actors.Count>=2?DisplayStyle.Flex:DisplayStyle.None;
        if(tab=="cast"){
            drawerTitle.text="点一下加入片场";
            foreach(var preset in FilmCastPreset.Installed()){string name=preset.name;Card(name,null,"user-plus",false,()=>{var a=app.FightAddActor(name);if(a!=null)acting=a.id;});}
            foreach(var a in p.actors){
                string id=a.id;var card=Card(a.name,null,"user",id==acting,()=>{acting=id;FillDrawer();});
                card.AddToClassList("wide");
                var remove=Tool(card,"x","移出片场",()=>{if(acting==id)acting=null;app.FightRemoveActor(id);});remove.style.marginLeft=StyleKeyword.Auto;
            }
        }else if(tab=="moves"){
            drawerTitle.text="拖到演员身上，或点一下";
            for(int i=0;i<Mathf.Min(2,p.actors.Count);i++){
                var a=p.actors[i];string id=a.id;
                var chip=Box(whoRow,"who-chip");chip.AddToClassList(i==0?"a":"b");if(Acting()==a)chip.AddToClassList("on");
                chip.Add(Icon("user"));chip.Add(Text(a.name));
                chip.RegisterCallback<ClickEvent>(_=>{acting=id;FillDrawer();});
                Tip(chip,"由 "+a.name+" 出手");
            }
            var moves=new List<FightMove>(FightLibrary.All);
            moves.Sort((x,y)=>x.combo!=y.combo?(x.combo?-1:1):x.weapon!=y.weapon?(x.weapon?1:-1):0);
            foreach(var move in moves){
                if(!move.IsAttack || !string.IsNullOrEmpty(move.pairOf))continue;
                string id=move.id;
                var card=Card(move.name,Thumb(id),"sword",false,null);
                card.RegisterCallback<PointerDownEvent>(e=>BeginCardDrag(id,e));
            }
        }else if(tab=="skills"){
            drawerTitle.text=beat==null?"先在时间线上点一招":"给这一招加技能";
            string[] icons={"x","flame","bolt","snowflake","wind","crown"};
            for(int i=0;i<DirectorApp.FightElements.Length;i++){
                string element=DirectorApp.FightElements[i];
                Card(DirectorApp.FightElementName(element),null,icons[i],beat!=null&&beat.skill==element,()=>{
                    if(RequireBeat())app.FightChange(selectedBeat,"换技能",b=>b.skill=element);});
            }
            // 样式和元素各选各的，随意搭配
            string[] formIcons={"hand-stop","circle-dot","sword","bolt","bulb","snowflake","tornado"};
            string current=beat==null?null:beat.ranged?(string.IsNullOrEmpty(beat.form)?"orb":beat.form):"";
            for(int i=0;i<DirectorApp.FightForms.Length;i++){
                string form=DirectorApp.FightForms[i];
                Card(DirectorApp.FightFormName(form),null,formIcons[i],current==form,()=>{if(RequireBeat())app.FightSetForm(selectedBeat,form);});
            }
        }else if(tab=="stage"){
            drawerTitle.text="场地、时间和天气";
            var s=p.stage;
            Card("演武台",null,"building-arch",s.set=="Arena",()=>app.FightStage("Arena",s.hour,s.rain));
            Card("摄影棚",null,"box",s.set=="Studio",()=>app.FightStage("Studio",s.hour,s.rain));
            Card("海港",null,"mountain",s.set=="Harbor",()=>app.FightStage("Harbor",s.hour,s.rain));
            bool night=s.hour>=19||s.hour<6,dusk=!night&&s.hour>=16.5f;
            Card("白天",null,"sun",!night&&!dusk,()=>app.FightStage(s.set,13,s.rain));
            Card("黄昏",null,"sunset",dusk,()=>app.FightStage(s.set,17.6f,s.rain));
            Card("夜晚",null,"moon",night,()=>app.FightStage(s.set,21.5f,s.rain));
            Card("下雨",null,"cloud-rain",s.rain>.05f,()=>app.FightStage(s.set,s.hour,s.rain>.05f?0:.55f));
        }else{
            drawerTitle.text=beat==null?"先在时间线上点一招":"这一招怎么拍";
            string[] icons={"users","zoom-in","arrow-up","rotate-360","eye","user"};
            for(int i=0;i<DirectorApp.FightCameras.Length;i++){
                string camera=DirectorApp.FightCameras[i];
                Card(DirectorApp.FightCameraName(camera),null,icons[i],beat!=null&&beat.camera==camera,()=>{
                    if(RequireBeat())app.FightChange(selectedBeat,"换机位",b=>b.camera=camera);});
            }
        }
    }
    bool RequireBeat()
    {
        if(selectedBeat!=null && app.FightBeatById(selectedBeat)!=null)return true;
        statusLabel.text="先在时间线上点一招";return false;
    }
    CastActor Acting()
    {
        var p=app.Project;
        var a=acting==null?null:app.FightActor(acting);
        return a??(p.actors.Count>0?p.actors[0]:null);
    }

    // ---------- 片场视口 ----------
    void BuildViewport(VisualElement parent)
    {
        viewport=Box(parent,"viewport");
        viewport.RegisterCallback<PointerDownEvent>(OnViewportDown);
        ringA=Box(viewport,"ring");ringA.pickingMode=PickingMode.Ignore;
        ringB=Box(viewport,"ring");ringB.AddToClassList("b");ringB.pickingMode=PickingMode.Ignore;
        hint=Box(viewport,"hint");hint.pickingMode=PickingMode.Ignore;
        statusLabel=new Label{pickingMode=PickingMode.Ignore};statusLabel.AddToClassList("status");viewport.Add(statusLabel);
        ghost=Box(root,"ghost");ghost.pickingMode=PickingMode.Ignore;ghost.style.display=DisplayStyle.None;
    }
    void FillHint()
    {
        hint.Clear();
        var p=app.Project;
        if(p.actors.Count>=2 && p.fight.Count>0){hint.style.display=DisplayStyle.None;return;}
        hint.style.display=DisplayStyle.Flex;
        var box=Box(hint,"hint-box");
        var steps=Box(box,"hint-steps");
        void Step(string icon,string label,bool done){
            var s=Box(steps,"hint-step");s.Add(Icon(done?"circle-dot":icon));s.Add(Text(label));
        }
        Step("users","两名演员",p.actors.Count>=2);steps.Add(Icon("chevron-right"));
        Step("swords","点招式",p.fight.Count>0);steps.Add(Icon("chevron-right"));
        Step("player-play","播放",false);
        if(p.actors.Count<2){
            var start=Tool(box,"sparkles",null,()=>{app.FightOpen();if(app.Project.actors.Count>0)acting=app.Project.actors[0].id;SelectTab("moves");},"开一场对战");
            start.AddToClassList("primary");start.style.height=40;
        }
        var sample=Tool(box,"movie",null,()=>{app.FightDemo();if(app.Project.actors.Count>0)acting=app.Project.actors[0].id;SelectTab("moves");app.Seek(0);},"看一场示范");
        sample.style.height=36;sample.style.width=StyleKeyword.Auto;sample.style.flexDirection=FlexDirection.Row;sample.style.paddingLeft=12;sample.style.paddingRight=12;sample.style.marginTop=8;
    }

    float Scale=>panel.scale<=0?1:panel.scale;
    Vector2 ToScreen(Vector2 panelPoint)=>new Vector2(panelPoint.x*Scale,Screen.height-panelPoint.y*Scale);
    bool ScreenRect(string actorId,out Rect rect)
    {
        rect=default;
        if(!app.Stage.GetActorBounds(actorId,out var b))return false;
        var cam=app.Stage.FilmCamera;bool any=false;float xMin=0,xMax=0,yMin=0,yMax=0;
        for(int i=0;i<8;i++){
            var corner=b.center+Vector3.Scale(b.extents,new Vector3((i&1)==0?-1:1,(i&2)==0?-1:1,(i&4)==0?-1:1));
            var s=cam.WorldToScreenPoint(corner);if(s.z<=0)return false;
            if(!any){xMin=xMax=s.x;yMin=yMax=s.y;any=true;}
            else{xMin=Mathf.Min(xMin,s.x);xMax=Mathf.Max(xMax,s.x);yMin=Mathf.Min(yMin,s.y);yMax=Mathf.Max(yMax,s.y);}
        }
        rect=Rect.MinMaxRect(xMin,yMin,xMax,yMax);return true;
    }
    CastActor ActorAt(Vector2 panelPoint)
    {
        var screen=ToScreen(panelPoint);CastActor best=null;float smallest=float.MaxValue;
        foreach(var a in app.Project.actors)
            if(ScreenRect(a.id,out var r) && r.Contains(screen) && r.width*r.height<smallest){smallest=r.width*r.height;best=a;}
        return best;
    }
    void PlaceRing(VisualElement ring,CastActor actor)
    {
        if(actor==null || app.Playing || !ScreenRect(actor.id,out var r)){ring.style.display=DisplayStyle.None;return;}
        var origin=viewport.worldBound;
        ring.style.display=DisplayStyle.Flex;
        ring.style.left=r.xMin/Scale-origin.xMin-4;ring.style.top=(Screen.height-r.yMax)/Scale-origin.yMin-4;
        ring.style.width=r.width/Scale+8;ring.style.height=r.height/Scale+8;
    }

    // ---------- 手势：拖招式卡、拖演员 ----------
    string dragMove;Vector2 dragFrom;bool dragMoved;
    CastActor dragActor;float dragHeight;
    void BeginCardDrag(string move,PointerDownEvent e)
    {
        dragMove=move;dragFrom=e.position;dragMoved=false;
        root.CapturePointer(e.pointerId);e.StopPropagation();
    }
    void OnViewportDown(PointerDownEvent e)
    {
        var actor=ActorAt(e.position);
        if(actor==null)return;
        acting=actor.id;if(tab=="moves"||tab=="cast")FillDrawer();
        if(app.Playing||app.Exporting)return;
        dragActor=actor;dragFrom=e.position;dragMoved=false;dragHeight=actor.position.y;
        root.CapturePointer(e.pointerId);
    }
    void OnPointerMove(PointerMoveEvent e)
    {
        if(scrubbing){Scrub(e.position);return;}
        if(dragBlock!=null){DragBlock(e.position);return;}
        if(dragMove!=null){
            if(((Vector2)e.position-dragFrom).sqrMagnitude>64)dragMoved=true;
            if(dragMoved){
                ghost.style.display=DisplayStyle.Flex;ghost.style.left=e.position.x-38;ghost.style.top=e.position.y-38;
                var image=Thumb(dragMove);if(image!=null)ghost.style.backgroundImage=image;
                var over=ActorAt(e.position);if(over!=null)acting=over.id;
            }
            return;
        }
        if(dragActor==null)return;
        if(!dragMoved){
            if(((Vector2)e.position-dragFrom).sqrMagnitude<64)return;
            dragMoved=true;app.BeginDrag("挪动 "+dragActor.name);
        }
        var ray=app.Stage.FilmCamera.ScreenPointToRay(ToScreen(e.position));
        if(Mathf.Abs(ray.direction.y)<1e-4f)return;
        float t=(dragHeight-ray.origin.y)/ray.direction.y;if(t<=0)return;
        var point=ray.origin+ray.direction*t;
        dragActor.position=new Vector3(Mathf.Clamp(point.x,-12,12),dragHeight,Mathf.Clamp(point.z,-8,8));
        app.PreviewDrag();
    }
    void OnPointerUp(PointerUpEvent e)
    {
        if(root.HasPointerCapture(e.pointerId))root.ReleasePointer(e.pointerId);
        if(scrubbing){scrubbing=false;return;}
        if(dragBlock!=null){EndBlockDrag();return;}
        if(dragMove!=null){
            string move=dragMove;dragMove=null;ghost.style.display=DisplayStyle.None;
            bool overStage=viewport.worldBound.Contains(e.position);
            if(dragMoved && !overStage)return;
            var by=dragMoved?ActorAt(e.position)??Acting():Acting();
            if(by==null){statusLabel.text="先放两名演员";return;}
            var made=app.FightAddBeat(move,by.id);
            if(made!=null){selectedBeat=made.id;app.Seek(made.frame);}
            return;
        }
        if(dragActor!=null){
            if(dragMoved)app.EndDrag();
            dragActor=null;
        }
    }

    // ---------- 每帧 ----------
    void Update()
    {
        if(root==null)return;
        DirectorAI.Pump();
        float wanted=Mathf.Max(1,Mathf.Round(Screen.height/900f*4)/4);
        if(!Mathf.Approximately(panel.scale,wanted))panel.scale=wanted;
        if(!Showing){
            // 导演台是唯一界面，不再切走。
            Show(true);
        }
        if(Input.GetKeyDown(KeyCode.Space) && !(root.focusController.focusedElement is TextField))app.TogglePlay();
        if(Input.GetKeyDown(KeyCode.Delete) && selectedBeat!=null && !(root.focusController.focusedElement is TextField)){app.FightRemoveBeat(selectedBeat);selectedBeat=null;}
        var p=app.Project;
        string key=selectedBeat+"|"+acting+"|"+tab+"|"+app.Frame+"|"+p.actors.Count+"|"+p.fight.Count+"|"+Mathf.RoundToInt(laneA.worldBound.width);
        if(app.Revision!=seenRevision || key!=seenKey){
            seenRevision=app.Revision;seenKey=key;
            if(selectedBeat!=null && app.FightBeatById(selectedBeat)==null)selectedBeat=null;
            // 换了选中的招式就展开右栏；同一招在手时尊重玩家收起的动作。
            if(selectedBeat!=inspectorBeat){inspectorBeat=selectedBeat;if(selectedBeat!=null)SetInspector(true);}
            titleLabel.text=p.title;
            FillDrawer();FillHint();FillTimeline();FillInspector();
        }
        frameLabel.text=app.Frame+" / "+Mathf.Max(0,p.duration-1)+"　"+(app.Frame/(float)Mathf.Max(1,p.fps)).ToString("0.0")+" 秒";
        playIcon.text=Glyph[app.Playing?"player-pause":"player-play"];
        if(!string.IsNullOrEmpty(app.Status))statusLabel.text=app.Status;
        statusLabel.style.display=string.IsNullOrEmpty(statusLabel.text)?DisplayStyle.None:DisplayStyle.Flex;
        PlacePlayhead();
        var mine=Acting();
        PlaceRing(ringA,p.actors.Count>0&&mine==p.actors[0]?mine:null);
        PlaceRing(ringB,p.actors.Count>1&&mine==p.actors[1]?mine:null);
    }

    void LateUpdate()
    {
        if(root==null || !Showing)return;
        var cam=app.Stage.FilmCamera;
        if(cam==null || app.Exporting || cam.targetTexture!=null)return;
        var area=viewport.worldBound;
        if(float.IsNaN(area.width) || area.width<8 || area.height<8)return;
        // 片场保持作品的画幅，居中放在视口里
        float aspect=app.Project.Aspect,w=area.width,h=area.width/aspect;
        if(h>area.height){h=area.height;w=h*aspect;}
        float x=area.xMin+(area.width-w)*.5f,y=area.yMin+(area.height-h)*.5f,s=Scale;
        cam.rect=new Rect(x*s/Screen.width,1-(y+h)*s/Screen.height,w*s/Screen.width,h*s/Screen.height);
    }
}
