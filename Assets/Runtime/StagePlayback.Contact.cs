using System;
using System.Collections.Generic;
using UnityEngine;

public sealed partial class StagePlayback
{
    struct Exchange
    {
        public Vector3 point,receiverPoint;
        public Quaternion orientation;
        public Quaternion giverWrist,receiverWrist;
        public float gap;
        public bool valid;
        public string failure;
    }
    readonly Dictionary<string,ContactReport> contactsNow=new Dictionary<string,ContactReport>();
    readonly Dictionary<string,Vector3> sampledHands=new Dictionary<string,Vector3>();
    readonly Dictionary<PropHandoff,Exchange> exchanges=new Dictionary<PropHandoff,Exchange>();
    readonly Dictionary<string,PropHandoff> activeTransfers=new Dictionary<string,PropHandoff>();
    readonly List<PropHandoff> orderedTransfers=new List<PropHandoff>();
    readonly Dictionary<string,string> propOwners=new Dictionary<string,string>();
    readonly HashSet<string> approaching=new HashSet<string>();
    public bool TryGetContact(string id,out ContactReport state)=>contactsNow.TryGetValue(id??"",out state);
    bool Arm(string actor,string side,out ContactArm arm)
    {
        arm=null;return actors.TryGetValue(actor??"",out var view) && view.poseRig.arms.TryGetValue(side??"",out arm);
    }
    public bool TryGetHandPoint(string actor,string side,out Vector3 point)
    {
        point=Vector3.zero;if(!Arm(actor,side,out var arm))return false;point=arm.Palm;return true;
    }
    public bool TryGetPalmNormal(string actor,string side,out Vector3 normal)
    {
        normal=Vector3.zero;if(!Arm(actor,side,out var arm))return false;normal=arm.PalmNormal;return true;
    }
    // 该重载供工作台、实时渲染和导出共同调用。布景先恢复该帧的作者/物理位置。
    public void Evaluate(DirectorProject project,int frame,Func<string,Transform> propRoot,ContactAnchorResolver anchor)
    {
        contactsNow.Clear();fingerContacts.Clear();exchanges.Clear();activeTransfers.Clear();propOwners.Clear();approaching.Clear();orderedTransfers.Clear();
        if(project.handoffs!=null)orderedTransfers.AddRange(project.handoffs);
        orderedTransfers.Sort((a,b)=>{int diff=a.frame.CompareTo(b.frame);return diff!=0?diff:String.CompareOrdinal(a.id,b.id);});
        foreach(var item in orderedTransfers){
            if(frame<item.carryStart || (item.carryEnd>=0 && frame>=item.carryEnd))continue;
            if(approaching.Contains(item.prop))continue;
            if(activeTransfers.ContainsKey(item.prop) && frame<item.frame-Mathf.Max(0,item.approach))continue;
            if(propOwners.TryGetValue(item.prop,out var currentOwner) && currentOwner!=item.giver){
                contactsNow[item.id]=new ContactReport{description="当前持有人不是指定给出者",owner=currentOwner};continue;
            }
            var exchange=EvaluateExchange(project,item);
            exchanges[item]=exchange;activeTransfers[item.prop]=item;
            propOwners[item.prop]=frame>=item.frame && exchange.valid?item.receiver:item.giver;
            if(frame<item.frame)approaching.Add(item.prop);
        }
        EvaluateBodyAndFace(project,frame);
        // 手的接触目标也可以在演员身上，例如另一名演员佩戴的胸牌。
        PlaceWearables(project,frame,propRoot);
        sampledHands.Clear();
        foreach(var pair in actors)foreach(var arm in pair.Value.poseRig.arms)sampledHands[pair.Key+"|"+arm.Key]=arm.Value.Palm;
        if(project.contacts!=null)foreach(var cue in project.contacts){
            float weight=cue.WeightAt(frame);
            if(weight<=0)continue;
            if(!Arm(cue.actor,cue.hand,out var arm)){contactsNow[cue.id]=Missing("演员或手骨缺失");continue;}
            Vector3 p;
            bool found=cue.actorTarget?sampledHands.TryGetValue(cue.target+"|"+cue.targetHand,out p):anchor(cue.target,cue.socket,out p);
            if(!found){contactsNow[cue.id]=Missing("目标或接点缺失");continue;}
            var desk=cue.actorTarget?null:project.props.Find(x=>x.id==cue.target);
            var sceneProp=desk==null?null:propRoot(desk.id);
            if(cue.orientToSurface && sceneProp!=null && PropSockets.Find(desk,cue.socket,out var socket))
                arm.TouchSurface(p,PropSockets.WorldNormal(sceneProp.localToWorldMatrix,socket.forward),weight,Outside(cue.actor,cue.hand));
            else arm.Solve(p,weight,Outside(cue.actor,cue.hand));
            contactsNow[cue.id]=Measure(arm,p,weight,"手部接触","");
        }
        foreach(var item in activeTransfers.Values)Carry(frame,item,exchanges[item],propRoot(item.prop),project.props.Find(p=>p.id==item.prop));
        // 接触与递交可能改变了持物手的姿势。递交中的那件道具由 Carry 独占。
        PlaceWearables(project,frame,propRoot,true);
        ApplyGazeDirections(project,frame,propRoot);
        // 同一只手有后设约束时，面板仍报告最终掌心与先前目标间的真实误差。
        if(project.contacts!=null)foreach(var cue in project.contacts)
            if(contactsNow.TryGetValue(cue.id,out var state) && state.hasPoint && Arm(cue.actor,cue.hand,out var arm)){
                if(!cue.actorTarget){
                    var attached=project.props.Find(p=>p.id==cue.target);
                    if(attached!=null && PropWear.At(attached,frame)!=null && anchor(cue.target,cue.socket,out var finalPoint))
                        state.target=finalPoint;
                }
                state.palm=arm.Palm;state.error=Vector3.Distance(state.palm,state.target);contactsNow[cue.id]=state;
            }
        ApplyJointShapes(project);
    }
    static ContactReport Missing(string why)=>new ContactReport{description=why};
    static ContactReport Measure(ContactArm arm,Vector3 target,float w,string message,string owner)
    {
        return new ContactReport{target=target,palm=arm.Palm,weight=w,error=Vector3.Distance(arm.Palm,target),hasPoint=true,
            reachable=arm.CanReach(target),description=message,owner=owner};
    }
    Vector3 Outside(string id,string side)
    {
        var root=actors[id].root.transform;return (side=="Left"?-1:1)*root.right-root.up*.4f;
    }
    Exchange EvaluateExchange(DirectorProject project,PropHandoff cue)
    {
        var a=project.actors.Find(x=>x.id==cue.giver);var b=project.actors.Find(x=>x.id==cue.receiver);
        if(a==null || b==null || a==b || !Arm(cue.giver,cue.giverHand,out var giver) || !Arm(cue.receiver,cue.receiverHand,out var receiver))
            return new Exchange{failure="交接演员或手骨缺失"};
        // 直接跳到交换后的帧也要知道交换有没有成功。先求交换帧、实测两掌距离，再重新求显示帧。
        SampleBody(project,a,actors[a.id],cue.frame);SampleBody(project,b,actors[b.id],cue.frame);
        var authored=project.props.Find(v=>v.id==cue.prop);
        // 交接时的两握点间距来自保存的道具姿态。接收人可以握住盒子的另一边。
        var orientation=authored==null?Quaternion.identity:Quaternion.Euler(authored.rotation);
        if(authored!=null && PropPhysics.TryPose(authored,cue.carryStart,out var baked))orientation=baked.rotation;
        Vector3 separation=Vector3.zero;
        if(cue.separateGrips && authored!=null)separation=orientation*Vector3.Scale(cue.receiverGripLocal-cue.gripLocal,authored.scale);
        var point=cue.fixedPoint?cue.worldPoint:(giver.Palm+receiver.Palm-separation)*.5f;
        for(int i=0;!cue.fixedPoint && i<8;i++){
            point=giver.shoulder.position+Vector3.ClampMagnitude(point-giver.shoulder.position,giver.Reach*.998f);
            point=receiver.shoulder.position-separation+Vector3.ClampMagnitude(point+separation-receiver.shoulder.position,receiver.Reach*.998f);
        }
        var receiverPoint=point+separation;
        bool range=giver.CanReach(point) && receiver.CanReach(receiverPoint);
        giver.Solve(point,1,Outside(a.id,cue.giverHand));receiver.Solve(receiverPoint,1,Outside(b.id,cue.receiverHand));
        float gap=Vector3.Distance(giver.Palm+separation,receiver.Palm);
        if(cue.fixedPoint)gap=Mathf.Max(gap,Mathf.Max(Vector3.Distance(giver.Palm,point),Vector3.Distance(receiver.Palm,receiverPoint)));
        return new Exchange{point=point,receiverPoint=receiverPoint,orientation=orientation,giverWrist=giver.hand.rotation,receiverWrist=receiver.hand.rotation,gap=gap,valid=range && gap<=Mathf.Max(.001f,cue.tolerance),
            failure=range?"交接误差超过容差":"超过手臂可达范围"};
    }
    void Carry(int frame,PropHandoff cue,Exchange exchange,Transform prop,StageProp authored)
    {
        if(prop==null){contactsNow[cue.id]=Missing("交接道具缺失");return;}
        if(!Arm(cue.giver,cue.giverHand,out var giver)){
            contactsNow[cue.id]=Missing("交接演员或手骨缺失");return;
        }
        if(!Arm(cue.receiver,cue.receiverHand,out var receiver) || cue.giver==cue.receiver){
            prop.position=giver.Palm-prop.TransformVector(cue.gripLocal);
            contactsNow[cue.id]=new ContactReport{description="接收演员或手骨缺失",owner=cue.giver};return;
        }
        int t=frame-cue.frame;
        float blend=t==0?1:t<0?(cue.approach<=0?0:Mathf.SmoothStep(0,1,1+t/(float)cue.approach)):
            (cue.release<=0?0:1-Mathf.SmoothStep(0,1,t/(float)cue.release));
        if(blend>0){
            giver.Solve(exchange.point,blend,Outside(cue.giver,cue.giverHand));
            receiver.Solve(exchange.receiverPoint,blend,Outside(cue.receiver,cue.receiverHand));
        }
        bool passed=t>=0 && exchange.valid;var holder=passed?receiver:giver;
        ApplyTransferGrips(cue,frame,blend,exchange.valid);
        // 开始持有时保留当时的作者或烘焙旋转。区间结束后布景重新控制位置和旋转。
        // 交换帧以导演设置的道具朝向为基准。当前持有手相对那一帧转了多少，道具和表面接点就跟着转多少。
        prop.rotation=cue.followHolderRotation?holder.hand.rotation*Quaternion.Inverse(passed?exchange.receiverWrist:exchange.giverWrist)*exchange.orientation:exchange.orientation;
        prop.position=holder.Palm-prop.TransformVector(cue.separateGrips && passed?cue.receiverGripLocal:cue.gripLocal);
        FitTransferFingers(cue,frame,blend,exchange.valid,authored,prop);
        var state=Measure(holder,exchange.point,blend,t<0?"交接前":passed?"已交接":exchange.failure,passed?cue.receiver:cue.giver);
        state.reachable=exchange.valid;state.error=exchange.gap;contactsNow[cue.id]=state;
    }
}

