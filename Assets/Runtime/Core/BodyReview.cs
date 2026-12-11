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

public sealed partial class DirectorWorkbench
{
    static readonly string[] reviewLabels={"全身","左手","右手","左脚","右脚"};
    static readonly string[] reviewJoints={null,"LeftHand","RightHand","LeftFoot","RightFoot"};
    Texture2D reviewPhoto;
    int reviewPart,reviewFrame;
    float reviewYaw,reviewElevation,reviewZoom;

    void ReviewHeading(DirectorDeskColumn c,string name)
    {
        var heading=c.Row(28,2);
        Text(new Rect(heading.x,heading.y,heading.width-104,heading.height),name,m_Skin.Heading);
        if(B(new Rect(heading.xMax-101,heading.y,101,heading.height),"多角度检查"))OpenBodyReview();
    }
    void CloseBodyReview()
    {
        if(reviewPhoto)Destroy(reviewPhoto);
        reviewPhoto=null;
    }
    void RefreshBodyReview()
    {
        try{
            bool isProp=m_View==View.Prop;
            var image=m_App.PhotographBody(isProp?Prop.id:Actor.id,isProp,reviewJoints[reviewPart],reviewFrame,
                reviewYaw,reviewElevation,reviewZoom);
            CloseBodyReview();reviewPhoto=image;
        }catch(Exception e){CloseBodyReview();m_Modal=Modal.None;Remember(e.Message);}
    }
    void OpenBodyReview()
    {
        reviewPart=0;reviewFrame=Frame;reviewElevation=8;reviewZoom=1;
        var backward=-Cam.transform.forward;
        reviewYaw=Mathf.Atan2(backward.x,backward.z)*Mathf.Rad2Deg;
        m_Modal=Modal.BodyReview;RefreshBodyReview();
    }
    void BodyReviewDialog()
    {
        Rect panel=new Rect(15,15,m_Width-30,m_Height-30);Surface(panel);
        bool isProp=m_View==View.Prop;
        Text(new Rect(32,23,m_Width-190,32),"多角度检查 · "+(isProp?Prop.name:Actor.name)+" · 第 "+reviewFrame+" 帧",m_Skin.Heading);
        if(B(new Rect(m_Width-122,22,92,29),"返回片场")){CloseBodyReview();m_Modal=Modal.None;return;}
        bool changed=false;
        float width=(panel.width-32)/reviewLabels.Length;
        for(int i=0;!isProp && i<reviewLabels.Length;i++){
            if(B(new Rect(30+width*i,61,width-4,28),reviewLabels[i],reviewPart==i)){
                reviewPart=i;reviewZoom=1;changed=true;
            }
        }
        var picture=new Rect(30,98,panel.width-30,panel.height-158);
        Fill(picture,Color.black);
        if(reviewPhoto)GUI.DrawTexture(picture,reviewPhoto,ScaleMode.ScaleToFit);
        var e=Event.current;
        if(picture.Contains(e.mousePosition)){
            if(e.type==EventType.MouseDrag && e.button==0){
                reviewYaw+=e.delta.x*.5f;reviewElevation=Mathf.Clamp(reviewElevation+e.delta.y*.5f,-85,85);
                e.Use();changed=true;
            }else if(e.type==EventType.ScrollWheel){
                reviewZoom=Mathf.Clamp(reviewZoom*Mathf.Exp(-e.delta.y*.1f),.35f,4f);e.Use();changed=true;
            }
        }
        var bottom=new Rect(30,panel.yMax-45,panel.width-30,32);
        if(B(Part(bottom,0,5),"上一帧") && reviewFrame>0){reviewFrame--;changed=true;}
        if(B(Part(bottom,1,5),"下一帧") && reviewFrame<Last){reviewFrame++;changed=true;}
        if(B(Part(bottom,2,5),"转 90°")){reviewYaw+=90;changed=true;}
        if(B(Part(bottom,3,5),"俯看")){reviewElevation=75;changed=true;}
        if(B(Part(bottom,4,5),"平视")){reviewElevation=0;changed=true;}
        Text(new Rect(panel.center.x,24,panel.width*.5f-115,26),"拖动画面环绕 · 滚轮推拉",m_Skin.Detail);
        if(changed)RefreshBodyReview();
    }
}
