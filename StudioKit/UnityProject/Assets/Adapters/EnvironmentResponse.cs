using System;
using System.Collections.Generic;
using System.Text;
using UnityEngine;

namespace DirectorStudio
{
    /// <summary>
    /// One simulation per world. Pass Unity world metres, +Y up. The sampler
    /// returns unmodified terrain. Do not feed Query results back into it.
    /// </summary>
    public sealed class EnvironmentResponse
    {
        [Serializable]
        sealed class Config
        {
            public string weather = "auto", surface = "auto";
            public Rule[] rules = Array.Empty<Rule>();
        }

        [Serializable]
        sealed class Rule
        {
            public string when = "", on = "", skillId = "", effect = "";
            public float radius = 0, strength = 0;
            public double duration = 0;
        }

        public struct Surface
        {
            public string material;
            public float height, friction, wetness;
            public float? water, ceiling;

            // Water and ceiling are absolute heights. Null means absent.
            public Surface(string material, float height, float? water = null,
                           float friction = 1, float? ceiling = null)
            {
                this.material = material;
                this.height = height;
                this.water = water;
                this.ceiling = ceiling;
                this.friction = friction;
                wetness = 0;
            }
        }

        public readonly struct Reaction
        {
            public readonly int id;
            public readonly string trigger, skillId, material, effect;
            public readonly Vector3 position;
            public readonly float radius, strength;
            public readonly double start, duration;
            public readonly bool fallback;

            internal Reaction(int id, string trigger, string skillId, string material,
                string effect, Vector3 position, float radius, float strength,
                double start, double duration, bool fallback)
            {
                this.id = id;
                this.trigger = trigger;
                this.skillId = skillId;
                this.material = material;
                this.effect = effect;
                this.position = position;
                this.radius = radius;
                this.strength = strength;
                this.start = start;
                this.duration = duration;
                this.fallback = fallback;
            }
        }

        struct Track
        {
            public Vector3 point;
            public float stride;
            public string material;
        }

        readonly Func<Vector3, Surface> sample;
        readonly List<Reaction> zones = new List<Reaction>(64);
        readonly Dictionary<string, Track> tracks = new Dictionary<string, Track>();
        Config config;
        double time;
        int serial;
        public int ActiveCount => zones.Count;
        public event Action<Reaction> Created, Ended;

        public EnvironmentResponse(string json, Func<Vector3, Surface> surface)
        {
            sample = surface ?? throw new ArgumentNullException(nameof(surface));
            Configure(json);
        }

        static bool Valid(string value, string choices) =>
            !string.IsNullOrEmpty(value) && value.IndexOf(' ') < 0 &&
            (" " + choices + " ").Contains(" " + value + " ");

        const string Events = "cast hit step sprint enter land";
        const string Effects = "gust snow ice wet dry dust wave leaves melt";
        const string Materials = "grass snow mud ice sand soil stone wood";

        /// <summary>Replace the rules atomically. A rejected rule preserves the current world.</summary>
        public void Configure(string json)
        {
            if (string.IsNullOrWhiteSpace(json) || Encoding.UTF8.GetByteCount(json) > 65536 ||
                !json.TrimStart().StartsWith("{") || !json.TrimEnd().EndsWith("}"))
                throw new ArgumentException("Expected an environment JSON object up to 64 KiB.");
            var next = new Config();
            JsonUtility.FromJsonOverwrite(json, next);
            if (!Valid(next.weather, "auto clear rain snow fog wind") ||
                !Valid(next.surface, "auto " + Materials) || next.rules == null || next.rules.Length > 12)
                throw new ArgumentException("Invalid environment settings.");
            foreach (var r in next.rules)
                if (r == null || !Valid(r.when, Events) || !Valid(r.on, "any water " + Materials) ||
                    !Valid(r.effect, Effects) || (r.skillId?.Length ?? 0) > 256 ||
                    !(r.radius >= .3f && r.radius <= 12 && r.duration >= .25 && r.duration <= 30 &&
                      r.strength >= .1f && r.strength <= 3))
                    throw new ArgumentException("Invalid environment rule.");
            config = next;
            Reset();
        }

        public void Reset()
        {
            while (zones.Count != 0) Remove(0);
            tracks.Clear();
            time = 0;
            serial = 0;
        }

        void Remove(int i)
        {
            var zone = zones[i];
            zones.RemoveAt(i);
            Ended?.Invoke(zone);
        }

        /// <summary>Call once per simulation step before dispatching that step's events.</summary>
        public void Advance(double seconds)
        {
            if (!(seconds >= 0 && seconds <= 1)) throw new ArgumentOutOfRangeException(nameof(seconds));
            time += seconds;
            for (int i = zones.Count - 1; i >= 0; i--)
                if (time + 1e-9 >= zones[i].start + zones[i].duration) Remove(i);
        }

        static string Material(string name)
        {
            switch (name)
            {
                case "forest": case "meadow": case "moss": return "grass";
                case "dirt": return "soil";
                case "clay": return "mud";
                case "plank": return "wood";
                default: return Valid(name, "water " + Materials) ? name : "stone";
            }
        }

        static float DistanceSq(Vector3 a, Vector3 b)
        {
            float x = a.x - b.x, z = a.z - b.z;
            return x * x + z * z;
        }

        public Surface Query(Vector3 position)
        {
            var s = sample(position);
            string ground = Material(s.material);
            bool flooded = s.water.HasValue && s.water.Value > s.height + .005f;
            s.material = config.surface == "auto" ? ground : config.surface;
            s.wetness = config.weather == "rain" ? 1 : 0;
            if (config.surface == "auto")
            {
                if (config.weather == "snow" && (!s.ceiling.HasValue || s.ceiling.Value - s.height > 15))
                    s.material = "snow";
                else if (s.wetness > 0 && ground == "soil") s.material = "mud";
            }
            if (flooded && s.material != "ice") s.material = "water";
            // Later regions override earlier ones. Expiry reveals the still-active
            // layer underneath, or the current terrain if it changed meanwhile.
            foreach (var q in zones)
            {
                if (DistanceSq(position, q.position) > q.radius * q.radius) continue;
                switch (q.effect)
                {
                    case "ice": s.material = "ice"; break;
                    case "snow": s.material = flooded ? "ice" : "snow"; break;
                    case "wet":
                        s.wetness = 1;
                        if (s.material == "soil" || s.material == "sand") s.material = "mud";
                        break;
                    case "dry":
                        s.wetness = 0;
                        if (s.material == "mud") s.material = "soil";
                        break;
                    case "melt":
                        s.material = flooded ? "water" : ground == "ice" || ground == "snow" ? "mud" : ground;
                        s.wetness = 1;
                        break;
                }
            }
            if (flooded && s.material == "ice") { s.height = s.water.Value; s.water = null; }
            switch (s.material)
            {
                case "ice": s.friction = .045f; break;
                case "mud": s.friction = .45f; break;
                case "snow": s.friction = .58f; break;
                case "sand": s.friction = .65f; break;
                default: if (s.wetness > .3f) s.friction = .64f; break;
            }
            return s;
        }

        public float FrictionAt(Vector3 position) => Query(position).friction;

        static string DefaultEffect(string material)
        {
            switch (material)
            {
                case "grass": return "leaves";
                case "water": return "wave";
                case "sand": case "soil": return "dust";
                case "mud": return "wet";
                default: return "gust";
            }
        }

        /// <summary>Dispatch once at release/contact, not once for every frame a hit persists.</summary>
        public int Trigger(string kind, Vector3 point, string skillId = "", float power = 1, float radius = 1.7f)
        {
            if (!Valid(kind, Events)) throw new ArgumentException("Unknown trigger.");
            if (float.IsInfinity(point.x) || float.IsInfinity(point.z) || float.IsNaN(point.x) ||
                float.IsNaN(point.z)) return 0;
            var site = Query(point);
            point.y = Mathf.Max(site.height, site.water ?? site.height);
            int count = 0;
            void Add(string effect, float range, float strength, double duration, bool fallback)
            {
                if (zones.Count == 64) Remove(0);
                var zone = new Reaction(++serial, kind, skillId, site.material, effect, point,
                    range, strength, time, duration, fallback);
                zones.Add(zone);
                count++;
                Created?.Invoke(zone);
            }
            foreach (var r in config.rules)
                if (r.when == kind && (r.on == "any" || r.on == site.material) &&
                    (string.IsNullOrEmpty(r.skillId) || r.skillId == skillId))
                    Add(r.effect, r.radius, r.strength, r.duration, false);

            if (count == 0 && (kind == "cast" || kind == "hit" || kind == "land"))
            {
                bool land = kind == "land";
                Add(kind == "cast" ? "gust" : DefaultEffect(site.material),
                    land ? .8f : Mathf.Clamp(radius, .6f, 4),
                    land ? .5f : Mathf.Clamp(power, .2f, 2), land ? .55 : 1.15, true);
            }
            return count;
        }

        /// <summary>Optional automatic footsteps. Use either this or dispatch authored step markers.</summary>
        public void TrackActor(string actorId, Vector3 point, Vector3 velocity, bool grounded)
        {
            if (string.IsNullOrEmpty(actorId)) throw new ArgumentException("Missing actor id.");
            bool prior = tracks.TryGetValue(actorId, out var last);
            string material = Query(point).material;
            float stride = last.stride;
            if (prior && grounded)
            {
                stride += Mathf.Min(.6f, Mathf.Sqrt(DistanceSq(point, last.point)));
                if (stride >= .72f)
                {
                    stride %= .72f;
                    Trigger("step", point);
                    if (velocity.x * velocity.x + velocity.z * velocity.z > 3.4f * 3.4f)
                        Trigger("sprint", point);
                }
            }
            if (last.material != material) Trigger("enter", point);
            tracks[actorId] = new Track { point = point, material = material, stride = stride };
        }

        public void ForgetActor(string actorId) => tracks.Remove(actorId);
    }
}
