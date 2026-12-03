using System;
using System.Collections.Generic;
using System.Linq;
using UnityEngine;

public sealed partial class DirectorWorkbench
{
    StageProp heldProp;
    PropWear heldDraft;
    string heldOriginal,heldIssue,heldStart,heldEnd,heldRoll,heldGap,heldWeight;
    int heldFrame=-1,heldRevision;
    bool heldPoint,heldShowPoints=true;
    enum GripPick { None, Point, Tangent }
    GripPick heldPick;
    RenderTexture heldPicture;
    Camera heldCamera;
    bool heldClose,heldSourceReady;
    float heldAzimuth;
    SurfaceGripReport heldStatus;
    Vector3 heldThumb,heldIndex;
    bool heldTips,heldApplied;

    void CloseSurfaceGrip()
    {
        if(heldDraft!=null)m_RightScroll=Vector2.zero;
        heldProp=null;heldDraft=null;heldPick=GripPick.None;heldApplied=false;
        heldSourceReady=false;
        if(heldCamera!=null){Destroy(heldCamera.gameObject);heldCamera=null;}
        if(heldPicture!=null){RenderTexture.ReleaseTemporary(heldPicture);heldPicture=null;}
    }
    void OpenSurfaceGrip(StageProp prop,PropWear source)
    {
        CloseSurfaceGrip();m_RightScroll=Vector2.zero;heldClose=true;heldAzimuth=0;
        m_App.Seek(source!=null&&!source.Contains(Frame)?Mathf.Clamp(source.start,0,Last):Frame);
        m_ShowTrace=false;storyboardView=0;m_Place=Place.None;
        heldProp=prop;heldOriginal=source?.id;heldRevision=m_App.Revision;
        heldPoint=source!=null;heldIssue="";
        if(source!=null)heldDraft=JsonUtility.FromJson<PropWear>(JsonUtility.ToJson(source));
        else{
            var actor=Actor??P.actors.FirstOrDefault();
            string id=actor?.id??"",hand="RightHand";
            if(!m_App.Stage.TryWearAnchor(id,hand,out _)&&m_App.Stage.TryWearAnchor(id,"LeftHand",out _))hand="LeftHand";
            int end=Last;
            var occupied=(prop.wear??Enumerable.Empty<PropWear>()).Concat(m_App.GripsOnOtherProps(prop,id,hand));
            foreach(var cue in occupied)if(cue.start>Frame)end=Math.Min(end,cue.start-1);
            heldDraft=new PropWear{id=DirectorProject.Id(),surfaceGrip=true,actor=id,joint=hand,start=Frame,end=end,
                gripPose=m_App.Stage.GripFingerCount(id,hand=="LeftHand"?"Left":"Right")>0?"Hold":"Keep",gripWeight=.65f,palmGap=.002f};
        }
        heldStart=heldDraft.start.ToString(CI);heldEnd=heldDraft.end.ToString(CI);
        heldRoll=heldDraft.gripRoll.ToString("0.##",CI);heldGap=(heldDraft.palmGap*100).ToString("0.###",CI);
        heldWeight=heldDraft.gripWeight.ToString("0.##",CI);
        heldPick=heldPoint?GripPick.None:GripPick.Point;
        ReviewGripView();
    }
    void PrepareGripPicture()
    {
        if(heldPicture==null){
            int w=Mathf.Clamp(Mathf.RoundToInt(m_Film.width*m_UIScale),320,1440);
            heldPicture=RenderTexture.GetTemporary(w,Mathf.Max(1,Mathf.RoundToInt(w/P.Aspect)),24,RenderTextureFormat.ARGB32,RenderTextureReadWrite.sRGB);
        }
        if(heldCamera==null){
            var view=new GameObject("握点检查相机",typeof(Camera));view.hideFlags=HideFlags.HideAndDontSave;
            heldCamera=view.GetComponent<Camera>();heldCamera.enabled=false;
        }
    }
    void ReviewGripView()
    {
        heldSourceReady=false;
        if(heldPick==GripPick.None){ReviewSurfaceGrip();return;}
        heldFrame=Frame;heldApplied=false;
        if(!heldClose||Cam==null)return;
        try{
            PrepareGripPicture();
            heldSourceReady=m_App.DrawGripCloseUp(heldProp,heldCamera,heldPicture,heldAzimuth,null);
        }catch(Exception e){heldIssue=e.Message;}
    }
    bool ReadGripFields()
    {
        if(!int.TryParse(heldStart,out int start)||!int.TryParse(heldEnd,out int end)||start<0||end<start||end>Last){
            heldIssue="起止帧应在 0–"+Last+" 内，结束帧不早于开始帧。";return false;
        }
        bool Number(string s,out float v)=>float.TryParse(s,System.Globalization.NumberStyles.Float,CI,out v)&&!float.IsNaN(v)&&!float.IsInfinity(v);
        if(!Number(heldRoll,out var roll)||!Number(heldGap,out var gap)||gap<0||!Number(heldWeight,out var weight)||weight<0||weight>1){
            heldIssue="请填写有效的绕角、非负间隙和 0–1 的握型强度。";return false;
        }
        heldDraft.start=start;heldDraft.end=end;heldDraft.gripRoll=roll;heldDraft.palmGap=gap*.01f;heldDraft.gripWeight=weight;
        return true;
    }
    void ReviewSurfaceGrip()
    {
        heldFrame=Frame;heldIssue="";heldApplied=false;
        if(!heldPoint||heldPick!=GripPick.None||!ReadGripFields())return;
        if(!heldDraft.Contains(Frame)){heldIssue="当前帧在持握区间外。";return;}
        if(PropWear.Overlaps(heldProp,heldDraft.start,heldDraft.end,heldOriginal)){heldIssue="当前区间与此道具已有的穿戴重叠。";return;}
        if(m_App.GripsOnOtherProps(heldProp,heldDraft.actor,heldDraft.joint).Any(w=>w.start<=heldDraft.end&&w.end>=heldDraft.start)){
            heldIssue="这只手在该区间已握住另一件道具。";return;
        }
        try{
            PrepareGripPicture();
            heldApplied=m_App.PreviewSurfaceGrip(heldProp,heldOriginal,heldDraft,heldPicture,heldClose?heldCamera:null,heldAzimuth,out heldStatus,out heldTips,out heldThumb,out heldIndex);
            if(!heldApplied)heldIssue=string.IsNullOrEmpty(heldStatus.detail)?"这一帧由其他轨道控制，或演员缺少该手骨。":heldStatus.detail;
        }catch(Exception e){heldIssue=e.Message;}
    }
    void SurfaceGripInspector(DirectorDeskColumn c,StageProp prop)
    {
        var slots=prop.wear?.Where(w=>w.surfaceGrip).OrderBy(w=>w.start).ToArray()??Array.Empty<PropWear>();
        if(B(c.Row(30),slots.Length==0?"拿在手里":"拿在手里 · "+slots.Length+" 段",heldProp==prop)){
            if(heldProp==prop)CloseSurfaceGrip();
            else OpenSurfaceGrip(prop,slots.FirstOrDefault(w=>w.Contains(Frame))??slots.FirstOrDefault());
        }
        if(heldProp!=prop)return;
        if(P.actors.Count==0){MotionMessage(c,"先从左侧添加一位演员。");return;}
        if(heldFrame!=Frame)ReviewGripView();
        string Name(string id)=>P.actors.Find(a=>a.id==id)?.name??"演员缺失";
        if(slots.Length>0){
            foreach(var v in slots)if(B(c.Row(24),v.start+"–"+v.end+" 帧 · "+Name(v.actor),heldOriginal==v.id)&&heldOriginal!=v.id)OpenSurfaceGrip(prop,v);
            if(B(c.Row(26),"＋ 另建持握区间"))OpenSurfaceGrip(prop,null);
        }
        Choose(c,"由谁拿",heldDraft.actor,P.actors.Select(a=>a.id).ToArray(),Name,id=>{heldDraft.actor=id;ReviewSurfaceGrip();});
        var hands=c.Row(28);
        for(int i=0;i<2;i++){
            string hand=i==0?"LeftHand":"RightHand";
            if(B(Part(hands,i,2),i==0?"左手":"右手",heldDraft.joint==hand)&&heldDraft.joint!=hand){heldDraft.joint=hand;ReviewSurfaceGrip();}
        }
        if(!heldPoint||heldPick!=GripPick.None)MotionMessage(c,heldPick==GripPick.Tangent?"点道具表面第二处，指定从握点向哪边握。":"在画面中点选希望掌心贴住的位置。带把手的杯子可直接点杯把。");
        var view=c.Row(26);
        if(B(Part(view,0,3),heldClose?"握点近景":"拍摄机位",heldClose)){heldClose=!heldClose;ReviewGripView();}
        if(B(Part(view,1,3),"左转 45°")){heldClose=true;heldAzimuth-=45;ReviewGripView();}
        if(B(Part(view,2,3),"右转 45°")){heldClose=true;heldAzimuth+=45;ReviewGripView();}
        if(heldPoint){
            var r=c.Row(28);
            if(B(Part(r,0,2),"重选握点",heldPick==GripPick.Point)){heldPick=GripPick.Point;heldIssue="";ReviewGripView();}
            if(B(Part(r,1,2),"点第二处定向",heldPick==GripPick.Tangent)){heldPick=GripPick.Tangent;heldIssue="";ReviewGripView();}
            if(heldPick!=GripPick.None&&B(c.Row(25),"沿用已有握点和方向")){heldPick=GripPick.None;ReviewSurfaceGrip();}
        }
        if(heldApplied&&heldPick==GripPick.None)
        {
            Small(c,"掌面间隙 "+(heldStatus.gap*100).ToString("0.00")+" 厘米 · 已识别 "+heldStatus.fingers+" 指");
            Small(c,heldStatus.detail);
            if(B(c.Row(25),"显示掌心、握向和指尖标记",heldShowPoints))heldShowPoints=!heldShowPoints;
        }
        if(!string.IsNullOrEmpty(heldIssue))MotionMessage(c,heldIssue);
        var tools=c.Row(30);
        bool ready=GUI.enabled;GUI.enabled=ready&&heldPoint&&heldPick==GripPick.None;
        if(B(Part(tools,0,2),heldOriginal==null?"确认持握":"保存持握",false,true)&&ReadGripFields()){
            if(m_App.SetSurfaceWear(prop,heldOriginal,heldDraft,out var issue)){CloseSurfaceGrip();Remember("已保存持握区间");}
            else heldIssue=issue;
        }
        GUI.enabled=ready;
        if(B(Part(tools,1,2),"取消"))CloseSurfaceGrip();
        if(heldDraft==null)return;
        string side=heldDraft.joint=="LeftHand"?"Left":"Right";
        int fingers=m_App.Stage.GripFingerCount(heldDraft.actor,side);
        if(fingers>0){
            bool pinch=m_App.Stage.TryGetPinchTips(heldDraft.actor,side,out _,out _);
            Choose(c,"握型",heldDraft.gripPose,pinch?GripPresets:CurlPresets,GripTitle,v=>{heldDraft.gripPose=v;ReviewSurfaceGrip();});
        }else Small(c,"当前手缺少已映射指骨，可预览掌心贴合。");
        string Field(Rect r,string title,string current){
            Text(new Rect(r.x,r.y,r.width,17),title,m_Skin.Small);
            GUI.SetNextControlName("hand-grip-"+title);
            return GUI.TextField(new Rect(r.x,r.y+17,r.width,r.height-17),current,12,m_Skin.Field);
        }
        var range=c.Row(43);heldStart=Field(Part(range,0,2),"开始帧（含）",heldStart);heldEnd=Field(Part(range,1,2),"结束帧（含）",heldEnd);
        var paramsRow=c.Row(43);heldRoll=Field(Part(paramsRow,0,2),"绕法线 / 度",heldRoll);heldGap=Field(Part(paramsRow,1,2),"间隙 / 厘米",heldGap);
        if(fingers>0)heldWeight=Field(c.Row(43),"握型强度（0–1）",heldWeight);
        if(heldPoint&&B(c.Row(26),"试戴当前数值")){heldPick=GripPick.None;ReviewSurfaceGrip();}
        if(heldOriginal!=null&&B(c.Row(25),"删除此持握段")){
            string id=heldOriginal;Commit("删除持握段",()=>prop.wear.RemoveAll(w=>w.id==id));CloseSurfaceGrip();
        }
    }
    bool SurfaceGripViewport()
    {
        if(heldDraft==null||m_View!=View.Prop||Prop!=heldProp||Cam==null||!GUI.enabled)return false;
        var e=Event.current;
        if(heldPick==GripPick.None)
        {
            if(heldApplied&&heldFrame==Frame&&e.type==EventType.Repaint)
            {
                GUI.DrawTexture(m_Film,heldPicture,ScaleMode.StretchToFill,false);
                if(heldShowPoints)DrawGripMarks();
            }
            return true;
        }
        if(heldSourceReady&&e.type==EventType.Repaint)GUI.DrawTexture(m_Film,heldPicture,ScaleMode.StretchToFill,false);
        if(e.type==EventType.MouseDown&&e.button==0&&m_Film.Contains(e.mousePosition))
        {
            var pos=e.mousePosition;
            var ray=heldSourceReady?heldCamera.ViewportPointToRay(new Vector3((pos.x-m_Film.x)/m_Film.width,1-(pos.y-m_Film.y)/m_Film.height,0)):ViewRay(pos);e.Use();
            if(!m_App.TryPickSocketSurface(heldProp.id,ray,out var p,out var n)){heldIssue="没有点中这个道具，请点它的可见表面。";return true;}
            if(heldPick==GripPick.Point){
                heldDraft.gripPoint=p;heldDraft.gripNormal=n.normalized;
                Vector3 along=Mathf.Abs(Vector3.Dot(heldDraft.gripNormal,Vector3.up))<.95f?Vector3.up:Vector3.forward;
                heldDraft.gripTangent=Vector3.ProjectOnPlane(along,heldDraft.gripNormal).normalized;
                heldPoint=true;
            }else{
                var along=Vector3.ProjectOnPlane(p-heldDraft.gripPoint,heldDraft.gripNormal);
                if(along.sqrMagnitude<1e-10f){heldIssue="这点与握点重合，请沿表面点得远一些。";return true;}
                heldDraft.gripTangent=along.normalized;
            }
            heldPick=GripPick.None;ReviewSurfaceGrip();
        }
        return true;
    }
    void DrawGripMarks()
    {
        bool Pixel(Vector3 p,out Vector2 mark){
            var camera=heldClose?heldCamera:Cam;
            var v=camera.WorldToViewportPoint(p);mark=new Vector2(m_Film.x+v.x*m_Film.width,m_Film.y+(1-v.y)*m_Film.height);
            return v.z>camera.nearClipPlane&&m_Film.Contains(mark);
        }
        void Cross(Vector3 p,Color color,float s){
            if(!Pixel(p,out var v))return;
            Fill(new Rect(v.x-s,v.y-1,s*2+1,2),color);Fill(new Rect(v.x-1,v.y-s,2,s*2+1),color);
        }
        if(Pixel(heldStatus.propPoint,out var from)&&Pixel(heldStatus.propPoint+heldStatus.propTangent*.045f,out var to))
            Segment(from,to,2,DirectorWorkbenchSkin.Gold);
        Cross(heldStatus.propPoint,DirectorWorkbenchSkin.Gold,6);Cross(heldStatus.palmPoint,DirectorWorkbenchSkin.Accent,3);
        if(heldTips){Cross(heldThumb,new Color(.75f,.85f,1),3);Cross(heldIndex,new Color(.75f,.85f,1),3);}
    }
}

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
