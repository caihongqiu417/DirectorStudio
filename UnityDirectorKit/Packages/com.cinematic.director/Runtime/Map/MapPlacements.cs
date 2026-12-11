using System;
using System.Collections.Generic;
using System.Linq;
using UnityEngine;
using Object=UnityEngine.Object;

namespace CinematicDirector
{
    /// <summary>position 为地图本地 XZ 米。沿线位置从路线起点到终点取 0..1，正偏移在行进方向右侧。</summary>
    [Serializable] public sealed class MapPlacement
    {
        public string id,assetId,laneId;
        public Vector2 position;
        public MapReferenceAnchor imageAnchor;
        public float along,sideOffset,yaw,worldYaw;
    }

    internal sealed class PlacementInstances : IDisposable
    {
        readonly MapStage ground;
        readonly Transform root;
        readonly Dictionary<string,GameObject> live=new Dictionary<string,GameObject>();
        readonly Dictionary<string,string> liveAssets=new Dictionary<string,string>();
        readonly Dictionary<string,GameObject> prefabs=new Dictionary<string,GameObject>();
        readonly Dictionary<string,string> titles=new Dictionary<string,string>
        {{"crate","木箱"},{"stone","岩石"},{"sign","路标"}};
        readonly Dictionary<string,Material> materials=new Dictionary<string,Material>();
        public IEnumerable<string> PrefabKeys => prefabs.Keys;
        public bool TryPrefab(string key,out GameObject prefab) => prefabs.TryGetValue(key,out prefab) && prefab;
        public List<string> Keys => new List<string>(titles.Keys);
        public string Title(string key)=>titles.TryGetValue(key,out var label)?label:key;
        public bool Known(string key)=>titles.ContainsKey(key);
        public PlacementInstances(Transform stage,MapStage ground)
        {
            this.ground=ground;root=new GameObject("地图摆件").transform;root.SetParent(stage,false);
            LoadModule("castle-roof", "尖顶石楼", "tower-square-top-roof-high-windows");
            LoadModule("castle-stairs", "石阶", "stairs-stone");
        }
        void LoadModule(string id,string label,string filename)
        {
            var prefab=Resources.Load<GameObject>("DirectorBlockArt/"+filename);
            if(prefab){titles.Add(id,label);prefabs.Add(id,prefab);}
        }
        public void Register(string key,string title,GameObject prefab,MapData data)
        {
            if(string.IsNullOrWhiteSpace(key)||!prefab)throw new ArgumentException("需给出稳定的素材 ID 和预制件。");
            titles[key]=title;prefabs[key]=prefab;
            foreach(var p in data.placements) if(p.assetId==key) Remove(p.id);
            Sync(data);
        }

        public static MapLane Lane(MapData data,string id) =>
            string.IsNullOrEmpty(id)||!data.HasTopology ? null : data.topology.lanes.Find(l=>l.id==id);
        public static Vector2 Right(Vector2 tangent)=>new Vector2(tangent.y,-tangent.x);
        public static float Heading(Vector2 tangent)=>Mathf.Atan2(tangent.x,tangent.y)*Mathf.Rad2Deg;

        // 从指针落点投影到最近的折线段；偏移取右法向上的有符号距离。
        public static void Project(MapLane lane,Vector2 p,out float along,out float side)
        {
            float nearest=float.PositiveInfinity,total=0,best=0;
            along=0;side=0;
            for(int i=1;i<lane.points.Length;i++)
            {
                Vector2 a=lane.points[i-1],delta=lane.points[i]-a;
                float length=delta.magnitude;if(length<.0001f)continue;
                Vector2 tangent=delta/length;
                float travelled=Mathf.Clamp(Vector2.Dot(p-a,tangent),0,length);
                Vector2 separation=p-(a+tangent*travelled);
                if(separation.sqrMagnitude<nearest)
                {
                    nearest=separation.sqrMagnitude;best=total+travelled;
                    side=Vector2.Dot(separation,Right(tangent));
                }
                total+=length;
            }
            if(total>0) along=best/total;
        }

        public Pose Resolve(MapData data,MapPlacement p)
        {
            var lane=Lane(data,p.laneId);
            if(lane!=null)
            {
                Vector2 center=MapTopology.Sample(lane,p.along,out var tangent);
                p.position=center+Right(tangent)*p.sideOffset;
                p.worldYaw=Heading(tangent)+p.yaw;
            }
            else if(string.IsNullOrEmpty(p.laneId))
            {
                if(p.imageAnchor.TryPosition(data,out var xz)) p.position=xz;
                p.worldYaw=p.yaw;
            }
            // 道路被删除时保留上次已解析的平面坐标和朝向；重新绑定由玩家决定。
            return new Pose(ground.World(p.position),root.rotation*Quaternion.Euler(0,p.worldYaw,0));
        }

        public void Sync(MapData data)
        {
            var ids=new HashSet<string>();
            foreach(var p in data.placements){ids.Add(p.id);Update(data,p);}
            foreach(string id in live.Keys.ToArray()) if(!ids.Contains(id)) Remove(id);
            Physics.SyncTransforms();
        }
        public void Update(MapData data,MapPlacement p)
        {
            var pose=Resolve(data,p);
            if(liveAssets.TryGetValue(p.id,out string oldAsset) && oldAsset!=p.assetId)Remove(p.id);
            if(!live.TryGetValue(p.id,out var instance))
            {
                if(!Known(p.assetId)) return;
                if(prefabs.TryGetValue(p.assetId,out var prefab))
                {
                    instance=Object.Instantiate(prefab,root,false);
                    if(instance.GetComponentsInChildren<Collider>(true).Length==0) FitCollider(instance);
                }
                else instance=MakeBuiltin(p.assetId);
                instance.name=Title(p.assetId)+" · "+p.id.Substring(0,Mathf.Min(6,p.id.Length));
                instance.SetActive(true);live[p.id]=instance;liveAssets[p.id]=p.assetId;
            }
            instance.transform.SetPositionAndRotation(pose.position,pose.rotation);
        }
        static void FitCollider(GameObject instance)
        {
            var renderers=instance.GetComponentsInChildren<Renderer>(true);
            if(renderers.Length==0) return;
            var box=new Bounds();bool first=true;
            foreach(var r in renderers)
            {
                Bounds b=r.localBounds;
                for(int i=0;i<8;i++)
                {
                    var corner=new Vector3((i&1)==0?b.min.x:b.max.x,(i&2)==0?b.min.y:b.max.y,(i&4)==0?b.min.z:b.max.z);
                    var p=instance.transform.InverseTransformPoint(r.transform.TransformPoint(corner));
                    if(first){box=new Bounds(p,Vector3.zero);first=false;}else box.Encapsulate(p);
                }
            }
            var c=instance.AddComponent<BoxCollider>();c.center=box.center;c.size=box.size;
        }
        public void Remove(string id)
        {
            if(!live.TryGetValue(id,out var go)) return;
            go.SetActive(false);live.Remove(id);liveAssets.Remove(id);Object.Destroy(go);
        }
        public string Pick(Ray ray,float maxDistance)
            => Pick(ray,maxDistance,out _);

        public string Pick(Ray ray,float maxDistance,out RaycastHit nearest)
        {
            string result=null;nearest=default;
            foreach(var item in live)
                foreach(var c in item.Value.GetComponentsInChildren<Collider>())
                    if(c.enabled && c.Raycast(ray,out var hit,maxDistance))
                    {maxDistance=hit.distance;result=item.Key;nearest=hit;}
            return result;
        }
        Material Mat(string name,Color color)
        {
            if(materials.TryGetValue(name,out var mat))return mat;
            mat=new Material(Shader.Find("Standard")){name=name,color=color};
            mat.SetFloat("_Glossiness",.27f); materials.Add(name,mat);return mat;
        }
        GameObject MakeBuiltin(string key)
        {
            var go=new GameObject(Title(key));go.transform.SetParent(root,false);
            var wood=Mat("榆木",new Color(.47f,.30f,.16f));var metal=Mat("锻铁",new Color(.18f,.21f,.22f));
            void Part(PrimitiveType type,Vector3 center,Vector3 scale,Material mat,float roll=0)
            {
                var child=GameObject.CreatePrimitive(type);child.transform.SetParent(go.transform,false);
                child.transform.localPosition=center;child.transform.localScale=scale;
                child.transform.localRotation=Quaternion.Euler(0,0,roll);
                var col=child.GetComponent<Collider>();col.enabled=false;Object.Destroy(col);
                child.GetComponent<Renderer>().sharedMaterial=mat;
            }
            var obstacle=go.AddComponent<BoxCollider>();
            if(key=="crate")
            {
                obstacle.center=new Vector3(0,.45f,0);obstacle.size=new Vector3(1,.9f,.9f);
                for(int i=0;i<5;i++)
                    Part(PrimitiveType.Cube,new Vector3((i-2)*.2f,.45f,0),new Vector3(.195f,.9f,.90f),wood);
                foreach(float x in new[]{-.36f,.36f})
                    Part(PrimitiveType.Cube,new Vector3(x,.45f,0),new Vector3(.065f,.92f,.92f),metal);
            }
            else if(key=="stone")
            {
                obstacle.center=new Vector3(0,.34f,0);obstacle.size=new Vector3(.99f,.64f,.72f);
                var rock=Mat("河床石",new Color(.38f,.40f,.36f));
                Part(PrimitiveType.Sphere,new Vector3(-.12f,.28f,0),new Vector3(.94f,.66f,.76f),rock,18);
                Part(PrimitiveType.Sphere,new Vector3(.30f,.19f,.10f),new Vector3(.53f,.42f,.52f),rock,-11);
            }
            else
            {
                obstacle.center=new Vector3(0,.8f,0);obstacle.size=new Vector3(.18f,1.6f,.17f);
                Part(PrimitiveType.Cube,new Vector3(0,.8f,0),obstacle.size,wood);
                Part(PrimitiveType.Cube,new Vector3(.13f,1.37f,0),new Vector3(.84f,.23f,.13f),Mat("路标铜色",new Color(.70f,.53f,.28f)),6);
                var board=go.AddComponent<BoxCollider>();board.center=new Vector3(.13f,1.37f,0);board.size=new Vector3(.84f,.23f,.13f);
            }
            return go;
        }
        public void Dispose()
        {
            if (root)
            {
                root.gameObject.SetActive(false);
                Object.Destroy(root.gameObject);
            }
            foreach(var m in materials.Values)Object.Destroy(m);
        }
    }

    public sealed partial class MapWorkbench
    {
        readonly PlacementInstances objects;
        readonly struct MapHistoryEntry
        {
            public readonly string json;
            public readonly bool placements;
            public readonly List<MapReferenceView> views;
            public readonly List<MapContourOriginal> originals;
            public MapHistoryEntry(string state,bool partial,List<MapContourOriginal> topImages=null)
            {json=state;placements=partial;views=null;originals=topImages;}
            public MapHistoryEntry(List<MapReferenceView> state,string terrain=null,List<MapContourOriginal> topImages=null)
            {views=state;json=terrain;placements=false;originals=topImages;}
        }
        [Serializable] sealed class PlacementSnapshot {public List<MapPlacement> items;}
        string selectedObject,activeAsset="crate",activeLane;
        int placementTool,placementBinding;
        float editAlong=.5f,editSide,editYaw;
        readonly string[] placementTools={"选择","点地放置","挪到此处"};
        readonly string[] placementBindings={"固定地面","跟随路线","跟随原图"};
        public void RegisterPlacementPrefab(string key,string label,GameObject prefab)
        {
            objects.Register(key,label,prefab,Data);SyncReferenceBlocks();walks.MapChanged();
        }
        void RememberPlacements()=>history.Push(new MapHistoryEntry(JsonUtility.ToJson(new PlacementSnapshot{items=Data.placements}),true));
        void ResetPlacementTools(){selectedObject=null;placementTool=Data.placements.Count==0?1:0;activeLane=null;placementBinding=0;}
        void UndoPlacements(string json)
        {
            Data.placements=JsonUtility.FromJson<PlacementSnapshot>(json).items;objects.Sync(Data);
            walks.MapChanged();SelectPlacement(Data.placements.Find(p=>p.id==selectedObject));status="已撤销摆件修改。";
        }
        public bool UndoMapEdit(){if(history.Count==0)return false;Undo();return true;}
        public MapPlacement PlaceObject(string assetId,Vector2 position,float yaw=0) =>
            AddPlacement(assetId,position,null,0,0,yaw);
        public MapPlacement PlaceOnRoute(string assetId,string laneId,float along,float sideOffset=0,float yaw=0)
        {
            if(PlacementInstances.Lane(Data,laneId)==null) throw new ArgumentException("道路不存在。",nameof(laneId));
            return AddPlacement(assetId,default,laneId,along,sideOffset,yaw);
        }
        MapPlacement AddPlacement(string assetId,Vector2 pos,string lane,float along,float side,float yaw,
                                  MapReferenceAnchor anchor=default)
        {
            if(!objects.Known(assetId))throw new ArgumentException("未注册摆件素材："+assetId);
            RememberPlacements();
            var p=new MapPlacement{id=Guid.NewGuid().ToString("N"),assetId=assetId,position=pos,laneId=lane,
                along=Mathf.Clamp01(along),sideOffset=side,yaw=yaw,worldYaw=yaw,imageAnchor=anchor};
            Data.placements.Add(p);CommitPlacement(p);return p;
        }
        MapPlacement FindPlacement(string id)=>Data.placements.Find(p=>p.id==id);
        internal bool PickContactPlacement(string id,Ray ray,out RaycastHit hit)
        {
            float limit=TryPick(ray,out var groundHit) ? groundHit.distance : float.PositiveInfinity;
            return objects.Pick(ray,limit,out hit)==id && hit.collider;
        }
        public bool LocatePlacement(string id,out Pose world)
        {
            var p=FindPlacement(id);
            if(p==null){world=default;return false;}
            world=objects.Resolve(Data,p);return true;
        }
        public bool MovePlacement(string id,Vector2 position)
        {
            var p=FindPlacement(id);if(p==null)return false;
            var anchor=p.imageAnchor;
            if(anchor.IsBound && !MapReferenceAnchor.TryCreate(Data,anchor.sourceId,position,out anchor)) return false;
            RememberPlacements();
            p.imageAnchor=anchor;
            var lane=PlacementInstances.Lane(Data,p.laneId);
            if(lane==null)
            {
                p.laneId="";p.yaw=p.worldYaw;p.position=position;
            }
            else PlacementInstances.Project(lane,position,out p.along,out p.sideOffset);
            CommitPlacement(p);return true;
        }

        /// <summary>绑定到指定原图的当前位置。原来跟路线的摆件保留当前朝向，转为跟随图幅。</summary>
        public bool BindPlacementToReference(string placementId,string sourceId)
        {
            var p=FindPlacement(placementId);
            if(p==null)return false;
            objects.Resolve(Data,p);
            if(!MapReferenceAnchor.TryCreate(Data,sourceId,p.position,out var anchor)) return false;

            RememberPlacements();
            p.imageAnchor=anchor;
            p.laneId="";
            p.yaw=p.worldYaw;
            CommitPlacement(p);
            return true;
        }

        /// <summary>在此刻的米制位置解绑。再次调整原图标尺时摆件留在此处。</summary>
        public bool UnbindPlacementReference(string placementId)
        {
            var p=FindPlacement(placementId);
            if(p==null || !p.imageAnchor.IsBound) return false;
            objects.Resolve(Data,p);
            RememberPlacements();
            p.imageAnchor=default;
            CommitPlacement(p);
            return true;
        }

        public MapPlacement CopyPlacement(string id)
        {
            var p=FindPlacement(id);if(p==null)return null;
            if(!objects.Known(p.assetId)){status="需先注册这件素材，才能复制。";return null;}
            if(PlacementInstances.Lane(Data,p.laneId)!=null)
                return PlaceOnRoute(p.assetId,p.laneId,p.along,p.sideOffset+1f,p.yaw);
            objects.Resolve(Data,p);
            Vector2 pos=p.position+Vector2.right;
            if(p.imageAnchor.IsBound)
            {
                if(!MapReferenceAnchor.TryCreate(Data,p.imageAnchor.sourceId,pos,out var anchor)) return null;
                return AddPlacement(p.assetId,pos,null,0,0,p.worldYaw,anchor);
            }
            return PlaceObject(p.assetId,pos,p.worldYaw);
        }
        public bool RemovePlacement(string id)
        {
            var p=FindPlacement(id);if(p==null)return false;
            RememberPlacements();Data.placements.Remove(p);objects.Remove(id);
            Physics.SyncTransforms();walks.MapChanged();SelectPlacement(null);status="已移除摆件。";return true;
        }
        void CommitPlacement(MapPlacement p)
        {
            objects.Update(Data,p);Physics.SyncTransforms();walks.MapChanged();SelectPlacement(p);
            status="已更新 "+objects.Title(p.assetId)+"。";
        }
        void SelectPlacement(MapPlacement p)
        {
            selectedObject=p?.id;if(p==null)return;
            placementBinding=p.imageAnchor.IsBound?2:(string.IsNullOrEmpty(p.laneId)?0:1);
            activeLane=p.laneId;editAlong=p.along;editSide=p.sideOffset;editYaw=p.yaw;
        }
        void DrawPlacements()
        {
            var keys=objects.Keys;
            // 选素材后下一次点地面就是放置；再点同款也能继续放一个。
            int type=GUILayout.SelectionGrid(-1,keys.Select(objects.Title).ToArray(),3);
            if(type>=0){activeAsset=keys[type];placementTool=1;}
            placementTool=GUILayout.Toolbar(placementTool,placementTools);
            if(placementTool==1)GUILayout.Label("在场景或俯视图点击摆放 "+objects.Title(activeAsset)+"。");
            if(placementTool==2)GUILayout.Label("选中摆件后点击目的地。");
            var selectedProp=FindPlacement(selectedObject);
            int binding=GUILayout.Toolbar(placementBinding,placementBindings);
            if(binding!=placementBinding)
            {
                placementBinding=binding;
                if(selectedProp!=null && placementTool!=1)
                    editYaw=binding==1?0:selectedProp.worldYaw;
            }
            MapLane lane=null;
            if(placementBinding==1)
            {
                if(Data.HasTopology)
                {
                    int index=Mathf.Max(0,Data.topology.lanes.FindIndex(l=>l.id==activeLane));
                    int k=GUILayout.SelectionGrid(index,Data.topology.lanes.Select(l=>l.name).ToArray(),3);
                    lane=Data.topology.lanes[k];
                    if(activeLane!=lane.id && selectedProp!=null)
                        PlacementInstances.Project(lane,selectedProp.position,out editAlong,out editSide);
                    activeLane=lane.id;
                    if(GUILayout.Button("在这条路的中点放置 "+objects.Title(activeAsset)))
                    {
                        PlaceOnRoute(activeAsset,lane.id,.5f);
                        placementTool=0;selectedProp=FindPlacement(selectedObject);
                    }
                }
                  else GUILayout.Label("先到「画路线」点出一条路。");
            }
            PlacementBoard();
            if(Data.placements.Count>0)
            {
                string[] labels=Data.placements.Select((p,i)=>(i+1)+" "+objects.Title(p.assetId)).ToArray();
                int before=Data.placements.FindIndex(p=>p.id==selectedObject);
                int chosen=GUILayout.SelectionGrid(before,labels,3);
                if(chosen>=0 && chosen!=before) {SelectPlacement(Data.placements[chosen]);placementTool=0;}
            }
            if(selectedProp==null)return;
            GUILayout.Label("选中 "+objects.Title(selectedProp.assetId)+"　XZ "+selectedProp.position.ToString("F1")+" m");
            if(selectedProp.imageAnchor.IsBound)
            {
                GUILayout.Label("此摆件跟随 "+selectedProp.imageAnchor.SourceName(Data));
                if(GUILayout.Button("解绑，保留舞台位置")) UnbindPlacementReference(selectedProp.id);
                if(placementBinding==2 && !string.IsNullOrEmpty(Data.referenceImageHash) &&
                    selectedProp.imageAnchor.sourceId!=Data.referenceImageHash && GUILayout.Button("改绑当前原图"))
                    BindPlacementToReference(selectedProp.id,Data.referenceImageHash);
            }
            else if(placementBinding==2)
                GUILayout.Label(string.IsNullOrEmpty(Data.referenceImageHash)?"先生成概念图地形，再绑定摆件。":"应用位置后，此摆件随原图标尺移动。");
            if(placementBinding==1 && lane!=null)
            {
                GUILayout.Label("沿路线 "+(editAlong*100).ToString("0")+"%　右偏 "+editSide.ToString("0.0")+" m");
                editAlong=GUILayout.HorizontalSlider(editAlong,0,1);
                editSide=GUILayout.HorizontalSlider(editSide,-WidthMeters/4,WidthMeters/4);
            }
            GUILayout.Label((placementBinding==1?"相对路向 ":"朝向 ")+editYaw.ToString("0")+"°");
            editYaw=GUILayout.HorizontalSlider(Mathf.DeltaAngle(0,editYaw),-180,180);
            GUILayout.BeginHorizontal();
            if(GUILayout.Button("应用位置"))
            {
                var anchor=selectedProp.imageAnchor;
                bool ready=placementBinding==1 ? lane!=null : placementBinding!=2 || anchor.IsBound ||
                    MapReferenceAnchor.TryCreate(Data,Data.referenceImageHash,selectedProp.position,out anchor);
                if(ready)
                {
                    RememberPlacements();
                    selectedProp.laneId=placementBinding==1?lane.id:"";
                    selectedProp.imageAnchor=placementBinding==2?anchor:default;
                    selectedProp.along=editAlong;selectedProp.sideOffset=editSide;selectedProp.yaw=editYaw;
                    CommitPlacement(selectedProp);
                }
            }
            if(GUILayout.Button("复制")) CopyPlacement(selectedProp.id);
            if(GUILayout.Button("移除")) RemovePlacement(selectedProp.id);
            GUILayout.EndHorizontal();
        }

        void PlacementBoard()
        {
            Rect row=GUILayoutUtility.GetRect(80,130,GUILayout.ExpandWidth(true));
            float sz=Mathf.Min(row.width,row.height);Rect rect=new Rect(row.center.x-sz/2,row.y,sz,sz);
            GUI.DrawTexture(rect,board,ScaleMode.StretchToFill,false);
            Vector2 Gui(Vector2 p)=>new Vector2(rect.x+(p.x/WidthMeters+.5f)*sz,rect.y+(.5f-p.y/WidthMeters)*sz);
            if(Data.HasTopology)
                foreach(var lane in Data.topology.lanes) Stroke(lane.points,Gui,new Color(.86f,.73f,.50f),false);
            foreach(var p in Data.placements)
            {
                Vector2 s=Gui(p.position);Fill(new Rect(s.x-3,s.y-3,6,6),p.id==selectedObject?Accent:Color.white);
            }
            var e=Event.current;
            if(e.type!=EventType.MouseDown||e.button!=0||!rect.Contains(e.mousePosition))return;
            var point=new Vector2(((e.mousePosition.x-rect.x)/sz-.5f)*WidthMeters,(.5f-(e.mousePosition.y-rect.y)/sz)*WidthMeters);
            string found=null;float nearest=8;
            foreach(var p in Data.placements){float d=Vector2.Distance(e.mousePosition,Gui(p.position));if(d<nearest){found=p.id;nearest=d;}}
            PlacementClick(point,found);e.Use();
        }
        void PlacementViewport(Rect rect,Camera cam)
        {
            var selectedProp=FindPlacement(selectedObject);
            if(selectedProp!=null && Event.current.type==EventType.Repaint)
            {
                Vector3 screen=cam.WorldToViewportPoint(stage.World(selectedProp.position)+Vector3.up*.75f);
                if(screen.z>0&&screen.x>=0&&screen.x<=1&&screen.y>=0&&screen.y<=1)
                {
                    float x=rect.x+screen.x*rect.width,y=rect.y+(1-screen.y)*rect.height;
                    Fill(new Rect(x-7,y-1,14,2),Accent);Fill(new Rect(x-1,y-7,2,14),Accent);
                }
            }
            var e=Event.current;
            if(e.type!=EventType.MouseDown||e.button!=0||!rect.Contains(e.mousePosition))return;
            var ray=cam.ViewportPointToRay(new Vector3((e.mousePosition.x-rect.x)/rect.width,1-(e.mousePosition.y-rect.y)/rect.height,0));
            bool onGround=stage.Hit(ray,out var pos);
            float maxDistance=onGround?Vector3.Distance(ray.origin,stage.World(pos))+.03f:float.PositiveInfinity;
            var id=objects.Pick(ray,maxDistance);
            if(placementTool==0 || onGround){PlacementClick(pos,id);e.Use();}
        }
        void PlacementClick(Vector2 pos,string picked)
        {
            if(placementTool==0){SelectPlacement(FindPlacement(picked));return;}
            if(placementTool==2)
            {
                if(selectedObject!=null)MovePlacement(selectedObject,pos);else if(picked!=null)SelectPlacement(FindPlacement(picked));
                else status="先点选一个摆件。";
                return;
            }
            if(placementBinding==0) PlaceObject(activeAsset,pos);
            else if(placementBinding==2)
            {
                if(!MapReferenceAnchor.TryCreate(Data,Data.referenceImageHash,pos,out var anchor))
                {status="先生成概念图地形，再绑定摆件。";return;}
                AddPlacement(activeAsset,pos,null,0,0,0,anchor);
            }
            else
            {
                var lane=PlacementInstances.Lane(Data,activeLane);
                if(lane==null){status="先创建并选择路线。";return;}
                PlacementInstances.Project(lane,pos,out float along,out float side);
                PlaceOnRoute(activeAsset,lane.id,along,side);
            }
            placementTool=0;
        }
    }
}
