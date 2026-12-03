using System;
using System.Collections.Generic;
using UnityEngine;

/* 直接读取源 GLB 的节点动画。每次跳帧从源默认姿态开始，叠加片段时保留未覆盖的身体部分。 */
internal sealed class ImportedActorAnimation
{
    struct NodePose { public Vector3 position,scale;public Quaternion rotation; }
    struct Shape { public SkinnedMeshRenderer skin;public int index; }
    readonly ImportedCastInstance source;
    readonly Transform[] nodes;
    readonly bool[] upper;
    readonly NodePose[] pose;
    readonly Shape[] shapes;
    readonly float[] weights;
    readonly List<ActionCue> cues=new List<ActionCue>();
    internal bool UpperBody {get;}
    internal ImportedActorAnimation(ImportedCastInstance instance,Transform spine)
    {
        source=instance;nodes=instance.Root.GetComponentsInChildren<Transform>(true);
        upper=new bool[nodes.Length];pose=new NodePose[nodes.Length];UpperBody=spine!=null;
        for(int n=0;n<nodes.Length;n++)upper[n]=spine!=null && (nodes[n]==spine || nodes[n].IsChildOf(spine));
        var found=new List<Shape>();
        foreach(var skin in instance.Root.GetComponentsInChildren<SkinnedMeshRenderer>(true))
            for(int i=0;i<skin.sharedMesh.blendShapeCount;i++)found.Add(new Shape{skin=skin,index=i});
        shapes=found.ToArray();weights=new float[shapes.Length];
    }
    internal bool SampleClip(string name,float seconds)=>source.Sample(name,seconds);
    internal void Evaluate(ImportedActorRig rig,CastActor actor,int frame,int fps,float speed,bool includeCues)
    {
        source.ResetPose();
        string fallback=rig.Fallback(speed);
        if(fallback!=null){
            float duration=source.Duration(fallback);
            if(duration>0)source.Sample(fallback,Mathf.Repeat((float)frame/fps,duration));
        }
        Read();
        cues.Clear();if(includeCues)cues.AddRange(actor.actions);cues.Sort((a,b)=>a.start.CompareTo(b.start));
        // 上身轨在全身动作之后混合。每条源曲线都用导演选定的绝对秒数采样。
        for(int layer=0;layer<2;layer++)foreach(var cue in cues){
            if(cue.upperBody!=(layer==1) || (cue.upperBody && !UpperBody))continue;
            int t=frame-cue.start;
            if(t<0 || t>=cue.length+Mathf.Max(0,cue.blend) || cue.length<1)continue;
            float weight=cue.blend<=0?1:t<cue.length?Mathf.Clamp01(t/(float)cue.blend):1-Mathf.Clamp01((t-cue.length)/(float)cue.blend);
            if(weight<=0 || !source.Sample(cue.clip,(float)ActionTiming.Seconds(cue,t,fps)))continue;
            for(int i=0;i<nodes.Length;i++){
                if(cue.upperBody && !upper[i])continue;
                pose[i].position=Vector3.LerpUnclamped(pose[i].position,nodes[i].localPosition,weight);
                pose[i].rotation=Quaternion.SlerpUnclamped(pose[i].rotation,nodes[i].localRotation,weight);
                pose[i].scale=Vector3.LerpUnclamped(pose[i].scale,nodes[i].localScale,weight);
            }
            for(int i=0;i<shapes.Length;i++)weights[i]=Mathf.LerpUnclamped(weights[i],shapes[i].skin.GetBlendShapeWeight(shapes[i].index),weight);
        }
        for(int i=0;i<nodes.Length;i++){nodes[i].SetLocalPositionAndRotation(pose[i].position,pose[i].rotation);nodes[i].localScale=pose[i].scale;}
        for(int i=0;i<shapes.Length;i++)shapes[i].skin.SetBlendShapeWeight(shapes[i].index,weights[i]);
    }
    void Read(){
        for(int i=0;i<nodes.Length;i++)pose[i]=new NodePose{position=nodes[i].localPosition,rotation=nodes[i].localRotation,scale=nodes[i].localScale};
        for(int i=0;i<shapes.Length;i++)weights[i]=shapes[i].skin.GetBlendShapeWeight(shapes[i].index);
    }
}

