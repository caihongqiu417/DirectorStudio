// 与实际 Assets/Runtime/WeatherPerformance.cs 一起用 Roslyn csc 编译。独立进程只替换 Unity 的值类型和场景容器。
using System;
using System.Collections.Generic;
using UnityEngine;

namespace UnityEngine {
    public struct Vector4 {
        public float x,y,z,w;
        public Vector4(float x,float y,float z,float w){this.x=x;this.y=y;this.z=z;this.w=w;}
    }
    public static class Mathf {
        public static float Clamp01(float t)=>Math.Min(1,Math.Max(0,t));
        public static float Lerp(float a,float b,float t)=>a+(b-a)*Clamp01(t);
        public static int Max(int a,int b)=>Math.Max(a,b);
        public static float Repeat(float a,float b)=>a-(float)Math.Floor(a/b)*b;
        public static float DeltaAngle(float a,float b){float d=Repeat(b-a,360);return d>180?d-360:d;}
    }
}
public sealed class StageSettings {public float wind,hour,intensity,rain;public List<WeatherKey> weatherKeys=new List<WeatherKey>();}
public sealed class StageCue {public int frame;public StageSettings settings;}
public sealed class DirectorProject {
    public int fps=24;public StageSettings stage=new StageSettings();public List<StageCue> stageCues=new List<StageCue>();
    public StageSettings StageAt(int frame){
        StageCue active=null;foreach(var c in stageCues)if(c.frame<=frame && (active==null||c.frame>=active.frame))active=c;
        return active==null?stage:active.settings;
    }
}
public static class WeatherPhaseChecks {
    static WeatherKey K(int frame,float wind,bool smooth=true)=>new WeatherKey{frame=frame,wind=wind,smooth=smooth};
    static void Match(string label,double actual,double expected,double tol=1e-6){
        if(Math.Abs(actual-expected)>tol)throw new Exception(label+" got "+actual+" expected "+expected);
        Console.WriteLine(label+" "+actual.ToString("R",System.Globalization.CultureInfo.InvariantCulture));
    }
    static double Partial(double u,double from,double to,bool smooth)
        =>from*u+(to-from)*(smooth?u*u*u*(1-.5*u):.5*u*u);
    public static void Main(){
        var p=new DirectorProject();p.stage.wind=.2f;Match("constant",WeatherPerformance.SeaPhase(p,120),2.5);
        p.stage.weatherKeys.Add(K(24,1));Match("implicit first smooth, quarter segment",WeatherPerformance.SeaPhase(p,6),.3*.25+Partial(.25,.2,1,true));
        p.stage.weatherKeys.Clear();p.stage.weatherKeys.AddRange(new[]{K(48,.2f),K(24,.8f,false),K(0,.2f,true),K(24,.05f)});
        Match("unordered, duplicate, symmetric",WeatherPerformance.SeaPhase(p,48),1.6);
        Match("hold last",WeatherPerformance.SeaPhase(p,72),2.1);
        var c=WeatherPerformance.SeaShutterWind(p,7,.75f);
        double u=.71,du=.75*u/24,inside=(.3+c.x+u*(c.y/2+u*(c.z/3+u*c.w/4)))*du;
        double st=7d/24,expected=.3*du+Partial(st+du,.2,.8,true)-Partial(st,.2,.8,true);
        Match("cubic shutter partial",inside,expected);
        c=WeatherPerformance.SeaShutterWind(p,32,.6f);
        Match("linear shutter wind",c.x+.37*c.y,.8-(8+.6*.37)/24*.6);
        p.stage.weatherKeys.Clear();p.stage.weatherKeys.AddRange(new[]{K(0,1,false),K(2400,1,false),K(2424,0,false)});
        Match("late ramp opens",WeatherPerformance.SeaPhase(p,2400),130,2e-5);
        Match("late ramp closes",WeatherPerformance.SeaPhase(p,2424),130.8,2e-5);
        for(int i=2400;i<2424;i++)if(WeatherPerformance.SeaPhase(p,i+1)<=WeatherPerformance.SeaPhase(p,i))throw new Exception("backwards");
        p.stageCues.Add(new StageCue{frame=72,settings=new StageSettings{wind=.6f}});
        var newSet=new StageSettings{wind=.6f};newSet.weatherKeys.AddRange(new[]{K(0,.9f,false),K(24,.1f)});
        p.stageCues.Add(new StageCue{frame=24,settings=newSet});
        Match("cut carries previous phase",WeatherPerformance.SeaPhase(p,24),1.3);
        Match("new local weather",WeatherPerformance.SeaPhase(p,48),2.1);
        Match("second cut and hold",WeatherPerformance.SeaPhase(p,96),3.4);
        p.stageCues.Add(new StageCue{frame=0,settings=new StageSettings{wind=0}});
        Match("cue at zero overrides original",WeatherPerformance.SeaPhase(p,24),.3);
        p.stageCues.Add(new StageCue{frame=24,settings=new StageSettings{wind=.55f}});
        Match("duplicate stage uses last",WeatherPerformance.SeaPhase(p,48),1.15);
        Console.WriteLine("PASS");
    }
}
