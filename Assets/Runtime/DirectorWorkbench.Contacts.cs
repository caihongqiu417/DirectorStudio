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
    void ContactStatus(DirectorDeskColumn c,string id,bool transfer)
    {
        if(!m_App.Stage.TryGetContact(id,out var s)){Small(c,"当前帧在作用区间外");return;}
        Small(c,s.description+(String.IsNullOrEmpty(s.owner)?"":" · 持有人 "+ContactActorName(s.owner)));
        if(s.hasPoint)Small(c,(transfer?"交接帧握点对齐误差 ":"掌心至目标误差 ")+(s.error*100).ToString("0.0")+" cm　"+(s.reachable?"可达":"超出臂长"));
    }
    void ContactsInspector(DirectorDeskColumn c,CastActor actor)
    {
        Tabs(c,new[]{"手部接触","道具交接"},m_ContactMode,v=>{m_ContactMode=v;m_Drafts.Clear();});
        if(m_ContactMode=="道具交接"){TransferInspector(c,actor);return;}
        var targets=P.props.Where(p=>PropSockets.For(p.asset).Any(s=>!s.join)).ToArray();
        var others=P.actors.Where(a=>a.id!=actor.id).ToArray();
        if(B(c.Row(28),"＋ 在当前帧扶住目标",false,true)){
            if(targets.Length==0 && others.Length==0){Remember("先放置带台面或窗台接点的道具，或添加第二位演员。");return;}
            var key=new HandContactKey{id=DirectorProject.Id(),actor=actor.id,fadeIn=Math.Min(5,Frame)};
            key.start=Frame-key.fadeIn;key.hold=Math.Min(18,Last-Frame+1);key.fadeOut=Math.Min(5,Last-Frame-key.hold+1);
            key.actorTarget=targets.Length==0;
            if(key.actorTarget)key.target=others[0].id;
            else{key.target=targets[0].id;key.socket=PropSockets.For(targets[0].asset).First(s=>!s.join).id;}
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
                if(!v1.actorTarget)v1.socket=PropSockets.For(targets[0].asset).First(s=>!s.join).id;});
        }
        if(v1.actorTarget){
            Choose(c,"目标演员",v1.target,others.Select(x=>x.id).ToArray(),ContactActorName,x=>Commit("修改目标演员",()=>v1.target=x));
            Choose(c,"目标手",v1.targetHand,HandSides,HandTitle,x=>Commit("修改目标手",()=>v1.targetHand=x));
        }else{
            Choose(c,"固定道具",v1.target,targets.Select(x=>x.id).ToArray(),ContactPropName,id=>Commit("修改接触道具",()=>{
                v1.target=id;v1.socket=PropSockets.For(P.props.Find(x=>x.id==id).asset).First(s=>!s.join).id;}));
            var prop=P.props.Find(x=>x.id==v1.target);
            if(prop!=null){var sockets=PropSockets.For(prop.asset).Where(s=>!s.join).ToArray();
                Choose(c,"接点",v1.socket,sockets.Select(s=>s.id).ToArray(),id=>sockets.Where(s=>s.id==id).Select(s=>s.label).FirstOrDefault()??id,
                    id=>Commit("修改道具接点",()=>v1.socket=id));}
            if(B(c.Row(25),"掌心贴向表面",v1.orientToSurface))Commit("修改手掌朝向",()=>v1.orientToSurface=!v1.orientToSurface);
        }
        var r=c.Row(44);Int(Part(r,0,2),"cStart","开始帧",v1.start);Num(Part(r,1,2),"cWeight","伸手权重",v1.weight);
        r=c.Row(44);Int(Part(r,0,3),"cIn","伸手帧",v1.fadeIn);Int(Part(r,1,3),"cHold","保持帧",v1.hold);Int(Part(r,2,3),"cOut","收手帧",v1.fadeOut);
        Apply(c,"应用接触区间",()=>{v1.start=I("cStart",v1.start,0,Last);int remaining=Last-v1.start+1;
            v1.fadeIn=Math.Min(remaining-1,I("cIn",v1.fadeIn,0,Last));v1.hold=Math.Min(remaining-v1.fadeIn,I("cHold",v1.hold,1,Last+1));
            v1.fadeOut=Math.Min(remaining-v1.fadeIn-v1.hold,I("cOut",v1.fadeOut,0,Last));v1.weight=F("cWeight",v1.weight,0,1);});
        ContactStatus(c,v1.id,false);
        if(B(c.Row(25),"删除此次接触"))Commit("已删除手部接触",()=>P.contacts.Remove(v1));
    }
    void TransferInspector(DirectorDeskColumn c,CastActor giver)
    {
        var others=P.actors.Where(a=>a.id!=giver.id).ToArray();
        if(B(c.Row(28),"＋ 在当前帧交接道具",false,true)){
            if(P.props.Count==0 || others.Length==0){Remember("交接需要第二位演员和一个独立道具。");return;}
            var q=new PropHandoff{id=DirectorProject.Id(),giver=giver.id,receiver=others[0].id,frame=Frame,
                prop=(P.props.FirstOrDefault(x=>x.asset=="Letter" || x.asset=="Book")??P.props[0]).id};
            Commit("已添加道具交接",()=>{if(P.handoffs==null)P.handoffs=new List<PropHandoff>();P.handoffs.Add(q);});m_TransferId=q.id;
        }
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
            transfer.tolerance=F("xGap",transfer.tolerance*100,.1f,10f)*.01f;});
        ContactStatus(c,transfer.id,true);
        if(B(c.Row(25),"删除此次交接"))Commit("已删除道具交接",()=>P.handoffs.Remove(transfer));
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

