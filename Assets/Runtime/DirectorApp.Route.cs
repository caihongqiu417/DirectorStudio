using System;
using System.Collections.Generic;
using System.Threading;
using System.Threading.Tasks;
using UnityEngine;

/* 每次预览只读当前帧的布景。确认时再次核对工程与起始帧，写入一次可撤销的走位修改。 */
public sealed partial class DirectorApp
{
    internal sealed class RouteDraft
    {
        internal DirectorProject project;internal CastActor actor;internal ActorRouteSettings settings;
        internal string original;internal int start,end,oldKeys;
        internal Vector2 goal;internal Task<ActorRoutePlanner> calculation;
        internal int movingObstacles;
    }
    internal RouteDraft PlanRoute(CastActor actor,ActorRouteSettings settings,Vector2 goal,int end,CancellationToken token)
    {
        if(Playing)TogglePlay();
        if(!Project.actors.Contains(actor)||end<=Frame||end>=Project.duration)throw new InvalidOperationException("请在作品内指定较晚的到达帧。");
        if(settings.radius<.06f||settings.height<2*settings.radius||settings.step<0||settings.step>settings.height*.5f||
            settings.slope<0||settings.slope>=85||settings.margin<1||settings.margin>25)
            throw new InvalidOperationException("请检查胶囊尺寸、台阶高度、坡度与搜索边距。");
        var stage=Project.StageAt(Frame);var source=StageTerrainGrid.Read(stage);
        if(StageTerrainGrid.IsLand(stage)&&source==null)throw new InvalidOperationException("当前可塑布景还没有地形数据。");
        foreach(var cue in Project.stageCues)if(cue.frame>Frame&&cue.frame<=end&&
            (cue.settings.set!=stage.set||JsonUtility.ToJson(cue.settings.terrain)!=JsonUtility.ToJson(stage.terrain)))
            throw new InvalidOperationException("这段时间内会切换布景地形。请在切点前后分别规划。");
        // 后台只读取一份顶点副本。画地形、撤销或打开其他工程不会改动正在搜索的数据。
        StageTerrainGrid terrain=null;
        if(source!=null){terrain=new StageTerrainGrid{minX=source.minX,minZ=source.minZ,width=source.width,depth=source.depth};
            Array.Copy(source.vertices,terrain.vertices,source.vertices.Length);}
        var cfg=JsonUtility.FromJson<ActorRouteSettings>(JsonUtility.ToJson(settings));
        var draft=new RouteDraft{project=Project,actor=actor,settings=cfg,goal=goal,start=Frame,end=end,original=JsonUtility.ToJson(Project)};
        var blockers=new List<RouteBlocker>();
        foreach(string id in cfg.blockers){
            var prop=Project.props.Find(p=>p.id==id);
            if(prop==null)throw new InvalidOperationException("选中的阻挡道具已删除。请重新选择。");
            var root=scenery.PropTransform(id);var box=root?root.GetComponent<BoxCollider>():null;
            if(box==null)throw new InvalidOperationException("「"+prop.name+"」缺少已加载的几何包围盒。");
            blockers.Add(RouteBlocker.FromBox(new Bounds(box.center,box.size),root.localToWorldMatrix));
            if((prop.motion!=null&&prop.motion.Count>0)||(prop.physics!=null&&prop.physics.enabled)||(prop.wear!=null&&prop.wear.Count>0))draft.movingObstacles++;
        }
        StagePlayback.Route(actor,Frame,out var position,out _);
        draft.oldKeys=actor.path.FindAll(k=>k.frame>=draft.start&&k.frame<=end).Count;
        bool follow=actor.terrainFollow;int start=Frame;
        draft.calculation=Task.Run(()=>{token.ThrowIfCancellationRequested();var plan=new ActorRoutePlanner(cfg,terrain,blockers,token);
            plan.Build(position,goal,start,end,follow);return plan;},token);
        return draft;
    }
    internal void ApplyRoute(RouteDraft draft)
    {
        if(draft.project!=Project||draft.start!=Frame||Playing||Exporting||Tracing||draft.original!=JsonUtility.ToJson(Project))
            throw new InvalidOperationException("当前帧或作品内容已变，请重新预览。");
        var keys=draft.calculation.GetAwaiter().GetResult().keys;var actor=draft.actor;
        Edit("应用绕障走位 · "+keys.Count+" 键",()=>{
            actor.path.RemoveAll(k=>k.frame>=draft.start&&k.frame<=draft.end);
            draft.settings.originFrame=draft.start;draft.settings.targetFrame=draft.end;draft.settings.destination=draft.goal;
            actor.path.AddRange(keys);actor.path.Sort((a,b)=>a.frame.CompareTo(b.frame));actor.routePlanning=draft.settings;
        });
    }
}
