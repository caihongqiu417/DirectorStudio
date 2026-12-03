using System;
using System.Collections.Generic;
using System.Linq;
using UnityEngine;

[Serializable]
public sealed class WeatherKey
{
    public int frame;
    public float hour=17,power=1,rain,wind=.3f;
    public bool smooth=true;
}

/* 气氛关键帧的时间相对于这次布景开始。移动布景切点时，整段光照和风雨跟着移动。 */
public static class WeatherPerformance
{
    // 海面相位按时间推进。关键帧的 wind 是相位速度的一部分，切换布景时继承累计相位。
    public static float SeaPhase(DirectorProject doc,int frame)
    {
        if(frame<=0)return 0;
        double integral=.3*frame;
        for(int end=frame;end>0;){
            // 区间 [0,end) 的最后一帧。位于 end 的布景切点还没有贡献时间。
            int first=Start(doc,end-1);
            integral+=WindArea(doc.StageAt(end-1),end-first);
            end=first;
        }
        return (float)(integral/Math.Max(1,doc.fps));
    }

    static double WindArea(StageSettings s,int until)
    {
        var keys=s.weatherKeys;
        if(keys==null || keys.Count==0)return until*(double)Mathf.Clamp01(s.wind);
        // 用户可倒序添加关键帧。稳定排序保证同帧重复时沿用 Sample 的第一项。
        IEnumerable<WeatherKey> ordered=keys;
        for(int i=1;i<keys.Count;i++)if(keys[i].frame<keys[i-1].frame){ordered=keys.OrderBy(k=>k.frame);break;}
        WeatherKey left=null;int at=0;double sum=0;
        foreach(var right in ordered){
            if(left!=null && right.frame==left.frame)continue;
            if(right.frame<=0){left=right;continue;}
            int stop=Math.Min(until,right.frame);
            int start=left?.frame??0,span=right.frame-start;
            double a=(at-start)/(double)span,b=(stop-start)/(double)span;
            double low=Mathf.Clamp01(left?.wind??s.wind),high=Mathf.Clamp01(right.wind);
            bool smooth=left==null || left.smooth;
            sum+=(stop-at)*low+span*(high-low)*(EaseIntegral(b,smooth)-EaseIntegral(a,smooth));
            if(stop==until)return sum;
            left=right;at=stop;
        }
        return sum+(until-at)*(double)Mathf.Clamp01(left?.wind??s.wind);
    }

    static double EaseIntegral(double t,bool smooth)=>smooth?t*t*t*(1-.5*t):.5*t*t;

    // 在一帧快门范围内，风力是三次多项式。系数的自变量为 0..1 的快门样本位置。
    public static Vector4 SeaShutterWind(DirectorProject doc,int frame,float fraction)
    {
        var s=doc.StageAt(frame);int local=frame-Start(doc,frame);
        WeatherKey left=null,right=null;
        if(s.weatherKeys!=null)foreach(var k in s.weatherKeys){
            if(k.frame<=local && (left==null || k.frame>left.frame))left=k;
            if(k.frame>local && (right==null || k.frame<right.frame))right=k;
        }
        float low=Mathf.Clamp01(left?.wind??s.wind);
        if(right==null)return new Vector4(low,0,0,0);
        int start=left?.frame??0,span=right.frame-start;
        float t=(local-start)/(float)span,dt=fraction/span,delta=Mathf.Clamp01(right.wind)-low;
        if(left!=null && !left.smooth)return new Vector4(low+delta*t,delta*dt,0,0);
        return new Vector4(low+delta*t*t*(3-2*t),delta*6*t*(1-t)*dt,delta*(3-6*t)*dt*dt,-2*delta*dt*dt*dt);
    }

    public static int Start(DirectorProject doc,int frame)
    {
        int start=0;
        if(doc.stageCues!=null)foreach(var cue in doc.stageCues)if(cue.frame<=frame&&cue.frame>=start)start=cue.frame;
        return start;
    }

    public static void Sample(StageSettings s,int localFrame,out float hour,out float power,out float rain,out float wind)
    {
        hour=s.hour;power=s.intensity;rain=s.rain;wind=s.wind;
        if(s.weatherKeys==null||s.weatherKeys.Count==0)return;
        WeatherKey left=null,right=null;
        foreach(var k in s.weatherKeys){
            if(k.frame<=localFrame && (left==null||k.frame>left.frame))left=k;
            if(k.frame>localFrame && (right==null||k.frame<right.frame))right=k;
        }
        if(left!=null){hour=left.hour;power=left.power;rain=left.rain;wind=left.wind;}
        if(right==null)return;
        int begin=left?.frame??0;
        float t=Mathf.Clamp01((float)(localFrame-begin)/Mathf.Max(1,right.frame-begin));
        if(left==null || left.smooth)t=t*t*(3-2*t);
        // 从 23 点到次日 1 点经过午夜。长日夜延时可在中间多排一个时刻。
        hour=Mathf.Repeat(hour+Mathf.DeltaAngle(hour*15,right.hour*15)/15*t,24);
        power=Mathf.Lerp(power,right.power,t);rain=Mathf.Lerp(rain,right.rain,t);wind=Mathf.Lerp(wind,right.wind,t);
    }
}
