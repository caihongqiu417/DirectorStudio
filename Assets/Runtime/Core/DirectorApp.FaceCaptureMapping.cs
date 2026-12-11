using System;
using System.Collections.Generic;
using System.Linq;
using UnityEngine;


public sealed partial class DirectorApp
{
    internal void PickFaceCsv(Action<string> accept)
    {
        Run(()=>picker.Choose("导入 iPhone 面捕 CSV","ARKit 表情系数","csv",false,WorkingDirectory(),"",accept));
    }
    internal void RenderFaceTrial(CastActor actor,string shape,FaceCaptureCsv source,List<FaceCaptureBinding> bindings,double seconds,
        bool before,bool frontal,Camera camera,RenderTexture target)
    {
        camera.CopyFrom(Stage.FilmCamera);camera.enabled=false;camera.targetTexture=null;
        camera.rect=new Rect(0,0,1,1);camera.aspect=(float)target.width/target.height;
        if(frontal&&Stage.GetActorFacing(actor.id,out var forward,out var head)){
            Vector3 direction=Vector3.ProjectOnPlane(forward,Vector3.up).normalized;
            if(direction.sqrMagnitude<.5f)direction=-Stage.FilmCamera.transform.forward;
            camera.orthographic=false;camera.usePhysicalProperties=false;camera.fieldOfView=27;
            float distance;
            if(!string.IsNullOrEmpty(shape)&&Stage.FaceReviewBounds(actor.id,shape,camera.aspect,out var center,out float height)){
                // 真人大小与仅有头部的模型使用同一画幅。无眼骨时由所选形态实际移动的顶点决定中心。
                head=center;distance=Mathf.Max(.002f,height/(2*Mathf.Tan(.5f*camera.fieldOfView*Mathf.Deg2Rad)));
            }else{
                distance=Mathf.Max(.12f,(Stage.MeasureActorBounds(actor.id,out var bounds)?bounds.size.y:1.7f)*.52f);
            }
            camera.nearClipPlane=Mathf.Clamp(distance*.04f,.0001f,.02f);
            camera.transform.SetPositionAndRotation(head+direction*distance,Quaternion.LookRotation(-direction,Vector3.up));
        }else camera.transform.SetPositionAndRotation(Stage.FilmCamera.transform.position,Stage.FilmCamera.transform.rotation);
        try{
            if(!before&&bindings.Count>0)Stage.PreviewFaceCapture(actor.id,source,bindings,seconds);
            DrawWristCamera(camera,target);
        }finally{
            // 恢复同一作品帧。导演此时保存、校样或取消，只会取到已确认的表情。
            EvaluateScene(Project,Frame);
        }
    }
}
