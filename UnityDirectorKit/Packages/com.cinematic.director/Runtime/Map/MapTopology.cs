using System;
using System.Collections.Generic;
using UnityEngine;

namespace CinematicDirector
{
    [Serializable]
    public sealed class MapLane
    {
        public string id, name;
        public Vector2[] points;
        public float width, length;
        public int blueTowers, redTowers;
        public float towerSpan = .35f;
        public int towersPerSide { get => blueTowers; set { blueTowers = value; redTowers = value; } }
        [NonSerialized] internal float[] arcLengths;
        internal void Measure()
        {
            if(arcLengths==null || arcLengths.Length!=points.Length)arcLengths=new float[points.Length];
            length=0;
            for(int i=1;i<points.Length;i++){length+=Vector2.Distance(points[i-1],points[i]);arcLengths[i]=length;}
        }
    }

    [Serializable]
    public sealed class MapTower
    {
        public string id, laneId;
        public int team;
        public float along;
        public bool manualPlacement;
        public float lateralOffset;
        public Vector2 position;
    }

    [Serializable]
    public sealed class MapCrossing
    {
        public string laneId;
        public float from, to;
        public bool enabled = true;
    }

    [Serializable]
    public sealed partial class MapTopology
    {
        public Vector2 blueBase, redBase;
        public List<MapLane> lanes = new List<MapLane>();
        public List<MapTower> towers = new List<MapTower>();
        public List<MapCrossing> crossings = new List<MapCrossing>();
        public bool usesSuggestedBases;
        public string source;

        // 老工程保存的场景地标继续显示。新路线的起点和终点始终只取自自己的 points。
        public bool HasLegacyLandmarks => (redBase-blueBase).sqrMagnitude > .0001f || (towers!=null && towers.Count>0);

        // 读取已保存的折线。along 0..1 以整条路的实际弧长计算，坐标为地图本地 XZ 米。
        public static Vector2 Sample(MapLane lane, float along, out Vector2 tangent)
        {
            tangent = Vector2.up;
            if (lane.points == null || lane.points.Length == 0) return Vector2.zero;
            if(lane.arcLengths==null)lane.Measure();
            float target = Mathf.Clamp01(along) * lane.length;
            for (int i = 1; i < lane.points.Length; i++)
            {
                Vector2 delta = lane.points[i] - lane.points[i-1];
                float segment = lane.arcLengths[i]-lane.arcLengths[i-1];
                if (segment < .0001f) continue;
                tangent = delta / segment;
                if (target <= segment) return lane.points[i-1] + tangent * target;
                target -= segment;
            }
            return lane.points[lane.points.Length-1];
        }

        static float DistanceSquared(Vector2 p, Vector2 a, Vector2 b)
        {
            Vector2 ab = b - a;
            float t = Mathf.Clamp01(Vector2.Dot(p - a, ab) / Mathf.Max(.000001f, ab.sqrMagnitude));
            return (p - a - ab * t).sqrMagnitude;
        }

        public bool InLane(Vector2 point) => LaneAt(point, out _, out _);

        public bool LaneAt(Vector2 point, out MapLane closest, out float along)
        {
            closest=null;along=0;
            float nearest=float.PositiveInfinity;
            foreach (var lane in lanes)
            {
                if(lane.arcLengths==null)lane.Measure();
                float radius=lane.width*.5f, r2=radius*radius;
                for (int i = 1; i < lane.points.Length; i++)
                {
                    Vector2 a=lane.points[i-1], b=lane.points[i];
                    if(point.x<Mathf.Min(a.x,b.x)-radius || point.x>Mathf.Max(a.x,b.x)+radius ||
                       point.y<Mathf.Min(a.y,b.y)-radius || point.y>Mathf.Max(a.y,b.y)+radius)continue;
                    Vector2 delta=b-a;
                    float t=Mathf.Clamp01(Vector2.Dot(point-a,delta)/Mathf.Max(.000001f,delta.sqrMagnitude));
                    float d=(point-a-t*delta).sqrMagnitude;
                    if(d<=r2 && d<nearest){nearest=d;closest=lane;along=Mathf.Lerp(lane.arcLengths[i-1],lane.arcLengths[i],t)/Mathf.Max(.001f,lane.length);}
                }
            }
            return closest!=null;
        }

        public bool BridgeAt(MapLane lane,float fraction)
        {
            if(crossings==null)return false;
            foreach(var bridge in crossings)
                if(bridge.enabled && bridge.laneId==lane.id && fraction>=bridge.from && fraction<=bridge.to)return true;
            return false;
        }

        // 只在创建草案或导演主动更新桥段时扫描水面。禁用某段之后，寻路校验能看见真实缺口。
        public void IdentifyCrossings(MapData map,string laneId=null)
        {
            if(crossings==null)crossings=new List<MapCrossing>();else if(laneId==null)crossings.Clear();else crossings.RemoveAll(c=>c.laneId==laneId);
            foreach(var lane in lanes)
            {
                if(laneId!=null && lane.id!=laneId)continue;
                int steps=Mathf.Max(1,Mathf.CeilToInt(lane.length/.2f));
                float start=-1;
                for(int i=0;i<=steps+1;i++)
                {
                    float t=(float)i/steps;
                    bool wet=false;
                    if(i<=steps)
                    {
                        Vector2 p=Sample(lane,t,out Vector2 axis);
                        Vector2 side=new Vector2(-axis.y,axis.x)*Mathf.Max(.35f,lane.width*.5f);
                        for(int j=-1;j<=1;j++)
                        {
                            var s=MapLayout.At(map,null,p+j*side,out _);
                            if(s==MapSurface.Water || s==MapSurface.Shallows || s==MapSurface.Bridge){wet=true;break;}
                        }
                    }
                    if(wet&&start<0)start=Mathf.Max(0,t-2f/steps);
                    if(!wet&&start>=0)
                    {
                        var segment=new MapCrossing{laneId=lane.id,from=start,to=Mathf.Min(1,t+1f/steps)};
                        var previous=crossings.Count==0?null:crossings[crossings.Count-1];
                        if(previous!=null&&previous.laneId==lane.id&&segment.from<=previous.to)
                            previous.to=Mathf.Max(previous.to,segment.to);
                        else crossings.Add(segment);
                        start=-1;
                    }
                }
            }
        }

        // 宿主若已有两个明确端点，可沿用此入口创建一条路；空地图从零条路开始。
        public static MapTopology Propose(MapData data, Vector2? selectedBlue=null, Vector2? selectedRed=null)
        {
            var result=new MapTopology();
            if(selectedBlue.HasValue && selectedRed.HasValue)
                result.AddRoute(data,"路线 1",new[]{selectedBlue.Value,selectedRed.Value},1.4f);
            return result;
        }

        public MapLane AddRoute(MapData map,string name,Vector2[] points,float width)
        {
            if(!Usable(points) || width<=0f) return null;
            var lane=new MapLane{id=Guid.NewGuid().ToString("N"),name=name,points=(Vector2[])points.Clone(),width=width};
            lane.Measure();
            lanes.Add(lane);
            IdentifyCrossings(map,lane.id);
            return lane;
        }

        public bool RedrawRoute(MapData map,string id,Vector2[] points)
        {
            var lane=lanes.Find(r=>r.id==id);
            if(lane==null || !Usable(points))return false;
            lane.points=(Vector2[])points.Clone();
            lane.Measure();
            IdentifyCrossings(map,id);
            return true;
        }

        internal static bool Usable(Vector2[] points)
        {
            if(points==null || points.Length<2)return false;
            for(int i=1;i<points.Length;i++)
                if((points[i]-points[i-1]).sqrMagnitude<.0025f)return false;
            return true;
        }

        public void Refresh(MapData map,string changedLane=null)
        {
            foreach(var lane in lanes)
                if(changedLane==null || lane.id==changedLane)lane.Measure();
        }

        bool TowerClear(MapData map,Vector2 position)
        {
            // .385 m 为塔座半径（与 MapStage 的 Watchtower 尺寸一致），另留 0.34 m 演员半身宽。
            float limit=.385f*Mathf.Clamp(MapLayout.Width(map)/24f,1f,2.8f)+.34f;
            foreach(var lane in lanes)for(int i=1;i<lane.points.Length;i++)
                if(DistanceSquared(position,lane.points[i-1],lane.points[i])<limit*limit)return false;
            return true;
        }

        static bool TowerGround(MapData data,Vector2 p)
        {
            float half=MapLayout.Width(data)*.5f;
            if(Mathf.Abs(p.x)>half || Mathf.Abs(p.y)>half)return false;
            MapSurface at=MapLayout.At(data,null,p,out _);
            return at!=MapSurface.Water && at!=MapSurface.Shallows && at!=MapSurface.Bridge;
        }

        public void Resize(MapData data,float ratio)
        {
            blueBase*=ratio;redBase*=ratio;
            foreach(var lane in lanes)
            {
                for(int i=0;i<lane.points.Length;i++)lane.points[i]*=ratio;
                lane.width*=ratio;
                lane.Measure();
            }
            foreach(var tower in towers){tower.position*=ratio;tower.lateralOffset*=ratio;}
        }

        public bool Validate(MapData map,out string message)
        {
            float edge=MapLayout.Width(map)*.5f;
            foreach(var lane in lanes)
            {
                if(!Usable(lane.points) || lane.width<=0)
                {message=lane.name+" 需要两个分开的点和有效路宽。";return false;}
                foreach(var p in lane.points)
                    if(Mathf.Abs(p.x)>edge || Mathf.Abs(p.y)>edge)
                    {message=lane.name+" 有控制点超出地图。";return false;}
            }
            message=$"{lanes.Count} 条路线。可通过双向试走检查路面。";
            return true;
        }
    }
}
