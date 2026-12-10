using UnityEngine;

namespace CinematicDirector
{
    // 针孔相机在原点，前方为 +Z。先在相机坐标求尺度，再旋转到以地面尺为 +X 的舞台。
    internal static class SingleViewGeometry
    {
        const float PickError=2f; // 原图像素，和描边估焦的默认点选误差相同。

        internal static bool Measure(SingleViewDrawing input,int width,int height,float focal,
            out SingleViewBlockEstimate estimate,out string reason)
        {
            estimate=default;
            var pixels=new Vector2[8];
            var imageSize=new Vector2(width,height);
            for(int i=0;i<pixels.Length;i++)pixels[i]=Vector2.Scale(input.points[i]-Vector2.one*.5f,imageSize);
            Vector3 Ray(int i)=>new Vector3(pixels[i].x,pixels[i].y,focal).normalized;
            Vector2 horizon=pixels[1]-pixels[0];
            if(horizon.magnitude<=PickError || Vector2.Distance(pixels[2],pixels[3])<=PickError ||
                Vector2.Distance(pixels[4],pixels[5])<=PickError || Vector2.Distance(pixels[4],pixels[7])<=PickError)
            {reason="有两端贴得太近。请沿原图拉长地平线、标尺或体块的边。";return false;}

            Vector3 up=Vector3.Cross(Ray(0),Ray(1)).normalized;
            if(Vector3.Dot(up,Ray(2))>0f)up=-up;
            var horizonNormal=new Vector2(-horizon.y,horizon.x).normalized;
            float nearest=float.PositiveInfinity;
            bool Ground(int i,out Vector3 q)
            {
                q=default;
                float horizonPixels=Mathf.Abs(Vector2.Dot(pixels[i]-pixels[0],horizonNormal));
                nearest=Mathf.Min(nearest,horizonPixels);
                Vector3 ray=Ray(i);
                float tilt=Vector3.Dot(up,ray);
                if(horizonPixels<=PickError || tilt>=0f)return false;
                q=-ray/tilt; // 相机离水平面一米时的交点。
                return true;
            }

            Vector3 side=default;
            if(!Ground(2,out var rulerA) || !Ground(3,out var rulerB) || !Ground(4,out var foot) ||
                !Ground(5,out var wide) || (!input.manualDepth && !Ground(6,out side)))
            {reason="尺和底角要在地平线的同一地面侧，距离地平线超过 2 个原图像素。";return false;}
            float rulerUnits=Vector3.Distance(rulerA,rulerB);
            if(!(rulerUnits>0f)){reason="地面尺的两端应当分开。";return false;}
            float cameraHeight=input.rulerMeters/rulerUnits;
            Vector3 xAxis=(rulerB-rulerA).normalized, zAxis=Vector3.Cross(xAxis,up).normalized;
            Vector3 ToStage(Vector3 direction)=>new Vector3(Vector3.Dot(direction,xAxis),Vector3.Dot(direction,up),Vector3.Dot(direction,zAxis));
            Vector3 cameraStage=new Vector3(input.stageOrigin.x,input.planeY,input.stageOrigin.y)-ToStage(rulerA*cameraHeight);
            foot*=cameraHeight;wide*=cameraHeight;side*=cameraHeight;
            Vector3 along=(wide-foot).normalized;
            Vector3 perpendicular=Vector3.Cross(along,up).normalized;
            float boxWidth=Vector3.Distance(foot,wide);
            float depth=input.manualDepth ? (input.flipDepth?-1f:1f)*input.depthMeters:Vector3.Dot(side-foot,perpendicular);
            if(!(boxWidth>0f) || Mathf.Approximately(depth,0f) || (input.manualDepth && !(input.depthMeters>0f)))
            {reason="底边需张开，或改用正米数的手动进深。";return false;}

            // 在底角的竖直线上，求离顶端所指射线最近的位置。
            Vector3 topRay=Ray(7);
            Vector3 upPerp=up-topRay*Vector3.Dot(up,topRay);
            if(upPerp.sqrMagnitude<1e-8f){reason="镜头近乎沿竖线看下去，无法用这一对点量高。";return false;}
            float boxHeight=-Vector3.Dot(foot,upPerp)/upPerp.sqrMagnitude;
            Vector3 top=foot+up*boxHeight, back=foot+perpendicular*depth;
            if(!(boxHeight>0f) || top.z<=0 || back.z<=0)
            {reason="顶点应在所选底角正上方，体块应位于画面前方。";return false;}
            Vector2 Project(Vector3 p)=>new Vector2(p.x,p.y)*(focal/p.z);
            if(!input.manualDepth && Vector2.Distance(Project(back),pixels[4])<=PickError)
            {reason="进深边在原图中几乎无法分辨。请改点另一条边，或手动指定进深。";return false;}
            float residual=Vector2.Distance(Project(top),pixels[7]);
            if(!input.manualDepth) residual=Mathf.Max(residual,Vector2.Distance(Project(back),pixels[6]));
            Vector3 center=cameraStage+ToStage(foot+along*boxWidth*.5f+perpendicular*depth*.5f);
            Vector3 direction=ToStage(along);
            var size=new Vector3(boxWidth,boxHeight,Mathf.Abs(depth));
            if(!Finite(cameraStage) || !Finite(center) || !Finite(size) || float.IsNaN(residual) || float.IsInfinity(residual))
            {reason="尺寸或射线超出可表示范围，请重看尺长和镜头。";return false;}

            estimate=new SingleViewBlockEstimate {
                position=new Vector2(center.x,center.z),size=size,yaw=Mathf.Atan2(-direction.z,direction.x)*Mathf.Rad2Deg,
                cameraPosition=cameraStage,cameraRotation=Quaternion.LookRotation(ToStage(Vector3.forward),ToStage(Vector3.up)),
                focalPixels=focal,verticalFov=2f*Mathf.Atan(height/(2f*focal))*Mathf.Rad2Deg,
                reprojectionErrorPixels=residual,nearestHorizonPixels=nearest
            };
            reason="";return true;
        }

        static bool Finite(Vector3 v)=>!float.IsNaN(v.x) && !float.IsInfinity(v.x) &&
            !float.IsNaN(v.y) && !float.IsInfinity(v.y) && !float.IsNaN(v.z) && !float.IsInfinity(v.z);
    }
}
