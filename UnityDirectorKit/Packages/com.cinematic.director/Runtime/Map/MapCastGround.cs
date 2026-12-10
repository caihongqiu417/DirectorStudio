using UnityEngine;
using System.Collections.Generic;

namespace CinematicDirector
{
    public sealed partial class MapWorkbench : ICastGround
    {
        public bool TryAt(Vector3 world,out RaycastHit support) => stage.CastGroundAt(Data,world,out support);
        public bool TryPick(Ray ray,out RaycastHit support) => stage.CastGround(Data,ray,out support);
    }

    internal sealed partial class MapStage
    {
        readonly List<BoxCollider> paintedBridges=new List<BoxCollider>();

        public bool CastGroundAt(MapData data,Vector3 point,out RaycastHit support)
        {
            float top=Mathf.Max(collider.bounds.max.y,roads.TopY);
            foreach(var bridge in paintedBridges) top=Mathf.Max(top,bridge.bounds.max.y);
            point.y=top+1f;
            return CastGround(data,new Ray(point,Vector3.down),out support);
        }

        public bool CastGround(MapData data,Ray ray,out RaycastHit support)
        {
            bool land=collider.Raycast(ray,out support,float.PositiveInfinity);
            // 水底也有地形网格；深水区只有实际横跨水面的桥可以承重，浅滩则可涉水。
            if(land && MapLayout.At(data,null,Local(support.point),out _)==MapSurface.Water) land=false;
            if(roads.Hit(ray,out var deck) && (!land || deck.distance<=support.distance))
            {
                support=deck;
                land=true;
            }
            foreach(var bridge in paintedBridges)
            {
                if(!bridge.Raycast(ray,out var hit,float.PositiveInfinity) || land && hit.distance>=support.distance) continue;
                support=hit;
                land=true;
            }
            if(!land) support=default;
            return land;
        }
    }
}
