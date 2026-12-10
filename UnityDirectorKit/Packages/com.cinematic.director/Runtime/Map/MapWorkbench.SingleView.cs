using System;
using UnityEngine;

namespace CinematicDirector
{
    [Serializable] public sealed class SingleViewDrawing
    {
        // 原图左下为零。0/1 地平线，2/3 地面标尺，4 底角，5 宽端，6 深端，7 底角正上方的顶点。
        public Vector2[] points=new Vector2[8];
        public int marked;
        public float rulerMeters=2f,verticalFov=45f,depthMeters=2f,planeY;
        public Vector2 stageOrigin;
        public bool useEstimatedFocal,manualDepth,flipDepth;

        public SingleViewDrawing Copy()
        {
            var copy=(SingleViewDrawing)MemberwiseClone();
            copy.points=points==null?null:(Vector2[])points.Clone();
            return copy;
        }
    }

    public struct SingleViewBlockEstimate
    {
        public Vector2 position;
        public Vector3 size,cameraPosition;
        public Quaternion cameraRotation;
        public float yaw,focalPixels,verticalFov,reprojectionErrorPixels,nearestHorizonPixels;
    }

    public sealed partial class MapWorkbench
    {
        public SingleViewDrawing GetSingleViewDrawing(string viewId)
        {
            var view=Data.referenceViews.Find(v=>v.id==viewId);
            if(view==null)return null;
            // 旧作品缺少图上草稿，Unity 也可能将空对象读成一个没有标点数组的实例。
            if(view.singleView?.points==null || view.singleView.points.Length!=8)return new SingleViewDrawing();
            return view.singleView.Copy();
        }

        public bool SetSingleViewDrawing(string viewId,SingleViewDrawing drawing,out string reason)
        {
            var view=Data.referenceViews.Find(v=>v.id==viewId);
            if(view==null){reason="请选择一张现有参考图。";return false;}
            return SetSingleViewDrawing(viewId,drawing,view.singleViewBlockId,out reason);
        }

        /// <summary>保存原图草稿和当前编辑的体块。空编号开启另一份草稿。</summary>
        public bool SetSingleViewDrawing(string viewId,SingleViewDrawing drawing,string blockId,out string reason)
        {
            var view=Data.referenceViews.Find(v=>v.id==viewId);
            if(view==null){reason="请选择一张现有参考图。";return false;}
            if(!string.IsNullOrEmpty(blockId) && !Data.referenceBlocks.Exists(b=>b.id==blockId && b.sourceViewId==viewId))
            {reason="体块必须属于这张参考图。";return false;}
            if(!ValidSingleViewPoints(drawing,out reason))return false;
            RememberReferences();
            view.singleView=drawing.Copy();view.singleViewBlockId=blockId;
            return true;
        }

        static bool ValidSingleViewPoints(SingleViewDrawing drawing,out string reason)
        {
            if(drawing?.points==null || drawing.points.Length!=8 || (drawing.marked&~255)!=0)
            {reason="单图白模需要八个有编号的标点位置。";return false;}
            for(int i=0;i<8;i++)
                if((drawing.marked&(1<<i))!=0 && !InsideUnit(drawing.points[i]))
                {reason="已标的端点必须位于原图内。";return false;}
            reason="";return true;
        }

        /// <summary>按指定水平面与原图镜头估量体块。相机姿态与盒中心都以舞台为基准，不移动现场镜头。</summary>
        public bool TrySingleViewBlock(string viewId,SingleViewDrawing drawing,out SingleViewBlockEstimate estimate,out string reason)
        {
            estimate=default;
            var view=Data.referenceViews.Find(v=>v.id==viewId);
            if(view==null || view.width<=0 || view.height<=0){reason="请选择有画幅的参考图。";return false;}
            if(view.camera!=null && view.camera.version>0 && view.camera.orthographic)
            {reason="这张原图绑定的是正交相机。请使用正、侧立面，或为透视原画重新绑定透视镜头。";return false;}
            if(view.camera!=null && view.camera.version>0)
            {
                // 已绑定镜头的原图窗口若明显偏离光轴，居中针孔模型不能复现它。
                Vector2 span=view.camera.upperRight-view.camera.lowerLeft;
                Vector2 center=(view.camera.upperRight+view.camera.lowerLeft)*.5f;
                if(span.x>0f && span.y>0f &&
                    (Mathf.Abs(center.x/span.x)*view.width>1f || Mathf.Abs(center.y/span.y)*view.height>1f))
                {reason="原图已绑定偏轴镜头。单图米制标定目前使用居中主点。";return false;}
            }
            if(!ValidSingleViewPoints(drawing,out reason))return false;
            int required=drawing.manualDepth ? 255^(1<<6):255;
            if((drawing.marked&required)!=required){reason="请补齐地平线、地面标尺、底边和顶点。";return false;}
            if(!Positive(drawing.rulerMeters) || !FiniteSingle(drawing.planeY) || !FiniteSingle(drawing.stageOrigin.x) || !FiniteSingle(drawing.stageOrigin.y))
            {reason="地尺需为正米数，舞台原点与尺面标高需为有效米数。";return false;}
            float focal;
            if(drawing.useEstimatedFocal)
            {
                if(!EstimateReferenceFocal(viewId,(float)view.width/view.height,2f,out var measured))
                {reason=measured.reason;return false;}
                focal=measured.focalPixels;
            }
            else
            {
                if(!(drawing.verticalFov>0f && drawing.verticalFov<179f)){reason="请输入原图的垂直视角（0 到 179 度之间）。";return false;}
                focal=view.height/(2f*Mathf.Tan(drawing.verticalFov*Mathf.Deg2Rad*.5f));
            }
            return SingleViewGeometry.Measure(drawing,view.width,view.height,focal,out estimate,out reason);
        }

        static bool FiniteSingle(float value)=>!float.IsNaN(value) && !float.IsInfinity(value);

        public MapReferenceBlock ApplySingleViewBlock(string viewId,string name,SingleViewDrawing drawing,string existingBlockId,out string reason)
        {
            if(string.IsNullOrWhiteSpace(name)){reason="请给体块起名。";return null;}
            if(!TrySingleViewBlock(viewId,drawing,out var result,out reason))return null;
            MapReferenceBlock block=null;
            if(!string.IsNullOrEmpty(existingBlockId))
            {
                block=Data.referenceBlocks.Find(b=>b.id==existingBlockId && b.sourceViewId==viewId);
                if(block==null){reason="请选择来自这张参考图的现有体块。";return null;}
            }
            // 仅在求解成功后记一次图层历史。可复现的尺和顶点随体块保存，独立于下一份草稿。
            RememberBlockAndView();
            if(block==null)
            {
                block=new MapReferenceBlock{id=Guid.NewGuid().ToString("N"),sourceViewId=viewId};
                Data.referenceBlocks.Add(block);
            }
            block.name=name.Trim();block.singleViewDrawing=drawing.Copy();
            // 实际解出的原图视角也随体块留下，来源上的四条估焦线日后仍可重描。
            if(drawing.useEstimatedFocal)block.singleViewDrawing.verticalFov=result.verticalFov;
            var view=Data.referenceViews.Find(v=>v.id==viewId);
            view.singleView=drawing.Copy();view.singleViewBlockId=block.id;
            block.position=result.position;block.size=result.size;block.yaw=result.yaw;
            SelectBlock(block);BlocksChanged();return block;
        }
    }
}
