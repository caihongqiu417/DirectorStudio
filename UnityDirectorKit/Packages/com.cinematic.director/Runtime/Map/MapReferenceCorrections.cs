using System;
using System.Collections.Generic;
using UnityEngine;

namespace CinematicDirector
{
    [Serializable]
    public struct MapCellMark
    {
        public int cell;
        public MapSurface surface;

        // 归一化位置由图像左下角量起。
        public static MapCellMark At(Vector2 uv,MapSurface surface)
        {
            const int n=MapReference.Size;
            int x=Mathf.Clamp(Mathf.FloorToInt(uv.x*n),0,n-1),y=Mathf.Clamp(Mathf.FloorToInt(uv.y*n),0,n-1);
            return new MapCellMark{cell=y*n+x,surface=surface};
        }
    }

    // 同一色块可属于许多物体。局部标注只覆盖用户选定的网格，之后再应用场景圈画图层。
    internal sealed class MapReferenceCorrections
    {
        const int N = MapReference.Size;
        readonly MapSurface?[] marks = new MapSurface?[N * N];
        readonly bool[] pending = new bool[N * N];
        readonly Queue<int> queue = new Queue<int>();
        readonly List<Vector2> lasso = new List<Vector2>();
        Vector2[] pendingUv, draggedUv;
        string selectedId;
        int draggedVertex=-1;
        Texture2D overlay;
        bool dirty = true, editing;
        int mode = 0, radius = 6, selectedSurface = (int)MapSurface.Bridge;
        int control;
        float tolerance = .14f;
        public int Count { get; private set; }
        static readonly string[] Modes = { "套索", "矩形", "相似连选", "调轮廓" };

        public void Reset()
        {
            if (overlay != null) UnityEngine.Object.Destroy(overlay);
            overlay = null;
            editing = false;
            Restore(null);
        }

        public void Restore(MapCellMark[] entries)
        {
            selectedId=null;
            Array.Clear(marks, 0, marks.Length);
            if (entries != null)
                foreach (var entry in entries)
                    if (entry.cell >= 0 && entry.cell < marks.Length) marks[entry.cell] = entry.surface;
            ClearSelection();
        }

        public MapCellMark[] Records()
        {
            var saved = new List<MapCellMark>();
            for (int i = 0; i < marks.Length; i++)
                if (marks[i].HasValue) saved.Add(new MapCellMark { cell = i, surface = marks[i].Value });
            return saved.ToArray();
        }

        public void ApplyTo(int[] cells)
        {
            for (int i = 0; i < marks.Length; i++) if (marks[i].HasValue) cells[i] = (int)marks[i].Value;
        }

        void ClearSelection()
        {
            Array.Clear(pending, 0, pending.Length);
            lasso.Clear(); pendingUv=null; draggedUv=null; draggedVertex=-1;
            if(control!=0 && GUIUtility.hotControl==control) GUIUtility.hotControl=0;
            control=0; Count = 0; dirty = true;
        }

        public void Commit(MapSurface? surface)
        {
            // 旧格标注的调用者可以给出一个格选区。新面板手画折线调用 AddReferenceContour。
            for (int i=0;i<pending.Length;i++)
                if (pending[i] || (pendingUv!=null &&
                    MapLayout.Contains(pendingUv,new Vector2((i%N+.5f)/N,(i/N+.5f)/N))))
                    marks[i]=surface;
            ClearSelection();
        }

        public void SelectPolygon(Vector2[] uv)
        {
            ClearSelection();
            if (uv.Length >= 3) pendingUv=uv;
        }

        void Select(int index)
        {
            if (pending[index]) return;
            pending[index] = true; Count++; dirty = true;
        }

        public void SelectConnected(Texture2D image, Vector2 uv, int maxRadius, float colorTolerance)
        {
            ClearSelection();
            int sx = Mathf.Clamp((int)(uv.x * N), 0, N - 1);
            int sy = Mathf.Clamp((int)(uv.y * N), 0, N - 1);
            int seed = sy * N + sx;
            Color tint = image.GetPixelBilinear((sx + .5f) / N, (sy + .5f) / N);
            queue.Clear(); queue.Enqueue(seed); Select(seed);
            while (queue.Count > 0)
            {
                int i = queue.Dequeue(), x = i % N, y = i / N;
                Try(x + 1, y); Try(x - 1, y); Try(x, y + 1); Try(x, y - 1);
            }

            void Try(int x, int y)
            {
                if (x < 0 || x >= N || y < 0 || y >= N || pending[y * N + x]) return;
                int dx = x - sx, dy = y - sy;
                if (dx * dx + dy * dy > maxRadius * maxRadius) return;
                Color delta = image.GetPixelBilinear((x + .5f) / N, (y + .5f) / N) - tint;
                if (.30f * delta.r * delta.r + .55f * delta.g * delta.g + .15f * delta.b * delta.b > colorTolerance * colorTolerance)
                    return;
                int i = y * N + x;
                Select(i); queue.Enqueue(i);
            }
        }

        void PaintOverlay()
        {
            if (overlay == null)
                overlay = new Texture2D(N, N, TextureFormat.RGBA32, false) { filterMode = FilterMode.Point, wrapMode = TextureWrapMode.Clamp };
            if (!dirty) return;
            var pixels = new Color32[N * N];
            for (int i = 0; i < pixels.Length; i++)
            {
                if (!pending[i] && !marks[i].HasValue) continue;
                bool outline = i % N == 0 || i % N == N - 1 || i < N || i >= pixels.Length - N;
                if (!outline)
                    outline = pending[i] ? !pending[i-1] || !pending[i+1] || !pending[i-N] || !pending[i+N]
                              : marks[i] != marks[i-1] || marks[i] != marks[i+1] || marks[i] != marks[i-N] || marks[i] != marks[i+N];
                pixels[i] = pending[i] ? new Color32(255, 200, 72, outline ? (byte)225 : (byte)78)
                                       : new Color32(80, 234, 225, outline ? (byte)180 : (byte)54);
            }
            overlay.SetPixels32(pixels); overlay.Apply();
            dirty = false;
        }

        // 套索和矩形始终沿原图显示。只有旧标注和相似连选显示离散底格。
        public bool Draw(MapReference reference, MapWorkbench work, Action<MapSurface?> applyMarks)
        {
            editing = GUILayout.Toggle(editing, "局部标注原画", GUI.skin.button);
            Rect row = GUILayoutUtility.GetRect(50f, editing ? 264f : 106f, GUILayout.ExpandWidth(true));
            float ratio = reference.Preview.width / (float)reference.Preview.height;
            float width = Mathf.Min(row.width, row.height * ratio);
            var image = new Rect(row.center.x-width*.5f,row.center.y-width/ratio*.5f,width,width/ratio);
            GUI.DrawTexture(image, reference.Preview, ScaleMode.StretchToFill, false);
            PaintOverlay();
            GUI.DrawTexture(image, overlay, ScaleMode.StretchToFill, true);

            var contours=work.Data.referenceContours;
            var current=contours?.Find(c=>c.id==selectedId && c.sourceId==reference.SourceId);
            if (editing) Handle(image,reference,work,current);
            if (Event.current.type==EventType.Repaint)
            {
                if(contours!=null)
                    foreach(var c in contours)
                        if(c.sourceId==reference.SourceId)
                            DrawRing(image,c==current && draggedUv!=null?draggedUv:c.uv,
                                c==current?new Color(1f,.8f,.25f):new Color(.29f,.87f,.81f),editing && mode==3 && c==current);
                if(pendingUv!=null)DrawRing(image,pendingUv,new Color(1f,.84f,.28f),false);
                if(lasso.Count>1)
                    DrawRing(image,mode==1?Rectangle(lasso[0],lasso[1]):lasso.ToArray(),new Color(1f,.84f,.28f),false);
            }
            if (!editing) return false;

            int next = GUILayout.Toolbar(mode, Modes);
            if (next!=mode) { ClearSelection(); mode=next; }
            if (mode==3)
            {
                GUILayout.Label("点轮廓或选下方项目，再拖图上的黄色顶点。");
                if(contours!=null)
                {
                    int index=0;
                    foreach(var c in contours)
                    {
                        if(c.sourceId!=reference.SourceId)continue;
                        ++index;
                        if(GUILayout.Toggle(c==current,MapLayout.SurfaceName(c.surface)+"轮廓 "+index+"　·　"+c.uv.Length+" 点",GUI.skin.button)
                            && c!=current)SelectContour(c);
                    }
                }
                if(current!=null)
                {
                    int value=Array.IndexOf(MapLayout.PaintSurfaces,current.surface);
                    int picked=GUILayout.SelectionGrid(value,MapLayout.PaintNames,3);
                    if(picked!=value)work.SetReferenceContour(current.id,MapLayout.PaintSurfaces[picked],current.uv);
                    if(GUILayout.Button("删除这条轮廓")) {work.RemoveReferenceContour(current.id); selectedId=null;}
                }
                return true;
            }

            if(mode==2)
            {
                GUILayout.Label("点击邻近颜色。半径 "+radius+" 格　容差 "+tolerance.ToString("0.00"));
                GUILayout.BeginHorizontal();
                radius=Mathf.RoundToInt(GUILayout.HorizontalSlider(radius,1,16));
                tolerance=GUILayout.HorizontalSlider(tolerance,.025f,.4f);
                GUILayout.EndHorizontal();
            }
            else GUILayout.Label(mode==1?"拖出矩形，松开后选地表。":"沿边缘拖画，松开后选地表。");

            selectedSurface=GUILayout.SelectionGrid(selectedSurface,MapLayout.PaintNames,3);
            bool enabled=GUI.enabled;
            GUI.enabled=enabled && (mode==2?Count>0:pendingUv!=null);
            if(GUILayout.Button(mode==2?"标记 "+Count+" 格为"+MapLayout.PaintNames[selectedSurface]:"保存为"+MapLayout.PaintNames[selectedSurface]+"轮廓"))
            {
                if(mode==2)applyMarks(MapLayout.PaintSurfaces[selectedSurface]);
                else
                {
                    string id=work.AddReferenceContour(MapLayout.PaintSurfaces[selectedSurface],pendingUv);
                    if(id!=null){selectedId=id; ClearSelection();}
                }
            }
            if(mode==2 && GUILayout.Button("移除选内格标注"))applyMarks(null);
            if(GUILayout.Button("取消选择"))ClearSelection();
            GUI.enabled=enabled;
            return true;
        }

        void SelectContour(MapReferenceContour contour)
        {
            selectedId=contour.id;
            ClearSelection();
        }

        static Vector2 Uv(Rect image, Vector2 mouse) => new Vector2(
            Mathf.Clamp01((mouse.x-image.x)/image.width),Mathf.Clamp01(1-(mouse.y-image.y)/image.height));

        static Vector2 Screen(Rect image, Vector2 point) =>
            new Vector2(image.x+point.x*image.width,image.y+(1-point.y)*image.height);

        static void DrawRing(Rect image,Vector2[] uv,Color color,bool handles)
        {
            if(uv==null || uv.Length<2)return;
            Matrix4x4 matrix=GUI.matrix;
            Color previous=GUI.color; GUI.color=color;
            for(int i=0;i<uv.Length;i++)
            {
                Vector2 a=Screen(image,uv[i]),b=Screen(image,uv[(i+1)%uv.Length]);
                GUIUtility.RotateAroundPivot(Vector2.SignedAngle(Vector2.right,b-a),a);
                GUI.DrawTexture(new Rect(a.x,a.y,(b-a).magnitude,2),Texture2D.whiteTexture);
                GUI.matrix=matrix;
                if(handles)GUI.DrawTexture(new Rect(a.x-3,a.y-3,6,6),Texture2D.whiteTexture);
            }
            GUI.color=previous;
        }

        void Handle(Rect image,MapReference reference,MapWorkbench work,MapReferenceContour selected)
        {
            Event e=Event.current;
            int id=GUIUtility.GetControlID(158036,FocusType.Passive);
            EventType type=e.GetTypeForControl(id);
            Vector2 uv=Uv(image,e.mousePosition);
            if(type==EventType.MouseDown && e.button==0 && image.Contains(e.mousePosition))
            {
                ClearSelection();
                if(mode==2)SelectConnected(reference.Preview,uv,radius,tolerance);
                else if(mode==3)
                {
                    if(selected!=null)
                    {
                        // 命中半径以屏幕像素计，在宽图和竖图上操作手感相同。
                        float nearest=10f*10f;
                        for(int i=0;i<selected.uv.Length;i++)
                        {
                            float d=(e.mousePosition-Screen(image,selected.uv[i])).sqrMagnitude;
                            if(d<=nearest){nearest=d;draggedVertex=i;}
                        }
                        if(draggedVertex>=0)
                        {
                            draggedUv=(Vector2[])selected.uv.Clone();
                            control=id;GUIUtility.hotControl=id;
                        }
                    }
                    if(draggedVertex<0 && work.Data.referenceContours!=null)
                    {
                        var hit=work.Data.referenceContours.FindLast(c=>c.sourceId==reference.SourceId && c.Contains(uv));
                        if(hit!=null)SelectContour(hit);
                    }
                }
                else
                {
                    control=id;GUIUtility.hotControl=id;
                    lasso.Add(uv);
                }
                e.Use();
            }
            else if(type==EventType.MouseDrag && control==id)
            {
                if(mode==3)draggedUv[draggedVertex]=uv;
                else if(mode==1 && lasso.Count>1)lasso[1]=uv;
                else if((Screen(image,lasso[lasso.Count-1])-e.mousePosition).sqrMagnitude>=1f)lasso.Add(uv);
                e.Use();
            }
            else if(type==EventType.MouseUp && control==id)
            {
                if(mode==3)
                {
                    draggedUv[draggedVertex]=uv;
                    if(selected!=null && selected.uv[draggedVertex]!=uv)
                        work.SetReferenceContour(selected.id,selected.surface,draggedUv);
                    ClearSelection();
                }
                else
                {
                    if(mode==0 && lasso[lasso.Count-1]!=uv && lasso[0]!=uv)lasso.Add(uv);
                    Vector2[] ring=mode==1?Rectangle(lasso[0],uv):lasso.ToArray();
                    SelectPolygon(ring);
                }
                e.Use();
            }
        }

        static Vector2[] Rectangle(Vector2 a, Vector2 b) => new[] { a, new Vector2(b.x, a.y), b, new Vector2(a.x, b.y) };
    }
}
