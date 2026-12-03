using System;
using System.Collections.Generic;
using System.Linq;
using UnityEngine;

[Serializable]
public class JointShapeDriver
{
    public string id="",parent="",joint="",child="",shape="";
    public bool enabled=true;
    public float startAngle=20,peakAngle=95,strength=1;
}

/* 每个实例使用源骨路径和完整形态名。源模型拆成多个绘制图元时，同名形态一起变化。 */
internal sealed class ActorJointShapes
{
    sealed class Slot
    {
        public SkinnedMeshRenderer skin;
        public int shape;
        public bool changed;
        public float authored,total;
    }
    readonly Dictionary<string,Transform> bones=new Dictionary<string,Transform>();
    readonly Dictionary<Transform,string> paths=new Dictionary<Transform,string>();
    readonly Dictionary<string,List<Slot>> shapes=new Dictionary<string,List<Slot>>();
    readonly List<Slot> changed=new List<Slot>();
    internal readonly string[] pivots,shapeNames;
    internal readonly string preferredPivot;

    internal ActorJointShapes(GameObject model,ActorPoseRig pose)
    {
        foreach(var skin in model.GetComponentsInChildren<SkinnedMeshRenderer>(true))
        {
            foreach(var bone in skin.bones)
            {
                if(bone==null || paths.ContainsKey(bone))continue;
                string path=ImportedActorRig.PathOf(model.transform,bone);
                bones[path]=bone;paths[bone]=path;
            }
            var mesh=skin.sharedMesh;
            if(mesh==null)continue;
            for(int i=0;i<mesh.blendShapeCount;i++)
            {
                var name=mesh.GetBlendShapeName(i);
                if(!shapes.TryGetValue(name,out var slots))shapes[name]=slots=new List<Slot>();
                slots.Add(new Slot{skin=skin,shape=i});
            }
        }
        shapeNames=shapes.Keys.OrderBy(x=>x,StringComparer.Ordinal).ToArray();
        // 能作为顶点的骨骼至少有一根蒙皮祖骨和一根蒙皮后代。优先列常见的两肘。
        var hasChild=new HashSet<Transform>();var hasParent=new HashSet<Transform>();
        foreach(var bone in paths.Keys)
        {
            for(var t=bone.parent;t!=null;t=t.parent)
                if(paths.ContainsKey(t)){hasChild.Add(t);hasParent.Add(bone);break;}
        }
        pivots=hasChild.Where(hasParent.Contains).Select(t=>paths[t]).OrderBy(x=>x,StringComparer.Ordinal).ToArray();
        var elbow=pose.Bone("RightForearm")??pose.Bone("LeftForearm");
        preferredPivot=elbow!=null && paths.TryGetValue(elbow,out var pathName)&&Array.IndexOf(pivots,pathName)>=0?pathName:pivots.FirstOrDefault();
    }
    internal string[] Ends(string pivot,bool ancestors)
    {
        if(!bones.TryGetValue(pivot??"",out var joint))return Array.Empty<string>();
        if(ancestors)
        {
            var items=new List<string>();
            for(var t=joint.parent;t!=null;t=t.parent)if(paths.TryGetValue(t,out var path))items.Add(path);
            return items.ToArray();
        }
        return paths.Where(p=>p.Key!=joint && p.Key.IsChildOf(joint)).Select(p=>p.Value)
            .OrderBy(p=>p.Count(c=>c=='/')).ThenBy(p=>p,StringComparer.Ordinal).ToArray();
    }
    internal bool Measure(JointShapeDriver d,out float angle,out float contribution)
    {
        angle=contribution=0;
        if(!shapes.ContainsKey(d.shape??"")||!bones.TryGetValue(d.parent??"",out var a)||
            !bones.TryGetValue(d.joint??"",out var b)||!bones.TryGetValue(d.child??"",out var c))return false;
        var upper=b.position-a.position;var lower=c.position-b.position;
        if(upper.sqrMagnitude<1e-12f||lower.sqrMagnitude<1e-12f)return false;
        angle=Vector3.Angle(upper,lower);
        if(d.enabled && Mathf.Abs(d.peakAngle-d.startAngle)>.0001f)
        {
            float t=Mathf.InverseLerp(d.startAngle,d.peakAngle,angle);
            contribution=Mathf.SmoothStep(0,1,t)*Mathf.Clamp01(d.strength);
        }
        return true;
    }
    internal void Restore()
    {
        foreach(var slot in changed)
        {
            slot.skin.SetBlendShapeWeight(slot.shape,slot.authored);
            slot.changed=false;slot.total=0;
        }
        changed.Clear();
    }
    internal void Apply(List<JointShapeDriver> drivers)
    {
        foreach(var d in drivers)
        {
            if(!Measure(d,out _,out var weight)||weight<=0)continue;
            foreach(var slot in shapes[d.shape])
            {
                if(!slot.changed)
                {
                    slot.authored=slot.skin.GetBlendShapeWeight(slot.shape);
                    slot.changed=true;changed.Add(slot);
                }
                slot.total+=100*weight;
            }
        }
        // 来源动画和手调权重已经求好。仅在驱动使用的形态上叠加，正常权重上限为 100%。
        foreach(var slot in changed)
            slot.skin.SetBlendShapeWeight(slot.shape,Mathf.Min(slot.authored+slot.total,Mathf.Max(100,slot.authored)));
    }
}

public sealed partial class StagePlayback
{
    internal ActorJointShapes JointShapes(string actor)
        => actors.TryGetValue(actor??"",out var view)?view.Correctives:null;
    void ApplyJointShapes(DirectorProject project)
    {
        foreach(var actor in project.actors)
            if(actor.shapeDrivers!=null&&actor.shapeDrivers.Count>0&&actors.TryGetValue(actor.id,out var view))
                view.Correctives.Apply(actor.shapeDrivers);
    }
    sealed partial class ActorView
    {
        internal ActorJointShapes correctiveRig;
        internal ActorJointShapes Correctives=>correctiveRig??(correctiveRig=new ActorJointShapes(sourceModel,poseRig));
    }
}
