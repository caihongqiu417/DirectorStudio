using UnityEngine;

public sealed partial class DirectorWorkbench
{
    bool m_CameraMenu,m_Thirds,m_SafeGuides,m_CameraDragged,m_Following;
    int m_CameraButton=-1,m_CameraFrame,m_CameraControl;
    Vector2 m_CameraMouse;Vector3 m_Eye,m_Forward,m_ViewRight,m_ViewUp,m_FocalPoint,m_StartAim,m_StartingOffset;
    float m_AimDistance,m_MetersPerPixel;
    FilmShot m_CameraShot;CameraKey m_CameraKey;
    readonly CameraKey m_SampledCamera=new CameraKey();

    void CameraGuides(Rect foot)
    {
        if(Event.current.type==EventType.Repaint){
            var color=new Color(1,1,1,.44f);
            if(m_Thirds)for(int i=1;i<=2;i++){
                Fill(new Rect(m_Film.x+i*m_Film.width/3,m_Film.y,1,m_Film.height),color);
                Fill(new Rect(m_Film.x,m_Film.y+i*m_Film.height/3,m_Film.width,1),color);}
            if(m_SafeGuides)foreach(float margin in new[]{.05f,.10f}){
                var r=new Rect(m_Film.x+margin*m_Film.width,m_Film.y+margin*m_Film.height,m_Film.width*(1-2*margin),m_Film.height*(1-2*margin));
                Fill(new Rect(r.x,r.y,r.width,1),color);Fill(new Rect(r.x,r.yMax-1,r.width,1),color);
                Fill(new Rect(r.x,r.y,1,r.height),color);Fill(new Rect(r.xMax-1,r.y,1,r.height),color);}
        }
        if(B(new Rect(foot.xMax-92,foot.y+1,86,25),"取景辅助",m_CameraMenu))m_CameraMenu=!m_CameraMenu;
        if(!m_CameraMenu)return;
        var panel=new Rect(foot.xMax-250,foot.y-86,247,84);Surface(panel);
        Text(new Rect(panel.x+8,panel.y+3,panel.width-12,30),"右键环绕 · 中键平移 · 滚轮推拉",m_Skin.Detail);
        if(B(new Rect(panel.x+8,panel.y+39,91,29),"三分线",m_Thirds))m_Thirds=!m_Thirds;
        if(B(new Rect(panel.x+105,panel.y+39,133,29),"安全框 90% / 80%",m_SafeGuides))m_SafeGuides=!m_SafeGuides;
        if(Event.current.isMouse&&panel.Contains(Event.current.mousePosition))Event.current.Use();
    }
    void SnapshotCamera()
    {
        if(m_App.Playing)m_App.TogglePlay();
        m_CameraFrame=Frame;m_CameraShot=P.ShotAt(Frame);StagePlayback.SampleCamera(m_CameraShot,Frame,m_SampledCamera);
        var cam=Cam;var t=cam.transform;m_Eye=t.position;m_Forward=t.forward;m_ViewRight=t.right;m_ViewUp=t.up;
        float focus=Mathf.Max(cam.nearClipPlane*2,cam.focusDistance);m_FocalPoint=m_Eye+m_Forward*focus;
        m_MetersPerPixel=Vector3.Distance(cam.ViewportToWorldPoint(new Vector3(0,0,focus)),cam.ViewportToWorldPoint(new Vector3(0,1,focus)))/m_Film.height;
        m_StartingOffset=m_SampledCamera.targetOffset;m_StartAim=m_SampledCamera.aim;m_Following=false;
        if(m_CameraShot!=null && m_App.Stage.TryCameraTarget(m_CameraShot.target,out var tracked)){
            m_Following=true;m_StartAim=tracked+m_StartingOffset;}
        m_AimDistance=Mathf.Max(.02f,Vector3.Dot(m_StartAim-m_Eye,m_Forward));m_CameraKey=null;
    }
    CameraKey EditViewKey()
    {
        if(m_CameraKey!=null)return m_CameraKey;
        if(m_CameraShot==null){m_CameraShot=new FilmShot{id=DirectorProject.Id(),name="镜头 "+(P.shots.Count+1),start=Frame};P.shots.Add(m_CameraShot);P.shots.Sort((a,b)=>a.start.CompareTo(b.start));}
        m_CameraKey=m_CameraShot.keys.Find(k=>k.frame==m_CameraFrame);
        if(m_CameraKey==null){
            var s=m_SampledCamera;m_CameraKey=new CameraKey{frame=m_CameraFrame,position=s.position,aim=s.aim,focal=s.focal,focus=s.focus,aperture=s.aperture,roll=s.roll,targetOffset=s.targetOffset,ease=s.ease};
            m_CameraShot.keys.Add(m_CameraKey);m_CameraShot.keys.Sort((a,b)=>a.frame.CompareTo(b.frame));
        }
        m_Shot=m_CameraShot.id;m_CamKey=m_CameraShot.keys.IndexOf(m_CameraKey);return m_CameraKey;
    }
    void Reframe(Vector3 position,Vector3 aim)
    {
        var key=EditViewKey();key.position=position;
        if(m_Following){key.targetOffset=m_StartingOffset+(aim-m_StartAim);}
        else key.aim=aim;
    }
    void ViewportCamera()
    {
        var e=Event.current;int control=GUIUtility.GetControlID(89072,FocusType.Passive);
        if(m_CameraButton<0){
            if(m_CameraControl!=0 && GUIUtility.hotControl==m_CameraControl)GUIUtility.hotControl=0;
            if(!GUI.enabled||Cam==null||m_App.Tracing||m_GrabActor!=null||GUIUtility.hotControl!=0||!m_Film.Contains(e.mousePosition))return;
            if(e.type==EventType.ScrollWheel && Mathf.Abs(e.delta.y)>.001f){
                SnapshotCamera();float step=(1-Mathf.Exp(Mathf.Clamp(e.delta.y*.065f,-2,2)))*Vector3.Distance(m_Eye,m_FocalPoint);
                step=Mathf.Min(step,Mathf.Max(0,m_AimDistance-2*Cam.nearClipPlane));
                if(Mathf.Abs(step)>.00001f)Commit("推拉摄影机",()=>EditViewKey().position=m_Eye+m_Forward*step);
                e.Use();return;
            }
            if(e.type==EventType.MouseDown && (e.button==1||e.button==2)){
                SnapshotCamera();m_CameraMouse=e.mousePosition;m_CameraButton=e.button;m_CameraControl=control;m_CameraDragged=false;
                GUIUtility.hotControl=control;e.Use();}
            return;
        }
        if(GUIUtility.hotControl!=m_CameraControl){FinishCameraGesture();return;}
        if(e.rawType==EventType.MouseUp && e.button==m_CameraButton){FinishCameraGesture();GUIUtility.hotControl=0;e.Use();return;}
        if(e.type!=EventType.MouseDrag)return;
        Vector2 delta=e.mousePosition-m_CameraMouse;
        if(!m_CameraDragged && delta.sqrMagnitude<9){e.Use();return;}
        if(!m_CameraDragged){m_App.BeginDrag(m_CameraButton==1?"环绕对焦点":"平移摄影机");m_CameraDragged=true;}
        if(m_CameraButton==2){var offset=(-m_ViewRight*delta.x+m_ViewUp*delta.y)*m_MetersPerPixel;Reframe(m_Eye+offset,m_StartAim+offset);}
        else{
            // 绕当前焦平面中心转动，以画幅为单位的拖动量与帧率无关。保留用户已设的滚转。
            var arm=m_Eye-m_FocalPoint;float radius=arm.magnitude;
            float azimuth=Mathf.Atan2(arm.x,arm.z)+delta.x/m_Film.width*Mathf.PI*2;
            float elevation=Mathf.Clamp(Mathf.Asin(Mathf.Clamp(arm.y/radius,-1,1))-delta.y/m_Film.height*Mathf.PI,-1.55334f,1.55334f);
            var offset=radius*new Vector3(Mathf.Sin(azimuth)*Mathf.Cos(elevation),Mathf.Sin(elevation),Mathf.Cos(azimuth)*Mathf.Cos(elevation));
            var eye=m_FocalPoint+offset;Reframe(eye,eye-offset.normalized*m_AimDistance);
        }
        m_App.PreviewDrag();e.Use();
    }
    void FinishCameraGesture()
    {
        if(m_CameraDragged){m_App.EndDrag();m_Drafts.Clear();Remember("已记录第 "+m_CameraFrame+" 帧的机位");}
        m_CameraButton=-1;m_CameraDragged=false;m_CameraKey=null;
    }
    void OnApplicationFocus(bool focused){if(!focused){if(m_CameraButton>=0)FinishCameraGesture();FinishGizmo();}}
}
