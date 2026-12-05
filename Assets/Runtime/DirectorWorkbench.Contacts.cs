using System;
using System.Collections.Generic;
using System.Linq;
using UnityEngine;

public sealed partial class DirectorWorkbench
{
    string m_ContactId="",m_TransferId="",m_ContactMode="手部接触";
    bool m_ShowPartnerWeights;
    HandContactKey measuredContact;
    readonly float[] measuredTips=new float[5],measuredPartnerTips=new float[5];
    Vector2 measuredWristBends;
    static readonly string[] FingerNames={"拇指","食指","中指","环指","小指"};
    int measuredFrame,measuredRevision;
    static readonly string[] HandSides={"Left","Right"};
    static string HandTitle(string h)=>h=="Left"?"左手":"右手";
    string ContactActorName(string id)=>P.actors.Find(x=>x.id==id)?.name??"演员缺失";
    string ContactPropName(string id)=>P.props.Find(x=>x.id==id)?.name??"道具缺失";
    static string ContactAction(HandContactKey q)
    {
        if(!q.actorTarget || !q.orientToSurface)return "接触";
        if(q.partnerLoad>0)return "拉近";
        if(q.partnerLoad<0)return "推开";
        return q.partnerGrip>0 || q.targetGrip>0?"握持":"搭扶";
    }
    void PartnerPerformance(DirectorDeskColumn c,HandContactKey q)
    {
        var r=c.Row(26);
        bool open=q.partnerGrip==0 && q.targetGrip==0;
        if(B(Part(r,0,2),"掌面搭扶",open) && !open)
            Commit("保留双方原手型",()=>{q.partnerGrip=0;q.targetGrip=0;});
        if(B(Part(r,1,2),"双手握住",q.partnerGrip>0 && q.targetGrip>0) && (q.partnerGrip==0 || q.targetGrip==0))
            Commit("双手相握",()=>{q.partnerGrip=1;q.targetGrip=1;});

        r=c.Row(26);
        float strength=q.partnerLoad==0?1:Mathf.Abs(q.partnerLoad);
        if(B(Part(r,0,3),"无推拉",q.partnerLoad==0) && q.partnerLoad!=0)
            Commit("取消身体推拉",()=>q.partnerLoad=0);
        if(B(Part(r,1,3),"拉近",q.partnerLoad>0) && q.partnerLoad<=0)
            Commit("拉近对方",()=>q.partnerLoad=strength);
        if(B(Part(r,2,3),"推开",q.partnerLoad<0) && q.partnerLoad>=0)
            Commit("推开对方",()=>q.partnerLoad=-strength);

        if(B(c.Row(25),"分别调握力与发力帧",m_ShowPartnerWeights))m_ShowPartnerWeights=!m_ShowPartnerWeights;
        if(!m_ShowPartnerWeights)return;
        r=c.Row(44);
        Num(Part(r,0,2),"cGrip","本方握力（0–1）",q.partnerGrip);
        Num(Part(r,1,2),"cTargetGrip","对方握力（0–1）",q.targetGrip);
        Num(c.Row(44),"cLoad","身体推拉（−1 推开，+1 拉近）",q.partnerLoad);
        Int(c.Row(44),"cLoadDelay","开始发力距片段起点（帧）",q.loadDelay);
        if(q.partnerLoad!=0 && Frame>=q.start && Frame<q.start+q.fadeIn+q.hold &&
            B(c.Row(25),"从当前帧开始发力") && q.loadDelay!=Frame-q.start)
            Commit("按当前帧调整发力起点",()=>q.loadDelay=Frame-q.start);
        if(q.partnerGrip>0 || q.targetGrip>0)
            Num(c.Row(44),"cGripRoll","在自动握向上转腕（度）",q.gripRoll);
        if(q.partnerGrip>0 && m_App.Stage.GripFingerCount(q.actor,q.hand)==0)
            Small(c,ContactActorName(q.actor)+"的"+HandTitle(q.hand)+"缺少可驱动的指骨");
        if(q.targetGrip>0 && m_App.Stage.GripFingerCount(q.target,q.targetHand)==0)
            Small(c,ContactActorName(q.target)+"的"+HandTitle(q.targetHand)+"缺少可驱动的指骨");
    }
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
    void MeasurePartnerContact(DirectorDeskColumn c,HandContactKey cue)
    {
        if(B(c.Row(26),"测这一帧两人的指尖间隙")){
            if(m_App.Playing)m_App.Seek(Frame);
            measuredContact=m_App.Stage.MeasurePartnerTips(cue,measuredTips,measuredPartnerTips,out measuredWristBends)?cue:null;
            measuredFrame=Frame;measuredRevision=m_App.Revision;
            if(measuredContact==null)Remember("演员缺少可测的手部蒙皮。");
        }
        if(measuredContact!=cue||measuredFrame!=Frame||measuredRevision!=m_App.Revision)return;
        Small(c,"第 "+Frame+" 帧 · 指尖间隙（毫米）");
        void Row(string finger,string own,string partner){
            var row=c.Row(20,1);
            Text(Part(row,0,3),finger,m_Skin.Small);
            Text(Part(row,1,3),own,m_Skin.Small);
            Text(Part(row,2,3),partner,m_Skin.Small);
        }
        string Gap(float m)=>float.IsInfinity(m)?"—":(m*1000f).ToString("0.0",CI);
        Row("指尖","本方","对方");
        for(int i=0;i<FingerNames.Length;i++)Row(FingerNames[i],Gap(measuredTips[i]),Gap(measuredPartnerTips[i]));
        Small(c,"从指末节蒙皮顶点量到对手表面。");
        string Bend(float angle)=>float.IsNaN(angle)?"—":angle.ToString("0",CI)+"°";
        Row("腕弯",Bend(measuredWristBends.x),Bend(measuredWristBends.y));
        Small(c,"前臂与手背的夹角，伸直为 0°。");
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
            if(v1.orientToSurface)PartnerPerformance(c,v1);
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
        Apply(c,"应用接触设置",()=>{v1.start=I("cStart",v1.start,0,Last);int remaining=Last-v1.start+1;
            v1.fadeIn=Math.Min(remaining-1,I("cIn",v1.fadeIn,0,Last));v1.hold=Math.Min(remaining-v1.fadeIn,I("cHold",v1.hold,1,Last+1));
            v1.fadeOut=Math.Min(remaining-v1.fadeIn-v1.hold,I("cOut",v1.fadeOut,0,Last));v1.weight=F("cWeight",v1.weight,0,1);
            if(v1.actorTarget && v1.orientToSurface){
                v1.partnerGrip=F("cGrip",v1.partnerGrip,0,1);v1.targetGrip=F("cTargetGrip",v1.targetGrip,0,1);
                v1.partnerLoad=F("cLoad",v1.partnerLoad,-1,1);
                v1.loadDelay=Mathf.Clamp(I("cLoadDelay",v1.loadDelay,0,Last),0,v1.fadeIn+v1.hold-1);
                v1.gripRoll=F("cGripRoll",v1.gripRoll,-180,180);
            }});
        ContactStatus(c,v1.id,false,v1.actorTarget && v1.orientToSurface);
        if(v1.actorTarget && v1.orientToSurface){
            if(B(c.Row(28),"从起势原速看整段")){
                int first=v1.start,last=first+v1.Length-1;
                DirectorApp.BodyReviewRange(P,actor.id,v1.target,ref first,ref last);
                OpenClipReview();m_App.SetReviewRange(first,last);m_App.CacheClipReview();
            }
            MeasurePartnerContact(c,v1);
            RetakeInspector(c,actor,null,null,null,contact:v1);
        }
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
            var r=Bar(lane,q.start,q.start+q.Length);Segment(r,HandTitle(q.hand)+ContactAction(q),ActColor);
            bool loaded=q.actorTarget && q.orientToSurface && q.partnerLoad!=0;
            int loadFrame=q.start+Mathf.Clamp(q.loadDelay,0,q.fadeIn+q.hold-1);
            float x=X(loadFrame);
            if(loaded)Fill(new Rect(x,r.y,3,r.height),DirectorWorkbenchSkin.Gold);
            if(GUI.enabled&&Down(r)){
                Select(View.Cast,actor.id);m_Tab="接触";m_ContactMode="手部接触";m_ContactId=q.id;
                if(loaded && r.width>=18 && Mathf.Abs(Event.current.mousePosition.x-x)<=4){
                    m_ShowPartnerWeights=true;m_App.Seek(loadFrame);
                    SetGrip(Track.Contact,loadFrame,q.start,q.start+q.fadeIn+q.hold-1,f=>q.loadDelay=f-q.start);
                    continue;
                }
                m_App.Seek(q.start+q.fadeIn);
                SetGrip(Track.Contact,q.start,0,Mathf.Max(0,P.duration-q.Length),f=>q.start=f);}
        }
        if(P.handoffs!=null)foreach(var q in P.handoffs.Where(x=>x.giver==actor.id)){
            var r=Marker(lane,q.frame,DirectorWorkbenchSkin.Gold,m_TransferId==q.id);
            if(GUI.enabled&&Down(r)){Select(View.Cast,actor.id);m_Tab="接触";m_ContactMode="道具交接";m_TransferId=q.id;m_App.Seek(q.frame);
                SetGrip(Track.Contact,q.frame,q.carryStart,q.carryEnd<0?Last:q.carryEnd-1,f=>q.frame=f);}
        }
    }
}

