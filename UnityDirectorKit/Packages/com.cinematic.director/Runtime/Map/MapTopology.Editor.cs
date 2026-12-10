using System;
using System.Collections.Generic;
using UnityEngine;

namespace CinematicDirector
{
    public sealed partial class MapWorkbench
    {
        enum RouteTool { Select, Create, Redraw, Bend }
        RouteTool routeTool;
        int routeLane, routeHot, routeDrag=-1;
        Vector2? firstPoint, dragging;
        string routeTitle;
        float routeWidth, densityInput;

        MapLane SelectedRoute => Data.HasTopology ? Data.topology.lanes[routeLane] : null;

        void ResetRoutes()
        {
            CancelDrawing();
            densityInput=MapLayout.ForestDensity(Data);
            SelectRoute(0);
        }

        void SelectRoute(int index)
        {
            routeLane=Data.HasTopology?Mathf.Clamp(index,0,Data.topology.lanes.Count-1):0;
            routeTitle=SelectedRoute?.name ?? "";
            routeWidth=SelectedRoute?.width ?? 1.4f;
        }

        void CancelDrawing()
        {
            if(routeHot!=0 && GUIUtility.hotControl==routeHot) GUIUtility.hotControl=0;
            routeTool=RouteTool.Select;firstPoint=null;dragging=null;routeHot=0;routeDrag=-1;
        }

        public MapLane AddRoute(string name,Vector2[] points,float width=1.4f)
        {
            if(!MapTopology.Usable(points) || width<=0)return null;
            Remember();
            Data.topology??=new MapTopology();
            var lane=Data.topology.AddRoute(Data,name,points,width);
            SelectRoute(Data.topology.lanes.Count-1);
            Refresh();
            return lane;
        }

        public bool RedrawRoute(string id,Vector2[] points)
        {
            if(!MapTopology.Usable(points) || !Data.HasTopology || !Data.topology.lanes.Exists(l=>l.id==id))return false;
            Remember();
            Data.topology.RedrawRoute(Data,id,points);
            Refresh();return true;
        }

        public bool RemoveRoute(string id)
        {
            if(!Data.HasTopology || !Data.topology.lanes.Exists(l=>l.id==id))return false;
            Remember();
            foreach(var p in Data.placements)
                if(p.laneId==id){p.laneId="";p.yaw=p.worldYaw;}
            Data.topology.lanes.RemoveAll(l=>l.id==id);
            Data.topology.crossings?.RemoveAll(c=>c.laneId==id);
            if(!Data.HasTopology && !Data.topology.HasLegacyLandmarks)Data.topology=null;
            CancelDrawing();SelectRoute(routeLane);
            Refresh();return true;
        }

        void DrawRoutes()
        {
            GUILayout.BeginHorizontal();
            if(GUILayout.Button("新建路线")){CancelDrawing();routeTool=RouteTool.Create;}
            if(routeTool!=RouteTool.Select && GUILayout.Button("取消"))CancelDrawing();
            GUILayout.EndHorizontal();
            if(routeTool==RouteTool.Create || routeTool==RouteTool.Redraw)
                GUILayout.Label(firstPoint.HasValue?"点终点，铺设这条路。":"在俯视图或场景中点起点。");
            else if(routeTool==RouteTool.Bend)GUILayout.Label("点希望路线经过的位置。");
            else if(!Data.HasTopology)GUILayout.Label("点「新建路线」，在图上点起点和终点。");

            Rect row=GUILayoutUtility.GetRect(50,178,GUILayout.ExpandWidth(true));
            float edge=Mathf.Min(row.width,row.height);
            Rect image=new Rect(row.center.x-edge*.5f,row.y,edge,edge);
            GUI.DrawTexture(image,reference.Preview!=null?(Texture)reference.Preview:board,ScaleMode.StretchToFill,false);
            Vector2 Project(Vector2 p)=>new Vector2(image.x+(p.x/WidthMeters+.5f)*edge,image.y+(.5f-p.y/WidthMeters)*edge);
            Vector2? Unproject(Vector2 p)=>new Vector2((Mathf.Clamp01((p.x-image.x)/edge)-.5f)*WidthMeters,
                (.5f-Mathf.Clamp01((p.y-image.y)/edge))*WidthMeters);
            DrawRouteLines(Project);
            HandleRoute(image,Project,Unproject,1);

            if(Data.HasTopology)
            {
                var lanes=Data.topology.lanes;
                string[] names=lanes.ConvertAll(l=>l.name).ToArray();
                int selectedIndex=GUILayout.SelectionGrid(routeLane,names,Mathf.Min(3,names.Length));
                if(selectedIndex!=routeLane){CancelDrawing();SelectRoute(selectedIndex);}
                var lane=SelectedRoute;
                GUILayout.BeginHorizontal();
                routeTitle=GUILayout.TextField(routeTitle);
                if(GUILayout.Button("命名",GUILayout.Width(56)) && !string.IsNullOrWhiteSpace(routeTitle) && routeTitle!=lane.name)
                {Remember();lane.name=routeTitle.Trim();walks.MapChanged();}
                GUILayout.EndHorizontal();
                GUILayout.BeginHorizontal();
                GUILayout.Label($"路宽 {routeWidth:0.0} m");
                routeWidth=GUILayout.HorizontalSlider(routeWidth,.6f,Mathf.Max(4f,WidthMeters*.12f));
                if(GUILayout.Button("应用",GUILayout.Width(56)) && !Mathf.Approximately(routeWidth,lane.width))
                {Remember();lane.width=routeWidth;Data.topology.IdentifyCrossings(Data,lane.id);Refresh();}
                GUILayout.EndHorizontal();
                GUILayout.Label($"长度 {lane.length:0.0} m · 拖动方点改线");
                GUILayout.BeginHorizontal();
                if(GUILayout.Button("加转折点")){CancelDrawing();routeTool=RouteTool.Bend;}
                if(GUILayout.Button("重画路线")){CancelDrawing();routeTool=RouteTool.Redraw;}
                if(GUILayout.Button("移除路线")){RemoveRoute(lane.id);GUILayout.EndHorizontal();return;}
                GUILayout.EndHorizontal();
                if(Data.topology.crossings!=null)
                    foreach(var bridge in Data.topology.crossings)
                    {
                        if(bridge.laneId!=lane.id)continue;
                        bool enabled=GUILayout.Toggle(bridge.enabled,$"桥面 {bridge.from*100:0}–{bridge.to*100:0}%");
                        if(enabled!=bridge.enabled){Remember();bridge.enabled=enabled;Refresh();}
                    }
                if(GUILayout.Button("按当前水面更新桥段"))
                {Remember();Data.topology.IdentifyCrossings(Data,lane.id);Refresh();}
            }
            GUILayout.BeginHorizontal();
            GUILayout.Label("林木密度");
            densityInput=GUILayout.HorizontalSlider(densityInput,0,1);
            if(GUILayout.Button("应用",GUILayout.Width(56)) && !Mathf.Approximately(densityInput,MapLayout.ForestDensity(Data)))
            {Remember();Data.hasForestDensity=true;Data.forestDensity=densityInput;Refresh();}
            GUILayout.EndHorizontal();
        }

        void DrawRouteViewport(Rect rect, Camera cam)
        {
            Vector2 Project(Vector2 p)
            {
                Vector3 v=cam.WorldToViewportPoint(stage.World(p)+Vector3.up*.08f);
                if(v.z<=cam.nearClipPlane)return new Vector2(float.NaN,float.NaN);
                return new Vector2(rect.x+v.x*rect.width,rect.y+(1-v.y)*rect.height);
            }
            Vector2? Unproject(Vector2 p)
            {
                var uv=new Vector3((p.x-rect.x)/rect.width,1-(p.y-rect.y)/rect.height);
                return stage.Hit(cam.ViewportPointToRay(uv),out Vector2 pos)?pos:(Vector2?)null;
            }
            DrawRouteLines(Project);
            HandleRoute(rect,Project,Unproject,2);
        }

        void DrawRouteLines(Func<Vector2,Vector2> project)
        {
            if(Event.current.type!=EventType.Repaint)return;
            if(Data.HasTopology)
                foreach(var lane in Data.topology.lanes)
                {
                    bool current=lane==SelectedRoute;
                    var points=lane.points;
                    if(current && dragging.HasValue)
                    {
                        points=(Vector2[])points.Clone();
                        points[routeDrag]=dragging.Value;
                    }
                    Stroke(points,project,current?new Color(.34f,.90f,.98f):new Color(.94f,.78f,.56f),false);
                    if(current)
                    {
                        for(int j=0;j<points.Length;j++)Mark(points[j],Color.white,j==0 || j==points.Length-1?8:5);
                        Label(points[0],"起点");Label(points[points.Length-1],"终点");
                    }
                }
            if(firstPoint.HasValue)Mark(firstPoint.Value,new Color(.32f,1f,.64f),10);
            void Label(Vector2 p,string text)
            {
                var v=project(p);if(float.IsNaN(v.x))return;
                var rect=new Rect(v.x+5,v.y-12,40,24);
                Fill(rect,new Color(.06f,.11f,.14f,.84f));
                GUI.Label(rect,text);
            }
            void Mark(Vector2 p,Color c,float size)
            {
                var v=project(p);if(float.IsNaN(v.x))return;
                Fill(new Rect(v.x-size*.5f,v.y-size*.5f,size,size),c);
            }
        }

        void HandleRoute(Rect area,Func<Vector2,Vector2> project,Func<Vector2,Vector2?> unproject,int sourceId)
        {
            var e=Event.current;
            int id=GUIUtility.GetControlID(0x12453+sourceId,FocusType.Passive);
            var type=e.GetTypeForControl(id);
            if(type==EventType.MouseDown && e.button==0 && area.Contains(e.mousePosition))
            {
                if(routeTool!=RouteTool.Select)
                {
                    var point=unproject(e.mousePosition);
                    if(point.HasValue)PlaceRoutePoint(point.Value);
                    e.Use();return;
                }
                if(!Data.HasTopology)return;
                float best=11f*11f;int vertex=-1,which=routeLane;
                for(int l=0;l<Data.topology.lanes.Count;l++)
                {
                    var points=Data.topology.lanes[l].points;
                    for(int j=0;j<points.Length;j++)
                    {
                        float d=(project(points[j])-e.mousePosition).sqrMagnitude;
                        if(d<best || (Mathf.Approximately(d,best) && l==routeLane))
                        {best=d;vertex=j;which=l;}
                    }
                }
                if(vertex>=0){SelectRoute(which);routeDrag=vertex;routeHot=id;GUIUtility.hotControl=id;e.Use();}
            }
            else if(type==EventType.MouseDrag && routeHot==id)
            {
                var point=unproject(e.mousePosition);
                if(point.HasValue)dragging=point.Value;
                e.Use();
            }
            else if(type==EventType.MouseUp && routeHot==id)
            {
                if(dragging.HasValue)
                {
                    var points=(Vector2[])SelectedRoute.points.Clone();points[routeDrag]=dragging.Value;
                    RedrawRoute(SelectedRoute.id,points);
                }
                CancelDrawing();e.Use();
            }
        }

        void PlaceRoutePoint(Vector2 p)
        {
            if(routeTool==RouteTool.Bend)
            {
                var lane=SelectedRoute;
                var points=new List<Vector2>(lane.points);
                int insert=1;float best=float.PositiveInfinity;
                for(int i=1;i<points.Count;i++)
                {
                    Vector2 a=points[i-1],ab=points[i]-a;
                    float t=Mathf.Clamp01(Vector2.Dot(p-a,ab)/Mathf.Max(.000001f,ab.sqrMagnitude));
                    float d=(p-(a+t*ab)).sqrMagnitude;
                    if(d<best){best=d;insert=i;}
                }
                points.Insert(insert,p);
                if(RedrawRoute(lane.id,points.ToArray()))CancelDrawing();
                return;
            }
            if(!firstPoint.HasValue){firstPoint=p;return;}
            var line=new[]{firstPoint.Value,p};
            if(!MapTopology.Usable(line)){status="起点与终点太近，请重新点终点。";return;}
            if(routeTool==RouteTool.Redraw)RedrawRoute(SelectedRoute.id,line);
            else AddRoute("路线 "+NextRouteNumber(),line);
            CancelDrawing();
        }

        int NextRouteNumber()
        {
            int i=1;
            while(Data.HasTopology && Data.topology.lanes.Exists(l=>l.name=="路线 "+i))i++;
            return i;
        }
    }
}
