using System;
using System.Collections.Generic;
using System.IO;
using DirectorStudio;
using SkillStudio;
using UnityEditor;
using UnityEngine;

public static class EnvironmentProbe
{
    [Serializable] sealed class Project { public Slot[] skills = null; }
    [Serializable] sealed class Slot { public string id = ""; public double release = 0; }

    static void Check(bool success, string detail)
    {
        if (!success) throw new InvalidDataException("Environment probe failed: " + detail);
    }

    // This probe runs synchronously and only reads project files. It never
    // opens a new scene or edits a scene, material, terrain, or prefab.
    [MenuItem("Tools/Director Studio/Verify Environment")]
    public static void Verify()
    {
        var json = File.ReadAllText(Path.Combine(Application.streamingAssetsPath, "environment.json"));
        var impact = Resources.Load<TextAsset>("impact").text;
        var skill = JsonUtility.FromJson<Project>(impact).skills[0];
        var interactions = new List<EnvironmentResponse.Reaction>();
        var ended = new List<int>();
        bool water = true;
        var bridge = new EnvironmentResponse(json, p => water
            ? new EnvironmentResponse.Surface("dirt", -.45f, .15f, .84f)
            : new EnvironmentResponse.Surface("meadow", 0, null, .91f));
        bridge.Created += e => interactions.Add(e);
        bridge.Ended += e => ended.Add(e.id);
        Vector3 cast, contact = Vector3.zero;
        int releaseFrame = -1, hitFrame = -1;
        using (var rt = new SkillRuntime(impact))
        {
            cast = rt.Actors[0].pos.World;
            bridge.Trigger("cast", cast, "other");
            Check(interactions.Count == 1 && interactions[0].fallback && bridge.Query(cast).material == "water",
                  "skill mismatch must not freeze");
            bridge.Reset();
            interactions.Clear();
            ended.Clear();
            for (int f = 0; f <= 60; f++)
            {
                double t = (double)f / rt.Fps;
                rt.Sample(t, cast + Vector3.up * 1.1f);
                if (releaseFrame < 0 && t >= skill.release)
                {
                    releaseFrame = f;
                    bridge.Trigger("cast", cast, skill.id);
                }
                if (hitFrame < 0 && rt.ContactCount > 0)
                {
                    hitFrame = f;
                    contact = rt.GetContact(0).pos.World;
                    bridge.Trigger("hit", contact, skill.id);
                }
            }
            Check(hitFrame >= releaseFrame && releaseFrame >= 0 && rt.ContactCount == 1, "native contact");
        }
        var ice = interactions[0];
        Check(!ice.fallback && ice.effect == "ice" && ice.radius == 3.6f && ice.duration == 8 &&
              ice.position.y == .15f && ice.skillId == skill.id, "extracted rule");
        var frozen = bridge.Query(cast);
        Check(frozen.material == "ice" && frozen.height == .15f && !frozen.water.HasValue &&
              frozen.friction == .045f, "solid ice");
        Check(bridge.Query(cast + Vector3.right * 3.61f).material == "water", "finite radius");
        for (int i = 0; i < 239; i++) bridge.Advance(1d / 30);
        Check(bridge.Query(cast).material == "ice", "ice ended early");
        bridge.Advance(1d / 30);
        var restored = bridge.Query(cast);
        Check(restored.water == .15f && restored.height == -.45f && restored.friction == .84f &&
              restored.material == "water" && ended.Contains(ice.id) && bridge.ActiveCount == 0, "eight-second expiry");
        Debug.Log($"ENV_NATIVE releaseFrame={releaseFrame} firstContactFrame={hitFrame} position={contact} skill={skill.id}");
        Debug.Log("ENV_SAMPLE trigger=cast water=0.15m radius=3.6m iceFriction=0.045 expiryTicks=240 restoredFriction=0.84");

        // Additional rules use the first skill's real release and contact positions.
        string extra = @"{""rules"":[
          {""when"":""hit"",""on"":""water"",""effect"":""ice"",""skillId"":""ID"",""radius"":2,""strength"":1,""duration"":3},
          {""when"":""cast"",""on"":""ice"",""effect"":""melt"",""radius"":1,""strength"":1,""duration"":1},
          {""when"":""step"",""on"":""grass"",""effect"":""snow"",""radius"":1,""strength"":1,""duration"":2},
          {""when"":""sprint"",""on"":""snow"",""effect"":""dust"",""radius"":1,""strength"":1,""duration"":1}
        ]}".Replace("ID", skill.id);
        bridge.Configure(extra);
        interactions.Clear();
        water = false;
        bridge.Trigger("hit", contact, skill.id);
        Check(interactions[0].fallback && bridge.Query(contact).material == "grass", "wrong surface");
        water = true;
        bridge.Trigger("hit", contact, skill.id);
        Check(bridge.Query(contact).material == "ice" && !interactions[1].fallback, "hit on water");
        bridge.Trigger("cast", contact, skill.id);
        Check(bridge.Query(contact).material == "water" && bridge.FrictionAt(contact) == .64f, "melt");
        Check(bridge.Query(contact + Vector3.right * 1.5f).material == "ice", "local melt");
        bridge.Advance(1);
        Check(bridge.Query(contact).material == "ice", "underlying ice reappears");
        bridge.Advance(1); bridge.Advance(1);
        Check(bridge.Query(contact).material == "water", "original surface restored");
        water = false;
        interactions.Clear();
        for (int i = 0; i < 3; i++)
            bridge.TrackActor("walker", cast + Vector3.forward * (.4f * i), Vector3.forward * 4, true);
        var stepPoint = cast + Vector3.forward * .8f;
        Check(interactions.Count == 2 && interactions[0].effect == "snow" && interactions[1].trigger == "sprint" &&
              bridge.Query(stepPoint).material == "snow" && bridge.FrictionAt(stepPoint) == .58f, "stride and sprint");
        bool rejected = false;
        try { bridge.Configure(extra.Replace("\"radius\":2", "\"radius\":200")); }
        catch (ArgumentException) { rejected = true; }
        Check(rejected && bridge.Query(stepPoint).material == "snow", "atomic rejection");
        bridge.Advance(1); bridge.Advance(1);
        Check(bridge.ActiveCount == 0 && bridge.FrictionAt(stepPoint) == .91f, "snow expiry");
        bridge.TrackActor("jumper", cast, Vector3.zero, false);
        bridge.TrackActor("jumper", cast + Vector3.forward, Vector3.up, false);
        bridge.TrackActor("jumper", cast + Vector3.forward * 2, Vector3.up, false);
        Check(bridge.ActiveCount == 0, "no airborne steps");
        Debug.Log("ENV_PASS Unity=" + Application.unityVersion +
            " native=1 skillFilter=1 surfaceFilter=1 ice=1 localMelt=1 restore=1 stepSnow=1 sprint=1 invalidRule=1");
    }
}
