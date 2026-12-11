using System;
using System.Linq;
using UnityEngine;

public sealed partial class DirectorWorkbench
{
    DirectorProject transferOwner,transferPreview;
    StageProp transferProp,draggedProp;
    PropHandoff transferDraft;
    string transferGiver,transferReceiver,transferIssue;
    int transferRevision,transferStart,transferSample,transferRendered,transferAngle;
    double transferClock;
    bool transferPlaying,transferHandView;
    Vector2 transferListScroll;
    RenderTexture transferImage;
    Camera transferCamera;
    ContactReport transferReport;

    void DropPropOnActor(CastActor actor)
    {
        var prop=draggedProp;draggedProp=null;
        GUIUtility.hotControl=0;Event.current.Use();
        OpenHandoffDraft(prop,actor);
    }

    void OpenHandoffDraft(StageProp prop,CastActor giver)
    {
        if(P.props.Count==0 || P.actors.Count<2){Remember("请先添加一个道具和两位演员。");return;}
        CloseHandoffDraft();
        m_App.Seek(Frame);
        transferOwner=P;transferRevision=m_App.Revision;transferStart=Frame;
        transferProp=prop??P.props[0];
        string holder=m_App.HandoffHolder(transferProp,Frame);
        transferGiver=giver?.id??(P.actors.Any(a=>a.id==holder)?holder:P.actors[0].id);
        transferReceiver="";transferIssue="";transferListScroll=Vector2.zero;
        transferHandView=false;transferAngle=0;
        m_Modal=Modal.Handoff;
    }

    void CloseHandoffDraft()
    {
        transferOwner=null;transferPreview=null;transferProp=null;transferDraft=null;
        transferPlaying=false;
        if(transferImage!=null){RenderTexture.ReleaseTemporary(transferImage);transferImage=null;}
        if(transferCamera!=null){Destroy(transferCamera.gameObject);transferCamera=null;}
        if(m_Modal==Modal.Handoff)m_Modal=Modal.None;
    }

    void RehearseHandoff(string receiver)
    {
        transferReceiver=receiver;transferIssue="";transferReport=default;
        transferDraft=null;transferPreview=null;transferPlaying=false;
        if(string.IsNullOrEmpty(receiver)||receiver==transferGiver)return;
        try{
            transferDraft=m_App.MakeHandoff(transferProp,transferGiver,receiver,transferStart);
            transferPreview=P.PreviewWithHandoff(transferDraft);
            transferSample=transferDraft.frame;transferRendered=-1;
            if(transferImage==null){
                transferImage=RenderTexture.GetTemporary(800,450,24,RenderTextureFormat.ARGB32,RenderTextureReadWrite.sRGB);
                var go=new GameObject("递物预演相机",typeof(Camera));go.hideFlags=HideFlags.HideAndDontSave;
                transferCamera=go.GetComponent<Camera>();transferCamera.enabled=false;
            }
        }catch(InvalidOperationException e){transferIssue=e.Message;}
    }

    void HandoffDialog()
    {
        if(transferOwner!=P||transferRevision!=m_App.Revision||m_App.Exporting){CloseHandoffDraft();return;}
        float w=Mathf.Min(940,m_Width-40),h=Mathf.Min(500,m_Height-40);
        var panel=new Rect((m_Width-w)*.5f,(m_Height-h)*.5f,w,h);Surface(panel);
        Text(new Rect(panel.x+16,panel.y+9,w-32,30),"双人递物预演",m_Skin.Heading);
        float x=panel.x+14,y=panel.y+50;
        var choose=new Rect(x,y,236,29);
        string prop=ScriptChoice(choose,transferProp.id,P.props.Select(p=>p.id).ToArray(),id=>"道具　"+ContactPropName(id));
        if(prop!=transferProp.id){
            transferProp=P.props.Find(p=>p.id==prop);
            string holder=m_App.HandoffHolder(transferProp,transferStart);
            if(P.actors.Any(a=>a.id==holder))transferGiver=holder;
            RehearseHandoff(transferGiver==transferReceiver?"":transferReceiver);
        }
        choose.y+=35;
        string giver=ScriptChoice(choose,transferGiver,P.actors.Select(a=>a.id).ToArray(),id=>"由　"+ContactActorName(id)+"　给出");
        if(giver!=transferGiver){transferGiver=giver;RehearseHandoff(giver==transferReceiver?"":transferReceiver);}
        choose.y+=40;Text(choose,"交给哪位演员",m_Skin.Heading);
        var list=new Rect(x,choose.yMax+2,236,Mathf.Min(145,h-315));
        var entries=P.actors.Where(a=>a.id!=giver).ToArray();
        transferListScroll=GUI.BeginScrollView(list,transferListScroll,new Rect(0,0,215,entries.Length*30));
        for(int i=0;i<entries.Length;i++)
            if(B(new Rect(0,i*30,215,28),entries[i].name,transferReceiver==entries[i].id))RehearseHandoff(entries[i].id);
        GUI.EndScrollView();

        var picture=new Rect(x+251,y,w-281,h-172);
        Fill(picture,Color.black);
        if(transferDraft!=null){
            int end=transferDraft.frame+transferDraft.release;
            if(transferPlaying){
                transferSample=Math.Min(end,transferStart+Mathf.FloorToInt((float)(Time.realtimeSinceStartupAsDouble-transferClock)*P.fps));
                if(transferSample==end)transferPlaying=false;
            }
            if(Event.current.type==EventType.Repaint){
                if(transferRendered!=transferSample){
                    transferReport=m_App.DrawHandoffPreview(transferPreview,transferDraft,transferSample,transferCamera,transferImage,transferAngle,transferHandView);
                    transferRendered=transferSample;
                }
                GUI.DrawTexture(picture,transferImage,ScaleMode.ScaleToFit,false);
            }
            float oy=list.yMax+6;
            if(B(new Rect(x,oy,236,28),transferDraft.stepToReach?"步法 · 可补步":"步法 · 锁住双脚",transferDraft.stepToReach)){
                transferDraft.stepToReach=!transferDraft.stepToReach;transferRendered=-1;
            }
            if(B(new Rect(x,oy+32,236,28),"此处交接落空",transferDraft.missOnPurpose)){
                transferDraft.missOnPurpose=!transferDraft.missOnPurpose;transferRendered=-1;
            }
            var timeline=new Rect(picture.x,picture.yMax+8,picture.width,26);
            int value=Mathf.RoundToInt(GUI.HorizontalSlider(timeline,transferSample,transferStart,end));
            if(value!=transferSample){transferPlaying=false;transferSample=value;}
            var controls=new Rect(timeline.x,timeline.yMax,timeline.width,29);
            if(B(Part(controls,0,4),transferPlaying?"暂停":"播放递物")){
                if(!transferPlaying)transferClock=Time.realtimeSinceStartupAsDouble-(transferSample==end||transferSample==transferDraft.frame?0:(transferSample-transferStart)/(double)P.fps);
                transferPlaying=!transferPlaying;
            }
            if(B(Part(controls,1,4),"看接稳帧")){transferPlaying=false;transferSample=transferDraft.frame;}
            if(B(Part(controls,2,4),transferHandView?"看全身":"看手部")){transferHandView=!transferHandView;transferRendered=-1;}
            if(B(Part(controls,3,4),"转 90°")){transferAngle=(transferAngle+90)%360;transferRendered=-1;}
            string phase=transferSample<transferDraft.frame?"递出":transferSample==transferDraft.frame?"交接":"松手";
            Text(new Rect(x,panel.yMax-87,239,49),phase+" · "+transferSample+" f\n"+transferReport.description,m_Skin.Detail);
            if(B(new Rect(panel.xMax-245,panel.yMax-44,138,31),"采用这段交接",false,true)){
                var cue=transferDraft;
                m_App.SaveHandoff(cue);
                CloseHandoffDraft();Select(View.Cast,cue.giver);m_Tab="接触";m_ContactMode="道具交接";
                m_TransferId=cue.id;m_App.Seek(cue.frame);return;
            }
        }else Text(picture,string.IsNullOrEmpty(transferIssue)?"选择接收者预演交接":transferIssue,m_Skin.Center);
        if(B(new Rect(panel.xMax-98,panel.yMax-44,83,31),"取消"))CloseHandoffDraft();
    }
}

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
