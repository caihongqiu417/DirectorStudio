using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using UnityEngine;

/* 规划读取当前帧的布景；步态预演在副本求值。确认只写入一次可撤销的走位修改。 */
public sealed partial class DirectorApp
{
    internal sealed class RouteDraft
    {
        internal DirectorProject project;internal CastActor actor;internal ActorRouteSettings settings;
        internal string original;internal int start,end,oldKeys,revision;
        internal Vector2 goal;internal Task<ActorRoutePlanner> calculation;
        internal List<MoveKey> manualKeys; // 非空时按导演手动 K 出的路径点求解，而非 A* 绕障。
        internal CancellationToken token;
        internal int movingObstacles;
        internal Action<int> frameCaptured;
        internal RouteRehearsal rehearsal;
    }

    internal sealed class RouteRehearsal
    {
        internal DirectorProject document;
        internal List<MoveKey> keys;
        internal List<ProjectMotion> gait;
        internal SolvedWalk walk;
        internal Vector3[] screenRoots;
        internal Vector3 screenGoal;
        internal Vector3 arrival;
        internal float arrivalError;
        internal bool complete;
    }

    private RouteDraft routePlayblast;
    private Task<SolvedWalk> routeSolve;
    private Task<MotionBvhMedia.Loaded[]> routeMedia;
    private List<ProjectMotion> routeGait;
    private CancellationTokenSource routeSolveCancel;
    private Camera routeCamera;
    private bool routeStagePrepared;
    internal bool RouteRehearsing=>routePlayblast!=null;
    internal bool RouteLoadingMotions=>routeMedia!=null;
    internal bool RouteSolving=>RouteLoadingMotions||routeSolve!=null;
    internal bool IsRouteRehearsing(RouteDraft draft)=>draft!=null&&routePlayblast==draft;
    // 能否重定向只看实际骨架是否有完整腿链；内置和导入演员走同一条求值链。
    internal bool CanRehearseRoute(CastActor actor)=>actor!=null&&Stage.HasTerrainLegs(actor.id);

    internal ActorRouteSettings RouteSettingsFor(CastActor actor)
    {
        if(actor.routePlanning?.configured==true){
            var saved=JsonUtility.FromJson<ActorRouteSettings>(JsonUtility.ToJson(actor.routePlanning));
            saved.blockers.RemoveAll(id=>!Project.props.Exists(p=>p.id==id && !p.walkSurface));
            return saved;
        }
        var settings=new ActorRouteSettings{configured=true};
        if(Stage.GetActorBounds(actor.id,out var bounds)){
            settings.height=Mathf.Clamp(bounds.size.y,.35f,5);
            settings.radius=Mathf.Clamp(settings.height*.18f,.09f,1);
            settings.step=Mathf.Min(settings.step,settings.height*.22f);
        }
        foreach(var prop in Project.props)if(!prop.walkSurface && prop.asset!="FloorTile")settings.blockers.Add(prop.id);
        return settings;
    }

    internal RouteDraft PlanRoute(CastActor actor,ActorRouteSettings settings,Vector2 goal,int end,CancellationToken token)
        =>PlanRoute(actor,settings,goal,Frame,end,null,token);

    /// <summary>按导演手动 K 出的路径点（含途中点）整段求解智能行走。首末键即起止帧。</summary>
    internal RouteDraft PlanRouteKeys(CastActor actor,ActorRouteSettings settings,List<MoveKey> keys,CancellationToken token)
    {
        if(keys==null||keys.Count<2)throw new InvalidOperationException("请先 K 出智能行走的起点与终点关键帧。");
        keys.Sort((a,b)=>a.frame.CompareTo(b.frame));
        var goal=new Vector2(keys[keys.Count-1].position.x,keys[keys.Count-1].position.z);
        return PlanRoute(actor,settings,goal,keys[0].frame,keys[keys.Count-1].frame,keys,token);
    }

    private RouteDraft PlanRoute(CastActor actor,ActorRouteSettings settings,Vector2 goal,int start,int end,List<MoveKey> manualKeys,CancellationToken token)
    {
        if(Exporting||Tracing||Reviewing||beforeGesture!=null)throw new InvalidOperationException("请先结束当前操作，再规划行走。");
        token.ThrowIfCancellationRequested();
        StopPlayback();
        if(!Project.actors.Contains(actor)||end<=start||end>=Project.duration)throw new InvalidOperationException("请在作品内指定较晚的到达帧。");
        if(settings.radius<.06f||settings.height<2*settings.radius||settings.step<0||settings.step>settings.height*.5f||
            settings.slope<0||settings.slope>=85||settings.margin<1||settings.margin>25)
            throw new InvalidOperationException("请检查胶囊尺寸、台阶高度、坡度与搜索边距。");
        var stage=Project.StageAt(start);var source=StageTerrainGrid.Read(stage);
        if(StageTerrainGrid.IsLand(stage)&&source==null)throw new InvalidOperationException("当前可塑布景还没有地形数据。");
        foreach(var cue in Project.stageCues)if(cue.frame>start&&cue.frame<=end&&
            (cue.settings.set!=stage.set||JsonUtility.ToJson(cue.settings.terrain)!=JsonUtility.ToJson(stage.terrain)))
            throw new InvalidOperationException("这段时间内会切换布景地形。请在切点前后分别规划。");
        // 后台只读取一份顶点副本。画地形、撤销或打开其他工程不会改动正在搜索的数据。
        StageTerrainGrid terrain=null;
        if(source!=null){terrain=new StageTerrainGrid{minX=source.minX,minZ=source.minZ,width=source.width,depth=source.depth};
            Array.Copy(source.vertices,terrain.vertices,source.vertices.Length);}
        var cfg=JsonUtility.FromJson<ActorRouteSettings>(JsonUtility.ToJson(settings));
        var draft=new RouteDraft{project=Project,actor=actor,settings=cfg,goal=goal,start=start,end=end,
            revision=Revision,original=JsonUtility.ToJson(Project),token=token,manualKeys=manualKeys};
        var blockers=new List<RouteBlocker>();
        foreach(string id in cfg.blockers){
            var prop=Project.props.Find(p=>p.id==id);
            if(prop==null)throw new InvalidOperationException("选中的阻挡道具已删除。请重新选择。");
            var root=scenery.PropTransform(id);var box=root?root.GetComponent<BoxCollider>():null;
            if(box==null)throw new InvalidOperationException("「"+prop.name+"」缺少已加载的几何包围盒。");
            blockers.Add(RouteBlocker.FromBox(new Bounds(box.center,box.size),root.localToWorldMatrix));
            if((prop.motion!=null&&prop.motion.Count>0)||(prop.physics!=null&&prop.physics.enabled)||(prop.wear!=null&&prop.wear.Count>0))draft.movingObstacles++;
        }
        StagePlayback.RecordedRoute(actor,start,Project.fps,out var position,out _);
        draft.oldKeys=actor.path.FindAll(k=>k.frame>=draft.start&&k.frame<=end).Count;
        var meshGround=scenery.CaptureWalkSurfaces(stage,start);
        bool follow=actor.terrainFollow;
        if(manualKeys!=null){
            var keys=manualKeys;
            draft.calculation=Task.Run(()=>{token.ThrowIfCancellationRequested();
                var plan=new ActorRoutePlanner(cfg,terrain,blockers,token,meshGround);
                plan.BuildFromKeys(keys,start,end,follow);return plan;},token);
        }else{
            draft.calculation=Task.Run(()=>{token.ThrowIfCancellationRequested();
                var plan=new ActorRoutePlanner(cfg,terrain,blockers,token,meshGround);
                plan.Build(position,goal,start,end,follow);return plan;},token);
        }
        return draft;
    }
    /// <summary>记录一帧走位，非零帧首键保留演员原来的起点。</summary>
    internal void WriteRouteKey(CastActor actor, int frame, Vector3 position, float yaw)
    {
        if (!Project.actors.Contains(actor) || frame < 0 || frame >= Project.duration)
        {
            return;
        }

        Edit("记录行走", () =>
        {
            var key = actor.path.Find(item => item.frame == frame);
            if (key == null)
            {
                if (actor.path.Count == 0 && frame > 0)
                {
                    actor.path.Add(new MoveKey { position = actor.position, yaw = actor.yaw });
                }

                key = new MoveKey { frame = frame };
                actor.path.Add(key);
                actor.path.Sort((left, right) => left.frame.CompareTo(right.frame));
            }

            key.position = position;
            key.yaw = yaw;
            if (frame == 0)
            {
                actor.position = position;
                actor.yaw = yaw;
            }
        });
    }

    private void ValidateRoute(RouteDraft draft)
    {
        draft.token.ThrowIfCancellationRequested();
        if(draft.project!=Project||draft.revision!=Revision||!Project.actors.Contains(draft.actor)||beforeGesture!=null||Tracing||
            (!IsRouteRehearsing(draft)&&((draft.manualKeys==null&&draft.start!=Frame)||Playing||Exporting||Reviewing))||
            draft.original!=JsonUtility.ToJson(Project))
            throw new InvalidOperationException("当前帧或作品内容已变，请重新预览。");
        if(!draft.calculation.IsCompleted)throw new InvalidOperationException("路线几何尚未搜索完成。");
    }

    private static ActorRouteSettings RouteSettingsWithTiming(RouteDraft draft)
    {
        var settings=JsonUtility.FromJson<ActorRouteSettings>(JsonUtility.ToJson(draft.settings));
        settings.originFrame=draft.start;settings.targetFrame=draft.end;settings.destination=draft.goal;
        return settings;
    }

    private static void InstallRoute(CastActor actor,RouteDraft draft,ActorRouteSettings settings,List<MoveKey> keys,SolvedWalk walk)
    {
        // 路点本身可编辑；不要让正式工程或副本对可编辑路点的修改污染求解记录。
        if(walk!=null){
            if(actor.solvedWalks==null)actor.solvedWalks=new List<SolvedWalk>();
            actor.solvedWalks.RemoveAll(w=>w==null||(w.start<=draft.end&&w.start+(w.samples?.Length??0)>draft.start));
            actor.solvedWalks.Add(walk);
            actor.motionMatching=true;
        }
        actor.path.RemoveAll(k=>k.frame>=draft.start&&k.frame<=draft.end);
        foreach(var key in keys)actor.path.Add(new MoveKey{frame=key.frame,position=key.position,yaw=key.yaw,ease=key.ease,smartWalk=key.smartWalk,smartEnd=key.smartEnd});
        actor.path.Sort((a,b)=>a.frame.CompareTo(b.frame));actor.routePlanning=settings;
    }

    internal void BeginRouteRehearsal(RouteDraft draft,Action<int> frameCaptured=null)
    {
        if(RouteRehearsing)throw new InvalidOperationException("请先结束当前步态预演。");
        ValidateRoute(draft);
        var plan=draft.calculation.GetAwaiter().GetResult();
        if(frameCaptured!=null)draft.frameCaptured+=frameCaptured;
        PlayblastIssue="";
        routePlayblast=draft;
        try{
            // 主线程获取场景绑定；Stage 将独立快照交给后台求解。
            if(draft.rehearsal!=null)CacheRouteRehearsal(draft,plan,draft.rehearsal.walk);
            else{
                routeSolveCancel=CancellationTokenSource.CreateLinkedTokenSource(draft.token);
                PrepareRouteGait(draft,plan,routeSolveCancel.Token);
            }
        }catch{
            CancelRouteRehearsal(draft);
            throw;
        }
    }

    private void PrepareRouteGait(RouteDraft draft,ActorRoutePlanner plan,CancellationToken token)
    {
        routeGait=Project.importedMotions.FindAll(m=>!string.IsNullOrEmpty(m.locomotion));
        var catalog=LocomotionLibrary.Installed;
        var missing=new List<(string path,string asset,string name)>();
        string folder=LocomotionLibrary.Folder;
        foreach(var entry in catalog.motions){
            var existing=MotionBvhMedia.Settings(Project,entry.asset);
            if(existing==null || string.IsNullOrEmpty(existing.locomotion))routeGait.Add(catalog.DraftMotion(entry,existing));
            if(!MotionBvhMedia.IsLoaded(entry.asset))missing.Add((System.IO.Path.Combine(folder,entry.file),entry.asset,entry.name));
        }
        if(missing.Count==0){
            routeSolve=Stage.BeginWalkSolve(draft.actor,plan,draft.start,draft.end,Project.fps,routeGait,token);
            return;
        }
        routeMedia=Task.Run(()=>{
            var loaded=new MotionBvhMedia.Loaded[missing.Count];
            for(int i=0;i<loaded.Length;i++){
                token.ThrowIfCancellationRequested();
                var item=missing[i];
                loaded[i]=MotionBvhMedia.Read(item.path,token);
                if(loaded[i].key!=item.asset)throw new System.IO.InvalidDataException("安装步态文件内容校验失败："+item.name);
            }
            return loaded;
        },token);
    }

    private void PollRouteSolve()
    {
        if(!RouteSolving)return;
        var draft=routePlayblast;
        if(draft.token.IsCancellationRequested||draft.project!=Project||draft.revision!=Revision){CancelRouteRehearsal(draft);return;}
        try{
            if(routeMedia!=null){
                if(!routeMedia.IsCompleted)return;
                ValidateRoute(draft);
                var loaded=routeMedia.GetAwaiter().GetResult();
                routeMedia=null;
                foreach(var item in loaded)MotionBvhMedia.Accept(item);
                routeSolve=Stage.BeginWalkSolve(draft.actor,draft.calculation.Result,draft.start,draft.end,Project.fps,routeGait,routeSolveCancel.Token);
                return;
            }
            if(!routeSolve.IsCompleted)return;
            ValidateRoute(draft);
            var walk=routeSolve.GetAwaiter().GetResult();
            routeSolve=null;routeSolveCancel.Dispose();routeSolveCancel=null;
            CacheRouteRehearsal(draft,draft.calculation.Result,walk);
        }catch(Exception ex){
            CancelRouteRehearsal(draft);
            Status=PlayblastIssue=ex.Message;
        }
    }

    private static void InstallRouteGait(DirectorProject document,List<ProjectMotion> gait)
    {
        foreach(var motion in gait){
            var existing=MotionBvhMedia.Settings(document,motion.asset);
            if(existing==null)document.importedMotions.Add(JsonUtility.FromJson<ProjectMotion>(JsonUtility.ToJson(motion)));
            else if(string.IsNullOrEmpty(existing.locomotion)){
                existing.locomotion=motion.locomotion;
                if(string.IsNullOrWhiteSpace(existing.credit))existing.credit=motion.credit;
                if(existing.joints==null || existing.joints.Count==0)existing.joints=motion.joints.ConvertAll(j=>
                    new ActorChannelBinding{semantic=j.semantic,source=j.source});
            }
        }
    }

    private void CacheRouteRehearsal(RouteDraft draft,ActorRoutePlanner plan,SolvedWalk walk)
    {
        var rehearsal=draft.rehearsal;
        if(rehearsal==null){
            var keys=new List<MoveKey>(plan.keys);
            void UseEndpoint(int key,int sample){
                var from=keys[key];var pose=walk.samples[sample];
                keys[key]=new MoveKey{frame=from.frame,position=pose.root,yaw=pose.yaw,ease=from.ease,smartWalk=from.smartWalk,smartEnd=from.smartEnd};
                walk.route[key]=keys[key];
            }
            UseEndpoint(0,0);UseEndpoint(keys.Count-1,walk.samples.Length-1);
            var preview=JsonUtility.FromJson<DirectorProject>(draft.original);
            InstallRouteGait(preview,routeGait);
            var settings=RouteSettingsWithTiming(draft);
            var actor=preview.actors.Find(a=>a.id==draft.actor.id);
            InstallRoute(actor,draft,settings,keys,walk);
            Stage.FitWalkRecording(preview,actor,walk);
            rehearsal=new RouteRehearsal{document=preview,keys=keys,gait=routeGait,walk=walk};
            routeGait=null;
            draft.rehearsal=rehearsal;
        }
        rehearsal.complete=false;
        rehearsal.screenRoots=new Vector3[draft.end-draft.start+1];
        InvalidateTrace();EndCombatRehearsal();
        var view=Stage.FilmCamera;
        routeStagePrepared=true;
        cameraWasEnabled=view.enabled;view.enabled=false;
        Stage.Prepare(rehearsal.document);
        PrepareRouteCamera(draft,plan);
        StartPlayblast(draft.start,draft.end,rehearsal.document,false);
    }

    private void PrepareRouteCamera(RouteDraft draft,ActorRoutePlanner plan)
    {
        var rehearsal=draft.rehearsal;
        var view=Stage.FilmCamera;
        var bounds=new Bounds(plan.preview[0],Vector3.zero);
        foreach(var point in plan.preview)bounds.Encapsulate(point);
        foreach(var sample in rehearsal.walk.samples){
            bounds.Encapsulate(new Vector3(sample.root.x,bounds.min.y,sample.root.z));
            bounds.Encapsulate(new Vector3(sample.root.x,bounds.max.y,sample.root.z));
        }
        if(Stage.GetActorBounds(draft.actor.id,out var body)){
            var padding=body.size;
            bounds.Expand(new Vector3(padding.x,padding.y,padding.z));
            bounds.center+=Vector3.up*padding.y*.5f;
        }
        var node=new GameObject("走位预演机位",typeof(Camera)){hideFlags=HideFlags.HideAndDontSave};
        node.transform.SetParent(transform,false);
        routeCamera=node.GetComponent<Camera>();
        routeCamera.CopyFrom(view);routeCamera.enabled=false;routeCamera.targetTexture=null;
        routeCamera.usePhysicalProperties=false;routeCamera.orthographic=false;routeCamera.fieldOfView=34;
        var heading=plan.preview[plan.preview.Count-1]-plan.preview[0];heading.y=0;
        var side=Vector3.Cross(Vector3.up,heading.normalized);
        // 优先在绕行线的外侧审片，避免把绕过的阻挡物放在镜头与演员之间。
        float excursion=0;
        foreach(var point in plan.preview){
            float offset=Vector3.Dot(side,point-plan.preview[0]);
            if(Mathf.Abs(offset)>Mathf.Abs(excursion))excursion=offset;
        }
        if((Mathf.Abs(excursion)>draft.settings.radius?excursion:Vector3.Dot(side,view.transform.position-bounds.center))<0)side=-side;
        // 取高角度越过绕行的遮挡物，同时保留全身可读的侧面。
        var toward=(-side-Vector3.up*.65f).normalized;
        var rotation=Quaternion.LookRotation(toward);
        float Extent(Vector3 axis)=>Vector3.Dot(bounds.extents,new Vector3(Mathf.Abs(axis.x),Mathf.Abs(axis.y),Mathf.Abs(axis.z)));
        float distance=Extent(toward)+1.18f*Mathf.Max(Extent(rotation*Vector3.up),Extent(rotation*Vector3.right)/Project.Aspect)/Mathf.Tan(17*Mathf.Deg2Rad);
        routeCamera.transform.SetPositionAndRotation(bounds.center-toward*distance,rotation);
        routeCamera.rect=new Rect(0,0,1,1);routeCamera.aspect=Project.Aspect;
        rehearsal.screenGoal=routeCamera.WorldToViewportPoint(plan.preview[plan.preview.Count-1]);
    }

    private void CaptureRouteFrame(RouteDraft draft,int frame)
    {
        var rehearsal=draft.rehearsal;
        if(!Stage.GetActorPosition(draft.actor.id,out var root))throw new InvalidOperationException("步态预演找不到当前演员。");
        rehearsal.screenRoots[frame-draft.start]=routeCamera.WorldToViewportPoint(root);
        draft.frameCaptured?.Invoke(frame);
        if(frame==draft.end){
            rehearsal.arrival=root;
            rehearsal.arrivalError=Vector2.Distance(new Vector2(root.x,root.z),draft.goal);
            draft.frameCaptured=null;
        }
    }

    internal void ReplayRouteRehearsal(RouteDraft draft)
    {
        if(!IsRouteRehearsing(draft)||!PlayblastReady)return;
        StopPlayback();Frame=draft.start;Evaluate();TogglePlay();
    }

    internal void CancelRouteRehearsal(RouteDraft draft)
    {
        if(!IsRouteRehearsing(draft))return;
        StopPlayback();DiscardPlayblast();Frame=draft.start;Evaluate();
    }

    private void ReleaseRoutePlayblast()
    {
        if(!RouteRehearsing)return;
        routePlayblast.frameCaptured=null;
        routePlayblast=null;
        if(routeSolveCancel!=null){
            routeSolveCancel.Cancel();routeSolveCancel.Dispose();routeSolveCancel=null;
        }
        if(routeSolve!=null){
            _=routeSolve.ContinueWith(t=>{_=t.Exception;},TaskContinuationOptions.OnlyOnFaulted);
            routeSolve=null;
        }
        if(routeMedia!=null){
            _=routeMedia.ContinueWith(t=>{_=t.Exception;},TaskContinuationOptions.OnlyOnFaulted);
            routeMedia=null;
        }
        routeGait=null;
        if(routeCamera!=null){Destroy(routeCamera.gameObject);routeCamera=null;}
        bool restore=routeStagePrepared;routeStagePrepared=false;
        if(restore&&Stage!=null)Stage.Prepare(Project);
    }

    internal void ApplyRoute(RouteDraft draft,bool preserveSteps=false)
    {
        ValidateRoute(draft);
        var plan=draft.calculation.GetAwaiter().GetResult();
        var rehearsal=draft.rehearsal;
        if(preserveSteps&&rehearsal?.complete!=true)throw new InvalidOperationException("请先完成真实步态预演。");
        CancelRouteRehearsal(draft);
        var walk=preserveSteps?rehearsal.walk:null;
        var keys=preserveSteps?rehearsal.keys:plan.keys;
        Edit(walk==null?"应用绕障行走 · "+keys.Count+" 键":$"已记录行走和步态 · 到达偏差 {rehearsal.arrivalError*100:0.0} 厘米",()=>{
            if(walk!=null)InstallRouteGait(Project,rehearsal.gait);
            InstallRoute(draft.actor,draft,RouteSettingsWithTiming(draft),keys,walk);
        });
    }
}
