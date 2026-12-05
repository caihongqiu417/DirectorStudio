using System;
using UnityEngine;

public sealed partial class DirectorWorkbench
{
    bool limbOpen,limbDragging,limbFoot;
    string limbSide="Right",limbMessage="";
    LimbPoseDraft limbDraft;
    RenderTexture limbPicture;
    int limbControl;
    Plane limbPlane;
    Vector3 limbGrabOffset;
    void EndLimb()
    {
        if(limbDragging&&GUIUtility.hotControl==limbControl)GUIUtility.hotControl=0;
        limbDragging=false;limbDraft=null;limbOpen=false;
        if(limbPicture!=null){RenderTexture.ReleaseTemporary(limbPicture);limbPicture=null;}
    }
    void BeginLimb(CastActor actor,string side,bool foot)
    {
        EndLimb();limbOpen=true;limbSide=side;limbFoot=foot;limbMessage="";
        try{limbDraft=m_App.BeginLimbPose(actor,side,foot);}
        catch(Exception e){limbMessage=e.Message;}
    }
    void ReviewLimb(Vector3 target,float swivel)
    {
        try{
            if(limbPicture==null){
                int w=Mathf.Clamp(Mathf.RoundToInt(m_Film.width*m_UIScale),240,1440);
                int h=Mathf.Max(1,Mathf.RoundToInt(w/P.Aspect));
                limbPicture=RenderTexture.GetTemporary(w,h,24,RenderTextureFormat.ARGB32,RenderTextureReadWrite.sRGB);
            }
            m_App.PreviewLimbPose(limbDraft,target,Mathf.Clamp(swivel,-170,170),limbPicture);
            limbMessage=limbDraft.Reached?"":"末端够不到标记，请收近目标或调整约束。";
        }catch(Exception e){EndLimb();limbMessage=e.Message;Remember(e.Message);}
    }
    bool LimbControls(DirectorDeskColumn c,CastActor actor)
    {
        var rig=m_App.Stage.PoseRigForActor(actor.id);
        if(B(c.Row(29),"在视口拖动手脚",limbOpen)){
            if(limbOpen)EndLimb();
            else{
                if(rig!=null && !rig.HasLimb(limbSide,limbFoot))for(int i=0;i<4;i++){
                    string side=i%2==0?"Left":"Right";bool foot=i>=2;
                    if(rig.HasLimb(side,foot)){limbSide=side;limbFoot=foot;break;}
                }
                BeginLimb(actor,limbSide,limbFoot);
            }
        }
        if(!limbOpen)return false;
        var row=c.Row(27);
        for(int i=0;i<4;i++){
            string side=i%2==0?"Left":"Right";bool foot=i>=2;
            bool available=rig!=null && rig.HasLimb(side,foot),enabled=GUI.enabled;
            GUI.enabled=enabled&&available;
            if(B(Part(row,i,4),(side=="Left"?"左":"右")+(foot?"脚":"手"),limbFoot==foot&&limbSide==side))
                BeginLimb(actor,side,foot);
            GUI.enabled=enabled;
        }
        var draft=limbDraft;
        if(draft!=null){
            Small(c,"拖动腕点或踝点即可选中并摆放。");
            Small(c,"镜头前后方向用下方按钮调整。");
            row=c.Row(27);
            if(B(Part(row,0,2),"近 5 厘米"))ReviewLimb(draft.target-Cam.transform.forward*.05f,draft.swivel);
            if(B(Part(row,1,2),"远 5 厘米"))ReviewLimb(draft.target+Cam.transform.forward*.05f,draft.swivel);
            row=c.Row(27);
            if(B(Part(row,0,2),(limbFoot?"膝弯":"肘弯")+" −15°"))ReviewLimb(draft.target,draft.swivel-15);
            if(B(Part(row,1,2),(limbFoot?"膝弯":"肘弯")+" +15°"))ReviewLimb(draft.target,draft.swivel+15);
            float depth=Vector3.Dot(draft.target-draft.originalTip,Cam.transform.forward)*100;
            Small(c,"镜头深度 "+depth.ToString("+0.0;-0.0;0")+" 厘米　"+(limbFoot?"膝弯 ":"肘弯 ")+draft.swivel.ToString("0")+"°");
            if(draft.key!=null){
                Small(c,(limbFoot?"踝点距标记 ":"腕点距标记 ")+(draft.error*100).ToString("0.0")+" 厘米");
                if(draft.Reached&&B(c.Row(29),"写入当前帧姿势",false,true)){
                    try{m_App.ApplyLimbPose(draft);EndLimb();SelectPose(actor,draft.key);Remember("已写入姿势，可撤销。");}
                    catch(Exception e){limbMessage=e.Message;}
                }
                if(B(c.Row(25),"重置这次调整"))BeginLimb(actor,limbSide,limbFoot);
            }
        }
        if(limbMessage.Length>0)for(int i=0;i<limbMessage.Length;i+=15)Small(c,limbMessage.Substring(i,Math.Min(15,limbMessage.Length-i)));
        if(B(c.Row(26),"退出手脚定姿"))EndLimb();
        return true;
    }

    // 视口鼠标坐标先投到与片门平行的平面。相机固定时，水平或垂直拖动不会暗中改变深度。
    bool LimbViewport()
    {
        if(limbDraft==null||m_View!=View.Cast||m_Tab!="姿势"||m_App.Playing||!GUI.enabled||Cam==null)return false;
        var d=limbDraft;var e=Event.current;
        limbControl=GUIUtility.GetControlID(0x537241,FocusType.Passive);
        bool ProjectPoint(Vector3 p,out Vector2 pixel){
            var v=Cam.WorldToViewportPoint(p);
            pixel=new Vector2(m_Film.x+v.x*m_Film.width,m_Film.y+(1-v.y)*m_Film.height);
            return v.z>Cam.nearClipPlane&&m_Film.Contains(pixel);
        }
        bool showTip=ProjectPoint(d.tip,out var limb);
        bool showGoal=ProjectPoint(d.target,out var target);
        if(e.type==EventType.Repaint && limbPicture!=null && d.key!=null)GUI.DrawTexture(m_Film,limbPicture,ScaleMode.StretchToFill,false);
        // 先画其余三个可用末端。临近重叠时，已选中的抓点优先接收按下。
        var rig=m_App.Stage.PoseRigForActor(d.actor.id);
        string pickSide=null;bool pickFoot=false;float nearest=14*14;
        for(int i=0;i<4;i++){
            var side=(i%2==0)?"Left":"Right";bool foot=i>=2;
            if((side==d.side && foot==d.foot) || !rig.HasLimb(side,foot))continue;
            rig.LimbPoints(side,foot,out _,out _,out var tip);
            if(!ProjectPoint(tip,out var pt))continue;
            if(e.type==EventType.Repaint){Fill(new Rect(pt.x-4,pt.y-4,8,8),DirectorWorkbenchSkin.Accent);Fill(new Rect(pt.x-2,pt.y-2,4,4),DirectorWorkbenchSkin.Well);}
            float distance=(e.mousePosition-pt).sqrMagnitude;
            if(distance<nearest){nearest=distance;pickSide=side;pickFoot=foot;}
        }
        if(e.type==EventType.Repaint){
            var tint=d.Reached?DirectorWorkbenchSkin.Gold:new Color(1,.43f,.33f);
            if(ProjectPoint(d.root,out var rootPoint)&&ProjectPoint(d.bend,out var bendPoint)){
                Segment(rootPoint,bendPoint,2,DirectorWorkbenchSkin.Accent);
                if(showTip)Segment(bendPoint,limb,2,DirectorWorkbenchSkin.Accent);
                Fill(new Rect(bendPoint.x-3,bendPoint.y-3,6,6),DirectorWorkbenchSkin.Accent);
            }
            if(showTip){Fill(new Rect(limb.x-6,limb.y-6,12,12),DirectorWorkbenchSkin.Accent);
                Fill(new Rect(limb.x-3,limb.y-3,6,6),DirectorWorkbenchSkin.Well);}
            if(showGoal){
                Fill(new Rect(target.x-9,target.y-1,18,2),tint);Fill(new Rect(target.x-1,target.y-9,2,18),tint);
                if(!d.Reached&&showTip)Segment(limb,target,1.7f,tint);
            }
        }
        if(e.type==EventType.MouseDown&&e.button==0&&m_Film.Contains(e.mousePosition)){
            bool selected=(showGoal&&(e.mousePosition-target).sqrMagnitude<=18*18)||(showTip&&(e.mousePosition-limb).sqrMagnitude<=18*18);
            if(!selected){
                if(pickSide==null)return true;
                BeginLimb(d.actor,pickSide,pickFoot);d=limbDraft;
                if(d==null){e.Use();return true;}
            }
            limbPlane=new Plane(Cam.transform.forward,d.target);var ray=ViewRay(e.mousePosition);
            if(limbPlane.Raycast(ray,out float distance)){
                limbGrabOffset=d.target-ray.GetPoint(distance);limbDragging=true;GUIUtility.hotControl=limbControl;e.Use();
            }
        }else if(limbDragging&&e.type==EventType.MouseDrag){
            var ray=ViewRay(e.mousePosition);if(limbPlane.Raycast(ray,out float distance))ReviewLimb(ray.GetPoint(distance)+limbGrabOffset,d.swivel);
            e.Use();
        }else if(limbDragging&&e.rawType==EventType.MouseUp){
            limbDragging=false;GUIUtility.hotControl=0;e.Use();
        }
        return true;
    }
}
