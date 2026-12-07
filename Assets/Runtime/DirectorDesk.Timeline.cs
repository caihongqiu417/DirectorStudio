using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.UIElements;

/* 导演台的时间线、选中一招后的少量控件，以及底部的一句话输入栏。 */
public sealed partial class DirectorDesk
{
    VisualElement timeline,laneCam,laneA,laneB,laneFx,playhead;
    Label headA,headB;
    bool scrubbing;
    VisualElement dragBlock;string dragBeat;float dragStartX;int dragStartFrame;bool blockMoved;
    TextField promptField;

    void BuildTimeline()
    {
        timeline=Box(root,"timeline");
        var transport=Box(timeline,"transport");
        Tool(transport,"player-skip-back","回到开头",()=>app.Seek(0));
        var play=Tool(transport,"player-play","播放 / 暂停（空格）",()=>app.TogglePlay());play.AddToClassList("on");
        playIcon=play.Q<Label>(className:"icon");
        frameLabel=new Label();frameLabel.AddToClassList("frame-label");transport.Add(frameLabel);
        var spacer=new VisualElement();spacer.style.flexGrow=1;transport.Add(spacer);
        Tool(transport,"trash","清空全部招式",()=>{selectedBeat=null;app.FightClear();});
        VisualElement Track(string icon,string tip,out Label head){
            var track=Box(timeline,"track");var h=Box(track,"track-head");h.Add(Icon(icon));
            head=new Label{pickingMode=PickingMode.Ignore};head.AddToClassList("rail-label");head.style.marginLeft=2;h.Add(head);
            Tip(h,tip);
            var lane=Box(track,"lane");
            lane.RegisterCallback<PointerDownEvent>(e=>{if(e.target!=lane)return;scrubbing=true;root.CapturePointer(e.pointerId);Scrub(e.position);});
            return lane;
        }
        laneCam=Track("video","镜头",out _);laneA=Track("user","先出手的演员",out headA);laneB=Track("user","另一名演员",out headB);laneFx=Track("flame","技能与命中",out _);
        playhead=Box(timeline,"playhead");playhead.pickingMode=PickingMode.Ignore;
    }

    float PixelsPerFrame=>Mathf.Max(.5f,laneA.worldBound.width/Mathf.Max(1,app.Project.duration));
    void Scrub(Vector2 panelPoint)
    {
        float x=panelPoint.x-laneA.worldBound.xMin;
        app.Seek(Mathf.RoundToInt(x/PixelsPerFrame));
    }
    void PlacePlayhead()
    {
        float x=laneA.worldBound.xMin-timeline.worldBound.xMin+app.Frame*PixelsPerFrame;
        playhead.style.left=x;
    }

    VisualElement Block(VisualElement lane,float from,float frames,string kind,string label)
    {
        var b=Box(lane,"block");b.AddToClassList(kind);
        b.style.left=from*PixelsPerFrame;b.style.width=Mathf.Max(6,frames*PixelsPerFrame-2);
        if(label!=null)b.Add(Text(label));
        return b;
    }

    void FillTimeline()
    {
        laneCam.Clear();laneA.Clear();laneB.Clear();laneFx.Clear();
        var p=app.Project;
        headA.text=p.actors.Count>0?Short(p.actors[0].name):"";headB.text=p.actors.Count>1?Short(p.actors[1].name):"";
        if(float.IsNaN(laneA.worldBound.width) || laneA.worldBound.width<8)return;
        var ordered=new List<FightBeat>(p.fight);ordered.Sort((x,y)=>x.frame.CompareTo(y.frame));
        for(int i=0;i<ordered.Count;i++){
            var beat=ordered[i];var move=FightLibrary.Find(beat.move);if(move==null)continue;
            string id=beat.id;bool first=p.actors.Count>0 && beat.attacker==p.actors[0].id;
            int frames=app.FightBeatFrames(beat);
            var block=Block(first?laneA:laneB,beat.frame,frames,first?"a":"b",move.name);
            if(id==selectedBeat)block.AddToClassList("sel");
            block.RegisterCallback<PointerDownEvent>(e=>{
                selectedBeat=id;dragBlock=block;dragBeat=id;dragStartX=e.position.x;dragStartFrame=app.FightBeatById(id).frame;blockMoved=false;
                root.CapturePointer(e.pointerId);e.StopPropagation();
            });
            Tip(block,"拖动改时机");
            int until=i+1<ordered.Count?ordered[i+1].frame:Mathf.Min(p.duration,beat.frame+frames);
            var cam=Block(laneCam,beat.frame,Mathf.Max(4,until-beat.frame),"cam",DirectorApp.FightCameraName(beat.camera));
            cam.RegisterCallback<PointerDownEvent>(e=>{selectedBeat=id;SelectTab("camera");e.StopPropagation();});
            var hit=app.FightResult(id);
            if(hit==null || hit.frame<0)continue;
            bool landed=hit.kind!="miss"&&hit.kind!="dodge";
            string outcome=hit.kind=="hit"?(hit.power>=1.5f?"倒地":"受击"):hit.kind=="dodge"?"闪开":hit.kind=="miss"?"落空":hit.kind=="ground"?"躲过":hit.kind=="block"?"格挡":"对拼";
            Block(first?laneB:laneA,hit.frame,p.fps*.8f,"react",outcome).pickingMode=PickingMode.Ignore;
            if(!string.IsNullOrEmpty(hit.skill)){
                var fx=Block(laneFx,beat.frame,Mathf.Max(6,hit.frame-beat.frame),"fx",DirectorApp.FightElementName(hit.skill)+(hit.launch>=0?" · "+DirectorApp.FightFormName(hit.form):""));
                fx.RegisterCallback<PointerDownEvent>(e=>{selectedBeat=id;SelectTab("skills");e.StopPropagation();});
            }
            if(hit.stop>0 && landed)Block(laneFx,hit.frame,hit.stop,"stop",null).pickingMode=PickingMode.Ignore;
            var mark=Box(laneFx,"mark");mark.style.left=hit.frame*PixelsPerFrame;mark.pickingMode=PickingMode.Ignore;
            if(!landed)mark.AddToClassList("miss");
        }
    }
    static string Short(string name)=>string.IsNullOrEmpty(name)?"":name.Length<=3?name:name.Substring(0,3);

    void DragBlock(Vector2 panelPoint)
    {
        var beat=app.FightBeatById(dragBeat);if(beat==null)return;
        float dx=panelPoint.x-dragStartX;
        if(!blockMoved){
            if(Mathf.Abs(dx)<5)return;
            blockMoved=true;app.BeginDrag("挪动这一招");
        }
        beat.frame=Mathf.Clamp(dragStartFrame+Mathf.RoundToInt(dx/PixelsPerFrame),0,Mathf.Max(0,app.Project.duration-2));
        dragBlock.style.left=beat.frame*PixelsPerFrame;
        app.PreviewDrag();
    }
    void EndBlockDrag()
    {
        if(blockMoved)app.EndDrag();
        else{var beat=app.FightBeatById(dragBeat);if(beat!=null)app.Seek(beat.frame);}
        dragBlock=null;dragBeat=null;seenKey="";
    }

    // ---------- 选中一招后的控件 ----------
    void FillInspector()
    {
        inspector.Clear();
        var beat=selectedBeat==null?null:app.FightBeatById(selectedBeat);
        // 没有选中招式时，右栏显示当前页签对象的属性，仍然在同一个窗口里。
        if(beat==null){FillContextInspector();return;}
        var move=FightLibrary.Find(beat.move);string id=beat.id;
        var head=Box(inspector,"insp-head");head.Add(Icon(move!=null&&move.weapon?"sword":"karate"));
        var title=new Label(move?.name??beat.move);title.AddToClassList("insp-title");head.Add(title);
        var close=Tool(head,"x","收起",()=>selectedBeat=null);close.style.marginLeft=StyleKeyword.Auto;

        var hit=app.FightResult(id);
        var result=new Label(app.FightActor(beat.attacker)?.name+" → "+app.FightActor(beat.defender)?.name+
            (hit!=null&&hit.frame>=0?"　第 "+hit.frame+" 帧 "+DirectorApp.FightOutcomeName(hit.kind=="ground"?"dodge":hit.kind):""));
        result.AddToClassList("result");inspector.Add(result);

        // 力度：越大蓄得越久、顿得越长、退得越远
        var power=Box(inspector,"row");var powerIcon=Icon("bolt");power.Add(powerIcon);Tip(powerIcon,"力度");
        var slider=new Slider(.6f,2f){value=beat.power};slider.AddToClassList("slider");power.Add(slider);
        bool sliding=false;
        slider.RegisterValueChangedCallback(e=>{
            var b=app.FightBeatById(id);if(b==null)return;
            if(!sliding){sliding=true;app.BeginDrag("调力度");}
            b.power=e.newValue;app.PreviewDrag();
        });
        slider.RegisterCallback<PointerCaptureOutEvent>(_=>{if(sliding){sliding=false;app.EndDrag();}},TrickleDown.TrickleDown);

        // 快慢：只改出手这段的速度，不动起始帧
        var pace=Box(inspector,"row");var paceIcon=Icon("hourglass");pace.Add(paceIcon);Tip(paceIcon,"快慢");
        var paceSlider=new Slider(.6f,1.8f){value=beat.pace<=0?1:beat.pace};paceSlider.AddToClassList("slider");pace.Add(paceSlider);
        bool pacing=false;
        paceSlider.RegisterValueChangedCallback(e=>{
            var b=app.FightBeatById(id);if(b==null)return;
            if(!pacing){pacing=true;app.BeginDrag("调快慢");}
            b.pace=e.newValue;app.PreviewDrag();
        });
        paceSlider.RegisterCallback<PointerCaptureOutEvent>(_=>{if(pacing){pacing=false;app.EndDrag();}},TrickleDown.TrickleDown);

        var outcome=Box(inspector,"row");
        void Outcome(string value,string icon,string tip)=>Chip(outcome,icon,null,beat.outcome==value||(value=="hit"&&(beat.outcome=="auto"||beat.outcome=="")),tip,
            ()=>app.FightChange(id,"改结果",b=>b.outcome=value));
        Outcome("hit","target","命中");Outcome("block","shield","被格挡");Outcome("dodge","wind","被闪开");Outcome("miss","x","落空");
        Chip(outcome,"run",null,beat.chase,"追上去打",()=>app.FightChange(id,"是否追击",b=>b.chase=!b.chase));

        var forms=Box(inspector,"row");
        string[] formIcons={"hand-stop","circle-dot","sword","bolt","bulb","snowflake","tornado"};
        string current=beat.ranged?(string.IsNullOrEmpty(beat.form)?"orb":beat.form):"";
        for(int i=0;i<DirectorApp.FightForms.Length;i++){
            string form=DirectorApp.FightForms[i];
            Chip(forms,formIcons[i],null,current==form,DirectorApp.FightFormName(form),()=>app.FightSetForm(id,form));
        }

        var elements=Box(inspector,"row");
        string[] icons={"x","flame","bolt","snowflake","wind","crown"};
        for(int i=0;i<DirectorApp.FightElements.Length;i++){
            string element=DirectorApp.FightElements[i];
            Chip(elements,icons[i],null,beat.skill==element,DirectorApp.FightElementName(element),()=>app.FightChange(id,"换技能",b=>b.skill=element));
        }
        var cameras=Box(inspector,"row");
        string[] camIcons={"users","zoom-in","arrow-up","rotate-360","eye","user"};
        for(int i=0;i<DirectorApp.FightCameras.Length;i++){
            string camera=DirectorApp.FightCameras[i];
            Chip(cameras,camIcons[i],null,beat.camera==camera,DirectorApp.FightCameraName(camera),()=>app.FightChange(id,"换机位",b=>b.camera=camera));
        }
        var actions=Box(inspector,"row");
        Chip(actions,"arrows-move",null,false,"攻守互换",()=>app.FightChange(id,"攻守互换",b=>{var t=b.attacker;b.attacker=b.defender;b.defender=t;}));
        Chip(actions,"copy",null,false,"再来一次",()=>{var made=app.FightAddBeat(beat.move,beat.attacker);if(made!=null)selectedBeat=made.id;});
        Chip(actions,"trash",null,false,"删掉这一招",()=>{app.FightRemoveBeat(id);selectedBeat=null;});
    }

    // ---------- 一句话：副导演 ----------
    void BuildPrompt()
    {
        var bar=Box(root,"prompt");
        var spark=Icon("sparkles");bar.Add(spark);
        promptField=new TextField();promptField.AddToClassList("prompt-field");
        Label promptHint=null;
#if UNITY_6000_0_OR_NEWER
        promptField.textEdition.placeholder="两人打三个回合，最后一脚把对手踢倒　／　这一招再重一点";
#else
        // 2022 的 TextField 没有 placeholder。输入为空时在输入框下方显示同一句示例。
        promptHint=new Label("例：两人打三个回合，最后一脚把对手踢倒　／　这一招再重一点");
        promptHint.AddToClassList("prompt-hint");
        promptField.RegisterCallback<ChangeEvent<string>>(e=>promptHint.style.display=e.newValue.Length>0?DisplayStyle.None:DisplayStyle.Flex);
#endif
        promptField.RegisterCallback<KeyDownEvent>(e=>{if(e.keyCode==KeyCode.Return||e.keyCode==KeyCode.KeypadEnter){e.StopPropagation();Ask();}},TrickleDown.TrickleDown);
        bar.Add(promptField);
        if(promptHint!=null)root.Add(promptHint);
        Tool(bar,"settings","副导演用哪个模型",ToggleAiSettings);
        var send=Tool(bar,"arrow-up","让副导演起草",Ask);send.AddToClassList("on");
    }

    DirectorAI.Plan pending;
    void Ask()
    {
        string text=promptField.value?.Trim();
        if(string.IsNullOrEmpty(text))return;
        ClosePlan();
        statusLabel.text="副导演在想…";
        DirectorAI.Draft(app,text,selectedBeat,plan=>{
            if(plan==null || plan.steps.Count==0){statusLabel.text=plan?.note??"没听懂，换个说法试试";return;}
            pending=plan;ShowPlan(plan);statusLabel.text=plan.fromModel?"模型给了一份草案":"按内置规则给了一份草案";
        });
    }
    void ShowPlan(DirectorAI.Plan plan)
    {
        planBox=Box(viewport,"plan");
        var head=Box(planBox,"insp-head");head.Add(Icon("sparkles"));
        var title=new Label("副导演的草案");title.AddToClassList("insp-title");head.Add(title);
        var checks=new List<Toggle>();
        foreach(var step in plan.steps){
            var row=Box(planBox,"row");row.style.flexWrap=Wrap.NoWrap;
            var toggle=new Toggle{value=true};checks.Add(toggle);row.Add(toggle);
            var line=new Label(step.label);line.AddToClassList("plan-line");line.style.flexShrink=1;row.Add(line);
        }
        var actions=Box(planBox,"row");
        var accept=Tool(actions,"circle-dot",null,()=>{
            for(int i=0;i<plan.steps.Count;i++)if(checks[i].value)plan.steps[i].apply(app);
            ClosePlan();promptField.value="";statusLabel.text="已采用，可以撤销";
        },"采用勾选的");accept.AddToClassList("primary");
        Tool(actions,"x","放弃",ClosePlan);
    }
    void ClosePlan()
    {
        if(planBox!=null){planBox.RemoveFromHierarchy();planBox=null;}
        pending=null;
    }

    VisualElement aiSettings;
    void ToggleAiSettings()
    {
        if(aiSettings!=null){aiSettings.RemoveFromHierarchy();aiSettings=null;return;}
        aiSettings=Box(viewport,"plan");aiSettings.style.bottom=12;
        var head=Box(aiSettings,"insp-head");head.Add(Icon("settings"));
        var title=new Label("副导演的模型");title.AddToClassList("insp-title");head.Add(title);
        TextField Field(string label,string value,bool secret=false){
            var f=new TextField(label){value=value};f.isPasswordField=secret;f.style.marginBottom=6;aiSettings.Add(f);return f;
        }
        var url=Field("地址",DirectorAI.Endpoint);var model=Field("模型",DirectorAI.Model);var key=Field("密钥",DirectorAI.Key,true);
        var note=new Label("留空密钥时只用内置规则，不联网。密钥只在本次运行期间保存。");note.AddToClassList("plan-line");aiSettings.Add(note);
        var row=Box(aiSettings,"row");
        Tool(row,"circle-dot",null,()=>{DirectorAI.Configure(url.value,model.value,key.value);ToggleAiSettings();},"好").AddToClassList("primary");
    }
}
