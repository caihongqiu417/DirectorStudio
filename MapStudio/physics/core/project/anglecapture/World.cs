using System;
using System.Collections.Generic;
using System.IO;
using UnityEngine;

// Compiled into the throwaway CPU Player only. No transforms are set here.
public sealed partial class ReadbackProbe
{
    [Serializable] class AngleJoint {
        public string name, source;
        public Vector3 position;
        public Quaternion rotation, localRotation;
    }
    [Serializable] class AngleActor {
        public string id;
        public List<AngleJoint> joints = new List<AngleJoint>();
    }
    [Serializable] class AngleFrame {
        public int tick;
        public List<AngleActor> actors = new List<AngleActor>();
    }
    [Serializable] class AngleMovie {
        public int fps, duration, checkedReverse;
        public List<AngleFrame> frames = new List<AngleFrame>();
    }
    AngleMovie movie;
    void CaptureAngle(string path, int tick, bool reverse)
    {
        var doc = app.Project;
        if (!reverse && tick == 0) movie = new AngleMovie { fps = doc.fps, duration = doc.duration };
        if (movie == null || app.Frame != tick ||
            tick != (reverse ? doc.duration - movie.checkedReverse - 1 : movie.frames.Count))
            throw new InvalidDataException("Unexpected sample order");
        var sample = new AngleFrame { tick = tick };
        foreach (var actor in doc.actors) {
            var row = new AngleActor { id = actor.id };
            // The existing probe lists rig.Bone, bound hand chains and toe nodes.
            foreach (var pair in app.Stage.ReadbackBones(actor.id)) {
                var bone = pair.Value;
                row.joints.Add(new AngleJoint {
                    name = pair.Key, source = bone.name, position = bone.position,
                    rotation = bone.rotation, localRotation = bone.localRotation
                });
            }
            sample.actors.Add(row);
        }
        if (!reverse) {
            movie.frames.Add(sample);
            return;
        }
        if (movie.frames.Count != doc.duration ||
            JsonUtility.ToJson(movie.frames[tick]) != JsonUtility.ToJson(sample))
            throw new InvalidDataException("Reverse changed the world sample at " + tick);
        if (++movie.checkedReverse != doc.duration) return;
        using (var output = new StreamWriter(File.Open(path + ".world.json", FileMode.CreateNew)))
            output.Write(JsonUtility.ToJson(movie));
        Debug.Log("WORLD_REVERSE_OK " + movie.checkedReverse);
        movie = null;
    }
}
