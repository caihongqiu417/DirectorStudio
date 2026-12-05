using System;
using System.Linq;
using UnityEngine;

public sealed partial class DirectorWorkbench
{
    CastActor m_GrabActor;
    Vector2 m_GrabMouse;
    Vector3 m_GrabStart,m_GrabRight,m_GrabForward;
    float m_GrabMeters;
    int m_GrabFrame,m_ViewControl;
    bool m_GrabActive;
    MoveKey m_GrabKey;

    void FramingButtons(DirectorDeskColumn column,CastActor actor)
    {
        Small(column,"按演员取景");var r=column.Row(28);
        string[] labels={"全景","中景","近景"};
        for(int i=0;i<3;i++)if(B(Part(r,i,3),labels[i]))FrameActor(actor,i,labels[i]);
    }

    // 按这一帧实际可见网格和头骨定位，镜头关键帧保留在用户的作品中。
    void FrameActor(CastActor actor,int size,string label)
    {
        if(Cam==null||!m_App.Stage.GetActorBounds(actor.id,out var bounds)||
           !m_App.Stage.GetActorFacing(actor.id,out var forward,out var head)){
            Remember("演员仍在加载。");return;
        }
        int f=Frame;
        var shot=LiveShot();
        bool created=shot==null;
        if(created)shot=new FilmShot{id=DirectorProject.Id(),name="镜头 "+(P.shots.Count+1),start=P.shots.Count==0?0:f};
        float height=Mathf.Max(.4f,bounds.size.y);
        float subjectHeight=size==0?height*1.25f:size==1?height*.77f:height*.45f;
        float focal=size==0?36:size==1?52:74;
        float verticalGate=Mathf.Min(Cam.sensorSize.y,Cam.sensorSize.x/P.Aspect);
        Vector3 aim=size==0?bounds.center:size==1?Vector3.Lerp(bounds.center,head,.43f):head-Vector3.up*height*.055f;
        forward=Vector3.ProjectOnPlane(forward,Vector3.up).normalized;
        if(forward.sqrMagnitude<.01f)forward=Vector3.forward;
        Vector3 viewDirection=(Quaternion.Euler(0,10,0)*forward+Vector3.up*.045f).normalized;
        float distance=Mathf.Max(.4f,subjectHeight*focal/Mathf.Max(1,verticalGate));
        var dest=aim+viewDirection*distance;
        Commit("已给"+actor.name+"设置"+label,()=>{
            if(created){P.shots.Add(shot);P.shots.Sort((a,b)=>a.start.CompareTo(b.start));}
            var key=shot.keys.Find(x=>x.frame==f);
            if(key==null){key=new CameraKey{frame=f};shot.keys.Add(key);}
            key.position=dest;key.aim=aim;key.focus=distance;key.focal=focal;key.roll=0;
            // 预设记录此刻的构图中心；可在机位属性另选跟踪目标。
            shot.target="";shot.keys.Sort((a,b)=>a.frame.CompareTo(b.frame));m_Shot=shot.id;m_CamKey=shot.keys.IndexOf(key);
        });
    }
    Ray ViewRay(Vector2 mouse)
    {
        return Cam.ViewportPointToRay(new Vector3((mouse.x-m_Film.x)/m_Film.width,
            1-(mouse.y-m_Film.y)/m_Film.height,0));
    }
    void SelectionCorners()
    {
        if(m_View!=View.Cast||Actor==null||m_App.Playing||Cam==null||
           !m_App.Stage.GetActorBounds(Actor.id,out var bounds))return;
        Vector3 lo=bounds.min,hi=bounds.max;float xmin=1,ymin=1,xmax=0,ymax=0;
        for(int i=0;i<8;i++){
            var p=Cam.WorldToViewportPoint(new Vector3((i&1)==0?lo.x:hi.x,(i&2)==0?lo.y:hi.y,(i&4)==0?lo.z:hi.z));
            if(p.z<=Cam.nearClipPlane)return;
            xmin=Mathf.Min(xmin,p.x);xmax=Mathf.Max(xmax,p.x);ymin=Mathf.Min(ymin,p.y);ymax=Mathf.Max(ymax,p.y);
        }
        if(xmin>=1||xmax<=0||ymin>=1||ymax<=0)return;
        var rect=Rect.MinMaxRect(m_Film.x+m_Film.width*Mathf.Clamp01(xmin),m_Film.y+m_Film.height*(1-Mathf.Clamp01(ymax)),
            m_Film.x+m_Film.width*Mathf.Clamp01(xmax),m_Film.y+m_Film.height*(1-Mathf.Clamp01(ymin)));
        float length=Mathf.Min(10,Mathf.Min(rect.width,rect.height)/4);
        var color=DirectorWorkbenchSkin.Accent;color.a=.83f;
        for(int i=0;i<4;i++){
            bool right=(i&1)!=0,bottom=(i&2)!=0;float x=right?rect.xMax:rect.x,y=bottom?rect.yMax:rect.y;
            Fill(new Rect(right?x-length:x,bottom?y-1:y,length,1),color);
            Fill(new Rect(right?x-1:x,bottom?y-length:y,1,length),color);
        }
    }
    void ViewportActors()
    {
        m_ViewControl=GUIUtility.GetControlID(158815,FocusType.Passive);
        if(!GUI.enabled||m_App.Exporting||Cam==null||m_Place!=Place.None)return;
        if(Event.current.type==EventType.Repaint)SelectionCorners();
        var e=Event.current;
        if(e.type==EventType.MouseDown&&e.button==0&&m_Film.Contains(e.mousePosition)){
            Ray ray=ViewRay(e.mousePosition);float nearest=float.PositiveInfinity;CastActor picked=null;
            foreach(var actor in P.actors){
                if(!m_App.Stage.GetActorBounds(actor.id,out var box))continue;
                if(box.IntersectRay(ray,out float distance)&&distance<nearest){nearest=distance;picked=actor;}
            }
            // 角色、道具在画面上重叠时，复用视线拾取的可见表面结果。
            if(P.props.Any(p=>m_App.PropBounds(p.id,out var box) && box.IntersectRay(ray))){
                var uv=new Vector2((e.mousePosition.x-m_Film.x)/m_Film.width,1-(e.mousePosition.y-m_Film.y)/m_Film.height);
                if(m_App.TryPickGazeTarget("",uv,out var visible,out _)){
                    var prop=P.props.Find(p=>p.id==visible);
                    if(prop!=null){
                        if(m_App.Playing)m_App.TogglePlay();
                        Select(View.Prop,prop.id);m_LeftTab="片场";e.Use();return;
                    }
                    picked=P.actors.Find(a=>a.id==visible);
                }else return;
            }
            if(picked==null)return;
            if(m_App.Playing)m_App.TogglePlay();
            Select(View.Cast,picked.id);m_LeftTab="片场";m_Tab="走位";
            if(!m_App.Stage.GetActorPosition(picked.id,out m_GrabStart))return;
            if(picked.terrainFollow&&StageTerrainGrid.IsLand(P.StageAt(Frame))){StagePlayback.Route(picked,Frame,out var local,out _);m_GrabStart.y=local.y;}
            m_GrabActor=picked;m_GrabMouse=e.mousePosition;m_GrabFrame=Frame;m_GrabActive=false;m_GrabKey=null;
            m_GrabRight=Vector3.ProjectOnPlane(Cam.transform.right,Vector3.up).normalized;
            m_GrabForward=Vector3.ProjectOnPlane(Cam.transform.forward,Vector3.up).normalized;
            if(m_GrabForward.sqrMagnitude<.01f)m_GrabForward=Vector3.Cross(m_GrabRight,Vector3.up);
            float depth=Mathf.Max(.1f,Cam.WorldToViewportPoint(m_GrabStart).z);
            m_GrabMeters=Vector3.Distance(Cam.ViewportToWorldPoint(new Vector3(0,0,depth)),
                Cam.ViewportToWorldPoint(new Vector3(0,1,depth)))/m_Film.height;
            GUIUtility.hotControl=m_ViewControl;e.Use();
        }else if(m_GrabActor!=null&&e.type==EventType.MouseDrag){
            var delta=e.mousePosition-m_GrabMouse;
            if(!m_GrabActive&&delta.sqrMagnitude<16){e.Use();return;}
            if(!m_GrabActive){
                m_App.BeginDrag("在画面移动演员");m_GrabActive=true;
                if(m_GrabActor.path.Count>0||m_GrabFrame>0){
                    if(m_GrabActor.path.Count==0&&m_GrabFrame>0)m_GrabActor.path.Add(new MoveKey{frame=0,position=m_GrabActor.position,yaw=m_GrabActor.yaw});
                    m_GrabKey=m_GrabActor.path.Find(k=>k.frame==m_GrabFrame);
                    if(m_GrabKey==null){m_GrabKey=new MoveKey{frame=m_GrabFrame,position=m_GrabStart,yaw=m_GrabActor.yaw};m_GrabActor.path.Add(m_GrabKey);}
                    m_GrabActor.path.Sort((a,b)=>a.frame.CompareTo(b.frame));m_Move=m_GrabActor.path.IndexOf(m_GrabKey);
                }
            }
            Vector3 destination=m_GrabStart+(m_GrabRight*delta.x-m_GrabForward*delta.y)*m_GrabMeters;
            if(m_GrabKey!=null)m_GrabKey.position=destination;if(m_GrabFrame==0)m_GrabActor.position=destination;
            m_App.PreviewDrag();e.Use();
        }else if(m_GrabActor!=null&&e.type==EventType.MouseUp){
            if(m_GrabActive){m_App.EndDrag();Remember("已记录演员在第 "+m_GrabFrame+" 帧的位置");}
            m_GrabActor=null;m_GrabActive=false;m_GrabKey=null;GUIUtility.hotControl=0;e.Use();
        }
    }
}
