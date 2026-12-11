using System;
using UnityEngine;

/* 片库里的原动捕预演。在 BVH 自己的骨架、位移和时钟上排练，可看出源素材本来怎样换重心。 */
internal sealed class MotionSourceView
{
    readonly BvhClip clip;
    readonly Quaternion[] rotations;
    readonly Vector3[] translations;
    internal readonly Vector3[] joints,ends;
    internal readonly int first,last;
    internal Bounds bounds;
    internal int Frame {get;private set;}
    internal bool Playing {get;private set;}
    double startTime;

    internal MotionSourceView(BvhClip clip,int first,int last)
    {
        this.clip=clip;this.first=first;this.last=last;
        int count=clip.Names.Length;
        rotations=new Quaternion[count];translations=new Vector3[count];joints=new Vector3[count];ends=new Vector3[count];
        // 按固定的源空间取景，脚下的参照线在全段内保持不动。选段变化时才重新量范围。
        Sample(first);bounds=new Bounds(joints[0],Vector3.zero);
        int step=Math.Max(1,Mathf.CeilToInt((last-first)/96f));
        for(int f=first;;f=Math.Min(last,f+step)){
            Sample(f);
            for(int j=0;j<count;j++){bounds.Encapsulate(joints[j]);bounds.Encapsulate(ends[j]);}
            if(f==last)break;
        }
        Sample(first);
    }

    void Sample(int frame)
    {
        Frame=frame;clip.Sample(frame*clip.FrameTime,rotations,translations);
        for(int j=0;j<joints.Length;j++){
            int parent=clip.Parents[j];var offset=clip.Offsets[j]+translations[j];
            if(parent<0)joints[j]=offset;
            else{
                joints[j]=joints[parent]+rotations[parent]*offset;
                rotations[j]=rotations[parent]*rotations[j];
            }
            ends[j]=joints[j]+rotations[j]*clip.EndOffsets[j];
        }
    }
    internal void Seek(int frame){Playing=false;Sample(Mathf.Clamp(frame,first,last));}
    internal void Toggle(double now)
    {
        Tick(now);Playing=!Playing;
        if(Playing){if(Frame==last)Sample(first);startTime=now-(Frame-first)*(double)clip.FrameTime;}
    }
    internal void Tick(double now)
    {
        if(!Playing)return;
        int frame=first+(int)((now-startTime)/clip.FrameTime)%(last-first+1);
        if(frame!=Frame)Sample(frame);
    }
}

