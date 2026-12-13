using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using UnityEngine;

// Compiled into a private Player only. Every package goes through the app's own
// asynchronous unpack, resource check, ProjectFiles.Read and SetProject.
public sealed partial class ReadbackProbe : MonoBehaviour
{
    [Serializable] public class Job {
        public string file, label, prop;
        public int release;
        public int[] lengths;
        public float moveZ;
        public bool controls, single, windows, relax, surfaces, append, skeleton;
    }
    [Serializable] public class Queue { public Job[] jobs; }
    [Serializable] public class Palm {
        public string actor, hand;
        public Vector3 palm, wrist;
        public Quaternion rotation, forearm, relative;
        public float bend;
    }
    [Serializable] public class Row {
        public int tick;
        public Vector3 position, scale, authored;
        public Quaternion rotation, authoredRotation;
        public string owner, description;
        public bool contact, reachable;
        public bool gripApplied, skinCalibrated;
        public Vector3 palmSurface, propSurface;
        public float surfaceGap;
        public Palm[] hands;
    }
    [Serializable] public class Sample {
        public string label, prop, cue, giver, receiver, giverHand, receiverHand;
        public int fps, duration, frame, carryEnd, release, keys, approach, retreat;
        public bool miss;
        public Vector3 receiverPosition;
        public List<Row> forward = new List<Row>(), backward = new List<Row>();
    }
    DirectorApp app;
    string folder;

    Palm Hand(string id, string hand)
    {
        if (!app.Stage.TryGetHandPoint(id, hand, out var p))
            throw new InvalidDataException(id + " " + hand);
        var arm = app.Stage.PoseRigForActor(id).arms[hand];
        var wrist = arm.hand;
        var middle = app.Stage.ReadbackMiddle(id, hand);
        return new Palm {actor=id, hand=hand, palm=p, wrist=wrist.position, rotation=wrist.rotation,
                         bend=middle ? Vector3.Angle(wrist.position-arm.elbow.position,middle.position-wrist.position) : -1,
                         forearm=arm.elbow.rotation, relative=Quaternion.Inverse(arm.elbow.rotation)*wrist.rotation};
    }

    Row Seek(int frame, StageProp prop, PropHandoff cue)
    {
        app.Seek(frame);
        if (app.Frame != frame) throw new InvalidOperationException("Seek failed");
        var root = GetComponent<SetDesigner>().PropTransform(prop.id);
        PropAnimation.Sample(prop, frame, out var p, out var q, out _);
        ContactReport state = default;
        var wear = PropWear.At(prop, frame);
        app.Stage.TrySurfaceGrip(prop.id, out var grip);
        bool active = cue == null ? wear != null : app.Stage.TryGetContact(cue.id, out state);
        var giver = cue != null ? cue.giver : prop.wear[0].actor;
        return new Row {
            tick=frame, position=root.position, rotation=root.rotation, scale=root.lossyScale,
            authored=p, authoredRotation=q, owner=cue != null ? state.owner : wear?.actor,
            description=cue != null ? state.description : wear?.joint,
            contact=active, reachable=state.reachable,
            gripApplied=grip.applied, skinCalibrated=grip.skinCalibrated, surfaceGap=grip.gap,
            palmSurface=grip.palmPoint, propSurface=grip.propPoint,
            hands=cue == null ? new [] {Hand(giver,"Right"), Hand(giver,"Left")} :
                  new [] {Hand(cue.giver,"Right"), Hand(cue.giver,"Left"),
                          Hand(cue.receiver,"Right"), Hand(cue.receiver,"Left")}
        };
    }

    void Capture(Job job, string variant)
    {
        var doc = app.Project;
        var cue = job.single ? null : doc.handoffs.Find(h => h.prop == job.prop && h.frame < job.release);
        if (!job.single && cue == null) throw new InvalidDataException("Missing handoff for " + job.prop);
        var prop = job.single ? doc.props.Find(p => p.wear?.Count == 1) : doc.props.Find(p => p.id == cue.prop);
        var actor = job.single ? null : doc.actors.Find(a => a.id == cue.receiver);
        var wear = job.single ? prop.wear[0] : null;
        if (variant != "read") {
            // Controls exist only in this private instance. No Editor, save or package operation.
            if (variant == "uncut") cue.carryEnd = -1;
            else {
                if (actor.path.Count != 0) throw new InvalidDataException("Needs a standing receiver");
                actor.position.z += job.moveZ;
                cue.missOnPurpose = variant != "moved";
                if (variant == "cut") cue.carryEnd = job.release;
                if (variant.StartsWith("retreat")) {
                    if (variant != "retreatAuthor") cue.release = int.Parse(variant.Substring("retreat".Length));
                    cue.carryEnd = cue.frame + cue.release + 1;
                }
            }
            app.Stage.Prepare(doc);
        }
        var sample = new Sample {
            label=job.label + "-" + variant, fps=doc.fps, duration=doc.duration,
            release=job.single ? wear.end + 1 : cue.carryEnd < 0 ? job.release : cue.carryEnd,
            approach=cue?.approach ?? 0, retreat=cue?.release ?? 0,
            cue=cue?.id ?? wear.id, frame=cue?.frame ?? wear.start, carryEnd=cue?.carryEnd ?? wear.end+1,
            keys=prop.motion?.Count ?? 0, miss=cue?.missOnPurpose ?? false, prop=prop.id,
            giver=cue?.giver ?? wear.actor, receiver=cue?.receiver, giverHand=cue?.giverHand ?? wear.joint,
            receiverHand=cue?.receiverHand, receiverPosition=actor?.position ?? Vector3.zero
        };
        for (int i=0; i<doc.duration; ++i) sample.forward.Add(Seek(i, prop, cue));
        for (int i=doc.duration-1; i>=0; --i) sample.backward.Add(Seek(i, prop, cue));
        File.WriteAllText(Path.Combine(folder, sample.label + ".json"), JsonUtility.ToJson(sample));
        Debug.Log("READBACK " + sample.label + " " + sample.duration);
    }

    IEnumerator Run()
    {
        app = GetComponent<DirectorApp>();
        folder = Environment.GetEnvironmentVariable("DIRECTOR_CPU_READBACK");
        var plan = JsonUtility.FromJson<Queue>(File.ReadAllText(Path.Combine(folder, "input.json")));
        foreach (var job in plan.jobs) {
            var previous = app.Project;
            app.OpenPackagePath(job.file);
            while (app.Packaging) yield return null;
            if (previous == app.Project || string.IsNullOrEmpty(app.ProjectPath))
                throw new InvalidDataException(app.Status);
            var local = app.ProjectPath;
            if(job.skeleton){
                CaptureJoints(job);
                continue;
            }
            if(job.surfaces){
                CaptureSurfaces(job);
                continue;
            }
            Capture(job, "read");
            if (job.single) continue;
            if (!job.controls) job.release=app.Project.handoffs.Find(h => h.prop == job.prop).carryEnd;
            if (job.relax) Relax(job);
            var variants = new List<string>();
            if (job.windows) {
                variants.Add("cut");
                foreach (int n in job.lengths) variants.Add("retreat" + n);
                variants.Add("retreatAuthor");
            } else if (job.controls) variants.AddRange(new [] {"moved", "miss", "cut"});
            else variants.Add("uncut");
            foreach (var variant in variants) {
                previous = app.Project;
                app.OpenPath(local);
                if (previous == app.Project) throw new InvalidDataException(app.Status);
                Capture(job, variant);
            }
        }
    }

    IEnumerator Start()
    {
        yield return null;
        var run = Run();
        while (true) {
            try { if (!run.MoveNext()) break; }
            catch (Exception ex) { Debug.LogException(ex); Application.Quit(1); yield break; }
            yield return run.Current;
        }
        Debug.Log("READBACK_COMPLETE");
        Application.Quit(0);
    }
}
