using UnityEngine;

namespace CinematicDirector
{
    public sealed partial class MapWorkbench
    {
        /// <summary>读取顶视 PNG，采用本地分类建议生成可撤销的地图底图。已有圈画和独立摆件保留。</summary>
        public void ImportReferencePng(byte[] png, string name)
        {
            ReadTopImage(png, name);
            ApplyReferenceLayout();
        }

        void ReadTopImage(byte[] png, string name)
        {
            reference.Read(png, name, Data);
            mapping = -1;
            showColors = false;
            ResetFootprintEditor();
        }

        /// <summary>按原图比例指定长边米数。关闭保形会恢复旧版铺满方台的效果。</summary>
        public bool SetReferenceFootprint(bool preserveAspect, float longEdgeMeters)
            => SetReferenceFootprint(preserveAspect, longEdgeMeters, reference.Footprint.center * WidthMeters);

        /// <param name="centerMeters">图心相对舞台中心的水平 X、Z 米数。舞台外的图块在应用时裁切。</param>
        public bool SetReferenceFootprint(bool preserveAspect, float longEdgeMeters, Vector2 centerMeters)
        {
            if (!reference.Preview || !float.IsFinite(longEdgeMeters) || longEdgeMeters <= 0f ||
                !float.IsFinite(centerMeters.x) || !float.IsFinite(centerMeters.y)) return false;
            reference.Footprint.preserveAspect = preserveAspect;
            reference.Footprint.longEdge = preserveAspect ? longEdgeMeters / WidthMeters : 1f;
            reference.Footprint.center = preserveAspect ? centerMeters / WidthMeters : Vector2.zero;
            ResetFootprintEditor();
            ApplyReferenceLayout();
            return true;
        }

        /// <summary>用俯视图中一段已知距离标定长边并应用。两个图点使用左下角为原点的 UV。</summary>
        public bool CalibrateReferenceDistance(Vector2 fromUv, Vector2 toUv, float meters)
        {
            if (!TryCalibratedEdge(fromUv, toUv, meters, out float edge)) return false;
            reference.Footprint.rulerStart = fromUv;
            reference.Footprint.rulerEnd = toUv;
            reference.Footprint.rulerMeters = meters;
            return SetReferenceFootprint(true, edge);
        }

        bool TryCalibratedEdge(Vector2 fromUv, Vector2 toUv, float meters, out float edge)
        {
            edge = 0f;
            if (!reference.Preview || !ValidUv(fromUv) || !ValidUv(toUv) || !float.IsFinite(meters) || meters <= 0f) return false;
            Vector2Int pixels = reference.Footprint.pixels;
            float span = Vector2.Scale(toUv - fromUv, (Vector2)pixels).magnitude;
            if (span == 0f) return false;
            edge = meters * (Mathf.Max(pixels.x, pixels.y) / span);
            return float.IsFinite(edge);
        }

        static bool ValidUv(Vector2 uv) => uv.x >= 0f && uv.x <= 1f && uv.y >= 0f && uv.y <= 1f;

        /// <summary>按俯视图中的示例点生成地表。传入空数组恢复色板；局部标注和场景图层继续覆盖底图。</summary>
        public void SetReferenceSeeds(MapCellMark[] seeds)
        {
            if(!reference.Preview)throw new System.InvalidOperationException("请先导入俯视图。");
            reference.Seeds.Set(seeds);
            ApplyReferenceLayout();
            status=seeds.Length==0?"已恢复色板分区。":"已按示例点生成地形。";
        }

        internal void ApplyReferenceLayout()
        {
            Remember();
            reference.SaveMapping(Data);
            Refresh();
        }
    }
}

