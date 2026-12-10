using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using CinematicDirector;
using UnityEngine;

// A standalone SDK consumer. Set DIRECTOR_SOLE_AUDIT to the directory written by BakeSoles.
public sealed class SoleProfileProbe : MonoBehaviour
{
    [Serializable] sealed class Result
    {
        public string graphics;
        public int poses, visibleVerticesCompared, unknownFullBodyClips, partialWeights;
        public float maxSkinGapMeters, maxSeekDifference;
        public bool unknownAppearanceSkipped;
    }

    void Start()
    {
        string dir=Environment.GetEnvironmentVariable("DIRECTOR_SOLE_AUDIT");
        try
        {
            var result=new Result{graphics=SystemInfo.graphicsDeviceType.ToString()};
            using(var cast=new CastWorkbench(transform))
            {
                var guest=Instantiate(Resources.Load<CastAppearance>("DirectorCastProfiles/Einar"));
                guest.appearanceId="unmarked";guest.skeleton=null;cast.RegisterAppearance(guest);
                var doc=new CastData();
                foreach(var style in new[]{"Einar","Knight","unmarked"})
                {
                    var a=new CastActorData{id=style,label=style,appearance=style,team=-1};
                    a.route.Add(new CastWaypoint{seconds=3f,position=Vector3.forward*4f});
                    a.cues.Add(new CastCue{motion=CastMotion.Strike,seconds=1,duration=1});
                    doc.actors.Add(a);
                }
                cast.Rebuild(doc);
                var names=new[]{"EinarSoles","KnightSoles"};
                for(int i=0;i<2;i++)
                {
                    var actor=cast.Performers[i];
                    Require(actor.HasFootingProfile,"Missing profile "+names[i]);
                    var vertices=File.ReadAllLines(Path.Combine(dir,names[i]+"-vertices.csv")).Skip(1).
                        Select(row=>row.Split(',')).ToArray();
                    var buffer=new Mesh();
                    var prior=new Dictionary<int,List<Vector3>>();
                    for(int pass=0;pass<2;pass++)for(int j=0;j<=72;j++)
                    {
                        int f=pass==0?j:72-j;
                        cast.Evaluate(f/24f,p=>0f);
                        var all=new List<Vector3>();
                        for(int side=0;side<2;side++)
                        {
                            var limb=side==0?CastLimb.LeftFoot:CastLimb.RightFoot;
                            bool available=actor.TryFootSupport(limb,out var support);
                            if(f==36) { Require(!available,"Unmarked mid-strike should release the foot");result.unknownFullBodyClips++; }
                            if(f==25 && available && support.trackedWeight>0 && support.trackedWeight<1)result.partialWeights++;
                            if(available)all.Add(new Vector3(support.heelWeight,support.ballWeight,support.swingClearanceMeters));
                            else all.Add(Vector3.zero);
                            var rows=vertices.Where(r=>int.Parse(r[0])==side).ToArray();
                            Require(actor.FootSurfacePointCount(limb)==rows.Length,"Wrong shoe boundary");
                            foreach(var row in rows)
                            {
                                int index=int.Parse(row[1]);
                                var world=actor.FootSurfacePoint(limb,index);
                                all.Add(world);
                                if(available && row[4]=="True")Require(Vector3.Distance(world,support.heel)<1e-6f,"Heel mismatch");
                                if(available && row[5]=="True")Require(Vector3.Distance(world,support.ball)<1e-6f,"Ball mismatch");
                            }
                            if(pass==0 && f%12==0)
                            {
                                foreach(var group in rows.GroupBy(r=>r[2]))
                                {
                                    var skin=actor.Root.GetComponentsInChildren<SkinnedMeshRenderer>().Single(s=>s.name==group.Key);
                                    skin.BakeMesh(buffer,true);var actual=buffer.vertices;
                                    foreach(var row in group)
                                    {
                                        var point=skin.transform.TransformPoint(actual[int.Parse(row[3])]);
                                        result.maxSkinGapMeters=Mathf.Max(result.maxSkinGapMeters,
                                            Vector3.Distance(point,actor.FootSurfacePoint(limb,int.Parse(row[1]))));
                                        result.visibleVerticesCompared++;
                                    }
                                }
                            }
                        }
                        if(pass==0)prior.Add(f,all);
                        else for(int n=0;n<all.Count;n++)result.maxSeekDifference=Mathf.Max(result.maxSeekDifference,(all[n]-prior[f][n]).magnitude);
                        result.poses++;
                    }
                    Destroy(buffer);
                }
                var unknown=cast.Performers[2];
                result.unknownAppearanceSkipped=!unknown.HasFootingProfile && !unknown.TryFootSupport(CastLimb.LeftFoot,out _);
                Require(result.unknownAppearanceSkipped && result.unknownFullBodyClips==8 && result.partialWeights==8,"Transition coverage");
                Require(result.maxSkinGapMeters<.00001f && result.maxSeekDifference<.00001f,"Visible shoe or reverse sample changed");
                Destroy(guest);
            }
            File.WriteAllText(Path.Combine(dir,"player.json"),JsonUtility.ToJson(result,true));Application.Quit(0);
        }
        catch(Exception error) {File.WriteAllText(Path.Combine(dir,"player-error.txt"),error.ToString());Debug.LogException(error);Application.Quit(1);}
    }

    static void Require(bool value,string message) { if(!value)throw new InvalidDataException(message); }
}
