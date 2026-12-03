using System;
using System.Collections.Generic;
using UnityEngine;

[Serializable]
public class ActionTimingPoint
{
    public float time,source;
    public ActionTimingPoint(float time,float source){this.time=time;this.source=source;}
}

/* 横轴是动作在本片时间线的进度，纵轴是源表演已走过的比例。单调三次插值让停顿和加速连续。 */
public static class ActionTiming
{
    static Vector2 Knot(List<ActionTimingPoint> keys,int i)
    {
        if(i<0)return Vector2.zero;
        if(i>=keys.Count)return Vector2.one;
        return new Vector2(keys[i].time,keys[i].source);
    }
    static float Gradient(Vector2 a,Vector2 b){return (b.y-a.y)/Mathf.Max(.000001f,b.x-a.x);}
    static float Tangent(List<ActionTimingPoint> keys,int i)
    {
        var p=Knot(keys,i);
        if(i<0)return Gradient(p,Knot(keys,0));
        if(i>=keys.Count)return Gradient(Knot(keys,i-1),p);
        var a=Knot(keys,i-1);var b=Knot(keys,i+1);
        float before=Gradient(a,p),after=Gradient(p,b);
        if(before<=0||after<=0)return 0;
        float left=p.x-a.x,right=b.x-p.x;
        float w1=2*right+left,w2=right+2*left;
        return (w1+w2)/(w1/before+w2/after);
    }
    public static float SourceProgress(List<ActionTimingPoint> keys,float time)
    {
        float t=Mathf.Clamp01(time);
        if(keys==null||keys.Count==0)return t;
        int i=-1;
        while(i+1<keys.Count&&t>keys[i+1].time)i++;
        var a=Knot(keys,i);var b=Knot(keys,i+1);
        float width=Mathf.Max(.000001f,b.x-a.x);
        float u=Mathf.Clamp01((t-a.x)/width),u2=u*u,u3=u2*u;
        float v=(2*u3-3*u2+1)*a.y+(u3-2*u2+u)*width*Tangent(keys,i)
            +(-2*u3+3*u2)*b.y+(u3-u2)*width*Tangent(keys,i+1);
        return Mathf.Clamp(v,a.y,b.y);
    }
    public static double Seconds(ActionCue cue,int elapsed,int fps)
    {
        int last=Math.Max(0,cue.length-1);
        if(last==0)return cue.sourceSeconds;
        return cue.sourceSeconds+SourceProgress(cue.timing,(float)elapsed/last)*last*(double)cue.speed/fps;
    }
}