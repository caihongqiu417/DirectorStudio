using System;
using UnityEngine;

/* VRM 源文件把导演的注视角映射为各眼可承受的骨骼转角，单位均为度。
   VRM 0 可为四个方向分别提供 Hermite 曲线；VRM 1 的输入输出范围是线性的。 */
internal sealed class VrmEyeLook
{
    [Serializable] internal sealed class Range
    {
        public float xRange,yRange;
        public float[] curve;
        [NonSerialized] AnimationCurve interpolation;

        internal float Degrees(float input)
        {
            if(xRange<=0 || yRange<=0)return 0;
            float t=Mathf.Clamp01(Mathf.Abs(input)/xRange);
            if(curve!=null && curve.Length>=8 && curve.Length%4==0){
                if(interpolation==null){
                    var keys=new Keyframe[curve.Length/4];
                    for(int i=0;i<keys.Length;i++)keys[i]=new Keyframe(curve[4*i],curve[4*i+1],curve[4*i+2],curve[4*i+3]);
                    interpolation=new AnimationCurve(keys);
                }
                t=Mathf.Clamp01(interpolation.Evaluate(t));
            }
            return Mathf.Sign(input)*t*yRange;
        }
    }

    [Serializable] internal sealed class Legacy
    {
        public string lookAtTypeName;
        public Range lookAtHorizontalInner,lookAtHorizontalOuter,lookAtVerticalUp,lookAtVerticalDown;
    }
    [Serializable] internal sealed class ModernRange
    {
        public float inputMaxValue=90,outputScale=10;
    }
    [Serializable] internal sealed class Modern
    {
        public string type;
        public ModernRange rangeMapHorizontalInner,rangeMapHorizontalOuter,rangeMapVerticalUp,rangeMapVerticalDown;
    }
    internal bool expressions;
    Range inner,outer,up,down;

    internal static VrmEyeLook FromSource(Legacy old,Modern current)
    {
        if(old!=null && !string.IsNullOrEmpty(old.lookAtTypeName)){
            if(!old.lookAtTypeName.Equals("Bone",StringComparison.OrdinalIgnoreCase))return new VrmEyeLook{expressions=true};
            return new VrmEyeLook{inner=old.lookAtHorizontalInner,outer=old.lookAtHorizontalOuter,
                up=old.lookAtVerticalUp,down=old.lookAtVerticalDown};
        }
        if(current==null)return null;
        if(current.type=="expression")return new VrmEyeLook{expressions=true};
        Range Linear(ModernRange r)=>new Range{xRange=r==null?90:r.inputMaxValue,yRange=r==null?10:r.outputScale};
        return new VrmEyeLook{inner=Linear(current.rangeMapHorizontalInner),outer=Linear(current.rangeMapHorizontalOuter),
            up=Linear(current.rangeMapVerticalUp),down=Linear(current.rangeMapVerticalDown)};
    }

    internal Vector2 Map(bool left,float yaw,float pitch)
    {
        // 角色向右注视时，左眼内收、右眼外展。上下方向共用源文件各自的曲线。
        var horizontal=left==(yaw>0)?inner:outer;
        return new Vector2(horizontal?.Degrees(yaw)??0,(pitch<0?down:up)?.Degrees(pitch)??0);
    }
}
