using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using UnityEngine;

public sealed partial class DirectorWorkbench
{
    readonly List<string> m_Invalid=new List<string>();
    // 数值字段在标签上左右拖动微调：记录拖动起点与起始值，逐像素增减。
    string m_ScrubKey;int m_ScrubControl;float m_ScrubStartX,m_ScrubStartValue,m_ScrubStep,m_ScrubLo,m_ScrubHi;
    bool m_ScrubIntegral,m_ScrubDragging;
    void Right()
    {
        Surface(m_Right);Text(new Rect(m_Right.x+13,m_Right.y+6,m_Right.width-26,32),"属性",m_Skin.Heading);
        var area=new Rect(m_Right.x+10,m_Right.y+42,m_Right.width-20,m_Right.height-46);
        var c=StartScroll(area,ref m_RightScroll,m_RightHeight);m_Invalid.Clear();
        switch(m_View){
            case View.Cast: if(Actor!=null)CastInspector(c,Actor);else ProjectInspector(c);break;
            case View.Shot: if(Shot!=null)ShotInspector(c,Shot);else ProjectInspector(c);break;
            case View.Dialogue: if(Cue!=null)SpeechInspector(c,Cue);else ProjectInspector(c);break;
            case View.Prop: if(Prop!=null)PropInspector(c,Prop);else ProjectInspector(c);break;
            case View.Stage: StageInspector(c);break;
            case View.Lamps: LampInspector(c);break;
            case View.Combat: CombatInspector(c);break;
            case View.Picture: PictureSettings(c);break;
            default: ProjectInspector(c);break;
        }
        m_RightHeight=c.Y+8;GUI.EndScrollView();
    }
    string S(string key,string value)=>m_Drafts.TryGetValue(key,out var r)?r:value;
    float F(string key,float value,float lo=-10000,float hi=10000)
    {
        if(!m_Drafts.TryGetValue(key,out var s))return value;
        return float.TryParse(s,NumberStyles.Float,CI,out var f)&&!float.IsNaN(f)&&!float.IsInfinity(f)?Mathf.Clamp(f,lo,hi):value;
    }
    int I(string key,int value,int lo,int hi)
    {
        if(!m_Drafts.TryGetValue(key,out var s))return value;
        return int.TryParse(s,NumberStyles.Integer,CI,out int i)?Mathf.Clamp(i,lo,hi):value;
    }
    void Input(Rect r,string k,string label,string value,bool number=false,bool integral=false)
    {
        var labelRect=new Rect(r.x,r.y,r.width,17);
        GUI.Label(labelRect,label,m_Skin.Small);
        if(number){
            float current=float.TryParse(S(k,value),NumberStyles.Float,CI,out var f)&&!float.IsNaN(f)&&!float.IsInfinity(f)?f:0f;
            Scrub(labelRect,k,current,integral);
        }
        string before=S(k,value);GUI.SetNextControlName("edit-"+k);
        string after=GUI.TextField(new Rect(r.x,r.y+17,r.width,r.height-17),before,m_Skin.Field);
        if(after!=before)m_Drafts[k]=after;
        if(number){
            bool valid=integral?int.TryParse(after,NumberStyles.Integer,CI,out _):
                float.TryParse(after,NumberStyles.Float,CI,out float parsed)&&!float.IsNaN(parsed)&&!float.IsInfinity(parsed);
            if(!valid)m_Invalid.Add(label);
        }
    }
    // 在标签上按住左右拖动：数值按当前量级自适应步长增减，起点值固定，不干扰文本框输入。
    void Scrub(Rect area,string k,float startValue,bool integral)
    {
        int id=GUIUtility.GetControlID(FocusType.Passive,area);
        Event e=Event.current;
        switch(e.type){
            case EventType.MouseDown:
                if(e.button==0&&area.Contains(e.mousePosition)){
                    m_ScrubKey=k;m_ScrubControl=id;m_ScrubStartX=e.mousePosition.x;m_ScrubStartValue=startValue;
                    m_ScrubIntegral=integral;m_ScrubDragging=false;m_ScrubLo=-10000;m_ScrubHi=10000;
                    m_ScrubStep=integral?1:Mathf.Max(.001f,Mathf.Pow(10f,Mathf.Floor(Mathf.Log10(Mathf.Max(1e-6f,Mathf.Abs(startValue))))-1f));
                    GUIUtility.hotControl=id;e.Use();
                }
                break;
            case EventType.MouseDrag:
                if(m_ScrubKey==k&&GUIUtility.hotControl==id&&e.button==0){
                    float dx=e.mousePosition.x-m_ScrubStartX;
                    if(!m_ScrubDragging&&Mathf.Abs(dx)<4){e.Use();break;}
                    m_ScrubDragging=true;
                    float next=Mathf.Clamp(m_ScrubStartValue+dx*m_ScrubStep,m_ScrubLo,m_ScrubHi);
                    if(integral)next=Mathf.Round(next);
                    m_Drafts[k]=next.ToString(integral?"0":"0.###",CI);
                    GUI.changed=true;e.Use();
                }
                break;
            case EventType.MouseUp:
                if(m_ScrubKey==k&&GUIUtility.hotControl==id){m_ScrubKey=null;m_ScrubDragging=false;GUIUtility.hotControl=0;e.Use();}
                break;
        }
    }
    void Str(DirectorDeskColumn c,string k,string label,string value){Input(c.Row(46),k,label,value);}
    void Num(Rect r,string k,string label,float v){Input(r,k,label,v.ToString("0.###",CI),true);}
    void Int(Rect r,string k,string label,int v){Input(r,k,label,v.ToString(CI),true,true);}
    void Vector(DirectorDeskColumn c,string k,string title,Vector3 v)
    {
        Small(c,title);var r=c.Row(45);
        Num(Part(r,0,3),k+"x","X",v.x);Num(Part(r,1,3),k+"y","Y",v.y);Num(Part(r,2,3),k+"z","Z",v.z);
    }
    Vector3 ReadVector(string k,Vector3 v)=>new Vector3(F(k+"x",v.x),F(k+"y",v.y),F(k+"z",v.z));
    void Apply(DirectorDeskColumn c,string label,Action changes)
    {
        if(B(c.Row(30),label,false,true)){
            if(m_Invalid.Count>0){Remember("请检查数值："+m_Invalid[0]);return;}
            if(m_Drafts.Count==0){Remember("当前参数没有改动。");return;}
            Commit(label,changes);GUI.FocusControl(null);
        }
    }
    void Tabs(DirectorDeskColumn c,string[] options,string value,Action<string> set)
    {
        var r=c.Row(29);for(int i=0;i<options.Length;i++)
            if(B(Part(r,i,options.Length),options[i],value==options[i])&&value!=options[i])set(options[i]);
    }
    void Choose(DirectorDeskColumn c,string label,string value,string[] options,Func<string,string> display,Action<string> set)
    {
        Small(c,label);Rect r=c.Row(29), left=new Rect(r.x,r.y,30,r.height),right=new Rect(r.xMax-30,r.y,30,r.height);
        int direction=B(left,"‹")?-1:0;if(B(right,"›"))direction=1;
        Text(new Rect(r.x+33,r.y,r.width-66,r.height),display(value),m_Skin.Center);
        if(direction!=0&&options.Length>0){int index=Array.IndexOf(options,value);
            set(options[(index+direction+options.Length)%options.Length]);}
    }
    void ProjectInspector(DirectorDeskColumn c)
    {
        Section(c,"作品");Str(c,"title","工程名称",P.title);
        var range=c.Row(45);Int(Part(range,0,2),"fps","帧率 (fps)",P.fps);Int(Part(range,1,2),"duration","总时长（帧）",P.duration);
        Apply(c,"应用工程设置",()=>{
            P.title=S("title",P.title).Trim();if(P.title=="")P.title="未命名作品";
            P.fps=I("fps",P.fps,1,120);int last=0;
            foreach(var a in P.actors){foreach(var k in a.path)last=Mathf.Max(last,k.frame);foreach(var k in a.face)last=Mathf.Max(last,k.frame);foreach(var v in a.actions)last=Mathf.Max(last,v.start+v.length-1);}
            foreach(var a in P.actors)if(a.faceCurves!=null)foreach(var curve in a.faceCurves)foreach(var span in curve.spans)last=Mathf.Max(last,span.end);
            foreach(var a in P.actors)if(a.gaze!=null)foreach(var cue in a.gaze)last=Mathf.Max(last,cue.frame+cue.SettleFrames);
            foreach(var a in P.actors)if(a.poses!=null)foreach(var pose in a.poses)last=Mathf.Max(last,pose.start+pose.Length-1);
            foreach(var p in P.props)if(p.motion!=null)foreach(var key in p.motion)last=Mathf.Max(last,key.frame);
            foreach(var s in P.shots){last=Mathf.Max(last,s.start);foreach(var k in s.keys)last=Mathf.Max(last,k.frame);}
            foreach(var d in P.dialogue)last=Mathf.Max(last,d.start+d.length-1);
            foreach(var k in P.stageCues)last=Mathf.Max(last,k.frame);
            foreach(var exchange in P.combatCues)last=Mathf.Max(last,exchange.recover);
            P.duration=Mathf.Max(last+1,I("duration",P.duration,2,86400));});
        if(B(c.Row(29),"画幅与静帧输出"))Select(View.Picture);
        Section(c,"分镜与布景");
        if(B(c.Row(32),"打开可编辑示例库",false,true))m_Modal=Modal.Examples;
        Section(c,"作品文件");Small(c,string.IsNullOrEmpty(m_App.ProjectPath)?"尚未指定保存位置":System.IO.Path.GetFileName(m_App.ProjectPath));
        PackageInspector(c);
        if(!string.IsNullOrEmpty(m_App.ProjectPath)&&B(c.Row(27),"复制工程路径"))GUIUtility.systemCopyBuffer=m_App.ProjectPath;
    }
    void OpenCastLibrary(CastActor replace=null)
    {
        replaceCast=replace;
        filmCast=FilmCastPreset.Installed();
        m_CastFamily="全部";m_CastScroll=Vector2.zero;m_Modal=Modal.Cast;
    }

    void ChooseCastModel(string asset,ImportedActorSettings preset)
    {
        if(preset!=null)asset=preset.asset;
        m_Modal=Modal.None;
        if(replaceCast!=null){
            var target=replaceCast;replaceCast=null;
            Commit("已替换"+target.name+"的模型",()=>{RegisterCast(preset);target.asset=asset;});
            Select(View.Cast,target.id);m_Tab="表演";return;
        }
        AddActor(asset,preset);
    }

    void RegisterCast(ImportedActorSettings preset)
    {
        FilmCastPreset.Register(P,preset);
    }

    void AddActor(string asset,ImportedActorSettings preset=null)
    {
        string title=preset?.name??AssetDisplayName(asset).Split('·')[0].Trim();
        int n=P.actors.Count;
        var a=new CastActor{id=DirectorProject.Id(),name=title+" "+(n+1),asset=asset,terrainFollow=true,
            position=new Vector3(n==0?0:(n%2==1?1:-1)*((n+1)/2)*1.6f,0,0)};
        var facing=Cam!=null?Vector3.ProjectOnPlane(Cam.transform.position-a.position,Vector3.up).normalized:Vector3.back;
        if(n>0){var towardOther=Vector3.ProjectOnPlane(P.actors[0].position-a.position,Vector3.up).normalized;
            if(towardOther.sqrMagnitude>.01f)facing=Vector3.Slerp(facing,towardOther,.23f);}
        a.yaw=Mathf.Atan2(facing.x,facing.z)*Mathf.Rad2Deg;
        Commit("已添加演员 "+a.name,()=>{RegisterCast(preset);P.actors.Add(a);});
        Select(View.Cast,a.id);m_Tab="走位";m_Move=m_Action=m_Face=-1;
    }
    void AddProp(string asset,string display)
    {
        int n=P.props.Count;var p=new StageProp{id=DirectorProject.Id(),name=display+" "+(n+1),asset=asset,walkSurface=asset=="FloorTile",position=new Vector3(1.7f+n,0,.7f)};
        if(asset=="ClothFlag")p.cloth=new ClothSettings{mesh="旗面",edge="-X",start=Frame,end=Mathf.Min(Last,Frame+72)};
        Commit("已添加道具",()=>P.props.Add(p));Select(View.Prop,p.id);m_Place=Place.Prop;
    }
    bool castMonitor,castSource;
    void CastInspector(DirectorDeskColumn c,CastActor a)
    {
        ReviewHeading(c,a.name);
        if(string.IsNullOrEmpty(a.asset)){
            if(B(c.Row(30),"为这个角色选演员",false,true))OpenCastLibrary(a);
            if(P.actors.Any(other=>other!=a && !string.IsNullOrEmpty(other.asset)) && B(c.Row(29),"同机位换角试镜"))OpenCastComparison(a);
        }
        Tabs(c,new[]{"走位","表演","姿势","表情","接触"},m_Tab,v=>{
            m_Tab=v;m_Drafts.Clear();if(m_Place==Place.WholeRoute)m_Place=Place.None;
        });
        var tools=c.Row(27);
        if(B(Part(tools,0,2),"拍摄与监看",castMonitor))castMonitor=!castMonitor;
        if(B(Part(tools,1,2),"演员素材",castSource||m_Tab=="映射"))castSource=!castSource;
        if(castMonitor){
            FramingButtons(c,a);
            if(B(c.Row(27),"给演员取景"))FrameActor(a);
            MotionDisplay(c,a);
        }
        if(castSource || m_Tab=="映射"){
            Small(c,AssetDisplayName(a.asset)+" / "+FamilyOf(a.asset));
            PartsInspector(c,a);
            if(ImportedCastGlb.Has(a.asset) && B(c.Row(28),"素材通道与映射",m_Tab=="映射")){m_Tab="映射";m_Drafts.Clear();}
            if(!string.IsNullOrEmpty(a.asset) && B(c.Row(29),"同机位换角试镜"))OpenCastComparison(a);
            if(B(c.Row(26),"替换演员模型"))OpenCastLibrary(a);
        }
        if(m_Tab=="映射" && ImportedCastGlb.Has(a.asset))ActorBindingInspector(c,a);
        else if(m_Tab=="走位"){
            RouteInspector(c,a);if(routeOpen)return;
            WholeRouteInspector(c,a);if(wholeRouteOpen)return;
            Str(c,"name","演员名",a.name);Vector(c,"origin","起点（米）",a.position);Num(c.Row(45),"yaw","起始朝向（度）",a.yaw);
            Apply(c,"更新演员",()=>{
                a.name=S("name",a.name);var position=ReadVector("origin",a.position);float yaw=F("yaw",a.yaw,-360,360);
                var start=a.path.Find(k=>k.frame==0);
                if(start!=null&&position!=a.position)start.position=position;
                if(start!=null&&yaw!=a.yaw)start.yaw=yaw;
                a.position=position;a.yaw=yaw;});
            bool legs=m_App.Stage.HasTerrainLegs(a.id);
            if(legs || StageTerrainGrid.IsLand(P.StageAt(Frame)) || a.terrainFollow || P.props.Any(p=>p.walkSurface)){
                GroundOption(c,a.terrainFollow,v=>a.terrainFollow=v);
                if(a.terrainFollow && legs && B(c.Row(27),"双脚贴合地面",!a.keepSourceFeet))
                    Commit("切换脚底地形校正",()=>a.keepSourceFeet=!a.keepSourceFeet);
            }
            var controls=c.Row(30);if(B(Part(controls,0,2),"点选起点",m_Place==Place.Actor))m_Place=Place.Actor;
            if(B(Part(controls,1,2),"＋ 点选路点",m_Place==Place.Move))m_Place=Place.Move;
            if(m_App.Stage.HasMotionDatabase(a.id) && B(c.Row(28),"沿路径匹配步态",a.motionMatching))
                Commit("切换路径动作匹配",()=>a.motionMatching=!a.motionMatching);
        if(a.motionMatching && m_App.Stage.TryGetMotionMatch(a.id,out var gait))
        {
            Small(c,gait.manualOverride?"手动动作优先":gait.clip+" · 片段第 "+gait.sourceFrame+" 帧");
            Small(c,"候选 "+gait.candidateCount+"  /  着地 "+(gait.leftContact?"左 ":"")+(gait.rightContact?"右":""));
        }
        SmartWalkInspector(c,a);
        Section(c,"走位关键帧");for(int i=0;i<a.path.Count;i++){var w=a.path[i];
                if(B(c.Row(25,3),w.frame+" f　·　("+w.position.x.ToString("0.0")+", "+w.position.z.ToString("0.0")+")",m_Move==i)){
                    m_Move=i;m_Drafts.Clear();m_App.Seek(w.frame);}}
            if(m_Move>=0&&m_Move<a.path.Count){var k=a.path[m_Move];Vector(c,"wp","路点（米）",k.position);var r=c.Row(45);
                Int(Part(r,0,2),"wf","到达帧",k.frame);Num(Part(r,1,2),"wy","朝向（度）",k.yaw);
                Apply(c,"更新所选路点",()=>{
                    k.frame=NearestFree(I("wf",k.frame,0,Last),a.path.Where(x=>x!=k).Select(x=>x.frame),0,Last);
                    k.position=ReadVector("wp",k.position);k.yaw=F("wy",k.yaw,-360,360);a.path.Sort((x,y)=>x.frame.CompareTo(y.frame));m_Move=a.path.IndexOf(k);});
                if(B(c.Row(26),"位置缓入缓出　"+(k.ease?"已开":"已关"),k.ease))Commit("已切换插值",()=>k.ease=!k.ease);
                if(B(c.Row(26),"智能行走起点　"+(k.smartWalk?"已开":"已关"),k.smartWalk))Commit("已标记智能行走起点",()=>{k.smartWalk=!k.smartWalk;if(k.smartWalk)k.smartEnd=false;});
                if(B(c.Row(26),"智能行走终点　"+(k.smartEnd?"已开":"已关"),k.smartEnd))Commit("已标记智能行走终点",()=>{k.smartEnd=!k.smartEnd;if(k.smartEnd)k.smartWalk=false;});
                if(B(c.Row(26),"移除所选路点"))Commit("已移除路点",()=>{a.path.Remove(k);m_Move=-1;});
            }
        }else if(m_Tab=="表演"){BodyLibrary(c,a);ActionInspector(c,a);}
        else if(m_Tab=="姿势"){
            var timed=a.poses?.Find(p=>p.id==timingPoseId && p.id==m_PoseId);
            if(timed!=null)JointTimingInspector(c,timed);
            else{PoseInspector(c,a);}
        }else if(m_Tab=="接触")ContactsInspector(c,a);else FaceInspector(c,a);
        if(B(c.Row(26),"移除演员")){Commit("已移除演员",()=>{P.actors.Remove(a);
            P.combatCues.RemoveAll(cue=>cue.attacker==a.id||cue.defender==a.id);
            foreach(var s in P.shots)if(s.target==a.id)s.target="";
            foreach(var d in P.dialogue){if(d.actor==a.id)d.actor="";if(d.listener==a.id)d.listener="";}
            foreach(var other in P.actors)foreach(var f in other.face)if(f.lookAt==a.id)f.lookAt="";});Select(View.Project);}
    }
    static int NearestFree(int desired,IEnumerable<int> used,int low,int high)
    {
        var taken=new HashSet<int>(used);for(int d=0;d<=high-low;d++){if(desired+d<=high&&!taken.Contains(desired+d))return desired+d;if(desired-d>=low&&!taken.Contains(desired-d))return desired-d;}return desired;
    }
    void WriteMove(CastActor a,Vector3 pos,bool onTerrain=false)
    {
        int f=Frame;Commit("已记录走位至第 "+f+" 帧",()=>{
            if(onTerrain)a.terrainFollow=true;
            if(a.path.Count==0&&f>0)a.path.Add(new MoveKey{frame=0,position=a.position,yaw=a.yaw});
            var k=a.path.Find(w=>w.frame==f);if(k==null){k=new MoveKey{frame=f,yaw=a.yaw};a.path.Add(k);}
            k.position=pos;if(f==0)a.position=pos;a.path.Sort((x,y)=>x.frame.CompareTo(y.frame));m_Move=a.path.IndexOf(k);});
    }
    bool layerWeightDrag;
    void ActionInspector(DirectorDeskColumn c,CastActor a)
    {
        MotionButtons(c,a);
        CombatMotionControls(c,a);
        var clips=m_App.Stage==null?new string[0]:m_App.Stage.ClipsFor(a.asset);
        if(B(c.Row(),"＋ 在当前帧加动作")){
            int f=Frame;string clip=clips.FirstOrDefault(v=>string.Equals(v,"Idle",StringComparison.OrdinalIgnoreCase))??clips.FirstOrDefault();
            if(clip==null)Remember("此角色没有可用的动作资源。");
            else Commit("已添加动作",()=>{var q=new ActionCue{start=f,length=Mathf.Min(P.fps*2,Last-f+1),clip=clip};a.actions.Add(q);m_Action=a.actions.Count-1;});}
        for(int i=0;i<a.actions.Count;i++){var d=a.actions[i];if(B(c.Row(25,3),d.start+" f　"+ClipName(d.clip)+" · "+RegionName(d.Region),m_Action==i)){m_Action=i;m_Drafts.Clear();m_App.Seek(d.start);}}
        if(m_Action<0||m_Action>=a.actions.Count)return;var q1=a.actions[m_Action];
        Small(c,"当前动作　"+ClipName(q1.clip));var quick=c.Row(28);
        var usual=new[]{"Walking_A","Interact","Cheer"}.Where(id=>Array.IndexOf(clips,id)>=0).Concat(clips).Distinct().Take(3).ToArray();
        for(int i=0;i<usual.Length;i++){string id=usual[i];if(B(Part(quick,i,usual.Length),ClipName(id),q1.clip==id))Commit("已换成"+ClipName(id),()=>q1.clip=id);}
        var weightRow=c.Row(26);
        Text(new Rect(weightRow.x,weightRow.y,68,24),"混合权重",m_Skin.Small);
        float alpha=GUI.HorizontalSlider(new Rect(weightRow.x+70,weightRow.y+6,weightRow.width-115,18),q1.Weight,0,1);
        Text(new Rect(weightRow.xMax-40,weightRow.y,40,24),Mathf.RoundToInt(100*q1.Weight)+"%",m_Skin.Small);
        if(!Mathf.Approximately(alpha,q1.Weight)){
            if(!layerWeightDrag){m_App.BeginDrag("调整动作权重");layerWeightDrag=true;}
            q1.region=q1.Region;q1.layerWeight=alpha;m_App.PreviewDrag();
        }
        if(layerWeightDrag && Event.current.rawType==EventType.MouseUp){m_App.EndDrag();layerWeightDrag=false;}
        if(B(c.Row(28),"浏览此演员自带动作")){m_Modal=Modal.Clip;m_ClipScroll=Vector2.zero;}
        var r=c.Row(45);Int(Part(r,0,2),"as","起点（帧）",q1.start);Int(Part(r,1,2),"al","时长（帧）",q1.length);
        r=c.Row(45);Num(Part(r,0,2),"speed","速度（倍）",q1.speed);Int(Part(r,1,2),"blend","混合（帧）",q1.blend);
        Num(c.Row(45),"src","源偏移（秒）",q1.sourceSeconds);
        Apply(c,"应用所选动作",()=>{q1.start=I("as",q1.start,0,Last);q1.length=I("al",q1.length,1,Last-q1.start+1);
            q1.speed=F("speed",q1.speed,.05f,6);q1.blend=I("blend",q1.blend,0,q1.length);q1.sourceSeconds=F("src",q1.sourceSeconds,0,3600);});
        Small(c,"动作影响部位");
        for(int row=0;row<2;row++){
            var cells=c.Row(26);
            for(int col=0;col<3;col++){
                var region=(ActionRegion)(1+row*3+col);
                if(!m_App.Stage.SupportsRegion(a.id,region))continue;
                if(B(Part(cells,col,3),RegionName(region),q1.Region==region) && q1.Region!=region){
                    Commit("改变动作影响部位",()=>{q1.layerWeight=q1.Weight;q1.region=region;q1.upperBody=region==ActionRegion.UpperBody;});
                }
            }
        }
        TimingGraph(c,q1);
        if(MotionBvhMedia.Settings(P,q1.clip)!=null){
            if(B(c.Row(28),"按演员朝向对齐动作"))m_App.AlignMotionHeading(a,q1);
            if((q1.Region==ActionRegion.FullBody || q1.Region==ActionRegion.RootAndLegs) &&
               B(c.Row(28),"按当前动作速度重排本段路点"))m_App.RebuildMotionRoute(a,q1);
        }
        RetakeInspector(c,a,q1,null,null);
        if(B(c.Row(26),"移除所选动作"))Commit("已移除动作",()=>{a.actions.Remove(q1);m_Action=-1;});
    }
    static string RegionName(ActionRegion region)
    {
        switch(region){
            case ActionRegion.UpperBody:return "上身";
            case ActionRegion.Legs:return "双腿";
            case ActionRegion.LeftArm:return "左臂";
            case ActionRegion.RightArm:return "右臂";
            case ActionRegion.Head:return "头颈";
            default:return "全身";
        }
    }
    void FaceInspector(DirectorDeskColumn c,CastActor a)
    {
        if(GazeActive){GazeInspector(c,a);return;}
        if(FaceCaptureControls(c,a))return;
        if(FaceRetakeInspector(c,a))return;
        if(B(c.Row(30),"排视线")){OpenGaze(a,a.gaze?.Find(k=>k.frame==Frame));return;}
        if(m_App.Stage.HasPortraitControls(a.id))PortraitInspector(c,a);
        string[] available=m_App.Stage==null?new string[0]:m_App.Stage.FaceChannelsFor(a.asset);
        Small(c,available.Length==0?"此模型没有已映射的形变通道。":"模型通道　"+string.Join(" · ",available));
        if(B(c.Row(),"＋ 在当前帧记表情"))Commit("已选中表情关键帧",()=>{
            var k=a.face.Find(x=>x.frame==Frame);if(k==null){k=new FaceKey{frame=Frame};a.face.Add(k);}m_Face=a.face.IndexOf(k);});
        for(int i=0;i<a.face.Count;i++)if(B(c.Row(25,3),a.face[i].frame+" f　表情",m_Face==i)){m_Face=i;m_Drafts.Clear();m_App.Seek(a.face[i].frame);}
        if(m_Face<0||m_Face>=a.face.Count)return;var f=a.face[m_Face];var r=c.Row(45);
        if(available.Contains("smile"))Num(Part(r,0,2),"smile","微笑 0–1",f.smile);
        if(available.Contains("brow"))Num(Part(r,1,2),"brow","眉形 0–1",f.brow);
        if(available.Contains("blink")||available.Contains("mouth")){r=c.Row(45);
            if(available.Contains("blink"))Num(Part(r,0,2),"blink","闭眼 0–1",f.blink);
            if(available.Contains("mouth"))Num(Part(r,1,2),"mouth","张口 0–1",f.mouth);}
        if(available.Length>0)Apply(c,"应用所选表情",()=>{f.driveMappedFaces=true;f.smile=F("smile",f.smile,0,1);f.brow=F("brow",f.brow,0,1);f.blink=F("blink",f.blink,0,1);f.mouth=F("mouth",f.mouth,0,1);});
        if(ImportedCastGlb.Has(a.asset))SourceShapeInspector(c,a,f);
        if(m_App.Stage.HasGaze(a.id,out bool eyeBones)){
        Choose(c,"视线目标",f.lookAt,new[]{"",StagePlayback.CameraGazeTarget}.Concat(P.actors.Where(t=>t!=a).Select(t=>t.id)).ToArray(),
            v=>v==StagePlayback.CameraGazeTarget?"摄影机":P.actors.Find(t=>t.id==v)?.name??"面向前方",v=>Commit("已更新视线目标",()=>f.lookAt=v));
        if(eyeBones){
        if(B(c.Row(27),f.eyesOnly?"仅转动双眼":"眼神联动头部",f.eyesOnly))Commit("修改头眼联动",()=>f.eyesOnly=!f.eyesOnly);
        r=c.Row(45);
        Num(Part(r,0,2),"eyeYaw","左右眼神 °",f.eyeYaw);Num(Part(r,1,2),"eyePitch","上下眼神 °",f.eyePitch);
        Apply(c,"应用眼神角度",()=>{f.eyeYaw=F("eyeYaw",f.eyeYaw,-30,30);f.eyePitch=F("eyePitch",f.eyePitch,-20,20);});
        }else Small(c,"此素材通过头骨看向目标。");
        }
        RetakeInspector(c,a,null,f,null,available);
        if(B(c.Row(26),"移除所选表情"))Commit("已移除表情",()=>{a.face.Remove(f);m_Face=-1;});
    }
    void AddShot()
    {
        int n=P.shots.Count;int f=n==0?0:Frame;if(n>0&&P.shots.Any(s=>s.start==f))f=Mathf.Max(f+P.fps*2,P.shots.Max(s=>s.start)+P.fps);
        var sh=new FilmShot{id=DirectorProject.Id(),name="镜头 "+(n+1),start=f};
        sh.keys.Add(new CameraKey{frame=f,position=new Vector3(n%2==0?2.4f:-2.4f,1.9f,-5.8f),aim=new Vector3(0,1.05f,0),focal=n%2==0?37:53});
        Commit("已新增机位",()=>{P.duration=Mathf.Max(P.duration,f+P.fps*2);P.shots.Add(sh);P.shots.Sort((x,y)=>x.start.CompareTo(y.start));});
        Select(View.Shot,sh.id);m_CamKey=0;m_App.Seek(f);m_LeftTab="分镜";
    }
    void ShotInspector(DirectorDeskColumn c,FilmShot sh)
    {
        Section(c,sh.name);
        if(B(c.Row(28),"实拍比选机位",false,true))OpenAngles();
        Str(c,"sn","镜头名称",sh.name);Int(c.Row(45),"ss","切入帧",sh.start);
        Apply(c,"更新镜头",()=>{sh.name=S("sn",sh.name);int target=NearestFree(I("ss",sh.start,0,Last),P.shots.Where(x=>x!=sh).Select(x=>x.start),0,Last);
            int delta=target-sh.start;sh.start=target;foreach(var k in sh.keys)k.frame+=delta;
            if(sh.keys.Count>0)P.duration=Mathf.Max(P.duration,sh.keys.Max(k=>k.frame)+1);P.shots.Sort((x,y)=>x.start.CompareTo(y.start));});
        Choose(c,"瞄准目标",sh.target,new[]{""}.Concat(P.actors.Select(a=>a.id)).ToArray(),
            v=>P.actors.Find(a=>a.id==v)?.name??"手动瞄准点",v=>Commit("已更新机位目标",()=>sh.target=v));
        if(B(c.Row(),"＋ 记下当前机位")){
            int f=Mathf.Max(sh.start,Frame);
            Commit("已记录摄影关键帧",()=>{
                var k=sh.keys.Find(t=>t.frame==f);
                if(k==null){k=new CameraKey();sh.keys.Add(k);}
                k.frame=f;
                var pending=m_App.Stage.HasPendingCamera?m_App.Stage.PendingCamera:null;
                if(pending!=null){k.position=pending.position;k.aim=pending.aim;k.focal=pending.focal;k.focus=pending.focus;k.aperture=pending.aperture;k.roll=pending.roll;k.targetOffset=pending.targetOffset;k.ease=pending.ease;}
                else StagePlayback.SampleCamera(sh,f,k);
                sh.keys.Sort((x,y)=>x.frame.CompareTo(y.frame));m_CamKey=sh.keys.IndexOf(k);
            });
            m_App.Stage.ClearPendingCamera();}
        for(int i=0;i<sh.keys.Count;i++){var k=sh.keys[i];if(B(c.Row(25,3),k.frame+" f　 "+k.focal.ToString("0.#")+" mm",m_CamKey==i)){m_CamKey=i;m_Drafts.Clear();m_App.Seek(k.frame);}}
        if(sh.keys.Count==0)return;int chosen=Mathf.Clamp(m_CamKey<0?sh.keys.FindLastIndex(k=>k.frame<=Frame):m_CamKey,0,sh.keys.Count-1);var key=sh.keys[chosen];
        var row=c.Row(45);Num(Part(row,0,2),"focal","焦距（mm）",key.focal);Num(Part(row,1,2),"ap","光圈 f/",key.aperture);
        row=c.Row(45);Num(Part(row,0,2),"focus","焦点（米）",key.focus);Num(Part(row,1,2),"roll","滚转（度）",key.roll);
        Vector(c,"camera","机位（米）",key.position);if(string.IsNullOrEmpty(sh.target))Vector(c,"aim","瞄准点（米）",key.aim);
        else Vector(c,"trackOffset","跟踪构图偏移（世界米）",key.targetOffset);
        Apply(c,"更新所选机位",()=>{key.focal=F("focal",key.focal,12,250);key.aperture=F("ap",key.aperture,.7f,32);key.focus=F("focus",key.focus,.05f,500);
            key.roll=F("roll",key.roll,-180,180);key.position=ReadVector("camera",key.position);
            if(string.IsNullOrEmpty(sh.target))key.aim=ReadVector("aim",key.aim);else key.targetOffset=ReadVector("trackOffset",key.targetOffset);});
        if(B(c.Row(26),"运镜缓入缓出　"+(key.ease?"已开":"已关"),key.ease))Commit("已更新运镜曲线",()=>key.ease=!key.ease);
        CameraPathTools(c,sh,key);
        if(sh.keys.Count>1&&B(c.Row(26),"移除所选机位关键帧"))Commit("已移除机位关键帧",()=>{sh.keys.Remove(key);m_CamKey=0;});
        if(B(c.Row(26),"移除本镜")){Commit("已移除本镜",()=>P.shots.Remove(sh));Select(View.Project);}
    }
    void AddDialogue()
    {
        var d=new DialogueCue{id=DirectorProject.Id(),actor=Actor?.id??P.actors.FirstOrDefault()?.id??"",text="",start=Frame,length=Mathf.Max(1,Mathf.Min(P.fps*2,Last-Frame+1))};
        Commit("已添加对白",()=>P.dialogue.Add(d));Select(View.Dialogue,d.id);
    }
    void SpeechInspector(DirectorDeskColumn c,DialogueCue d)
    {
        Section(c,"对白");bool lipFirst=showLips;if(lipFirst)LipInspector(c,d);
        Small(c,"字幕内容");string before=S("words",d.text);var r=c.Row(68);
        GUI.SetNextControlName("edit-words");var multiline=new GUIStyle(m_Skin.Field){wordWrap=true,alignment=TextAnchor.UpperLeft};
        string words=GUI.TextArea(r,before,multiline);if(words!=before)m_Drafts["words"]=words;
        var row=c.Row(45);Int(Part(row,0,2),"ds","起点（帧）",d.start);Int(Part(row,1,2),"dl","时长（帧）",d.length);
        Apply(c,"应用对白",()=>{d.text=S("words",d.text);d.start=I("ds",d.start,0,Last);d.length=I("dl",d.length,1,Last-d.start+1);});
        Choose(c,"说话者",d.actor,new[]{""}.Concat(P.actors.Select(a=>a.id)).ToArray(),v=>P.actors.Find(a=>a.id==v)?.name??"画外音",
            v=>Commit("已更新说话者",()=>{d.actor=v;if(d.listener==v)d.listener="";}));
        Choose(c,"说给谁",d.listener,new[]{""}.Concat(P.actors.Where(a=>a.id!=d.actor).Select(a=>a.id)).ToArray(),
            v=>P.actors.Find(a=>a.id==v)?.name??"未指定",v=>Commit("已更新对白对手",()=>d.listener=v));
        Small(c,string.IsNullOrEmpty(d.audio)?"尚未关联录音":System.IO.Path.GetFileName(d.audio));if(B(c.Row(),"导入对白 WAV"))m_App.AttachAudio(d);
        if(!string.IsNullOrEmpty(d.audio))VoiceCredit(c,d);
        if(!lipFirst)LipInspector(c,d);
        if(B(c.Row(26),"移除对白")){Commit("已移除对白",()=>P.dialogue.Remove(d));Select(View.Project);}
    }
    void StageInspector(DirectorDeskColumn c)
    {
        if(B(c.Row(30),"地形 · 边界与雕刻",m_TerrainPanel)){m_TerrainPanel=!m_TerrainPanel;m_Brush=null;}
        StagePhases(c);bool phase=m_StageCue>=0&&m_StageCue<P.stageCues.Count;
        Section(c,phase?"第 "+P.stageCues[m_StageCue].frame+" 帧起的布景":"初始片场设置");var s=phase?P.stageCues[m_StageCue].settings:P.stage;
        if(m_TerrainPanel){TerrainInspector(c,s);return;}
        Choose(c,"布景",s.set,new[]{"Studio","Harbor","Cabin","Terrain"},SetName,v=>Commit("已更换布景",()=>{s.set=v;if(v=="Terrain"&&s.terrain==null)s.terrain=new StageTerrain();}));
        Choose(c,"天气",s.weather,new[]{"Clear","Dusk","Rain"},v=>v=="Dusk"?"黄昏":v=="Rain"?"雨天":"晴天",v=>Commit("已更换天气",()=>{s.weather=v;s.rain=v=="Rain"?.7f:0f;}));
        var r=c.Row(45);Num(Part(r,0,2),"hour","时刻（小时）",s.hour);Num(Part(r,1,2),"power","光强（倍率）",s.intensity);
        r=c.Row(45);Num(Part(r,0,2),"rain","雨量 0–1",s.rain);Num(Part(r,1,2),"wind","风力 0–1",s.wind);
        Int(c.Row(45),"seed","场景随机种子",s.seed);Apply(c,"应用片场设置",()=>{s.hour=F("hour",s.hour,0,24);s.intensity=F("power",s.intensity,0,8);
            s.rain=F("rain",s.rain,0,1);s.wind=F("wind",s.wind,0,1);s.seed=I("seed",s.seed,0,999999);});
        WeatherInspector(c,s,phase?P.stageCues[m_StageCue].frame:0);
        var envButtons=c.Row(28);
        if(B(Part(envButtons,0,2),"柔光箱全景"))m_App.UseStudioEnvironment(s);
        if(B(Part(envButtons,1,2),"导入 HDR"))m_App.ChooseEnvironment(s);
        if(!string.IsNullOrEmpty(s.environment)){
            Small(c,s.environmentName);
            var env=c.Row(45);Num(Part(env,0,2),"envYaw","全景旋转 / 度",s.environmentYaw);
            Num(Part(env,1,2),"envEV","环境光 / EV",s.environmentEV);
            Apply(c,"应用环境光",()=>{s.environmentYaw=F("envYaw",s.environmentYaw,-360,360);s.environmentEV=F("envEV",s.environmentEV,-12,12);});
            if(B(c.Row(25),"恢复片场环境光"))Commit("恢复片场环境光",()=>{s.environment="";s.environmentName="";});
        }
    }
    void PropInspector(DirectorDeskColumn c,StageProp p)
    {
        SurfaceGripInspector(c,p);
        if(heldProp==p)return;
        PropReplacementInspector(c,p);
        if(B(c.Row(30),"交给…"))OpenHandoffDraft(p,null);
        if(B(c.Row(28),"可行走表面",p.walkSurface))Commit("切换道具行走表面",()=>p.walkSurface=!p.walkSurface);
        if(p.walkSurface)Small(c,"开启地表跟随的演员可踩上模型。");
        PropVisibilityInspector(c,p);
        EnsembleInspector(c,p);
        WearInspector(c,p);
        ClothInspector(c,p);
        ReviewHeading(c,p.name);if(B(c.Row(29),"用摄影机对准模型"))FrameProp(p);
        if(B(c.Row(29),"按模型尺寸取景、布光"))FrameProp(p,true);
        if(B(c.Row(29),"接点与拼装 · 标记模型表面",m_PropSocketPanel))m_PropSocketPanel=!m_PropSocketPanel;
        if(m_PropSocketPanel)ModuleInspector(c,p);
        Str(c,"propname","道具名",p.name);Vector(c,"pp","位置（米）",p.position);Vector(c,"pr","旋转（度）",p.rotation);Vector(c,"ps","缩放（倍率）",p.scale);
        Apply(c,"更新道具",()=>{p.name=S("propname",p.name);p.position=ReadVector("pp",p.position);p.rotation=ReadVector("pr",p.rotation);p.scale=ReadVector("ps",p.scale);});
        PropMotionInspector(c,p);
        if(StageTerrainGrid.IsLand(P.StageAt(Frame)))GroundOption(c,p.terrainFollow,v=>p.terrainFollow=v);
        GLBMaterials(c,p);
        if(B(c.Row(),"在画面点位置",m_Place==Place.Prop))m_Place=Place.Prop;
        PropPhysicsInspector(c,p);
        if(B(c.Row(26),"移除道具")){Commit("已移除道具",()=>P.props.Remove(p));Select(View.Project);}
    }
}
