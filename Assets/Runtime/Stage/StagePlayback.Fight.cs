using System;
using System.Collections.Generic;
using UnityEngine;

/* 对战求值。每一拍排成两名演员各自的招式段，段与段之间按惯性把差值衰减掉。
   所有结果只取决于工程和作品帧，倒拖时间线得到相同的画面。 */
public sealed partial class StagePlayback
{
    internal const int FightRoles=19;

    internal sealed class FightPose
    {
        public Vector3 root,pelvis,leftAnkle,rightAnkle;
        public float yaw,leftLock,rightLock;
        public Quaternion pelvisRot=Quaternion.identity;
        public readonly Quaternion[] local=new Quaternion[FightRoles];
        public readonly bool[] has=new bool[FightRoles];
        public void CopyTo(FightPose o)
        {
            o.root=root;o.pelvis=pelvis;o.leftAnkle=leftAnkle;o.rightAnkle=rightAnkle;o.yaw=yaw;o.leftLock=leftLock;o.rightLock=rightLock;
            o.pelvisRot=pelvisRot;Array.Copy(local,o.local,FightRoles);Array.Copy(has,o.has,FightRoles);
        }
    }

    /* 一条招式在某位演员身上的测量：髋、朝向、脚踝和四肢末端的轨迹，全部换成该演员的米。 */
    internal sealed class FightClip
    {
        public const float Step=1f/60;
        public readonly FightMove info;
        public readonly ActorMotionRetarget.Binding binding;
        public readonly int count;
        public readonly float duration,scale,heading;
        public readonly Vector3[] hips,root,leftAnkle,rightAnkle,leftHand,rightHand,leftElbow,rightElbow,chest,head;
        public readonly float[] yaw,leftLock,rightLock;
        readonly Quaternion entryInverse;
        readonly Vector3 entryRoot;
        readonly float standHip,ankleStand;

        readonly GearItem bladeLeft,bladeRight;readonly float size;
        public FightClip(FightMove move,ActorMotionRetarget retarget,ActorGearView gear=null)
        {
            info=move;bladeLeft=gear?.Weapon(true);bladeRight=gear?.Weapon(false);size=gear?.Size??1;
            binding=new ActorMotionRetarget.Binding(retarget,FightLibrary.Clip(move.id),null);
            scale=binding.Scale;duration=binding.Duration;
            count=Mathf.Max(2,Mathf.CeilToInt(duration/Step)+1);
            hips=new Vector3[count];root=new Vector3[count];leftAnkle=new Vector3[count];rightAnkle=new Vector3[count];
            leftHand=new Vector3[count];rightHand=new Vector3[count];chest=new Vector3[count];head=new Vector3[count];
            leftElbow=new Vector3[count];rightElbow=new Vector3[count];
            yaw=new float[count];leftLock=new float[count];rightLock=new float[count];
            var positions=new Vector3[binding.SourceJointCount];
            var rawYaw=new float[count];
            for(int k=0;k<count;k++){
                binding.MeasureGait(Mathf.Min(duration,k*Step),positions,out hips[k],out leftAnkle[k],out rightAnkle[k],out var facing);
                float angle=facing.eulerAngles.y;
                rawYaw[k]=k==0?angle:rawYaw[k-1]+Mathf.DeltaAngle(rawYaw[k-1],angle);
                leftHand[k]=binding.RolePoint(positions,8);rightHand[k]=binding.RolePoint(positions,12);
                chest[k]=binding.RolePoint(positions,2);head[k]=binding.RolePoint(positions,4);
                leftElbow[k]=binding.RolePoint(positions,7);rightElbow[k]=binding.RolePoint(positions,11);
            }
            // 根轨迹是髋的低频部分。身体的晃动和拧转留在姿势里。
            int wide=Mathf.RoundToInt(.16f/Step),narrow=Mathf.RoundToInt(.10f/Step);
            for(int k=0;k<count;k++){
                Vector3 sum=Vector3.zero;float w=0,ysum=0,yw=0;
                for(int d=-wide*2;d<=wide*2;d++){
                    int j=Mathf.Clamp(k+d,0,count-1);float g=Mathf.Exp(-.5f*d*d/(float)(wide*wide));
                    sum+=hips[j]*g;w+=g;
                }
                for(int d=-narrow*2;d<=narrow*2;d++){
                    int j=Mathf.Clamp(k+d,0,count-1);float g=Mathf.Exp(-.5f*d*d/(float)(narrow*narrow));
                    ysum+=rawYaw[j]*g;yw+=g;
                }
                root[k]=new Vector3(sum.x/w,0,sum.z/w);yaw[k]=ysum/yw;
            }
            standHip=move.standHip*scale;ankleStand=move.ankle*scale;
            LockFeet(leftAnkle,leftLock);LockFeet(rightAnkle,rightLock);
            entryRoot=root[0];entryInverse=Quaternion.Euler(0,-yaw[0],0);
            heading=binding.HeadingOf(Quaternion.Euler(0,yaw[0],0));
        }

        // 踩实的脚在整段支撑期内钉在同一点，进出各用约 0.08 秒过渡。
        void LockFeet(Vector3[] ankle,float[] weight)
        {
            float leg=Mathf.Max(.3f,standHip);
            var planted=new bool[count];
            for(int k=0;k<count;k++){
                int a=Mathf.Max(0,k-1),b=Mathf.Min(count-1,k+1);
                float speed=(ankle[b]-ankle[a]).magnitude/((b-a)*Step);
                planted[k]=speed<leg*.42f && ankle[k].y<ankleStand+leg*.07f;
            }
            int ramp=Mathf.Max(1,Mathf.RoundToInt(.08f/Step));
            for(int k=0;k<count;){
                if(!planted[k]){k++;continue;}
                int end=k;while(end+1<count && planted[end+1])end++;
                if(end-k+1>=Mathf.RoundToInt(.1f/Step)){
                    Vector3 hold=Vector3.zero;for(int j=k;j<=end;j++)hold+=ankle[j];hold/=end-k+1;
                    for(int j=Mathf.Max(0,k-ramp);j<=Mathf.Min(count-1,end+ramp);j++){
                        float w=j<k?1-(k-j)/(float)ramp:j>end?1-(j-end)/(float)ramp:1;
                        w=Mathf.SmoothStep(0,1,w);
                        if(w<=weight[j])continue;
                        weight[j]=w;
                    }
                    for(int j=k;j<=end;j++)ankle[j]=new Vector3(hold.x,Mathf.Min(ankle[j].y,hold.y),hold.z);
                }
                k=end+1;
            }
        }

        static Vector3 At(Vector3[] a,float seconds)
        {
            float f=Mathf.Clamp(seconds/Step,0,a.Length-1);int i=(int)f,j=Mathf.Min(i+1,a.Length-1);
            return Vector3.LerpUnclamped(a[i],a[j],f-i);
        }
        static float At(float[] a,float seconds)
        {
            float f=Mathf.Clamp(seconds/Step,0,a.Length-1);int i=(int)f,j=Mathf.Min(i+1,a.Length-1);
            return Mathf.LerpUnclamped(a[i],a[j],f-i);
        }
        // 相对入点（根在原点、面朝 +Z）的位置，高度按演员自己的站立髋高和踝高换算。
        public Vector3 Local(Vector3 source)=>entryInverse*(new Vector3(source.x,0,source.z)-entryRoot)+Vector3.up*source.y;
        public Vector3 RootLocal(float t)=>Local(At(root,t));
        public float YawLocal(float t)=>At(yaw,t)-yaw[0];
        public Vector3 HipsLocal(float t,float pelvisRest){var p=Local(At(hips,t));p.y=pelvisRest+p.y-standHip;return p;}
        public Vector3 AnkleLocal(bool left,float t,float ankleRest){var p=Local(At(left?leftAnkle:rightAnkle,t));p.y=Mathf.Max(ankleRest*.55f,ankleRest+p.y-ankleStand);return p;}
        public float Lock(bool left,float t)=>At(left?leftLock:rightLock,t);
        public Vector3 PointLocal(string limb,float t,float pelvisRest)
        {
            Vector3 source;
            if(limb=="ltip" || limb=="rtip"){
                // 手里的兵器：和 ActorGearView 摆模型用同一条规则。没带兵器时是一道约一臂长的光刃。
                Vector3 hand=At(limb=="ltip"?leftHand:rightHand,t),elbow=At(limb=="ltip"?leftElbow:rightElbow,t);
                var along=hand-elbow;along=along.sqrMagnitude>1e-8f?along.normalized:Vector3.forward;
                var item=limb=="ltip"?bladeLeft:bladeRight;
                source=item==null?hand+along*(pelvisRest*1.0f):hand+along*((.07f+item.grip)*size)+GearLibrary.Blade(along,item.tilt)*(item.length*size);
            }else{
                var a=limb=="lhand"?leftHand:limb=="rhand"?rightHand:limb=="lfoot"?leftAnkle:limb=="rfoot"?rightAnkle:limb=="head"?head:chest;
                source=At(a,t);
            }
            var p=Local(source);p.y=pelvisRest+p.y-standHip;return p;
        }
    }

    sealed partial class ActorView
    {
        readonly Dictionary<string,FightClip> fightClips=new Dictionary<string,FightClip>();
        internal FightPose fightPose;
        internal FightClip FightClipFor(FightMove move)
        {
            if(!fightClips.TryGetValue(move.id,out var clip)){clip=new FightClip(move,retarget,Gear);fightClips.Add(move.id,clip);}
            return clip;
        }
        internal void ForgetFightClips()=>fightClips.Clear();
        // 这只手上有兵器时，出手够到的是刃尖
        internal string StrikeLimb(string limb,bool weaponMove)
        {
            if(limb!="lhand" && limb!="rhand")return weaponMove?"rtip":limb;
            bool left=limb=="lhand";
            return weaponMove || Gear?.Weapon(left)!=null?(left?"ltip":"rtip"):limb;
        }
        void ApplyFightPose()
        {
            var p=fightPose;
            float w=fightPoseWeight;
            if(w<=0f)return;
            retarget.BlendPelvis(p.pelvis,p.pelvisRot,w);
            for(int i=1;i<FightRoles;i++)if(p.has[i])retarget.BlendLocal(i,p.local[i],w);
        }
        internal void ApplyFightLegs()
        {
            var p=fightPose;if(p==null || fightPoseWeight<=0f)return;
            SolveLeg(retarget.Bone(13),retarget.Bone(14),retarget.Bone(15),p.leftAnkle,fightPoseWeight);
            SolveLeg(retarget.Bone(16),retarget.Bone(17),retarget.Bone(18),p.rightAnkle,fightPoseWeight);
        }
        static void SolveLeg(Transform thigh,Transform shin,Transform foot,Vector3 target,float weight)
        {
            if(thigh==null || shin==null || foot==null || weight<=0)return;
            var footRotation=foot.rotation;
            Vector3 hip=thigh.position,knee=shin.position,ankle=foot.position;
            float a=Vector3.Distance(hip,knee),b=Vector3.Distance(knee,ankle);
            target=Vector3.Lerp(ankle,target,weight);
            float d=Mathf.Clamp(Vector3.Distance(hip,target),Mathf.Abs(a-b)+.001f,(a+b)*.999f);
            Vector3 u=hip-knee,v=ankle-knee;
            float current=Vector3.Angle(u,v);
            float wanted=Mathf.Acos(Mathf.Clamp((a*a+b*b-d*d)/(2*a*b),-1,1))*Mathf.Rad2Deg;
            Vector3 axis=Vector3.Cross(u,v);
            if(axis.sqrMagnitude<1e-8f)axis=Vector3.Cross(u,thigh.root.forward);
            shin.rotation=Quaternion.AngleAxis(wanted-current,axis.normalized)*shin.rotation;
            thigh.rotation=Quaternion.FromToRotation(foot.position-hip,target-hip)*thigh.rotation;
            foot.rotation=footRotation;
        }
    }

    internal sealed class FightSeg
    {
        public FightClip clip;
        public float start,sourceStart,length;          // 开始的对战秒、取源动作的起点、播放时长
        public Vector3 entry;public float entryYaw;       // 入点的世界位置与朝向
        public Vector3 warp;public float warpYaw,warpFrom,warpTo; // 对位：到 warpTo 时把根挪到位
        public float turnTo;                               // 转身在这之前完成；为零时和位移同步
        public Vector3 push;public float pushFrom=-1;       // 击退：从 pushFrom 起沿受力方向滑出，先快后慢
        public Vector3 Pushed(float local)=>pushFrom<0||local<=pushFrom?Vector3.zero:push*(1-Mathf.Exp(-(local-pushFrom)/.14f));
        public bool loop;
        public string face;                               // 架势时始终转向的对手
        // 蓄放：源动作的前 holdTo 秒放慢 slow 倍，随后到 snapTo 秒加快 fast 倍，其余原速。
        public float holdTo,snapTo,slow=1,fast=1;
        public float Map(float local)
        {
            if(snapTo<=0)return local;
            float a=holdTo*slow,b=a+(snapTo-holdTo)/fast;
            if(local<=a)return local/slow;
            if(local<=b)return holdTo+(local-a)*fast;
            return snapTo+(local-b);
        }
        public float Unmap(float source)
        {
            if(snapTo<=0)return source;
            if(source<=holdTo)return source*slow;
            if(source<=snapTo)return holdTo*slow+(source-holdTo)/fast;
            return holdTo*slow+(snapTo-holdTo)/fast+(source-snapTo);
        }
        public bool hasOffset;
        public Vector3 offPelvis,velPelvis,offLeft,velLeft,offRight,velRight;
        public readonly Vector3[] offRot=new Vector3[FightRoles],velRot=new Vector3[FightRoles];
        public float End=>start+length;
    }

    sealed class FightTrack
    {
        public CastActor actor;public ActorView view;
        public readonly List<FightSeg> segs=new List<FightSeg>();
        public float pelvisRest,ankleRest,ground;
        public int firstActionFrame=int.MaxValue;
    }

    sealed class FightSolve
    {
        const float HalfLife=.075f;
        readonly StagePlayback stage;
        public readonly DirectorProject project;
        public readonly Dictionary<string,FightTrack> tracks=new Dictionary<string,FightTrack>();
        public readonly List<FightImpact> impacts=new List<FightImpact>();
        public readonly List<FightDash> dashes=new List<FightDash>();
        public List<DialogueCue> sounds;
        public float[] time;                              // 每个作品帧对应的对战秒
        readonly FightPose a=new FightPose(),b=new FightPose(),c=new FightPose(),d=new FightPose();
        readonly Quaternion[] scratch=new Quaternion[FightRoles];

        public FightSolve(StagePlayback owner,DirectorProject doc)
        {
            stage=owner;project=doc;
            int frames=Mathf.Max(1,doc.duration);time=new float[frames+1];
            var beats=new List<FightBeat>(doc.fight);
            beats.RemoveAll(x=>x==null||FightLibrary.Find(x.move)==null||!Track(x.attacker)||!Track(x.defender)||x.attacker==x.defender);
            beats.Sort((x,y)=>x.frame!=y.frame?x.frame.CompareTo(y.frame):string.CompareOrdinal(x.id,y.id));
            int leadFrames=Mathf.Max(1,Mathf.RoundToInt(doc.fps*.42f));
            foreach(var beat in beats){
                tracks[beat.attacker].firstActionFrame=Mathf.Min(tracks[beat.attacker].firstActionFrame,beat.frame);
                tracks[beat.defender].firstActionFrame=Mathf.Min(tracks[beat.defender].firstActionFrame,Mathf.Max(0,beat.frame-leadFrames));
            }
            foreach(var beat in beats){
                // 开场各方在各自首拍位置摆好架势并看着对手；首拍前若有走位路径则由步态系统先行走位。
                foreach(var pair in new[]{(beat.attacker,beat.defender),(beat.defender,beat.attacker)}){
                    var t=tracks[pair.Item1];
                    if(t.segs.Count==0){
                        int entryFrame=t.actor.path!=null&&t.actor.path.Count>1&&t.firstActionFrame<int.MaxValue?t.firstActionFrame:0;
                        Route(t.actor,entryFrame,out var entryPos,out float entryYaw);
                        t.ground=entryPos.y;
                        AddStance(t,0,entryPos,entryYaw,pair.Item2);
                    }
                }
            }
            int next=0,stop=0;float slow=0;var pending=new List<FightImpact>();
            for(int f=0;f<frames;f++){
                while(next<beats.Count && beats[next].frame<=f)Plan(beats[next++],time[f],pending);
                float rate=1;
                foreach(var hit in pending){
                    if(hit.frame>=0 || hit.time>time[f])continue;
                    hit.frame=f;time[f]=hit.time;          // 停在接触的那一刻
                    stop=Mathf.Max(stop,hit.stop);slow=Mathf.Max(slow,hit.power>=1.45f?.5f:0);
                }
                if(stop>0){stop--;rate=0;}
                else if(slow>0){rate=Mathf.Lerp(1,.32f,Mathf.Clamp01(slow/.25f));slow-=1f/doc.fps;}
                time[f+1]=time[f]+rate/doc.fps;
            }
            pending.RemoveAll(x=>x.frame<0);impacts.AddRange(pending);
            foreach(var t in tracks.Values)Finish(t);
        }

        bool Track(string id)
        {
            if(tracks.ContainsKey(id??""))return true;
            var actor=project.actors.Find(x=>x.id==id);
            if(actor==null || !stage.actors.TryGetValue(id,out var view))return false;
            if(view.retarget.Bone(0)==null || view.retarget.Bone(13)==null || view.retarget.Bone(16)==null)return false;
            tracks[id]=new FightTrack{actor=actor,view=view,pelvisRest=view.retarget.PelvisRestHeight,
                ankleRest=view.retarget.AnkleRestHeight,ground=actor.position.y};
            return true;
        }

        static float Decay(float x,float v,float t,out float velocity)
        {
            float y=2*.6931472f/HalfLife,j=v+x*y,e=Mathf.Exp(-y*t);
            velocity=e*(v-j*y*t);return e*(x+j*t);
        }
        static Vector3 Decay(Vector3 x,Vector3 v,float t)
        {
            float y=2*.6931472f/HalfLife,e=Mathf.Exp(-y*t);
            return e*(x+(v+x*y)*t);
        }
        static Vector3 RotVec(Quaternion q)
        {
            if(q.w<0)q=new Quaternion(-q.x,-q.y,-q.z,-q.w);
            var v=new Vector3(q.x,q.y,q.z);float s=v.magnitude;
            if(s<1e-6f)return v*2;
            return v/s*(2*Mathf.Atan2(s,q.w));
        }
        static Quaternion FromRotVec(Vector3 v)
        {
            float angle=v.magnitude;
            return angle<1e-6f?Quaternion.identity:Quaternion.AngleAxis(angle*Mathf.Rad2Deg,v/angle);
        }

        FightSeg SegAt(FightTrack t,float seconds)
        {
            FightSeg found=null;
            foreach(var s in t.segs){if(s.start<=seconds+1e-5f)found=s;else break;}
            return found??(t.segs.Count>0?t.segs[0]:null);
        }

        float Source(FightSeg s,float local)
        {
            if(s.loop){
                // 架势来回播放，首尾相接处没有跳变
                float span=s.clip.duration;float phase=Mathf.Repeat(s.sourceStart+local,span*2);
                return phase<=span?phase:span*2-phase;
            }
            return Mathf.Clamp(s.sourceStart+s.Map(local),0,s.clip.duration);
        }
        static float Ease(float t)=>t*t*(3-2*t);
        float TurnWeight(FightSeg s,float local)=>s.turnTo>0?Ease(Mathf.Clamp01(local/s.turnTo)):WarpWeight(s,local);
        float WarpWeight(FightSeg s,float local)=>s.warpTo<=s.warpFrom?(local>=s.warpTo?1:0):Ease(Mathf.Clamp01((local-s.warpFrom)/(s.warpTo-s.warpFrom)));

        // 段的根：入点加上招式自带的位移，再加对位的偏移和转身。
        void Root(FightTrack t,FightSeg s,float local,out Vector3 position,out float yaw)
        {
            float src=Source(s,local);float w=WarpWeight(s,local);
            float turn=s.entryYaw+s.warpYaw*TurnWeight(s,local);
            if(s.face!=null && s.loop && tracks.TryGetValue(s.face,out var other)){
                var mine=s.entry;RootOnly(other,s.start+local,out var theirs);
                var to=theirs-mine;to.y=0;
                if(to.sqrMagnitude>.01f){
                    float wanted=Mathf.Atan2(to.x,to.z)*Mathf.Rad2Deg;
                    turn=s.entryYaw+Mathf.DeltaAngle(s.entryYaw,wanted)*(1-Mathf.Exp(-local/.22f));
                }
            }
            var travel=s.loop?Vector3.zero:s.clip.RootLocal(src)-s.clip.RootLocal(s.sourceStart);
            position=s.entry+Quaternion.Euler(0,turn,0)*travel+s.warp*w+s.Pushed(local);
            yaw=turn+(s.loop?0:s.clip.YawLocal(src)-s.clip.YawLocal(s.sourceStart));
        }
        // 只要位置、不看朝向，供互相面对的两人查询而不成环。
        void RootOnly(FightTrack t,float seconds,out Vector3 position)
        {
            var s=SegAt(t,seconds);
            if(s==null){position=t.actor.position;return;}
            float local=seconds-s.start,src=Source(s,local),w=WarpWeight(s,local);
            var travel=s.loop?Vector3.zero:s.clip.RootLocal(src)-s.clip.RootLocal(s.sourceStart);
            position=s.entry+Quaternion.Euler(0,s.entryYaw+s.warpYaw*TurnWeight(s,local),0)*travel+s.warp*w+s.Pushed(local);
        }
        public void RootAt(FightTrack t,float seconds,out Vector3 position,out float yaw)
        {
            var s=SegAt(t,seconds);
            if(s==null){position=t.actor.position;yaw=t.actor.yaw;return;}
            Root(t,s,seconds-s.start,out position,out yaw);
        }

        void Sample(FightTrack t,FightSeg s,float local,FightPose pose)
        {
            var clip=s.clip;float src=Source(s,local);float w=WarpWeight(s,local);
            Root(t,s,local,out pose.root,out pose.yaw);
            // 招式内的坐标以入点为基准；整个姿势绕当前的根转过对位角。
            float baseYaw=pose.yaw-(s.loop?0:clip.YawLocal(src)-clip.YawLocal(s.sourceStart));
            var turn=Quaternion.Euler(0,baseYaw,0);
            var origin=s.loop?clip.RootLocal(src):clip.RootLocal(src);
            Vector3 Place(Vector3 p)=>pose.root+turn*(new Vector3(p.x-origin.x,0,p.z-origin.z))+Vector3.up*(t.ground+p.y);
            pose.pelvis=Place(clip.HipsLocal(src,t.pelvisRest));
            if(s.loop){
                float phase=(t.actor.id.GetHashCode()&1023)*.006f,time=s.start+local+phase;
                pose.pelvis+=Vector3.up*(Mathf.Sin(time*6.6f)*.011f-.012f)+turn*new Vector3(Mathf.Sin(time*2.3f)*.012f,0,Mathf.Sin(time*3.1f)*.008f);
            }
            pose.leftAnkle=Place(clip.AnkleLocal(true,src,t.ankleRest));pose.rightAnkle=Place(clip.AnkleLocal(false,src,t.ankleRest));
            pose.leftLock=clip.Lock(true,src);pose.rightLock=clip.Lock(false,src);
            clip.binding.SamplePose(src,clip.heading,scratch);
            pose.pelvisRot=turn*scratch[0];
            for(int i=1;i<FightRoles;i++){pose.local[i]=scratch[i];pose.has[i]=clip.binding.Has(i);}
            pose.has[0]=true;
        }

        public Vector3 PointAt(FightTrack t,FightSeg s,float local,string limb)
        {
            var clip=s.clip;float src=Source(s,local);
            Root(t,s,local,out var root,out float yaw);
            float baseYaw=yaw-(s.loop?0:clip.YawLocal(src)-clip.YawLocal(s.sourceStart));
            var origin=clip.RootLocal(src);var p=clip.PointLocal(limb,src,t.pelvisRest);
            return root+Quaternion.Euler(0,baseYaw,0)*new Vector3(p.x-origin.x,0,p.z-origin.z)+Vector3.up*(t.ground+p.y);
        }

        public bool Point(string actor,string limb,float seconds,out Vector3 point)
        {
            point=Vector3.zero;
            if(!tracks.TryGetValue(actor??"",out var t))return false;
            var s=SegAt(t,seconds);if(s==null)return false;
            point=PointAt(t,s,seconds-s.start,limb);return true;
        }
        // 两人的躯干不叠在一起：靠得太近时各退一半。
        void Separate(FightTrack t,float seconds,FightPose pose)
        {
            foreach(var other in tracks.Values){
                if(other==t)continue;
                RootOnly(other,seconds,out var theirs);
                var apart=pose.root-theirs;apart.y=0;
                float least=.62f*(t.pelvisRest+other.pelvisRest)/1.9f,distance=apart.magnitude;
                // 两人都回到架势后，慢慢退开到出手前的对峙距离
                var mine=SegAt(t,seconds);var his=SegAt(other,seconds);
                if(mine!=null && his!=null && mine.loop && his.loop){
                    float settled=Mathf.Min(seconds-mine.start,seconds-his.start);
                    least=Mathf.Lerp(least,1.25f*(t.pelvisRest+other.pelvisRest)/1.9f,Ease(Mathf.Clamp01(settled/.7f)));
                }
                if(distance>=least)continue;
                var shift=(distance>1e-4f?apart/distance:Quaternion.Euler(0,pose.yaw,0)*Vector3.back)*((least-distance)*.5f);
                pose.root+=shift;pose.pelvis+=shift;pose.leftAnkle+=shift;pose.rightAnkle+=shift;
            }
        }
        public bool IsLoopStance(FightTrack t,float seconds)
        {
            var s=SegAt(t,seconds);return s==null || s.loop;
        }
        // 参考 Unreal Montage BlendOut：最后一招播完余势（0.35s 稳姿）后，用 0.55s 平滑淡出对战架势回落到演员自然呼吸待机，不锁死在拳击抱架里。
        public float PostFightBlendWeight(FightTrack t,float seconds)
        {
            float lastActionEnd=-1f;
            foreach(var seg in t.segs)if(!seg.loop && seg.End>lastActionEnd)lastActionEnd=seg.End;
            if(lastActionEnd<0f)return 0f;
            float settleEnd=lastActionEnd+0.35f;
            if(seconds<=settleEnd)return 1f;
            const float blendOut=0.55f;
            float u=Mathf.Clamp01((seconds-settleEnd)/blendOut);
            return 1f-Mathf.SmoothStep(0f,1f,u);
        }
        // 计算空手手部张力：仅在真实出招发力→命中→收招期间收紧成拳，平时对峙、闪避与收势喘息自然松回半曲放松手型。
        public float HandTension(FightTrack t,float seconds)
        {
            var s=SegAt(t,seconds);
            if(s==null || s.loop)return 0.18f;
            float u=Mathf.Clamp01((seconds-s.start)/Mathf.Max(0.05f,s.length));
            float env=u<0.18f?Mathf.SmoothStep(0f,1f,u/0.18f):u>0.72f?1f-Mathf.SmoothStep(0f,1f,(u-0.72f)/0.28f):1f;
            return Mathf.Lerp(0.18f,0.92f,env);
        }
        public bool Displayed(FightTrack t,float seconds,FightPose pose)
        {
            var s=SegAt(t,seconds);if(s==null)return false;
            float local=seconds-s.start;Sample(t,s,local,pose);
            Separate(t,seconds,pose);
            if(!s.hasOffset || local>HalfLife*9)return true;
            pose.pelvis+=Decay(s.offPelvis,s.velPelvis,local);
            pose.leftAnkle+=Decay(s.offLeft,s.velLeft,local);pose.rightAnkle+=Decay(s.offRight,s.velRight,local);
            pose.pelvisRot=FromRotVec(Decay(s.offRot[0],s.velRot[0],local))*pose.pelvisRot;
            for(int i=1;i<FightRoles;i++)if(pose.has[i])pose.local[i]=FromRotVec(Decay(s.offRot[i],s.velRot[i],local))*pose.local[i];
            return true;
        }

        // 所有段排定后，按时间顺序算出每次换招时要衰减掉的差值和速度差。
        void Finish(FightTrack t)
        {
            const float dt=1f/120;
            for(int i=1;i<t.segs.Count;i++){
                var s=t.segs[i];var before=t.segs[i-1];
                // 上一段在换招时刻和前一小步的画面
                DisplayedBefore(t,i,s.start,a);DisplayedBefore(t,i,s.start-dt,b);
                Sample(t,s,0,c);Sample(t,s,dt,d);
                s.offPelvis=a.pelvis-c.pelvis;s.velPelvis=(a.pelvis-b.pelvis)/dt-(d.pelvis-c.pelvis)/dt;
                s.offLeft=a.leftAnkle-c.leftAnkle;s.velLeft=(a.leftAnkle-b.leftAnkle)/dt-(d.leftAnkle-c.leftAnkle)/dt;
                s.offRight=a.rightAnkle-c.rightAnkle;s.velRight=(a.rightAnkle-b.rightAnkle)/dt-(d.rightAnkle-c.rightAnkle)/dt;
                Rot(0,a.pelvisRot,b.pelvisRot,c.pelvisRot,d.pelvisRot);
                for(int j=1;j<FightRoles;j++)if(a.has[j] && c.has[j])Rot(j,a.local[j],b.local[j],c.local[j],d.local[j]);
                void Rot(int j,Quaternion pa,Quaternion pb,Quaternion ca,Quaternion cb){
                    s.offRot[j]=RotVec(pa*Quaternion.Inverse(ca));
                    var v=RotVec(pa*Quaternion.Inverse(pb))/dt-RotVec(cb*Quaternion.Inverse(ca))/dt;
                    s.velRot[j]=Vector3.ClampMagnitude(v,14);
                }
                s.velPelvis=Vector3.ClampMagnitude(s.velPelvis,5);s.velLeft=Vector3.ClampMagnitude(s.velLeft,7);s.velRight=Vector3.ClampMagnitude(s.velRight,7);
                s.hasOffset=true;
            }
        }
        void DisplayedBefore(FightTrack t,int index,float seconds,FightPose pose)
        {
            var s=t.segs[index-1];float local=seconds-s.start;Sample(t,s,local,pose);
            if(!s.hasOffset || local>HalfLife*9)return;
            pose.pelvis+=Decay(s.offPelvis,s.velPelvis,local);
            pose.leftAnkle+=Decay(s.offLeft,s.velLeft,local);pose.rightAnkle+=Decay(s.offRight,s.velRight,local);
            pose.pelvisRot=FromRotVec(Decay(s.offRot[0],s.velRot[0],local))*pose.pelvisRot;
            for(int i=1;i<FightRoles;i++)if(pose.has[i])pose.local[i]=FromRotVec(Decay(s.offRot[i],s.velRot[i],local))*pose.local[i];
        }

        // 在某个时刻接入一段。此后已排的段被新的打断。
        FightSeg Add(FightTrack t,FightSeg s)
        {
            t.segs.RemoveAll(x=>x.start>=s.start-1e-4f);
            t.segs.Add(s);return s;
        }
        void AddStance(FightTrack t,float start,Vector3 position,float yaw,string face,string contextMoveId=null)
        {
            bool armed=t.view.Gear?.Weapon(false)!=null || t.view.Gear?.Weapon(true)!=null;
            bool boxing=!armed && !string.IsNullOrEmpty(contextMoveId) &&
                (contextMoveId=="jab" || contextMoveId=="cross" || contextMoveId.StartsWith("combo_box",StringComparison.Ordinal));
            var move=armed
                ?(FightLibrary.Find("stance_blade")??FightLibrary.Find("stance_ready"))
                :boxing
                    ?(FightLibrary.Find("stance_guard")??FightLibrary.Find("stance_ready"))
                    :(FightLibrary.Find("stance_ready")??FightLibrary.Find("stance_guard"));
            var clip=t.view.FightClipFor(move);
            Add(t,new FightSeg{clip=clip,start=start,length=1e6f,entry=position,entryYaw=yaw,loop=true,face=face,
                sourceStart=Mathf.Repeat(start*.37f+(t.actor.id.GetHashCode()&255)*.01f,clip.duration)});
        }
        void ReturnToStance(FightTrack t,FightSeg s,string face)
        {
            Root(t,s,s.length,out var p,out float yaw);
            AddStance(t,s.End,p,yaw,face,s.clip?.info?.id);
        }

        void Plan(FightBeat beat,float now,List<FightImpact> pending)
        {
            var move=FightLibrary.Find(beat.move);
            var at=tracks[beat.attacker];var df=tracks[beat.defender];
            RootAt(at,now,out var ap,out float ay);RootAt(df,now,out var dp,out float dy);
            var clip=at.view.FightClipFor(move);
            var line=dp-ap;line.y=0;
            float theta=line.sqrMagnitude>.0004f?Mathf.Atan2(line.x,line.z)*Mathf.Rad2Deg:ay;
            float power=Mathf.Clamp(beat.power<=0?1:beat.power,.4f,2.5f)*(move.power<=0?1:move.power);
            float hitSource=Mathf.Clamp(move.contact,.02f,clip.duration);
            // 力度越大，蓄得越久、放得越快
            float hold=move.windup>.1f?Mathf.Min(move.windup,hitSource*.8f):hitSource*.45f;
            var seg=new FightSeg{clip=clip,start=now,entry=ap,entryYaw=ay,holdTo=hold,snapTo=hitSource,
                slow=move.windup>.1f?1+.25f*(power-1):1.5f+.5f*(power-1),fast=1.15f+.15f*Mathf.Clamp(power-1,0,1)};
            float pace=Mathf.Clamp(beat.pace<=0?1:beat.pace,.4f,3);seg.slow*=pace;seg.fast/=pace;
            float contact=seg.Unmap(hitSource);
            seg.length=seg.Unmap(clip.duration);seg.warpFrom=0;seg.warpTo=Mathf.Max(.08f,contact);
            var pairMove=string.IsNullOrEmpty(move.pair)?null:FightLibrary.Find(move.pair);
            string wanted=beat.outcome=="auto"||string.IsNullOrEmpty(beat.outcome)?(!beat.ranged&&pairMove!=null&&!string.IsNullOrEmpty(move.result)?move.result:"hit"):beat.outcome;
            string part=move.height=="high"?"head":"chest";
            float size=df.pelvisRest/.95f;

            // 守方的反应：轻的接一段受击动捕并被推开，重的倒地再起身，闪开则下潜。
            FightSeg React(float when,string kind,Vector3 direction,float facingAttack,float strength,string limb)
            {
                RootAt(df,when,out var where,out float facing);
                if(kind=="dodge"){
                    // 闪身：接触前约三分之一秒起动，侧向让开
                    var sideStep=FightLibrary.Find((beat.id.GetHashCode()&1)==0?"ual_dodge_l":"ual_dodge_r");
                    if(sideStep!=null){
                        var step=df.view.FightClipFor(sideStep);float early=Mathf.Min(.34f,when-now);
                        RootAt(df,when-early,out var stepFrom,out float stepYaw);
                        var aside=Add(df,new FightSeg{clip=step,start=when-early,length=step.duration,entry=stepFrom,entryYaw=stepYaw});
                        ReturnToStance(df,aside,beat.attacker);return aside;
                    }
                    var duck=df.view.FightClipFor(FightLibrary.Find("dodge_duck"));
                    var low=Add(df,new FightSeg{clip=duck,start=Mathf.Max(now,when-.42f),length=1.5f,entry=where,entryYaw=facing,sourceStart=.25f});
                    ReturnToStance(df,low,beat.attacker);return low;
                }
                if(kind!="hit" && kind!="block")return null;
                if(kind=="block"){
                    // 格挡：提前抬手，接触时刻手臂正好到位，被震退一小步
                    var guardMove=FightLibrary.Find(limb.EndsWith("foot")?"block_low":"block_knife");
                    if(guardMove!=null){
                        var guard=df.view.FightClipFor(guardMove);
                        float lead=Mathf.Min(guardMove.contact,when-now);
                        RootAt(df,when-lead,out var stand,out float standYaw);
                        var raise=Add(df,new FightSeg{clip=guard,start=when-lead,length=guard.duration-(guardMove.contact-lead),entry=stand,entryYaw=standYaw,
                            sourceStart=guardMove.contact-lead,warpYaw=Mathf.DeltaAngle(standYaw,facingAttack+180),turnTo=Mathf.Max(.05f,lead),
                            pushFrom=lead,push=direction*.2f*strength});
                        ReturnToStance(df,raise,beat.attacker);return raise;
                    }
                }
                if(kind=="hit" && strength>=1.5f){
                    var fall=df.view.FightClipFor(FightLibrary.Find("fall_back"));
                    var down=Add(df,new FightSeg{clip=fall,start=when,entry=where,entryYaw=facingAttack+180,sourceStart=.25f,
                        pushFrom=0,push=direction*(.5f+.45f*strength)});
                    down.length=fall.duration-.25f+.5f;
                    var rise=df.view.FightClipFor(FightLibrary.Find("getup"));
                    Root(df,down,down.length,out var lying,out float lyingYaw);
                    var up=Add(df,new FightSeg{clip=rise,start=down.End,length=rise.duration,entry=lying,entryYaw=lyingYaw});
                    ReturnToStance(df,up,beat.attacker);return null;
                }
                // 轻受击：按挨打的部位选一条干净的受击动作，没有就退回同期录制的那条
                var crisp=FightLibrary.Find(limb.EndsWith("foot")?"ual_hit_stomach":move.height=="high"?"ual_hit_head":"ual_hit_chest");
                if(crisp!=null){
                    var flinch=df.view.FightClipFor(crisp);
                    var struck=Add(df,new FightSeg{clip=flinch,start=when,length=flinch.duration+.12f,entry=where,entryYaw=facing,
                        warpYaw=Mathf.DeltaAngle(facing,facingAttack+180),turnTo=.12f,pushFrom=0,push=direction*.28f*strength});
                    ReturnToStance(df,struck,beat.attacker);return struck;
                }
                var source=FightLibrary.Find(limb.EndsWith("foot")?"kick_r_recv":"punch_r_recv");
                var from=FightLibrary.Find(source.pairOf);
                var recv=df.view.FightClipFor(source);
                float begin=Mathf.Max(0,from.contact-.04f);
                var hit=Add(df,new FightSeg{clip=recv,start=when,length=recv.duration-begin,entry=where,entryYaw=facing,sourceStart=begin,
                    pushFrom=0,push=direction*(kind=="block"?.12f:.25f)*strength});
                ReturnToStance(df,hit,beat.attacker);return hit;
            }

            if(beat.ranged){
                // 远程技能：原地转向对手出手，飞行体离手后飞到对手所在的位置。
                seg.warpYaw=Mathf.DeltaAngle(ay+clip.YawLocal(hitSource),theta);
                Add(at,seg);ReturnToStance(at,seg,beat.defender);
                var origin=PointAt(at,seg,contact,move.limb);
                var ds0=SegAt(df,now+contact);
                var aimPoint=ds0==null?dp+Vector3.up*df.pelvisRest*1.3f:PointAt(df,ds0,now+contact-ds0.start,"chest");
                string form=string.IsNullOrEmpty(beat.form)?"orb":beat.form;
                bool fromSky=form=="strike"||form=="pillar";
                float speed=form=="wave"?15f:form=="spikes"?9f:form=="tornado"?6.5f:17f;
                float flight=fromSky?.42f:Mathf.Max(.08f,Vector3.Distance(origin,aimPoint)/speed);
                if(form=="spikes"||form=="tornado"||fromSky)aimPoint.y=df.ground+(fromSky?.9f:.5f);
                float arrive=now+contact+flight;
                var fly=aimPoint-origin;fly.y=0;var heading=fly.sqrMagnitude>1e-6f?fly.normalized:Quaternion.Euler(0,theta,0)*Vector3.forward;
                string result=wanted=="dodge"||wanted=="miss"?"ground":wanted;
                if(wanted=="dodge")React(arrive,"dodge",heading,theta,power,move.limb);else if(wanted!="miss")React(arrive,wanted,heading,theta,power,move.limb);
                var landing=result=="ground"?new Vector3(aimPoint.x,df.ground,aimPoint.z)+heading*3.2f:aimPoint;
                if(result=="ground" && !fromSky)arrive+=3.2f/speed;
                pending.Add(new FightImpact{frame=-1,time=arrive,power=power*1.15f,attacker=beat.attacker,defender=beat.defender,kind=result,limb=move.limb,
                    move=move.id,beat=beat.id,skill=string.IsNullOrEmpty(beat.skill)?"thunder":beat.skill,height=move.height,point=landing,direction=heading,
                    launch=now+contact,origin=origin,ground=df.ground,form=form,
                    stop=result=="ground"?1:Mathf.Clamp(Mathf.RoundToInt(project.fps*(.06f+.085f*(power-.6f))),1,project.fps/3)});
                return;
            }

            bool usePair=pairMove!=null && (wanted==move.result || beat.outcome=="auto");
            FightSeg reaction=null;
            if(usePair){
                // 同期录下的一对：守方从同一时刻起演，按原片在接触时刻相对攻击线的朝向转身。
                var other=df.view.FightClipFor(pairMove);
                Vector3 sa=clip.root[Index(clip,hitSource)]/clip.scale,sd=other.root[Index(other,hitSource)]/other.scale;
                var between=sd-sa;between.y=0;
                float sourceTheta=Mathf.Atan2(between.x,between.z)*Mathf.Rad2Deg;
                float alphaD=other.yaw[Index(other,hitSource)]-(sourceTheta+180);
                reaction=new FightSeg{clip=other,start=now,entry=dp,entryYaw=dy,holdTo=seg.holdTo,snapTo=seg.snapTo,slow=seg.slow,fast=seg.fast,
                    warpFrom=0,warpTo=Mathf.Max(.08f,Mathf.Min(contact,.3f))};
                reaction.length=reaction.Unmap(other.duration);
                reaction.warpYaw=Mathf.DeltaAngle(dy+other.YawLocal(hitSource),theta+180+alphaD);
            }
            // 守方在接触时刻的受击部位
            Vector3 targetRoot,targetPoint;
            if(reaction!=null){Root(df,reaction,contact,out targetRoot,out _);targetPoint=PointAt(df,reaction,contact,part);}
            else{
                RootAt(df,now+contact,out targetRoot,out _);
                var ds=SegAt(df,now+contact);targetPoint=ds==null?targetRoot+Vector3.up*df.pelvisRest*1.4f:PointAt(df,ds,now+contact-ds.start,part);
            }
            // 攻方转到发力点正对目标，再把根挪到发力点刚好碰到体表的位置。
            string reachLimb=at.view.StrikeLimb(move.limb,move.weapon);
            var reachLocal=clip.PointLocal(reachLimb,hitSource,at.pelvisRest)-clip.RootLocal(hitSource);
            float offset=Mathf.Atan2(reachLocal.x,reachLocal.z)*Mathf.Rad2Deg;
            var to=targetPoint-ap;to.y=0;
            float aim=to.sqrMagnitude>.0004f?Mathf.Atan2(to.x,to.z)*Mathf.Rad2Deg:theta;
            seg.warpYaw=Mathf.DeltaAngle(ay+offset,aim);
            Vector3 forward=Quaternion.Euler(0,aim,0)*Vector3.forward;
            float surface=(part=="head"?.10f:.15f)*size;
            for(int pass=0;pass<3;pass++){
                var reachNow=PointAt(at,seg,contact,reachLimb);
                var delta=targetPoint-forward*surface-reachNow;delta.y=0;
                seg.warp=Limit(seg.warp+delta,beat.chase);
                // 再近也不让两人的躯干叠在一起
                Root(at,seg,contact,out var rootThen,out _);
                var apart=rootThen-targetRoot;apart.y=0;float least=.52f*size;
                if(apart.magnitude<least)seg.warp+=(apart.sqrMagnitude>1e-6f?apart.normalized:-forward)*(least-apart.magnitude);
            }
            seg.warp.y=0;
            // 先在原地蓄势转身，出手前一瞬冲到位，不在蓄势时滑过去
            float reachGap=seg.warp.magnitude,dash=Mathf.Clamp(reachGap/13f,.09f,.28f);
            seg.warpTo=Mathf.Max(.06f,contact-.03f);seg.warpFrom=Mathf.Max(0,seg.warpTo-dash);seg.turnTo=Mathf.Max(.05f,Mathf.Min(.22f,seg.warpFrom>0?seg.warpFrom:seg.warpTo));
            Add(at,seg);ReturnToStance(at,seg,beat.defender);
            if(reachGap>.45f){
                Root(at,seg,seg.warpFrom,out var dashFrom,out _);Root(at,seg,seg.warpTo,out var dashTo,out _);
                dashes.Add(new FightDash{actor=beat.attacker,start=now+seg.warpFrom,end=now+seg.warpTo,from=dashFrom,to=dashTo,ground=at.ground});
            }
            // 判定：对位后发力点离目标够近才算碰到
            Vector3 point=PointAt(at,seg,contact,reachLimb);
            var gap=point-targetPoint;gap.y=0;
            bool reached=gap.magnitude<.45f*size;
            string kind=!reached?"miss":wanted;
            if(reaction!=null && (reached || wanted=="dodge")){
                if(kind=="hit"){reaction.pushFrom=contact;reaction.push=forward*(.16f+.2f*(power-1));}
                Add(df,reaction);ReturnToStance(df,reaction,beat.attacker);
            }else if(reached)reaction=React(now+contact,kind,forward,aim,move.hits.Count>1?power*.7f:power,move.limb);
            int firstStop=kind=="miss"||kind=="dodge"?0:Mathf.Clamp(Mathf.RoundToInt(project.fps*(.05f+.085f*(power-.6f))),1,project.fps/3);
            pending.Add(new FightImpact{frame=-1,time=now+contact,power=move.hits.Count>1?power*.7f:power,attacker=beat.attacker,defender=beat.defender,kind=kind,limb=move.limb,
                move=move.id,beat=beat.id,skill=beat.skill,height=move.height,point=reached?Vector3.Lerp(point,targetPoint,.5f):point,direction=forward,weapon=move.weapon,ground=df.ground,
                stop=move.hits.Count>1?Mathf.Min(firstStop,2):firstStop});
            // 连招：每一下之前，对手已经被上一下打退到这一下够得着的地方；最后一下最重
            if(move.hits.Count>1 && reached && kind=="hit"){
                var previous=reaction;
                for(int i=1;i<move.hits.Count;i++){
                    var h=move.hits[i];float u=seg.Unmap(Mathf.Clamp(h.t,0,clip.duration));
                    if(u<contact+.14f)continue;
                    bool last=i==move.hits.Count-1;
                    var fist=PointAt(at,seg,u,at.view.StrikeLimb(h.limb,false));
                    Root(at,seg,u,out var attackerThen,out _);
                    var line2=fist-attackerThen;line2.y=0;
                    var away=line2.sqrMagnitude>1e-4f?line2.normalized:forward;
                    var stand=new Vector3(fist.x,df.ground,fist.z)+away*(surface+.3f*size);
                    if(previous!=null){
                        // 上一段受击的滑步改成正好停在这一下的落点
                        float span=now+u-previous.start,from=Mathf.Max(0,previous.pushFrom);
                        var keep=previous.push;previous.push=Vector3.zero;
                        Root(df,previous,Mathf.Min(span,previous.length),out var would,out _);
                        var need=stand-would;need.y=0;
                        float settle=1-Mathf.Exp(-Mathf.Max(.05f,Mathf.Min(span,previous.length)-from)/.14f);
                        previous.push=need/Mathf.Max(.3f,settle);previous.pushFrom=from;
                        if(keep.sqrMagnitude<0)previous.push=keep;
                        ReturnToStance(df,previous,beat.attacker);
                    }
                    float strength=last?power:power*.7f;
                    previous=React(now+u,"hit",away,Mathf.Atan2(away.x,away.z)*Mathf.Rad2Deg,strength,h.limb);
                    pending.Add(new FightImpact{frame=-1,time=now+u,power=strength,attacker=beat.attacker,defender=beat.defender,kind="hit",limb=h.limb,
                        move=move.id,beat=beat.id+"#"+i,skill=last?beat.skill:"",height=h.limb.EndsWith("foot")?"mid":move.height,point=fist+away*(surface*.5f),direction=away,ground=df.ground,
                        stop=last?Mathf.Clamp(Mathf.RoundToInt(project.fps*(.05f+.085f*(power-.6f))),1,project.fps/3):1});
                }
            }
        }
        static int Index(FightClip clip,float seconds)=>Mathf.Clamp(Mathf.RoundToInt(seconds/FightClip.Step),0,clip.count-1);
        static Vector3 Limit(Vector3 move,bool chase)=>chase?Vector3.ClampMagnitude(move,6):Vector3.ClampMagnitude(move,.35f);
    }

    FightSolve fight;
    bool fightDirty=true;
    readonly FightPose fightScratch=new FightPose();
    internal void InvalidateFight()=>fightDirty=true;
    FightSolve Fight(DirectorProject project)
    {
        if(project.fight==null || project.fight.Count==0){fight=null;return null;}
        if(fight==null || fightDirty || fight.project!=project){
            fightDirty=false;
            try{fight=new FightSolve(this,project);}
            catch(Exception e){Debug.LogWarning("对战排演失败　"+e);fight=null;}
        }
        return fight;
    }
    // 对战中的演员由招式决定根的位置、朝向和全身姿势；首拍参战前或处于待机架势段且排有走位位移时交由 Motion Matching 步态驱动。
    bool FightRoot(DirectorProject project,CastActor actor,ActorView view,int frame,ref Vector3 position,ref float yaw)
    {
        view.fightPose=null;
        view.fightInLoopStance=false;
        view.fightPoseWeight=0f;
        var solve=Fight(project);
        if(solve==null || !solve.tracks.TryGetValue(actor.id,out var track) || track.view!=view)return false;
        int at=Mathf.Clamp(frame,0,solve.time.Length-2);
        float seconds=Mathf.Lerp(solve.time[at],solve.time[at+1],Mathf.Clamp01(fightSubframe));
        bool inLoop=solve.IsLoopStance(track,seconds);
        if(actor.path!=null && actor.path.Count>1 && frame<track.firstActionFrame)return false;
        var pose=view.fightBuffer??(view.fightBuffer=new FightPose());
        if(!solve.Displayed(track,seconds,pose))return false;
        // 顿帧期间受击的一方原地抖动
        foreach(var hit in solve.impacts){
            if(hit.frame<0 || hit.stop<=0 || frame<hit.frame || frame>=hit.frame+hit.stop || hit.defender!=actor.id || hit.kind=="miss" || hit.kind=="dodge" || hit.kind=="ground")continue;
            pose.pelvis+=hit.direction*(((frame-hit.frame)&1)==0?.014f:-.01f)*Mathf.Min(1.6f,hit.power);
        }
        view.fightPose=pose;view.fightInLoopStance=inLoop;view.fightPoseWeight=solve.PostFightBlendWeight(track,seconds);position=pose.root;yaw=pose.yaw;
        return true;
    }
    internal IReadOnlyList<FightImpact> FightImpacts(DirectorProject project)=>Fight(project)?.impacts;
    internal IReadOnlyList<FightDash> FightDashes(DirectorProject project)=>Fight(project)?.dashes;
    // 击打、风声和技能的声音，时刻取自排演结果，回放和导出都会混进去。
    internal List<DialogueCue> FightSounds(DirectorProject project)
    {
        var solve=Fight(project);if(solve==null)return null;
        if(solve.sounds!=null)return solve.sounds;
        var list=solve.sounds=new List<DialogueCue>();
        string folder=System.IO.Path.Combine(FightLibrary.Folder,"Sfx");int fps=Mathf.Max(1,project.fps);
        void Play(string name,int frame,float seconds){
            string file=System.IO.Path.Combine(folder,name+".wav");
            if(frame<0 || !System.IO.File.Exists(file))return;
            list.Add(new DialogueCue{id="fight-"+list.Count,audio=file,start=frame,length=Mathf.CeilToInt(seconds*fps)+1});
        }
        int FrameAt(float seconds){for(int f=0;f<solve.time.Length;f++)if(solve.time[f]>=seconds)return f;return -1;}
        foreach(var hit in solve.impacts){
            if(hit.frame<0)continue;
            bool landed=hit.kind=="hit"||hit.kind=="block"||hit.kind=="clash"||hit.kind=="ground";
            if(hit.launch>=0){
                Play("cast",FrameAt(hit.launch-.6f),.7f);
                Play(string.IsNullOrEmpty(hit.skill)?"thunder":hit.skill,hit.frame,1.1f);
            }else{
                Play("whoosh",Mathf.Max(0,hit.frame-3),.22f);
                if(landed && !string.IsNullOrEmpty(hit.skill))Play(hit.skill,hit.frame,1f);
            }
            if(landed && hit.kind!="ground")Play(hit.power>=1.25f?"hit_heavy":"hit_light",hit.frame,.5f);
            if(landed && hit.kind=="hit" && hit.power>=1.5f)Play("fall",hit.frame+Mathf.RoundToInt(fps*.55f),.45f);
        }
        return list;
    }
    // 导出时一帧里取多个时刻叠成运动模糊，0 是这一帧的开头
    internal float fightSubframe;

    // 身体的表演层：按发力阶段动态收放手部张力，受击那一下躯干和头被打得弹出去再回稳。
    void FightActingBody(DirectorProject project,CastActor actor,ActorView view,int frame)
    {
        var solve=fight;if(solve==null)return;
        int at=Mathf.Clamp(frame,0,solve.time.Length-2);
        float now=Mathf.Lerp(solve.time[at],solve.time[at+1],Mathf.Clamp01(fightSubframe));
        float tension=solve.tracks.TryGetValue(actor.id,out var track)?solve.HandTension(track,now):0.18f;
        view.FightFists(tension);
        Vector3 bend=Vector3.zero,snap=Vector3.zero;
        foreach(var hit in solve.impacts){
            if(hit.frame<0 || hit.defender!=actor.id || (hit.kind!="hit" && hit.kind!="block" && hit.kind!="clash"))continue;
            float t=now-hit.time;if(t<0 || t>.9f)continue;
            float power=Mathf.Min(1.8f,hit.power)*(hit.kind=="block"?.45f:1);
            var axis=Vector3.Cross(Vector3.up,hit.direction);
            // 命中瞬间直接到最大，再带一次回弹衰减
            float body=Mathf.Exp(-t/.17f)*Mathf.Cos(t*11f),head=Mathf.Exp(-Mathf.Max(0,t-.03f)/.2f)*Mathf.Cos(Mathf.Max(0,t-.03f)*9f);
            bool high=hit.height=="high";
            bend+=axis*((high?9f:-11f)*power*body);
            snap+=axis*((high?24f:9f)*power*head)+Vector3.up*((actor.id.GetHashCode()&1)==0?7f:-7f)*power*head*(high?1:0);
        }
        if(bend.sqrMagnitude<.01f && snap.sqrMagnitude<.01f)return;
        var rig=view.poseRig;
        void Turn(string bone,Vector3 degrees){
            var t=rig.Bone(bone);if(t==null || degrees.sqrMagnitude<1e-4f)return;
            t.rotation=Quaternion.AngleAxis(degrees.magnitude,degrees.normalized)*t.rotation;
        }
        Turn("Spine",bend*.45f);Turn("Chest",bend*.55f);Turn("Neck",snap*.4f);Turn("Head",snap*.6f);
    }

    // 脸和视线：盯着对手，出手时张口发力，挨打时闭眼咧嘴。
    void FightActingFace(DirectorProject project,CastActor actor,ActorView view,int frame)
    {
        var solve=fight;
        if(solve==null || view.fightPose==null || !solve.tracks.TryGetValue(actor.id,out var mine))return;
        int at=Mathf.Clamp(frame,0,solve.time.Length-2);float now=Mathf.Lerp(solve.time[at],solve.time[at+1],Mathf.Clamp01(fightSubframe));
        float mouth=0,blink=0;
        foreach(var hit in solve.impacts){
            float t=now-(hit.launch>=0?hit.launch:hit.time);
            if(hit.attacker==actor.id)mouth=Mathf.Max(mouth,.75f*Mathf.Clamp01(1-Mathf.Abs(t+.02f)/.22f));
            if(hit.defender==actor.id && hit.frame>=0 && (hit.kind=="hit"||hit.kind=="clash")){
                float since=now-hit.time;
                if(since>=0 && since<.5f){blink=Mathf.Max(blink,Mathf.Clamp01(1-since/.4f));mouth=Mathf.Max(mouth,.55f*Mathf.Clamp01(1-since/.5f));}
            }
        }
        // 平时每三四秒眨一次眼
        float cycle=Mathf.Repeat(now+(actor.id.GetHashCode()&255)*.02f,3.4f);
        if(cycle<.12f)blink=Mathf.Max(blink,1-Mathf.Abs(cycle-.06f)/.06f);
        view.Face(0,.8f,blink,mouth);
        bool upright=view.fightPose.pelvis.y-mine.ground>mine.pelvisRest*.72f;
        if(!upright)return;
        string other=null;float nearest=float.MaxValue;
        foreach(var pair in solve.tracks){
            if(pair.Key==actor.id)continue;
            float d=(pair.Value.view.root.transform.position-view.root.transform.position).sqrMagnitude;
            if(d<nearest){nearest=d;other=pair.Key;}
        }
        if(other!=null && gazeTargets.TryGetValue(other,out var aim))view.Gaze(aim,false,0,0);
    }
    // 某位演员的手、脚或刀尖在某个对战秒的位置，供刀光和飞行体取样。
    internal bool FightPoint(DirectorProject project,string actor,string limb,float seconds,out Vector3 point)
    {
        point=Vector3.zero;var solve=Fight(project);
        return solve!=null && solve.Point(actor,limb,seconds,out point);
    }
    internal float FightSeconds(DirectorProject project,int frame)
    {
        var solve=Fight(project);
        return solve==null?frame/(float)project.fps:solve.time[Mathf.Clamp(frame,0,solve.time.Length-1)];
    }
    sealed partial class ActorView
    {
        internal FightPose fightBuffer;
        internal bool fightInLoopStance;
        internal float fightPoseWeight=1f;
        internal void FightFists(float unarmedTension)
        {
            foreach(var pair in grips)
            {
                bool isLeft=pair.Key=="Left";
                bool holdsWeapon=Gear?.Weapon(isLeft)!=null;
                pair.Value.Apply("Hold",holdsWeapon?0.90f:Mathf.Clamp01(unarmedTension));
            }
        }
    }
}
