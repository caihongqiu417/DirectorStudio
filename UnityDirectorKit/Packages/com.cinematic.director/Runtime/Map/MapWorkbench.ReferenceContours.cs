using System;
using System.Collections.Generic;
using UnityEngine;

namespace CinematicDirector
{
    public sealed partial class MapWorkbench
    {
        /// <summary>当前正在校对的俯视原图。旧作品只有预览时显示已有预览；切换原稿后需重新取得纹理。</summary>
        public Texture2D ContourSourceImage => reference.Preview;

        /// <summary>将原图上画的闭合折线保存为地表。返回稳定编号；未导入图片或轮廓无效时返回 null。</summary>
        public string AddReferenceContour(MapSurface surface, Vector2[] uv)
        {
            if (!reference.Preview || !ValidContour(uv) || !ValidContourSurface(surface)) return null;
            Remember();
            reference.SaveMapping(Data);
            string id=Guid.NewGuid().ToString("N");
            Data.referenceContours ??= new List<MapReferenceContour>();
            Data.referenceContours.Add(new MapReferenceContour { id=id, sourceId=Data.referenceImageHash,
                uv=(Vector2[])uv.Clone(), surface=surface });
            Refresh();
            return id;
        }

        public bool SetReferenceContour(string id, MapSurface surface, Vector2[] uv)
        {
            var contour=Data.referenceContours?.Find(c=>c.id==id);
            if (contour==null || !ValidContour(uv) || !ValidContourSurface(surface)) return false;
            Remember();
            contour.uv=(Vector2[])uv.Clone();
            contour.surface=surface;
            Refresh();
            return true;
        }

        public bool RemoveReferenceContour(string id)
        {
            var contour=Data.referenceContours?.Find(c=>c.id==id);
            if (contour==null) return false;
            Remember();
            Data.referenceContours.Remove(contour);
            Refresh();
            return true;
        }

        public bool SelectContourSource(string sourceId)
        {
            if (string.IsNullOrEmpty(sourceId)) return false;
            if (sourceId==Data.referenceImageHash)
            {
                if (reference.SourceId!=sourceId) reference.RestoreMapping(Data);
                ResetFootprintEditor();
                return true;
            }
            var sheet=Data.ArchivedContourSheet(sourceId);
            if (sheet==null) return false;
            reference.RestoreMapping(sheet.ToMapping(Data.contourOriginals));
            ResetFootprintEditor();
            ApplyReferenceLayout();
            return true;
        }

        static bool ValidContourSurface(MapSurface surface)=>Array.IndexOf(MapLayout.PaintSurfaces,surface)>=0;

        static bool ValidContour(Vector2[] uv)
        {
            if (uv==null || uv.Length<3) return false;
            double area=0;
            for (int i=0,j=uv.Length-1;i<uv.Length;j=i++)
            {
                if (!ValidUv(uv[i])) return false;
                area+=(double)uv[j].x*uv[i].y-(double)uv[i].x*uv[j].y;
            }
            return area!=0;
        }

        void DrawContourSources()
        {
            if (Data.contourSheets==null || Data.contourSheets.Count==0) return;
            GUILayout.Label("切换已保存的俯视稿");
            foreach (var sheet in Data.contourSheets)
                if (GUILayout.Button(sheet.name+"　·　"+sheet.footprint.pixels.x+" × "+sheet.footprint.pixels.y))
                { SelectContourSource(sheet.sourceId); break; }
        }

        void ApplyConnectedMark(MapSurface? surface)
        {
            Remember();
            reference.Corrections.Commit(surface);
            reference.SaveMapping(Data);
            Refresh();
            status=surface.HasValue?"已标记连选区域。":"已清除选中格的标注。";
        }
    }
}
