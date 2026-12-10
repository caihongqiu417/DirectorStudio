using System;
using System.Collections.Generic;
using System.Globalization;
using UnityEngine;

namespace CinematicDirector
{
    [Serializable]
    public sealed class MapTreeHeight
    {
        public string prototype;
        public float minMeters, maxMeters;

        public MapTreeHeight(string prototype,float minMeters,float maxMeters)
        {
            this.prototype=prototype;this.minMeters=minMeters;this.maxMeters=maxMeters;
        }
    }

    public sealed partial class MapData
    {
        // 创作用的起始范围。旧档缺少 treeHeights 时继续使用原来的布景尺寸。
        public static MapData ForNewMap()=>new MapData {treeHeights=new List<MapTreeHeight>{
            new MapTreeHeight("CommonTree_2",3f,5f),new MapTreeHeight("CommonTree_4",4f,6f),
            new MapTreeHeight("Pine_3",5f,8f)}};

        internal MapTreeHeight TreeHeight(string id)=>treeHeights?.Find(item=>item.prototype==id);
    }

    internal sealed partial class MapScenery
    {
        readonly Dictionary<string,Vector2> treeRanges=new Dictionary<string,Vector2>();
        public GameObject[] TreeModels=>kit ? kit.trees : defaultsTrees;
        public string TreeId(int index)
        {
            var ids=kit ? kit.treeIds : null;
            return ids!=null && index<ids.Length && !string.IsNullOrWhiteSpace(ids[index])
                ? ids[index] : TreeModels[index].name;
        }

        public void RecordHeight(string id,float height)
        {
            treeRanges[id]=treeRanges.TryGetValue(id,out var range)
                ? new Vector2(Mathf.Min(range.x,height),Mathf.Max(range.y,height)) : new Vector2(height,height);
        }
        public bool TryHeight(string id,out Vector2 range)=>treeRanges.TryGetValue(id,out range);
    }

    internal sealed partial class MapStage
    {
        internal MapScenery Foliage=>scenery;
        internal void Redress(MapData data)=>Dress(data);

        void PlaceTree(MapData data,Vector3 p,float scale,float unit,float yaw,int variant,System.Random rng,Pieces pieces)
        {
            var models=scenery.TreeModels;
            if(models==null || models.Length==0)return;
            int index=variant%models.Length;
            if(!models[index])return;
            string id=scenery.TreeId(index);
            float worldScale=Mathf.Abs(stage.lossyScale.y);
            var range=data.TreeHeight(id);
            float localHeight=scale*unit*(scenery.Blockout ? 1.19f : 1.38f);
            if(range!=null)
            {
                // 原来的同一随机数给每株树选身高；改一种树不会打乱其它树的落点和姿态。
                float meters=Mathf.Lerp(range.minMeters,range.maxMeters,Mathf.InverseLerp(.74f,1.32f,scale));
                localHeight=meters/worldScale;
            }
            scenery.RecordHeight(id,localHeight*worldScale);
            if(scenery.Blockout)
            {
                // 白模最高一簇叶片在 1.19 倍造型单位处，和美术树使用同一地面到树顶高度。
                pieces.Tree(p,localHeight/1.19f,rng);
                scenery.AddTreeTrunk(p,localHeight);
            }
            else scenery.Plant(p,localHeight,yaw,variant,false);
        }
    }

    public sealed partial class MapWorkbench
    {
        // 宿主可借用本场演员的真实蒙皮身高作标尺；空场仍可对照 1 米刻度。
        public CastWorkbench ReferenceCast {private get;set;}
        int treeIndex,scaleActor;
        string treeEditId,minimumInput,maximumInput;
        MapData treeEditMap;
        MapTreeHeight treeEditRecord;

        /// <summary>按原型改本地图中树木的世界高度范围，单位为米。相同上下限可精确指定树高。</summary>
        public bool SetTreeHeight(string prototype,float minMeters,float maxMeters)
        {
            if(string.IsNullOrWhiteSpace(prototype) || !(minMeters>0f && maxMeters>=minMeters) || float.IsInfinity(maxMeters))return false;
            var current=Data.TreeHeight(prototype);
            if(current!=null && current.minMeters==minMeters && current.maxMeters==maxMeters)return true;
            Remember();
            Data.treeHeights??=new List<MapTreeHeight>();
            var replacement=new MapTreeHeight(prototype,minMeters,maxMeters);
            if(current==null)Data.treeHeights.Add(replacement);
            else Data.treeHeights[Data.treeHeights.IndexOf(current)]=replacement;
            stage.Redress(Data);Physics.SyncTransforms();walks.MapChanged();
            return true;
        }

        static string TreeLabel(string id)=>id switch {
            "CommonTree_2"=>"阔叶 A","CommonTree_4"=>"阔叶 B","Pine_3"=>"松树",_=>id };

        void DrawTreeHeights()
        {
            var plants=stage.Foliage;
            var models=plants.TreeModels;
            if(models==null || models.Length==0)return;
            treeIndex=Mathf.Clamp(treeIndex,0,models.Length-1);
            GUILayout.Label("树木比例");
            for(int i=0;i<models.Length;i++)
            {
                if(i%3==0)GUILayout.BeginHorizontal();
                if(models[i] && GUILayout.Toggle(treeIndex==i,TreeLabel(plants.TreeId(i)),GUI.skin.button))treeIndex=i;
                if(i%3==2 || i==models.Length-1)GUILayout.EndHorizontal();
            }
            if(!models[treeIndex])return;
            string id=plants.TreeId(treeIndex);
            var record=Data.TreeHeight(id);
            bool placed=plants.TryHeight(id,out var observed);
            if(treeEditMap!=Data || treeEditId!=id || treeEditRecord!=record)
            {
                treeEditMap=Data;treeEditId=id;treeEditRecord=record;
                minimumInput=(record!=null ? record.minMeters : placed ? observed.x : 3f).ToString("0.##",CultureInfo.InvariantCulture);
                maximumInput=(record!=null ? record.maxMeters : placed ? observed.y : 5f).ToString("0.##",CultureInfo.InvariantCulture);
            }
            GUILayout.BeginHorizontal();
            GUILayout.Label("树高 m",GUILayout.Width(62));
            minimumInput=GUILayout.TextField(minimumInput,GUILayout.MinWidth(42));
            GUILayout.Label("至",GUILayout.Width(22));
            maximumInput=GUILayout.TextField(maximumInput,GUILayout.MinWidth(42));
            if(GUILayout.Button("应用",GUILayout.Width(56)))
            {
                bool valid=float.TryParse(minimumInput,NumberStyles.Float,CultureInfo.InvariantCulture,out var low)
                    && float.TryParse(maximumInput,NumberStyles.Float,CultureInfo.InvariantCulture,out var high)
                    && SetTreeHeight(id,low,high);
                status=valid ? "已应用此树种高度。" : "树高需要大于零，上限须大于或等于下限。";
            }
            GUILayout.EndHorizontal();
            string treeSize=placed ? $"{observed.x:0.00}–{observed.y:0.00} m" : "场内尚无此树";
            var actors=ReferenceCast?.Performers;
            scaleActor=actors!=null && actors.Count>0 ? Mathf.Clamp(scaleActor,0,actors.Count-1) : 0;
            var actor=actors!=null && actors.Count>0 ? actors[scaleActor] : null;
            float actorHeight=actor!=null ? actor.FramingBounds.size.y : 1f;
            GUILayout.BeginHorizontal();
            GUILayout.Label("同尺对照 · "+treeSize);
            if(actors!=null && actors.Count>1 && GUILayout.Button("换演员",GUILayout.Width(68)))scaleActor=(scaleActor+1)%actors.Count;
            GUILayout.EndHorizontal();
            float top=placed ? observed.y : record?.maxMeters ?? 0f;
            Rect ruler=GUILayoutUtility.GetRect(50,12,GUILayout.ExpandWidth(true));
            float unit=ruler.width/Mathf.Max(top,actorHeight);
            if(top>0)Fill(new Rect(ruler.x,ruler.y,top*unit,5),new Color(.40f,.70f,.40f));
            Fill(new Rect(ruler.x,ruler.y+7,actorHeight*unit,5),new Color(.96f,.75f,.39f));
            GUILayout.Label(actor==null ? "金色刻度 1.00 m" : $"金色 · {actor.Label} {actorHeight:0.00} m");
        }
    }
}
