using System;
using System.Globalization;
using System.IO;
using UnityEngine;

namespace SkillStudio
{
    public static class SkillProbe
    {
        // In batch runs the test driver receives the validated local URL.
        // Interactive sessions use Application.OpenURL instead.
        public static async void Exchange()
        {
            try{
                var dir=Directory.GetParent(Application.dataPath).FullName;
                int port=int.Parse(Environment.GetEnvironmentVariable("SKILL_PORT"));
                using(var timeout=new System.Threading.CancellationTokenSource(TimeSpan.FromMinutes(2))){
                    var result=await SkillWorkbench.EditAsync(File.ReadAllText(Path.Combine(dir,"input.json")),
                        timeout.Token,url=>File.WriteAllText(Path.Combine(dir,"session.url"),url),port);
                    File.WriteAllText(Path.Combine(dir,"project.json"),result);
                }
                Run();
                UnityEditor.EditorApplication.Exit(0);
            }catch(Exception e){
                Debug.LogException(e);
                UnityEditor.EditorApplication.Exit(1);
            }
        }

        public static void Run()
        {
            var dir=Directory.GetParent(Application.dataPath).FullName;
            using(var rt=new SkillRuntime(File.ReadAllText(Path.Combine(dir,"project.json"))))
            using(var output=new StreamWriter(Path.Combine(dir,"unity.csv"),false))
            {
                var socket=new Vector3(2.25f,1.35f,.35f);
                var firstSocket=SkillRuntime.Point.FromWorld(socket);
                var thirdSocket=SkillRuntime.Point.FromWorld(new Vector3(2.1f,1.74f,.5f));
                rt.Sample(.6,socket,new[]{firstSocket,firstSocket,thirdSocket});
                if(rt.ShotCount!=3||Vector3.Distance(rt.GetShot(2).pos.World,thirdSocket.World)>.00001f)
                    throw new InvalidDataException("Per-shot socket mismatch");
                for(int index=0;index<=rt.Fps*3;index++)
                {
                    rt.Sample((double)index/rt.Fps,socket);
                    int live=0,active=0,stacks=0,immune=0;
                    Vector3 first=Vector3.zero;
                    for(int j=0;j<rt.ShotCount;j++){
                        var shot=rt.GetShot(j);
                        if(shot.ended!=0)continue;
                        if(live++==0)first=shot.pos.World;
                        if(shot.trailCount!=0&&Vector3.Distance(rt.GetTrailPoint(j,shot.trailCount-1).World,shot.pos.World)>.00001f)
                            throw new InvalidDataException("Detached trail");
                    }
                    for(int j=0;j<rt.StatusCount;j++){
                        var status=rt.GetStatus(j);
                        active+=status.active;
                        stacks+=status.stacks;
                    }
                    for(int j=0;j<rt.ContactCount;j++)immune+=rt.GetContact(j).immune;
                    var p=SkillRuntime.Point.FromWorld(first);
                    var moving=rt.Motion[1];
                    output.WriteLine(string.Format(CultureInfo.InvariantCulture,
                        "{0},{1},{2},{3},{4},{5},{6},{7},{8:R},{9:R},{10:R},{11:R},{12:R},{13:R},{14:R},{15:R}",
                        index,live,rt.ShotCount-live,rt.ContactCount,immune,rt.StatusCount,stacks,active,
                        p.x,p.y,p.z,rt.ContactCount>0?rt.GetContact(0).time:0,rt.StatusCount>0?rt.GetStatus(0).end:0,
                        moving.pos.z,moving.velocity.z,moving.distance));
                }
                Debug.Log("SKILL_UNITY_OK frames="+(rt.Fps*3+1)+" contacts="+rt.ContactCount);
            }
        }
    }
}
