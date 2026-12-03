using System;
using System.Collections.Generic;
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
