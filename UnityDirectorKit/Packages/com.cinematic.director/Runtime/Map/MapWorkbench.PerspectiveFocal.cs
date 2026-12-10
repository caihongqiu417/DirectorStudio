using System;
using UnityEngine;

namespace CinematicDirector
{
    public struct ReferenceFocalEstimate
    {
        public float focalPixels, verticalFov, minVerticalFov, maxVerticalFov;
        public string reason;
    }

    public sealed partial class MapWorkbench
    {
        // 宿主把垂直视场角（度）写进自己的镜头资产，并立即使当前相机使用它。
        public Action<float> ApplyReferenceVerticalFov { get; set; }

        public bool SetReferenceFocalEdges(string id,ReferenceImageLine[] edges)
        {
            var view = Data.referenceViews.Find(v=>v.id==id);
            if (view==null || edges==null || edges.Length>4) return false;
            foreach (var edge in edges) if (!InsideUnit(edge.start) || !InsideUnit(edge.end)) return false;
            RememberReferences();
            if (view.camera==null) view.camera=new MapReferenceCamera();
            view.camera.edges=(ReferenceImageLine[])edges.Clone();
            return true;
        }

        struct ImagePoint
        {
            public double x,y;
            public ImagePoint(double x,double y){this.x=x;this.y=y;}
        }

        static bool VanishingPoint(ImagePoint a,ImagePoint b,ImagePoint c,ImagePoint d,out ImagePoint p)
        {
            p=default;
            double ax=b.x-a.x,ay=b.y-a.y,bx=d.x-c.x,by=d.y-c.y;
            double det=ax*by-ay*bx;
            double squaredLengths=(ax*ax+ay*ay)*(bx*bx+by*by);
            // 正弦接近 0 时交点在无穷远；有效性还要以导演实际画线的像素精度检查。
            if (squaredLengths<=0 || det*det<1e-12*squaredLengths) return false;
            double t=((c.x-a.x)*by-(c.y-a.y)*bx)/det;
            p=new ImagePoint(a.x+t*ax,a.y+t*ay);
            return true;
        }

        static bool SolveFocal(ImagePoint[] points,out double focal,out string reason)
        {
            focal=0;
            if (!VanishingPoint(points[0],points[1],points[2],points[3],out var a) ||
                !VanishingPoint(points[4],points[5],points[6],points[7],out var b))
            { reason="同组两条边在图上平行或重合，找不到有限灭点。";return false; }
            // 输入已减主点。相机坐标中两条灭点方向 (ax,ay,f) 与 (bx,by,f) 的点积为零。
            double squared=-(a.x*b.x+a.y*b.y);
            if (!(squared>0))
            { reason="这两组灭点与居中主点得不出正焦距。请检查边组、正交关系和原图裁切。";return false; }
            focal=Math.Sqrt(squared);reason=null;return true;
        }

        /// <summary>使用图像中心主点、方形像素和正交世界方向估焦。uncertaintyPixels 是原图端点的估读误差。</summary>
        public bool EstimateReferenceFocal(string id,float viewportAspect,float uncertaintyPixels,out ReferenceFocalEstimate estimate)
        {
            estimate=default;
            var v=Data.referenceViews.Find(item=>item.id==id);
            var lines=v?.camera?.edges;
            if (lines==null || lines.Length!=4) {estimate.reason="需要两组边，每组两条。";return false;}
            if (!(viewportAspect>0) || !(uncertaintyPixels>0)) {estimate.reason="需要有效的画幅和正的标注误差。";return false;}
            var p=new ImagePoint[8];
            ImagePoint Pixels(Vector2 uv)=>new ImagePoint(((double)uv.x-.5)*v.width,((double)uv.y-.5)*v.height);
            for (int i=0;i<4;i++)
            {
                p[i*2]=Pixels(lines[i].start);p[i*2+1]=Pixels(lines[i].end);
                double dx=p[i*2].x-p[i*2+1].x,dy=p[i*2].y-p[i*2+1].y;
                if (dx*dx+dy*dy<64*uncertaintyPixels*uncertaintyPixels)
                {estimate.reason="有一条线太短，端点误差会盖过方向差。请沿同一条边画得更长。";return false;}
            }
            if (!SolveFocal(p,out double focal,out estimate.reason)) return false;

            double low=focal,high=focal;
            for (int i=0;i<p.Length;i++)
            {
                ImagePoint original=p[i];
                for (int j=0;j<4;j++)
                {
                    p[i]=new ImagePoint(original.x+(j<2 ? (j==0 ? uncertaintyPixels : -uncertaintyPixels) : 0),
                                        original.y+(j>=2 ? (j==2 ? uncertaintyPixels : -uncertaintyPixels) : 0));
                    if (!SolveFocal(p,out double sample,out _))
                    {estimate.reason="端点轻微移动就会失去焦距解。请改用较长、在画面里明显汇聚的两组边。";return false;}
                    low=Math.Min(low,sample);high=Math.Max(high,sample);
                }
                p[i]=original;
            }
            double gateHeight=FitReference(new Rect(0,0,viewportAspect,1),(float)v.width/v.height).height;
            float ToFov(double f)=>(float)(2*Math.Atan(v.height/(2*f*gateHeight))*180/Math.PI);
            estimate.focalPixels=(float)focal;
            estimate.verticalFov=ToFov(focal);
            estimate.minVerticalFov=ToFov(high);
            estimate.maxVerticalFov=ToFov(low);
            if (low<.70*focal || high>1.30*focal)
            {estimate.reason="仅移动一个端点就会让估焦改变超过 30%。请换边重描或手动调镜头。";return false;}
            if (estimate.verticalFov<1 || estimate.verticalFov>179)
            {estimate.reason="该组合超出相机能表示的视场角。";return false;}
            return true;
        }

        public bool ApplyEstimatedReferenceFocal(string id,float uncertaintyPixels,bool bind,out string message)
        {
            if (!editingCamera || editingCamera.orthographic ||
                (editingCamera.usePhysicalProperties && editingCamera.lensShift.sqrMagnitude>1e-8f))
            {message="请选择主点居中的透视相机。";return false;}
            if (!EstimateReferenceFocal(id,editingCamera.aspect,uncertaintyPixels,out var result))
            {message=result.reason;return false;}
            if (ApplyReferenceVerticalFov!=null) ApplyReferenceVerticalFov(result.verticalFov);
            else editingCamera.fieldOfView=result.verticalFov;
            if (bind) BindReferenceCamera(id,editingCamera);
            message=bind ? "已采用焦距，并将当前角度绑定到原画。" : "已采用焦距。";
            return true;
        }
    }
}
