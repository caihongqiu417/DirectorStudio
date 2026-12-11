using System;
using UnityEngine;

public sealed partial class DirectorApp
{
    // 先用作品摄影机求出演员、持握和视线，再只移动观察镜头。切角度时演员不会跟着转头。
    internal Texture2D PhotographBody(string id,bool isProp,string joint,int frame,float yaw,float elevation,float zoom)
    {
        if(Exporting || Tracing)throw new InvalidOperationException("请在导出结束后复查姿势。");
        return CaptureMonitors(1,960,720,i=>{
            EvaluateScene(Project,frame);
            Bounds bounds;
            if(!(isProp?PropBounds(id,out bounds):Stage.MeasureActorBounds(id,out bounds)))
                throw new InvalidOperationException("当前帧找不到所选物体的表面。");
            Vector3 center=bounds.center;
            float radius=bounds.extents.magnitude;
            if(joint!=null){
                if(!Stage.TryGetPoseJoint(id,joint,out center,out _))
                    throw new InvalidOperationException("该演员缺少此处的骨骼映射。");
                radius=Mathf.Max(.03f,bounds.size.y*.12f);
            }
            var camera=Stage.FilmCamera;
            camera.focalLength=35;
            float halfAngle=Mathf.Atan(Mathf.Tan(camera.fieldOfView*.5f*Mathf.Deg2Rad)*Mathf.Min(1,Project.Aspect));
            float distance=Mathf.Max(.04f,radius*1.08f/Mathf.Sin(halfAngle)/zoom);
            var offset=Quaternion.Euler(-elevation,yaw,0)*Vector3.forward;
            camera.transform.SetPositionAndRotation(center+offset*distance,Quaternion.LookRotation(-offset,Vector3.up));
            camera.focusDistance=distance;
            camera.nearClipPlane=Mathf.Clamp(distance*.015f,.001f,.04f);
            camera.aperture=16;
        })[0];
    }
}

