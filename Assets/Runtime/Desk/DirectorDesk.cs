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
    UIDocument document;
    PanelSettings panel;
    Font textFont,iconFont;
    Camera backdrop;
    VisualElement root,viewport,grid,inspector,hint,ghost,planBox,whoRow,drawer;
    Label frameLabel,statusLabel,titleLabel,drawerTitle,tooltip,playIcon,subtitle;
    VisualElement rehearsalPreview, walkTransport;
    Label walkTransportStatus;
    Button walkPlay, walkReplay, walkAdopt, walkAdoptKeys;
    readonly Dictionary<string,Button> railButtons=new Dictionary<string,Button>();
    readonly Dictionary<string,Texture2D> thumbs=new Dictionary<string,Texture2D>();
    string tab="moves",selectedBeat,acting,inspectorBeat;
    int seenRevision=-1;string seenKey="";
    public bool Showing{get;private set;}=true;

    void Awake()
    {
        app=GetComponent<DirectorApp>();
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
        var properties = new ScrollView(ScrollViewMode.Vertical);
        properties.horizontalScrollerVisibility = ScrollerVisibility.Hidden;
        properties.AddToClassList("inspector");
        middle.Add(properties);
        inspector = properties;
        SetInspector(inspectorOpen);
        BuildTimeline();BuildPrompt();
        // 各面板的边缘都可拖动调大小：悬停/拖动高亮，拖动时状态栏实时显示尺寸。
        AddSplitter(middle, inspector, inspector, true, -1, 200f, 640f, "属性页宽度");
        AddSplitter(middle, viewport, drawer, true, 1, 180f, 640f, "左栏宽度");
        AddSplitter(root, timeline, timeline, false, -1, 120f, 520f, "时间线高度");
        tooltip=new Label{pickingMode=PickingMode.Ignore};tooltip.AddToClassList("tooltip");tooltip.style.display=DisplayStyle.None;root.Add(tooltip);
        root.RegisterCallback<PointerMoveEvent>(OnPointerMove);
        root.RegisterCallback<PointerUpEvent>(OnPointerUp);
        Show(true);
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
        // --desk-headpitch：让一个演员走起来（不排招式），量胸/颈/头的世界俯仰——判断脸穿模是不是重定向把头转多了。
        if(Array.IndexOf(args,"--desk-headpitch")>=0){
            for(int i=0;i<20;i++)yield return null;
            var ha=app.FightAddActor("Einar");
            if(ha!=null){
                for(int i=0;i<30;i++)yield return null;
                ha.path=new List<MoveKey>{
                    new MoveKey{frame=0,position=ha.position,yaw=ha.yaw,ease=true},
                    new MoveKey{frame=150,position=ha.position+new Vector3(0f,0f,3.5f),yaw=ha.yaw,ease=true,smartWalk=true}
                };
                app.Seek(75);
                for(int i=0;i<60;i++)yield return null;
                // 侧面机位：正对头部高度，看俯仰最清楚。
                var ap=ha.position+new Vector3(0f,1.55f,1.7f);
                app.Stage.SetDirectorView(true,ap+new Vector3(2.4f,0.1f,0f),ap,60f);
                for(int i=0;i<10;i++)yield return null;
                foreach(var role in new[]{"Chest","Neck","Head"}){
                    if(app.Stage.TryGetBoneRotation(ha.id,role,out var rot)){
                        var fwd=rot*Vector3.forward;
                        float pitch=Mathf.Asin(Mathf.Clamp(-fwd.y,-1f,1f))*Mathf.Rad2Deg;
                        Debug.Log("HEADPITCH "+ha.name+" "+role+" 俯仰="+pitch.ToString("F1")+"°");
                    }
                }
            }
        }
        // --desk-skeleton：进骨架模式并造一个姿态键，截时间线看「影响范围」色带。
        if(Array.IndexOf(args,"--desk-skeleton")>=0){
            for(int i=0;i<20;i++)yield return null;
            var sa=app.FightAddActor("Einar");
            if(sa!=null){
                for(int i=0;i<30;i++)yield return null;
                app.Seek(40);
                app.FightSetBoneKey(sa,40,"Head",new Vector3(12f,0f,0f));
                for(int i=0;i<10;i++)yield return null;
                SetSkeletonMode(true);
                if(Array.IndexOf(args,"--desk-bandstyles")>=0)bandStylePreview=true;
                for(int i=0;i<30;i++)yield return null;
                Debug.Log("SKEL skeletonMode="+skeletonMode+" frame="+app.Frame+" poses="+(sa.poses==null?0:sa.poses.Count));
            }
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
        int verification = Array.IndexOf(args, "--desk-layer-check");
        if (verification >= 0 && verification + 1 < args.Length)
        {
            try
            {
                CheckLayeredPerformance(args[verification + 1]);
            }
            catch (Exception error)
            {
                Debug.LogException(error);
                Application.Quit(4);
                yield break;
            }
        }

        int squadCheck = Array.IndexOf(args, "--desk-squad-check");
        if (squadCheck >= 0 && squadCheck + 1 < args.Length)
        {
            try
            {
                CheckSquadWorkflow(args[squadCheck + 1]);
            }
            catch (Exception error)
            {
                Debug.LogException(error);
                Application.Quit(5);
                yield break;
            }
        }

        if (Array.IndexOf(args, "--desk-recast") >= 0)
        {
            var check = CheckRecast(args);
            while (true)
            {
                bool more;
                try { more = check.MoveNext(); }
                catch (Exception error)
                {
                    Debug.LogException(error);
                    Application.Quit(6);
                    yield break;
                }
                if (!more) break;
                yield return check.Current;
            }
        }
        int focusArg = Array.IndexOf(args, "--desk-focus");
        if (focusArg >= 0 && focusArg + 1 < args.Length)
        {
            acting = args[focusArg + 1];
            if (!app.FrameActorForReview(app.FightActor(acting)))
                throw new InvalidOperationException("无法按演员外形取景。");
        }
        int viewArg = Array.IndexOf(args, "--desk-view");
        if (viewArg >= 0 && viewArg + 1 < args.Length)
        {
            selectedBeat = null;
            SelectTab(args[viewArg + 1]);
        }
        int exagArg = Array.IndexOf(args, "--desk-exaggerate-demo");
        if (exagArg >= 0 && exagArg + 2 < args.Length && app.Project.actors.Count >= 2)
        {
            string outProject = Path.GetFullPath(args[exagArg + 1]);
            string shotsDir = Path.GetFullPath(args[exagArg + 2]);
            Directory.CreateDirectory(shotsDir);

            System.Collections.IEnumerator CapturePng(string pngName)
            {
                for (int k = 0; k < 6; k++) yield return null;
                yield return new WaitForEndOfFrame();
                var tex = new Texture2D(Screen.width, Screen.height, TextureFormat.RGB24, false);
                tex.ReadPixels(new Rect(0, 0, Screen.width, Screen.height), 0, 0);
                tex.Apply();
                File.WriteAllBytes(Path.Combine(shotsDir, pngName), tex.EncodeToPNG());
                Destroy(tex);
            }

            var hero = app.Project.actors[0];
            var boss = app.Project.actors[1];
            acting = hero.id;
            viewportFocus = "actor";
            selectedBeat = null;
            SelectTab("cast");
            SetInspector(true);

            // 1. 体型夸张对比（真实走 CastActor.scale）
            app.Edit("夸张角色体型对比", () =>
            {
                hero.scale = 0.96f;
                boss.scale = 1.12f;
            });

            // 2. 第 16 帧：进入纯色 DCC 摄影棚，用真实铰链二段 IK 下压重心 + 抬手架刀对峙
            app.Seek(16);
            selectedJoint = "RightHand";
            expandedActors.Add(hero.id);
            EnsureSubTrackOpenAndActive(hero, "pose");
            SetSkeletonMode(true);
            for (int k = 0; k < 4; k++) yield return null;

            app.Edit("第16帧 · 夸大低重心拔刀架势（真实IK）", () =>
            {
                var p16 = DirectorApp.FindOrCreatePoseKey(hero, 16, app.Project.duration, "RightHand");
                p16.name = "低重心对峙";
                p16.pelvisOffset = new Vector3(0f, -0.11f, 0.03f);
                if (app.Stage.TrySolvePelvisIK(hero.id, p16.pelvisOffset,
                    out var lt, out var ls, out var lf, out var rt, out var rs, out var rf))
                {
                    WritePoseJointDegrees(p16, "LeftThigh", lt);
                    WritePoseJointDegrees(p16, "LeftShin", ls);
                    WritePoseJointDegrees(p16, "LeftFoot", lf);
                    WritePoseJointDegrees(p16, "RightThigh", rt);
                    WritePoseJointDegrees(p16, "RightShin", rs);
                    WritePoseJointDegrees(p16, "RightFoot", rf);
                }
                WritePoseJointDegrees(p16, "Spine", new Vector3(12f, -10f, 0f));
                WritePoseJointDegrees(p16, "Head", new Vector3(-8f, 10f, 0f));
                if (app.Stage.TryGetPoseJoint(hero.id, "RightHand", out var rh, out _))
                {
                    StagePlayback.Route(hero, 16, out _, out float hyaw);
                    var rGoal = rh + Quaternion.Euler(0f, hyaw, 0f) * new Vector3(-0.08f, 0.24f, 0.26f);
                    if (app.Stage.TrySolveHandIK(hero.id, "RightHand", rGoal, out var uId, out var uDeg, out var mId, out var mDeg))
                    {
                        WritePoseJointDegrees(p16, uId, uDeg);
                        WritePoseJointDegrees(p16, mId, mDeg);
                    }
                }
                if (app.Stage.TryGetPoseJoint(hero.id, "LeftHand", out var lh, out _))
                {
                    StagePlayback.Route(hero, 16, out _, out float hyaw);
                    var lGoal = lh + Quaternion.Euler(0f, hyaw, 0f) * new Vector3(0.06f, 0.14f, 0.20f);
                    if (app.Stage.TrySolveHandIK(hero.id, "LeftHand", lGoal, out var uId, out var uDeg, out var mId, out var mDeg))
                    {
                        WritePoseJointDegrees(p16, uId, uDeg);
                        WritePoseJointDegrees(p16, mId, mDeg);
                    }
                }

                // 对手同样走真实 IK 压重心举剑压迫
                var b16 = DirectorApp.FindOrCreatePoseKey(boss, 16, app.Project.duration, "RightHand");
                b16.name = "高位举剑对峙";
                b16.pelvisOffset = new Vector3(0f, -0.08f, 0.02f);
                if (app.Stage.TrySolvePelvisIK(boss.id, b16.pelvisOffset,
                    out var blt, out var bls, out var blf, out var brt, out var brs, out var brf))
                {
                    WritePoseJointDegrees(b16, "LeftThigh", blt);
                    WritePoseJointDegrees(b16, "LeftShin", bls);
                    WritePoseJointDegrees(b16, "LeftFoot", blf);
                    WritePoseJointDegrees(b16, "RightThigh", brt);
                    WritePoseJointDegrees(b16, "RightShin", brs);
                    WritePoseJointDegrees(b16, "RightFoot", brf);
                }
                if (app.Stage.TryGetPoseJoint(boss.id, "RightHand", out var brh, out _))
                {
                    StagePlayback.Route(boss, 16, out _, out float byaw);
                    var brGoal = brh + Quaternion.Euler(0f, byaw, 0f) * new Vector3(0.04f, 0.34f, 0.22f);
                    if (app.Stage.TrySolveHandIK(boss.id, "RightHand", brGoal, out var uId, out var uDeg, out var mId, out var mDeg))
                    {
                        WritePoseJointDegrees(b16, uId, uDeg);
                        WritePoseJointDegrees(b16, mId, mDeg);
                    }
                }
            });
            app.Seek(16);
            FillBoneWindow();
            FillTimeline();
            FillInspector();
            yield return StartCoroutine(CapturePng("editor_f16_persp.png"));

            // 切到左侧视角核验膝盖屈曲、鞋底接地与手臂自然度
            studioCamPreset = "left"; studioOrbitYaw = -90f; studioOrbitPitch = 5f; studioOrbitDist = 4.20f;
            RefreshStudioCamButtons();
            UpdatePoseStudioCamera();
            yield return StartCoroutine(CapturePng("editor_f16_left.png"));

            // 3. 第 48 帧：交锋中段夸大挥斩延伸与沉腰发力（真实 IK）
            studioCamPreset = "persp"; studioOrbitYaw = 28f; studioOrbitPitch = 12f; studioOrbitDist = 4.35f;
            RefreshStudioCamButtons();
            app.Seek(48);
            UpdatePoseStudioCamera();
            for (int k = 0; k < 4; k++) yield return null;

            app.Edit("第48帧 · 夸大出刀延伸与发力重心（真实IK）", () =>
            {
                var p48 = DirectorApp.FindOrCreatePoseKey(hero, 48, app.Project.duration, "RightHand");
                p48.name = "夸大出刀延伸";
                p48.pelvisOffset = new Vector3(0f, -0.09f, 0.06f);
                if (app.Stage.TrySolvePelvisIK(hero.id, p48.pelvisOffset,
                    out var lt, out var ls, out var lf, out var rt, out var rs, out var rf))
                {
                    WritePoseJointDegrees(p48, "LeftThigh", lt);
                    WritePoseJointDegrees(p48, "LeftShin", ls);
                    WritePoseJointDegrees(p48, "LeftFoot", lf);
                    WritePoseJointDegrees(p48, "RightThigh", rt);
                    WritePoseJointDegrees(p48, "RightShin", rs);
                    WritePoseJointDegrees(p48, "RightFoot", rf);
                }
                WritePoseJointDegrees(p48, "Spine", new Vector3(14f, 16f, 0f));
                if (app.Stage.TryGetPoseJoint(hero.id, "RightHand", out var rh, out _))
                {
                    StagePlayback.Route(hero, 48, out _, out float hyaw);
                    var rGoal = rh + Quaternion.Euler(0f, hyaw, 0f) * new Vector3(0.06f, 0.16f, 0.24f);
                    if (app.Stage.TrySolveHandIK(hero.id, "RightHand", rGoal, out var uId, out var uDeg, out var mId, out var mDeg))
                    {
                        WritePoseJointDegrees(p48, uId, uDeg);
                        WritePoseJointDegrees(p48, mId, mDeg);
                    }
                }
            });
            app.Seek(48);
            FillBoneWindow();
            FillTimeline();
            yield return StartCoroutine(CapturePng("editor_f48_persp.png"));

            // 4. 第 88 帧：收势夸大低重心稳姿持刀（真实 IK）
            app.Seek(88);
            UpdatePoseStudioCamera();
            for (int k = 0; k < 4; k++) yield return null;

            app.Edit("第88帧 · 夸大低重心稳收势（真实IK）", () =>
            {
                var p88 = DirectorApp.FindOrCreatePoseKey(hero, 88, app.Project.duration, "RightHand");
                p88.name = "低重心稳收势";
                p88.pelvisOffset = new Vector3(0f, -0.10f, 0f);
                if (app.Stage.TrySolvePelvisIK(hero.id, p88.pelvisOffset,
                    out var lt, out var ls, out var lf, out var rt, out var rs, out var rf))
                {
                    WritePoseJointDegrees(p88, "LeftThigh", lt);
                    WritePoseJointDegrees(p88, "LeftShin", ls);
                    WritePoseJointDegrees(p88, "LeftFoot", lf);
                    WritePoseJointDegrees(p88, "RightThigh", rt);
                    WritePoseJointDegrees(p88, "RightShin", rs);
                    WritePoseJointDegrees(p88, "RightFoot", rf);
                }
                WritePoseJointDegrees(p88, "Spine", new Vector3(10f, -12f, 0f));
                if (app.Stage.TryGetPoseJoint(hero.id, "RightHand", out var rh, out _))
                {
                    StagePlayback.Route(hero, 88, out _, out float hyaw);
                    var rGoal = rh + Quaternion.Euler(0f, hyaw, 0f) * new Vector3(-0.06f, 0.18f, 0.22f);
                    if (app.Stage.TrySolveHandIK(hero.id, "RightHand", rGoal, out var uId, out var uDeg, out var mId, out var mDeg))
                    {
                        WritePoseJointDegrees(p88, uId, uDeg);
                        WritePoseJointDegrees(p88, mId, mDeg);
                    }
                }
            });
            app.Seek(88);
            FillBoneWindow();
            FillTimeline();
            yield return StartCoroutine(CapturePng("editor_f88_persp.png"));

            // 5. 退出纯色手K摄影棚、还原原片场机位并保存可继续编辑的工程
            SetSkeletonMode(false);
            app.SavePath(outProject);
            Debug.Log("EXAGGERATE_DEMO_SAVED " + outProject);
            Application.Quit(0);
            yield break;
        }
        if (Array.IndexOf(args, "--desk-export-menu") >= 0)
        {
            ToggleExportMenu();
            for (int i = 0; i < 4; i++) yield return null;
        }
        if (Array.IndexOf(args, "--desk-persp-cam") >= 0)
        {
            selectedBeat = null;
            SelectTab("camera");
            SetDirectorViewMode("persp");
            viewportFocus = "camera";
            gizmoTool = GizmoTool.Move;
            RefreshGizmoToolbar();
            SetInspector(true);
            FillDrawer();
            FillTimeline();
            FillInspector();
            for (int i = 0; i < 6; i++) yield return null;
        }
        if (Array.IndexOf(args, "--desk-gizmo-shot") >= 0 && app.Project.actors.Count > 0)
        {
            var targetActor = app.Project.actors[0];
            acting = targetActor.id;
            viewportFocus = "actor";
            selectedBeat = null;
            gizmoTool = GizmoTool.Move;
            targetActor.scale = 1.15f;
            SetSkeletonMode(false);
            SelectTab("cast");
            SetInspector(true);
            FillTimeline();
            FillInspector();
            for (int i = 0; i < 6; i++) yield return null;
        }
        if (Array.IndexOf(args, "--desk-pose-blink") >= 0 && app.Project.actors.Count > 0)
        {
            var targetActor = app.Project.actors[0];
            acting = targetActor.id;
            viewportFocus = "actor";
            selectedBeat = null;
            selectedJoint = "RightHand";
            expandedActors.Add(targetActor.id);
            EnsureSubTrackOpenAndActive(targetActor, "pose");
            SelectTab("cast");
            SetSkeletonMode(true);
            SetInspector(true);
            for (int i = 0; i < 4; i++) yield return null;

            // 用真实二段 IK 演示：1) 压低骨盆 -0.10m 双膝朝前自然屈膝且双脚鞋底平贴地面 2) 拖右手向前伸展护卫
            var pose = DirectorApp.FindOrCreatePoseKey(targetActor, app.Frame, app.Project.duration, "RightHand");
            pose.pelvisOffset = new Vector3(0f, -0.10f, 0.02f);
            if (app.Stage.TrySolvePelvisIK(targetActor.id, pose.pelvisOffset,
                out var lt, out var ls, out var lf, out var rt, out var rs, out var rf))
            {
                WritePoseJointDegrees(pose, "LeftThigh", lt);
                WritePoseJointDegrees(pose, "LeftShin", ls);
                WritePoseJointDegrees(pose, "LeftFoot", lf);
                WritePoseJointDegrees(pose, "RightThigh", rt);
                WritePoseJointDegrees(pose, "RightShin", rs);
                WritePoseJointDegrees(pose, "RightFoot", rf);
            }
            if (app.Stage.TryGetPoseJoint(targetActor.id, "RightHand", out var handNow, out _))
            {
                StagePlayback.Route(targetActor, app.Frame, out _, out float ayaw);
                Vector3 goal = handNow + Quaternion.Euler(0f, ayaw, 0f) * new Vector3(0.14f, 0.06f, 0.22f);
                if (app.Stage.TrySolveHandIK(targetActor.id, "RightHand", goal,
                    out string uId, out var uDeg, out string mId, out var mDeg))
                {
                    WritePoseJointDegrees(pose, uId, uDeg);
                    WritePoseJointDegrees(pose, mId, mDeg);
                }
            }
            app.Seek(app.Frame);
            int camPresetArg = Array.IndexOf(args, "--studio-cam");
            if (camPresetArg >= 0 && camPresetArg + 1 < args.Length)
            {
                string cid = args[camPresetArg + 1];
                if (studioCamBtns.TryGetValue(cid, out var cb))
                {
                    if (cid == "front") { studioCamPreset = "front"; studioOrbitYaw = 0f; studioOrbitPitch = 5f; studioOrbitDist = 4.20f; }
                    else if (cid == "left") { studioCamPreset = "left"; studioOrbitYaw = -90f; studioOrbitPitch = 5f; studioOrbitDist = 4.20f; }
                    else if (cid == "back") { studioCamPreset = "back"; studioOrbitYaw = 180f; studioOrbitPitch = 5f; studioOrbitDist = 4.20f; }
                    RefreshStudioCamButtons();
                    UpdatePoseStudioCamera();
                }
            }
            FillBoneWindow();
            FillTimeline();
            FillInspector();
            for (int i = 0; i < 6; i++) yield return null;
        }

        for(int i=0;i<40;i++)yield return null;
        yield return new WaitForEndOfFrame();
        var image=new Texture2D(Screen.width,Screen.height,TextureFormat.RGB24,false);
        image.ReadPixels(new Rect(0,0,Screen.width,Screen.height),0,0);image.Apply();
        File.WriteAllBytes(file,image.EncodeToPNG());Destroy(image);
        Debug.Log("DESK_SHOT "+file+" 状态："+app.Status);
        Application.Quit(0);
    }

    /// <summary>按命令参数回归换角控件；这不是原生桌面鼠标操作验收。</summary>
    private System.Collections.IEnumerator CheckRecast(string[] args)
    {
        var document = app.Project;
        string original = JsonUtility.ToJson(document);
        var changed = new Dictionary<string, string>();
        foreach (var actor in document.actors) changed[actor.id] = JsonUtility.ToJson(actor);
        var models = new Dictionary<string, string>();
        for (int i = 0; i + 2 < args.Length; i++)
        {
            if (args[i] != "--desk-recast") continue;
            string id = args[++i], model = args[++i];
            var actor = app.FightActor(id);
            if (actor == null) throw new InvalidOperationException("换角目标不存在：" + id);
            acting = id;
            selectedBeat = null;
            SelectTab("cast");
            var control = inspector.Q<PopupField<string>>();
            if (control == null || !control.choices.Contains(model))
                throw new InvalidOperationException("换角控件没有该模型：" + model);
            control.value = model;
            if (actor.asset == JsonUtility.FromJson<CastActor>(changed[id]).asset)
                throw new InvalidOperationException("换角控件未应用：" + app.Status);
            models[id] = actor.asset;
        }
        foreach (var actor in document.actors)
        {
            var expected = JsonUtility.FromJson<CastActor>(changed[actor.id]);
            expected.asset = actor.asset;
            if (JsonUtility.ToJson(expected) != JsonUtility.ToJson(actor))
                throw new InvalidOperationException("换角改动了原表演：" + actor.name);
        }
        var baseline = JsonUtility.FromJson<DirectorProject>(original);
        baseline.actors = document.actors;
        baseline.importedCast = document.importedCast;
        if (JsonUtility.ToJson(baseline) != JsonUtility.ToJson(document))
            throw new InvalidOperationException("换角修改了其他工程轨道。");

        var lighting = new Dictionary<string, string>();
        for (int i = 0; i + 1 < args.Length; i++)
        {
            if (args[i] != "--desk-scene-lighting") continue;
            string id = args[++i];
            acting = id;
            SelectTab("cast");
            var control = inspector.Q<PopupField<string>>("actor-material-style");
            if (control == null) throw new InvalidOperationException("缺少演员材质表现控件。");
            control.value = "lit";
            var actor = app.FightActor(id);
            if (actor?.portrait?.sceneLighting != true) throw new InvalidOperationException("材质选择未应用。");
            control.value = "source";
            if (actor.portrait.sceneLighting) throw new InvalidOperationException("不能恢复原始材质。");
            control.value = "lit";
            lighting[id] = JsonUtility.ToJson(actor.portrait);
        }

        // 步态由安装库与统一求值链提供，换角自检只核对骨架完整性。
        foreach (var id in models.Keys)
        {
            var actor = app.FightActor(id);
            app.Seek(0);
            if (!app.Stage.TryGetPoseJoint(id, "RightHand", out _, out _) || !app.Stage.HasTerrainLegs(id))
                throw new InvalidOperationException("新模型身体映射不完整：" + actor.name);
            Debug.Log("DESK_RECAST_MODEL " + actor.name + " hands=" + string.Join(",", app.Stage.ContactHands(id)) +
                " bones=" + app.Stage.PoseJointsForActor(id).Length);
        }
        int save = Array.IndexOf(args, "--save");
        if (save < 0 || save + 1 >= args.Length) throw new InvalidOperationException("换角回归须指定 --save 工程路径。");
        string path = Path.GetFullPath(args[save + 1]);
        app.SavePath(path);
        if (!File.Exists(path) || app.ProjectPath != path) throw new InvalidOperationException("换角工程保存失败：" + app.Status);
        app.OpenPath(path);
        foreach (var entry in models)
        {
            var restored = app.FightActor(entry.Key);
            if (restored == null || restored.asset != entry.Value) throw new InvalidOperationException("重开后换角丢失。");
            var expected = JsonUtility.FromJson<CastActor>(changed[entry.Key]);
            expected.asset = entry.Value;
            if (lighting.TryGetValue(entry.Key, out var style)) expected.portrait = JsonUtility.FromJson<ActorPortraitSettings>(style);
            if (JsonUtility.ToJson(restored) != JsonUtility.ToJson(expected)) throw new InvalidOperationException("重开后表演或材质设置发生变化。");
        }
        int frame = Array.IndexOf(args, "--frame");
        if (frame >= 0 && frame + 1 < args.Length && int.TryParse(args[frame + 1], out int desired)) app.Seek(desired);
        FillDrawer();FillTimeline();FillInspector();
        Debug.Log("DESK_RECAST_OK count=" + models.Count + " identities_routes_actions_dialogue_cameras_preserved=true saved=" + path);
        yield break;
    }

    /// <summary>用随包录音验证实际蒙皮驱动、影片帧和保存重开，而非仅比较工程字段。</summary>
    private void CheckLayeredPerformance(string output)
    {
        void Require(bool condition, string reason)
        {
            if (!condition) throw new InvalidOperationException(reason);
        }

        string fixture = Path.Combine(Application.streamingAssetsPath, "Examples", "MandarinLipStudy.director");
        app.OpenPath(fixture);
        Require(app.ProjectPath == Path.GetFullPath(fixture), "无法打开普通话口型样例。");
        var project = app.Project;
        var speech = project.dialogue.Find(line => line.lips?.segments.Count > 0);
        Require(speech != null, "样例没有录音口型。");
        var actor = app.FightActor(speech.actor);
        Require(actor != null, "样例缺少发音演员。");
        var partner = app.FightAddActor("Shino");
        Require(partner != null, "无法加入第二名演员。");

        int fps = project.fps;
        int start = speech.start;
        int last = start + fps * 3;
        int firstRelease = start + Mathf.Max(2, Mathf.RoundToInt(.45f * fps));
        int revisedRelease = firstRelease + 7;
        var origin = new Vector3(-1.8f, 0f, .25f);
        app.Edit("布置同帧验收脚本", () =>
        {
            project.duration = Mathf.Max(project.duration, last + fps);
            project.fight.Clear();
            project.combatCues.Clear();
            project.props.Clear();
            project.shots.Clear();
            project.shots.Add(new FilmShot
            {
                id = DirectorProject.Id(), name = "双人固定全身机位",
                keys = { new CameraKey { position = new Vector3(.1f, 1.55f, -5.5f), aim = new Vector3(.1f, .94f, .2f), focal = 38f } }
            });
            actor.position = origin;
            actor.yaw = 85f;
            actor.actions.Clear();
            actor.path.Clear();
            actor.terrainFollow = true;
            actor.motionMatching = true;
            partner.path.Clear();
            partner.position = new Vector3(1.8f, 0f, .35f);
            partner.yaw = -90f;
        });
        app.WriteRouteKey(actor, 0, origin, 85f);
        app.WriteRouteKey(actor, last, new Vector3(.75f, 0f, .25f), 85f);
        var prop = app.FightAddProp("Crate", "箱子");
        Require(prop != null, "无法创建验收物件。");
        app.Edit("把箱子放到画面边缘", () => prop.position = new Vector3(-2f, 0f, 2f));
        app.WritePropKey(prop, firstRelease);
        string propId = prop.id;
        Require(prop.motion.Exists(key => key.frame == firstRelease), "道具关键帧未写入。");
        app.Undo();
        prop = app.Project.props.Find(item => item.id == propId);
        Require(prop != null && prop.motion.Count == 0, "撤销未还原道具关键帧。");
        app.Redo();
        project = app.Project;
        prop = project.props.Find(item => item.id == propId);
        Require(prop != null && prop.motion.Exists(key => key.frame == firstRelease), "重做未恢复道具关键帧。");
        actor = app.FightActor(actor.id);
        partner = app.FightActor(partner.id);
        speech = project.dialogue.Find(line => line.id == speech.id);
        string actorId = actor.id;
        app.Edit("校准验收挂点", () => PropSockets.Set(prop,
            new PropSocket("ReviewAnchor", "验收挂点", new Vector3(.2f, .7f, 0f), Vector3.up)));
        string routeBefore = JsonUtility.ToJson(actor);
        string speechBefore = JsonUtility.ToJson(speech);

        (Vector3 root, Vector3 left, Vector3 right, Quaternion wrist, float mouth) Sample(int frame)
        {
            app.Seek(frame);
            Require(app.Stage.GetActorPosition(actorId, out var position), "无法采样角色根。");
            bool leftFound = app.Stage.TryGetPoseJoint(actorId, "LeftFoot", out var left, out _);
            bool rightFound = app.Stage.TryGetPoseJoint(actorId, "RightFoot", out var right, out _);
            bool handFound = app.Stage.TryGetPoseJoint(actorId, "RightHand", out _, out var wrist);
            Require(leftFound && rightFound && handFound, "验收演员缺少足部或手部映射。");
            app.Stage.TryGetAppliedMouth(actorId, out float mouth);
            return (position, left, right, wrist, mouth);
        }

        var baseline = new List<(Vector3 root, Vector3 left, Vector3 right, Quaternion wrist, float mouth)>();
        for (int frame = start; frame <= revisedRelease + 5; frame++) baseline.Add(Sample(frame));
        var cue = app.AddMovingCast(actor, partner, start);
        Require(cue != null && cue.launch == firstRelease, "初始发出帧不正确。");
        string cueId = cue.id;
        string picture = Path.Combine(Application.temporaryCachePath, "board-probe.png");
        var probe = new Texture2D(2, 2, TextureFormat.RGBA32, false);
        probe.SetPixels32(new[] { new Color32(240, 240, 240, 255), new Color32(20, 20, 20, 255), new Color32(20, 20, 20, 255), new Color32(240, 240, 240, 255) });
        probe.Apply(false, false);
        File.WriteAllBytes(picture, probe.EncodeToPNG());
        Destroy(probe);
        var reference = app.ImportBoard(picture, cue);
        Require(cue.referenceBoard == reference.id && project.boards.Contains(reference), "技能参考图未绑定。");
        var first = Sample(firstRelease);
        Require(app.Stage.TryGetCombat(cueId, out var beforeHit), "没有初始弹道结果。");
        SelectCombat(cue);
        var releaseField = inspector.Q<TextField>("combat-release-frame");
        Require(releaseField != null, "交锋右栏缺少发出帧输入框。");
        releaseField.value = revisedRelease.ToString(Num);
        Require(cue.launch == revisedRelease && revisedRelease - firstRelease == 7, "通过右栏写入的发出点未落在指定帧。");
        Require(!app.SetCombatRelease(cue, start), "起势帧不应被接受为发出帧。");

        float rootError = 0f, footError = 0f, mouthError = 0f, mouthPeak = 0f;
        for (int frame = start; frame <= revisedRelease + 5; frame++)
        {
            var expected = baseline[frame - start];
            var actual = Sample(frame);
            rootError = Mathf.Max(rootError, Vector3.Distance(actual.root, expected.root));
            footError = Mathf.Max(footError, Mathf.Max(Vector3.Distance(actual.left, expected.left), Vector3.Distance(actual.right, expected.right)));
            mouthError = Mathf.Max(mouthError, Mathf.Abs(actual.mouth - expected.mouth));
            mouthPeak = Mathf.Max(mouthPeak, actual.mouth);
        }
        var delayed = Sample(firstRelease);
        float handChange = Quaternion.Angle(first.wrist, delayed.wrist);
        Require(Vector3.Distance(baseline[0].root, baseline[baseline.Count - 1].root) > .25f, "样例演员没有持续移动。");
        Require(rootError <= .0001f && footError <= .0001f && mouthError <= .01f && mouthPeak > 0f && handChange > 1f,
            $"叠加失败：根 {rootError:F6} 米，足 {footError:F6} 米，口型差 {mouthError:F3}，峰值 {mouthPeak:F3}，手部差 {handChange:F2} 度。");
        Require(JsonUtility.ToJson(actor) == routeBefore && JsonUtility.ToJson(speech) == speechBefore, "独立轨道数据被修改。");

        app.Seek(revisedRelease);
        Require(app.Stage.TryGetCombat(cueId, out var release) && Vector3.Distance(release.tip, release.origin) < .0001f,
            "实际弹道没有在新发出帧处于离手起点。");
        app.Seek(revisedRelease + 1);
        Require(app.Stage.TryGetCombat(cueId, out var afterHit) && Vector3.Distance(afterHit.tip, release.origin) > .01f,
            "弹道未从新发出点推进。");
        Require(afterHit.impact >= revisedRelease && beforeHit.impact >= firstRelease, "接触早于发出。");

        app.Undo();
        Require(app.Project.combatCues.Find(item => item.id == cueId)?.launch == firstRelease, "撤销未恢复发出帧。");
        app.Redo();
        Require(app.Project.combatCues.Find(item => item.id == cueId)?.launch == revisedRelease, "重做未恢复后移后的发出帧。");
        string proof = Path.ChangeExtension(output, ".directorskill");
        cue = app.Project.combatCues.Find(item => item.id == cueId);
        app.ExportCombatRecipe(cue, proof);
        Require(File.Exists(proof), "未能打包技能参考图。");

        app.SavePath(output);
        Require(app.ProjectPath == Path.GetFullPath(output) && File.Exists(output), "未能保存可编辑验收工程。");
        app.OpenPath(output);
        cue = app.Project.combatCues.Find(item => item.id == cueId);
        Require(cue != null && cue.launch == revisedRelease && app.Project.props.Exists(item => item.id == propId &&
            PropSockets.Find(item, "ReviewAnchor", out _)), "重开后没有恢复发出帧或挂点。");
        Require(app.Project.dialogue.Exists(line => JsonUtility.ToJson(line) == speechBefore), "重开后对白口型数据变化。");
        var restoredReference = app.Project.boards.Find(board => board.id == cue.referenceBoard);
        Require(restoredReference != null && File.Exists(LookReferences.Resolve(restoredReference.image, output)), "重开后技能参考图丢失。");
        app.Seek(cue.start);
        var imported = app.ImportCombatRecipe(proof, app.FightActor(cue.attacker), app.FightActor(cue.defender), cue.start, false, false);
        Require(imported != null && imported.referenceBoard != cue.referenceBoard &&
            app.Project.boards.Exists(board => board.id == imported.referenceBoard && board.image == restoredReference.image), "技能包导回后参考图绑定不正确。");
        app.OpenPath(output);
        cue = app.Project.combatCues.Find(item => item.id == cueId);

        acting = actorId;
        SelectCombat(cue);
        app.Seek(cue.launch);
        Debug.Log($"DESK_LAYER_OK release={firstRelease}->{revisedRelease} impact={beforeHit.impact}->{afterHit.impact} " +
            $"root_m={rootError:F6} feet_m={footError:F6} lip_delta={mouthError:F3} lip_peak={mouthPeak:F3} wrist_deg={handChange:F2}");
    }

    /// <summary>模拟用户在导演台按「自然语言/生图 Layout 起场 → 提取角色首尾帧 → Action! 多对多并行群战 → 骨架与镜头精修」完整创作并验证。</summary>
    private void CheckSquadWorkflow(string output)
    {
        void Require(bool condition, string reason)
        {
            if (!condition) throw new InvalidOperationException(reason);
        }

        // 1. 打开带普通话录音口型的基底，使用「自然语言 / 内置生图 Layout 起场」一键生成 2v2 多对多立体阵容、场景物件与构图板
        string fixture = Path.Combine(Application.streamingAssetsPath, "Examples", "MandarinLipStudy.director");
        app.OpenPath(fixture);
        var project = app.Project;
        project.title = "多对多群战 · 苍穹灯塔";
        project.props.Clear();
        project.fight.Clear();
        project.combatCues.Clear();
        project.shots.Clear();

        var openLayout = app.DraftLayoutFromPrompt("2v2 苍穹灯塔多对多立体掩体突袭 Layout");
        Require(openLayout != null && project.actors.Count == 4 && openLayout.feet.Count == 4 && project.props.Count >= 3,
            "自然语言 Layout 起场未生成齐 4 名角色、场景物件与首尾帧锚点。");

        var a1 = project.actors[0]; a1.name = "绘·先锋";
        var b1 = project.actors[1]; b1.name = "诗乃·游侠";
        var a2 = project.actors[2]; a2.name = "铁卫·重装";
        var b2 = project.actors[3]; b2.name = "曜法·术士";

        // 穿戴武器挂件
        app.FightToggleGear(a1, "sword_r");
        app.FightToggleGear(b1, "dagger_r");
        app.FightToggleGear(a2, "sword_r");
        app.FightToggleGear(a2, "shield_l");
        app.FightToggleGear(b2, "staff_r");

        // 2. 点击「Action! 开拍」：应用 Layout 提取的 4 名角色首尾帧（0f -> 18f）并驱动 Motion Matching 步态
        int chargeEnd = openLayout.feet[0].endFrame;
        Require(app.ActionFromLayout(openLayout, false), "Action! 应用 Layout 首尾帧失败。");
        app.Seek(chargeEnd);
        var engageLayout = app.GenerateLayoutBoard("Layout 02 · 突进接战");
        Require(engageLayout != null && engageLayout.feet.Count == 4, "接战帧 Layout 构图板未提取齐 4 名角色锚点。");

        // 3. 多对多双战线并行交火 + 中段交叉转火解围 + 终局合击（非单线排队回合制）
        // 第一波（20f~60f）：前线 a1 斩击 b1 的同时，侧翼 a2 并行出拳压制敌方术士 b2
        var bFront = app.FightAddBeat("blade_draw", a1.id, chargeEnd + 2, b1.id);
        app.FightChange(bFront.id, "前线先锋拔剑斩", x => { x.skill = "fire"; x.power = 1.2f; x.camera = ""; });

        var bFlank = app.FightAddBeat("combo_box_b", a2.id, chargeEnd + 4, b2.id);
        app.FightChange(bFlank.id, "侧翼重装并行压制", x => { x.power = 1.15f; x.camera = ""; });

        // 第二波（64f~106f）：敌方后排 b2 转火雷击前线 a1（被闪避），同时 b1 侧踢突袭侧翼 a2（被盾牌格挡）
        var bCrossCast = app.FightAddBeat("cast_simple", b2.id, 64, a1.id);
        app.FightChange(bCrossCast.id, "术士交叉雷击解围", x =>
        {
            x.ranged = true;
            x.form = "strike";
            x.skill = "thunder";
            x.outcome = "dodge";
            x.camera = "shoulder";
        });

        var bCrossKick = app.FightAddBeat("kick_side_r", b1.id, 68, a2.id);
        app.FightChange(bCrossKick.id, "游侠交叉突袭被格挡", x => { x.outcome = "block"; x.camera = "low"; });

        // 第三波（112f~165f）：重装远程光刃掩护 + 先锋霸体旋风踢终结
        var supportCast = app.AddMovingCast(a2, b2, 108);
        Require(supportCast != null && app.SetCombatRelease(supportCast, 118), "未能为重装排入独立发出帧的远程掩护。");

        var bClimax = app.FightAddBeat("kick_spin", a1.id, 112, b1.id);
        app.FightChange(bClimax.id, "先锋旋风重击收尾", x => { x.skill = "gold"; x.power = 1.55f; x.camera = "orbit"; });

        // 第 4 层手调骨架微调与持续状态（霸体）
        app.FightToggleStatus(a1, "super_armor", 20, 48);
        app.FightSetBoneKey(a1, 24, "Spine", new Vector3(12f, -8f, 0f));

        // 4. 验证第 0~18 帧 4 名角色均由 Motion Matching 步态发生真实位移，且多对多并行交锋全部求值成功
        app.Seek(0);
        bool okStart1 = app.Stage.GetActorPosition(a1.id, out var a1Start);
        bool okStart2 = app.Stage.GetActorPosition(a2.id, out var a2Start);
        Require(okStart1 && okStart2, "无法采样首帧位置。");
        app.Seek(chargeEnd);
        bool okArrive1 = app.Stage.GetActorPosition(a1.id, out var a1Arrive);
        bool okArrive2 = app.Stage.GetActorPosition(a2.id, out var a2Arrive);
        Require(okArrive1 && okArrive2, "无法采样接战帧位置。");
        float a1Move = Vector3.Distance(a1Start, a1Arrive);
        float a2Move = Vector3.Distance(a2Start, a2Arrive);
        Require(a1Move > 0.8f && a2Move > 0.8f, $"首尾帧走位未生效：a1={a1Move:F3}m, a2={a2Move:F3}m");

        var hit1 = app.FightResult(bFront.id);
        var hit2 = app.FightResult(bFlank.id);
        var hit3 = app.FightResult(bCrossCast.id);
        var hit4 = app.FightResult(bCrossKick.id);
        var hit5 = app.FightResult(bClimax.id);
        Require(hit1 != null && hit2 != null && hit3 != null && hit4 != null && hit5 != null, "多对多交锋接触求值缺失。");

        // 5. 保存可编辑工程并重开验证完整性
        app.SavePath(output);
        Require(File.Exists(output), "未能保存多对多群战工程。");
        app.OpenPath(output);
        Require(app.Project.actors.Count == 4 && app.Project.fight.Count == 5 && app.Project.boards.Count >= 2,
            "重开后多对多演员、招式或 Layout 构图板数量不一致。");

        // 停在第一波双战线并行交火帧，展开「镜头 / Layout」面板（展示 Layout 构图板、4 角色首尾帧规格表与 4 条独立角色时间轴）供截图核验
        selectedBoard = openLayout.id;
        selectedBeat = null;
        acting = a1.id;
        app.Seek(hit1.frame > 0 ? hit1.frame : 32);
        SelectTab("camera");
        FillDrawer();
        FillTimeline();
        FillInspector();
        Debug.Log($"DESK_SQUAD_OK actors={app.Project.actors.Count} beats={app.Project.fight.Count} boards={app.Project.boards.Count} " +
            $"moveA1={a1Move:F2}m moveA2={a2Move:F2}m parallelHits=({hit1.frame},{hit2.frame}) crossHits=({hit3.frame},{hit4.frame}) climax={hit5.frame}");
    }

    void OnDestroy()
    {
        CancelWalkPreview();
        // 面板与字体都可能来自 Resources 资产，只清理运行时临时造出来的。
        if(panel && !panel.name.StartsWith("DeskPanel"))Destroy(panel);
        if(textFont && textFont.name!="NotoSansSC")Destroy(textFont);
        foreach(var t in thumbs.Values)if(t)Destroy(t);
    }

    // 导演台是唯一界面。
    public void Show(bool desk)
    {
        Showing=true;
        if(root!=null)root.style.display=DisplayStyle.Flex;
        backdrop.enabled=true;
    }

    // ---------- 小部件 ----------
    static VisualElement Box(VisualElement parent,string name)
    {
        var e=new VisualElement();e.AddToClassList(name);parent?.Add(e);return e;
    }

    // 通用分隔条：在 parent 里、insertBefore 之前插一条可拖动的边，拖动改 target 的宽（vertical）或高。
    // 反馈：悬停与拖动时高亮，拖动中在状态栏实时显示尺寸。
    VisualElement AddSplitter(VisualElement parent, VisualElement insertBefore, VisualElement target,
        bool vertical, int sign, float min, float max, string label)
    {
        var h = new VisualElement();
        h.AddToClassList("splitter");
        h.style.flexShrink = 0;
        if (vertical) { h.style.width = 7; h.style.height = Length.Percent(100); }
        else { h.style.height = 7; h.style.width = Length.Percent(100); }
        // 命中区宽（好抓），视觉上只画中间一条 1px 细线：平时几乎看不见，悬停/拖动才高亮。
        var line = new VisualElement { pickingMode = PickingMode.Ignore };
        line.style.position = Position.Absolute;
        if (vertical) { line.style.width = 1; line.style.top = 0; line.style.bottom = 0; line.style.left = 3; }
        else { line.style.height = 1; line.style.left = 0; line.style.right = 0; line.style.top = 3; }
        h.Add(line);
        Color idle = new Color(1, 1, 1, .10f), hot = new Color(.98f, .72f, .27f, .95f);
        line.style.backgroundColor = idle;
        float startPos = 0, startSize = 0;
        bool dragging = false;
        void Paint(bool on) => line.style.backgroundColor = on ? hot : idle;
        h.RegisterCallback<PointerEnterEvent>(_ => Paint(true));
        h.RegisterCallback<PointerLeaveEvent>(_ => { if (!dragging) Paint(false); });
        h.RegisterCallback<PointerDownEvent>(e =>
        {
            if (e.button != 0) return;
            dragging = true;
            startPos = vertical ? e.position.x : e.position.y;
            startSize = vertical ? target.resolvedStyle.width : target.resolvedStyle.height;
            h.CapturePointer(e.pointerId);
            Paint(true);
            e.StopPropagation();
        });
        h.RegisterCallback<PointerMoveEvent>(e =>
        {
            if (!dragging) return;
            float delta = (vertical ? e.position.x : e.position.y) - startPos;
            float next = Mathf.Clamp(startSize + sign * delta, min, max);
            if (vertical) target.style.width = next; else target.style.height = next;
            if (statusLabel != null) statusLabel.text = label + " " + Mathf.RoundToInt(next);
            e.StopPropagation();
        });
        h.RegisterCallback<PointerUpEvent>(e =>
        {
            if (!dragging) return;
            dragging = false;
            if (h.HasPointerCapture(e.pointerId)) h.ReleasePointer(e.pointerId);
            Paint(false);
            e.StopPropagation();
        });
        int index = parent.IndexOf(insertBefore);
        if (index < 0) parent.Add(h); else parent.Insert(index, h);
        return h;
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
    // ---------- 顶栏 ----------
    Button ddgiButton, traceButton, traceToggleButton;
    VisualElement tracePreview;
    bool showTracePreview;
    Texture lastTracePreview;

    void BuildBar()
    {
        var bar=Box(root,"bar");
        var brand=new Label("导演片场");brand.AddToClassList("brand");bar.Add(brand);
        Tool(bar,"arrow-back-up","撤销",()=>app.Undo());
        Tool(bar,"arrow-forward-up","重做",()=>app.Redo());
        titleLabel=new Label();titleLabel.AddToClassList("bar-title");bar.Add(titleLabel);
        ddgiButton=Tool(bar,"sun","DDGI 实时间接光开关",()=>{
            var st=app.Project.StageAt(app.Frame);
            app.Edit(st.enableDDGI?"关闭 DDGI 间接光":"开启 DDGI 间接光",()=>st.enableDDGI=!st.enableDDGI);
            seenKey="";
        },"DDGI");
        ddgiButton.style.width=StyleKeyword.Auto;ddgiButton.style.paddingLeft=8;ddgiButton.style.paddingRight=8;ddgiButton.style.flexDirection=FlexDirection.Row;
        traceToggleButton=Tool(bar,"eye","切换实时视图 / 路径追踪校样",()=>{showTracePreview=!showTracePreview;},"校样");
        traceToggleButton.style.width=StyleKeyword.Auto;traceToggleButton.style.paddingLeft=8;traceToggleButton.style.paddingRight=8;traceToggleButton.style.flexDirection=FlexDirection.Row;
        traceToggleButton.style.display=DisplayStyle.None;
        traceButton=Tool(bar,"sparkles","GPU 路径追踪校样（点击开始/取消）",()=>{
            if(app.Tracing)app.CancelTrace();
            else{showTracePreview=true;app.TraceStill();}
        },"光追");
        traceButton.style.width=StyleKeyword.Auto;traceButton.style.paddingLeft=8;traceButton.style.paddingRight=8;traceButton.style.flexDirection=FlexDirection.Row;
        Tool(bar,"file-plus","新建",()=>{selectedBeat=null;app.NewProject();});
        Tool(bar,"folder-open","打开",()=>app.Open());
        Tool(bar,"device-floppy","保存",()=>app.Save());
        inspectorButton=Tool(bar,"adjustments","属性",ToggleInspector);
        var export=Tool(bar,"movie","导出影片 / 光追高质量定稿",ToggleExportMenu,"导出");export.AddToClassList("primary");
    }

    VisualElement exportPopup;
    int exportQualityTier = 1; // 0=极速, 1=标准光追, 2=电影光追
    void CloseExportMenu()
    {
        if(exportPopup!=null){exportPopup.RemoveFromHierarchy();exportPopup=null;}
    }
    void ToggleExportMenu()
    {
        if(exportPopup!=null){CloseExportMenu();return;}
        var p=app.Project;
        exportPopup=Box(root,"plan");
        exportPopup.style.top=52;exportPopup.style.right=12;exportPopup.style.bottom=StyleKeyword.Auto;
        exportPopup.style.width=272;
        exportPopup.RegisterCallback<PointerDownEvent>(e=>e.StopPropagation());

        var head=Box(exportPopup,"insp-head");head.style.marginBottom=8;
        head.Add(Icon("movie"));
        var title=new Label("导出");title.AddToClassList("insp-title");head.Add(title);
        var x=Tool(head,"x","关闭",CloseExportMenu);x.style.marginLeft=StyleKeyword.Auto;

        void RefreshPopup(){CloseExportMenu();ToggleExportMenu();}

        var resLbl=new Label("清晰度");resLbl.AddToClassList("field-label");exportPopup.Add(resLbl);
        var resRow=Box(exportPopup,"row");resRow.style.marginBottom=8;
        void ResBtn(string label,int w,int h){
            resRow.Add(Button(label,app.ExportWidth==w && app.ExportHeight==h,()=>{
                app.Edit("改导出清晰度",()=>{p.canvasWidth=w;p.canvasHeight=h;});
                app.ExportWidth=w;app.ExportHeight=h;
                RefreshPopup();
            }));
        }
        ResBtn("720p",1280,720);ResBtn("1080p",1920,1080);ResBtn("2K",2560,1440);ResBtn("4K",3840,2160);

        var qualLbl=new Label("画质");qualLbl.AddToClassList("field-label");exportPopup.Add(qualLbl);
        var qualRow=Box(exportPopup,"row");qualRow.style.marginBottom=12;
        void QualBtn(string label,int tier,int spp,int bounces){
            qualRow.Add(Button(label,exportQualityTier==tier,()=>{
                exportQualityTier=tier;
                if(tier>0){
                    app.Edit("改导出画质",()=>{p.movieSamples=spp;p.pictureSamples=Mathf.Max(spp,64);p.rayBounces=bounces;});
                    app.MovieSamples=spp;app.StillSamples=Mathf.Max(spp,64);app.PathBounces=bounces;
                }
                RefreshPopup();
            }));
        }
        QualBtn("极速",0,32,3);
        QualBtn("标准光追",1,64,5);
        QualBtn("电影光追",2,128,8);

        var videoBtn=Tool(exportPopup,"movie","导出 MP4 视频",()=>{
            CloseExportMenu();
            if(exportQualityTier==0)app.Export();
            else app.ExportTraced();
        },"导出视频");
        videoBtn.AddToClassList("primary");videoBtn.style.width=Length.Percent(100);videoBtn.style.height=36;videoBtn.style.marginBottom=8;

        var picBtn=Button("保存当前画面（高清图）",false,()=>{CloseExportMenu();app.ChoosePicture(false);});
        picBtn.style.width=Length.Percent(100);
        exportPopup.Add(picBtn);
    }

    // ---------- 左侧：图标栏和卡片 ----------
    void BuildRail(VisualElement parent)
    {
        var rail=Box(parent,"rail");
        void Add(string id,string icon,string name){
            railButtons[id]=Tool(rail,icon,name,()=>SelectTab(id));
            var l=new Label(name){pickingMode=PickingMode.Ignore};l.AddToClassList("rail-label");rail.Add(l);
        }
        Add("cast", "users", "演员");
        Add("moves", "swords", "动作");
        Add("props", "box", "物件");
        Add("stage", "building-arch", "场景");
        Add("lighting", "bulb", "灯光");
        Add("environment", "wind", "环境");
        Add("camera", "video", "镜头");
    }
    void BuildDrawer(VisualElement parent)
    {
        drawer=Box(parent,"drawer");
        drawerTitle=new Label();drawerTitle.AddToClassList("drawer-title");drawer.Add(drawerTitle);
        whoRow=Box(drawer,"who");
        var scroll=new ScrollView(ScrollViewMode.Vertical);scroll.style.flexGrow=1;drawer.Add(scroll);
        scroll.verticalScrollerVisibility=ScrollerVisibility.Hidden;scroll.horizontalScrollerVisibility=ScrollerVisibility.Hidden;
        grid=Box(scroll.contentContainer,"grid");
    }
    void SelectTab(string id)
    {
        bool changed = tab != id;
        tab = id;
        if (drawer != null) drawer.EnableInClassList("wide", id == "moves");
        foreach (var pair in railButtons) pair.Value.EnableInClassList("on", pair.Key == id);
        if (changed && inspector is ScrollView scroll) scroll.scrollOffset = Vector2.zero;
        FillDrawer();
        FillInspector();
    }
    VisualElement Card(string name,Texture2D image,string icon,bool on,Action click) => CardIn(grid, name, image, icon, on, click);
    VisualElement CardIn(VisualElement parent,string name,Texture2D image,string icon,bool on,Action click)
    {
        var card=Box(parent,"card");if(on)card.AddToClassList("on");
        if(image!=null){var thumb=Box(card,"card-thumb");thumb.style.backgroundImage=image;thumb.pickingMode=PickingMode.Ignore;}
        else if(!string.IsNullOrEmpty(icon)){var i=Icon(icon);i.AddToClassList("card-icon");card.Add(i);}
        var label=new Label(name){pickingMode=PickingMode.Ignore};label.AddToClassList("card-name");card.Add(label);
        if(click!=null)card.RegisterCallback<ClickEvent>(_=>click());
        return card;
    }

    void FillDrawer()
    {
        if(grid==null)return;
        grid.Clear();whoRow.Clear();
        drawerTitle.style.display=DisplayStyle.Flex;
        var p=app.Project;var beat=selectedBeat==null?null:app.FightBeatById(selectedBeat);
        whoRow.style.display=tab=="moves"&&p.actors.Count>0?DisplayStyle.Flex:DisplayStyle.None;
        if(tab=="cast"){
            drawerTitle.text="点一下加入片场";
            foreach(var preset in FilmCastPreset.Installed()){string name=preset.name;Card(name,null,"user-plus",false,()=>{var a=app.FightAddActor(name);if(a!=null)acting=a.id;});}
            foreach(string asset in app.Stage.ActorAssets()){
                if(ImportedCastGlb.Has(asset))continue;
                string label=asset=="Shino"?"志乃 · 日系":asset=="Sakurada"?"樱田 · 日系":asset;
                Card(label,null,"user-plus",false,()=>{var a=app.FightAddActor(asset);if(a!=null)acting=a.id;});
            }
            foreach(var a in p.actors){
                string id=a.id;var card=Card(a.name,null,"user",id==acting,()=>{acting=id;FillDrawer();});
                card.AddToClassList("wide");
                var remove=Tool(card,"x","移出片场",()=>{if(acting==id)acting=null;app.FightRemoveActor(id);});remove.style.marginLeft=StyleKeyword.Auto;
            }
        }else if(tab=="moves"){
            drawerTitle.style.display=DisplayStyle.None;
            for(int i=0;i<p.actors.Count;i++){
                var a=p.actors[i];string id=a.id;
                var chip=Box(whoRow,"who-chip");chip.AddToClassList(i%2==0?"a":"b");if(Acting()==a)chip.AddToClassList("on");
                chip.Add(Icon("user"));chip.Add(Text(a.name));
                chip.RegisterCallback<ClickEvent>(_=>{acting=id;FillDrawer();});
            }
            var holder=Acting();
            var columns=Box(grid,"move-columns");
            var selfCol=Box(columns,"move-col");selfCol.AddToClassList("self");
            var selfTitle=new Label("用于自己");selfTitle.AddToClassList("move-col-title");selfCol.Add(selfTitle);
            var selfBody=Box(selfCol,"move-col-body");
            var foeCol=Box(columns,"move-col");foeCol.AddToClassList("foe");
            var foeTitle=new Label("用于别人");foeTitle.AddToClassList("move-col-title");foeCol.Add(foeTitle);
            var foeBody=Box(foeCol,"move-col-body");
            if(holder!=null){
                var seen=new HashSet<string>();
                void AddClip(string key,string label){
                    if(string.IsNullOrEmpty(key)||!seen.Add(key))return;
                    string shown=string.IsNullOrEmpty(label)?key:label;
                    string clipKey=key;
                    var row=CardIn(selfBody,shown,app.Stage.MotionPicture(holder,clipKey),null,false,null);
                    row.RegisterCallback<PointerEnterEvent>(_=>ShowClipHover(holder,clipKey));
                    row.RegisterCallback<PointerLeaveEvent>(_=>ScheduleEndHover());
                    row.RegisterCallback<PointerDownEvent>(e=>BeginClipDrag(clipKey,shown,e));
                }
                foreach(var clipName in app.Stage.ClipsFor(holder.asset))AddClip(clipName,clipName);
                if(p.importedMotions!=null)foreach(var motion in p.importedMotions)AddClip(motion.asset,motion.name);
                // 片库动捕（走/跑/台阶等）：还没导入工程的列出来，点一下导入；导入后出现在上面，可拖到时间线。
                var catalog=LocomotionLibrary.Installed?.motions;
                if(catalog!=null)foreach(var entry in catalog){
                    if(p.importedMotions!=null && p.importedMotions.Exists(m=>m.asset==entry.asset))continue;
                    var entryRef=entry;
                    var card=CardIn(selfBody,entry.name,null,null,false,null);
                    Tip(card,"片库动捕 · 点一下导入工程");
                    card.RegisterCallback<ClickEvent>(_=>{app.OpenLibraryMotion(entryRef,_=>FillDrawer());});
                }
            }
            var moves=new List<FightMove>(FightLibrary.All);
            moves.Sort((x,y)=>x.combo!=y.combo?(x.combo?-1:1):x.weapon!=y.weapon?(x.weapon?1:-1):0);
            foreach(var move in moves){
                if(!move.IsAttack || !string.IsNullOrEmpty(move.pairOf))continue;
                string id=move.id;
                var card=CardIn(foeBody,move.name,app.Stage.MotionPicture(holder,id),null,false,null);
                card.RegisterCallback<PointerEnterEvent>(_=>{if(holder!=null)ShowFightHover(holder,id);});
                card.RegisterCallback<PointerLeaveEvent>(_=>ScheduleEndHover());
                card.RegisterCallback<PointerDownEvent>(e=>BeginCardDrag(id,e));
            }
        }else if(tab=="props"){
            FillPropCards();
        }else if(tab=="combat"){
            FillCombatCards();
        }else if(tab=="skills"){
            drawerTitle.text = beat == null ? "先在时间线上点一招" : "这一招如何呈现";
            string[] formIcons={"hand-stop","circle-dot","sword","bolt","bulb","snowflake","tornado"};
            string current=beat==null?null:beat.ranged?(string.IsNullOrEmpty(beat.form)?"orb":beat.form):"";
            for(int i=0;i<DirectorApp.FightForms.Length;i++){
                string form=DirectorApp.FightForms[i];
                Card(DirectorApp.FightFormName(form),null,formIcons[i],current==form,()=>{if(RequireBeat())app.FightSetForm(selectedBeat,form);});
            }
        }else if(tab=="stage"){
            drawerTitle.text="场地、时间和天气";
            var s=p.stage;
            bool hasCourse=p.props.Exists(x=>x.id==DirectorApp.MotionCoursePropId);
            string activeSet=hasCourse?"MotionCourse":s.set;
            Card("演武台",null,"building-arch",!hasCourse&&s.set=="Arena",()=>app.FightStage("Arena",s.hour,s.rain));
            Card("摄影棚",null,"box",!hasCourse&&s.set=="Studio",()=>app.FightStage("Studio",s.hour,s.rain));
            Card("海港",null,"mountain",!hasCourse&&s.set=="Harbor",()=>app.FightStage("Harbor",s.hour,s.rain));
            Card("彩块地形",null,"box",hasCourse,()=>app.FightStage("MotionCourse",s.hour,s.rain));
            bool night=s.hour>=19||s.hour<6,dusk=!night&&s.hour>=16.5f;
            Card("白天",null,"sun",!night&&!dusk,()=>app.FightStage(activeSet,13,s.rain));
            Card("黄昏",null,"sunset",dusk,()=>app.FightStage(activeSet,17.6f,s.rain));
            Card("夜晚",null,"moon",night,()=>app.FightStage(activeSet,21.5f,s.rain));
            Card("下雨",null,"cloud-rain",s.rain>.05f,()=>app.FightStage(activeSet,s.hour,s.rain>.05f?0:.55f));
        }else if(tab=="lighting"){
            drawerTitle.text="灯光 · DDGI · 后期";
            var st=p.StageAt(app.Frame);
            var look=p.LookAt(app.Frame);
            Card("DDGI 间接光",null,"sun",st.enableDDGI,()=>app.Edit("切换 DDGI 间接光",()=>st.enableDDGI=!st.enableDDGI));
            Card(app.Tracing?"取消光追":"路径追踪",null,"sparkles",app.Tracing,()=>{if(app.Tracing)app.CancelTrace();else{showTracePreview=true;app.TraceStill();}});
            Card("＋ 柔光灯",null,"bulb",false,()=>{
                var lamp=CreateStudioLamp("柔光灯 "+(p.lamps.Count+1),new Vector3(-1.3f,1.4f,-1.6f),Color.white,4f,0.52f);
                app.Edit("添加柔光灯",()=>p.lamps.Add(lamp));selectedLampId=lamp.id;FillDrawer();FillInspector();
            });
            Card("三点布光",null,"star",false,()=>{
                var key=CreateStudioLamp("主光",new Vector3(-1.4f,1.25f,-1.5f),new Color(1f,.86f,.72f),4.5f,0.6f);
                var fill=CreateStudioLamp("补光",new Vector3(1.4f,.45f,-1.35f),new Color(.72f,.84f,1f),1.5f,0.9f);
                var back=CreateStudioLamp("轮廓光",new Vector3(.85f,1.15f,1.1f),new Color(.77f,.89f,1f),3.5f,0.25f);
                app.Edit("添加人像三点布光",()=>{p.lamps.Add(key);p.lamps.Add(fill);p.lamps.Add(back);});selectedLampId=key.id;FillDrawer();FillInspector();
            });
            Card("柔光箱",null,"camera",false,()=>{
                var lamp=CreateStudioLamp("特写柔光箱",new Vector3(-0.6f,0.5f,-1.0f),Color.white,1.2f,0.35f);
                lamp.rectangular=true;lamp.width=0.70f;lamp.height=0.24f;
                app.Edit("添加特写柔光箱",()=>p.lamps.Add(lamp));selectedLampId=lamp.id;FillDrawer();FillInspector();
            });
            if(look!=null)Card("电影色调",null,"movie",look.filmic,()=>app.Edit("切换电影色调",()=>look.filmic=!look.filmic));
            foreach(var lamp in p.lamps){
                string lid=lamp.id;
                var card=Card(lamp.name+(lamp.enabled?"":" · 关"),null,"bulb",selectedLampId==lid,()=>{selectedLampId=lid;SetInspector(true);FillInspector();});
                card.AddToClassList("wide");
                var rm=Tool(card,"x","删除此灯",()=>{app.Edit("删除片场灯",()=>{p.lamps.RemoveAll(x=>x.id==lid);if(selectedLampId==lid)selectedLampId="";});FillDrawer();FillInspector();});
                rm.style.marginLeft=StyleKeyword.Auto;
            }
        }else{
            drawerTitle.text = "快捷构图与机位";
            Card("全景", null, "users", false, () => ApplyCameraPreset("wide"));
            Card("中景", null, "user", false, () => ApplyCameraPreset("mid"));
            Card("特写", null, "zoom-in", false, () => ApplyCameraPreset("close"));
            Card("低机位", null, "arrow-up", false, () => ApplyCameraPreset("low"));
            Card("过肩", null, "eye", false, () => ApplyCameraPreset("shoulder"));
            Card("俯拍", null, "layout-align-top", false, () => ApplyCameraPreset("top"));
            Card("拖摄影机", null, "perspective", directorViewMode == "persp", () =>
            {
                SetDirectorViewMode("persp");
                viewportFocus = "camera";
                gizmoTool = GizmoTool.Move;
                RefreshGizmoToolbar();
            });
            Card("记机位键", null, "keyframes", false, RecordCameraKeyAtCurrentFrame);
            Card("从头开拍", null, "player-play", app.Playing, () =>
            {
                if (directorViewMode != "film") SetDirectorViewMode("film");
                app.Seek(0);
                if (!app.Playing) app.TogglePlay();
            });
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
        rehearsalPreview = Box(viewport, "rehearsal-preview");
        rehearsalPreview.pickingMode = PickingMode.Ignore;
        rehearsalPreview.style.display = DisplayStyle.None;
        tracePreview = Box(viewport, "rehearsal-preview");
        tracePreview.pickingMode = PickingMode.Ignore;
        tracePreview.style.display = DisplayStyle.None;
        walkOverlay=new VisualElement{pickingMode=PickingMode.Ignore};
        walkOverlay.style.position=Position.Absolute;
        walkOverlay.style.left=walkOverlay.style.top=walkOverlay.style.right=walkOverlay.style.bottom=0;
        walkOverlay.generateVisualContent+=DrawWalkPreview;
        viewport.Add(walkOverlay);
        subtitle = new Label { pickingMode = PickingMode.Ignore };
        subtitle.AddToClassList("stage-subtitle");
        viewport.Add(subtitle);
        hint=Box(viewport,"hint");hint.pickingMode=PickingMode.Ignore;
        statusLabel=new Label{pickingMode=PickingMode.Ignore};statusLabel.AddToClassList("status");viewport.Add(statusLabel);
        BuildViewportPoseOverlay();
        BuildWalkTransport();
        ghost=Box(root,"ghost");ghost.pickingMode=PickingMode.Ignore;ghost.style.display=DisplayStyle.None;
        ghostLabel=new Label{pickingMode=PickingMode.Ignore};ghostLabel.AddToClassList("tool-text");
        ghostLabel.style.whiteSpace=WhiteSpace.Normal;ghostLabel.style.unityTextAlign=TextAnchor.MiddleCenter;ghostLabel.style.fontSize=11;
        ghost.Add(ghostLabel);
    }
    void BuildWalkTransport()
    {
        walkTransport=Box(viewport,"plan");
        walkTransport.style.left=12;walkTransport.style.top=10;
        walkTransport.style.right=StyleKeyword.Auto;walkTransport.style.bottom=StyleKeyword.Auto;
        walkTransport.style.width=StyleKeyword.Auto;walkTransport.style.maxWidth=Length.Percent(96);
        walkTransport.style.display=DisplayStyle.None;
        walkTransport.RegisterCallback<PointerDownEvent>(e=>e.StopPropagation());
        walkTransportStatus=new Label{pickingMode=PickingMode.Ignore};walkTransportStatus.AddToClassList("plan-line");
        walkTransport.Add(walkTransportStatus);
        var row=Box(walkTransport,"row");row.style.marginBottom=0;
        walkPlay=(Button)Button("暂停",false,()=>app.TogglePlay());row.Add(walkPlay);
        walkReplay=(Button)Button("从头重看",false,()=>app.ReplayRouteRehearsal(walkDraft));row.Add(walkReplay);
        walkAdopt=(Button)Button("采用并记录步态",true,()=>AdoptWalk(true));row.Add(walkAdopt);
        walkAdoptKeys=(Button)Button("只写入行走键",false,()=>AdoptWalk(false));row.Add(walkAdoptKeys);
        row.Add(Button("取消预演",false,StopWalkPreview));
    }

    void UpdateWalkTransport()
    {
        bool active=app.IsRouteRehearsing(walkDraft);
        bool visible=walkTransport.style.display.value==DisplayStyle.Flex;
        if(active!=visible){
            walkTransport.style.display=active?DisplayStyle.Flex:DisplayStyle.None;
            inspector.SetEnabled(!active);
            if(active){
                walkTransport.BringToFront();
                ClosePlan();
                if(aiSettings!=null)ToggleAiSettings();
            }
        }
        if(!active)return;
        bool ready=app.PlayblastReady;
        var display=ready?DisplayStyle.Flex:DisplayStyle.None;
        walkPlay.style.display=walkReplay.style.display=walkAdopt.style.display=walkAdoptKeys.style.display=display;
        walkPlay.text=app.Playing?"暂停":"播放";
        var rehearsal=walkDraft.rehearsal;
        walkTransportStatus.text=ready
            ? $"步态预演 · {app.Frame} / {walkDraft.end} 帧 · 到点偏差 {rehearsal.arrivalError*100:0.0} 厘米" +
                $"\n蓝线：实走轨迹　金色十字：目标　{(app.Playing?"原速播放":app.Frame==walkDraft.end?"已到达末帧":"已暂停")}"
            : app.RouteLoadingMotions?"正在准备步态素材…（可取消）":
                app.RouteSolving?"正在为演员匹配步态并求解…（可取消）":app.PlayblastProgress;
    }

    void FillHint()
    {
        hint.Clear();
        var p=app.Project;
        if (p.actors.Count > 0 || p.props.Count > 0)
        {
            hint.style.display = DisplayStyle.None;
            return;
        }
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
    bool PropScreenRect(string propId,out Rect rect)
    {
        rect=default;
        if(!app.PropBounds(propId,out var b))return false;
        var cam=app.Stage.FilmCamera;bool any=false;float xMin=0,xMax=0,yMin=0,yMax=0;
        for(int i=0;i<8;i++){
            var corner=b.center+Vector3.Scale(b.extents,new Vector3((i&1)==0?-1:1,(i&2)==0?-1:1,(i&4)==0?-1:1));
            var s=cam.WorldToScreenPoint(corner);if(s.z<=0)return false;
            if(!any){xMin=xMax=s.x;yMin=yMax=s.y;any=true;}
            else{xMin=Mathf.Min(xMin,s.x);xMax=Mathf.Max(xMax,s.x);yMin=Mathf.Min(yMin,s.y);yMax=Mathf.Max(yMax,s.y);}
        }
        rect=Rect.MinMaxRect(xMin,yMin,xMax,yMax);return true;
    }
    StageProp PropAt(Vector2 panelPoint)
    {
        var screen=ToScreen(panelPoint);StageProp best=null;float smallest=float.MaxValue;
        foreach(var p in app.Project.props)
            if(PropScreenRect(p.id,out var r) && r.Contains(screen) && r.width*r.height<smallest){smallest=r.width*r.height;best=p;}
        return best;
    }

    // ---------- 手势：拖招式卡、拖演员、拖场景物件 ----------
    string dragMove,dragClipKey,dragClipLabel;Vector2 dragFrom;bool dragMoved;
    Label ghostLabel;
    CastActor dragActor;StageProp dragProp;float dragHeight;
    void ArmGhost(Texture2D image)
    {
        if(image!=null)ghost.style.backgroundImage=image;
        else ghost.style.backgroundImage=StyleKeyword.None;
        ghost.style.width=74;ghost.style.height=74;
        if(ghostLabel!=null)ghostLabel.text="";
    }
    void BeginCardDrag(string move,PointerDownEvent e)
    {
        dragMove=move;dragClipKey=null;dragFrom=e.position;dragMoved=false;
        ArmGhost(app.Stage.MotionPicture(Acting(),move));
        root.CapturePointer(e.pointerId);e.StopPropagation();
    }
    void BeginClipDrag(string key,string label,PointerDownEvent e)
    {
        dragClipKey=key;dragClipLabel=label;dragMove=null;dragFrom=e.position;dragMoved=false;
        ArmGhost(app.Stage.MotionPicture(Acting(),key));
        root.CapturePointer(e.pointerId);e.StopPropagation();
    }
    void OnViewportDown(PointerDownEvent e)
    {
        CloseAddTrackMenu();
        CloseExportMenu();
        if(app.RouteRehearsing){e.StopPropagation();return;}
        if(PickWalkDestination(e)){e.StopPropagation();return;}
        if(TryBeginViewportGizmoOrBoneDown(e)){e.StopPropagation();return;}

        var actor=ActorAt(e.position);
        if(actor!=null){
            bool isDoubleClick = e.clickCount >= 2 || (lastClickedActorId == actor.id && Time.unscaledTime - lastClickedActorTime < 0.36f);
            lastClickedActorId = actor.id;
            lastClickedActorTime = Time.unscaledTime;

            acting=actor.id;
            viewportFocus="actor";
            selectedBeat=null;
            if(tab=="moves"||tab=="cast"||tab=="camera")FillDrawer();
            FillInspector();
            FillTimeline();

            if(isDoubleClick){
                SetSkeletonMode(true);
                e.StopPropagation();
                return;
            }
            if(skeletonMode)SetSkeletonMode(false);
            if(app.Playing||app.Exporting)return;
            StagePlayback.Route(actor,app.Frame,out var pos,out _);
            dragActor=actor;dragProp=null;dragFrom=e.position;dragMoved=false;dragHeight=pos.y;
            root.CapturePointer(e.pointerId);
            return;
        }
        var prop=PropAt(e.position);
        if(prop!=null){
            if(skeletonMode)SetSkeletonMode(false);
            selectedProp=prop.id;
            viewportFocus="prop";
            selectedBeat=null;
            SetInspector(true);
            if(tab=="props")FillDrawer();
            FillInspector();
            gizmoOverlay?.MarkDirtyRepaint();
            if(app.Playing||app.Exporting)return;
            dragProp=prop;dragActor=null;dragFrom=e.position;dragMoved=false;dragHeight=prop.position.y;
            root.CapturePointer(e.pointerId);
            return;
        }
        if(skeletonMode)SetSkeletonMode(false);
        viewportFocus=null;
        gizmoOverlay?.MarkDirtyRepaint();
    }
    void OnPointerMove(PointerMoveEvent e)
    {
        lastPanelPointer=e.position;
        if(scrubbing){Scrub(e.position);return;}
        if(HandleViewportPoseMove(e))return;
        if(dragBlock!=null){DragBlock(e.position);return;}
        if(dragMove!=null || dragClipKey!=null){
            if(((Vector2)e.position-dragFrom).sqrMagnitude>64)dragMoved=true;
            if(dragMoved){
                if(!PointerOverMoveCard() && !viewport.worldBound.Contains(e.position))PauseHoverStudio();
                ghost.style.display=DisplayStyle.Flex;ghost.style.left=e.position.x-38;ghost.style.top=e.position.y-38;
            }
            return;
        }
        if(dragActor==null && dragProp==null)return;
        if(!dragMoved){
            if(((Vector2)e.position-dragFrom).sqrMagnitude<64)return;
            dragMoved=true;app.BeginDrag("挪动 "+(dragActor!=null?dragActor.name:dragProp.name));
        }
        var ray=app.Stage.FilmCamera.ScreenPointToRay(ToScreen(e.position));
        if(Mathf.Abs(ray.direction.y)<1e-4f)return;
        float t=(dragHeight-ray.origin.y)/ray.direction.y;if(t<=0)return;
        var point=ray.origin+ray.direction*t;
        var clamped=new Vector3(Mathf.Clamp(point.x,-12,12),dragHeight,Mathf.Clamp(point.z,-8,8));
        if(dragActor!=null){
            if(dragActor.path!=null && dragActor.path.Count>0){
                var key=dragActor.path.Find(k=>k.frame==app.Frame);
                if(key==null){
                    StagePlayback.Route(dragActor,app.Frame,out _,out float facing);
                    key=new MoveKey{frame=app.Frame,yaw=facing,ease=true};
                    dragActor.path.Add(key);
                    dragActor.path.Sort((a,b)=>a.frame.CompareTo(b.frame));
                }
                key.position=clamped;
            }
            if(app.Frame==0 || dragActor.path==null || dragActor.path.Count==0)dragActor.position=clamped;
        }else if(dragProp!=null){
            var key=dragProp.motion?.Find(k=>k.frame==app.Frame);
            if(key!=null)key.position=clamped;
            else dragProp.position=clamped;
        }
        app.PreviewDrag();
    }
    void OnPointerUp(PointerUpEvent e)
    {
        if(root.HasPointerCapture(e.pointerId))root.ReleasePointer(e.pointerId);
        if(scrubbing){scrubbing=false;return;}
        if(EndViewportPoseDrag())return;
        if(dragBlock!=null){EndBlockDrag();return;}
        if(dragClipKey!=null){
            string key=dragClipKey,label=dragClipLabel;bool moved=dragMoved;
            dragClipKey=null;ghost.style.display=DisplayStyle.None;
            ghost.style.width=74;ghost.style.height=74;
            if(!moved || PointerOverMoveCard()){PinClip(Acting(),key);return;}
            if(!TryReceiveDrop(e.position,out var actor,out int frame)){statusLabel.text="拖到角色身上，或拖到他的时间线上";EndHoverPreview();return;}
            if(!ClipFitsActor(actor,key)){statusLabel.text=actor.name+" 没有这段自身动作";EndHoverPreview();return;}
            OpenClipApply(actor,key,label,frame);
            return;
        }
        if(dragMove!=null){
            string move=dragMove;bool moved=dragMoved;dragMove=null;ghost.style.display=DisplayStyle.None;
            if(!moved || PointerOverMoveCard()){PinFight(Acting(),move);return;}
            PlaceFightDrop(move,e.position);
            EndHoverPreview();
            return;
        }
        if(dragActor!=null || dragProp!=null){
            if(dragMoved)app.EndDrag();
            dragActor=null;dragProp=null;
        }
    }

    // ---------- 每帧 ----------
    void Update()
    {
        if(root==null)return;
        DirectorAI.Pump();
        CheckWalkPreview();
        UpdateWalkTransport();
        float wanted=Mathf.Max(1,Mathf.Round(Screen.height/900f*4)/4);
        if(!Mathf.Approximately(panel.scale,wanted))panel.scale=wanted;
        if(!Showing){
            // 导演台是唯一界面，不再切走。
            Show(true);
        }
        if(Input.GetKeyDown(KeyCode.Escape)&&clipPreview)CloseClipApply();
        else if(Input.GetKeyDown(KeyCode.Escape)&&app.IsRouteRehearsing(walkDraft)){StopWalkPreview();UpdateWalkTransport();}
        else if(Input.GetKeyDown(KeyCode.Escape)&&skeletonMode)SetSkeletonMode(false);
        if(Input.GetKeyDown(KeyCode.Space) && !clipPreview && !(root.focusController.focusedElement is TextField))app.TogglePlay();
        // 删除键同时认 Delete 与 Backspace（很多键盘上标 delete 的其实是退格）。
        // 文本框聚焦时按这两个键是编辑文字，不删工程对象。
        if (!clipPreview && !(root.focusController.focusedElement is TextField) &&
            (Input.GetKeyDown(KeyCode.Delete) || Input.GetKeyDown(KeyCode.Backspace)))
        {
            // 通用删除：关键帧 → 轨道 → 场景里的演员/道具，按当前选中的来。
            DeleteSelection();
        }
        if(!(root.focusController.focusedElement is TextField)){
            if(Input.GetKeyDown(KeyCode.W))SetGizmoTool(GizmoTool.Move);
            else if(Input.GetKeyDown(KeyCode.E))SetGizmoTool(GizmoTool.Rotate);
            else if(Input.GetKeyDown(KeyCode.R))SetGizmoTool(GizmoTool.Scale);
        }
        var p=app.Project;
        int contextFrame = app.RouteRehearsing ? walkStart : app.Playing ? -1 : app.Frame;
        string key = selectedBeat + "|" + acting + "|" + tab + "|" + contextFrame + "|" + app.RouteRehearsing + "|" + selectedProp + "|" +
            viewportFocus + "|" + skeletonMode + "|" + activeWriteSubTrack + "|" + selectedActionCueIndex + "|" +
            selectedCombat + "|" + selectedBoard + "|" + selectedSpeech + "|" + p.actors.Count + "|" +
            p.fight.Count + "|" + p.props.Count + "|" + p.combatCues.Count + "|" + Mathf.RoundToInt(laneCam.worldBound.width);
        if(app.Revision!=seenRevision || key!=seenKey){
            seenRevision=app.Revision;seenKey=key;
            if(selectedBeat!=null && app.FightBeatById(selectedBeat)==null)selectedBeat=null;
            // 换了选中的招式就展开右栏；同一招在手时尊重玩家收起的动作。
            if(selectedBeat!=inspectorBeat){inspectorBeat=selectedBeat;if(selectedBeat!=null)SetInspector(true);}
            titleLabel.text=p.title;
            FillDrawer();FillHint();FillTimeline();FillInspector();
            if(skeletonMode && !clipPreview)FillBoneWindow();
        }
        // 特写材质打开时：机位跟随当前演员做面部特写；工程一变就重跑路径追踪，让调参实时可见。
        SyncFaceCloseUp();
        // 局部循环：播到影响范围末尾就跳回开头。
        if (localLoop && app.Playing && localLoopCenter >= 0)
        {
            var loopActor = Acting();
            var loopPose = loopActor?.poses?.Find(k => k.start == localLoopCenter);
            int half = loopPose != null ? Mathf.Max(1, loopPose.displacementWidth) : 6;
            if (app.Frame > localLoopCenter + half) app.Seek(Mathf.Max(0, localLoopCenter - half));
        }
        if((hairClothOpen||skinOpen) && !app.Tracing && app.Revision!=portraitTracedRevision)RetracePortrait();
        var speech = p.dialogue.FindLast(cue => !string.IsNullOrWhiteSpace(cue.text) &&
            app.Frame >= cue.start && (long)app.Frame < (long)cue.start + cue.length);
        subtitle.text = speech?.text ?? "";
        subtitle.style.display = speech == null ? DisplayStyle.None : DisplayStyle.Flex;
        frameLabel.text=app.Frame+" / "+Mathf.Max(0,p.duration-1)+"　"+(app.Frame/(float)Mathf.Max(1,p.fps)).ToString("0.0")+" 秒";
        playIcon.text=Glyph[app.Playing?"player-pause":"player-play"];
        if(!string.IsNullOrEmpty(app.Status))statusLabel.text=app.Status;
        statusLabel.style.display=app.RouteRehearsing||string.IsNullOrEmpty(statusLabel.text)?DisplayStyle.None:DisplayStyle.Flex;
        PlacePlayhead();
        UpdateViewportPosePins();
        if(clipPreview){app.Stage.TickActionPreview();app.Stage.Evaluate(app.Project,app.Frame);}
    }

    void LateUpdate()
    {
        if(root==null || !Showing)return;
        var cam=app.Stage.FilmCamera;
        if(cam==null)return;
        var area=viewport.worldBound;
        if(float.IsNaN(area.width) || area.width<8 || area.height<8)return;
        // 片场保持作品的画幅，居中放在视口里
        float aspect=app.Project.Aspect,w=area.width,h=area.width/aspect;
        if(h>area.height){h=area.height;w=h*aspect;}
        float x=area.xMin+(area.width-w)*.5f,y=area.yMin+(area.height-h)*.5f,s=Scale;
        if(!app.Exporting && cam.targetTexture==null)
            cam.rect=new Rect(x*s/Screen.width,1-(y+h)*s/Screen.height,w*s/Screen.width,h*s/Screen.height);
        bool cached=app.RouteRehearsing&&app.WatchingPlayblast;
        bool combat=app.InCombatRehearsal&&!app.Exporting;
        if(cached||combat){
            rehearsalPreview.style.left=x-area.xMin;rehearsalPreview.style.top=y-area.yMin;
            rehearsalPreview.style.width=w;rehearsalPreview.style.height=h;
            rehearsalPreview.style.backgroundImage=cached?Background.FromTexture2D(app.PlayblastImage):
                Background.FromRenderTexture(app.CombatRehearsalImage(Mathf.RoundToInt(w*s),Mathf.RoundToInt(h*s)));
            rehearsalPreview.style.display=DisplayStyle.Flex;
        }else if(rehearsalPreview.style.display!=DisplayStyle.None){
            rehearsalPreview.style.backgroundImage=StyleKeyword.None;
            rehearsalPreview.style.display=DisplayStyle.None;
        }
        // 更新顶栏 DDGI 与 GPU 路径追踪校样状态
        if(ddgiButton!=null)ddgiButton.EnableInClassList("on",app.Project.StageAt(app.Frame).enableDDGI);
        var tp=app.TracePreview;
        if(tp!=lastTracePreview){showTracePreview=tp!=null;lastTracePreview=tp;}
        if(tp==null)showTracePreview=false;
        if(traceButton!=null){
            var lbl=traceButton.Q<Label>(className:"tool-text");
            if(lbl!=null)lbl.text=app.Tracing?("取消 "+Mathf.RoundToInt(app.TraceProgress*100)+"%"):"光追";
            traceButton.EnableInClassList("on",app.Tracing);
        }
        bool hasTraceForFrame=tp!=null && app.TraceFrame==app.Frame && !app.Exporting;
        if(traceToggleButton!=null){
            traceToggleButton.style.display=hasTraceForFrame?DisplayStyle.Flex:DisplayStyle.None;
            traceToggleButton.EnableInClassList("on",showTracePreview);
            var lbl=traceToggleButton.Q<Label>(className:"tool-text");
            if(lbl!=null)lbl.text=showTracePreview?"实时":"校样";
        }
        if(tracePreview!=null){
            if(hasTraceForFrame && showTracePreview && tp is RenderTexture rt){
                tracePreview.style.left=x-area.xMin;tracePreview.style.top=y-area.yMin;
                tracePreview.style.width=w;tracePreview.style.height=h;
                tracePreview.style.backgroundImage=Background.FromRenderTexture(rt);
                tracePreview.style.display=DisplayStyle.Flex;
            }else if(tracePreview.style.display!=DisplayStyle.None){
                tracePreview.style.backgroundImage=StyleKeyword.None;
                tracePreview.style.display=DisplayStyle.None;
            }
        }
        if(walkDraft!=null || walkOverlayDirty){
            walkOverlay.MarkDirtyRepaint();
            walkOverlayDirty=walkDraft!=null;
        }
    }
}
