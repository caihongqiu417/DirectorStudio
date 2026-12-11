using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading;
using UnityEngine;

public sealed partial class DirectorWorkbench
{
    bool wholeRouteOpen;

    void WholeRouteInspector(DirectorDeskColumn c,CastActor actor)
    {
        if(B(c.Row(29),"平移整条走位",wholeRouteOpen)){
            wholeRouteOpen=!wholeRouteOpen;m_Drafts.Clear();m_Place=Place.None;
        }
        if(!wholeRouteOpen)return;

        Small(c,"演员起点与 "+actor.path.Count+" 个路点一起移动");
        if(B(c.Row(30),"在地面点此帧的新位置",m_Place==Place.WholeRoute)){
            m_App.Seek(Frame);m_ShowTrace=false;storyboardView=0;m_Place=Place.WholeRoute;
        }
        Vector(c,"routeShift","沿世界坐标轴平移（米）",Vector3.zero);
        if(B(c.Row(30),"应用整条走位偏移",false,true)){
            if(m_Invalid.Count>0){Remember("请检查数值："+m_Invalid[0]);return;}
            m_Place=Place.None;ShiftWholeRoute(actor,ReadVector("routeShift",Vector3.zero));
        }
    }

    void ShiftWholeRoute(CastActor actor,Vector3 delta)
    {
        if(delta==Vector3.zero){Remember("演员已在这个位置。");return;}
        Commit("已平移 "+actor.name+" 的整条走位",()=>{
            // 早于首个路点的帧读演员起点，两处须一起移，才能保留首段表演。
            actor.position+=delta;
            foreach(var key in actor.path)key.position+=delta;
        });
        GUI.FocusControl(null);
    }

    CastActor routeActor;ActorRouteSettings routeCfg;
    bool routeOpen,showBlockers;int routeEnd;Vector2 routeGoal;
    string routeMessage="";DirectorApp.RouteDraft routeDraft;CancellationTokenSource routeCancel;

    DirectorApp.RouteDraft smartDraft;CancellationTokenSource smartCancel;bool smartStarted;
    void CancelSmartWalk()
    {
        var task=smartDraft?.calculation;
        smartCancel?.Cancel();smartCancel?.Dispose();smartCancel=null;
        if(task!=null)_=task.ContinueWith(t=>{_=t.Exception;},System.Threading.Tasks.TaskContinuationOptions.OnlyOnFaulted);
        smartDraft=null;smartStarted=false;m_Drafts.Clear();
    }
    void SmartWalkInspector(DirectorDeskColumn c,CastActor a)
    {
        if(smartDraft==null){
            var start=a.path.Find(k=>k.smartWalk);
            var end=a.path.Find(k=>k.smartEnd);
            if(start==null||end==null)return;
            if(end.frame<=start.frame){Small(c,"智能行走终点须晚于起点。");return;}
            var keys=a.path.Where(k=>k.frame>=start.frame&&k.frame<=end.frame).OrderBy(k=>k.frame).ToList();
            if(keys.Count<2){Small(c,"起点与终点之间至少需要两个关键帧。");return;}
            Small(c,"智能行走　第 "+start.frame+" → "+end.frame+" 帧 · "+keys.Count+" 个路径点");
            if(B(c.Row(29),"离线求解智能行走",false,true)){
                try{
                    CancelSmartWalk();smartCancel=new CancellationTokenSource();
                    smartDraft=m_App.PlanRouteKeys(a,m_App.RouteSettingsFor(a),keys,smartCancel.Token);
                }catch(Exception e){CancelSmartWalk();Small(c,e.Message);}
            }
            return;
        }
        if(m_App.IsRouteRehearsing(smartDraft)){
            if(m_App.PlayblastReady){
                Small(c,"预演完成 · 到点偏差 "+(smartDraft.rehearsal.arrivalError*100).ToString("0.0")+" 厘米");
                var r=c.Row(29);
                if(B(Part(r,0,2),"采用真实步态",false,true)){try{m_App.ApplyRoute(smartDraft,true);}catch(Exception e){Small(c,e.Message);}CancelSmartWalk();}
                if(B(Part(r,1,2),"重播"))m_App.ReplayRouteRehearsal(smartDraft);
                if(B(c.Row(29),"放弃")){m_App.CancelRouteRehearsal(smartDraft);CancelSmartWalk();}
            }else{
                Small(c,m_App.RouteSolving?"正在匹配步态并求解…":"正在生成步态预演…");
                if(B(c.Row(29),"取消求解")){m_App.CancelRouteRehearsal(smartDraft);CancelSmartWalk();}
            }
            return;
        }
        if(smartDraft.calculation.IsFaulted){Small(c,smartDraft.calculation.Exception.GetBaseException().Message);CancelSmartWalk();return;}
        if(!smartDraft.calculation.IsCompleted){Small(c,"正在规划路线…");if(B(c.Row(29),"取消求解"))CancelSmartWalk();return;}
        if(!smartStarted){
            try{m_App.BeginRouteRehearsal(smartDraft);smartStarted=true;}
            catch(Exception e){Small(c,e.Message);CancelSmartWalk();}
        }else if(!string.IsNullOrEmpty(m_App.PlayblastIssue)){
            Small(c,"步态预演未完成："+m_App.PlayblastIssue);
            CancelSmartWalk();
        }
    }
    void CancelRoute()
    {
        routeCancel?.Cancel();routeCancel?.Dispose();routeCancel=null;routeDraft=null;
        if(m_Place==Place.RouteGoal)m_Place=Place.None;
    }
    void SetRouteGoal(Vector3 p)
    {
        routeGoal=new Vector2(p.x,p.z);m_Drafts.Remove("rgx");m_Drafts.Remove("rgz");
        CancelRoute();routeMessage="已设置终点，可预览路线。";
    }
    void OpenRoute(CastActor actor)
    {
        wholeRouteOpen=false;if(m_Place==Place.WholeRoute)m_Place=Place.None;
        CancelRoute();routeActor=actor;routeOpen=true;showBlockers=false;routeMessage="";
        routeCfg=actor.routePlanning!=null&&actor.routePlanning.configured?
            JsonUtility.FromJson<ActorRouteSettings>(JsonUtility.ToJson(actor.routePlanning)):new ActorRouteSettings();
        if(!routeCfg.configured){
            if(m_App.Stage.GetActorBounds(actor.id,out var bounds)){
                routeCfg.height=Mathf.Clamp(bounds.size.y,.35f,5);routeCfg.radius=Mathf.Clamp(routeCfg.height*.18f,.09f,1);
                routeCfg.step=Mathf.Min(routeCfg.step,routeCfg.height*.22f);}
            foreach(var prop in P.props)if(!prop.walkSurface && prop.asset!="FloorTile")routeCfg.blockers.Add(prop.id);
        }
        routeCfg.blockers.RemoveAll(id=>!P.props.Exists(p=>p.id==id));routeCfg.configured=true;
        StagePlayback.Route(actor,Frame,out var start,out _);routeGoal=new Vector2(start.x,start.z+3);
        routeEnd=Math.Min(Last,Frame+P.fps*3);m_Drafts.Clear();
        if(routeCfg.originFrame==Frame&&routeCfg.targetFrame>Frame&&routeCfg.targetFrame<=Last){routeEnd=routeCfg.targetFrame;routeGoal=routeCfg.destination;}
    }
    internal void OpenRouteExample()
    {
        var actor=P.actors.Find(a=>a.routePlanning!=null&&a.routePlanning.configured&&a.routePlanning.targetFrame>a.routePlanning.originFrame);
        if(actor==null)return;
        Select(View.Cast,actor.id);m_Tab="走位";m_App.Seek(actor.routePlanning.originFrame);OpenRoute(actor);
    }
    void RouteInspector(DirectorDeskColumn c,CastActor a)
    {
        if(routeOpen&&routeActor!=a){CancelRoute();routeOpen=false;}
        if(B(c.Row(29),"规划绕障走位",routeOpen)){
            if(routeOpen){CancelRoute();routeOpen=false;}else OpenRoute(a);
        }
        if(!routeOpen)return;
        var r=c.Row(44);Num(Part(r,0,2),"rgx","终点 X（米）",routeGoal.x);Num(Part(r,1,2),"rgz","终点 Z（米）",routeGoal.y);
        if(B(c.Row(26),"在视口点选终点",m_Place==Place.RouteGoal))m_Place=Place.RouteGoal;
        r=c.Row(44);Int(Part(r,0,2),"rgend","到达帧",routeEnd);Num(Part(r,1,2),"rgmargin","搜索边距（米）",routeCfg.margin);
        r=c.Row(44);Num(Part(r,0,2),"rgr","胶囊半径（米）",routeCfg.radius);Num(Part(r,1,2),"rgh","总高（米）",routeCfg.height);
        r=c.Row(44);Num(Part(r,0,2),"rgstep","可跨高度（米）",routeCfg.step);Num(Part(r,1,2),"rgslope","地面坡度上限（度）",routeCfg.slope);
        if(B(c.Row(26),"阻挡布景 · "+routeCfg.blockers.Count+" 件",showBlockers))showBlockers=!showBlockers;
        if(showBlockers){
            Small(c,"选中表示阻挡。可取消地板与目标物。");
            foreach(var p in P.props){bool selected=routeCfg.blockers.Contains(p.id);if(B(c.Row(24),p.name,selected)){
                if(selected)routeCfg.blockers.Remove(p.id);else routeCfg.blockers.Add(p.id);CancelRoute();}}
        }
        Small(c,"当前帧道具按旋转包围盒计算。");
        Small(c,"地表与低台阶可走，演员不作障碍。");
        var goal=new Vector2(F("rgx",routeGoal.x),F("rgz",routeGoal.y));int end=I("rgend",routeEnd,0,Last);
        routeCfg.radius=F("rgr",routeCfg.radius,.06f,3);routeCfg.height=F("rgh",routeCfg.height,.12f,8);
        routeCfg.margin=F("rgmargin",routeCfg.margin,1,25);routeCfg.step=F("rgstep",routeCfg.step,0,2);routeCfg.slope=F("rgslope",routeCfg.slope,0,84);
        if(routeDraft!=null&&(routeDraft.start!=Frame||routeDraft.project!=P||routeDraft.end!=end||routeDraft.goal!=goal||
           JsonUtility.ToJson(routeDraft.settings)!=JsonUtility.ToJson(routeCfg))){CancelRoute();routeMessage="输入已改变，请重新预览。";}
        if(routeDraft!=null&&routeDraft.calculation.IsFaulted){
            routeMessage=routeDraft.calculation.Exception.GetBaseException().Message;CancelRoute();
        }
        if(B(c.Row(29),routeDraft!=null&&!routeDraft.calculation.IsCompleted?"搜索中 · 取消":"预览路线",false,true)){
            if(routeDraft!=null&&!routeDraft.calculation.IsCompleted){CancelRoute();routeMessage="已取消，保留原走位。";}
            else if(m_Invalid.Count>0)routeMessage="请检查输入的数值。";
            else{
                CancelRoute();try{routeMessage="";routeCancel=new CancellationTokenSource();routeDraft=m_App.PlanRoute(a,routeCfg,goal,end,routeCancel.Token);}
                catch(Exception e){CancelRoute();routeMessage=e.Message;}
            }
        }
        if(routeDraft!=null&&routeDraft.calculation.Status==System.Threading.Tasks.TaskStatus.RanToCompletion){
            var result=routeDraft.calculation.Result;float speed=result.length*P.fps/(end-routeDraft.start);
            Small(c,result.length.ToString("0.00")+" 米 · 平均 "+speed.ToString("0.0")+" 米/秒");
            Small(c,result.keys.Count+" 个新键，两端连接原走位。");
            Small(c,routeDraft.start+"–"+end+" f，替换区间内 "+routeDraft.oldKeys+" 个旧键");
            RouteMap(c,result);
            if(routeDraft.movingObstacles>0)Small(c,"含 "+routeDraft.movingObstacles+" 件活动道具，仅按起始帧。");
            if(B(c.Row(29),"确认写入走位",false,true)){
                try{m_App.ApplyRoute(routeDraft);routeMessage="已写入，可撤销或逐键调整。";m_Drafts.Clear();routeEnd=end;routeGoal=goal;m_Move=-1;}
                catch(Exception e){routeMessage=e.Message;}CancelRoute();
            }
            if(B(c.Row(24),"放弃预览")){CancelRoute();routeMessage="已放弃，原走位保留。";}
        }
        if(routeMessage.Length>0)for(int i=0;i<routeMessage.Length;i+=16)Small(c,routeMessage.Substring(i,Math.Min(16,routeMessage.Length-i)));
    }
    void RouteMap(DirectorDeskColumn column,ActorRoutePlanner route)
    {
        var rect=column.Row(104);Fill(rect,new Color(.10f,.13f,.15f));if(Event.current.type!=EventType.Repaint)return;
        var first=route.world[0];var lo=new Vector2(first.x,first.z);var hi=lo;
        foreach(var v in route.world){var p=new Vector2(v.x,v.z);lo=Vector2.Min(lo,p);hi=Vector2.Max(hi,p);}
        float scale=Mathf.Min(rect.width/(hi.x-lo.x+2),rect.height/(hi.y-lo.y+2));var middle=(lo+hi)*.5f;
        Vector2 Pixel(Vector2 p)=>new Vector2(rect.width*.5f+(p.x-middle.x)*scale,rect.height*.5f-(p.y-middle.y)*scale);
        GUI.BeginGroup(rect);
        foreach(var b in route.Obstacles){for(int i=0;i<b.hull.Length;i++)Segment(Pixel(b.hull[i]),Pixel(b.hull[(i+1)%b.hull.Length]),1,new Color(.66f,.56f,.48f));}
        var prev=Pixel(lo);for(int i=0;i<route.world.Count;i++){var v=route.world[i];var p=Pixel(new Vector2(v.x,v.z));if(i>0)Segment(prev,p,2,DirectorWorkbenchSkin.Gold);
            Fill(new Rect(p.x-2,p.y-2,4,4),i==0?DirectorWorkbenchSkin.Accent:DirectorWorkbenchSkin.Gold);prev=p;}
        GUI.EndGroup();
    }
    void DrawRoutePreview()
    {
        if(!routeOpen||m_View!=View.Cast||Actor!=routeActor||m_Tab!="走位"||routeDraft==null||Frame!=routeDraft.start||
           routeDraft.calculation.Status!=System.Threading.Tasks.TaskStatus.RanToCompletion||Cam==null||Event.current.type!=EventType.Repaint)return;
        var points=routeDraft.calculation.Result.preview;
        GUI.BeginGroup(m_Film);
        Vector2 prev=default;bool seen=false;
        for(int i=0;i<points.Count;i++){var world=points[i];
            var uv=Cam.WorldToViewportPoint(world+Vector3.up*.04f);var p=new Vector2(uv.x*m_Film.width,(1-uv.y)*m_Film.height);
            if(uv.z<=Cam.nearClipPlane){seen=false;continue;}
            if(seen)Segment(prev,p,2,DirectorWorkbenchSkin.Gold);
            if(i==0||i==points.Count-1)Fill(new Rect(p.x-3,p.y-3,6,6),DirectorWorkbenchSkin.Gold);prev=p;seen=true;
        }
        GUI.EndGroup();
    }
}
