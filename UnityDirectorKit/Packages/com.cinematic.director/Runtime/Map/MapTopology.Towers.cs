using System;
using UnityEngine;

namespace CinematicDirector
{
    public sealed partial class MapTopology
    {
        static string TowerId(MapLane lane,int team,int ordinal) =>
            lane.id+(team==0?"-blue-":"-red-")+ordinal;

        // 侧偏为沿蓝→红方向的左法线米数，负数位于另一侧。
        public bool SetTowerPlacement(string id,float along,float lateralMeters)
        {
            var tower=towers.Find(t=>t.id==id);
            if(tower==null)return false;
            var lane=lanes.Find(l=>l.id==tower.laneId);
            if(lane==null)return false;
            tower.along=Mathf.Clamp01(along);
            tower.lateralOffset=lateralMeters;
            tower.manualPlacement=true;
            PositionTower(tower,lane);
            return true;
        }

        public bool RestoreTowerPlacement(MapData map,string id)
        {
            int index=towers.FindIndex(t=>t.id==id);
            if(index<0)return false;
            var old=towers[index];var lane=lanes.Find(l=>l.id==old.laneId);
            if(lane==null)return false;
            int count=old.team==0?lane.blueTowers:lane.redTowers;
            for(int i=1;i<=count;i++)
                if(TowerId(lane,old.team,i)==id)
                {
                    towers[index]=AutomaticTower(map,lane,old.team,i,count);
                    return true;
                }
            return false;
        }

        static void PositionTower(MapTower tower,MapLane lane)
        {
            var center=Sample(lane,tower.along,out var tangent);
            tower.position=center+new Vector2(-tangent.y,tangent.x)*tower.lateralOffset;
        }

        MapTower AutomaticTower(MapData map,MapLane lane,int team,int ordinal,int count)
        {
            float along=.085f+lane.towerSpan*ordinal/(count+1f);
            if(team==1)along=1f-along;
            var tower=new MapTower {id=TowerId(lane,team,ordinal),laneId=lane.id,team=team,along=along};
            float edge=(lane.width*.5f+.035f*MapLayout.Width(map))*(team==0?1:-1);
            for(int pass=0;pass<3;pass++)
                for(int side=0;side<2;side++)
                {
                    tower.lateralOffset=edge*(side==0?1:-1)*(1+pass*.36f);
                    PositionTower(tower,lane);
                    if(TowerGround(map,tower.position)&&TowerClear(map,tower.position))return tower;
                }
            tower.lateralOffset=edge;
            PositionTower(tower,lane);
            return tower;
        }
    }
}
