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
    readonly bool[][] nodeMasks=new bool[ActionRegions.Count][];
    readonly NodePose[] pose;
    readonly Shape[] shapes;
    readonly float[] weights;
    internal ImportedActorAnimation(ImportedCastInstance instance,ActionRegions regions)
    {
        source=instance;nodes=instance.Root.GetComponentsInChildren<Transform>(true);
        pose=new NodePose[nodes.Length];
        for(int r=2;r<nodeMasks.Length;r++){
            nodeMasks[r]=new bool[nodes.Length];
            for(int n=0;n<nodes.Length;n++)nodeMasks[r][n]=regions.Contains((ActionRegion)r,nodes[n]);
        }
        var found=new List<Shape>();
        foreach(var skin in instance.Root.GetComponentsInChildren<SkinnedMeshRenderer>(true))
            for(int i=0;i<skin.sharedMesh.blendShapeCount;i++)found.Add(new Shape{skin=skin,index=i});
        shapes=found.ToArray();weights=new float[shapes.Length];
    }
    internal float Duration(string name)=>source.Duration(name);
    internal bool SampleClip(string name,float seconds)=>source.Sample(name,seconds);
    internal void Evaluate(ImportedActorRig rig,int frame,int fps,float speed,List<WeightedAction> cues)
    {
        source.ResetPose();
        string fallback=rig.Fallback(speed);
        if(fallback!=null){
            float duration=source.Duration(fallback);
            if(duration>0)source.Sample(fallback,Mathf.Repeat((float)frame/fps,duration));
        }
        Read();
        if(cues!=null)foreach(var sample in cues){
            var region=sample.ActiveRegion;
            float weight=sample.weight;
            if(sample.external!=null || !source.Sample(sample.cue.clip,sample.time))continue;
            for(int i=0;i<nodes.Length;i++){
                if(region!=ActionRegion.FullBody && !nodeMasks[(int)region][i])continue;
                pose[i].position=Vector3.LerpUnclamped(pose[i].position,nodes[i].localPosition,weight);
                pose[i].rotation=Quaternion.SlerpUnclamped(pose[i].rotation,nodes[i].localRotation,weight);
                pose[i].scale=Vector3.LerpUnclamped(pose[i].scale,nodes[i].localScale,weight);
            }
            // 局部肢体片段只写骨骼；保留旧全身和上身片段中已编排的源表情。
            if(region==ActionRegion.FullBody || region==ActionRegion.UpperBody)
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

