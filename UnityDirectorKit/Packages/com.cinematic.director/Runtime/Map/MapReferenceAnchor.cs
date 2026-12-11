using System;
using UnityEngine;

namespace CinematicDirector
{
    /// <summary>原图按内容标识，UV 原点在图左下。没有来源时使用物件原有的舞台米制位置。</summary>
    [Serializable]
    public struct MapReferenceAnchor
    {
        public string sourceId;
        public Vector2 uv;
        public bool IsBound => !string.IsNullOrEmpty(sourceId);

        internal static bool TryCreate(MapData data, string sourceId, Vector2 stageXZ, out MapReferenceAnchor anchor)
        {
            anchor = default;
            if (data == null || !MapReferenceContours.TryGetFootprint(data, sourceId, out var footprint))
                return false;
            anchor.sourceId = sourceId;
            anchor.uv = footprint.ToImageUv(stageXZ, MapLayout.Width(data));
            return true;
        }

        internal bool TryPosition(MapData data, out Vector2 position)
        {
            position = default;
            if (!IsBound || data == null || !MapReferenceContours.TryGetFootprint(data, sourceId, out var footprint))
                return false;
            position = footprint.ToStageMeters(uv, MapLayout.Width(data));
            return true;
        }

        internal string SourceName(MapData data)
        {
            if (data == null) return "原图未载入";
            return data.referenceImageHash == sourceId ? data.referenceName
                : data.ArchivedContourSheet(sourceId)?.name ?? "原图未载入";
        }
    }
}
