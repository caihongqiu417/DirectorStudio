using System;
using System.Collections.Generic;
using UnityEngine;

public sealed partial class StagePlayback
{
    struct Exchange
    {
        public Vector3 point,receiverPoint;
        public Vector3 giverNormal,receiverNormal,giverGuide,receiverGuide;
        public Quaternion orientation;
        public Quaternion giverWrist,receiverWrist;
        public float gap,stepDistance;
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
        SyncGear(project);
        EvaluateCombat(project,frame,propRoot,anchor);
        EvaluateContacts(project,frame,propRoot,anchor);
        PlaceGear(project);
    }

    // 同一套穿戴、交接和 IK 同时用于最终画面与战斗中的持物采样。此处不会再次求弹道。
    void EvaluateContacts(DirectorProject project,int frame,Func<string,Transform> propRoot,ContactAnchorResolver anchor)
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
            var prop=project.props.Find(p=>p.id==item.prop);
            string missing=prop==null?null:PropSockets.MissingPalm(prop,item);
            if(missing!=null){
                contactsNow[item.id]=new ContactReport{description="交接缺少掌面接点 · "+missing,owner=currentOwner};
                continue;
            }
            var exchange=EvaluateExchange(project,item,prop);
            exchanges[item]=exchange;activeTransfers[item.prop]=item;
            propOwners[item.prop]=frame>=item.frame && exchange.valid?item.receiver:item.giver;
            if(frame<item.frame)approaching.Add(item.prop);
        }
        EvaluateBodyAndFace(project,frame,true);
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
            if(cue.actorTarget && cue.orientToSurface && (cue.actor!=cue.target || cue.hand!=cue.targetHand)){
                contactsNow[cue.id]=TouchPartner(cue,arm,weight,frame);continue;
            }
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
                state.palm=arm.Palm;
                if(cue.actorTarget && cue.orientToSurface && actors.TryGetValue(cue.target,out var partnerView)){
                    actors[cue.actor].Surface(cue.hand+"Hand").Read(out state.palm,out _,out _,true);
                    partnerView.Surface(cue.targetHand+"Hand").Read(out state.target,out _,out _,true);
                    // 量当前腕向下掌垫要对齐需要的腕位置。手指先碰到时，面板显示两个标记的实测距离。
                    var required=arm.hand.position+state.target-state.palm;
                    float upper=Vector3.Distance(arm.shoulder.position,arm.elbow.position);
                    float lower=Vector3.Distance(arm.elbow.position,arm.hand.position);
                    float distance=Vector3.Distance(required,arm.shoulder.position);
                    state.reachShortfall=Mathf.Max(0,distance-upper-lower);
                    state.reachable=distance<=upper+lower+.0005f && distance>=Mathf.Abs(upper-lower)-.0005f;
                }
                state.error=Vector3.Distance(state.palm,state.target);contactsNow[cue.id]=state;
            }
        ApplyJointShapes(project);
    }
    ContactReport TouchPartner(HandContactKey cue,ContactArm arm,float weight,int frame)
    {
        var actor=actors[cue.actor];var other=actors[cue.target];
        var palm=actor.Surface(cue.hand+"Hand");var receiving=other.Surface(cue.targetHand+"Hand");
        receiving.Read(out var target,out var normal,out var tangent,true);
        palm.Read(out var point,out var face,out var fingers,true);
        actor.grips.TryGetValue(cue.hand,out var hand);
        other.grips.TryGetValue(cue.targetHand,out var targetHand);

        if(cue.targetGrip>0 && hand!=null && targetHand!=null && targetHand.GripWeb(out _,out var passiveWidth) &&
            Arm(cue.target,cue.targetHand,out var receivingArm)){
            float armLength=Vector3.Distance(arm.shoulder.position,arm.elbow.position)+Vector3.Distance(arm.elbow.position,arm.hand.position);
            float handLength=Vector3.Distance(arm.hand.position,point);
            float distance=Vector3.Distance(arm.shoulder.position,target);
            // 对方还差一段前臂长度时便逐渐迎手，避免跨进几厘米的窄区时在一帧内突然大幅翻腕。
            float near=1-Mathf.SmoothStep(0,1,Mathf.InverseLerp(armLength-handLength*.5f,armLength*1.45f,distance));
            float meeting=Mathf.Clamp01(cue.targetGrip)*weight*near;
            if(meeting>0){
                // 接方仍以自己原表演的掌垫为支点。两前臂不共面时，让接方回腕迎接，给方少折腕。
                var approach=(target-arm.elbow.position).normalized;
                var request=Quaternion.AngleAxis(cue.gripRoll,normal)*Vector3.ProjectOnPlane(passiveWidth,normal).normalized;
                float angle=Vector3.Angle(request,approach);
                float ease=Mathf.SmoothStep(0,1,(180f-angle)/45f);
                var turn=Quaternion.AngleAxis(Mathf.Min(angle,65f)*ease,Vector3.Cross(request,approach));
                var relative=Quaternion.Inverse(receivingArm.elbow.rotation)*receivingArm.hand.rotation;
                var elbowSide=Outside(cue.target,cue.targetHand);
                var rotation=ComfortableGrip(receivingArm,targetHand.HandForward(tangent),turn,target,target,
                    turn*normal,elbowSide,meeting,out var passiveSwivel);
                float span=Vector3.Distance(receivingArm.shoulder.position,receivingArm.elbow.position)+
                    Vector3.Distance(receivingArm.elbow.position,receivingArm.hand.position)-.00002f;
                ReachWithPalm(receivingArm,rotation,target,target,elbowSide,span,meeting,passiveSwivel);
                ShareForearmTurn(receivingArm,relative,meeting);
                receiving.Read(out target,out normal,out tangent,true);
            }
        }
        var rotate=Quaternion.LookRotation(-tangent,-normal)*Quaternion.Inverse(Quaternion.LookRotation(fingers,face));
        rotate=TurnThumbsApart(rotate,hand,targetHand,point,target,normal,tangent);
        float grip=Mathf.Clamp01(Mathf.Max(cue.partnerGrip,cue.targetGrip));
        var gripPoint=target;
        if(grip>0 && hand!=null && targetHand!=null && hand.GripWeb(out var web,out _) && targetHand.GripWeb(out var otherWeb,out var across)){
            // 搭扶时掌垫相对。相握时让手指横跨对手较窄的掌宽，把双方虎口在掌面方向靠拢。
            var width=Vector3.ProjectOnPlane(across,normal).normalized;
            var heading=Quaternion.AngleAxis(cue.gripRoll,normal)*width;
            var aimed=Quaternion.LookRotation(heading,-normal)*
                Quaternion.Inverse(Quaternion.LookRotation(fingers,face));
            rotate=Quaternion.Slerp(rotate,aimed,grip);
            // 沿掌宽握时虎口相扣，转成对掌时把支点移回掌垫。转腕过程中支点连续移动。
            float webWeight=Mathf.Max(0,Vector3.Dot(width,heading))*grip;
            gripPoint+=Vector3.ProjectOnPlane(otherWeb-target-rotate*(web-point),normal)*webWeight;
        }
        var outside=Outside(cue.actor,cue.hand);
        var relativeWrist=Quaternion.Inverse(arm.elbow.rotation)*arm.hand.rotation;
        float swivel=0;
        if(grip>0 && hand!=null){
            var direction=hand.HandForward(fingers);
            var original=rotate;
            var fitted=ComfortableGrip(arm,direction,rotate,point,gripPoint,normal,outside,grip,out swivel);
            rotate=Quaternion.Slerp(original,fitted,Mathf.SmoothStep(0,1,grip*3));
            // 调整腕向后，重新把虎口推到已选的位置。
            if(hand.GripWeb(out var webPoint,out _))
                gripPoint+=Vector3.ProjectOnPlane((original*(webPoint-point)-rotate*(webPoint-point)),normal)*
                    (grip*Mathf.Max(0,Mathf.Cos(cue.gripRoll*Mathf.Deg2Rad)));
        }
        float reach=Vector3.Distance(arm.shoulder.position,arm.elbow.position)+Vector3.Distance(arm.elbow.position,arm.hand.position)-.00002f;
        float support=ReachWithPalm(arm,rotate,point,gripPoint,outside,reach,weight,swivel);
        if(grip>0)ShareForearmTurn(arm,relativeWrist,weight*grip);
        if(hand!=null && targetHand!=null){
            palm.Read(out point,out _,out _,true);
            hand.MakeThumbRoom(point,normal,weight*(1-grip));
            var handBounds=hand.PartnerBounds();var targetBounds=targetHand.PartnerBounds();
            if(handBounds.Intersects(targetBounds)){
                targetHand.PreparePartnerSurface(hand,target,normal,tangent);
                palm.Read(out point,out _,out _,true);
                FitPartnerSurfaces(arm,hand,targetHand,point,normal,outside,reach,weight*support);
            }
            if(cue.partnerGrip>0 || cue.targetGrip>0){
                palm.Read(out point,out _,out _,true);
                // 两掌渐近时才开始握。以本人的掌长决定过渡范围，换演员或改站位后仍能自然松开。
                float length=Vector3.Distance(arm.hand.position,point);
                float gap=Vector3.Distance(point,gripPoint);
                float closure=weight*(1-Mathf.SmoothStep(0,1,Mathf.InverseLerp(length*.45f,length*1.25f,gap)));
                hand.CloseOnPartner(targetHand,closure*Mathf.Clamp01(cue.partnerGrip),frame);
                targetHand.CloseOnPartner(hand,closure*Mathf.Clamp01(cue.targetGrip),frame);
            }
        }
        string source=palm.Calibrated && receiving.Calibrated?"双手蒙皮掌面接触":"双手掌面接触 · 骨架参照";
        return Measure(arm,target,weight,source,"");
    }

    static Quaternion TurnThumbsApart(Quaternion rotate,ActorHandGrip hand,ActorHandGrip targetHand,
        Vector3 point,Vector3 target,Vector3 normal,Vector3 tangent)
    {
        if(hand!=null && targetHand!=null && hand.Thumb(out var thumb) && targetHand.Thumb(out var otherThumb)){
            // 两只同侧手正对时，拇指可能互相顶住两掌。沿接面转开腕，让两根拇指错开。
            var a=Vector3.ProjectOnPlane(rotate*(thumb-point),normal);
            var b=Vector3.ProjectOnPlane(otherThumb-target,normal);
            float apart=Vector3.SignedAngle(b,a,normal);
            float sign=Mathf.Sign(Vector3.Dot(Vector3.Cross(tangent,b),normal));
            // 拇指尽量分处两掌的两侧，并限制一次接触所加的腕部旋转。
            float opening=Mathf.Clamp(180f-apart*sign,0,90f);
            rotate=Quaternion.AngleAxis(sign*opening,normal)*rotate;
        }
        return rotate;
    }

    static Quaternion ComfortableGrip(ContactArm arm,Vector3 forward,Quaternion rotate,Vector3 pad,Vector3 target,
        Vector3 normal,Vector3 outside,float grip,out float swivel)
    {
        var upper=arm.shoulder.localRotation;var lower=arm.elbow.localRotation;
        var wanted=target+rotate*(arm.hand.position-pad);
        TwoBoneIK.Solve(arm.shoulder,arm.elbow,arm.hand,Vector3.zero,wanted,outside,1,0,true);
        var axis=(arm.hand.position-arm.shoulder.position).normalized;
        var pole=Vector3.ProjectOnPlane(arm.elbow.position-arm.shoulder.position,axis);
        var desired=rotate*forward;
        // 在肩腕固定的肘圆上，把肘向掌纵轴的后方转。保留动捕肘位，允许它在两侧各让出最多 40°。
        var best=-Vector3.ProjectOnPlane(desired,axis);
        float signed=Vector3.SignedAngle(pole,best,axis)*Mathf.Deg2Rad;
        swivel=40f*Mathf.Sin(signed)*grip;
        var elbow=arm.shoulder.position+Quaternion.AngleAxis(swivel,axis)*(arm.elbow.position-arm.shoulder.position);
        var forearm=(arm.hand.position-elbow).normalized;
        arm.shoulder.localRotation=upper;arm.elbow.localRotation=lower;

        // 优先在接触平面内改变指向。只有前臂几乎垂直于接触面时才让掌面倾斜。
        // 留出小幅余量给最后的表皮分离，避免把腕折向前臂。
        var along=Vector3.ProjectOnPlane(forearm,normal);
        const float bend=46f*Mathf.Deg2Rad;
        if(along.sqrMagnitude>1e-6f){
            float available=Mathf.Acos(Mathf.Clamp01(Mathf.Cos(bend)/along.magnitude));
            var planar=Vector3.ProjectOnPlane(desired,normal).normalized;
            float turn=Vector3.SignedAngle(along,planar,normal);
            // 正好反手时两侧都能转。让侧偏连续回到前臂方向，跨过 180° 时不会从左限位跳到右限位。
            float limited=Mathf.Clamp(turn,-available*Mathf.Rad2Deg,available*Mathf.Rad2Deg)*
                Mathf.SmoothStep(0,1,(180f-Mathf.Abs(turn))/45f);
            var heading=Quaternion.AngleAxis(limited,normal)*along.normalized;
            // 两个方向几乎相反时仍明确绕掌面法向转动，保住手背与掌心，不让通用反向旋转任选一根轴。
            rotate=Quaternion.AngleAxis(Vector3.SignedAngle(planar,heading,normal),normal)*rotate;
        }
        var turned=rotate*forward;
        return Quaternion.FromToRotation(turned,Vector3.RotateTowards(forearm,turned,bend,0))*rotate;
    }
    // 前臂绕肘腕连线旋前或旋后，保持已定的腕位置和掌向。
    static void ShareForearmTurn(ContactArm arm,Quaternion relative,float weight)
    {
        var wrist=arm.hand.rotation;var axis=(arm.hand.position-arm.elbow.position).normalized;
        var turn=wrist*Quaternion.Inverse(relative)*Quaternion.Inverse(arm.elbow.rotation);
        float twist=2*Mathf.Atan2(Vector3.Dot(new Vector3(turn.x,turn.y,turn.z),axis),turn.w);
        arm.elbow.rotation=Quaternion.AngleAxis(55f*Mathf.Sin(twist)*weight,axis)*arm.elbow.rotation;
        arm.hand.rotation=wrist;
    }

    static float ReachWithPalm(ContactArm arm,Quaternion rotate,Vector3 point,Vector3 target,Vector3 outside,float reach,float weight,float swivel=0)
    {
        var upper=arm.shoulder.localRotation;var lower=arm.elbow.localRotation;var wrist=arm.hand.localRotation;
        var rawWrist=arm.hand.position;
        var wristOffset=rawWrist-point;
        var targetWrist=target+rotate*wristOffset;
        float slack=reach-Vector3.Distance(arm.shoulder.position,targetWrist);
        float palmLength=Mathf.Max(wristOffset.magnitude,.001f);
        float supportWeight=Mathf.SmoothStep(0,1,slack/palmLength);
        // 接近伸直时保留原来的肘弯。软限位区域用本人的腕到掌垫长度的一半。
        // 目标继续远离，腕转向演员原有的伸手姿势，手臂仍沿对手的方向伸出。
        var natural=Quaternion.FromToRotation(rawWrist-arm.shoulder.position,target-arm.shoulder.position);
        float release=Mathf.SmoothStep(0,1,-slack/(1.5f*palmLength));
        rotate=Quaternion.RotateTowards(rotate,natural,30f*release);
        var goal=rotate*arm.hand.rotation;
        var request=target+rotate*wristOffset-arm.shoulder.position;
        float soft=palmLength*.5f,distance=request.magnitude;
        if(distance>reach-soft){
            float eased=reach-soft*Mathf.Exp(-(distance-reach+soft)/soft);
            request*=eased/distance;
        }
        targetWrist=arm.shoulder.position+request;
        TwoBoneIK.Solve(arm.shoulder,arm.elbow,arm.hand,Vector3.zero,targetWrist,outside,1,swivel,true);
        arm.hand.rotation=goal;
        arm.shoulder.localRotation=Quaternion.Slerp(upper,arm.shoulder.localRotation,weight);
        arm.elbow.localRotation=Quaternion.Slerp(lower,arm.elbow.localRotation,weight);
        arm.hand.localRotation=Quaternion.Slerp(wrist,arm.hand.localRotation,weight);
        return supportWeight;
    }

    static void FitPartnerSurfaces(ContactArm arm,ActorHandGrip hand,ActorHandGrip other,
        Vector3 point,Vector3 normal,Vector3 outside,float reach,float tiltWeight)
    {
        float lift=hand.PartnerClearance(other,out var support);
        // 绕掌垫抬起先碰到对手的那一侧。腕倾斜最多18度，余量由整手分离处理。
        var lever=Vector3.ProjectOnPlane(support-point,normal);
        if(lift>0 && tiltWeight>0 && lever.sqrMagnitude>1e-6f){
            float slope=Mathf.Atan2(lift,lever.magnitude)*Mathf.Rad2Deg;
            var tilt=Quaternion.AngleAxis(Mathf.Min(slope,18f)*tiltWeight,Vector3.Cross(lever,normal));
            var orientation=tilt*arm.hand.rotation;
            TwoBoneIK.Solve(arm.shoulder,arm.elbow,arm.hand,Vector3.zero,point+tilt*(arm.hand.position-point),outside,1,0,true);
            arm.hand.rotation=orientation;
            lift=hand.PartnerClearance(other,out _);
        }

        // 接近伸直时沿掌面滑向肩，优先保留法向净距。重新蒙皮可测到腕附近混合权重的变化。
        for(int pass=0;pass<3 && lift>.00001f;pass++){
            var orientation=arm.hand.rotation;
            var wanted=arm.hand.position+normal*(lift+.00055f);
            var fromShoulder=wanted-arm.shoulder.position;
            float height=Mathf.Clamp(Vector3.Dot(fromShoulder,normal),-reach,reach);
            float tangentReach=Mathf.Sqrt(Mathf.Max(0,reach*reach-height*height));
            var desired=arm.shoulder.position+normal*height+Vector3.ClampMagnitude(Vector3.ProjectOnPlane(fromShoulder,normal),tangentReach);
            TwoBoneIK.Solve(arm.shoulder,arm.elbow,arm.hand,Vector3.zero,desired,outside,1,0,true);
            arm.hand.rotation=orientation;
            if(pass<2)lift=hand.PartnerClearance(other,out _);
        }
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
    Exchange EvaluateExchange(DirectorProject project,PropHandoff cue,StageProp authored)
    {
        var a=project.actors.Find(x=>x.id==cue.giver);var b=project.actors.Find(x=>x.id==cue.receiver);
        if(a==null || b==null || a==b || !Arm(cue.giver,cue.giverHand,out var giver) || !Arm(cue.receiver,cue.receiverHand,out var receiver))
            return new Exchange{failure="交接演员或手骨缺失"};
        // 直接跳到交换后的帧也要知道交换有没有成功。先求交换帧、实测两掌距离，再重新求显示帧。
        SampleBody(project,a,actors[a.id],cue.frame);SampleBody(project,b,actors[b.id],cue.frame);
        // 交接时的两握点间距来自保存的道具姿态。接收人可以握住盒子的另一边。
        var orientation=authored==null?Quaternion.identity:Quaternion.Euler(authored.rotation);
        if(authored!=null && PropPhysics.TryPose(authored,cue.carryStart,out var baked))orientation=baked.rotation;
        TransferSurfacePoint(cue,true,authored,out var givingPoint,out var givingNormal);
        TransferSurfacePoint(cue,false,authored,out var takingPoint,out var takingNormal);
        Vector3 separation=Vector3.zero;
        if(cue.separateGrips && authored!=null)separation=orientation*Vector3.Scale(takingPoint-givingPoint,authored.scale);
        var point=cue.fixedPoint?cue.worldPoint:(giver.Palm+receiver.Palm-separation)*.5f;
        var exchange=new Exchange{orientation=orientation};
        if(authored!=null){
            var normals=Matrix4x4.TRS(Vector3.zero,orientation,authored.scale).inverse.transpose;
            exchange.giverNormal=normals.MultiplyVector(givingNormal).normalized;
            exchange.receiverNormal=normals.MultiplyVector(takingNormal).normalized;
        }
        if(cue.bodyWeight>0){
            // 手臂自然垂下的演员也能在身体前方递物。固定握点仍由导演决定高度。
            if(!cue.fixedPoint){
                float level=(giver.shoulder.position.y+receiver.shoulder.position.y)*.5f-
                    .48f*Mathf.Min(giver.Reach,receiver.Reach)-separation.y*.5f;
                point.y=Mathf.Lerp(point.y,level,Mathf.Clamp01(cue.bodyWeight));
            }
            if(cue.stepToReach){
                float shortfall=cue.fixedPoint?Vector3.Distance(receiver.shoulder.position,point+separation)-receiver.Reach*.82f:
                    Vector3.Distance(giver.shoulder.position+separation,receiver.shoulder.position)-(giver.Reach+receiver.Reach)*.82f;
                exchange.stepDistance=Mathf.Max(0,shortfall)*Mathf.Clamp01(cue.bodyWeight);
            }
            exchange.giverGuide=point;exchange.receiverGuide=point+separation;
            ApplyExchangeBody(cue,exchange,true,actors[a.id],cue.frame,project);
            ApplyExchangeBody(cue,exchange,false,actors[b.id],cue.frame,project);
        }
        for(int i=0;!cue.fixedPoint && i<8;i++){
            point=ProjectTransferPalm(giver,point,exchange.giverNormal,Outside(a.id,cue.giverHand));
            point=ProjectTransferPalm(receiver,point+separation,exchange.receiverNormal,Outside(b.id,cue.receiverHand))-separation;
        }
        var receiverPoint=point+separation;
        bool range=(exchange.giverNormal.sqrMagnitude>.5f || giver.CanReach(point)) &&
                   (exchange.receiverNormal.sqrMagnitude>.5f || receiver.CanReach(receiverPoint));
        if(cue.missOnPurpose)receiverPoint=Vector3.MoveTowards(receiverPoint,receiver.shoulder.position,receiver.Reach*.22f);
        TransferPalm(giver,point,exchange.giverNormal,1,Outside(a.id,cue.giverHand));
        TransferPalm(receiver,receiverPoint,exchange.receiverNormal,1,Outside(b.id,cue.receiverHand));
        float gap=Vector3.Distance(giver.Palm+separation,receiver.Palm);
        if(cue.fixedPoint || exchange.giverNormal.sqrMagnitude>.5f || exchange.receiverNormal.sqrMagnitude>.5f)
            gap=Mathf.Max(gap,Mathf.Max(Vector3.Distance(giver.Palm,point),Vector3.Distance(receiver.Palm,receiverPoint)));
        exchange.point=point;exchange.receiverPoint=receiverPoint;
        exchange.giverWrist=giver.hand.rotation;exchange.receiverWrist=receiver.hand.rotation;exchange.gap=gap;
        exchange.valid=!cue.missOnPurpose && range && gap<=Mathf.Max(.001f,cue.tolerance);
        exchange.failure=cue.missOnPurpose?"按导演安排错过":range?"交接误差超过容差":"超过手臂可达范围";
        return exchange;
    }
    static Vector3 ProjectTransferPalm(ContactArm arm,Vector3 point,Vector3 normal,Vector3 outside)
    {
        var center=arm.shoulder.position;float reach=arm.Reach;
        if(normal.sqrMagnitude>.5f){
            arm.TransferWrist(point,normal,outside,out var offset);
            center+=offset;
            reach=Vector3.Distance(arm.shoulder.position,arm.elbow.position)+Vector3.Distance(arm.elbow.position,arm.hand.position);
        }
        return center+Vector3.ClampMagnitude(point-center,reach*.998f);
    }
    static void TransferPalm(ContactArm arm,Vector3 point,Vector3 normal,float weight,Vector3 outside)
    {
        if(normal.sqrMagnitude<.5f){arm.Solve(point,weight,outside);return;}
        var start=arm.hand.rotation;
        var wrist=arm.TransferWrist(point,normal,outside,out var offset);
        TwoBoneIK.Solve(arm.shoulder,arm.elbow,arm.hand,Vector3.zero,point-offset,outside,weight);
        arm.hand.rotation=Quaternion.Slerp(start,wrist,weight);
    }
    void ApplyActiveExchangeBodies(DirectorProject project,CastActor actor,ActorView view,int frame)
    {
        foreach(var cue in activeTransfers.Values){
            if(cue.bodyWeight<=0 || (cue.giver!=actor.id && cue.receiver!=actor.id))continue;
            if(!Arm(cue.giver,cue.giverHand,out _) || !Arm(cue.receiver,cue.receiverHand,out _) || cue.giver==cue.receiver)continue;
            ApplyExchangeBody(cue,exchanges[cue],cue.giver==actor.id,view,frame,project);
        }
    }
    void ApplyExchangeBody(PropHandoff cue,Exchange exchange,bool giving,ActorView view,int frame,DirectorProject project)
    {
        int offset=frame-cue.frame;
        int start=Mathf.Max(cue.carryStart,cue.frame-Mathf.Max(0,cue.approach));
        int end=cue.frame+Mathf.Max(0,cue.release);
        if(cue.carryEnd>=0)end=Mathf.Min(end,cue.carryEnd);
        if(frame<start || frame>end)return;
        float phase=offset==0?1:offset<0?Mathf.InverseLerp(start,cue.frame,frame):Mathf.InverseLerp(end,cue.frame,frame);
        if(phase<=0)return;

        var rig=view.poseRig;
        string side=giving?cue.giverHand:cue.receiverHand;
        var actor=view.root.transform;
        var upper=rig.arms[side].shoulder;
        var target=giving?exchange.giverGuide:exchange.receiverGuide;
        var direction=Vector3.ProjectOnPlane(target-upper.position,Vector3.up).normalized;
        if(direction.sqrMagnitude<.5f)direction=actor.forward;
        float weight=Mathf.Clamp01(cue.bodyWeight);
        // 给方先移重心，接方在接稳之后较迟回身。脚先迈出，手到达时已经落定。
        float load=Mathf.SmoothStep(0,1,Mathf.Clamp01(phase*(giving || offset>0?1.32f:1.12f)))*weight;
        float stride=Mathf.SmoothStep(0,1,Mathf.InverseLerp(.08f,.78f,phase));
        var ground=!giving && exchange.stepDistance>0?new StageWalkGround(project.StageAt(frame),groundSet,frame):default;
        view.terrainFeet.TransferSupport(direction,side=="Right",load,giving?0:exchange.stepDistance,stride,ground);

        var spine=rig.Bone("Spine");var chest=rig.Bone("Chest");
        var leanAxis=Vector3.Cross(Vector3.up,direction);
        float turn=Mathf.Clamp(Vector3.SignedAngle(actor.forward,direction,Vector3.up),-36f,36f);
        float chestWeight=Mathf.SmoothStep(0,1,Mathf.InverseLerp(giving?.09f:.16f,1,phase))*weight;
        // 胸廓向目标倾斜并把持物侧肩略微送出。旋转均在世界坐标求取，适配不同的骨骼轴。
        if(spine!=null)spine.rotation=Quaternion.AngleAxis(5f*load,leanAxis)*spine.rotation;
        var thorax=chest!=null?chest:spine;
        if(thorax!=null)thorax.rotation=Quaternion.AngleAxis((turn*.38f+(side=="Right"?-6f:6f))*chestWeight,Vector3.up)*
            Quaternion.AngleAxis(6f*chestWeight,leanAxis)*thorax.rotation;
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
            float effort=Mathf.Clamp01(cue.bodyWeight);
            float giving=Mathf.Lerp(blend,t<0?Mathf.SmoothStep(0,1,blend*1.22f):blend,effort);
            float receiving=Mathf.Lerp(blend,t<0?blend*blend:Mathf.SmoothStep(0,1,blend*1.18f),effort);
            TransferPalm(giver,exchange.point,exchange.giverNormal,giving,Outside(cue.giver,cue.giverHand));
            TransferPalm(receiver,exchange.receiverPoint,exchange.receiverNormal,receiving,Outside(cue.receiver,cue.receiverHand));
        }
        bool passed=t>=0 && exchange.valid;var holder=passed?receiver:giver;
        ApplyTransferGrips(cue,frame,blend,exchange.valid);
        // 开始持有时保留当时的作者或烘焙旋转。区间结束后布景重新控制位置和旋转。
        // 交换帧以导演设置的道具朝向为基准。当前持有手相对那一帧转了多少，道具和表面接点就跟着转多少。
        prop.rotation=cue.followHolderRotation?holder.hand.rotation*Quaternion.Inverse(passed?exchange.receiverWrist:exchange.giverWrist)*exchange.orientation:exchange.orientation;
        TransferSurfacePoint(cue,!cue.separateGrips || !passed,authored,out var gripPoint,out _);
        prop.position=holder.Palm-prop.TransformVector(gripPoint);
        FitTransferFingers(cue,frame,blend,exchange.valid,authored,prop);
        var state=Measure(holder,exchange.point,blend,t<0?"交接前":passed?"已交接":exchange.failure,passed?cue.receiver:cue.giver);
        state.reachable=exchange.valid;state.error=exchange.gap;contactsNow[cue.id]=state;
    }
}

