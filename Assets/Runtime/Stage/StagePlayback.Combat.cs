using System;
using System.Collections.Generic;
using UnityEngine;

public sealed partial class StagePlayback
{
    sealed class CombatPath
    {
        public CombatResult result;
        public Vector3[] tips;
    }
    sealed partial class ActorView
    {
        internal readonly List<ActionCue> combatActions=new List<ActionCue>();
        internal Vector3 combatTravel;

        // 格挡臂已经播了导演排好的动作时，把程序抬手的权重让给该层。
        internal float GuardArmCoverage(CastActor actor,int frame,bool left)
        {
            string upper=left?"LeftUpperArm":"RightUpperArm",forearm=left?"LeftForearm":"RightForearm";
            var elbow=poseRig.Bone(forearm);
            if(elbow==null)return 0;
            float uncovered=1;
            foreach(var layer in orderedSources){
                if(!regions.Contains(layer.cue.Region,elbow))continue;
                if(layer.external!=null && !layer.external.DrivesArm(left))continue;
                uncovered*=1-Mathf.Clamp01(layer.weight);
            }
            if(uncovered>0 && actor.poses!=null)foreach(var pose in actor.poses){
                if(pose.joints==null || frame<pose.start || frame>=pose.start+pose.Length)continue;
                foreach(var joint in pose.joints)
                    if((joint.joint==upper || joint.joint==forearm) && joint.degrees!=Vector3.zero)
                        uncovered*=1-Mathf.Clamp01(Mathf.Abs(pose.JointWeight(joint,frame)));
            }
            return 1-uncovered;
        }

        internal CombatActorSurface combatSurface;
        Transform combatLimb;bool combatHand;
        // 每位演员只保留上一种接触用的网格索引。切换攻守、换装、换骨后重新取当前可见面。
        internal CombatActorSurface BeginCombatSurface(Transform limb,bool handOnly){
            if(combatSurface==null || combatLimb!=limb || combatHand!=handOnly || !combatSurface.Matches(visible)){
                combatSurface?.Dispose();combatSurface=new CombatActorSurface(visible,limb,handOnly);
                combatLimb=limb;combatHand=handOnly;
            }
            combatSurface.Begin();return combatSurface;
        }
    }
    DirectorProject combatProject;
    readonly Dictionary<CombatCue,CombatPath> combatPaths=new Dictionary<CombatCue,CombatPath>();
    readonly Dictionary<string,CombatResult> combatNow=new Dictionary<string,CombatResult>();
    readonly List<CombatCue> combatOrder=new List<CombatCue>();
    internal void InvalidateCombat(){combatPaths.Clear();fightDirty=true;}
    public bool TryGetCombat(string id,out CombatResult state)=>combatNow.TryGetValue(id??"",out state);
    public bool TryAimCombat(DirectorProject project,CombatCue cue,out Vector3 localOffset)
    {
        localOffset=Vector3.zero;
        var a=project.actors.Find(x=>x.id==cue.attacker);var b=project.actors.Find(x=>x.id==cue.defender);
        if(a==null || b==null || !actors.TryGetValue(a.id,out var attacker) || !actors.TryGetValue(b.id,out var defender))return false;
        var hand=attacker.poseRig.Bone(cue.sourceJoint);var body=defender.poseRig.Bone(cue.targetJoint);
        if(hand==null || !cue.HandContact && body==null)return false;
        if(cue.HandContact)return true;
        int f=cue.projectile?cue.launch:cue.impact;
        SampleBody(project,a,attacker,f);ApplyCombatPose(project,a,attacker,f,false);
        SampleBody(project,b,defender,cue.launch);ApplyCombatPose(project,b,defender,cue.launch,false);
        var delta=attacker.root.transform.InverseTransformDirection(body.position-hand.position);
        // 沿用户设定的射程瞄准；瞄准不改变射程或替导演延长近身触碰距离。
        localOffset=delta.normalized*cue.reach-Vector3.forward*cue.reach;
        return true;
    }

    internal static Vector3 FlightPoint(Vector3 origin,Vector3 end,float arcHeight,float t)
    {
        t=Mathf.Clamp01(t);
        return Vector3.Lerp(origin,end,t)+Vector3.up*(4*arcHeight*t*(1-t));
    }
    void SetCombatActions(DirectorProject project,CastActor actor,ActorView view,int frame)
    {
        var clips=view.combatActions;clips.Clear();view.combatTravel=Vector3.zero;
        if(project.combatCues==null)return;
        // 四分之一秒的交接窗按作品帧率取样；短片段各保留至少半段原动作。
        int blendFrames=Mathf.Max(1,Mathf.RoundToInt(project.fps*.25f));
        foreach(var cue in project.combatCues){
            if(cue.useActorPerformance || frame<cue.start || frame>cue.PerformanceEnd(project.fps)+blendFrames)continue;
            string clip="";int begin=cue.start;
            if(cue.attacker==actor.id)clip=cue.sourceClip;
            else if(cue.defender==actor.id){
                // 防守先按时表演，同一姿势也供碰撞检测采样。接触后的反应要等实际命中。
                if(!cue.defenseFromStart){
                    if(!combatPaths.TryGetValue(cue,out var path) ||
                       (path.result.kind!="Hit" && path.result.kind!="Block"))continue;
                    begin=path.result.impact;
                }
                clip=cue.reactionClip;
            }
            if(string.IsNullOrEmpty(clip) || frame<begin)continue;
            float duration=CombatClipDuration(view,clip);
            if(duration<=0)continue;
            var timing=actor.id==cue.attacker?cue.attackTiming:cue.reactionTiming;
            bool timed=timing!=null && timing.enabled;
            float sourceYaw=0;
            ActorMotionRetarget.Binding defense=null;
            float sourceIn=timed?Mathf.Clamp(timing.sourceIn,0,duration):0;
            if(actor.id==cue.defender && cue.defenseFromStart && MotionBvhMedia.IsReference(clip)){
                // 录制棚与片场朝向不同。用裁剪起点对准导演的站位，保留之后的转身。
                var binding=view.retarget.Find(clip);
                if(binding.HasWalkingLegs){defense=binding;sourceYaw=defense.EntryHeading(sourceIn);}
            }
            int end=cue.recover;
            if(!timed && MotionBvhMedia.IsReference(clip))
                end=Math.Min(end,begin+Mathf.Max(1,Mathf.RoundToInt(duration*project.fps))-1);
            int fade=Math.Max(1,Math.Min(blendFrames,(end-begin+1)/2));
            int settle=CombatPerformance.SettleFrames(timing,clip,project.fps);
            int last=end+settle;
            int next=NextCombatTake(project,actor.id,cue,end-fade+1,last+1);
            int displayedEnd=next<0?last:next+fade-1;
            if(settle>0)displayedEnd=Math.Min(last,displayedEnd);
            if(frame>displayedEnd)continue;

            float enter=end==begin?1:Mathf.SmoothStep(0,1,(frame-begin)/(float)fade);
            float exit;
            if(settle>0){
                // 收势标记仍是导演选定的源终点。标记以后才能开始把重量交给底层动作。
                exit=1-Mathf.SmoothStep(0,1,(frame-end)/(float)settle);
                if(next>=0)exit*=1-Mathf.SmoothStep(0,1,(frame-next)/(float)fade);
            }else{
                int exitStart=next<0?end+1-fade:next;
                exit=end==begin?1:1-Mathf.SmoothStep(0,1,(frame-exitStart)/(float)fade);
            }
            float weight=enter*exit;
            // 导演调受力强度，只改变首次实触后受方的动作层，准备姿势与走位继续按原轨播放。
            if(cue.HandContact && cue.defender==actor.id && !cue.defenseFromStart)weight*=Mathf.Clamp01(cue.strength);
            int sourceFrame=Math.Min(frame,last);
            int firstLayer=clips.Count;
            if(timed){
                PerformTimedTake(clips,timing,clip,begin,end,displayedEnd,sourceFrame,project.fps,duration,weight,
                    timing.shoulderDelay>0 && view.Supports(ActionRegion.UpperBody),sourceYaw,
                    actor.id == cue.attacker ? cue.launch - begin : -1);
            }else{
                clips.Add(new ActionCue{clip=clip,start=begin,length=displayedEnd-begin+1,blend=0,layerWeight=weight,
                    region=ActionRegion.FullBody,speed=0,sourceYawDegrees=sourceYaw,sourceSeconds=(sourceFrame-begin)/(float)project.fps});
            }
            var lower=clips[firstLayer];
            if(lower.region==ActionRegion.UpperBody)continue;
            // 实录中的骨盆移动与两脚摆动互相抵消。导演已安排平面走位时，直接使用路点。
            Vector3 travel=Vector3.zero;
            if(defense!=null && !HasPlanarTravel(actor,begin,end))
                travel=defense.TravelFromEntry(sourceIn,lower.sourceSeconds);
            view.combatTravel=Vector3.Lerp(view.combatTravel,travel,weight);
        }
    }
    static bool HasPlanarTravel(CastActor actor,int begin,int end)
    {
        Route(actor,begin,out var first,out _);
        bool Moved(Vector3 p)=>Mathf.Abs(p.x-first.x)>.0001f || Mathf.Abs(p.z-first.z)>.0001f;
        foreach(var key in actor.path)if(key.frame>begin && key.frame<end && Moved(key.position))return true;
        Route(actor,end,out var last,out _);
        return Moved(last);
    }
    static int NextCombatTake(DirectorProject project,string actor,CombatCue previous,int first,int last)
    {
        int next=int.MaxValue;
        foreach(var c in project.combatCues){
            if(c.useActorPerformance || c==previous || c.start<=previous.start || c.start<first || c.start>last)continue;
            // 主动出手和已排好的举臂格挡都从起势帧开始。尚未接触的受击不应让人物提前反应。
            if(c.attacker==actor || c.defender==actor && (c.block||c.defenseFromStart))next=Math.Min(next,c.start);
        }
        return next==int.MaxValue?-1:next;
    }
    static bool Left(string joint)=>joint!=null && joint.StartsWith("Left",StringComparison.Ordinal);
    static void SwingBody(ActorView view,string joint,Vector3 direction,float load,float twist)
    {
        float w=Mathf.Abs(load);
        if(w<.0001f)return;
        direction=Vector3.ProjectOnPlane(direction,Vector3.up).normalized;
        if(direction.sqrMagnitude<.5f)return;
        var rig=view.poseRig;var chest=rig.Bone("Chest")??rig.Bone("Spine");
        view.terrainFeet.TransferSupport(direction,!Left(joint),w,0,0,default);
        if(chest!=null)chest.rotation=Quaternion.AngleAxis(twist,Vector3.up)*
            Quaternion.AngleAxis(9*load,Vector3.Cross(Vector3.up,direction))*chest.rotation;
    }
    void ApplyCombatPose(DirectorProject project,CastActor actor,ActorView view,int frame,bool reactions)
    {
        if(project.combatCues==null)return;
        var root=view.root.transform;var rig=view.poseRig;
        foreach(var cue in project.combatCues){
            if(cue.useActorPerformance || frame<cue.start || frame>cue.recover)continue;
            float strength=Mathf.Clamp01(cue.strength);
            if(cue.attacker==actor.id && CombatClipDuration(view,cue.sourceClip)<=0){
                int key=cue.projectile?cue.launch:cue.impact;
                float prep=CombatPerformance.Progress(cue.attackTiming,Mathf.InverseLerp(cue.start,key,frame));
                float follow=frame<=key?1:1-Mathf.SmoothStep(0,1,CombatPerformance.Progress(cue.attackTiming,Mathf.InverseLerp(key,cue.recover,frame)));
                float coil=Mathf.Sin(Mathf.PI*Mathf.Clamp01(prep/.70f));
                float extend=Mathf.SmoothStep(0,1,Mathf.InverseLerp(.48f,1,prep))*follow;
                float side=Left(cue.sourceJoint)?-1:1;
                if (cue.attackTiming?.upperBodyOnly == true)
                {
                    var chest = rig.Bone("Chest") ?? rig.Bone("Spine");
                    if (chest != null)
                    {
                        chest.rotation = Quaternion.AngleAxis(side * (19f * coil - 15f * extend) * strength, root.up) * chest.rotation;
                    }
                }
                else
                {
                    SwingBody(view,cue.sourceJoint,root.forward,(extend-.5f*coil)*strength,side*(19*coil-15*extend)*strength);
                }
                if(rig.arms.TryGetValue(side<0?"Left":"Right",out var arm)){
                    var target=arm.shoulder.position+(root.forward*(.18f+.68f*extend)-root.right*(.22f*side*coil)-Vector3.up*(.30f-.22f*extend))*arm.Reach;
                    arm.Solve(target,Mathf.Clamp01(coil+extend)*strength,Outside(actor.id,side<0?"Left":"Right"));
                }
            }
            if(cue.defender!=actor.id)continue;
            bool hasTake=CombatClipDuration(view,cue.reactionClip)>0;
            bool hasDefenseTake=cue.defenseFromStart && hasTake;
            if(cue.block && !hasDefenseTake){
                float ready=Mathf.SmoothStep(0,1,CombatPerformance.Progress(cue.reactionTiming,Mathf.InverseLerp(cue.start,cue.launch,frame)));
                float release=frame<=cue.impact?1:1-Mathf.SmoothStep(0,1,CombatPerformance.Progress(cue.reactionTiming,Mathf.InverseLerp(cue.impact,cue.recover,frame)));
                string side=Left(cue.guardJoint)?"Left":"Right";
                if(rig.arms.TryGetValue(side,out var guard)){
                    var chest=rig.Bone(cue.targetJoint)??guard.shoulder;
                    float procedural=cue.HandContact?1-view.GuardArmCoverage(actor,frame,Left(cue.guardJoint)):1;
                    guard.Solve(chest.position+root.forward*(guard.Reach*.56f)+Vector3.up*(guard.Reach*.10f),
                        ready*release*procedural,Outside(actor.id,side));
                }
            }
            if(!reactions || !combatPaths.TryGetValue(cue,out var solved) || frame<solved.result.impact)continue;
            var hit=solved.result;
            if(hit.kind!="Hit" && hit.kind!="Block")continue;
            // 实录自行带出肩、髋与重心。它覆盖的受力不再叠一次程序扭胸和下沉。
            if(!cue.defenseFromStart && hasTake && (hit.kind=="Hit" || cue.HandContact))continue;
            var force=-Vector3.ProjectOnPlane(hit.normal,Vector3.up);
            float reaction=Reaction(cue,hit,frame);
            SwingBody(view,cue.guardJoint,force,reaction,(Left(cue.guardJoint)?1:-1)*reaction*11);
        }
    }
    static float Reaction(CombatCue cue,CombatResult hit,int frame)
    {
        if(frame<hit.impact || frame>cue.recover || (hit.kind!="Hit" && hit.kind!="Block"))return 0;
        float t=CombatPerformance.Progress(cue.reactionTiming,Mathf.InverseLerp(hit.impact,cue.recover,frame));
        return Mathf.Clamp01(cue.strength)*(hit.kind=="Block"?.38f:1)*Mathf.SmoothStep(0,1,Mathf.Clamp01((t+.04f)/.22f))*
            (1-Mathf.SmoothStep(0,1,Mathf.InverseLerp(.22f,1,t)));
    }
    void EvaluateCombat(DirectorProject project,int frame,Func<string,Transform> props,ContactAnchorResolver anchor)
    {
        combatNow.Clear();combatOrder.Clear();
        if(combatProject!=project){combatPaths.Clear();combatProject=project;}
        if(project.combatCues==null)return;
        foreach(var c in project.combatCues)
            if(c.start<=frame && c.launch>=c.start && c.impact>c.launch && c.recover>=c.impact && c.attacker!=c.defender)combatOrder.Add(c);
        combatOrder.Sort((a,b)=>a.launch!=b.launch?a.launch.CompareTo(b.launch):string.CompareOrdinal(a.id,b.id));
        foreach(var c in combatOrder){
            if(!combatPaths.TryGetValue(c,out var path)){
                path=SolveCombat(project,c,props,anchor);
                if(path==null)continue;
                combatPaths.Add(c,path);
            }
            var state=path.result;state.resolved=frame>=state.impact;
            state.tip=path.tips[Mathf.Clamp(frame-c.launch,0,state.impact-c.launch)];
            state.reactionWeight=Reaction(c,state,frame);
            combatNow[c.id]=state;
        }
    }
    CombatPath SolveCombat(DirectorProject project,CombatCue c,Func<string,Transform> props,ContactAnchorResolver anchor)
    {
        var a=project.actors.Find(x=>x.id==c.attacker);var b=project.actors.Find(x=>x.id==c.defender);
        if(a==null || b==null || !actors.TryGetValue(a.id,out var attacker) || !actors.TryGetValue(b.id,out var defender))return null;
        var hand=attacker.poseRig.Bone(c.sourceJoint);var body=defender.poseRig.Bone(c.targetJoint);
        if(hand==null || !c.HandContact && body==null)return null;
        var guard=defender.poseRig.Bone(c.guardJoint);
        bool physical=c.HandContact;
        var striking=physical?attacker.BeginCombatSurface(hand,true):null;
        var guarding=physical && c.block?defender.poseRig.Bone(Left(c.guardJoint)?"LeftForearm":"RightForearm")??guard:null;
        var receiving=physical?defender.BeginCombatSurface(guarding,false):null;
        void Sample(CastActor role,ActorView view,int f){
            SampleBody(project,role,view,f);
            ApplyCombatPose(project,role,view,f,true);
        }
        Sample(a,attacker,c.launch);
        var root=attacker.root.transform;
        Vector3 origin=hand.position,end=origin+root.rotation*(c.aimOffset+Vector3.forward*Mathf.Max(0,c.reach));
        int duration=c.impact-c.launch;
        var path=new CombatPath{tips=new Vector3[duration+1]};
        var state=new CombatResult{kind="Miss",surface="",other="",origin=origin,end=end,point=end,normal=-root.forward,impact=c.impact};
        Vector3 last=origin,previousChest=Vector3.zero,previousGuard=Vector3.zero;
        using var obstacles=new CombatProps(this,project,props,anchor);
        for(int i=0;i<=duration;i++){
            int f=c.launch+i;float t=i/(float)duration;
            Vector3 tip;bool hasSurface=true;
            if(physical){
                // 走工作台同一条最终姿势路径，含导演的 IK、分层动作和关节修形。
                EvaluateContacts(project,f,props,anchor);
                striking.Sample(true);receiving.Sample(false);
                var palm=hand.position;
                if(TryGetHandPoint(a.id,Left(c.sourceJoint)?"Left":"Right",out var pad))palm=pad;
                hasSurface=striking.PalmPoint(palm,out tip);
                if(i==0){last=tip;state.origin=tip;}
                state.end=tip;
            }else if(c.projectile)tip=FlightPoint(origin,end,c.arcHeight,t);
            else{
                Sample(a,attacker,f);
                tip=hand.position+root.rotation*(c.aimOffset+Vector3.forward*Mathf.Max(0,c.reach))*t;
            }
            path.tips[i]=tip;if(!physical)Sample(b,defender,f);
            float nearest=2;string kind="",surface="",other="";Vector3 normal=Vector3.up,skinPoint=default;
            void Register(float distance,string result,string material,string id,Vector3 n){
                if(distance>=nearest)return;
                nearest=distance;kind=result;surface=material;other=id;normal=n;
            }
            var neck=defender.poseRig.Bone("Neck");
            float size=neck?Mathf.Clamp(Vector3.Distance(neck.position,defender.root.transform.position)*.11f,.09f,.27f):.16f;
            // 在角色移动的参照系中扫过这一帧，能捕捉到从弹道一侧跨向另一侧的目标。
            void CharacterSphere(Vector3 before,Vector3 center,float radius,string result){
                if(SegmentSphere(last-before,tip-center,Vector3.zero,radius+Mathf.Max(0,c.radius),out float k)){
                    var n=Vector3.Lerp(last,tip,k)-Vector3.Lerp(before,center,k);
                    Register(k,result,"Actor",b.id,n.sqrMagnitude>1e-8f?n.normalized:-root.forward);
                }
            }
            if(physical){
                if(striking.Touch(receiving,c.block,out float contactTime,out bool blocked,out skinPoint,out var skinNormal))
                    Register(contactTime,blocked?"Block":"Hit","Actor",b.id,skinNormal.sqrMagnitude>0?skinNormal:-root.forward);
            }else{
                if(c.block && guard!=null){
                    CharacterSphere(i==0?guard.position:previousGuard,guard.position,size*.81f,"Block");
                    previousGuard=guard.position;
                }
                CharacterSphere(i==0?body.position:previousChest,body.position,size,"Hit");
                previousChest=body.position;
            }
            float radius=physical?0:c.radius;
            if(hasSurface && obstacles.Sweep(f,last,tip,radius,out var obstacle,out var propNormal,out float at))
                Register(at,"Environment","Prop",obstacle,propNormal);
            var stage=project.StageAt(f);bool sea=stage.set=="Harbor" || stage.set=="Cabin";
            float y=sea?-.64f:0;var terrain=StageTerrainGrid.Read(stage);var groundNormal=Vector3.up;
            if(terrain!=null && terrain.Sample(tip.x,tip.z,out y)){
                const float h=.04f;
                if(terrain.Sample(tip.x+h,tip.z,out float right)&&terrain.Sample(tip.x,tip.z+h,out float forward))
                    groundNormal=new Vector3(y-right,h,y-forward).normalized;
            }else if(sea && GetComponent<SetDesigner>() is SetDesigner scenery &&
                scenery.TrySandSurface(stage,tip,out float sand,out var sandNormal) && sand>=y){
                y=sand;groundNormal=sandNormal;sea=false;
            }
            if(hasSurface && tip.y-radius<=y){
                float k=last.y<=y+radius?0:Mathf.InverseLerp(last.y,tip.y,y+radius);
                Register(k,"Environment",sea?"Water":"Ground","",groundNormal);
            }
            if(nearest<=1){
                state.kind=kind;state.surface=surface;state.other=other;state.impact=f;
                path.tips[i]=Vector3.Lerp(last,tip,nearest);state.normal=normal;
                state.point=physical && surface=="Actor"?skinPoint:path.tips[i]-normal*radius;break;
            }
            last=tip;state.point=tip;
        }
        path.result=state;return path;
    }
    static bool SegmentSphere(Vector3 start,Vector3 end,Vector3 center,float radius,out float t)
    {
        var delta=end-start;var from=start-center;
        float c=from.sqrMagnitude-radius*radius;t=0;
        if(c<=0)return true;
        float a=delta.sqrMagnitude,b=Vector3.Dot(from,delta),disc=b*b-a*c;
        if(a<1e-10f||b>=0||disc<0)return false;
        t=(-b-Mathf.Sqrt(disc))/a;return t>=0 && t<=1;
    }
}
