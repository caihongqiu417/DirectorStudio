using System;
using System.Collections.Generic;
using System.Linq;
using UnityEngine;

public sealed partial class DirectorWorkbench
{
    bool m_LookOpen;
    LookScope m_LookScope;
    Vector2 m_LookScroll;
    readonly List<Texture2D> m_Sheet=new List<Texture2D>();
    readonly List<string> m_SheetNames=new List<string>();
    string m_NewKind="Exposure";
    int m_SheetStart;
    bool cutPair;
    bool cutMonitorOpen,cutWipe;
    float cutDivider=.5f;
    int cutFrame;
    readonly List<int> sheetFrames=new List<int>();
    int scopeView;
    readonly List<Texture2D> scopePictures=new List<Texture2D>();
    readonly string[] scopeNames={"成片","明度","亮度波形","色度图"};
    void ClearScopes(){foreach(var t in scopePictures)if(t!=null)Destroy(t);scopePictures.Clear();}
    void UpdateScopes(){ClearScopes();if(scopeView>0)foreach(var pic in m_Sheet)scopePictures.Add(FilmScopes.Make(pic,scopeView));}
    void ClearSheet(){ClearScopes();foreach(var pic in m_Sheet)if(pic!=null)Destroy(pic);m_Sheet.Clear();m_SheetNames.Clear();sheetFrames.Clear();}
    List<int> Cuts()=>P.shots.Select(s=>s.start).Where(f=>f>0 && f<P.duration).Distinct().OrderBy(f=>f).ToList();
    void RebuildSheet()
    {
        ClearSheet();
        if(cutPair && Cuts().Contains(cutFrame)){
            sheetFrames.Add(cutFrame-1);sheetFrames.Add(cutFrame);
            for(int i=0;i<2;i++){
                string name=P.ShotAt(sheetFrames[i])?.name??"片场";
                m_SheetNames.Add((i==0?"切前  ":"切后  ")+name+"  ·  "+sheetFrames[i]+" f");
            }
        }else{
            cutPair=false;
            foreach(var shot in P.shots.OrderBy(s=>s.start).Skip(m_SheetStart).Take(4)){
                sheetFrames.Add(shot.start);m_SheetNames.Add(shot.name+"  ·  "+shot.start+" f");
            }
            if(sheetFrames.Count==0){sheetFrames.Add(Frame);m_SheetNames.Add("当前机位");}
        }
        m_Sheet.AddRange(m_App.CaptureLookFrames(sheetFrames,cutMonitorOpen));UpdateScopes();
    }
    void NextCut()
    {
        var cuts=Cuts();
        if(cuts.Count==0)return;
        cutFrame=cuts[(cuts.IndexOf(cutFrame)+1)%cuts.Count];
        RebuildSheet();
    }
    void CutMonitor()
    {
        Fill(new Rect(0,0,m_Width,m_Height),DirectorWorkbenchSkin.Background);
        Text(new Rect(18,10,150,32),"剪切点监看",m_Skin.Heading);
        if(B(new Rect(165,10,76,32),"并排",!cutWipe))cutWipe=false;
        if(B(new Rect(247,10,76,32),"划像",cutWipe))cutWipe=true;
        if(B(new Rect(335,10,134,32),"监看 · "+scopeNames[scopeView])){
            scopeView=(scopeView+1)%scopeNames.Length;UpdateScopes();
        }
        if(B(new Rect(478,10,96,32),"下一切点"))NextCut();
        if(B(new Rect(m_Width-130,10,112,32),"返回画风")){cutMonitorOpen=false;return;}
        if(m_Sheet.Count!=2)return;
        var images=scopeView==0?m_Sheet:scopePictures;
        float span=(m_Width-46)*.5f;
        for(int i=0;i<2;i++){
            float x=18+i*(span+10);
            if(B(new Rect(x,54,span,28),m_SheetNames[i],Frame==sheetFrames[i]))m_App.Seek(sheetFrames[i]);
            if(!cutWipe)GUI.DrawTexture(new Rect(x,94,span,m_Height-111),images[i],ScaleMode.ScaleToFit,false);
        }
        if(!cutWipe)return;
        float aspect=(float)images[0].width/images[0].height;
        float w=Mathf.Min(m_Width-36,(m_Height-149)*aspect);
        var film=new Rect((m_Width-w)*.5f,94+(m_Height-149-w/aspect)*.5f,w,w/aspect);
        GUI.DrawTexture(film,images[1],ScaleMode.StretchToFill,false);
        // 两帧始终按同一尺寸绘制。左侧剪裁只改变露出的区域。
        float edge=film.width*cutDivider;
        GUI.BeginGroup(new Rect(film.x,film.y,edge,film.height));
        GUI.DrawTexture(new Rect(0,0,film.width,film.height),images[0],ScaleMode.StretchToFill,false);
        GUI.EndGroup();
        Fill(new Rect(film.x+edge-1,film.y,2,film.height),Color.white);
        Text(new Rect(18,m_Height-42,110,28),"划像分界",m_Skin.Detail);
        cutDivider=GUI.HorizontalSlider(new Rect(124,m_Height-33,m_Width-155,22),cutDivider,0,1);
    }
    void LookWindow()
    {
        if(cutMonitorOpen){CutMonitor();return;}
        Fill(new Rect(0,0,m_Width,m_Height),new Color(0,0,0,.8f));
        float w=Mathf.Min(1020,m_Width-24),h=Mathf.Min(712,m_Height-18);
        var box=new Rect((m_Width-w)/2,(m_Height-h)/2,w,h);Surface(box);
        float x=box.x+16,y=box.y+10,interior=w-32;
        Text(new Rect(x,y,190,35),"画风与氛围",m_Skin.Heading);
        if(B(new Rect(box.xMax-94,y,78,30),"返回片场")){m_LookOpen=false;return;}
        var shot=P.ShotAt(Frame);
        var scene=P.SceneAt(Frame);
        if(B(new Rect(x+183,y,98,30),"整部作品",m_LookScope==LookScope.Project))m_LookScope=LookScope.Project;
        if(scene!=null&&B(new Rect(x+286,y,116,30),"当前场次",m_LookScope==LookScope.Scene))m_LookScope=LookScope.Scene;
        if(shot!=null&&B(new Rect(x+407,y,190,30),"当前镜 · "+shot.name,m_LookScope==LookScope.Shot))m_LookScope=LookScope.Shot;
        if(P.shots.Count>1&&B(new Rect(x+603,y,136,30),"切点前后",cutPair)){
            var cuts=Cuts();
            if(cuts.Count>0){
                cutPair=!cutPair;
                if(cutPair)cutFrame=cuts.Where(f=>f<=Frame).DefaultIfEmpty(cuts[0]).Last();
                RebuildSheet();
            }
        }
        if(cutPair && B(new Rect(x+746,y,99,30),"放大对照")){
            cutMonitorOpen=true;RebuildSheet();return;
        }
        if(shot==null)m_LookScope=LookScope.Project;
        y+=38;
        bool editable=true;
        if(m_LookScope!=LookScope.Project)
        {
            bool local=m_LookScope==LookScope.Shot;
            editable=local?shot.overrideLook:scene.overrideSceneLook;
            string inherit=local?"继承所在场次":"继承整部作品";
            if(B(new Rect(x,y,165,28),editable?"恢复"+inherit:"单独设定此"+(local?"镜":"场")))
            {
                var baseLook=local?P.SceneLookAt(Frame):P.look;
                var replacement=JsonUtility.FromJson<FilmLook>(JsonUtility.ToJson(baseLook));
                Commit("修改画风继承",()=>{
                    if(local)shot.overrideLook=!editable;else scene.overrideSceneLook=!editable;
                    if(!editable)m_App.SetScopeLook(m_LookScope,replacement);
                });RebuildSheet();return;
            }
            Text(new Rect(x+171,y,320,28),editable?(local?"只影响这一镜":"同场各镜共用 · 起始镜 "+scene.name):"当前"+inherit,m_Skin.Detail);
            if(!local && shot!=scene && B(new Rect(x+496,y,180,28),"从本镜开始下一场"))
            {Commit("新增场次",()=>{shot.beginsScene=true;shot.overrideSceneLook=false;});RebuildSheet();return;}
            if(!local && shot==scene && shot.beginsScene && B(new Rect(x+496,y,180,28),"并入前一场"))
            {Commit("合并场次",()=>shot.beginsScene=false);RebuildSheet();return;}
            y+=33;
        }
        var look=m_App.SelectScope(m_LookScope);
        if(look==null){if(B(new Rect(x,y,180,30),"创建作品风格"))m_App.ChangeLookPreset(LookScope.Project,"原色");return;}
        string[] styles={"原色","海雾青灰","落日琥珀","雨夜靛蓝"};
        bool saved=GUI.enabled;GUI.enabled=saved&&editable;
        for(int i=0;i<styles.Length;i++)
        {
            string preset=styles[i];
            if(B(new Rect(x+i*103,y,98,28),preset,preset==look.name))
            {m_App.ChangeLookPreset(m_LookScope,preset);RebuildSheet();GUI.enabled=saved;return;}
        }
        GUI.enabled=saved;
        if(B(new Rect(x+426,y,131,28),"拍摄跨镜对照"))RebuildSheet();
        if(cutPair){
            if(B(new Rect(x+564,y,83,28),"下一切点"))NextCut();
        }else if(P.shots.Count>4 && B(new Rect(x+564,y,83,28),"下一组")){m_SheetStart=(m_SheetStart+4)%P.shots.Count;RebuildSheet();}
        if(B(new Rect(x+652,y,128,28),"监看 · "+scopeNames[scopeView])){scopeView=(scopeView+1)%scopeNames.Length;UpdateScopes();}
        if(B(new Rect(box.xMax-205,y,92,28),"保存风格包"))m_App.WriteLook(look);
        bool beforeImport=GUI.enabled;GUI.enabled=beforeImport&&editable;
        if(B(new Rect(box.xMax-109,y,92,28),"读取风格包"))m_App.ReadLook(m_LookScope);
        GUI.enabled=beforeImport;
        y+=37;
        if(m_Sheet.Count>0)
        {
            float small=(interior-18)/4,sw=cutPair?(interior-6)/2:small,sh=small*9/16;
            for(int i=0;i<m_Sheet.Count;i++)
            {
                var at=new Rect(x+i*(sw+6),y,sw,sh);
                GUI.DrawTexture(at,scopeView==0?m_Sheet[i]:scopePictures[i],ScaleMode.ScaleToFit,false);
                if(GUI.Button(at,new GUIContent("","定位到这一帧"),GUIStyle.none))m_App.Seek(sheetFrames[i]);
                Text(new Rect(at.x,at.yMax,sw,19),m_SheetNames[i],m_Skin.Small);
            }
            y+=sh+26;
        }
        float left=interior*.44f,right=interior-left-22;
        Text(new Rect(x,y,left,27),"参考图与生成工作流",m_Skin.Heading);
        Text(new Rect(x+left+22,y,right,27),"渲染节点  ·  "+look.name,m_Skin.Heading);y+=31;
        var refbox=new Rect(x,y,left,Mathf.Min(130,(box.yMax-y)*.30f));
        m_App.ReadLookImage(look);
        Fill(refbox,DirectorWorkbenchSkin.Well);
        bool hasCandidate=m_App.HasCandidateFor(look);
        var image=hasCandidate?m_App.Candidate:m_App.LookReference;
        if(image!=null) GUI.DrawTexture(refbox,image,ScaleMode.ScaleToFit,false);
        else Text(refbox,"选择一张获准使用的风格参考图",m_Skin.Center);
        float ly=refbox.yMax+4;
        GUI.enabled=saved&&editable;
        var references=new Rect(x,ly,left,27);
        if(B(Part(references,0,3),"导入参考图"))m_App.PickLookImage(look);
        if(B(Part(references,1,3),"定当前帧",false,false,"把当前播放头的实时画面保存为本层画风参考。"))m_App.PinFrameReference(look);
        if(B(Part(references,2,3),hasCandidate?"采用候选图":"提取明暗色"))
        {
            if(hasCandidate)m_App.AdoptLook(look);else m_App.ApplyReference(look);
            RebuildSheet();
        }
        ly+=33;
        if(B(new Rect(x,ly,left*.5f-2,27),"导入工作流 JSON"))m_App.PickWorkflow(look);
        if(B(new Rect(x+left*.5f+3,ly,left*.5f-3,27),m_App.GeneratingLook?"取消生成":"生成参考候选"))
        {if(m_App.GeneratingLook)m_App.CancelLookJob();else m_App.GenerateLook(look);}
        ly+=31;
        Text(new Rect(x,ly,left,24),string.IsNullOrEmpty(look.workflowName)?"ComfyUI 服务地址":look.workflowName,m_Skin.Small);ly+=23;
        m_App.ComfyAddress=GUI.TextField(new Rect(x,ly,left,27),m_App.ComfyAddress,m_Skin.Field);ly+=31;
        Text(new Rect(x,ly,left,33),m_App.LookMessage!=""?m_App.LookMessage:look.referenceNote,m_Skin.Detail);
        GUI.enabled=saved;
        var pane=new Rect(x+left+22,y,right,box.yMax-y-12);
        int rows=look.nodes==null?0:look.nodes.Count;
        int lutRows=look.nodes==null?0:look.nodes.Count(n=>n.kind=="Cube");
        var view=new Rect(0,0,pane.width-18,Math.Max(pane.height-2,rows*45+lutRows*28+238));
        m_LookScroll=GUI.BeginScrollView(pane,m_LookScroll,view);float rw=view.width,ry=2;
        GUI.enabled=saved&&editable;
        if(look.nodes!=null)for(int j=0;j<look.nodes.Count;j++)
        {
            int at=j;var node=look.nodes[j];
            int op=Array.IndexOf(FilmLook.Kinds,node.kind);
            string label=op<0?node.kind:FilmLook.Labels[op];
            if(B(new Rect(0,ry,95,26),label,node.enabled))Commit("切换渲染节点",()=>node.enabled=!node.enabled);
            float min=node.kind=="Exposure"?-2:node.kind=="Split"||node.kind=="Cube"?0:-.8f,max=node.kind=="Exposure"?2:1;
            float val=GUI.HorizontalSlider(new Rect(101,ry+7,rw-241,19),node.amount,min,max);
            if(Mathf.Abs(val-node.amount)>.001f){if(!m_LookDrag){m_App.BeginDrag("调整 "+label);m_LookDrag=true;}node.amount=val;m_App.PreviewDrag();}
            Text(new Rect(rw-135,ry,40,26),node.amount.ToString("0.00"),m_Skin.Small);
            if(B(new Rect(rw-94,ry,31,26),"↑")&&j>0)Commit("上移渲染节点",()=>{look.nodes.RemoveAt(at);look.nodes.Insert(at-1,node);});
            if(B(new Rect(rw-60,ry,29,26),"↓")&&j+1<rows)Commit("下移渲染节点",()=>{look.nodes.RemoveAt(at);look.nodes.Insert(at+1,node);});
            if(B(new Rect(rw-28,ry,28,26),"×")){Commit("移除渲染节点",()=>look.nodes.Remove(node));break;}
            if(node.kind=="Cube"){
                ry+=28;
                if(B(new Rect(0,ry,rw,24),"换表 · "+node.cubeName+"　/　SDR sRGB"))m_App.PickCube(look,node);
            }
            ry+=45;
        }
        int next=Array.IndexOf(FilmLook.Kinds,m_NewKind);
        if(B(new Rect(0,ry,rw*.56f,26),FilmLook.Labels[Math.Max(0,next)]+"  ›"))m_NewKind=FilmLook.Kinds[(next+1)%FilmLook.Kinds.Length];
        if(B(new Rect(rw*.58f,ry,rw*.42f,26),"＋ 节点")&&rows<16){
            if(m_NewKind=="Cube")m_App.PickCube(look);
            else Commit("新增渲染节点",()=>look.nodes.Add(new LookNode(m_NewKind,m_NewKind=="Split"?.3f:0)));
        }
        ry+=33;
        if(B(new Rect(0,ry,rw,27),"导入 .cube　·　SDR / sRGB 显示空间",false,false,"支持 2–65 阶独立 3D 表，0 到 1 调节强度。")&&rows<16)m_App.PickCube(look);
        ry+=29;
        Text(new Rect(0,ry,rw,21),"线性画面 → sRGB 查表与强度混合 → 线性画面",m_Skin.Small);ry+=27;
        LookSlider(look,"肤色保护",new Rect(0,ry,rw,25),look.protectSkin,0,1,v=>look.protectSkin=v);ry+=31;
        LookSlider(look,"空气色强度",new Rect(0,ry,rw,25),look.atmosphere,0,1,v=>look.atmosphere=v);ry+=31;
        LookSlider(look,"空气密度 /m",new Rect(0,ry,rw,25),look.airDensity,0,.045f,v=>look.airDensity=v);ry+=31;
        LookSlider(look,"环境曝光 EV",new Rect(0,ry,rw,25),look.environmentEV,-2,2,v=>look.environmentEV=v);
        GUI.enabled=saved;GUI.EndScrollView();
        if(m_LookDrag && Event.current.rawType==EventType.MouseUp){m_App.EndDrag();m_LookDrag=false;}
    }
    bool m_LookDrag;
    void LookSlider(FilmLook look,string label,Rect r,float current,float lo,float hi,Action<float> set)
    {
        Text(new Rect(r.x,r.y,113,25),label,m_Skin.Small);
        float value=GUI.HorizontalSlider(new Rect(r.x+116,r.y+7,r.width-169,18),current,lo,hi);
        Text(new Rect(r.xMax-49,r.y,49,26),current.ToString("0.###"),m_Skin.Small);
        if(Mathf.Abs(value-current)>.0001f){if(!m_LookDrag){m_App.BeginDrag("调整 "+label);m_LookDrag=true;}set(value);m_App.PreviewDrag();}
    }
}
