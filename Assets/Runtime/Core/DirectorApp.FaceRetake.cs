using System.Collections.Generic;
using System.Linq;
using UnityEngine;

/* 导演在一条实录曲线内改时机和幅度。区间两端固定，外面的样本和其余表情沿用原值。 */
internal static class FaceRetake
{
    internal static List<FaceCaptureKey> Adjust(FaceCaptureSpan source,int first,int last,int from,int to,float delta)
    {
        var keys=new List<FaceCaptureKey>(source.keys.Count+last-first+1);
        keys.AddRange(source.keys.Where(k=>k.frame<first));
        // 单帧窗口允许直接改变端点。保留紧邻的原值，避免稀疏源键在区间外重新插值。
        if(first>source.start&&(keys.Count==0||keys[keys.Count-1].frame<first-1))
            keys.Add(new FaceCaptureKey{frame=first-1,value=source.RawSample(first-1)});
        for(int f=first;f<=last;f++){
            float at=f,amount=0;
            if(first==last || f==to){at=from;amount=1;}
            else if(f<to){
                float t=Mathf.InverseLerp(first,to,f);
                at=Mathf.Lerp(first,from,t);amount=Mathf.SmoothStep(0,1,t);
            }else{
                float t=Mathf.InverseLerp(to,last,f);
                at=Mathf.Lerp(from,last,t);amount=1-Mathf.SmoothStep(0,1,t);
            }
            keys.Add(new FaceCaptureKey{frame=f,value=Mathf.Clamp01(source.RawSample(at)+delta*amount)});
        }
        if(last<source.end&&!source.keys.Exists(k=>k.frame==last+1))
            keys.Add(new FaceCaptureKey{frame=last+1,value=source.RawSample(last+1)});
        keys.AddRange(source.keys.Where(k=>k.frame>last));
        return keys;
    }
}


public sealed partial class DirectorApp
{
    internal List<Texture2D> CaptureFaceProof(string actorId,string target,FaceCaptureSpan before,int[] frames,bool close)
    {
        var original=JsonUtility.FromJson<DirectorProject>(JsonUtility.ToJson(Project));
        var actor=original.actors.Find(a=>a.id==actorId);
        var spans=actor.faceCurves.Find(c=>c.target==target).spans;
        spans[spans.FindIndex(s=>s.id==before.id)]=before;
        var cam=Stage.FilmCamera;
        Vector3 center=Vector3.zero;float height=0;
        bool framed=close&&Stage.FaceReviewBounds(actorId,target,Project.Aspect,out center,out height);
        float lens=cam.focalLength;
        float gate=Mathf.Max(1,Mathf.Min(cam.sensorSize.y,cam.sensorSize.x/Project.Aspect));
        float distance=Mathf.Max(cam.nearClipPlane*3,height*lens/gate);
        var direction=center-cam.transform.position;
        if(direction.sqrMagnitude<.000001f)direction=cam.transform.forward;
        var rotation=Quaternion.LookRotation(direction,cam.transform.up);
        var position=center-rotation*Vector3.forward*distance;
        return CaptureMonitors(frames.Length*2,544,440,i=>{
            EvaluateScene(i<frames.Length?original:Project,frames[i%frames.Length]);
            if(framed){
                // 两排共用打开对照时的临时机位。CaptureMonitors 退出后会按作品机位重新求值。
                cam.transform.SetPositionAndRotation(position,rotation);cam.focalLength=lens;cam.focusDistance=distance;
                cam.nearClipPlane=Mathf.Clamp(distance*.05f,.0005f,.05f);
            }
        });
    }
}

public sealed partial class StagePlayback
{
    internal bool FaceReviewBounds(string actorId,string target,float aspect,out Vector3 center,out float height)
    {
        center=Vector3.zero;height=0;
        return actors.TryGetValue(actorId,out var actor)&&actor.FaceReviewBounds(target,aspect,out center,out height);
    }

    sealed partial class ActorView
    {
        internal bool FaceReviewBounds(string target,float aspect,out Vector3 center,out float height)
        {
            center=Vector3.zero;height=0;
            if(leftEye&&rightEye){
                float width=Vector3.Distance(leftEye.position,rightEye.position);
                if(width>.00001f){
                    // 用模型自身的眼距取全脸，留出眉顶和下巴；竖画幅另外保证双眼的横向空间。
                    center=(leftEye.position+rightEye.position)*.5f-root.transform.up*(.48f*width);
                    height=width*Mathf.Max(4.5f,3.5f/aspect);
                    return true;
                }
            }
            CaptureTargets();
            if(!captureGroups.TryGetValue(target,out var group))return false;
            bool found=false;var bounds=new Bounds();var baked=new Mesh();
            try{
                foreach(var ch in group.channels){
                    var skin=ch.renderer;var mesh=skin.sharedMesh;
                    if(!mesh.isReadable||!skin.enabled)continue;
                    int last=mesh.GetBlendShapeFrameCount(ch.shape)-1;if(last<0)continue;
                    var offsets=new Vector3[mesh.vertexCount];
                    mesh.GetBlendShapeFrameVertices(ch.shape,last,offsets,null,null);
                    float peak=0;foreach(var d in offsets)peak=Mathf.Max(peak,d.sqrMagnitude);
                    if(peak<=0)continue;
                    skin.BakeMesh(baked,false);var vertices=baked.vertices;
                    for(int i=0;i<vertices.Length;i++){
                        // 小于最大位移十分之一的点忽略，防止导出残留的微小偏移包住整个身体。
                        if(offsets[i].sqrMagnitude<peak*.01f)continue;
                        var world=skin.transform.TransformPoint(vertices[i]);
                        if(found)bounds.Encapsulate(world);else{bounds=new Bounds(world,Vector3.zero);found=true;}
                    }
                }
            }finally{UnityEngine.Object.Destroy(baked);}
            if(!found)return false;
            center=bounds.center;height=Mathf.Max(.001f,bounds.size.magnitude*1.75f/Mathf.Min(1,aspect));
            return true;
        }
    }
}
