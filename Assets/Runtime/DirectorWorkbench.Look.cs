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
    int scopeView;
    readonly List<Texture2D> scopePictures=new List<Texture2D>();
    readonly string[] scopeNames={"成片","明度","亮度波形","色度图"};
    void ClearScopes(){foreach(var t in scopePictures)if(t!=null)Destroy(t);scopePictures.Clear();}
    void UpdateScopes(){ClearScopes();if(scopeView>0)foreach(var pic in m_Sheet)scopePictures.Add(FilmScopes.Make(pic,scopeView));}
    void ClearSheet(){ClearScopes();foreach(var pic in m_Sheet)if(pic!=null)Destroy(pic);m_Sheet.Clear();m_SheetNames.Clear();}
    void RebuildSheet()
    {
        ClearSheet();
        var shots=P.shots.OrderBy(s=>s.start).Skip(m_SheetStart).Take(4);
        m_SheetNames.AddRange(shots.Select(s=>s.name+"  ·  "+s.start+" f"));
        if(m_SheetNames.Count==0)m_SheetNames.Add("当前机位");
        m_Sheet.AddRange(m_App.CaptureShotSheet(m_SheetStart,4));UpdateScopes();
    }
    void LookWindow()
    {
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
        if(P.shots.Count>4 && B(new Rect(x+564,y,83,28),"下一组")){m_SheetStart=(m_SheetStart+4)%P.shots.Count;RebuildSheet();}
        if(B(new Rect(x+652,y,128,28),"监看 · "+scopeNames[scopeView])){scopeView=(scopeView+1)%scopeNames.Length;UpdateScopes();}
        if(B(new Rect(box.xMax-205,y,92,28),"保存风格包"))m_App.WriteLook(look);
        bool beforeImport=GUI.enabled;GUI.enabled=beforeImport&&editable;
        if(B(new Rect(box.xMax-109,y,92,28),"读取风格包"))m_App.ReadLook(m_LookScope);
        GUI.enabled=beforeImport;
        y+=37;
        if(m_Sheet.Count>0)
        {
            float sw=(interior-18)/4,sh=sw*9/16;
            for(int i=0;i<m_Sheet.Count;i++)
            {
                var at=new Rect(x+i*(sw+6),y,sw,sh);
                GUI.DrawTexture(at,scopeView==0?m_Sheet[i]:scopePictures[i],ScaleMode.ScaleToFit,false);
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
        var image=m_App.Candidate!=null?m_App.Candidate:m_App.LookReference;
        if(image!=null) GUI.DrawTexture(refbox,image,ScaleMode.ScaleToFit,false);
        else Text(refbox,"选择一张获准使用的风格参考图",m_Skin.Center);
        float ly=refbox.yMax+4;
        GUI.enabled=saved&&editable;
        if(B(new Rect(x,ly,left*.48f,27),"导入参考图"))m_App.PickLookImage(look);
        if(B(new Rect(x+left*.50f,ly,left*.50f,27),m_App.Candidate!=null?"采用候选图":"提取阴影 / 高光色"))
        {
            if(m_App.Candidate!=null)m_App.AdoptLook(look);else m_App.ApplyReference(look);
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
