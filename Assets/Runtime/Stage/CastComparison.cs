using System;
using System.Collections.Generic;
using UnityEngine;

public sealed partial class DirectorApp
{
    /* 临时作品保留当前表演、场景、灯和摄影机目标。确认前工程对象和撤销栈都不写入。 */
    internal List<Texture2D> PhotographCastComparison(string actorId,string candidate,ImportedActorSettings preset,float yaw)
    {
        if(Exporting || Tracing)throw new InvalidOperationException("请在导出结束后打开试镜。");
        StopPlayback();
        var preview=JsonUtility.FromJson<DirectorProject>(JsonUtility.ToJson(Project));
        FilmCastPreset.Register(preview,preset);
        preview.actors.Find(a=>a.id==actorId).asset=candidate;

        EvaluateScene(Project,Frame);
        Stage.GetActorFacing(actorId,out var front,out _);
        var direction=Quaternion.Euler(0,yaw,0)*Vector3.ProjectOnPlane(front,Vector3.up).normalized;
        var camera=Stage.FilmCamera;
        var rotation=Quaternion.LookRotation(-direction,Vector3.up);
        const float focal=65;
        // 方形近景留出每边 6% 的余量。slope 表示在这个余量内，每退后一米可容纳的半幅宽度。
        float slope=.88f*Mathf.Min(camera.sensorSize.x,camera.sensorSize.y)/(2*focal);
        var currentFrame=CastFaceFrame(actorId,rotation,slope);
        // 保留原来的演员实例，关闭试镜后镜头与其他面板继续引用原骨架。
        var resume=Stage.HoldCastForAudition(actorId);
        void RestoreCast(){
            if(resume!=null){resume();resume=null;}
            Stage.Prepare(Project);
        }
        bool restored=false;
        try{
            Stage.Prepare(preview);EvaluateScene(preview,Frame);
            var candidateFrame=CastFaceFrame(actorId,rotation,slope);
            var lower=Vector2.Min(currentFrame.lower,candidateFrame.lower);
            var upper=Vector2.Max(currentFrame.upper,candidateFrame.upper);
            // 沿固定镜位后退到两副头部都能放下为止；若宽度限制了构图，把多出的高度留给肩颈。
            float cameraZ=-Mathf.Max(upper.x-lower.x,upper.y-lower.y)/(2*slope);
            var position=rotation*new Vector3((lower.x+upper.x)*.5f,upper.y+cameraZ*slope,cameraZ);
            float distance=(currentFrame.depth+candidateFrame.depth)*.5f-cameraZ;
            // 先拍已装入的候选，再切回原演员拍 A。两次使用相同位置、焦距和灯光。
            var photos=CaptureMonitors(2,800,800,i=>{
                if(i==1){RestoreCast();EvaluateScene(Project,Frame);restored=true;}
                camera.transform.SetPositionAndRotation(position,rotation);
                camera.focalLength=focal;camera.focusDistance=distance;camera.aperture=11;
                camera.nearClipPlane=Mathf.Clamp(distance*.02f,.001f,.04f);
            },1);
            photos.Reverse();return photos;
        }finally{
            if(!restored){RestoreCast();Evaluate();}
        }
    }

    (Vector2 lower,Vector2 upper,float depth) CastFaceFrame(string id,Quaternion rotation,float slope)
    {
        Vector3 center;
        float height;
        if(!Stage.FaceReviewBounds(id,"",1,out center,out height)){
            if(!Stage.TryGetPoseJoint(id,"Head",out var head,out _) || !Stage.MeasureActorBounds(id,out var visible))
                throw new InvalidOperationException("这位演员缺少可用于取景的眼骨或头骨，请先在「素材通道与映射」指定头骨。");
            height=Mathf.Max(.03f,visible.size.y*.23f);
            center=head+Vector3.up*visible.size.y*.046f;
        }
        return Stage.MeasuredCastHead(id,center,height,rotation,slope);
    }
}

public sealed partial class StagePlayback
{
    internal (Vector2 lower,Vector2 upper,float depth) MeasuredCastHead(string id,Vector3 center,float height,Quaternion cameraRotation,float slope)
    {
        var view=actors[id];
        var toCamera=Quaternion.Inverse(cameraRotation);
        var middle=toCamera*center;
        var faceCenter=new Vector2(middle.x,middle.y);
        var halfFace=new Vector2(height*.38f,height*.5f);
        var lower=faceCenter-halfFace+Vector2.one*(middle.z*slope);
        var upper=faceCenter+halfFace-Vector2.one*(middle.z*slope);
        float radius=height*.95f;
        var points=new List<Vector3>();
        var baked=new Mesh();
        try{
            foreach(var renderer in view.visible){
                if(!renderer.enabled || !renderer.gameObject.activeInHierarchy)continue;
                Mesh source;
                if(renderer is SkinnedMeshRenderer skin){skin.BakeMesh(baked,false);source=baked;}
                else{var filter=renderer.GetComponent<MeshFilter>();source=filter==null?null:filter.sharedMesh;}
                if(!source || !source.isReadable)continue;
                source.GetVertices(points);
                var world=renderer.localToWorldMatrix;
                foreach(var p in points){
                    var q=toCamera*world.MultiplyPoint3x4(p);
                    var dx=q.x-middle.x;var dz=q.z-middle.z;
                    // 下巴已由脸框覆盖。测量上半脸周围真实的发顶和帽沿，按各顶点深度求四条取景边。
                    if(q.y<middle.y || dx*dx+dz*dz>radius*radius)continue;
                    var point=new Vector2(q.x,q.y);var depth=Vector2.one*(slope*q.z);
                    lower=Vector2.Min(lower,point+depth);upper=Vector2.Max(upper,point-depth);
                }
            }
        }finally{Destroy(baked);}
        return (lower,upper,middle.z);
    }
    internal Action HoldCastForAudition(string id)
    {
        var original=actors[id];
        actors.Remove(id);original.root.SetActive(false);
        return ()=>{
            if(actors.TryGetValue(id,out var candidate))candidate.Dispose();
            actors[id]=original;original.root.SetActive(true);
        };
    }
}

public sealed partial class DirectorWorkbench
{
    sealed class CastChoice
    {
        public string asset,name,group;
        public FilmCastPreset installed;
    }
    readonly List<CastChoice> castChoices=new List<CastChoice>();
    List<Texture2D> castPhotos;
    CastActor auditionRole,auditionReference;
    readonly List<CastActor> auditionReferences=new List<CastActor>();
    CastChoice auditionChoice;
    ImportedActorSettings auditionPreset;
    Vector2 auditionScroll;
    string auditionMessage;
    float auditionYaw;

    void ClearCastPhotos()
    {
        if(castPhotos!=null)foreach(var image in castPhotos)if(image)Destroy(image);
        castPhotos=null;
    }
    void CloseCastComparison()
    {
        ClearCastPhotos();castChoices.Clear();auditionReferences.Clear();
        auditionRole=null;auditionReference=null;auditionChoice=null;auditionPreset=null;auditionMessage="";
    }
    void CancelCastComparison()
    {
        CloseCastComparison();m_Modal=Modal.None;
    }
    void OpenCastComparison(CastActor actor)
    {
        CloseCastComparison();auditionRole=actor;auditionYaw=0;auditionScroll=Vector2.zero;
        if(!string.IsNullOrEmpty(actor.asset))auditionReferences.Add(actor);
        else foreach(var other in P.actors){
            if(other!=actor && !string.IsNullOrEmpty(other.asset) && m_App.Stage.GetActorBounds(other.id,out _))auditionReferences.Add(other);
        }
        if(auditionReferences.Count==0){CloseCastComparison();OpenCastLibrary(actor);return;}
        auditionReference=auditionReferences[0];
        BuildCastChoices();
        m_Modal=Modal.CastComparison;
        if(castChoices.Count>0)TryCandidate(castChoices[0]);
        else auditionMessage="当前没有其他候选。可先从角色库导入演员，再打开试镜。";
    }
    void BuildCastChoices()
    {
        castChoices.Clear();
        var seen=new HashSet<string>{auditionReference.asset,"HarborPilot","HarborScholar"};
        void Add(string asset,string name,string group,FilmCastPreset preset=null){
            if(!string.IsNullOrEmpty(asset) && seen.Add(asset))castChoices.Add(new CastChoice{asset=asset,name=name,group=group,installed=preset});
        }
        if(P.importedCast!=null)foreach(var s in P.importedCast)Add(s.asset,s.name,"本工程");
        foreach(var s in FilmCastPreset.Installed())Add(s.Asset,s.name,"已安装",s);
        foreach(string asset in m_App.Stage.ActorAssets())Add(asset,AssetDisplayName(asset).Split('·')[0].Trim(),FamilyOf(asset));
    }
    void NextCastReference()
    {
        string selected=auditionChoice?.asset;
        auditionReference=auditionReferences[(auditionReferences.IndexOf(auditionReference)+1)%auditionReferences.Count];
        BuildCastChoices();
        var choice=castChoices.Find(c=>c.asset==selected);
        if(choice!=null)TryCandidate(choice);
        else if(castChoices.Count>0)TryCandidate(castChoices[0]);
        else{ClearCastPhotos();auditionChoice=null;auditionPreset=null;}
    }
    void TryCandidate(CastChoice choice)
    {
        ClearCastPhotos();
        if(auditionChoice!=choice)auditionPreset=null;
        auditionChoice=choice;
        try{
            if(auditionPreset==null && choice.installed!=null)auditionPreset=choice.installed.Load();
            string asset=auditionPreset?.asset??choice.asset;
            castPhotos=m_App.PhotographCastComparison(auditionReference.id,asset,auditionPreset,auditionYaw);
            auditionMessage="";
        }catch(Exception e){auditionMessage=e.Message;}
    }
    void AcceptCastComparison()
    {
        replaceCast=auditionRole;
        string asset=auditionChoice.asset;var preset=auditionPreset;
        CloseCastComparison();ChooseCastModel(asset,preset);
    }
    void CastComparisonDialog()
    {
        var panel=new Rect(16,16,m_Width-32,m_Height-32);Surface(panel);
        float left=panel.x+16,top=panel.y+12,bottom=panel.yMax-53;
        bool uncast=auditionReference!=auditionRole;
        Text(new Rect(left,top,panel.width-405,34),"同机位换角试镜 · "+auditionRole.name+" · 第 "+Frame+" 帧",m_Skin.Heading);
        if(auditionReferences.Count>1 && B(new Rect(panel.xMax-380,top,134,29),"切换参考演员"))NextCastReference();
        if(B(new Rect(panel.xMax-237,top,101,29),"正面",auditionYaw==0) && auditionYaw!=0){
            auditionYaw=0;if(auditionChoice!=null)TryCandidate(auditionChoice);
        }
        if(B(new Rect(panel.xMax-128,top,110,29),"四分之三侧面",auditionYaw!=0) && auditionYaw==0){
            auditionYaw=35;if(auditionChoice!=null)TryCandidate(auditionChoice);
        }
        float listWidth=Mathf.Clamp(panel.width*.19f,160,226);
        Text(new Rect(left,top+42,listWidth,27),"候选演员",m_Skin.Heading);
        var area=new Rect(left,top+75,listWidth,bottom-top-83);
        auditionScroll=GUI.BeginScrollView(area,auditionScroll,new Rect(0,0,area.width-20,32*castChoices.Count));
        for(int i=0;i<castChoices.Count;i++){
            var choice=castChoices[i];
            if(B(new Rect(0,i*32,area.width-20,29),choice.name+" · "+choice.group,choice==auditionChoice) && choice!=auditionChoice)TryCandidate(choice);
        }
        GUI.EndScrollView();
        var screens=new Rect(area.xMax+16,top+42,panel.xMax-32-area.xMax,bottom-top-51);
        string current=AssetDisplayName(auditionReference.asset).Split('·')[0].Trim();
        for(int i=0;i<2;i++){
            var column=Part(screens,i,2);
            Text(new Rect(column.x,column.y,column.width,28),i==0?(uncast?"A  参考演员 · "+auditionReference.name+"（"+current+"）":"A  当前 · "+current):"B  候选 · "+(auditionChoice?.name??"未选择"),m_Skin.Heading);
            var photo=new Rect(column.x,column.y+33,column.width,column.height-33);
            Fill(photo,DirectorWorkbenchSkin.Well);
            if(castPhotos!=null)GUI.DrawTexture(photo,castPhotos[i],ScaleMode.ScaleToFit);
        }
        Text(new Rect(left,bottom,panel.width-322,34),string.IsNullOrEmpty(auditionMessage)?(uncast?"候选在参考演员的位置试镜，确认后分配给「"+auditionRole.name+"」。":"当前剧情帧 · 同机位、65 mm、同场灯光"):auditionMessage,m_Skin.Detail);
        if(B(new Rect(panel.xMax-290,bottom,118,34),uncast?"取消试镜":"保留原演员")){CancelCastComparison();return;}
        bool enabled=GUI.enabled;GUI.enabled=enabled && castPhotos!=null;
        if(B(new Rect(panel.xMax-164,bottom,147,34),uncast?"为此角色选用 B":"换用 B 演员",false,true))AcceptCastComparison();
        GUI.enabled=enabled;
    }
}
