using System;
using System.Collections.Generic;
using UnityEngine;

namespace CinematicDirector
{
    public enum MapSurface { Ground, Road, Water, Forest, Ridge, Bridge, RedBase, BlueBase, SparseForest, Shallows }

    [Serializable]
    public sealed class MapRegion
    {
        public string name;
        public Vector2[] outline;
        public MapSurface surface;
        public bool forestOnly;
        public bool preserveBridges;
        public bool locked;
        public float rise = 1.3f;
        public bool sculptHeight;
        public float heightDeltaMeters;
        public float featherMeters;
    }

    [Serializable]
    public sealed partial class MapData
    {
        public float widthMeters = 24f;
        public string referenceName = "";
        public int resolution;
        public int[] referenceCells;
        public MapImageFootprint referenceFootprint;
        public string referenceImageHash;
        // 上一张图留下的底格。移动或缩小当前图时，重新露出这些地表。
        public int[] referenceUnderlay;
        public Color[] referenceColors;
        public int[] referenceLabels;
        public MapSurface[] referenceTags;
        public MapCellMark[] referenceMarks;
        public MapCellMark[] referenceSeeds;
        public string referenceSeedRgb;
        public string referencePreviewJpeg;
        public string activeReferenceId;
        public List<MapReferenceView> referenceViews=new List<MapReferenceView>();
        public List<MapReferenceBlock> referenceBlocks=new List<MapReferenceBlock>();

        internal MapData TerrainHistory()
        {
            var copy=(MapData)MemberwiseClone();
            copy.referenceViews=null;
            copy.contourOriginals=null;
            return copy;
        }

        public MapTopology topology;
        public bool HasTopology => topology != null && topology.lanes != null && topology.lanes.Count > 0;
        public float forestDensity;
        public bool hasForestDensity;
        public List<MapTreeHeight> treeHeights;
        public float roadShoulderMeters;
        public bool hasRoadShoulder;
        public List<MapPlacement> placements = new List<MapPlacement>();
        public List<MapRegion> regions = new List<MapRegion>();
    }

    internal static class MapLayout
    {
        public static float Width(MapData data) => data.widthMeters>0 ? data.widthMeters : 24f;
        // 旧工程没有密度字段；新工程显式保存 0 时应保留清空树木的结果。
        public static float ForestDensity(MapData data) => data.hasForestDensity || data.forestDensity>0 ? Mathf.Clamp01(data.forestDensity) : .35f;
        // 旧作品的两个地标仍用原来的序号保存。新图只提供通用地表。
        public static readonly MapSurface[] PaintSurfaces = {
            MapSurface.Ground, MapSurface.Road, MapSurface.Water, MapSurface.Forest,
            MapSurface.Ridge, MapSurface.Bridge, MapSurface.SparseForest, MapSurface.Shallows
        };
        static readonly string[] Names = { "地面", "道路", "水面", "树林", "高地", "桥面", "旧作地标", "旧作地标", "疏林", "浅滩" };
        public static string SurfaceName(MapSurface surface) => Names[(int)surface];
        public static readonly string[] PaintNames = Array.ConvertAll(PaintSurfaces, SurfaceName);
        // RGB 色板用于建议初次色块映射。用户确认后的类别写入地图。
        public static readonly Color32[] Ink = {
            new Color32(159,150,111,255), new Color32(218,186,126,255),
            new Color32(61,124,141,255), new Color32(57,99,75,255),
            new Color32(111,107,106,255), new Color32(127,81,53,255),
            new Color32(182,75,65,255), new Color32(76,91,161,255),
            new Color32(121,144,99,255), new Color32(112,169,162,255)
        };

        public static bool Contains(Vector2[] ring, Vector2 p)
        {
            bool inside = false;
            for (int i = 0, j = ring.Length - 1; i < ring.Length; j = i++)
            {
                Vector2 a = ring[i], b = ring[j];
                if ((a.y > p.y) != (b.y > p.y) &&
                    p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x)
                    inside = !inside;
            }
            return inside;
        }

        public static MapSurface At(MapData data, Vector2 p, out float rise)
            => At(data, data.topology, p, out rise);

        public static MapSurface At(MapData data, MapTopology topology, Vector2 p, out float rise)
            => At(data,topology,p,out rise,-1f,out _);

        // 负的内缩距离只查询材质，跳过逐边的高度计算。
        internal static MapSurface At(MapData data, MapTopology topology, Vector2 p, out float rise, float inset, out float heightOffset)
        {
            MapSurface result = MapSurface.Ground;
            int n = data.resolution;
            if (n > 0 && data.referenceCells != null && data.referenceCells.Length == n * n)
            {
                float width=Width(data);
                int x = Mathf.Clamp(Mathf.FloorToInt((p.x / width + .5f) * n), 0, n - 1);
                int z = Mathf.Clamp(Mathf.FloorToInt((p.y / width + .5f) * n), 0, n - 1);
                result = (MapSurface)data.referenceCells[z * n + x];
            }
            return ApplyLayers(data,topology,p,result,out rise,inset,out heightOffset);
        }

        // 材质在相邻参考格之间求覆盖率。手绘区和布景路线沿用物理查询的覆盖顺序。
        internal static MapSurface ApplyLayers(MapData data,MapTopology topology,Vector2 p,MapSurface result,out float rise)
            => ApplyLayers(data,topology,p,result,out rise,-1f,out _);

        static MapSurface ApplyLayers(MapData data,MapTopology topology,Vector2 p,MapSurface result,out float rise,float inset,out float heightOffset)
        {
            rise=1.3f;
            heightOffset=0f;
            // 原图轮廓以米制位置取样，场景中后来画的区域和路线仍按已有顺序覆盖它。
            if (MapReferenceContours.TrySurface(data, p, out MapSurface drawn)) result = drawn;
            bool legacy=topology?.HasLegacyLandmarks==true;
            if(legacy)
            {
                // 已发布工程中的地标与道路保留原有图层顺序，新画的普通地图不生成地标。
                float radius=Width(data)*.038f;
                if((p-topology.blueBase).sqrMagnitude<=radius*radius) result=MapSurface.BlueBase;
                else if((p-topology.redBase).sqrMagnitude<=radius*radius) result=MapSurface.RedBase;
                else result=RoadSurface(topology,p,result);
            }
            foreach (MapRegion edit in data.regions)
            {
                if (!Contains(edit.outline, p)) continue;
                if (edit.preserveBridges && result == MapSurface.Bridge) continue;
                if (edit.forestOnly && result != MapSurface.Forest && result != MapSurface.SparseForest) continue;
                if(edit.sculptHeight)
                {
                    if(inset>=0f) heightOffset+=MapRelief.Offset(edit,p,inset);
                }
                else
                {
                    result=edit.surface;
                    rise=edit.rise;
                }
                if (edit.locked) return result;
            }
            return legacy || topology==null ? result:RoadSurface(topology,p,result);
        }

        static MapSurface RoadSurface(MapTopology topology,Vector2 p,MapSurface surface)
        {
            if(surface==MapSurface.BlueBase || surface==MapSurface.RedBase || !topology.LaneAt(p,out var lane,out float along))return surface;
            if(surface==MapSurface.Water || surface==MapSurface.Shallows)
                return topology.BridgeAt(lane,along)?MapSurface.Bridge:surface;
            return surface==MapSurface.Bridge?surface:MapSurface.Road;
        }
    }
}
