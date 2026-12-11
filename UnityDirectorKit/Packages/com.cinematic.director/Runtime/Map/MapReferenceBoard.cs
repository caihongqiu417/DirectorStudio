using System;
using System.Collections.Generic;
using UnityEngine;

namespace CinematicDirector
{
    [Serializable] public sealed class MapReferenceMark
    {
        public string name;
        public Vector2 uv, opposite;
        public bool hasBox;
    }

    [Serializable] public sealed class MapReferenceView
    {
        public string id,name,purpose,imageBase64,thumbnailBase64;
        public int width,height;
        // 参考图左下为原点。空框使用整张图的自动取色。
        public Rect keyColorRegion,fillColorRegion;
        public MapReferenceCamera camera;
        public SingleViewDrawing singleView;
        public string singleViewBlockId;
        public List<MapReferenceMark> marks=new List<MapReferenceMark>();
        public byte[] GetImageBytes()=>Convert.FromBase64String(imageBase64);
    }

    [Serializable] public sealed class MapReferenceBlock
    {
        public string id,name,frontId,sideId,markName,assetId;
        public Vector2 position;
        public Vector3 size;
        public float yaw;
        // 单幅透视图生成的体块从水平尺面起算。正、侧立面体块仍按舞台地面落脚。
        public string sourceViewId;
        public SingleViewDrawing singleViewDrawing;
    }

    public sealed partial class MapWorkbench
    {
        readonly Dictionary<string,Texture2D> referenceThumbs=new Dictionary<string,Texture2D>();
        string selectedViewId,largeViewId;
        Texture2D largeView;
        public MapReferenceView SelectedReferenceView => Data.referenceViews.Find(v=>v.id==selectedViewId);

        public bool SelectReferenceView(string id)
        {
            var view=Data.referenceViews.Find(v=>v.id==id);
            if(view==null)return false;
            selectedViewId=id;Data.activeReferenceId=id;viewTitle=view.name;markTool=0;pendingMark=false;
            return true;
        }

        // 返回工作台持有的可读原图。加载另一张大图或重开工程时释放，调用者不持有纹理。
        public Texture2D GetReferenceTexture(string id)
        {
            if(largeView && largeViewId==id)return largeView;
            var view=Data.referenceViews.Find(v=>v.id==id);
            if(view==null)return null;
            var image=Decode(view.GetImageBytes());
            DisposeLargeView();
            largeViewId=id;largeView=image;return image;
        }

        public Texture2D GetReferenceThumbnail(string id)
        {
            var view=Data.referenceViews.Find(v=>v.id==id);
            return view!=null?ReferenceThumb(view):null;
        }

        Texture2D ReferenceThumb(MapReferenceView view)
        {
            if(!referenceThumbs.TryGetValue(view.id,out var thumb))
            {
                thumb=Decode(Convert.FromBase64String(view.thumbnailBase64));
                referenceThumbs.Add(view.id,thumb);
            }
            return thumb;
        }

        static Texture2D Decode(byte[] bytes)
        {
            var image=new Texture2D(2,2,TextureFormat.RGBA32,false);
            if(ImageConversion.LoadImage(image,bytes,false))return image;
            UnityEngine.Object.Destroy(image);
            throw new ArgumentException("请选择可读取的 PNG 或 JPEG 图片。");
        }

        static MapReferenceView ReadView(byte[] bytes,string name,string purpose)
        {
            var image=Decode(bytes);
            try
            {
                float scale=Mathf.Min(1f,192f/Mathf.Max(image.width,image.height));
                int w=Mathf.Max(1,Mathf.RoundToInt(image.width*scale)),h=Mathf.Max(1,Mathf.RoundToInt(image.height*scale));
                var small=new Texture2D(w,h,TextureFormat.RGB24,false);
                try
                {
                    var colors=new Color32[w*h];
                    for(int y=0;y<h;y++)for(int x=0;x<w;x++)
                        colors[y*w+x]=image.GetPixelBilinear((x+.5f)/w,(y+.5f)/h);
                    small.SetPixels32(colors);small.Apply();
                    return new MapReferenceView{id=Guid.NewGuid().ToString("N"),name=name,purpose=purpose,
                        width=image.width,height=image.height,imageBase64=Convert.ToBase64String(bytes),
                        thumbnailBase64=Convert.ToBase64String(small.EncodeToJPG(83))};
                }
                finally{UnityEngine.Object.Destroy(small);}
            }
            finally{UnityEngine.Object.Destroy(image);}
        }

        public MapReferenceView AddReferenceView(byte[] bytes,string name,string purpose="透视")
        {
            var view=ReadView(bytes,name,purpose);
            RememberReferences();Data.referenceViews.Add(view);SelectReferenceView(view.id);
            return view;
        }

        // 新图可能来自不同机位和裁切；成功读取后才替换，并清除这张图的旧坐标。
        public bool ReplaceReferenceView(string id,byte[] bytes)
        {
            int i=Data.referenceViews.FindIndex(v=>v.id==id);
            if(i<0)return false;
            var old=Data.referenceViews[i];var next=ReadView(bytes,old.name,old.purpose);next.id=id;
            RememberReferences();Data.referenceViews[i]=next;ForgetImage(id);
            if(selectedViewId==id)SelectReferenceView(id);
            return true;
        }

        public bool RemoveReferenceView(string id)
        {
            int i=Data.referenceViews.FindIndex(v=>v.id==id);
            if(i<0)return false;
            RememberReferences();Data.referenceViews.RemoveAt(i);ForgetImage(id);
            if(selectedViewId==id)ResetViewSelection();
            return true;
        }

        public bool UpdateReferenceView(string id,string name,string purpose)
        {
            var view=Data.referenceViews.Find(v=>v.id==id);
            if(view==null || string.IsNullOrWhiteSpace(name))return false;
            RememberReferences();view.name=name.Trim();view.purpose=purpose;
            if(selectedViewId==id)viewTitle=view.name;
            return true;
        }

        public bool SetReferenceLightRegion(string viewId, bool keyLight, Rect region)
        {
            var view=Data.referenceViews.Find(v=>v.id==viewId);
            if (view==null || (region!=Rect.zero && (region.width<=0 || region.height<=0 ||
                region.xMin<0 || region.yMin<0 || region.xMax>1 || region.yMax>1))) return false;
            RememberReferences();
            if (keyLight) view.keyColorRegion=region;
            else view.fillColorRegion=region;
            return true;
        }

        public bool MarkReference(string id,string name,Vector2 uv,Vector2? opposite=null)
        {
            var view=Data.referenceViews.Find(v=>v.id==id);
            if(view==null || string.IsNullOrWhiteSpace(name) || !InsideUnit(uv) || (opposite.HasValue && !InsideUnit(opposite.Value)))return false;
            if(opposite.HasValue && (Mathf.Abs(uv.x-opposite.Value.x)*view.width<1f || Mathf.Abs(uv.y-opposite.Value.y)*view.height<1f))return false;
            RememberReferences();view.marks.RemoveAll(m=>m.name==name.Trim());
            view.marks.Add(new MapReferenceMark{name=name.Trim(),uv=uv,opposite=opposite??uv,hasBox=opposite.HasValue});
            return true;
        }

        static bool InsideUnit(Vector2 p)=>p.x>=0 && p.x<=1 && p.y>=0 && p.y<=1;

        void ResetViewSelection()
        {
            imageTool=0;perspectiveStatus=null;
            selectedViewId=null;markTool=0;pendingMark=false;placingBlock=null;sharedMarks=Array.Empty<string>();
            if(Data.referenceViews.Count>0)
            {
                if(!SelectReferenceView(Data.activeReferenceId))SelectReferenceView(Data.referenceViews[0].id);
            }
            else Data.activeReferenceId=null;
        }

        void DisposeLargeView()
        {if(largeView)UnityEngine.Object.Destroy(largeView);largeView=null;largeViewId=null;}

        void ForgetImage(string id)
        {
            if(largeViewId==id)DisposeLargeView();
            if(referenceThumbs.TryGetValue(id,out var thumb)){UnityEngine.Object.Destroy(thumb);referenceThumbs.Remove(id);}
        }

        void ResetReferenceTextures()
        {
            DisposeLargeView();
            foreach(var thumb in referenceThumbs.Values)UnityEngine.Object.Destroy(thumb);
            referenceThumbs.Clear();
        }

        List<MapReferenceView> SnapshotReferences()
        {
            // 原始图片字符串不可变，历史版本共用它；标签与标记集合按次保存。
            var state=new List<MapReferenceView>();
            foreach(var v in Data.referenceViews)
            {
                state.Add(new MapReferenceView{id=v.id,name=v.name,purpose=v.purpose,width=v.width,height=v.height,
                    imageBase64=v.imageBase64,thumbnailBase64=v.thumbnailBase64,camera=v.camera?.Copy(),marks=new List<MapReferenceMark>(v.marks),
                    keyColorRegion=v.keyColorRegion,fillColorRegion=v.fillColorRegion,singleView=v.singleView?.Copy(),singleViewBlockId=v.singleViewBlockId});
            }
            return state;
        }

        void RememberReferences()=>history.Push(new MapHistoryEntry(SnapshotReferences()));

        // 生成体块同时改变源图正在编辑的对象，一次撤销恢复两者；原画字节仍在快照间复用。
        void RememberBlockAndView()=>history.Push(new MapHistoryEntry(SnapshotReferences(),JsonUtility.ToJson(Data.TerrainHistory()),Data.contourOriginals));
    }
}
