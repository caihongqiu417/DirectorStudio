using System;
using System.Collections.Generic;
using System.Linq;
using UnityEngine;

[Serializable]
public sealed class SecondaryChain
{
    public string id="",root="",tip="",collision="无";
    public bool enabled=true;
    public float weight=1,frequency=2.2f,damping=.58f,inertia=.8f,colliderRadius=.09f;
    // 旧版每链风：保留做兼容（界面不再暴露），实际风力 = 全局风 × 受风程度 + 这份旧值。
    public Vector3 wind;
    // 受风程度 0–1：全局风对这条骨链的作用比例。
    public float windSensitivity=1f;
}

/* 每个演员从第一帧开始按固定时间步求解，缓存相对源动画的局部旋转。所有操作都在当前演员的骨架上完成。 */
internal sealed class ActorSecondaryMotion
{
    internal readonly Dictionary<string,string> suggestions=new Dictionary<string,string>();
    internal readonly Dictionary<string,Transform> bones=new Dictionary<string,Transform>();
    internal readonly Dictionary<string,string> problems=new Dictionary<string,string>();
    readonly ActorPoseRig rig;
    readonly List<Chain> chains=new List<Chain>();
    DirectorProject document;
    CastActor owner;
    bool built,applied;
    int bakedUntil=-1;
    // 躯干核心骨：物理骨链不允许包含它们，否则摆动会把整个人带歪。
    static readonly string[] CoreBones={"Pelvis","Spine","Chest","Neck","Head"};
    sealed class Chain
    {
        internal SecondaryChain settings;
        internal Transform[] joints;
        internal Transform collision;
        internal Vector3[] source,tail,velocity;
        internal Quaternion[] saved;
        internal readonly List<Quaternion[]> frames=new List<Quaternion[]>();
        internal Vector3 previousRoot;
        internal float gustPhase;
    }
    internal ActorSecondaryMotion(GameObject model,ActorPoseRig poseRig)
    {
        rig=poseRig;
        var skinBones=new HashSet<Transform>();
        foreach(var mesh in model.GetComponentsInChildren<SkinnedMeshRenderer>(true))
            foreach(var bone in mesh.bones)if(bone!=null)skinBones.Add(bone);
        foreach(var b in skinBones)bones[ImportedActorRig.PathOf(model.transform,b)]=b;
        var paths=bones.ToDictionary(x=>x.Value,x=>x.Key);
        foreach(var pair in bones){
            var first=pair.Value;if(!AccessoryName(first.name))continue;
            if(first.parent!=null && skinBones.Contains(first.parent) && AccessoryName(first.parent.name))continue;
            foreach(var leaf in first.GetComponentsInChildren<Transform>(true)){
                if(leaf==first || !skinBones.Contains(leaf) || !AccessoryName(leaf.name))continue;
                bool hasChild=false;foreach(Transform child in leaf)if(skinBones.Contains(child)&&AccessoryName(child.name))hasChild=true;
                if(!hasChild && !suggestions.ContainsKey(pair.Key))suggestions[pair.Key]=paths[leaf];
            }
        }
    }
    static bool AccessoryName(string name){
        string s=name.ToLowerInvariant();return s.Contains("hair")||s.Contains("skirt")||s.Contains("cape")||s.Contains("ribbon")||s.Contains("ponytail")||s.Contains("tail")||s.Contains("sash")||s.Contains("tassel");
    }
    internal string[] Tips(string root){
        if(!bones.TryGetValue(root??"",out var top))return Array.Empty<string>();
        return bones.Where(x=>x.Value!=top && x.Value.IsChildOf(top)).Select(x=>x.Key).OrderBy(x=>x,StringComparer.Ordinal).ToArray();
    }
    internal void Invalidate(){Restore();built=false;document=null;owner=null;chains.Clear();problems.Clear();bakedUntil=-1;}
    internal void Restore(){
        if(!applied)return;
        foreach(var chain in chains)for(int i=0;i<chain.joints.Length-1;i++)chain.joints[i].localRotation=chain.saved[i];
        applied=false;
    }
    void Build(DirectorProject p,CastActor actor)
    {
        Invalidate();document=p;owner=actor;built=true;var occupied=new HashSet<Transform>();
        if(actor.secondary==null)return;
        foreach(var item in actor.secondary){
            if(!item.enabled)continue;
            if(!bones.TryGetValue(item.root??"",out var top)||!bones.TryGetValue(item.tip??"",out var tip)||top==tip||!tip.IsChildOf(top)){
                problems[item.id]="源素材缺少这条首尾骨链";continue;
            }
            var path=new List<Transform>();for(var t=tip;t!=top;t=t.parent)path.Add(t);path.Add(top);path.Reverse();
            // 骨链不能包含躯干核心骨（骨盆/脊柱/胸/颈/头）：物理摆动只该动头发衣摆，
            // 一旦链里带上了这些，摆动会把整个人带歪（前倾/歪身）。
            bool touchesCore=false;
            foreach(var joint in path){
                foreach(var core in CoreBones){var bone=rig.Bone(core);if(bone!=null && bone==joint){touchesCore=true;break;}}
                if(touchesCore)break;
            }
            if(touchesCore){problems[item.id]="骨链包含了躯干核心骨骼，已跳过以免把身体带歪";continue;}
            bool overlaps=false;for(int i=0;i<path.Count-1;i++)if(occupied.Contains(path[i]))overlaps=true;
            if(overlaps){problems[item.id]="有另一条启用的链已经驱动同一关节";continue;}
            for(int i=0;i<path.Count-1;i++)occupied.Add(path[i]);
            var c=new Chain{settings=item,joints=path.ToArray(),collision=item.collision=="Head"?rig.Bone("Head"):item.collision=="Chest"?rig.Bone("Chest"):null,
                source=new Vector3[path.Count],tail=new Vector3[path.Count],velocity=new Vector3[path.Count],saved=new Quaternion[path.Count-1],gustPhase=chains.Count*1.37f};
            if(item.collision!="无" && c.collision==null)problems[item.id]="碰撞球所选身体骨骼没有映射，当前仅解算骨链";
            chains.Add(c);
        }
    }
    // sampleBody 只采样走位、源动作、导演姿势。约束模拟不会重复叠加上一次拖动的结果。
    internal void Ensure(DirectorProject p,CastActor actor,int frame,Action<int> sampleBody)
    {
        if(!built || document!=p || owner!=actor)Build(p,actor);
        if(chains.Count==0)return;
        // 全局风来自「环境交互」；每条链按受风程度取用，旧版每链风继续叠加以兼容已有工程。
        var env=p.environment;
        Vector3 globalWind=env==null?Vector3.zero:env.windDirection.normalized*env.windStrength;
        float gust=env==null?0f:Mathf.Clamp01(env.windGust);
        while(bakedUntil<frame){
            int current=++bakedUntil;
            sampleBody(current);
            foreach(var c in chains)Step(c,current,Mathf.Max(1,p.fps),globalWind,gust);
        }
    }
    static void Step(Chain c,int frame,int fps,Vector3 globalWind,float gust)
    {
        int n=c.joints.Length;
        // 风力 = 全局风 × 受风程度 + 旧版每链风；阵风按时间缓慢起伏（每条链相位不同，不会齐刷刷）。
        Vector3 wind=globalWind*Mathf.Clamp01(c.settings.windSensitivity)+c.settings.wind;
        if(gust>0f){float t=frame/(float)fps;wind*=1f+gust*(Mathf.PerlinNoise(t*.6f+c.gustPhase,.3f)*2f-1f);}
        for(int i=0;i<n;i++)c.source[i]=c.joints[i].position;
        if(frame==0)Array.Copy(c.source,c.tail,n);
        Vector3 rootMove=frame==0?Vector3.zero:c.source[0]-c.previousRoot;c.previousRoot=c.source[0];
        c.tail[0]=c.source[0];
        for(int i=1;i<n;i++)c.tail[i]+=rootMove*(1-Mathf.Clamp01(c.settings.inertia));
        // 频率以 Hz 保存，风为世界空间加速度（米/秒²）。细分进程保证低帧率工程仍有稳定积分步长。
        float omega=2*Mathf.PI*Mathf.Clamp(c.settings.frequency,.25f,9);
        int steps=Mathf.Max(1,Mathf.CeilToInt(120f/fps));float dt=1f/(fps*steps);
        for(int k=0;k<steps;k++)for(int i=1;i<n;i++){
            Vector3 axis=c.source[i]-c.source[i-1];float length=axis.magnitude;
            if(length<.00001f){c.tail[i]=c.tail[i-1];continue;}
            if(i>1)axis=Quaternion.FromToRotation(c.source[i-1]-c.source[i-2],c.tail[i-1]-c.tail[i-2])*axis;
            Vector3 anchor=c.tail[i-1],goal=anchor+axis;
            Vector3 v=c.velocity[i]+((goal-c.tail[i])*omega*omega+wind)*dt;
            v*=Mathf.Exp(-2*Mathf.Clamp(c.settings.damping,.05f,2f)*omega*dt);
            Vector3 next=c.tail[i]+v*dt,dir=(next-anchor).normalized;if(dir.sqrMagnitude<.1f)dir=axis/length;
            if(c.collision!=null && c.settings.colliderRadius>0)dir=OutsideSphere(anchor,length,dir,c.collision.position,c.settings.colliderRadius);
            next=anchor+dir*length;c.velocity[i]=(next-c.tail[i])/dt;c.tail[i]=next;
        }
        var rotation=new Quaternion[n-1];
        for(int i=0;i<n-1;i++)c.saved[i]=c.joints[i].localRotation;
        for(int i=0;i<n-1;i++){
            var bone=c.joints[i];Vector3 original=c.joints[i+1].position-bone.position,simulated=c.tail[i+1]-c.tail[i];
            if(original.sqrMagnitude>1e-10f && simulated.sqrMagnitude>1e-10f)bone.rotation=Quaternion.FromToRotation(original,simulated)*bone.rotation;
            rotation[i]=Quaternion.Inverse(c.saved[i])*bone.localRotation;
        }
        for(int i=0;i<n-1;i++)c.joints[i].localRotation=c.saved[i];
        c.frames.Add(rotation);
    }
    // 在“骨长球”与身体碰撞球相交时，把方向投影到两球交线；原始骨长保持不变。
    static Vector3 OutsideSphere(Vector3 anchor,float length,Vector3 direction,Vector3 center,float radius)
    {
        Vector3 toward=center-anchor;float d=toward.magnitude;
        if(d<.00001f || (anchor+direction*length-center).sqrMagnitude>=radius*radius)return direction;
        toward/=d;float cosine=Mathf.Clamp((d*d+length*length-radius*radius)/(2*d*length),-1,1);
        var tangent=Vector3.ProjectOnPlane(direction,toward);
        if(tangent.sqrMagnitude<1e-8f)tangent=Vector3.Cross(toward,Mathf.Abs(toward.y)<.86f?Vector3.up:Vector3.right);
        return toward*cosine+tangent.normalized*Mathf.Sqrt(Mathf.Max(0,1-cosine*cosine));
    }
    internal void Apply(int frame)
    {
        foreach(var c in chains){
            if(frame<0 || frame>=c.frames.Count)continue;
            var rotation=c.frames[frame];
            for(int i=0;i<rotation.Length;i++){
                c.saved[i]=c.joints[i].localRotation;
                c.joints[i].localRotation=c.saved[i]*Quaternion.SlerpUnclamped(Quaternion.identity,rotation[i],Mathf.Clamp01(c.settings.weight));
            }
        }
        applied=chains.Count>0;
    }
}

