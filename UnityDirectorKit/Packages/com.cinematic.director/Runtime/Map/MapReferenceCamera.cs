using System;
using UnityEngine;

namespace CinematicDirector
{
    [Serializable] public struct ReferenceImageLine
    {
        public Vector2 start,end;
        public ReferenceImageLine(Vector2 start,Vector2 end) { this.start=start;this.end=end; }
    }

    /// <summary>导演绑定的参考镜头。位置相对排演场，照片坐标以左下为原点；离镜头一米处的窗口已经计入原画留边。</summary>
    [Serializable] public sealed class MapReferenceCamera
    {
        public int version;
        public Vector3 position;
        public Quaternion rotation;
        public float verticalFov,aspect,nearClip,farClip,orthographicSize;
        public bool orthographic;
        public Vector2 lowerLeft,upperRight;
        public ReferenceImageLine[] edges = Array.Empty<ReferenceImageLine>();

        public MapReferenceCamera Copy()
        {
            var copy = (MapReferenceCamera)MemberwiseClone();
            if (edges != null) copy.edges = (ReferenceImageLine[])edges.Clone();
            return copy;
        }
    }
}
