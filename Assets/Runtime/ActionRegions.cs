using UnityEngine;

// 从宽到窄是同一帧的覆盖次序。Legacy 用于读取只保存 upperBody 的旧作品。
public enum ActionRegion { Legacy, FullBody, UpperBody, Legs, LeftArm, RightArm, Head }

internal sealed class ActionRegions
{
    internal const int Count=(int)ActionRegion.Head+1;
    readonly Transform[][] roots=new Transform[Count][];

    internal ActionRegions(ActorPoseRig rig)
    {
        Transform First(string a,string b)=>rig.Bone(a)??rig.Bone(b);
        roots[(int)ActionRegion.UpperBody]=new[]{First("Spine","Chest")};
        roots[(int)ActionRegion.Legs]=new[]{rig.Bone("LeftThigh"),rig.Bone("RightThigh")};
        roots[(int)ActionRegion.LeftArm]=new[]{First("LeftShoulder","LeftUpperArm")};
        roots[(int)ActionRegion.RightArm]=new[]{First("RightShoulder","RightUpperArm")};
        roots[(int)ActionRegion.Head]=new[]{First("Neck","Head")};
    }
    internal bool Supports(ActionRegion region)
    {
        if(region==ActionRegion.FullBody)return true;
        if((int)region<2 || (int)region>=Count)return false;
        foreach(var bone in roots[(int)region])if(bone!=null)return true;
        return false;
    }
    internal bool Contains(ActionRegion region,Transform bone)
    {
        if(region==ActionRegion.FullBody)return true;
        if(bone==null || (int)region<2 || (int)region>=Count)return false;
        foreach(var anchor in roots[(int)region])
            if(anchor!=null && (bone==anchor || bone.IsChildOf(anchor)))return true;
        return false;
    }
    internal AvatarMask CreateMask(Transform animator,ActionRegion region)
    {
        var mask=new AvatarMask{name=region.ToString(),hideFlags=HideFlags.DontSave};
        mask.transformCount=animator.GetComponentsInChildren<Transform>(true).Length;
        int index=0;
        // FBX 曲线使用相对 Animator 的路径，场内实例名和演员父节点不属于路径。
        void Visit(Transform bone,string path){
            mask.SetTransformPath(index,path);
            mask.SetTransformActive(index++,Contains(region,bone));
            for(int i=0;i<bone.childCount;i++){
                var child=bone.GetChild(i);
                Visit(child,path.Length==0?child.name:path+"/"+child.name);
            }
        }
        Visit(animator,"");
        return mask;
    }
}

internal struct WeightedAction
{
    internal ActionCue cue;
    internal float weight,time;
    internal ActorMotionRetarget.Binding external;
    internal int order;

    internal static int Compare(WeightedAction a,WeightedAction b)
    {
        int region=a.cue.Region.CompareTo(b.cue.Region);
        if(region!=0)return region;
        int start=a.cue.start.CompareTo(b.cue.start);
        return start!=0?start:a.order.CompareTo(b.order);
    }
}
