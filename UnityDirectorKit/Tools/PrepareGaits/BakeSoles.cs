using System;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Linq;
using CinematicDirector;
using UnityEditor;
using UnityEngine;
using UnityEngine.Animations;
using UnityEngine.Playables;

// Put this file in an Editor folder in a Unity authoring host.
public static class BakeSoles
{
    const int Samples = 96;
    const string Kit = "Packages/com.cinematic.director/Runtime/Resources/";
    static readonly CultureInfo Invariant = CultureInfo.InvariantCulture;

    sealed class Vertex
    {
        public SkinnedMeshRenderer skin;
        public int index;
        public Vector3 world;
        public CastSoleInfluence[] terms;
    }

    sealed class Sole
    {
        public Vertex[] points, candidates;
        public int heel, ball;
        public float length;
        public CastSoleShape Shape => new CastSoleShape { heelIndex = heel, ballIndex = ball,
            points = points.Select(v => new CastSoleVertex { influences = v.terms }).ToArray() };
    }

    // This recipe chooses the two published test rigs. The extraction below only uses the supplied
    // prefab, skeleton mapping, scale, and clips. New hosts can supply their own CastAppearance.
    public static void Run()
    {
        var einar = AssetDatabase.LoadAssetAtPath<CastAppearance>(Kit + "DirectorCastProfiles/Einar.asset");
        var tracks = einar.motions.Where(IsLocomotion).Concat(einar.terrainGaits.Select(g =>
            new CastMotionClip { clip = g.clip, motion = g.motion }));
        var slopes = einar.terrainGaits.ToDictionary(g => g.clip, g => g.slopeDegrees);
        Measure(einar.prefab, einar.skeleton, tracks, einar.scale, einar.forwardOffset, "EinarSoles", slopes);

        var path = Kit + "DirectorCast/Knight.fbx";
        var all = AssetDatabase.LoadAllAssetsAtPath(path).OfType<AnimationClip>().ToArray();
        var source = AssetDatabase.LoadAssetAtPath<GameObject>(path);
        var skeleton = AssetDatabase.LoadAssetAtPath<CastSkeleton>(Kit + "DirectorSkeletons/KayKit.asset");
        var clips = new[] { (CastMotion.Idle,"Idle"), (CastMotion.Walk,"Walking_A"), (CastMotion.Run,"Running_A") };
        Measure(source,skeleton,clips.Select(item => new CastMotionClip {motion=item.Item1,
            clip=all.Single(c=>c.name==item.Item2 || c.name.EndsWith("|"+item.Item2,StringComparison.Ordinal))}),.8f,0,"KnightSoles");
    }

    static bool IsLocomotion(CastMotionClip c) =>
        c.motion == CastMotion.Idle || c.motion == CastMotion.Walk || c.motion == CastMotion.Run;

    public static void Measure(GameObject source,CastSkeleton skeleton,IEnumerable<CastMotionClip> clips,
                               float scale,float yaw,string outputName,IReadOnlyDictionary<AnimationClip,float> slopes = null,
                               string outputFolder = Kit + "DirectorSkeletons")
    {
        var dir = Environment.GetEnvironmentVariable("DIRECTOR_SOLE_AUDIT") ?? "SoleAudit";
        Directory.CreateDirectory(dir);
        var actor = UnityEngine.Object.Instantiate(source);
        actor.transform.localScale *= scale;
        actor.transform.localRotation *= Quaternion.Euler(0,yaw,0);
        var animator = actor.GetComponentInChildren<Animator>();
        if (!animator) animator = actor.AddComponent<Animator>();
        animator.applyRootMotion = false;
        animator.cullingMode = AnimatorCullingMode.AlwaysAnimate;
        var shapes = new Sole[2];
        for (int side = 0; side < 2; side++)
        {
            var ankle = Bone(side == 0 ? HumanBodyBones.LeftFoot : HumanBodyBones.RightFoot);
            var toe = Bone(side == 0 ? HumanBodyBones.LeftToes : HumanBodyBones.RightToes);
            shapes[side] = Extract(actor.transform,ankle,toe);
        }

        var measuredClips = clips.Where(c=>c.clip).GroupBy(c=>c.clip).Select(g=>g.First()).ToArray();
        ExtendRollingSoles(animator, shapes, measuredClips);
        var profile = ScriptableObject.CreateInstance<CastSoleProfile>();
        profile.prefab = source;
        profile.measuredScale = scale;
        profile.left = shapes[0].Shape;
        profile.right = shapes[1].Shape;
        var results = new List<CastSoleTrack>();
        using (var report = File.CreateText(Path.Combine(dir,outputName+".csv")))
        {
            report.WriteLine("clip,side,sample,heelY,ballY,lowestY,heelZ,ballZ,heelSupport,ballSupport,swingMeters,skinMaxErrorM");
            foreach (var item in measuredClips)
            {
                float degrees = 0f;
                if (slopes != null) slopes.TryGetValue(item.clip, out degrees);
                var track = MeasureClip(animator,actor.transform,item,shapes,Mathf.Tan(degrees*Mathf.Deg2Rad),report);
                if (track != null) results.Add(track);
            }
        }
        profile.clips = results.ToArray();
        string path = outputFolder.TrimEnd('/') + "/" + outputName + ".asset";
        var existing = AssetDatabase.LoadAssetAtPath<CastSoleProfile>(path);
        if (existing) { EditorUtility.CopySerialized(profile,existing); UnityEngine.Object.DestroyImmediate(profile); }
        else { AssetDatabase.CreateAsset(profile,path); existing = profile; }
        skeleton.soles = (skeleton.soles ?? Array.Empty<CastSoleProfile>()).Where(s=>s && s.prefab!=source).Append(existing).ToArray();
        EditorUtility.SetDirty(existing);
        EditorUtility.SetDirty(skeleton);
        AssetDatabase.SaveAssets();
        File.WriteAllLines(Path.Combine(dir,outputName+"-vertices.csv"),new[]{"side,point,source,vertex,heel,ball"}.Concat(
            shapes.SelectMany((s,side)=>s.points.Select((v,i)=>string.Join(",",side,i,v.skin.name,v.index,i==s.heel,i==s.ball)))));
        UnityEngine.Object.DestroyImmediate(actor);

        Transform Bone(HumanBodyBones key)
        {
            var binding = skeleton.bones.FirstOrDefault(b=>b.bone==key).path;
            if (!string.IsNullOrEmpty(binding)) return binding.Contains("/") ? actor.transform.Find(binding) :
                actor.GetComponentsInChildren<Transform>(true).Single(t=>t.name==binding);
            return animator.isHuman ? animator.GetBoneTransform(key) : null;
        }
    }

    static Sole Extract(Transform model, Transform ankle, Transform toe)
    {
        if (!ankle || !toe) throw new InvalidDataException("Mark the ankle and toe to measure the shoe longitudinal axis.");
        Vector3 restAnkle=default,restToe=default;
        bool haveAxis=false;
        var candidates = new List<Vertex>();
        foreach (var skin in model.GetComponentsInChildren<SkinnedMeshRenderer>())
        {
            if (!skin.enabled) continue;
            var bones = skin.bones;
            bool[] onFoot = bones.Select(b=>b && (b==ankle || b.IsChildOf(ankle))).ToArray();
            if (!onFoot.Any(on=>on)) continue;
            var src = skin.sharedMesh;
            var weights = src.boneWeights;
            var bind = src.bindposes;
            var sourceVertices = src.vertices;
            int a=Array.IndexOf(bones,ankle),t=Array.IndexOf(bones,toe);
            if (!haveAxis && a>=0 && t>=0)
            {
                restAnkle=skin.transform.TransformPoint(bind[a].inverse.MultiplyPoint3x4(Vector3.zero));
                restToe=skin.transform.TransformPoint(bind[t].inverse.MultiplyPoint3x4(Vector3.zero));
                haveAxis=true;
            }
            for (int i=0; i<weights.Length; i++)
            {
                var w=weights[i];
                if (!onFoot[w.boneIndex0] || w.weight0 < .5f) continue;
                var row = new List<CastSoleInfluence>(4);
                Add(w.boneIndex0,w.weight0);Add(w.boneIndex1,w.weight1);Add(w.boneIndex2,w.weight2);Add(w.boneIndex3,w.weight3);
                candidates.Add(new Vertex {skin=skin,index=i,world=skin.transform.TransformPoint(sourceVertices[i]),terms=row.ToArray()});
                void Add(int j,float weight)
                {
                    if (weight <= 0) return;
                    row.Add(new CastSoleInfluence {bonePath=AnimationUtility.CalculateTransformPath(bones[j],model),
                        boneLocal=bind[j].MultiplyPoint3x4(sourceVertices[i]),weight=weight});
                }
            }
        }
        if (!haveAxis) throw new InvalidDataException("No common ankle + toe bind pose on "+ankle.name);
        if (candidates.Count < 3) throw new InvalidDataException("Shoe has no usable weighted mesh on "+ankle.name);
        Vector3 forward=Vector3.ProjectOnPlane(restToe-restAnkle,Vector3.up).normalized;
        Vector3 right=Vector3.Cross(Vector3.up,forward);
        float Along(Vertex p)=>Vector3.Dot(p.world-restAnkle,forward);
        float Across(Vertex p)=>Vector3.Dot(p.world-restAnkle,right);
        float height=candidates.Min(p=>p.world.y);
        float length=candidates.Max(Along)-candidates.Min(Along);
        // Exclude upper/shin geometry before locating heel and ball along the contact patch.
        var bottom=candidates.Where(p=>p.world.y<=height+.09f*length).ToArray();
        float back=bottom.Min(Along),front=bottom.Max(Along),center=(bottom.Min(Across)+bottom.Max(Across))*.5f;
        Vertex Nearest(float longitudinal) => bottom.OrderBy(p=>Mathf.Abs(Along(p)-Mathf.Lerp(back,front,longitudinal))
            +.35f*Mathf.Abs(Across(p)-center)+1.5f*(p.world.y-height)).First();
        var heel=Nearest(.14f);
        var ball=Nearest(.71f);
        var boundary=new List<Vertex>{heel,ball};
        for (int dz=-1;dz<=1;dz++) for (int dx=-1;dx<=1;dx++)
        {
            Vector3 normal=Vector3.up+.45f*(dx*right+dz*forward);
            boundary.Add(candidates.OrderBy(p=>Vector3.Dot(normal,p.world-restAnkle)).First());
        }
        // Several directions can select the same vertex; keep it once.
        var unique=boundary.Distinct().ToArray();
        Debug.Log($"SOLE {ankle.name} candidates={candidates.Count} span={front-back} markerSeparation={Vector3.Distance(heel.world,ball.world)} axis={forward}");
        return new Sole {points=unique, candidates=candidates.ToArray(),heel=Array.IndexOf(unique,heel),ball=Array.IndexOf(unique,ball),length=front-back};
    }

    // Roll each shoe through the actual animations. Retain a vertex only if it extends the
    // current boundary on a horizontal or inclined support plane by more than 0.5% of sole length.
    static void ExtendRollingSoles(Animator animator, Sole[] soles, CastMotionClip[] clips)
    {
        var directions = new List<Vector3>();
        for (int z=-1; z<=1; z++) for (int x=-1; x<=1; x++)
            directions.Add(new Vector3(.55f*x,1f,.55f*z));
        var groups = soles.Select(sole => sole.candidates.GroupBy(v=>v.skin).ToArray()).ToArray();
        var selected = soles.Select(sole => new List<Vertex>(sole.points)).ToArray();
        var mesh = new Mesh();
        try
        {
            foreach (var item in clips)
            {
                var graph=PlayableGraph.Create("Sample rolling sole outline");
                try
                {
                    graph.SetTimeUpdateMode(DirectorUpdateMode.Manual);
                    var playable=AnimationClipPlayable.Create(graph,item.clip);
                    playable.SetApplyFootIK(false); playable.SetSpeed(0);
                    AnimationPlayableOutput.Create(graph,"outline",animator).SetSourcePlayable(playable);
                    graph.Play();
                    for(int f=0;f<Samples;f++)
                    {
                        playable.SetTime(item.clip.length*(double)f/Samples);graph.Evaluate(0);
                        for(int side=0;side<2;side++)
                        {
                            foreach (var group in groups[side])
                            {
                                var skin=group.Key;
                                skin.BakeMesh(mesh,true);var vertices=mesh.vertices;
                                var world=skin.transform.localToWorldMatrix;
                                foreach (var v in group) v.world=world.MultiplyPoint3x4(vertices[v.index]);
                            }
                            foreach (var direction in directions)
                            {
                                float bound=float.PositiveInfinity,lowest=float.PositiveInfinity;
                                foreach(var v in selected[side])bound=Mathf.Min(bound,Vector3.Dot(direction,v.world));
                                Vertex extreme=null;
                                foreach(var v in soles[side].candidates)
                                {
                                    float projected=Vector3.Dot(direction,v.world);
                                    if(projected<lowest){lowest=projected;extreme=v;}
                                }
                                if (bound-lowest>.005f*soles[side].length)selected[side].Add(extreme);
                            }
                        }
                    }
                }
                finally { graph.Destroy(); }
            }
        }
        finally { UnityEngine.Object.DestroyImmediate(mesh); }
        for (int s=0; s<2; s++) soles[s].points=selected[s].ToArray();
    }

    static CastSoleTrack MeasureClip(Animator animator,Transform model,CastMotionClip item,Sole[] soles,float slope,StreamWriter report)
    {
        var graph=PlayableGraph.Create("Measure four shoe contacts");
        var mesh=new Mesh();
        var raw=new Vector3[2,Samples,3];
        var lowOnPlane=new float[2,Samples];
        var error=new float[2,Samples];
        var skins=soles.SelectMany(s=>s.points).Select(v=>v.skin).Distinct().ToArray();
        var located=new Dictionary<SkinnedMeshRenderer,Vector3[]>();
        try
        {
            graph.SetTimeUpdateMode(DirectorUpdateMode.Manual);
            var playable=AnimationClipPlayable.Create(graph,item.clip);
            playable.SetApplyFootIK(false);playable.SetSpeed(0);
            AnimationPlayableOutput.Create(graph,"sole",animator).SetSourcePlayable(playable);
            graph.Play();
            for (int f=0;f<Samples;f++)
            {
                playable.SetTime(item.clip.length*(double)f/Samples);graph.Evaluate(0);
                foreach (var skin in skins) {skin.BakeMesh(mesh,true);located[skin]=mesh.vertices;}
                for (int side=0;side<2;side++)
                {
                    var sole=soles[side];
                    float lowest=float.PositiveInfinity,plane=float.PositiveInfinity;
                    for (int j=0;j<sole.points.Length;j++)
                    {
                        var v=sole.points[j];
                        var world=v.skin.transform.TransformPoint(located[v.skin][v.index]);
                        var predicted=Vector3.zero;
                        foreach(var t in v.terms) predicted+=t.weight*model.Find(t.bonePath).TransformPoint(t.boneLocal);
                        error[side,f]=Mathf.Max(error[side,f],Vector3.Distance(world,predicted));
                        lowest=Mathf.Min(lowest,world.y);
                        plane=Mathf.Min(plane,world.y-slope*world.z);
                        if(j==sole.heel)raw[side,f,0]=world;
                        if(j==sole.ball)raw[side,f,1]=world;
                    }
                    raw[side,f,2]=Vector3.up*lowest;
                    lowOnPlane[side,f]=plane;
                }
            }
        }
        finally {graph.Destroy();UnityEngine.Object.DestroyImmediate(mesh);}


        var track=new CastSoleTrack{clip=item.clip,left=new CastSoleFrame[Samples],right=new CastSoleFrame[Samples]};
        float stride=0;
        for(int side=0;side<2;side++)
        {
            var frames=side==0?track.left:track.right;
            var range=Enumerable.Range(0,Samples).Select(f=>raw[side,f,0].z).ToArray();
            float sweep=range.Max()-range.Min();stride=Mathf.Max(stride,sweep);
            // Remove the registered grade before estimating stance: feet on adjacent steps can be at different heights.
            // For planted feet the in-place sole travels backward. The low decile rejects one-frame retarget outliers.
            var stance=new List<float>();
            for(int i=0;i<Samples;i++)
            {
                int before=(i+Samples-1)%Samples,after=(i+1)%Samples;
                float dz=raw[side,after,0].z+raw[side,after,1].z-raw[side,before,0].z-raw[side,before,1].z;
                if(item.motion==CastMotion.Idle || dz<0f)stance.Add(lowOnPlane[side,i]);
            }
            if(stance.Count<2)return null;
            stance.Sort();float floor=stance[Mathf.FloorToInt((stance.Count-1)*.10f)];
            for(int f=0;f<Samples;f++)
            {
                float Support(int marker)
                {
                    var point=raw[side,f,marker];
                    float h=point.y-slope*point.z-floor;
                    float height=1f-Mathf.SmoothStep(0,1,Mathf.InverseLerp(.055f*soles[side].length,.305f*soles[side].length,h));
                    if(item.motion==CastMotion.Idle)return height;
                    int before=(f+Samples-1)%Samples,after=(f+1)%Samples;
                    float sweepPerCycle=(raw[side,after,marker].z-raw[side,before,marker].z)*(.5f*Samples);
                    float forwardSwing=Mathf.SmoothStep(0,1,Mathf.InverseLerp(.1f*sweep,.8f*sweep,sweepPerCycle));
                    return height*(1f-forwardSwing);
                }
                var frame=new CastSoleFrame{heel=Support(0),ball=Support(1),clearanceMeters=Mathf.Max(0,lowOnPlane[side,f]-floor)};
                frames[f]=frame;
                report.WriteLine(string.Join(",",item.clip.name,side,f,N(raw[side,f,0].y),N(raw[side,f,1].y),
                    N(raw[side,f,2].y),N(raw[side,f,0].z),N(raw[side,f,1].z),N(frame.heel),N(frame.ball),N(frame.clearanceMeters),N(error[side,f])));
            }
        }
        // No inferred walking phase when the supplied clip has essentially no stride on this rig.
        if(item.motion!=CastMotion.Idle && stride<.1f*Mathf.Min(soles[0].length,soles[1].length))return null;
        return track;
    }

    static string N(float value)=>value.ToString("G9",Invariant);
}
