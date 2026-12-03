using System;
using UnityEngine;

public sealed partial class DirectorWorkbench
{
    bool wristOpen,wristDragging;
    string wristSide="Right",wristMessage="";
    WristPoseDraft wristDraft;
    RenderTexture wristPicture;
    int wristControl;
    Plane wristPlane;
    Vector3 wristGrabOffset;
    void EndWrist()
    {
        if(wristDragging&&GUIUtility.hotControl==wristControl)GUIUtility.hotControl=0;
        wristDragging=false;wristDraft=null;wristOpen=false;
        if(wristPicture!=null){RenderTexture.ReleaseTemporary(wristPicture);wristPicture=null;}
    }
    void BeginWrist(CastActor actor,string side)
    {
        EndWrist();wristOpen=true;wristSide=side;wristMessage="";
        try{wristDraft=m_App.BeginWristPose(actor,side);}
        catch(Exception e){wristMessage=e.Message;}
    }
    void ReviewWrist(Vector3 target,float swivel)
    {
        try{
            if(wristPicture==null){
                int w=Mathf.Clamp(Mathf.RoundToInt(m_Film.width*m_UIScale),240,1440);
                int h=Mathf.Max(1,Mathf.RoundToInt(w/P.Aspect));
                wristPicture=RenderTexture.GetTemporary(w,h,24,RenderTextureFormat.ARGB32,RenderTextureReadWrite.sRGB);
            }
            m_App.PreviewWristPose(wristDraft,target,Mathf.Clamp(swivel,-170,170),wristPicture);
            wristMessage=wristDraft.Reached?"":"手腕够不到标记，请向肩部收近。";
        }catch(Exception e){EndWrist();wristMessage=e.Message;Remember(e.Message);}
    }
    bool WristControls(DirectorDeskColumn c,CastActor actor)
    {
        if(B(c.Row(29),"在视口摆手腕",wristOpen)){
            if(wristOpen)EndWrist();else BeginWrist(actor,wristSide);
        }
        if(!wristOpen)return false;
        var row=c.Row(27);
        if(B(Part(row,0,2),"左手",wristSide=="Left"))BeginWrist(actor,"Left");
        if(B(Part(row,1,2),"右手",wristSide=="Right"))BeginWrist(actor,"Right");
        var draft=wristDraft;
        if(draft!=null){
            Small(c,"拖动画面中的腕点。");
            Small(c,"镜头前后方向用下方按钮调整。");
            row=c.Row(27);
            if(B(Part(row,0,2),"近 5 厘米"))ReviewWrist(draft.target-Cam.transform.forward*.05f,draft.swivel);
            if(B(Part(row,1,2),"远 5 厘米"))ReviewWrist(draft.target+Cam.transform.forward*.05f,draft.swivel);
            row=c.Row(27);
            if(B(Part(row,0,2),"肘弯 −15°"))ReviewWrist(draft.target,draft.swivel-15);
            if(B(Part(row,1,2),"肘弯 +15°"))ReviewWrist(draft.target,draft.swivel+15);
            float depth=Vector3.Dot(draft.target-draft.originalWrist,Cam.transform.forward)*100;
            Small(c,"镜头深度 "+depth.ToString("+0.0;-0.0;0")+" 厘米　肘弯 "+draft.swivel.ToString("0")+"°");
            if(draft.key!=null){
                Small(c,"腕点距标记 "+(draft.error*100).ToString("0.0")+" 厘米");
                if(draft.Reached&&B(c.Row(29),"写入当前帧姿势",false,true)){
                    try{m_App.ApplyWristPose(draft);EndWrist();SelectPose(actor,draft.key);Remember("已写入上臂与前臂姿势，可撤销。");}
                    catch(Exception e){wristMessage=e.Message;}
                }
                if(B(c.Row(25),"重置这次调整"))BeginWrist(actor,wristSide);
            }
        }
        if(wristMessage.Length>0)for(int i=0;i<wristMessage.Length;i+=15)Small(c,wristMessage.Substring(i,Math.Min(15,wristMessage.Length-i)));
        if(B(c.Row(26),"退出摆腕"))EndWrist();
        return true;
    }

    // 视口鼠标坐标先投到与片门平行的平面。相机固定时，水平或垂直拖动不会暗中改变深度。
    bool WristViewport()
    {
        if(wristDraft==null||m_View!=View.Cast||m_Tab!="姿势"||m_App.Playing||!GUI.enabled||Cam==null)return false;
        var d=wristDraft;var e=Event.current;
        wristControl=GUIUtility.GetControlID(0x537241,FocusType.Passive);
        bool ProjectPoint(Vector3 p,out Vector2 pixel){
            var v=Cam.WorldToViewportPoint(p);
            pixel=new Vector2(m_Film.x+v.x*m_Film.width,m_Film.y+(1-v.y)*m_Film.height);
            return v.z>Cam.nearClipPlane&&m_Film.Contains(pixel);
        }
        bool showWrist=ProjectPoint(d.wrist,out var wrist);
        bool showGoal=ProjectPoint(d.target,out var target);
        if(e.type==EventType.Repaint){
            if(wristPicture!=null&&d.key!=null)GUI.DrawTexture(m_Film,wristPicture,ScaleMode.StretchToFill,false);
            var tint=d.Reached?DirectorWorkbenchSkin.Gold:new Color(1,.43f,.33f);
            if(ProjectPoint(d.shoulder,out var shoulder)&&ProjectPoint(d.elbow,out var elbow)){
                Segment(shoulder,elbow,2,DirectorWorkbenchSkin.Accent);
                if(showWrist)Segment(elbow,wrist,2,DirectorWorkbenchSkin.Accent);
                Fill(new Rect(elbow.x-3,elbow.y-3,6,6),DirectorWorkbenchSkin.Accent);
            }
            if(showWrist){Fill(new Rect(wrist.x-6,wrist.y-6,12,12),DirectorWorkbenchSkin.Accent);
                Fill(new Rect(wrist.x-3,wrist.y-3,6,6),DirectorWorkbenchSkin.Well);}
            if(showGoal){
                Fill(new Rect(target.x-9,target.y-1,18,2),tint);Fill(new Rect(target.x-1,target.y-9,2,18),tint);
                if(!d.Reached&&showWrist)Segment(wrist,target,1.7f,tint);
            }
        }
        if(e.type==EventType.MouseDown&&e.button==0&&m_Film.Contains(e.mousePosition)&&
           ((showGoal&&(e.mousePosition-target).sqrMagnitude<=18*18)||(showWrist&&(e.mousePosition-wrist).sqrMagnitude<=18*18))){
            wristPlane=new Plane(Cam.transform.forward,d.target);var ray=ViewRay(e.mousePosition);
            if(wristPlane.Raycast(ray,out float distance)){
                wristGrabOffset=d.target-ray.GetPoint(distance);wristDragging=true;GUIUtility.hotControl=wristControl;e.Use();
            }
        }else if(wristDragging&&e.type==EventType.MouseDrag){
            var ray=ViewRay(e.mousePosition);if(wristPlane.Raycast(ray,out float distance))ReviewWrist(ray.GetPoint(distance)+wristGrabOffset,d.swivel);
            e.Use();
        }else if(wristDragging&&e.rawType==EventType.MouseUp){
            wristDragging=false;GUIUtility.hotControl=0;e.Use();
        }
        return true;
    }
}
