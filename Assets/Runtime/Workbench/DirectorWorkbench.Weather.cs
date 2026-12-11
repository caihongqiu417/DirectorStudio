using System.Collections.Generic;
using System.Linq;
using UnityEngine;

public sealed partial class DirectorWorkbench
{
    bool weatherOpen;
    StageSettings weatherStage;
    int weatherFrame;

    void WeatherInspector(DirectorDeskColumn c,StageSettings s,int start)
    {
        if(B(c.Row(29),"日照与风雨动效 · "+(s.weatherKeys?.Count??0)+" 帧",weatherOpen))weatherOpen=!weatherOpen;
        if(!weatherOpen)return;
        if(P.StageAt(Frame)!=s){Small(c,"请先在时间线上选中这段布景。");return;}
        int local=Frame-start;
        if(weatherStage!=s||weatherFrame!=local){
            weatherStage=s;weatherFrame=local;
            foreach(string field in new[]{"weatherHour","weatherSun","weatherRain","weatherWind"})m_Drafts.Remove(field);
        }
        WeatherPerformance.Sample(s,local,out float hour,out float power,out float rain,out float wind);
        var key=s.weatherKeys?.Find(k=>k.frame==local);
        Small(c,"场次帧 "+Frame+" · 此布景内第 "+local+" 帧");
        var row=c.Row(45);Num(Part(row,0,2),"weatherHour","时刻 / 小时",hour);Num(Part(row,1,2),"weatherSun","日照倍率",power);
        row=c.Row(45);Num(Part(row,0,2),"weatherRain","雨量 0–1",rain);Num(Part(row,1,2),"weatherWind","风力 0–1",wind);
        if(B(c.Row(30),key==null?"在此帧记录气氛":"更新气氛关键帧",false,true)){
            if(m_Invalid.Count>0){Remember("请检查 "+m_Invalid[0]);return;}
            Commit("记录第 "+Frame+" 帧的日照与风雨",()=>{
                if(s.weatherKeys==null)s.weatherKeys=new List<WeatherKey>();
                if(key==null){key=new WeatherKey{frame=local};s.weatherKeys.Add(key);}
                key.hour=F("weatherHour",hour,0,24);key.power=F("weatherSun",power,0,8);
                key.rain=F("weatherRain",rain,0,1);key.wind=F("weatherWind",wind,0,1);
            });
        }
        if(key!=null && B(c.Row(25),key.smooth?"到下一帧 · 缓入缓出":"到下一帧 · 匀速",key.smooth))Commit("切换气氛插值",()=>key.smooth=!key.smooth);
        if(s.weatherKeys!=null)foreach(var k in s.weatherKeys.OrderBy(x=>x.frame).ToArray()){
            if(B(c.Row(24),(start+k.frame)+" f    "+k.hour.ToString("0.#")+" 时　雨 "+k.rain.ToString("0.##"),k==key))m_App.Seek(start+k.frame);
        }
        if(key!=null&&B(c.Row(25),"移除此气氛关键帧"))Commit("移除气氛关键帧",()=>s.weatherKeys.Remove(key));
    }
}
