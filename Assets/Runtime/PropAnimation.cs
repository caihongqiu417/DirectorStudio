using System;
using UnityEngine;

[Serializable]
public sealed class PropTransformKey
{
    public int frame;
    public Vector3 position,rotation,scale=Vector3.one,inHandle,outHandle;
    public string curve="Smooth";
}

/* 以场次帧采样，倒放、接触查询和逐帧渲染共用同一变换。旋转保留作者写下的圈数。 */
public static class PropAnimation
{
    public static void Sample(StageProp p,float frame,out Vector3 pos,out Quaternion rotation,out Vector3 scale)
    {
        SampleEuler(p,frame,out pos,out var angles,out scale);
        rotation=Quaternion.Euler(angles);
    }

    public static void SampleEuler(StageProp p,float frame,out Vector3 pos,out Vector3 angles,out Vector3 scale)
    {
        pos=p.position;angles=p.rotation;scale=p.scale;
        if(p.motion==null||p.motion.Count==0)return;
        PropTransformKey left=null,right=null;
        foreach(var k in p.motion){
            if(k.frame<=frame && (left==null || k.frame>left.frame))left=k;
            if(k.frame>frame && (right==null || k.frame<right.frame))right=k;
        }
        if(left!=null){pos=left.position;angles=left.rotation;scale=left.scale;}
        if(right==null)return;
        int start=left?.frame??0;
        float t=Mathf.Clamp01((frame-start)/Mathf.Max(1,right.frame-start));
        string curve=left?.curve??"Smooth";
        if(curve=="Hold")return;
        if(curve=="Smooth")t=t*t*(3-2*t);
        if(curve=="Bezier"){
            float s=1-t;
            pos=s*s*s*pos+3*s*s*t*(pos+left.outHandle)+3*s*t*t*(right.position+right.inHandle)+t*t*t*right.position;
        }else pos=Vector3.LerpUnclamped(pos,right.position,t);
        angles=Vector3.LerpUnclamped(angles,right.rotation,t);
        scale=Vector3.LerpUnclamped(scale,right.scale,t);
    }
}
