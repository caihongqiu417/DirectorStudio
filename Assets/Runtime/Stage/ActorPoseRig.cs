using System;
using System.Collections.Generic;
using UnityEngine;

[Serializable]
public class PoseWeightPoint
{
    public float time,weight;
    public bool linear;
    public PoseWeightPoint(float time,float weight){this.time=time;this.weight=weight;}
}

[Serializable]
public class JointOffset
{
    public string joint="Spine";
    public Vector3 degrees;
    public int delayFrames;
    public List<PoseWeightPoint> curve;
}

[Serializable]
public class ActorPoseKey
{
    public string id="",name="姿势";
    public int start,fadeIn=4,hold=12,fadeOut=5;
    public float weight=1,pace=1f;
    // 位移映射（Time Posing）：把编辑帧的姿势差值拟合成平滑的三次 B 样条衰减曲线，
    // 叠加回原动捕（差值是叠加不是覆盖，保留原动捕高频细节），改动自然衰减到前后帧、不跳变。
    // 参考：Witkin & Popović 1995；Bruderlin & Williams 1995；Lee & Shin 1999。
    public bool displacement;
    public int displacementWidth=12;
    public Vector3 pelvisOffset;
    public List<JointOffset> joints=new List<JointOffset>();
    float PaceScale => Mathf.Clamp(pace<=0f?1f:pace,.25f,3f);
    public int EnvelopeFrames => Mathf.Max(1,Mathf.RoundToInt((Mathf.Max(0,fadeIn)+Mathf.Max(1,hold)+Mathf.Max(0,fadeOut))/PaceScale));
    // 均匀三次 B 样条核（C2 连续、紧支撑、积分为 1）。t 以结间距为单位。
    public static float CubicBSpline(float t)
    {
        float a=Mathf.Abs(t);
        if(a<1f)return 2f/3f-a*a+a*a*a*.5f;
        if(a<2f){float b=2f-a;return b*b*b/6f;}
        return 0f;
    }
    // 位移映射权重：中心在编辑帧，按 B 样条核平滑衰减到前后帧。波及 0 帧 = 只影响这一帧。
    public float DisplacementWeight(int frame)
    {
        float wt=Mathf.Clamp01(weight<=0f?1f:weight);
        int w=displacementWidth;
        if(w<=0)return frame==start?wt:0f;
        float half=Mathf.Max(1f,w*.5f);
        // 三次 B 样条核峰值只有 2/3；乘 1.5 归一化到 1，让编辑帧本身拿满 100% 的改动，再向两侧平滑衰减。
        return wt*CubicBSpline((frame-start)/half)*1.5f;
    }
    // 这一帧是否落在该键的影响范围内（位移映射是中心对称，梯形包络是从 start 起）。
    public bool Covers(int frame)=>displacement
        ?(displacementWidth<=0?frame==start:Mathf.Abs(frame-start)<=displacementWidth)
        :(frame>=start && frame<start+Length);
    public int LastJointDelay {
        get {
            int delay=0;
            if(joints!=null)foreach(var j in joints)delay=Mathf.Max(delay,j.delayFrames);
            return delay;
        }
    }
    public int Length => displacement?displacementWidth*2+LastJointDelay:EnvelopeFrames+LastJointDelay;
    public float WeightAt(int frame)
    {
        if(displacement)return DisplacementWeight(frame);
        float s=PaceScale;
        return Envelope(frame-start,Mathf.RoundToInt(fadeIn/s),Mathf.Max(1,Mathf.RoundToInt(hold/s)),Mathf.RoundToInt(fadeOut/s),weight);
    }
    public float JointWeight(JointOffset joint,int frame)
    {
        if(displacement)return DisplacementWeight(frame-Mathf.Max(0,joint.delayFrames));
        int local=frame-start-Mathf.Max(0,joint.delayFrames);
        if(local<0 || local>=EnvelopeFrames)return 0;
        float s=PaceScale;
        int fi=Mathf.RoundToInt(fadeIn/s),ho=Mathf.Max(1,Mathf.RoundToInt(hold/s)),fo=Mathf.RoundToInt(fadeOut/s);
        if(joint.curve==null || joint.curve.Count==0)return Envelope(local,fi,ho,fo,weight);
        float t=local/(float)Mathf.Max(1,EnvelopeFrames-1);
        var previous=joint.curve[0];
        foreach(var p in joint.curve){
            if(t<=p.time){
                float u=Mathf.InverseLerp(previous.time,p.time,t);
                if(!p.linear)u=Mathf.SmoothStep(0,1,u);
                return Mathf.Clamp01(weight)*Mathf.Lerp(previous.weight,p.weight,u);
            }
            previous=p;
        }
        return Mathf.Clamp01(weight)*previous.weight;
    }
    public List<PoseWeightPoint> CopyEnvelope()
    {
        var points=new List<PoseWeightPoint>();
        void Add(int frame){
            float time=frame/(float)Mathf.Max(1,EnvelopeFrames-1);
            if(points.Count==0 || points[points.Count-1].time!=time)
                points.Add(new PoseWeightPoint(time,Envelope(frame,fadeIn,hold,fadeOut,1)));
        }
        Add(0);Add(fadeIn);Add(fadeIn+hold-1);Add(EnvelopeFrames-1);
        return points;
    }
    public static float Envelope(int t,int fadeIn,int hold,int fadeOut,float weight)
    {
        int into=Mathf.Max(0,fadeIn),stay=Mathf.Max(1,hold);
        if(t<0 || t>=into+stay+Mathf.Max(0,fadeOut))return 0;
        float a=1;
        if(t<into)a=Mathf.SmoothStep(0,1,t/(float)into);
        if(t>=into+stay)a=1-Mathf.SmoothStep(0,1,(t-into-stay+1f)/Mathf.Max(1,fadeOut));
        return Mathf.Clamp01(weight)*a;
    }
}

/* 给演员已有的骨架播放叠加局部姿势。仅列出模型真有的骨骼，绑定轴以角色解剖朝向校准。 */
public sealed partial class ActorPoseRig
{
    sealed class Joint
    {
        public Transform bone;
        public Quaternion axis,bindRotation,baseRotation;
    }
    readonly Transform actorRoot;
    readonly Dictionary<string,Joint> joints=new Dictionary<string,Joint>();
    public readonly string[] names;
    public readonly Dictionary<string,ContactArm> arms=new Dictionary<string,ContactArm>();
    bool sampled,movedPelvis;
    Vector3 basePelvisPos;
    public ActorPoseRig(Transform actor,Transform[] source):this(actor,source,null){}
    internal ActorPoseRig(Transform actor,Transform[] source,ImportedActorRig imported)
    {
        actorRoot=actor;
        var available=new Dictionary<string,Transform>(StringComparer.OrdinalIgnoreCase);
        foreach(var b in source)if(!available.ContainsKey(b.name))available.Add(b.name,b);
        void Map(string id,params string[] aliases){
            if(imported!=null){
                var mapped=imported.Resolve(id,aliases);
                if(mapped!=null)joints[id]=new Joint{bone=mapped,axis=Quaternion.Inverse(mapped.rotation)*actor.rotation,bindRotation=mapped.localRotation};
                return;
            }
            foreach(string alias in aliases)if(available.TryGetValue(alias,out var bone)){
                joints[id]=new Joint{bone=bone,axis=Quaternion.Inverse(bone.rotation)*actor.rotation,bindRotation=bone.localRotation};return;
            }
        }
        Map("Pelvis","J_Bip_C_Hips","hips","root");
        Map("Spine","J_Bip_C_Spine","spine","spine03");
        Map("Chest","J_Bip_C_Chest","chest","spine01");
        Map("Neck","J_Bip_C_Neck","neck","neck01");Map("Head","J_Bip_C_Head","head");
        foreach(var s in new[]{"Left","Right"}){
            string k=s=="Left"?"L":"R",v="J_Bip_"+k+"_";
            Map(s+"Shoulder",v+"Shoulder","clavicle."+k,"shoulder."+k);
            Map(s+"UpperArm",v+"UpperArm","upperarm."+k,"upperarm01."+k);
            Map(s+"Forearm",v+"LowerArm","lowerarm."+k,"lowerarm01."+k);
            Map(s+"Hand",v+"Hand","wrist."+k);
            Map(s+"Thigh",v+"UpperLeg","upperleg."+k,"upperleg01."+k);
            Map(s+"Foot",v+"Foot","foot."+k,"foot01."+k);
            Map(s+"Shin",v+"LowerLeg","lowerleg."+k,"lowerleg01."+k);
            if(joints.TryGetValue(s+"UpperArm",out var upper) && joints.TryGetValue(s+"Forearm",out var lower) && joints.TryGetValue(s+"Hand",out var hand) &&
                lower.bone!=upper.bone && hand.bone!=lower.bone && lower.bone.IsChildOf(upper.bone) && hand.bone.IsChildOf(lower.bone)){
                // 人工可以把手腕改绑到别处，掌面仅使用当前手腕下的指根。
                Transform Proximal(string digit){
                    var bone=imported?.VrmBone(s+digit+"Proximal");
                    return bone!=null && bone.IsChildOf(hand.bone)?bone:null;
                }
                Transform finger=Proximal("Middle"),index=Proximal("Index"),little=Proximal("Little");
                foreach(var b in hand.bone.GetComponentsInChildren<Transform>(true)){
                    var label=b.name.ToLowerInvariant();
                    if(finger==null && (label.Contains("middle1") || label.Contains("middleproximal") || label.StartsWith("finger3-1") || label.EndsWith("middle01")))finger=b;
                    if(index==null && (label.Contains("index1") || label.Contains("indexproximal") || label.StartsWith("finger2-1")))index=b;
                    if(little==null && (label.Contains("little1") || label.Contains("littleproximal") || label.StartsWith("finger5-1")))little=b;
                }
                var inward=(actor.position-hand.bone.position);inward=Vector3.Project(inward,actor.right).normalized-actor.up*.55f;
                arms[s]=new ContactArm(upper.bone,lower.bone,hand.bone,finger,index,little,inward);
            }
        }
        names=new List<string>(joints.Keys).ToArray();
    }
    public void Restore(){
        if(sampled){
            foreach(var j in joints.Values)j.bone.localRotation=j.baseRotation;
            if(movedPelvis && joints.TryGetValue("Pelvis",out var p)){p.bone.localPosition=basePelvisPos;movedPelvis=false;}
        }
    }
    public const float SmoothFalloffFrames = 12f;

    public struct SmoothKnot
    {
        public float frame;
        public Vector3 value;
        public bool zeroAnchor;
    }

    public static Vector3 EvaluateSmoothChannel(List<(int frame, Vector3 value)> keys, float frame, float falloff = SmoothFalloffFrames)
    {
        if (keys == null || keys.Count == 0) return Vector3.zero;
        keys.Sort((a, b) => a.frame.CompareTo(b.frame));

        // 合并同帧键值（保留最后写入）
        var compact = new List<(int frame, Vector3 value)>(keys.Count);
        for (int i = 0; i < keys.Count; i++)
        {
            if (compact.Count > 0 && compact[compact.Count - 1].frame == keys[i].frame)
                compact[compact.Count - 1] = keys[i];
            else
                compact.Add(keys[i]);
        }

        // 自动前后补零锚点；相邻编辑帧跨度过大时自动回落至原动捕，不拖垮无关片段
        var knots = new List<SmoothKnot>(compact.Count * 2 + 2);
        knots.Add(new SmoothKnot { frame = compact[0].frame - falloff, value = Vector3.zero, zeroAnchor = true });
        for (int i = 0; i < compact.Count; i++)
        {
            if (i > 0)
            {
                float gap = compact[i].frame - compact[i - 1].frame;
                if (gap > falloff * 2.5f)
                {
                    knots.Add(new SmoothKnot { frame = compact[i - 1].frame + falloff, value = Vector3.zero, zeroAnchor = true });
                    knots.Add(new SmoothKnot { frame = compact[i].frame - falloff, value = Vector3.zero, zeroAnchor = true });
                }
            }
            knots.Add(new SmoothKnot { frame = compact[i].frame, value = compact[i].value, zeroAnchor = false });
        }
        knots.Add(new SmoothKnot { frame = compact[compact.Count - 1].frame + falloff, value = Vector3.zero, zeroAnchor = true });

        int n = knots.Count;
        if (frame <= knots[0].frame || frame >= knots[n - 1].frame) return Vector3.zero;

        int seg = 0;
        for (int i = 0; i < n - 1; i++)
        {
            if (frame >= knots[i].frame && frame <= knots[i + 1].frame) { seg = i; break; }
        }

        float t0 = knots[seg].frame, t1 = knots[seg + 1].frame;
        float h = Mathf.Max(1e-4f, t1 - t0);
        float u = Mathf.Clamp01((frame - t0) / h);
        float u2 = u * u, u3 = u2 * u;
        float h00 = 2f * u3 - 3f * u2 + 1f;
        float h10 = u3 - 2f * u2 + u;
        float h01 = -2f * u3 + 3f * u2;
        float h11 = u3 - u2;

        float Tangent(int idx, int axis)
        {
            if (idx <= 0 || idx >= n - 1 || knots[idx].zeroAnchor) return 0f;
            float hL = Mathf.Max(1e-4f, knots[idx].frame - knots[idx - 1].frame);
            float hR = Mathf.Max(1e-4f, knots[idx + 1].frame - knots[idx].frame);
            float dL = (knots[idx].value[axis] - knots[idx - 1].value[axis]) / hL;
            float dR = (knots[idx + 1].value[axis] - knots[idx].value[axis]) / hR;
            if (dL * dR <= 0f) return 0f; // Fritsch-Carlson 保形单调条件：极值点切线归零，严防过冲反折
            float w1 = 2f * hR + hL;
            float w2 = hR + 2f * hL;
            return (w1 + w2) / (w1 / dL + w2 / dR);
        }

        Vector3 result = Vector3.zero;
        for (int axis = 0; axis < 3; axis++)
        {
            float y0 = knots[seg].value[axis];
            float y1 = knots[seg + 1].value[axis];
            float m0 = Tangent(seg, axis);
            float m1 = Tangent(seg + 1, axis);
            result[axis] = h00 * y0 + h10 * h * m0 + h01 * y1 + h11 * h * m1;
        }
        return result;
    }

    public void Apply(List<ActorPoseKey> poses,int frame)
    {
        // 每次先保存本帧动作的实际局部旋转与质心位置。下一次跳帧从动作开始，不从叠加完的结果开始。
        foreach(var j in joints.Values)j.baseRotation=j.bone.localRotation;
        if(joints.TryGetValue("Pelvis",out var pelvis)){basePelvisPos=pelvis.bone.localPosition;movedPelvis=true;}
        sampled=true;
        if(poses==null || poses.Count==0)return;

        // 若存在显式手工曲线/延迟帧则兼容原包络求值；其余手调姿势全部走后台无感 PCHIP 保形平滑样条（Motion Displacement Mapping）。
        bool hasExplicitCurve = false;
        foreach(var key in poses){
            if(key.joints==null)continue;
            foreach(var offset in key.joints)
                if(offset.delayFrames>0 || (offset.curve!=null && offset.curve.Count>0)){hasExplicitCurve=true;break;}
            if(hasExplicitCurve)break;
        }

        Vector3 comShift=Vector3.zero;
        if(hasExplicitCurve){
            foreach(var key in poses){
                if(!key.Covers(frame))continue;
                float keyWeight=key.WeightAt(frame);
                if(keyWeight>0f && key.pelvisOffset.sqrMagnitude>1e-8f)comShift+=key.pelvisOffset*keyWeight;
            }
            if(comShift.sqrMagnitude>1e-8f && joints.TryGetValue("Pelvis",out var pBoneE) && actorRoot!=null){
                pBoneE.bone.position+=actorRoot.rotation*comShift;
            }
            foreach(var key in poses){
                if(!key.Covers(frame))continue;
                if(key.joints==null)continue;
                foreach(var offset in key.joints)if(joints.TryGetValue(offset.joint??"",out var j)){
                    float weight=key.JointWeight(offset,frame);
                    if(weight==0)continue;
                    var delta=Quaternion.SlerpUnclamped(Quaternion.identity,Quaternion.Euler(offset.degrees),weight);
                    j.bone.localRotation=j.bone.localRotation*j.axis*delta*Quaternion.Inverse(j.axis);
                }
            }
        }else{
            var comKeys = new List<(int frame, Vector3 value)>();
            var jointChannels = new Dictionary<string, List<(int frame, Vector3 value)>>();
            foreach(var key in poses){
                float w = Mathf.Clamp01(key.weight <= 0f ? 1f : key.weight);
                if(key.pelvisOffset.sqrMagnitude > 1e-8f)comKeys.Add((key.start, key.pelvisOffset * w));
                if(key.joints == null)continue;
                foreach(var offset in key.joints){
                    if(string.IsNullOrEmpty(offset.joint) || !joints.ContainsKey(offset.joint))continue;
                    if(!jointChannels.TryGetValue(offset.joint, out var list)){
                        list = new List<(int frame, Vector3 value)>();
                        jointChannels[offset.joint] = list;
                    }
                    list.Add((key.start, offset.degrees * w));
                }
            }
            // 先施加骨盆位移，再施加下级关节局部旋转（与 IK 求解顺序严格一致）
            if(comKeys.Count > 0){
                comShift = EvaluateSmoothChannel(comKeys, frame);
                if(comShift.sqrMagnitude > 1e-8f && joints.TryGetValue("Pelvis", out var pBone) && actorRoot != null)
                    pBone.bone.position += actorRoot.rotation * comShift;
            }
            foreach(var pair in jointChannels){
                // 按 Lee & Shin (SIGGRAPH 1999) 对数空间（旋转向量 log(q)）做保形样条插值，消除欧拉角万向锁
                var logKeys = new List<(int frame, Vector3 value)>(pair.Value.Count);
                for (int i = 0; i < pair.Value.Count; i++)
                {
                    var q = Quaternion.Euler(pair.Value[i].value);
                    q.ToAngleAxis(out float ang, out var ax);
                    if (ang > 180f) ang -= 360f;
                    logKeys.Add((pair.Value[i].frame, (ax.sqrMagnitude > 1e-6f && Mathf.Abs(ang) > 1e-4f) ? ax.normalized * ang : Vector3.zero));
                }
                var smoothRotVec = EvaluateSmoothChannel(logKeys, frame);
                float mag = smoothRotVec.magnitude;
                if(mag < 1e-4f)continue;
                var j = joints[pair.Key];
                var delta = Quaternion.AngleAxis(mag, smoothRotVec / mag);
                j.bone.localRotation = j.bone.localRotation * j.axis * delta * Quaternion.Inverse(j.axis);
            }
        }
    }
    internal bool TryGetAxis(string id,out Quaternion axis)
    {
        if(joints.TryGetValue(id??"",out var j)){axis=j.axis;return true;}
        axis=Quaternion.identity;return false;
    }
    internal Vector3 ReadAnatomicalEuler(string id)
    {
        if(!joints.TryGetValue(id??"",out var j))return Vector3.zero;
        var delta=Quaternion.Inverse(j.axis)*Quaternion.Inverse(j.bindRotation)*j.bone.localRotation*j.axis;
        var e=delta.eulerAngles;
        return new Vector3(Mathf.DeltaAngle(0f,e.x),Mathf.DeltaAngle(0f,e.y),Mathf.DeltaAngle(0f,e.z));
    }
    public bool GetWorld(string joint,out Vector3 position,out Quaternion rotation)
    {
        if(joints.TryGetValue(joint??"",out var j)){position=j.bone.position;rotation=j.bone.rotation;return true;}
        position=Vector3.zero;rotation=Quaternion.identity;return false;
    }
    internal Transform Bone(string joint)=>joints.TryGetValue(joint,out var j)?j.bone:null;

    static Vector3 WrapEuler(Vector3 e)
    {
        return new Vector3(
            Mathf.DeltaAngle(0f, e.x),
            Mathf.DeltaAngle(0f, e.y),
            Mathf.DeltaAngle(0f, e.z));
    }

    Vector3 ExtractAnatomicalOffset(Joint j)
    {
        var delta = Quaternion.Inverse(j.axis) * Quaternion.Inverse(j.baseRotation) * j.bone.localRotation * j.axis;
        return WrapEuler(delta.eulerAngles);
    }

    /// <summary>
    /// 单自由度铰链二段 IK（与 Unity AnimationRuntimeUtils.SolveTwoBoneIK / StagePlayback.Fight.SolveLeg 同源）：
    /// 第一步仅绕肘/膝自身解剖铰链轴弯折中段骨，第二步整体摆动上段骨对准目标，不引入任何侧弯或前臂扭转，零魔数。
    /// </summary>
    public bool SolveTwoBoneIK(string rootId, string midId, string tipId, Vector3 targetWorldPos, Vector3 fallbackBendDirection,
        bool preserveTipWorld,
        out Vector3 rootDegrees, out Vector3 midDegrees, out Vector3 tipDegrees)
    {
        rootDegrees = midDegrees = tipDegrees = Vector3.zero;
        if (!joints.TryGetValue(rootId, out var jRoot) ||
            !joints.TryGetValue(midId, out var jMid) ||
            !joints.TryGetValue(tipId, out var jTip))
            return false;

        var savedRoot = jRoot.bone.localRotation;
        var savedMid = jMid.bone.localRotation;
        var savedTip = jTip.bone.localRotation;
        try
        {
            jRoot.bone.localRotation = jRoot.baseRotation;
            jMid.bone.localRotation = jMid.baseRotation;
            jTip.bone.localRotation = jTip.baseRotation;
            var originalTipWorld = jTip.bone.rotation;

            SolveHingeTwoBone(jRoot.bone, jMid.bone, jTip.bone, targetWorldPos, fallbackBendDirection);

            if (preserveTipWorld)
            {
                jTip.bone.rotation = originalTipWorld;
                tipDegrees = ExtractAnatomicalOffset(jTip);
            }

            rootDegrees = ExtractAnatomicalOffset(jRoot);
            midDegrees = ExtractAnatomicalOffset(jMid);
            return true;
        }
        finally
        {
            jRoot.bone.localRotation = savedRoot;
            jMid.bone.localRotation = savedMid;
            jTip.bone.localRotation = savedTip;
        }
    }

    static void SolveHingeTwoBone(Transform upper, Transform mid, Transform tip, Vector3 target, Vector3 fallbackBendDir)
    {
        Vector3 a = upper.position, b = mid.position, c = tip.position;
        float lenA = Vector3.Distance(a, b), lenB = Vector3.Distance(b, c);
        if (lenA < 1e-4f || lenB < 1e-4f) return;

        float d = Mathf.Clamp(Vector3.Distance(a, target), Mathf.Abs(lenA - lenB) + 1e-3f, (lenA + lenB) * 0.999f);
        Vector3 u = a - b, v = c - b;
        float current = Vector3.Angle(u, v);
        float wanted = Mathf.Acos(Mathf.Clamp((lenA * lenA + lenB * lenB - d * d) / (2f * lenA * lenB), -1f, 1f)) * Mathf.Rad2Deg;

        // 严格绕原有肘/膝铰链轴旋转；仅当骨链完全笔直退化时用解剖弯曲方向推导铰链轴
        Vector3 axis = Vector3.Cross(u, v);
        if (axis.sqrMagnitude < 1e-6f) axis = Vector3.Cross(u, fallbackBendDir);
        if (axis.sqrMagnitude < 1e-6f) return;

        mid.rotation = Quaternion.AngleAxis(wanted - current, axis.normalized) * mid.rotation;
        upper.rotation = Quaternion.FromToRotation(tip.position - a, target - a) * upper.rotation;
    }

    /// <summary>
    /// 拖拽骨盆重心时钉住双脚原接地世界位置，绕膝关节自然铰链屈膝并保持鞋底世界朝向不变。
    /// </summary>
    public bool SolvePelvisWithPlantedFeet(Vector3 pelvisOffsetLocal,
        out Vector3 lThighDeg, out Vector3 lShinDeg, out Vector3 lFootDeg,
        out Vector3 rThighDeg, out Vector3 rShinDeg, out Vector3 rFootDeg)
    {
        lThighDeg = lShinDeg = lFootDeg = rThighDeg = rShinDeg = rFootDeg = Vector3.zero;
        if (actorRoot == null || !joints.TryGetValue("Pelvis", out var jPelvis)) return false;

        var savedPelvisPos = jPelvis.bone.localPosition;
        var savedRotations = new Dictionary<string, Quaternion>();
        string[] legIds = { "LeftThigh", "LeftShin", "LeftFoot", "RightThigh", "RightShin", "RightFoot" };
        foreach (var id in legIds) if (joints.TryGetValue(id, out var j)) savedRotations[id] = j.bone.localRotation;

        try
        {
            jPelvis.bone.localPosition = basePelvisPos;
            foreach (var id in legIds) if (joints.TryGetValue(id, out var j)) j.bone.localRotation = j.baseRotation;

            bool hasL = joints.TryGetValue("LeftFoot", out var jLF);
            bool hasR = joints.TryGetValue("RightFoot", out var jRF);
            Vector3 lFootTarget = hasL ? jLF.bone.position : Vector3.zero;
            Vector3 rFootTarget = hasR ? jRF.bone.position : Vector3.zero;

            jPelvis.bone.position += actorRoot.rotation * pelvisOffsetLocal;

            Vector3 fwd = actorRoot.forward;
            if (hasL) SolveTwoBoneIK("LeftThigh", "LeftShin", "LeftFoot", lFootTarget, fwd, true, out lThighDeg, out lShinDeg, out lFootDeg);
            if (hasR) SolveTwoBoneIK("RightThigh", "RightShin", "RightFoot", rFootTarget, fwd, true, out rThighDeg, out rShinDeg, out rFootDeg);
            return hasL || hasR;
        }
        finally
        {
            jPelvis.bone.localPosition = savedPelvisPos;
            foreach (var pair in savedRotations) joints[pair.Key].bone.localRotation = pair.Value;
        }
    }

    // 道具的局部轴来自绑定姿势时的角色朝向。手有掌心数据时以掌心为原点。
    internal bool WearAnchor(string id,out Pose anchor)
    {
        anchor=default;
        if(!joints.TryGetValue(id??"",out var joint))return false;
        Vector3 p=joint.bone.position;
        string side=id=="LeftHand"?"Left":id=="RightHand"?"Right":null;
        if(side!=null && arms.TryGetValue(side,out var arm))p=arm.Palm;
        anchor=new Pose(p,joint.bone.rotation*joint.axis);
        return true;
    }
}

