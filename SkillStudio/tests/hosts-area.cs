using System;
using System.Text.Json;
using SkillStudio;

// Only these two engine facilities are substituted. SkillRuntime.cs, its
// struct layouts and the P/Invoke calls use the production implementation.
namespace UnityEngine
{
    public readonly record struct Vector3(float x,float y,float z);
    public static class JsonUtility
    {
        public static T FromJson<T>(string json)=>JsonSerializer.Deserialize<T>(json,
            new JsonSerializerOptions {IncludeFields=true});
    }
}

static class HostArea
{
    static object Actor(int id,int team,double x,double z,bool immune=false)=>new {
        id,team,immune,pos=new {x,y=0,z},velocity=new {x=0,y=0,z=0},radius=.4,height=1.7
    };
    static string Project(string pattern,string effect)
    {
        var local=pattern=="sweep"||pattern=="field";
        return JsonSerializer.Serialize(new {
            format="skillstudio/project@1",fps=24,aim=new {x=0,y=0,z=4},
            skills=new[]{new {
                pattern,effect,action="sweep",path="line",target=local?"self":"enemy",sort="nearest",
                release=.5,interval=.25,count=2,stacks=2,range=10,speed=5,radius=.1,area=2.6,duration=1,trail=.5
            }},
            actors=new[]{Actor(1,0,0,0),Actor(7,1,0,2),Actor(9,1,0,-2),Actor(11,0,0,1),Actor(13,1,1,1,true)}
        },new JsonSerializerOptions{DefaultIgnoreCondition=System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull});
    }
    static void Main()
    {
        var hand=new UnityEngine.Vector3(0,1,0);
        foreach(string pattern in new string[]{null,"flight"}){
            using var old=new SkillRuntime(Project(pattern,"freeze"));
            old.Sample(.5,hand);
            if(old.ShotCount!=1||old.ContactCount!=0)throw new Exception("Legacy flight mismatch");
        }
        foreach(var (pattern,effect) in new[]{("sweep","freeze"),("field","freeze"),("field","haste")}){
            using var host=new SkillRuntime(Project(pattern,effect));
            bool haste=effect=="haste";
            int targets=haste||pattern=="sweep"?1:2,contacts=haste?1:targets+1;
            for(int f=0;f<=48;f++){
                host.Sample((double)f/host.Fps,hand);
                int pulses=f<12?0:f<18?1:2;
                if(host.ShotCount!=0||host.ContactCount!=pulses*contacts||
                   host.StatusCount!=(pulses>0&&f<42?targets:0))throw new Exception($"Frame {f} counts");
                for(int i=0;i<host.StatusCount;i++){
                    var status=host.GetStatus(i);
                    if(status.target!=(haste?1:i==0?7:9)||status.effect!=(haste?4:0)||
                       status.stacks!=pulses||status.active!=(pulses==2?1:0))
                        throw new Exception($"Frame {f} status");
                }
            }
        }
        Console.WriteLine("Unity C# adapter and P/Invoke: 3 cases x 49 frames passed");
    }
}
