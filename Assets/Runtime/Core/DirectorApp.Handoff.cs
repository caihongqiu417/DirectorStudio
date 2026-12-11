using System;
using System.Linq;
using UnityEngine;


public sealed partial class DirectorApp
{
    internal string HandoffHolder(StageProp prop,int frame)
    {
        var previous=Project.handoffs?.Where(q=>q.prop==prop.id && q.carryStart<=frame &&
            (q.carryEnd<0 || frame<q.carryEnd)).OrderByDescending(q=>q.frame);
        if(previous!=null)foreach(var q in previous)
            if(Stage.TryGetContact(q.id,out var state)&&!string.IsNullOrEmpty(state.owner))return state.owner;
        return PropWear.At(prop,frame)?.actor;
    }

    internal PropHandoff MakeHandoff(StageProp prop,string giver,string receiver,int start)
    {
        // 一次预演从播放头开始。默认伸手约三分之二秒、松手半秒，进时间线后可分别改帧。
        int approach=Math.Max(2,Mathf.RoundToInt(Project.fps*2f/3f));
        var cue=new PropHandoff{id=DirectorProject.Id(),prop=prop.id,giver=giver,receiver=receiver,carryStart=start,
            frame=start+approach,approach=approach,release=Math.Max(2,Mathf.RoundToInt(Project.fps*.5f)),
            bodyWeight=1,stepToReach=true,separateGrips=true,followHolderRotation=true};
        var held=PropWear.At(prop,start);
        string fixedHand=held?.actor==giver && (held.joint=="LeftHand"||held.joint=="RightHand")?held.joint.Replace("Hand",""):null;
        Vector3 separation=Vector3.zero;float nearest=float.PositiveInfinity;
        foreach(string a in new[]{"Right","Left"})foreach(string b in new[]{"Left","Right"}){
            if(fixedHand!=null&&a!=fixedHand || !Stage.TryGetHandPoint(giver,a,out var first)||!Stage.TryGetHandPoint(receiver,b,out var second))continue;
            float d=(second-first).sqrMagnitude;
            if(d>=nearest)continue;
            nearest=d;cue.giverHand=a;cue.receiverHand=b;separation=second-first;
        }
        if(float.IsPositiveInfinity(nearest))throw new InvalidOperationException("请先在演员映射中配好双方的手臂和手腕。");
        if(!PropBounds(prop.id,out var bounds))throw new InvalidOperationException("找不到道具的可见表面。");
        if(Stage.GetActorPosition(giver,out var source)&&Stage.GetActorPosition(receiver,out var target) &&
            Vector3.ProjectOnPlane(target-source,Vector3.up).sqrMagnitude>.001f)
            separation=Vector3.ProjectOnPlane(target-source,Vector3.up);
        Vector3 axis=separation.sqrMagnitude>.000001f?separation.normalized:Stage.FilmCamera.transform.right;
        float distance=bounds.extents.magnitude+.05f;
        // 从两边射到道具的真实三角面。空心物件中心的射线可能穿洞，改试可见子件的中心。
        bool Pair(Vector3 center){
            return TryPickSocketSurface(prop.id,new Ray(center-axis*distance,axis),out cue.gripLocal,out cue.giverGripNormal) &&
                   TryPickSocketSurface(prop.id,new Ray(center+axis*distance,-axis),out cue.receiverGripLocal,out cue.receiverGripNormal) &&
                   cue.receiverGripLocal!=cue.gripLocal;
        }
        bool found=Pair(bounds.center);
        if(!found)foreach(var r in scenery.PropTransform(prop.id).GetComponentsInChildren<MeshRenderer>()){
            if(r.enabled && Pair(r.bounds.center)){found=true;break;}
        }
        if(!found)throw new InvalidOperationException("没有找到两侧握面。请给道具选择另一对可接近的表面，或调整道具朝向再试。");
        if(held?.actor==giver && held.surfaceGrip){
            cue.gripLocal=held.gripPoint;cue.giverGripNormal=held.gripNormal;
            cue.giverGripPose=held.gripPose;cue.giverGripWeight=held.gripWeight;
        }
        return cue;
    }

    internal ContactReport DrawHandoffPreview(DirectorProject draft,PropHandoff cue,int sample,Camera monitor,
        RenderTexture picture,int angle,bool hands)
    {
        // 临时作品与正式作品共用角色和道具，只多一条交接。观察相机不会参与角色眼神或交接求解。
        try{
            EvaluateScene(draft,sample);
            Stage.TryGetContact(cue.id,out var state);
            var shot=Stage.FilmCamera;monitor.CopyFrom(shot);monitor.enabled=false;monitor.targetTexture=null;
            monitor.usePhysicalProperties=false;monitor.orthographic=false;monitor.fieldOfView=36;
            monitor.aspect=(float)picture.width/picture.height;
            if(Stage.GetActorBounds(cue.giver,out var bounds)&&Stage.GetActorBounds(cue.receiver,out var other)){
                bounds.Encapsulate(other);
                if(hands&&Stage.TryGetHandPoint(cue.giver,cue.giverHand,out var a)&&Stage.TryGetHandPoint(cue.receiver,cue.receiverHand,out var b)){
                    bounds=new Bounds(a,new Vector3(.24f,.24f,.24f));bounds.Encapsulate(new Bounds(b,new Vector3(.24f,.24f,.24f)));
                    if(PropBounds(cue.prop,out var item))bounds.Encapsulate(item);
                }
                float distance=Mathf.Max(.15f,bounds.extents.magnitude)/Mathf.Sin(monitor.fieldOfView*.5f*Mathf.Deg2Rad);
                Vector3 view=Quaternion.AngleAxis(angle,Vector3.up)*shot.transform.forward;
                monitor.transform.SetPositionAndRotation(bounds.center-view*distance,Quaternion.LookRotation(view));
                monitor.nearClipPlane=Mathf.Clamp(distance*.01f,.001f,.05f);monitor.focusDistance=distance;
            }
            DrawWristCamera(monitor,picture);
            return state;
        }finally{EvaluateScene(Project,Frame);}
    }

    internal void SaveHandoff(PropHandoff cue)
    {
        Edit("编排双人交接",()=>{
            Project.duration=Math.Max(Project.duration,cue.frame+cue.release+1);
            if(Project.handoffs==null)Project.handoffs=new System.Collections.Generic.List<PropHandoff>();
            Project.handoffs.Add(cue);
        });
    }
}
