using System;
using System.IO;
using System.Collections.Generic;
using UnityEngine;

namespace CinematicDirector
{
    public sealed partial class MapWorkbench : IDisposable
    {
        readonly MapStage stage;
        readonly MapWalkthrough walks;
        readonly MapReference reference = new MapReference();
        readonly MapIntent semantics = new MapIntent();
        readonly List<Vector2> outline = new List<Vector2>();
        readonly Stack<MapHistoryEntry> history = new Stack<MapHistoryEntry>();
        readonly Texture2D board = new Texture2D(100,100,TextureFormat.RGBA32,false);
        MapRegion proposal;
        int tab, mapping=-1, selected=-1, editing=-1, geometryMode, dragControl;
        bool drawing;
        bool blockout, showColors, showMapSize;
        MapArtKit artKit;
        int brush = (int)MapSurface.Forest;
        float rise = 1.3f;
        bool sculptBrush;
        string deltaInput="0.8",featherInput="1";
        static readonly string[] BrushModes={"涂地表","升降地面"};
        string intent="", status="", widthInput="24";
#if !UNITY_STANDALONE_WIN && !UNITY_EDITOR_WIN
        string path="";
#endif
        Vector2 start, last;
        const int MapControl = 0x34b17;
        static readonly string[] Tabs={"场景","改地形","图层","画路线","放物件"};
        static readonly string[] Shapes={"套索","矩形"};
        static readonly Color Accent=new Color(.98f,.80f,.39f);
        public MapData Data {get; private set;}
        public float WidthMeters => MapLayout.Width(Data);

        public MapWorkbench(Transform stageRoot)
        {
            stage=new MapStage(stageRoot);
            walks=new MapWalkthrough(stageRoot,stage);
            objects=new PlacementInstances(stageRoot,stage);
            blockRoot=stageRoot;perspectiveRoot=stageRoot;
            board.name="地图俯视图";
            board.filterMode=FilterMode.Point;
            Rebuild(MapData.ForNewMap());
        }

        public float HeightAt(Vector3 world) => stage.HeightAtWorld(world);
        public MapSurface SurfaceAt(Vector3 world) => MapLayout.At(Data,stage.Local(world),out _);
        public void SetTime(float seconds) {stage.SetTime(seconds);walks.Evaluate(seconds);}
        public IReadOnlyList<MapWalkResult> ValidateWalks() => walks.Validate(Data);
        public void SetWalkBarrier(int laneIndex,bool enabled) => walks.SetBarrier(Data,laneIndex,enabled);
        public void SetArtKit(MapArtKit kit,bool blockout=false)
        {
            artKit=kit;this.blockout=blockout;
            stage.SetArtKit(kit,blockout);stage.Build(Data);objects.Sync(Data);SyncReferenceBlocks();walks.MapChanged();
        }

        public void Rebuild(MapData data)
        {
            Data=data ?? new MapData();
            if(!Data.HasTopology && !(Data.topology?.HasLegacyLandmarks ?? false)) Data.topology=null;
            Data.referenceViews??=new List<MapReferenceView>();
            Data.referenceBlocks??=new List<MapReferenceBlock>();
            ResetReferenceTextures();ResetViewSelection();ResetBlockSelection();
            if(Data.regions==null) Data.regions=new List<MapRegion>();
            if(Data.placements==null) Data.placements=new List<MapPlacement>();
            ResetPlacementTools();
            showColors=false;showMapSize=false;shownShoulder=-1;
            history.Clear();ClearDraft();sculptBrush=false;selected=-1;mapping=-1;tab=0;intent="";status="";
            widthInput=WidthMeters.ToString("0.#");
            ResetRoutes();
            reference.RestoreMapping(Data);
            ResetFootprintEditor();
            Refresh();
        }

        void Refresh()
        {
            stage.Build(Data);
            objects.Sync(Data);
            SyncReferenceBlocks();
            walks.MapChanged();
            PaintBoard(null);
        }

        void PaintBoard(MapData preview)
        {
            var pixels=new Color32[board.width*board.height];
            float inset=MapStage.ReliefInset(WidthMeters);
            for(int z=0;z<board.height;z++)
                for(int x=0;x<board.width;x++)
                {
                    var p=new Vector2(((x+.5f)/board.width-.5f)*WidthMeters,((z+.5f)/board.height-.5f)*WidthMeters);
                    var a=MapLayout.At(Data,Data.topology,p,out float oldH,inset,out float oldOffset);
                    Color c=MapLayout.Ink[(int)a];
                    if(preview!=null)
                    {
                        var b=MapLayout.At(preview,preview.topology,p,out float newH,inset,out float offset);
                        if(a!=b||!Mathf.Approximately(oldH,newH)||!Mathf.Approximately(oldOffset,offset))
                            c=Color.Lerp(MapLayout.Ink[(int)b],Accent,.35f);
                    }
                    pixels[z*board.width+x]=c;
                }
            board.SetPixels32(pixels); board.Apply();
        }

        public void DrawEditor()
        {
            if(Event.current.type==EventType.Layout && semantics.Take(out MapIntent.Reply reply,out string error))
            {
                if(reply==null) status="语义服务未连接。可用本地词表预览或画笔。 "+error;
                else if(!Enum.TryParse(reply.surface,true,out MapSurface parsed) || Array.IndexOf(MapLayout.PaintSurfaces,parsed)<0)
                    status="请补充想改成的地貌。"+reply.message;
                else PreviewEdit(reply);
            }
            GUILayout.BeginHorizontal();
            GUILayout.Label("制图",GUILayout.Width(42));
            GUILayout.Label((string.IsNullOrEmpty(Data.referenceName)?"空白":Data.referenceName)+" · "+WidthMeters.ToString("0.#")+" m");
            if(GUILayout.Button(blockout?"切美术":"切白模",GUILayout.Width(70))) SetArtKit(artKit,!blockout);
            bool enabled=GUI.enabled;
            GUI.enabled=enabled && history.Count>0;
            if(GUILayout.Button("撤销",GUILayout.Width(55))) Undo();
            GUI.enabled=enabled;
            GUILayout.EndHorizontal();
            int next=GUILayout.Toolbar(tab,Tabs);
            if(next!=tab)
            {
                tab=next;
                if(tab!=1) { ClearDraft(); PaintBoard(null); }
                status="";
            }
            if(tab==0) DrawImport();
            if(tab==1) DrawPainting();
            if(tab==2) DrawLayers();
            if(tab==3) DrawRoutes();
            if(tab==3) walks.DrawEditor(Data);
            if(tab==4) DrawPlacements();
            if(!string.IsNullOrEmpty(status)) GUILayout.Label(status,WrapStyle());
        }

        static GUIStyle WrapStyle()
        {
            var style=new GUIStyle(GUI.skin.label) {wordWrap=true};
            return style;
        }

        void DrawImport()
        {
            DrawReferenceBoard();
            var view=SelectedReferenceView;
            if(boardOpen && imageTool==SingleViewMode && (view?.purpose=="透视" || view?.purpose=="气氛"))return;
            GUILayout.Label("俯视布局与地形");
            GUILayout.BeginHorizontal();
#if UNITY_STANDALONE_WIN || UNITY_EDITOR_WIN
            if(GUILayout.Button("选俯视图…"))
            {
                string file=MapImagePicker.Open();
                if(!string.IsNullOrEmpty(file)) ReadImage(file);
            }
#else
            path=GUILayout.TextField(path);
            if(GUILayout.Button("读取图片")) ReadImage(path.Trim().Trim('"'));
#endif
            if(GUILayout.Button("试用海岛图")) LoadExample("IslandPlan","海岛");
            GUILayout.EndHorizontal();
            if(reference.Preview!=null)
            {
                if(!reference.Seeds.Draw(reference.Preview,SetReferenceSeeds))
                {
                    DrawFootprintEditor();
                    bool wasEnabled=GUI.enabled;
                    GUI.enabled=wasEnabled && FootprintInputValid();
                    if(GUILayout.Button("用这张图生成地形"))
                    {
                        reference.Footprint=pendingFootprint;
                        ApplyReferenceLayout();
                        status="已生成地形，可在场景上画路线或放物件。";
                    }
                    GUI.enabled=wasEnabled;
                }
                showColors=GUILayout.Toggle(showColors,"调整图上各区域的用途",GUI.skin.button);
                if(showColors) DrawReferenceColors();
            }
            showMapSize=GUILayout.Toggle(showMapSize,"场景大小　"+WidthMeters.ToString("0.#")+" 米",GUI.skin.button);
            if(showMapSize)
            {
                GUILayout.BeginHorizontal();
                GUILayout.Label("边长（米）",GUILayout.Width(93));
                widthInput=GUILayout.TextField(widthInput,GUILayout.Width(58));
                if(GUILayout.Button("调整大小")) ResizeMap();
                GUILayout.EndHorizontal();
            }
        }

        void ReadImage(string file)
        {
            try
            {
                ReadTopImage(File.ReadAllBytes(file),Path.GetFileNameWithoutExtension(file));
                status="确认预览后，点击生成地形。";
            }
            catch(Exception ex) {status="读取图片失败："+ex.Message;}
        }

        void DrawReferenceColors()
        {
            if(reference.Corrections.Draw(reference, surface =>
            {
                Remember();
                reference.Corrections.Commit(surface);
                reference.SaveMapping(Data);
                Refresh();
                status=surface.HasValue ? "已写入局部标注，其余同色区域沿用色板。" : "所选位置已恢复色板类别。";
            })) return;
            if(reference.Seeds.Active)
            {
                GUILayout.Label("当前地表来自示例点。可用局部标注精修，或在示例点面板恢复色板。",WrapStyle());return;
            }
            GUILayout.Label("点选颜色，指定这片区域的地表。",WrapStyle());
            for(int i=0;i<reference.Count;i+=2)
            {
                GUILayout.BeginHorizontal();
                for(int k=i;k<Mathf.Min(i+2,reference.Count);k++)
                {
                    Rect rect=GUILayoutUtility.GetRect(40,25,GUILayout.ExpandWidth(true));
                    if(GUI.Button(rect,"      "+MapLayout.SurfaceName(reference.categories[k])))
                        mapping=mapping==k?-1:k;
                    Fill(new Rect(rect.x+5,rect.y+6,13,13),reference.colors[k]);
                }
                GUILayout.EndHorizontal();
            }
            if(mapping>=0)
            {
                GUILayout.Label("这个颜色表示");
                int choice=GUILayout.SelectionGrid(-1,MapLayout.PaintNames,3);
                if(choice>=0) { reference.categories[mapping]=MapLayout.PaintSurfaces[choice]; mapping=-1;}
            }
        }

        void ResizeMap()
        {
            if(!float.TryParse(widthInput,out float width)||float.IsNaN(width)||width<24||width>120)
            {status="输入 24 至 120 米。";return;}
            if(Mathf.Approximately(width,WidthMeters)) return;
            Remember();
            float ratio=width/WidthMeters;
            foreach(var region in Data.regions)
                for(int i=0;i<region.outline.Length;i++) region.outline[i]*=ratio;
            foreach(var prop in Data.placements){prop.position*=ratio;prop.sideOffset*=ratio;}
            Data.widthMeters=width;Data.topology?.Resize(Data,ratio);ResetFootprintEditor();ResetRoutes();ClearDraft();Refresh();
            status="地图平面和图层已等比缩放。山高、道具及演员保留实际米制尺寸。";
        }

        void LoadExample(string key,string label)
        {
            var bytes=Resources.Load<TextAsset>(key);
            if(bytes==null) {status="未找到参考图："+key; return;}
            try { ReadTopImage(bytes.bytes,label);status="已读取"+label+"。确认预览后，点击生成地形。"; }
            catch(Exception ex) {status=ex.Message;}
        }

        void DrawPainting()
        {
            DrawRoadShoulder();
            bool changeHeight=GUILayout.Toolbar(sculptBrush?1:0,BrushModes)==1;
            if(changeHeight!=sculptBrush){sculptBrush=changeHeight;intent="";InvalidateProposal();}
            geometryMode=GUILayout.Toolbar(geometryMode,Shapes);
            GUILayout.BeginHorizontal();
            if(GUILayout.Button(drawing?"重新圈画":"开始圈画")) { ClearDraft(); drawing=true; status="在俯视图或场景拖动，也可逐点点击套索。"; PaintBoard(null);}
            if(GUILayout.Button("取消")) {ClearDraft(); PaintBoard(null); status="";}
            GUILayout.EndHorizontal();
            DrawBoard();
            if(outline.Count>0) GUILayout.Label("选区顶点 "+outline.Count);
            if(sculptBrush)
            {
                GUILayout.BeginHorizontal();
                GUILayout.Label("升降（米）");
                string delta=GUILayout.TextField(deltaInput,GUILayout.Width(65));
                GUILayout.Label("过渡（米）");
                string feather=GUILayout.TextField(featherInput,GUILayout.Width(65));
                GUILayout.EndHorizontal();
                if(delta!=deltaInput){deltaInput=delta;intent="";InvalidateProposal();}
                if(feather!=featherInput){featherInput=feather;InvalidateProposal();}
            }
            else
            {
                GUILayout.Label("画笔");
                int previous=Array.IndexOf(MapLayout.PaintSurfaces,(MapSurface)brush);
                int changed=GUILayout.SelectionGrid(previous,MapLayout.PaintNames,3);
                if(changed>=0 && changed!=previous) {brush=(int)MapLayout.PaintSurfaces[changed]; InvalidateProposal();}
                if(brush==(int)MapSurface.Ridge)
                {
                    GUILayout.Label("高地隆起 "+rise.ToString("0.0")+" m");
                    float next=GUILayout.HorizontalSlider(rise,.25f,2.5f);
                    if(!Mathf.Approximately(next,rise)){rise=next;InvalidateProposal();}
                }
            }
            GUILayout.Label(sculptBrush?"局部意图（可空，例如「下挖30厘米」）":"局部意图");
            string nextIntent=GUILayout.TextField(intent);
            if(nextIntent!=intent){intent=nextIntent;InvalidateProposal();}
            GUILayout.BeginHorizontal();
            if(!sculptBrush && GUILayout.Button("疏林保桥")){intent="圈内降低树林，保留桥";InvalidateProposal();}
            if(!sculptBrush && GUILayout.Button("改浅滩")){intent="圈内变浅滩，保留桥";InvalidateProposal();}
            if(GUILayout.Button("用画笔")){intent="";InvalidateProposal();}
            GUILayout.EndHorizontal();
            GUILayout.BeginHorizontal();
            if(GUILayout.Button("预览修改")) PreviewEdit();
            if(!sculptBrush && GUILayout.Button(semantics.Busy?"分析中":"语义分析"))
            {
                if(outline.Count<3 || string.IsNullOrWhiteSpace(intent))
                    status="先圈定范围并输入一句想怎样改图。";
                else if(MapRelief.ReadIntent(intent,out _)) PreviewEdit();
                else {InvalidateProposal();semantics.Start(intent);status="正在请求本机语义模型…";}
            }
            bool enabled=GUI.enabled;
            GUI.enabled=enabled && proposal!=null;
            if(GUILayout.Button("应用")) ApplyEdit();
            GUI.enabled=enabled;
            GUILayout.EndHorizontal();
        }

        void DrawBoard()
        {
            Rect row=GUILayoutUtility.GetRect(78,142,GUILayout.ExpandWidth(true));
            float size=Mathf.Min(row.width,row.height);
            var r=new Rect(row.center.x-size*.5f,row.y,size,size);
            GUI.DrawTexture(r,board,ScaleMode.StretchToFill,false);
            if(tab!=1 && tab!=2) return;
            HandlePointer(r, p => new Vector2(((p.x-r.x)/r.width-.5f)*WidthMeters,(.5f-(p.y-r.y)/r.height)*WidthMeters),1);
            Vector2 ToGui(Vector2 p) => new Vector2(r.x+(p.x/WidthMeters+.5f)*r.width,r.y+(.5f-p.y/WidthMeters)*r.height);
            if(selected>=0 && selected<Data.regions.Count) Stroke(Data.regions[selected].outline,ToGui,Color.white,true);
            Stroke(outline,ToGui,Accent,outline.Count>2);
        }

        public void DrawViewport(Rect guiRect,Camera cam)
        {
            if(cam==null||guiRect.width<1||guiRect.height<1) return;
            if(tab==0 && showFootprint && reference.Preview) DrawFootprintInScene(guiRect,cam);
            if(tab==0 && placingBlock!=null && HandleBlockPlacement(guiRect,cam))return;
            if(tab==0 && DrawPerspectiveViewport(guiRect,cam))return;
            if(tab==4){PlacementViewport(guiRect,cam);return;}
            if(tab==3){DrawRouteViewport(guiRect,cam);return;}
            if(tab!=1 && tab!=2) return;
            Vector2? ToMap(Vector2 pos)
            {
                var uv=new Vector3((pos.x-guiRect.x)/guiRect.width,1-(pos.y-guiRect.y)/guiRect.height,0);
                return stage.Hit(cam.ViewportPointToRay(uv),out Vector2 p) ? p : (Vector2?)null;
            }
            HandlePointer(guiRect,ToMap,2);
            if(proposal!=null && proposal.sculptHeight) DrawReliefPreview(guiRect,cam);
            if(tab==1 && sculptBrush && Event.current.type==EventType.Repaint && guiRect.Contains(Event.current.mousePosition))
            {
                Vector2? point=ToMap(Event.current.mousePosition);
                if(point.HasValue)
                {
                    Vector2 p=point.Value;
                    string label="地面坐标（米）   X "+p.x.ToString("0.00")+"   Z "+p.y.ToString("0.00")+"   高 "+stage.World(p).y.ToString("0.00");
                    GUI.Box(new Rect(guiRect.x+8f,guiRect.y+8f,300f,32f),label);
                }
            }
            Vector2 ToGui(Vector2 p)
            {
                Vector3 uv=cam.WorldToViewportPoint(stage.World(p));
                if(uv.z<=0||uv.x<0||uv.x>1||uv.y<0||uv.y>1) return new Vector2(float.NaN,float.NaN);
                return new Vector2(guiRect.x+uv.x*guiRect.width,guiRect.y+(1-uv.y)*guiRect.height);
            }
            if(selected>=0 && selected<Data.regions.Count) Stroke(Data.regions[selected].outline,ToGui,Color.white,true);
            Stroke(outline,ToGui,Accent,outline.Count>2);
        }

        void HandlePointer(Rect area,Func<Vector2,Vector2?> convert,int id)
        {
            int control=GUIUtility.GetControlID(MapControl+id,FocusType.Passive);
            var e=Event.current;
            if(!drawing||e.button!=0) return;
            EventType type=e.GetTypeForControl(control);
            if(type==EventType.MouseDown && area.Contains(e.mousePosition))
            {
                Vector2? point=convert(e.mousePosition);
                if(!point.HasValue) return;
                GUIUtility.hotControl=control; dragControl=control; start=last=point.Value;
                InvalidateProposal();
                if(geometryMode==1) outline.Clear();
                outline.Add(point.Value); e.Use();
            }
            else if(type==EventType.MouseDrag && dragControl==control)
            {
                Vector2? point=convert(new Vector2(Mathf.Clamp(e.mousePosition.x,area.xMin,area.xMax),Mathf.Clamp(e.mousePosition.y,area.yMin,area.yMax)));
                if(point.HasValue)
                {
                    if(geometryMode==1) RectangleTo(point.Value);
                    else if(Vector2.Distance(last,point.Value)>.25f){outline.Add(point.Value); last=point.Value;}
                }
                e.Use();
            }
            else if(type==EventType.MouseUp && dragControl==control)
            {
                GUIUtility.hotControl=0;dragControl=0;
                if(geometryMode==1)
                {
                    Vector2? p=convert(new Vector2(Mathf.Clamp(e.mousePosition.x,area.xMin,area.xMax),Mathf.Clamp(e.mousePosition.y,area.yMin,area.yMax)));
                    if(p.HasValue) RectangleTo(p.Value);
                }
                e.Use();
            }
        }

        void RectangleTo(Vector2 end)
        {
            outline.Clear(); outline.Add(start);
            outline.Add(new Vector2(end.x,start.y)); outline.Add(end); outline.Add(new Vector2(start.x,end.y));
        }

        void DrawLayers()
        {
            DrawTreeHeights();
            DrawBoard();
            if(Data.regions.Count==0) GUILayout.Label("已应用的圈画修改会出现在这里。",WrapStyle());
            for(int i=Data.regions.Count-1;i>=0;i--)
            {
                var layer=Data.regions[i];
                GUILayout.BeginHorizontal();
                if(GUILayout.Toggle(selected==i,layer.name,GUI.skin.button)) selected=i;
                if(GUILayout.Button(layer.locked?"已锁":"锁定",GUILayout.Width(53)))
                {
                    Remember();layer.locked=!layer.locked;selected=i;Refresh();
                    status=layer.locked?"后续圈画将跳过这一区域。":"已解锁。";
                }
                GUILayout.EndHorizontal();
            }
            if(selected<0||selected>=Data.regions.Count) return;
            var current=Data.regions[selected];
            bool enabled=GUI.enabled;
            GUI.enabled=enabled && !current.locked;
            GUILayout.BeginHorizontal();
            if(current.sculptHeight && GUILayout.Button("调整升降")) EditRegion(current,false);
            if(GUILayout.Button("重画边界")) EditRegion(current,true);
            if(GUILayout.Button("移除图层"))
            {
                Remember();Data.regions.RemoveAt(selected);selected=-1;Refresh();status="已移除，可撤销。";
            }
            GUILayout.EndHorizontal();
            GUI.enabled=enabled;
        }

        void EditRegion(MapRegion current,bool redraw)
        {
            ClearDraft();editing=selected;drawing=redraw;tab=1;brush=(int)current.surface;rise=current.rise;
            if(!redraw) outline.AddRange(current.outline);
            sculptBrush=current.sculptHeight;
            if(sculptBrush)
            {
                deltaInput=current.heightDeltaMeters.ToString("G",System.Globalization.CultureInfo.InvariantCulture);
                featherInput=current.featherMeters.ToString("G",System.Globalization.CultureInfo.InvariantCulture);
            }
            intent=current.forestOnly ? "降低树林":"";
            if(current.preserveBridges)intent=string.IsNullOrEmpty(intent)?MapLayout.SurfaceName(current.surface)+"保留桥":intent+"保留桥";
            status=redraw?"圈出新边界，预览后应用。":"调整米数可保留这条边界，预览后应用。";
        }

        void PreviewEdit(MapIntent.Reply semantic=null)
        {
            if(semantic==null) semantics.Cancel();
            if(outline.Count<3||Mathf.Abs(Area(outline))<.04f) {status="请先圈出有面积的区域。";return;}
            var candidate=new MapRegion {outline=outline.ToArray(),surface=(MapSurface)brush,rise=rise};
            float delta=0f;
            bool fromText=semantic==null && MapRelief.ReadIntent(intent,out delta);
            if(sculptBrush || fromText)
            {
                if(!string.IsNullOrWhiteSpace(intent))
                {
                    if(!fromText){status="请输入带单位的升降，如「抬高0.8米」「下挖30厘米」，或清空意图使用米数。";return;}
                    sculptBrush=true;deltaInput=delta.ToString("G",System.Globalization.CultureInfo.InvariantCulture);
                }
                else if(!MapRelief.ReadMeters(deltaInput,out delta)){status="请填写升降米数，正数抬高，负数下挖。";return;}
                if(delta==0f || !MapRelief.ReadMeters(featherInput,out float feather) || feather<0f)
                {status="升降米数应为非零数值；圈内过渡宽度可填零或正数。";return;}
                candidate.sculptHeight=true;candidate.heightDeltaMeters=delta;candidate.featherMeters=feather;
            }
            else if(semantic!=null)
            {
                candidate.surface=(MapSurface)Enum.Parse(typeof(MapSurface),semantic.surface,true);
                candidate.forestOnly=semantic.forestOnly;
                candidate.preserveBridges=semantic.preserveBridges;
                if(semantic.rise>0) candidate.rise=Mathf.Clamp(semantic.rise,.25f,2.5f);
            }
            else if(!string.IsNullOrWhiteSpace(intent))
            {
                string s=intent.Trim().ToLowerInvariant();
                candidate.preserveBridges=Has(s,"保留桥","保护桥","桥不动","keep bridge","preserve bridge");
                if(Has(s,"浅滩","浅水","shallows","shallow")) candidate.surface=MapSurface.Shallows;
                else if(Has(s,"疏林","降低树林","减少树","树林变稀","稀疏","thin forest","thin trees","reduce trees"))
                {candidate.surface=MapSurface.SparseForest;candidate.forestOnly=true;}
                else if(Has(s,"桥梁","建桥","搭桥","bridge")&&!candidate.preserveBridges) candidate.surface=MapSurface.Bridge;
                else if(Has(s,"高地","抬高","山脊","ridge")) candidate.surface=MapSurface.Ridge;
                else if(Has(s,"道路","小路","road","path")) candidate.surface=MapSurface.Road;
                else if(Has(s,"河道","河流","water","river")) candidate.surface=MapSurface.Water;
                else if(Has(s,"树林","种树","forest")) candidate.surface=MapSurface.Forest;
                else if(Has(s,"地面","草地","ground")) candidate.surface=MapSurface.Ground;
                else {status="本地词表未识别这项意图。可使用画笔，或选疏林、浅滩、道路、高地等。";return;}
            }
            candidate.name=candidate.sculptHeight
                ? (candidate.heightDeltaMeters>0f?"抬高 ":"下挖 ")+Mathf.Abs(candidate.heightDeltaMeters).ToString("0.###")+" 米"
                : MapLayout.SurfaceName(candidate.surface)+(candidate.preserveBridges?" · 保桥":"");
            var preview=new MapData {widthMeters=WidthMeters,referenceName=Data.referenceName,resolution=Data.resolution,referenceCells=Data.referenceCells,topology=Data.topology,regions=new List<MapRegion>(Data.regions)};
            if(editing>=0) preview.regions[editing]=candidate; else preview.regions.Add(candidate);
            int changed=0, bridges=0, sampled=0;
            float step=WidthMeters/80;
            float inset=MapStage.ReliefInset(WidthMeters);
            for(int z=0;z<80;z++)
                for(int x=0;x<80;x++)
                {
                    var p=new Vector2((x+.5f)*step-WidthMeters/2,(z+.5f)*step-WidthMeters/2);
                    if(!MapLayout.Contains(candidate.outline,p)) continue;
                    sampled++;
                    var a=MapLayout.At(Data,Data.topology,p,out float ha,inset,out float da);
                    var b=MapLayout.At(preview,preview.topology,p,out float hb,inset,out float db);
                    if(a!=b||!Mathf.Approximately(ha,hb)||!Mathf.Approximately(da,db)) changed++;
                    if(a==MapSurface.Bridge && b==a) bridges++;
                }
            float peak=candidate.sculptHeight ? PrepareReliefPreview(preview,candidate):0f;
            if(candidate.sculptHeight && peak==0f)
            {
                proposal=null;PaintBoard(null);status="本次没有可升降的地形顶点。可扩大圈选范围或检查图层锁定。";return;
            }
            proposal=candidate;PaintBoard(preview);
            status="预览 · "+candidate.name+"，变化约 "+(changed*step*step).ToString("0.0")+" m² / 选区 "+(sampled*step*step).ToString("0.0")+" m²。";
            if(candidate.preserveBridges) status+=" 保留桥面约 "+(bridges*step*step).ToString("0.0")+" m²。";
            if(candidate.sculptHeight) status+=" 网格最大变化 "+peak.ToString("0.###")+" 米。";
            if(semantic!=null) status+=" 语义建议 "+semantic.confidence.ToString("P0")+" · "+(semantic.needsConfirmation?"请核对映射。":"")+semantic.message;
        }

        static bool Has(string input,params string[] terms)
        {
            foreach(string term in terms) if(input.Contains(term)) return true;
            return false;
        }

        static float Area(List<Vector2> ring)
        {
            float twiceArea=0;
            for(int i=0,j=ring.Count-1;i<ring.Count;j=i++) twiceArea+=ring[j].x*ring[i].y-ring[i].x*ring[j].y;
            return twiceArea*.5f;
        }

        void ApplyEdit()
        {
            Remember();
            if(editing>=0) { Data.regions[editing]=proposal;selected=editing;}
            else {Data.regions.Add(proposal);selected=Data.regions.Count-1;}
            string name=proposal.name;ClearDraft();Refresh();status="已应用 "+name+"，可撤销。";
        }

        void Remember()=>history.Push(new MapHistoryEntry(JsonUtility.ToJson(Data.TerrainHistory()),false));
        void Undo()
        {
            var entry=history.Pop();
            if(entry.views!=null)
            {
                Data.referenceViews=entry.views;ResetReferenceTextures();ResetViewSelection();
                if(entry.json==null){status="已撤销参考图修改。";return;}
            }
            if(entry.placements){UndoPlacements(entry.json);return;}
            var views=Data.referenceViews;Data=JsonUtility.FromJson<MapData>(entry.json);Data.referenceViews=views;
            Data.referenceBlocks??=new List<MapReferenceBlock>();ResetBlockSelection();widthInput=WidthMeters.ToString("0.#");
            if(Data.placements==null) Data.placements=new List<MapPlacement>();
            ResetPlacementTools();
            if(!Data.HasTopology && !(Data.topology?.HasLegacyLandmarks ?? false)) Data.topology=null;
            reference.RestoreMapping(Data);ResetFootprintEditor();mapping=-1;ResetRoutes();ClearDraft();selected=-1;Refresh();status="已撤销上一步地图修改。";
        }

        void InvalidateProposal()
        {
            semantics.Cancel();
            if(proposal==null) return;
            proposal=null;PaintBoard(null);status="";
        }
        void ClearDraft()
        {
            semantics.Cancel();
            if(dragControl!=0 && GUIUtility.hotControl==dragControl) GUIUtility.hotControl=0;
            outline.Clear();proposal=null;drawing=false;editing=-1;dragControl=0;
        }
        static void Fill(Rect rect, Color color)
        {
            Color before=GUI.color;GUI.color=color;GUI.DrawTexture(rect,Texture2D.whiteTexture);GUI.color=before;
        }
        static void Stroke(IList<Vector2> points,Func<Vector2,Vector2> project,Color color,bool closed)
        {
            if(Event.current.type!=EventType.Repaint) return;
            for(int i=0;i<points.Count;i++)
            {
                Vector2 a=project(points[i]);
                if(float.IsNaN(a.x)) continue;
                Fill(new Rect(a.x-2,a.y-2,4,4),color);
                if(i+1>=points.Count && !closed) continue;
                Vector2 b=project(points[(i+1)%points.Count]);
                if(float.IsNaN(b.x)) continue;
                StrokeSegment(a,b,color);
            }
        }

        static void StrokeSegment(Vector2 a,Vector2 b,Color color)
        {
            Matrix4x4 old=GUI.matrix;
            GUIUtility.RotateAroundPivot(Vector2.SignedAngle(Vector2.right,b-a),a);
            Fill(new Rect(a.x,a.y,Vector2.Distance(a,b),1.5f),color);
            GUI.matrix=old;
        }
        public void Dispose(){ResetReferenceTextures();DisposeReferenceBlocks();objects.Dispose();walks.Dispose();semantics.Dispose();reference.Dispose();stage.Dispose();UnityEngine.Object.Destroy(board);}
    }
}
