using System;
using System.Collections.Generic;
using System.Linq;
using UnityEngine;

public sealed partial class DirectorWorkbench
{
    string m_ContactId="",m_TransferId="",m_ContactMode="手部接触";
    static readonly string[] HandSides={"Left","Right"};
    static string HandTitle(string h)=>h=="Left"?"左手":"右手";
    string ContactActorName(string id)=>P.actors.Find(x=>x.id==id)?.name??"演员缺失";
    string ContactPropName(string id)=>P.props.Find(x=>x.id==id)?.name??"道具缺失";
    void ContactStatus(DirectorDeskColumn c,string id,bool transfer,bool surfaces=false)
    {
        if(!m_App.Stage.TryGetContact(id,out var s)){Small(c,"当前帧在作用区间外");return;}
        Small(c,s.description+(String.IsNullOrEmpty(s.owner)?"":" · 持有人 "+ContactActorName(s.owner)));
        if(!s.hasPoint)return;
        if(surfaces){
            Small(c,"掌垫标记间距 "+(s.error*100).ToString("0.0")+" cm");
            if(s.reachShortfall>.0005f)
                Small(c,"按当前腕向，伸直仍差 "+(s.reachShortfall*100).ToString("0.0")+" cm。可到演员的「走位」调近。");
        }else{
            Small(c,(transfer?"交接帧握点对齐误差 ":"掌心至目标误差 ")+(s.error*100).ToString("0.0")+" cm　"+(s.reachable?"可达":"超出臂长"));
        }
    }
    void ContactsInspector(DirectorDeskColumn c,CastActor actor)
    {
        Tabs(c,new[]{"手部接触","道具交接"},m_ContactMode,v=>{m_ContactMode=v;m_Drafts.Clear();});
        if(m_ContactMode=="道具交接"){TransferInspector(c,actor);return;}
        var targets=P.props.Where(p=>PropSockets.For(p).Any(s=>!s.join)).ToArray();
        var others=P.actors.Where(a=>a.id!=actor.id).ToArray();
        if(B(c.Row(28),"＋ 在当前帧扶住目标",false,true)){
            if(targets.Length==0 && others.Length==0){Remember("可在道具的接点与拼装中点选手扶位置，或添加第二位演员。");return;}
            var key=new HandContactKey{id=DirectorProject.Id(),actor=actor.id,fadeIn=Math.Min(5,Frame)};
            key.start=Frame-key.fadeIn;key.hold=Math.Min(18,Last-Frame+1);key.fadeOut=Math.Min(5,Last-Frame-key.hold+1);
            key.actorTarget=targets.Length==0;
            if(key.actorTarget)key.target=others[0].id;
            else{key.target=targets[0].id;key.socket=PropSockets.For(targets[0]).First(s=>!s.join).id;}
            Commit("已添加手部接触",()=>{if(P.contacts==null)P.contacts=new List<HandContactKey>();P.contacts.Add(key);});m_ContactId=key.id;
        }
        if(P.contacts==null)return;
        foreach(var q in P.contacts.Where(x=>x.actor==actor.id)){
            if(B(c.Row(25),q.start+" f　"+HandTitle(q.hand)+" → "+(q.actorTarget?ContactActorName(q.target):ContactPropName(q.target)),m_ContactId==q.id)){
                m_ContactId=q.id;m_Drafts.Clear();m_App.Seek(Math.Min(Last,q.start+q.fadeIn));
            }
        }
        var v1=P.contacts.Find(x=>x.id==m_ContactId && x.actor==actor.id);if(v1==null)return;
        Choose(c,"接触手",v1.hand,HandSides,HandTitle,h=>Commit("切换接触手",()=>v1.hand=h));
        if(others.Length>0 && targets.Length>0 && B(c.Row(25),v1.actorTarget?"目标类型 · 演员的手":"目标类型 · 道具接点")){
            Commit("切换接触目标类型",()=>{v1.actorTarget=!v1.actorTarget;v1.target=v1.actorTarget?others[0].id:targets[0].id;
                if(!v1.actorTarget)v1.socket=PropSockets.For(targets[0]).First(s=>!s.join).id;});
        }
        if(v1.actorTarget){
            Choose(c,"目标演员",v1.target,others.Select(x=>x.id).ToArray(),ContactActorName,x=>Commit("修改目标演员",()=>v1.target=x));
            Choose(c,"目标手",v1.targetHand,HandSides,HandTitle,x=>Commit("修改目标手",()=>v1.targetHand=x));
            var mode=c.Row(26);
            if(B(Part(mode,0,2),"掌面接触",v1.orientToSurface) && !v1.orientToSurface)Commit("两掌表面贴合",()=>v1.orientToSurface=true);
            if(B(Part(mode,1,2),"仅对齐掌心点",!v1.orientToSurface) && v1.orientToSurface)Commit("对齐掌心点",()=>v1.orientToSurface=false);
        }else{
            Choose(c,"固定道具",v1.target,targets.Select(x=>x.id).ToArray(),ContactPropName,id=>Commit("修改接触道具",()=>{
                v1.target=id;v1.socket=PropSockets.For(P.props.Find(x=>x.id==id)).First(s=>!s.join).id;}));
            var prop=P.props.Find(x=>x.id==v1.target);
            if(prop!=null){var sockets=PropSockets.For(prop).Where(s=>!s.join).ToArray();
                Choose(c,"接点",v1.socket,sockets.Select(s=>s.id).ToArray(),id=>sockets.Where(s=>s.id==id).Select(s=>s.label).FirstOrDefault()??id,
                    id=>Commit("修改道具接点",()=>v1.socket=id));}
            if(B(c.Row(25),"掌心贴向表面",v1.orientToSurface))Commit("修改手掌朝向",()=>v1.orientToSurface=!v1.orientToSurface);
        }
        var r=c.Row(44);Int(Part(r,0,2),"cStart","开始帧",v1.start);Num(Part(r,1,2),"cWeight","伸手权重",v1.weight);
        r=c.Row(44);Int(Part(r,0,3),"cIn","伸手帧",v1.fadeIn);Int(Part(r,1,3),"cHold","保持帧",v1.hold);Int(Part(r,2,3),"cOut","收手帧",v1.fadeOut);
        Apply(c,"应用接触区间",()=>{v1.start=I("cStart",v1.start,0,Last);int remaining=Last-v1.start+1;
            v1.fadeIn=Math.Min(remaining-1,I("cIn",v1.fadeIn,0,Last));v1.hold=Math.Min(remaining-v1.fadeIn,I("cHold",v1.hold,1,Last+1));
            v1.fadeOut=Math.Min(remaining-v1.fadeIn-v1.hold,I("cOut",v1.fadeOut,0,Last));v1.weight=F("cWeight",v1.weight,0,1);});
        ContactStatus(c,v1.id,false,v1.actorTarget && v1.orientToSurface);
        if(B(c.Row(25),"删除此次接触"))Commit("已删除手部接触",()=>P.contacts.Remove(v1));
    }
    void TransferInspector(DirectorDeskColumn c,CastActor giver)
    {
        var others=P.actors.Where(a=>a.id!=giver.id).ToArray();
        if(B(c.Row(28),"＋ 从当前帧开始递物",false,true))OpenHandoffDraft(null,giver);
        if(P.handoffs==null)return;
        foreach(var q in P.handoffs.Where(x=>x.giver==giver.id)){
            if(B(c.Row(25),q.frame+" f　"+ContactPropName(q.prop)+" → "+ContactActorName(q.receiver),m_TransferId==q.id)){
                m_TransferId=q.id;m_Drafts.Clear();m_App.Seek(q.frame);}
        }
        var transfer=P.handoffs.Find(x=>x.id==m_TransferId && x.giver==giver.id);if(transfer==null)return;
        Choose(c,"交接的道具",transfer.prop,P.props.Select(x=>x.id).ToArray(),ContactPropName,x=>Commit("切换交接道具",()=>transfer.prop=x));
        Choose(c,"给出手",transfer.giverHand,HandSides,HandTitle,x=>Commit("修改给出手",()=>transfer.giverHand=x));
        Choose(c,"接收演员",transfer.receiver,others.Select(x=>x.id).ToArray(),ContactActorName,x=>Commit("修改接收演员",()=>transfer.receiver=x));
        Choose(c,"接收手",transfer.receiverHand,HandSides,HandTitle,x=>Commit("修改接收手",()=>transfer.receiverHand=x));
        if(B(c.Row(26),"允许接收者补步",transfer.stepToReach))Commit("更改交接步法",()=>transfer.stepToReach=!transfer.stepToReach);
        if(B(c.Row(26),"这次让交接落空",transfer.missOnPurpose))Commit("更改交接结果",()=>transfer.missOnPurpose=!transfer.missOnPurpose);
        Num(c.Row(44),"xBody","身体参与权重（0–1）",transfer.bodyWeight);
        Apply(c,"应用身体参与权重",()=>transfer.bodyWeight=F("xBody",transfer.bodyWeight,0,1));
        TransferPointInspector(c,transfer);
        TransferGripInspector(c,transfer);
        var r=c.Row(44);Int(Part(r,0,3),"xStart","开始持有帧",transfer.carryStart);Int(Part(r,1,3),"xFrame","交接帧",transfer.frame);Int(Part(r,2,3),"xEnd","结束帧（-1 到片尾）",transfer.carryEnd);
        r=c.Row(44);Int(Part(r,0,3),"xIn","提前伸手帧",transfer.approach);Int(Part(r,1,3),"xOut","收回帧",transfer.release);Num(Part(r,2,3),"xGap","容差 cm",transfer.tolerance*100);
        Vector(c,"xGrip","道具局部握点（米）",transfer.gripLocal);
        if(B(c.Row(25),"接收人使用独立握点",transfer.separateGrips))Commit("切换接收握点",()=>transfer.separateGrips=!transfer.separateGrips);
        if(transfer.separateGrips)Vector(c,"xReceiveGrip","接收握点（道具局部米）",transfer.receiverGripLocal);
        Apply(c,"应用交接设置",()=>{transfer.carryStart=I("xStart",transfer.carryStart,0,Last);transfer.frame=I("xFrame",transfer.frame,transfer.carryStart,Last);
            int end=I("xEnd",transfer.carryEnd,-1,Last+1);transfer.carryEnd=end<0?-1:Mathf.Max(end,transfer.frame+1);
            transfer.approach=I("xIn",transfer.approach,0,Last);transfer.release=I("xOut",transfer.release,0,Last);
            transfer.gripLocal=ReadVector("xGrip",transfer.gripLocal);
            if(transfer.separateGrips)transfer.receiverGripLocal=ReadVector("xReceiveGrip",transfer.receiverGripLocal);
            transfer.tolerance=F("xGap",transfer.tolerance*100,.1f,10f)*.01f;ReadTransferGripWeights(transfer);});
        ContactStatus(c,transfer.id,true);
        RetakeInspector(c,giver,null,null,transfer);
        if(B(c.Row(25),"删除此次交接"))Commit("已删除道具交接",()=>P.handoffs.Remove(transfer));
    }
    void TransferPointInspector(DirectorDeskColumn c,PropHandoff cue)
    {
        if(B(c.Row(28),"在画面点交接位置",m_Place==Place.Handoff)){
            m_App.Seek(cue.frame);
            if(m_App.Stage.TryGetContact(cue.id,out var state) && state.hasPoint){
                m_Place=Place.Handoff;m_ShowTrace=false;storyboardView=0;
            }else Remember("请检查两位演员的手骨和交接道具。");
        }
        if(!cue.fixedPoint)return;
        var step=c.Row(26);
        if(B(Part(step,0,2),"近 5 厘米"))Commit("交接点向镜头靠近",()=>cue.worldPoint-=Cam.transform.forward*.05f);
        if(B(Part(step,1,2),"远 5 厘米"))Commit("交接点远离镜头",()=>cue.worldPoint+=Cam.transform.forward*.05f);
        if(B(c.Row(25),"恢复双手之间的自动位置"))Commit("恢复自动交接点",()=>cue.fixedPoint=false);
    }
    bool ViewportHandoff()
    {
        bool placing=m_Place==Place.Handoff;
        if(m_View!=View.Cast || m_Tab!="接触" || m_ContactMode!="道具交接"){
            if(placing)m_Place=Place.None;
            return false;
        }
        var cue=P.handoffs?.Find(q=>q.id==m_TransferId && q.giver==Actor?.id);
        if(cue==null || Frame!=cue.frame || !m_App.Stage.TryGetContact(cue.id,out var state) || !state.hasPoint){
            if(placing)m_Place=Place.None;
            return false;
        }
        Vector3 p=cue.fixedPoint?cue.worldPoint:state.target;
        Vector3 uv=Cam.WorldToViewportPoint(p);
        if(uv.z>0 && uv.x>=0 && uv.x<=1 && uv.y>=0 && uv.y<=1){
            var at=new Vector2(m_Film.x+uv.x*m_Film.width,m_Film.yMax-uv.y*m_Film.height);
            var color=state.reachable?DirectorWorkbenchSkin.Gold:new Color(1,.32f,.21f);
            Fill(new Rect(at.x-8,at.y-1,17,2),color);Fill(new Rect(at.x-1,at.y-8,2,17),color);
        }
        var e=Event.current;
        if(placing && GUI.enabled && e.type==EventType.MouseDown && e.button==0 && m_Film.Contains(e.mousePosition)){
            var plane=new Plane(Cam.transform.forward,p);var ray=ViewRay(e.mousePosition);
            if(plane.Raycast(ray,out float distance)){
                var point=ray.GetPoint(distance);
                Commit("在画面定交接位置",()=>{cue.fixedPoint=true;cue.worldPoint=point;});
                m_Place=Place.None;
            }
            e.Use();
        }
        return placing;
    }
    void DrawContactLane(Rect lane,CastActor actor)
    {
        if(actor==null)return;
        if(P.contacts!=null)foreach(var q in P.contacts.Where(x=>x.actor==actor.id)){
            var r=Bar(lane,q.start,q.start+q.Length);Segment(r,HandTitle(q.hand)+"接触",ActColor);
            if(GUI.enabled&&Down(r)){Select(View.Cast,actor.id);m_Tab="接触";m_ContactMode="手部接触";m_ContactId=q.id;m_App.Seek(q.start+q.fadeIn);
                SetGrip(Track.Contact,q.start,0,Mathf.Max(0,P.duration-q.Length),f=>q.start=f);}
        }
        if(P.handoffs!=null)foreach(var q in P.handoffs.Where(x=>x.giver==actor.id)){
            var r=Marker(lane,q.frame,DirectorWorkbenchSkin.Gold,m_TransferId==q.id);
            if(GUI.enabled&&Down(r)){Select(View.Cast,actor.id);m_Tab="接触";m_ContactMode="道具交接";m_TransferId=q.id;m_App.Seek(q.frame);
                SetGrip(Track.Contact,q.frame,q.carryStart,q.carryEnd<0?Last:q.carryEnd-1,f=>q.frame=f);}
        }
    }
}

