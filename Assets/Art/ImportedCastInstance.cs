using System;
using System.Collections.Generic;
using UnityEngine;

/* 源动画在演员自己的节点层级内求值。导演的走位与根缩放由外层 StagePlayback 持有。 */
public sealed class ImportedCastInstance : MonoBehaviour
{
    public GameObject Root => gameObject;
    public Transform[] Bones {get;private set;}
    public string[] BlendShapeNames {get;private set;}
    public AnimationClip[] Clips {get;private set;}

    internal ImportedGlb resources;
    internal VrmMouthPresets lipPresets;
    internal readonly Dictionary<string,string> captureLids=new Dictionary<string,string>(StringComparer.OrdinalIgnoreCase);
    internal Dictionary<string,Transform> humanDigits;
    internal VrmEyeLook eyeLook;
    internal Transform[] nodes;
    internal List<SkinnedMeshRenderer>[] partsByNode;
    internal sealed class Take {internal string name;internal float duration;internal Track[] tracks;}
    readonly Dictionary<string,Take> takes=new Dictionary<string,Take>();
    struct Rest {public Vector3 position,scale;public Quaternion rotation;}
    Rest[] rest;
    readonly List<SkinnedMeshRenderer> morphs=new List<SkinnedMeshRenderer>();
    readonly List<float[]> restWeights=new List<float[]>();

    internal sealed class Track
    {
        internal int node,path,mode,width;
        internal float[] times,values;
        int Stride => mode==2?3:1;
        int Offset(int key,int component) => (key*Stride+(mode==2?1:0))*width+component;
        internal int Segment(float seconds)
        {
            int k=Array.BinarySearch(times,seconds);return k>=0?k:Mathf.Max(0,~k-1);
        }
        internal float Value(int k,int c) => values[Offset(k,c)];
        internal float Evaluate(int k,int c,float time)
        {
            float a=Value(k,c);if(mode==1||k+1>=times.Length||time<=times[k])return a;
            float span=times[k+1]-times[k],u=Mathf.Clamp01((time-times[k])/span),b=Value(k+1,c);
            if(mode!=2)return Mathf.LerpUnclamped(a,b,u);
            // glTF 的入、出切线以每秒计。Hermite 的归一化区间须乘真实相邻关键帧间隔。
            float u2=u*u,u3=u2*u;
            return (2*u3-3*u2+1)*a+(u3-2*u2+u)*span*values[Offset(k,c)+width]
                +(-2*u3+3*u2)*b+(u3-u2)*span*values[Offset(k+1,c)-width];
        }
        Quaternion KeyRotation(int k) => new Quaternion(Value(k,0),-Value(k,1),-Value(k,2),Value(k,3)).normalized;
        internal Quaternion Rotation(int k,float time)
        {
            if(mode==0&&k+1<times.Length)
            {
                float u=Mathf.Clamp01((time-times[k])/(times[k+1]-times[k]));
                return Quaternion.SlerpUnclamped(KeyRotation(k),KeyRotation(k+1),u);
            }
            return new Quaternion(Evaluate(k,0,time),-Evaluate(k,1,time),-Evaluate(k,2,time),Evaluate(k,3,time)).normalized;
        }
        internal AnimationCurve Curve(int component,float factor)
        {
            var keys=new Keyframe[times.Length];
            for(int i=0;i<keys.Length;i++)
            {
                float v=Value(i,component);float left=0,right=0;
                if(mode==2){left=values[Offset(i,component)-width]*factor;right=values[Offset(i,component)+width]*factor;}
                else if(mode==1)left=right=float.PositiveInfinity;
                else
                {
                    if(i>0)left=(v-Value(i-1,component))*factor/(times[i]-times[i-1]);
                    if(i+1<keys.Length)right=(Value(i+1,component)-v)*factor/(times[i+1]-times[i]);
                }
                keys[i]=new Keyframe(times[i],v*factor,left,right);
            }
            return new AnimationCurve(keys);
        }
    }

    internal void Finish(Transform[] bones,string[] shapes,Take[] data)
    {
        Bones=bones;BlendShapeNames=shapes;rest=new Rest[nodes.Length];
        for(int i=0;i<nodes.Length;i++)
        {
            var t=nodes[i];rest[i]=new Rest{position=t.localPosition,rotation=t.localRotation,scale=t.localScale};
            if(partsByNode[i]==null)continue;
            foreach(var renderer in partsByNode[i])
            {
                int count=renderer.sharedMesh.blendShapeCount;if(count==0)continue;
                var weights=new float[count];for(int j=0;j<count;j++)weights[j]=renderer.GetBlendShapeWeight(j);
                morphs.Add(renderer);restWeights.Add(weights);
            }
        }
        Clips=new AnimationClip[data.Length];
        for(int i=0;i<data.Length;i++)
        {
            takes.Add(data[i].name,data[i]);
            var clip=new AnimationClip{name=data[i].name,legacy=true,wrapMode=WrapMode.ClampForever,frameRate=60};
            Clips[i]=clip;
            foreach(var t in data[i].tracks)AddCurves(clip,t);
            // Windows Player 只允许在 Legacy Clip 上写入可采样的运行时曲线。
        }
    }
    string Relative(Transform t)
    {
        string path=t.name;while(t.parent!=transform){t=t.parent;path=t.name+"/"+path;}return path;
    }
    // 源通道转为真实的 Unity 曲线，另外保留 glTF 的四元数球面插值供剧情时间线直接采样。
    void AddCurves(AnimationClip clip,Track t)
    {
        if(t.path==4)
        {
            foreach(var renderer in partsByNode[t.node])for(int c=0;c<t.width;c++)
                clip.SetCurve(Relative(renderer.transform),typeof(SkinnedMeshRenderer),"blendShape."+renderer.sharedMesh.GetBlendShapeName(c),t.Curve(c,100));
            return;
        }
        string path=Relative(nodes[t.node]);string prop=t.path==1?"localPosition.":t.path==2?"localRotation.":"localScale.";
        for(int c=0;c<t.width;c++)
        {
            float factor=(t.path==1&&c==0)||(t.path==2&&(c==1||c==2))?-1:1;
            clip.SetCurve(path,typeof(Transform),prop+"xyzw"[c],t.Curve(c,factor));
        }
    }

    public float Duration(string clipName) => clipName!=null&&takes.TryGetValue(clipName,out var take)?take.duration:0;
    public void ResetPose()
    {
        for(int i=0;i<nodes.Length;i++){var t=nodes[i];t.SetLocalPositionAndRotation(rest[i].position,rest[i].rotation);t.localScale=rest[i].scale;}
        for(int i=0;i<morphs.Count;i++)for(int j=0;j<restWeights[i].Length;j++)morphs[i].SetBlendShapeWeight(j,restWeights[i][j]);
    }
    public bool Sample(string clipName,float seconds)
    {
        if(clipName==null||!takes.TryGetValue(clipName,out var take))return false;
        ResetPose();seconds=Mathf.Clamp(seconds,0,take.duration);
        foreach(var t in take.tracks)
        {
            int k=t.Segment(seconds);Transform node=nodes[t.node];
            if(t.path==2)node.localRotation=t.Rotation(k,seconds);
            else if(t.path==4)
            {
                foreach(var renderer in partsByNode[t.node])for(int c=0;c<t.width;c++)renderer.SetBlendShapeWeight(c,t.Evaluate(k,c,seconds)*100);
            }
            else
            {
                var v=new Vector3(t.Evaluate(k,0,seconds),t.Evaluate(k,1,seconds),t.Evaluate(k,2,seconds));
                if(t.path==1)node.localPosition=new Vector3(-v.x,v.y,v.z);else node.localScale=v;
            }
        }
        return true;
    }
    void OnDestroy()
    {
        if(Clips!=null)foreach(var clip in Clips)ImportedCastGlb.Free(clip);
        resources?.Dispose();
    }
}
