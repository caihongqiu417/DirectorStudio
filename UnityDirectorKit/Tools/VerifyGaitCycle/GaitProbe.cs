using System;
using System.Collections;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using CinematicDirector;
using UnityEngine;
using UnityEngine.Animations;
using UnityEngine.Playables;

public sealed class GaitProbe : MonoBehaviour
{
    static readonly HumanBodyBones[] bones={HumanBodyBones.Hips,HumanBodyBones.LeftUpperLeg,HumanBodyBones.LeftLowerLeg,HumanBodyBones.LeftFoot,HumanBodyBones.LeftToes,HumanBodyBones.RightUpperLeg,HumanBodyBones.RightLowerLeg,HumanBodyBones.RightFoot,HumanBodyBones.RightToes};
    [Serializable] public class Motion { public string name; public float seconds,fps; }
    [Serializable] public class Rig
    {
        public string actor; public bool animatorIsHuman,hasLeftSole,hasRightSole;
        public List<string> targetBoneNames=new List<string>(); public List<Motion> availableClips=new List<Motion>();
        public float measuredLeftLegMeters,measuredRightLegMeters;
        public Vector3 constructedModelScale,ankleLossyScale;
    }
    [Serializable] public class Source
    {
        public string file; public int frames,joints; public float secondsPerFrame,duration,restLeftLegUnits,restRightLegUnits;
        public Vector3 rootDisplacementUnits,leftAnkleDisplacementUnits,rightAnkleDisplacementUnits;
    }
    [Serializable] public class Report { public string unity,graphics; public List<Rig> rigs=new List<Rig>(); public List<Source> sources=new List<Source>(); }
    string output;
    static Vector3 Bone(CastPerformer actor,HumanBodyBones role)
    {
        if (!actor.TryBone(role,out var node)) throw new Exception("Missing "+role);
        return node.position;
    }
    static string N(float value)=>value.ToString("G9",CultureInfo.InvariantCulture);
    static string XYZ(Vector3 v)=>N(v.x)+","+N(v.y)+","+N(v.z);
    IEnumerator Start()
    {
        yield return null;
        try
        {
            output=Environment.GetEnvironmentVariable("GAIT_OUTPUT");
            var report=new Report {unity=Application.unityVersion,graphics=SystemInfo.graphicsDeviceType.ToString()};
            using (var cast=new CastWorkbench(transform))
            {
                foreach(string style in new[]{"Knight","Einar"})report.rigs.Add(MeasureRig(cast,style));
            }
            string motionDir=Environment.GetEnvironmentVariable("GAIT_BVH");
            foreach(string file in new[]{"82_08.bvh","36_28.bvh"})report.sources.Add(MeasureBvh(Path.Combine(motionDir,file)));
            File.WriteAllText(Path.Combine(output,"player.json"),JsonUtility.ToJson(report,true)); Application.Quit(0);
        }
        catch(Exception e){Debug.LogException(e);Application.Quit(1);}
    }
    Rig MeasureRig(CastWorkbench cast,string style)
    {
        var data=new CastData(); var def=new CastActorData{id="gait-"+style,label=style,appearance=style,start=Vector3.zero};
        def.route.Add(new CastWaypoint{seconds=1.5f,position=new Vector3(0,0,2.25f)}); data.actors.Add(def);cast.Rebuild(data);
        var actor=cast.Performers[0]; var animator=actor.Root.GetComponentInChildren<Animator>();
        var rig=new Rig{actor=style,animatorIsHuman=animator.isHuman};
        foreach(var role in bones){if(!actor.TryBone(role,out var node))throw new Exception(role.ToString());rig.targetBoneNames.Add(role+"="+node.name);}
        rig.constructedModelScale=actor.Root.GetChild(0).localScale;
        actor.TryBone(HumanBodyBones.LeftFoot,out var foot);rig.ankleLossyScale=foot.lossyScale;
        rig.measuredLeftLegMeters=Vector3.Distance(Bone(actor,bones[1]),Bone(actor,bones[2]))+Vector3.Distance(Bone(actor,bones[2]),Bone(actor,bones[3]));
        rig.measuredRightLegMeters=Vector3.Distance(Bone(actor,bones[5]),Bone(actor,bones[6]))+Vector3.Distance(Bone(actor,bones[6]),Bone(actor,bones[7]));
        rig.hasLeftSole=actor.TryContactPoint(CastLimb.LeftFoot,out _);rig.hasRightSole=actor.TryContactPoint(CastLimb.RightFoot,out _);
        var profile=Resources.Load<CastAppearance>("DirectorCastProfiles/"+style);
        var clips=profile?profile.motions.Select(x=>x.clip).Where(x=>x).ToArray():Resources.LoadAll<AnimationClip>("DirectorCast/"+style).Where(c=>!c.name.StartsWith("__preview__")).ToArray();
        foreach(var c in clips)rig.availableClips.Add(new Motion{name=c.name,seconds=c.length,fps=c.frameRate});
        using(var writer=File.CreateText(Path.Combine(output,style+"-native.csv")))
        {
            writer.WriteLine("frame,t,rootX,rootY,rootZ,pelvisX,pelvisY,pelvisZ,leftSoleX,leftSoleY,leftSoleZ,rightSoleX,rightSoleY,rightSoleZ");
            for(int i=0;i<=36;i++)
            {
                float t=i/24f;cast.Evaluate(t,p=>0f);
                if (!actor.TryContactPoint(CastLimb.LeftFoot,out var left)||!actor.TryContactPoint(CastLimb.RightFoot,out var right))throw new Exception("Foot anchor missing");
                writer.WriteLine(i+","+N(t)+","+XYZ(actor.Root.position)+","+XYZ(Bone(actor,bones[0]))+","+XYZ(left)+","+XYZ(right));
            }
        }
        var walk=profile?profile.motions.First(m=>m.motion==CastMotion.Walk).clip:clips.First(c=>c.name=="Walking_A"||c.name.EndsWith("|Walking_A"));
        MeasureWalkCycle(actor,animator,walk,style);
        return rig;
    }

    void MeasureWalkCycle(CastPerformer actor,Animator animator,AnimationClip clip,string style)
    {
        // The normal runtime already applied the profile scale, model facing and shoe calibration to this instance.
        // Freeze the stage root, sample this isolated walk clip from the same Animator and read the normal world-space shoe points.
        actor.Root.SetPositionAndRotation(Vector3.zero,Quaternion.identity);
        var graph=PlayableGraph.Create("Unmixed "+clip.name);
        graph.SetTimeUpdateMode(DirectorUpdateMode.Manual);
        try
        {
            var player=AnimationClipPlayable.Create(graph,clip);player.SetApplyFootIK(false);player.SetSpeed(0);
            AnimationPlayableOutput.Create(graph,"Pure walking",animator).SetSourcePlayable(player);graph.Play();
            using(var writer=File.CreateText(Path.Combine(output,style+"-cycle.csv")))
            {
                writer.WriteLine("phase,t,leftSoleX,leftSoleY,leftSoleZ,rightSoleX,rightSoleY,rightSoleZ");
                for(int i=0;i<=240;i++)
                {
                    float phase=i/240f;
                    player.SetTime(phase*clip.length);graph.Evaluate(0);
                    if(!actor.TryContactPoint(CastLimb.LeftFoot,out var left)||!actor.TryContactPoint(CastLimb.RightFoot,out var right))throw new Exception("Missing shoe anchor");
                    writer.WriteLine(N(phase)+","+N(phase*clip.length)+","+XYZ(left)+","+XYZ(right));
                }
            }
        }
        finally{graph.Destroy();}
    }
    Source MeasureBvh(string file)
    {
        var clip=BvhClip.Parse(File.ReadAllText(file));int n=clip.Names.Length;
        var local=new Quaternion[n];var world=new Quaternion[n];var delta=new Vector3[n];var pos=new Vector3[n];
        int[] ids=new[]{"root","lfemur","ltibia","lfoot","ltoes","rfemur","rtibia","rfoot","rtoes"}.Select(name=>Array.IndexOf(clip.Names,name)).ToArray();
        var report=new Source{file=Path.GetFileName(file),frames=clip.FrameCount,joints=n,secondsPerFrame=clip.FrameTime,duration=clip.Duration};
        for(int i=0;i<n;i++)pos[i]=clip.Offsets[i]+(clip.Parents[i]<0?Vector3.zero:pos[clip.Parents[i]]);
        report.restLeftLegUnits=Vector3.Distance(pos[ids[1]],pos[ids[2]])+Vector3.Distance(pos[ids[2]],pos[ids[3]]);
        report.restRightLegUnits=Vector3.Distance(pos[ids[5]],pos[ids[6]])+Vector3.Distance(pos[ids[6]],pos[ids[7]]);
        Vector3 root0=default,left0=default,right0=default;
        using(var writer=File.CreateText(Path.Combine(output,Path.GetFileNameWithoutExtension(file)+"-source.csv")))
        {
            writer.WriteLine("frame,t,rootX,rootY,rootZ,leftAnkleX,leftAnkleY,leftAnkleZ,leftToeX,leftToeY,leftToeZ,rightAnkleX,rightAnkleY,rightAnkleZ,rightToeX,rightToeY,rightToeZ");
            for(int f=0;f<clip.FrameCount;f++)
            {
                float t=f*clip.FrameTime;clip.Sample(t,local,delta);
                for(int j=0;j<n;j++)
                {
                    int parent=clip.Parents[j];Vector3 offset=clip.Offsets[j]+delta[j];
                    pos[j]=parent<0?offset:pos[parent]+world[parent]*offset;
                    world[j]=parent<0?local[j]:world[parent]*local[j];
                }
                if(f==0){root0=pos[ids[0]];left0=pos[ids[3]];right0=pos[ids[7]];}
                writer.WriteLine(f+","+N(t)+","+XYZ(pos[ids[0]])+","+XYZ(pos[ids[3]])+","+XYZ(pos[ids[4]])+","+XYZ(pos[ids[7]])+","+XYZ(pos[ids[8]]));
            }
        }
        report.rootDisplacementUnits=pos[ids[0]]-root0;report.leftAnkleDisplacementUnits=pos[ids[3]]-left0;report.rightAnkleDisplacementUnits=pos[ids[7]]-right0;
        return report;
    }
}
