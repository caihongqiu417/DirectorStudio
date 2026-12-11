using System;
using System.Collections.Generic;
using UnityEngine;

public sealed partial class DirectorApp
{
    /* 临时作品保留当前表演、场景、灯和摄影机目标。确认前工程对象和撤销栈都不写入。 */
    internal List<Texture2D> PhotographCastComparison(string actorId,string candidate,ImportedActorSettings preset,float yaw)
    {
        if(Exporting || Tracing)throw new InvalidOperationException("请在导出结束后打开试镜。");
        StopPlayback();
        var preview=JsonUtility.FromJson<DirectorProject>(JsonUtility.ToJson(Project));
        FilmCastPreset.Register(preview,preset);
        preview.actors.Find(a=>a.id==actorId).asset=candidate;

        EvaluateScene(Project,Frame);
        Stage.GetActorFacing(actorId,out var front,out _);
        var direction=Quaternion.Euler(0,yaw,0)*Vector3.ProjectOnPlane(front,Vector3.up).normalized;
        var camera=Stage.FilmCamera;
        var rotation=Quaternion.LookRotation(-direction,Vector3.up);
        const float focal=65;
        // 方形近景留出每边 6% 的余量。slope 表示在这个余量内，每退后一米可容纳的半幅宽度。
        float slope=.88f*Mathf.Min(camera.sensorSize.x,camera.sensorSize.y)/(2*focal);
        var currentFrame=CastFaceFrame(actorId,rotation,slope);
        // 保留原来的演员实例，关闭试镜后镜头与其他面板继续引用原骨架。
        var resume=Stage.HoldCastForAudition(actorId);
        void RestoreCast(){
            if(resume!=null){resume();resume=null;}
            Stage.Prepare(Project);
        }
        bool restored=false;
        try{
            Stage.Prepare(preview);EvaluateScene(preview,Frame);
            var candidateFrame=CastFaceFrame(actorId,rotation,slope);
            var lower=Vector2.Min(currentFrame.lower,candidateFrame.lower);
            var upper=Vector2.Max(currentFrame.upper,candidateFrame.upper);
            // 沿固定镜位后退到两副头部都能放下为止；若宽度限制了构图，把多出的高度留给肩颈。
            float cameraZ=-Mathf.Max(upper.x-lower.x,upper.y-lower.y)/(2*slope);
            var position=rotation*new Vector3((lower.x+upper.x)*.5f,upper.y+cameraZ*slope,cameraZ);
            float distance=(currentFrame.depth+candidateFrame.depth)*.5f-cameraZ;
            // 先拍已装入的候选，再切回原演员拍 A。两次使用相同位置、焦距和灯光。
            var photos=CaptureMonitors(2,800,800,i=>{
                if(i==1){RestoreCast();EvaluateScene(Project,Frame);restored=true;}
                camera.transform.SetPositionAndRotation(position,rotation);
                camera.focalLength=focal;camera.focusDistance=distance;camera.aperture=11;
                camera.nearClipPlane=Mathf.Clamp(distance*.02f,.001f,.04f);
            },1);
            photos.Reverse();return photos;
        }finally{
            if(!restored){RestoreCast();Evaluate();}
        }
    }

    (Vector2 lower,Vector2 upper,float depth) CastFaceFrame(string id,Quaternion rotation,float slope)
    {
        Vector3 center;
        float height;
        if(!Stage.FaceReviewBounds(id,"",1,out center,out height)){
            if(!Stage.TryGetPoseJoint(id,"Head",out var head,out _) || !Stage.MeasureActorBounds(id,out var visible))
                throw new InvalidOperationException("这位演员缺少可用于取景的眼骨或头骨，请先在「素材通道与映射」指定头骨。");
            height=Mathf.Max(.03f,visible.size.y*.23f);
            center=head+Vector3.up*visible.size.y*.046f;
        }
        return Stage.MeasuredCastHead(id,center,height,rotation,slope);
    }
}

public sealed partial class StagePlayback
{
    internal (Vector2 lower,Vector2 upper,float depth) MeasuredCastHead(string id,Vector3 center,float height,Quaternion cameraRotation,float slope)
    {
        var view=actors[id];
        var toCamera=Quaternion.Inverse(cameraRotation);
        var middle=toCamera*center;
        var faceCenter=new Vector2(middle.x,middle.y);
        var halfFace=new Vector2(height*.38f,height*.5f);
        var lower=faceCenter-halfFace+Vector2.one*(middle.z*slope);
        var upper=faceCenter+halfFace-Vector2.one*(middle.z*slope);
        float radius=height*.95f;
        var points=new List<Vector3>();
        var baked=new Mesh();
        try{
            foreach(var renderer in view.visible){
                if(!renderer.enabled || !renderer.gameObject.activeInHierarchy)continue;
                Mesh source;
                if(renderer is SkinnedMeshRenderer skin){skin.BakeMesh(baked,false);source=baked;}
                else{var filter=renderer.GetComponent<MeshFilter>();source=filter==null?null:filter.sharedMesh;}
                if(!source || !source.isReadable)continue;
                source.GetVertices(points);
                var world=renderer.localToWorldMatrix;
                foreach(var p in points){
                    var q=toCamera*world.MultiplyPoint3x4(p);
                    var dx=q.x-middle.x;var dz=q.z-middle.z;
                    // 下巴已由脸框覆盖。测量上半脸周围真实的发顶和帽沿，按各顶点深度求四条取景边。
                    if(q.y<middle.y || dx*dx+dz*dz>radius*radius)continue;
                    var point=new Vector2(q.x,q.y);var depth=Vector2.one*(slope*q.z);
                    lower=Vector2.Min(lower,point+depth);upper=Vector2.Max(upper,point-depth);
                }
            }
        }finally{Destroy(baked);}
        return (lower,upper,middle.z);
    }
    internal Action HoldCastForAudition(string id)
    {
        var original=actors[id];
        actors.Remove(id);original.root.SetActive(false);
        return ()=>{
            if(actors.TryGetValue(id,out var candidate))candidate.Dispose();
            actors[id]=original;original.root.SetActive(true);
        };
    }
}

