namespace CinematicDirector
{
    public sealed partial class MapWorkbench
    {
        /// <summary>读取顶视 PNG，采用本地分类建议生成可撤销的地图底图。已有圈画和独立摆件保留。</summary>
        public void ImportReferencePng(byte[] png, string name)
        {
            reference.Read(png, name);
            mapping = -1;
            ApplyReferenceLayout();
        }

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

