using System;
using System.Collections.Generic;
using UnityEngine;

namespace CinematicDirector
{
    /// <summary>导演在俯视原图上画的闭合轮廓。UV 从原图左下起算，改米尺时保留。</summary>
    [Serializable]
    public sealed class MapReferenceContour
    {
        public string id, sourceId;
        public MapSurface surface;
        public Vector2[] uv;

        // 面板和公开接口替换整条顶点数组；重开后首次查询才重新计算包围框。
        [NonSerialized] Vector2[] bounded;
        [NonSerialized] Vector2 min, max;

        internal bool Contains(Vector2 point)
        {
            if (uv == null || uv.Length < 3) return false;
            if (bounded != uv)
            {
                min = max = uv[0];
                for (int i = 1; i < uv.Length; i++)
                {
                    min = Vector2.Min(min,uv[i]);
                    max = Vector2.Max(max,uv[i]);
                }
                bounded = uv;
            }
            return point.x >= min.x && point.y >= min.y && point.x <= max.x && point.y <= max.y
                && MapLayout.Contains(uv,point);
        }
    }

    // 未选中的俯视稿仍可在工作台打开。主稿沿用旧字段，归档稿单独保存已校正的底格和原画预览。
    [Serializable]
    public sealed class MapContourSheet
    {
        public string sourceId, name, previewJpeg, seedRgb;
        public MapImageFootprint footprint;
        public Color[] colors;
        public int[] labels, underlay;
        public MapSurface[] tags;
        public MapCellMark[] marks, seeds;

        internal static MapContourSheet Capture(MapData data) => new MapContourSheet {
            sourceId=data.referenceImageHash, name=data.referenceName, footprint=data.referenceFootprint,
            previewJpeg=data.referencePreviewJpeg, colors=data.referenceColors, labels=data.referenceLabels,
            tags=data.referenceTags, marks=data.referenceMarks, seeds=data.referenceSeeds,
            seedRgb=data.referenceSeedRgb, underlay=data.referenceUnderlay };

        internal MapData ToMapping() => new MapData {
            referenceImageHash=sourceId, referenceName=name, referenceFootprint=footprint,
            referencePreviewJpeg=previewJpeg, referenceColors=colors, referenceLabels=labels,
            referenceTags=tags, referenceMarks=marks, referenceSeeds=seeds,
            referenceSeedRgb=seedRgb, referenceUnderlay=underlay };
    }

    public sealed partial class MapData
    {
        public List<MapReferenceContour> referenceContours = new List<MapReferenceContour>();
        public List<MapContourSheet> contourSheets = new List<MapContourSheet>();

        internal MapContourSheet ArchivedContourSheet(string sourceId)
            => contourSheets?.Find(sheet => sheet.sourceId == sourceId);

        internal void ChangeContourSource(string nextId)
        {
            if (referenceImageHash == nextId) return;
            contourSheets ??= new List<MapContourSheet>();
            contourSheets.RemoveAll(s => s.sourceId == nextId);
            if (!string.IsNullOrEmpty(referenceImageHash) && referenceLabels != null)
                contourSheets.Add(MapContourSheet.Capture(this));
        }
    }

    public static class MapReferenceContours
    {
        public static bool TryGetFootprint(MapData data, string sourceId, out MapImageFootprint footprint)
        {
            footprint=default;
            if (string.IsNullOrEmpty(sourceId)) return false;
            if (data.referenceImageHash == sourceId) footprint=data.referenceFootprint;
            else
            {
                var archived = data.ArchivedContourSheet(sourceId);
                if (archived == null) return false;
                footprint=archived.footprint;
            }
            return true;
        }

        /// <summary>在当前原图的米制舞台位置查询最上方轮廓。返回 false 时继续使用底图分类。</summary>
        public static bool TrySurface(MapData data, Vector2 stageXZ, out MapSurface surface)
        {
            surface=default;
            if (data.referenceContours == null || data.referenceContours.Count == 0) return false;
            Vector2 uv=data.referenceFootprint.ToImageUv(stageXZ,MapLayout.Width(data));
            if (uv.x<0f || uv.y<0f || uv.x>1f || uv.y>1f) return false;
            for (int i=data.referenceContours.Count-1;i>=0;i--)
            {
                var contour=data.referenceContours[i];
                if (contour.sourceId != data.referenceImageHash || !contour.Contains(uv)) continue;
                surface=contour.surface;
                return true;
            }
            return false;
        }
    }
}
