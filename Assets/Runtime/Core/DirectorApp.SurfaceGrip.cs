using System;
using System.Collections.Generic;
using System.Linq;
using UnityEngine;


public sealed partial class DirectorApp
{
    // 同一只手的表面持握互斥，其他手和腕部饰物仍可同时使用。
    internal IEnumerable<PropWear> GripsOnOtherProps(StageProp owner,string actor,string joint)
    {
        foreach(var prop in Project.props){
            if(prop==owner||prop.wear==null)continue;
            foreach(var cue in prop.wear)
                if(cue.surfaceGrip&&cue.actor==actor&&cue.joint==joint)yield return cue;
        }
    }
    internal bool DrawGripCloseUp(StageProp prop,Camera camera,RenderTexture picture,float azimuth,Vector3? grasp)
    {
        if(!PropBounds(prop.id,out var bounds))return false;
        Camera shot=Stage.FilmCamera;
        camera.CopyFrom(shot);camera.enabled=false;camera.targetTexture=null;
        camera.rect=new Rect(0,0,1,1);camera.usePhysicalProperties=false;camera.orthographic=false;
        camera.fieldOfView=38;camera.aspect=(float)picture.width/picture.height;
        Vector3 direction=Quaternion.AngleAxis(azimuth,Vector3.up)*shot.transform.forward;
        if(Mathf.Abs(direction.y)>.9f)direction=new Vector3(direction.x,-.55f,direction.z).normalized;
        Vector3 center=bounds.center;float radius=Mathf.Max(.025f,bounds.extents.magnitude);
        if(grasp.HasValue){center=Vector3.Lerp(grasp.Value,center,Mathf.Min(.35f,.025f/radius));radius=Mathf.Clamp(radius*1.25f,.105f,.3f);}
        float halfFov=Mathf.Atan(Mathf.Tan(camera.fieldOfView*.5f*Mathf.Deg2Rad)*Mathf.Min(1,camera.aspect));
        float distance=1.12f*radius/Mathf.Sin(halfFov);
        camera.nearClipPlane=Mathf.Max(.001f,distance*.008f);
        camera.transform.SetPositionAndRotation(center-direction*distance,Quaternion.LookRotation(direction,Vector3.up));
        if(grasp.HasValue){DrawWristCamera(camera,picture);return true;}

        // 挑握点时单独显示选中道具，让藏在人物或桌面后的杯把也能选到。手部试戴仍显示整个现场。
        int layer=FreeMonitorLayer();
        var original=scenery.PropTransform(prop.id).GetComponentsInChildren<Renderer>()
            .Select(r=>r.gameObject).Distinct().ToDictionary(o=>o,o=>o.layer);
        try{
            foreach(var pair in original)pair.Key.layer=layer;
            camera.cullingMask=1<<layer;camera.clearFlags=CameraClearFlags.SolidColor;
            camera.backgroundColor=new Color(.10f,.13f,.15f);
            DrawWristCamera(camera,picture);return true;
        }finally{foreach(var pair in original)pair.Key.layer=pair.Value;}
    }
    internal bool PreviewSurfaceGrip(StageProp prop,string existing,PropWear draft,RenderTexture picture,
        Camera closeUp,float azimuth,
        out SurfaceGripReport report,out bool tips,out Vector3 thumb,out Vector3 index)
    {
        // 单次相机预览借用一份区间列表。恢复作品和本帧可见姿势后，其他面板、保存和撤销只会看到已确认的数据。
        var saved=prop.wear;
        var trial=saved==null?new List<PropWear>():new List<PropWear>(saved);
        trial.RemoveAll(v=>v.id==existing);trial.Add(draft);
        try{
            prop.wear=trial;EvaluateScene(Project,Frame);
            bool present=Stage.TrySurfaceGrip(prop.id,out report);
            tips=Stage.TryGetPinchTips(draft.actor,draft.joint=="LeftHand"?"Left":"Right",out thumb,out index);
            if(!present||!report.applied)return false;
            if(closeUp!=null)return DrawGripCloseUp(prop,closeUp,picture,azimuth,report.propPoint);
            DrawWristCamera(Stage.FilmCamera,picture);return true;
        }finally{prop.wear=saved;EvaluateScene(Project,Frame);}
    }
}
