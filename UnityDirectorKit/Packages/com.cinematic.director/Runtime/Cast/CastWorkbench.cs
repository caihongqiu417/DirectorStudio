using System;
using System.Collections.Generic;
using UnityEngine;

namespace CinematicDirector
{
    /// <summary>群戏的角色、走位和表演。路线点存在布景局部坐标中，采样接口返回世界坐标。</summary>
    public sealed partial class CastWorkbench : IDisposable
    {
        readonly Transform stage;
        readonly List<CastPerformer> performers = new List<CastPerformer>();
        readonly Dictionary<string, CastPerformer> byId = new Dictionary<string, CastPerformer>();
        readonly Dictionary<string, CastRig> rigs = new Dictionary<string, CastRig>();
        readonly List<string> styles = new List<string>();
        readonly List<Material> palettes = new List<Material>();
        Func<Vector3, float> ground;
        float lastTime;
        public ICastGround GroundSurface { get; set; }

        public CastData Data { get; private set; } = new CastData();
        public IList<CastPerformer> Performers => performers;
        public IReadOnlyList<string> AppearanceIds => styles;
        public string AppearanceLabel(string id)=>rigs[id].label;

        public CastWorkbench(Transform stageRoot)
        {
            stage = stageRoot;
            contactScenery = new RehearsalScenery(stageRoot);
            LoadPack("Knight", "骑士");
            LoadPack("Mage", "法师");
            LoadPack("Rogue_Hooded", "游侠");
            LoadPack("Barbarian", "战士");
            foreach (var profile in Resources.LoadAll<CastAppearance>("DirectorCastProfiles"))
                RegisterAppearance(profile);
        }

        static readonly Dictionary<CastMotion, string> packClips = new Dictionary<CastMotion, string>
        {
            {CastMotion.Idle,"Idle"}, {CastMotion.Walk,"Walking_A"}, {CastMotion.Run,"Running_A"},
            {CastMotion.Strike,"1H_Melee_Attack_Chop"}, {CastMotion.Sweep,"1H_Melee_Attack_Slice_Horizontal"},
            {CastMotion.Cast,"Spellcast_Shoot"}, {CastMotion.Hit,"Hit_A"}, {CastMotion.HitSide,"Hit_B"},
            {CastMotion.Dodge,"Dodge_Backward"}, {CastMotion.Block,"Block"},
        };

        void LoadPack(string id, string label)
        {
            string path = "DirectorCast/" + id;
            var model = Resources.Load<GameObject>(path);
            if (!model) return;
            var rig = new CastRig { id=id, label=label, prefab=model, hand="handslot.r", scale=.8f,
                skeleton=Resources.Load<CastSkeleton>("DirectorSkeletons/KayKit") };
            var clips = Resources.LoadAll<AnimationClip>(path);
            foreach (var entry in packClips)
            {
                var clip = Array.Find(clips, c => c.name == entry.Value || c.name.EndsWith("|" + entry.Value, StringComparison.Ordinal));
                if (clip) rig.clips.Add(entry.Key, clip);
            }
            rig.palette = new Material(Shader.Find("Standard"));
            rig.palette.name = id + " / 调色贴图";
            rig.palette.mainTexture = Resources.Load<Texture2D>(path + "Color");
            rig.palette.SetFloat("_Glossiness", .27f);
            palettes.Add(rig.palette);
            Store(rig);
        }

        /// <summary>注册外部美术包；已存在的演员在下次 Rebuild 后使用新绑定。</summary>
        public void RegisterAppearance(CastAppearance profile)
        {
            if (!profile || !profile.prefab || string.IsNullOrWhiteSpace(profile.appearanceId))
                throw new ArgumentException("角色配置需要 ID 和模型。", nameof(profile));
            var rig = new CastRig { id=profile.appearanceId, label=profile.displayName, prefab=profile.prefab,
                hand=profile.handPath, scale=profile.scale, yaw=profile.forwardOffset, skeleton=profile.skeleton,
                groundOffsetMeters=profile.groundOffsetMeters, terrainGaits=profile.terrainGaits };
            foreach (var item in profile.motions)
                if (item.clip) rig.clips[item.motion] = item.clip;
            Store(rig);
        }

        void Store(CastRig rig)
        {
            if (!rigs.ContainsKey(rig.id)) styles.Add(rig.id);
            rigs[rig.id] = rig;
        }

        public void Rebuild(CastData data)
        {
            ClearActors();
            Data = data ?? new CastData();
            foreach (var actor in Data.actors)
            {
                if (!rigs.TryGetValue(actor.appearance, out var rig))
                {
                    Debug.LogWarning("群戏缺少角色外观 " + actor.appearance);
                    continue;
                }
                var instance = new CastPerformer(actor, rig, stage);
                performers.Add(instance);
                byId.Add(actor.id, instance);
            }
            selected = Mathf.Clamp(selected, 0, Mathf.Max(0, performers.Count - 1));
            Evaluate(lastTime, ground);
        }

        public CastPerformer AddActor(int team, string appearanceId, Vector3 localStart)
        {
            var rig = rigs[appearanceId];
            var actor = new CastActorData {
                id=Guid.NewGuid().ToString("N"), team=team, appearance=appearanceId, start=localStart,
                label="演员 "+(Data.actors.Count+1), useTerrainGaits=true, adaptFeetToGround=true, faceRouteAtRest=true
            };
            var rival = team==CastActorData.Ungrouped ? null : Data.actors.Find(a=>a.team>=0 && a.team!=team);
            if (rival!=null)
            {
                actor.targetId=rival.id;
                if (string.IsNullOrEmpty(rival.targetId)) rival.targetId=actor.id;
            }
            Data.actors.Add(actor);
            if (string.IsNullOrEmpty(Data.heroId)) Data.heroId=actor.id;
            var performer = new CastPerformer(actor,rig,stage);
            performers.Add(performer);
            byId.Add(actor.id,performer);
            Evaluate(lastTime,ground);
            return performer;
        }

        public void RemoveActor(string id)
        {
            if (!byId.TryGetValue(id,out var performer)) return;
            Data.actors.Remove(performer.Actor);
            foreach (var actor in Data.actors) if (actor.targetId==id) actor.targetId=null;
            performers.Remove(performer);
            byId.Remove(id);
            if (Data.heroId==id) Data.heroId=Data.actors.Count>0 ? Data.actors[0].id : null;
            performer.Dispose();
        }

        /// <summary>生成可逐点修改的阵容。相同阵营和序号保留演员 ID，技能引用随之保留。</summary>
        public void GenerateFormation(int allies, int opponents, float radius = 4.5f, float stagger = .42f)
        {
            if (styles.Count == 0) return;
            var next = new CastData();
            int[] counts = {Mathf.Clamp(allies,1,12), Mathf.Clamp(opponents,1,12)};
            for (int team = 0; team < 2; team++)
            {
                var previous = Data.actors.FindAll(a => a.team == team);
                for (int i = 0; i < counts[team]; i++)
                {
                    var actor = new CastActorData();
                    actor.id = i < previous.Count ? previous[i].id : Guid.NewGuid().ToString("N");
                    actor.useTerrainGaits = i >= previous.Count || previous[i].useTerrainGaits;
                    actor.adaptFeetToGround = i >= previous.Count || previous[i].adaptFeetToGround;
                    actor.faceRouteAtRest = i >= previous.Count || previous[i].faceRouteAtRest;
                    if (i < previous.Count)
                    {
                        actor.contacts = previous[i].contacts;
                        actor.gaitCycles = previous[i].gaitCycles;
                    }
                    actor.appearance = i < previous.Count ? previous[i].appearance : styles[(team+i) % styles.Count];
                    actor.label = i < previous.Count ? previous[i].label : (team == 0 ? "甲组 " : "乙组 ") + (i+1);
                    actor.team = team;
                    actor.start = new Vector3((team == 0 ? -1f : 1f) * radius, 0f, (i-(counts[team]-1)*.5f)*1.9f);
                    next.actors.Add(actor);
                }
            }
            // 单人对阵在中心留出独立接触位置；多人团体以配对的交锋点组织，同时允许不同组行动。
            int singleTeam = counts[0] == 1 ? 0 : counts[1] == 1 ? 1 : -1;
            for (int team=0; team<2; team++)
            {
                var side = next.actors.FindAll(a => a.team == team);
                var rivals = next.actors.FindAll(a => a.team != team);
                for (int i=0; i<side.Count; i++)
                {
                    var actor = side[i];
                    var opponent = rivals[i % rivals.Count];
                    actor.targetId = opponent.id;
                    Vector3 destination;
                    if (singleTeam >= 0 && counts[1-singleTeam] > 1)
                    {
                        if (team == singleTeam) { actor.start = Vector3.zero; destination = actor.start; }
                        else
                        {
                            float angle = 2f * Mathf.PI * i / side.Count + .3f;
                            var radial = new Vector3(Mathf.Cos(angle), 0f, Mathf.Sin(angle));
                            actor.start = radial * radius;
                            destination = radial * Mathf.Max(1.22f, side.Count * .18f);
                        }
                    }
                    else
                    {
                        float z = ((i % rivals.Count) - (rivals.Count - 1)*.5f) * 2.2f;
                        destination = new Vector3(team == 0 ? -.9f : .9f, 0, z + .8f * (i / rivals.Count));
                    }
                    float wait = stagger * (i % 4);
                    float arrival = wait + Mathf.Max(.85f, Vector3.Distance(actor.start, destination)/2.7f);
                    if (wait > .02f) actor.route.Add(new CastWaypoint { seconds=wait, position=actor.start });
                    actor.route.Add(new CastWaypoint{ seconds=arrival, position=destination });
                    actor.route.Add(new CastWaypoint{ seconds=arrival+1.5f, position=destination });
                    Vector3 recovery = Vector3.Lerp(destination, actor.start, .27f);
                    actor.route.Add(new CastWaypoint{ seconds=arrival+2.6f, position=recovery });
                    var authored=Data.actors.Find(a=>a.id==actor.id);
                    AddFormationCue(actor,authored,i,arrival+.15f+.34f*team);
                }
            }
            // 重新编排两组交手演员时，保留导演另行摆好的演员及其关键帧。
            next.actors.AddRange(Data.actors.FindAll(actor => actor.team!=0 && actor.team!=1));
            next.heroId = next.actors.Exists(a => a.id == Data.heroId) ? Data.heroId : next.actors[0].id;
            Rebuild(next);
        }

        static readonly CastMotion[] formationMotions={CastMotion.Strike,CastMotion.Sweep,CastMotion.Cast};

        void AddFormationCue(CastActorData actor,CastActorData previous,int index,float seconds)
        {
            if(!rigs.TryGetValue(actor.appearance,out var rig)) return;
            var selected=previous?.cues.Find(c=>rig.clips.ContainsKey(c.motion));
            if(selected!=null)
            {
                actor.cues.Add(new CastCue{seconds=seconds,motion=selected.motion,duration=selected.duration,
                    reactOnContact=selected.reactOnContact,reach=selected.reach,contactPhase=selected.contactPhase});
                return;
            }
            for(int i=0;i<formationMotions.Length;i++)
            {
                var motion=formationMotions[(index+i)%formationMotions.Length];
                if(!rig.clips.ContainsKey(motion)) continue;
                actor.cues.Add(new CastCue{seconds=seconds,motion=motion,
                    reactOnContact=motion==CastMotion.Strike || motion==CastMotion.Sweep});
                return;
            }
        }

        public Pose SamplePose(string actorId, float seconds)
        {
            if (string.IsNullOrEmpty(actorId) || !byId.TryGetValue(actorId, out var performer)) return Pose.identity;
            return Position(performer.Actor, seconds, out _, out _);
        }

        Pose Position(CastActorData actor, float seconds, out float distance, out float speed)
            => Position(actor, seconds, out distance, out speed, out _, out _, out _);

        Pose Position(CastActorData actor, float seconds, out float distance, out float speed,
                      out Vector3 worldVelocity, out bool supported, out int segment)
        {
            Vector3 local = RouteAt(actor, seconds, out Vector3 velocity, out distance, out segment);
            velocity.y = 0f;
            worldVelocity = stage.TransformVector(velocity);
            worldVelocity.y = 0f;
            Vector3 face = velocity;
            speed = velocity.magnitude;
            bool facingTarget = false;
            if (speed < .55f && !string.IsNullOrEmpty(actor.targetId) && byId.TryGetValue(actor.targetId, out var other))
            {
                var toward = RouteAt(other.Actor, seconds, out _, out _) - local;
                toward.y = 0f;
                face = Vector3.Lerp(toward.normalized, velocity.normalized, speed/.55f);
                facingTarget = toward.sqrMagnitude > .000001f;
            }
            if (actor.faceRouteAtRest && !facingTarget && face.sqrMagnitude < .001f)
                face = velocity.sqrMagnitude > 1e-10f ? velocity.normalized : RestHeading(actor, segment, seconds);
            if (face.sqrMagnitude < .001f) face = actor.team == 0 ? Vector3.right : Vector3.left;
            return new Pose(RootPosition(actor,local,out supported), Quaternion.LookRotation(stage.TransformDirection(face.normalized), Vector3.up));
        }

        Vector3 RootPosition(CastActorData actor,Vector3 local) => RootPosition(actor,local,out _);

        Vector3 RootPosition(CastActorData actor,Vector3 local,out bool supported)
        {
            supported=false;
            Vector3 world=stage.TransformPoint(local);
            if(actor.absoluteHeight) return world;

            float height;
            if(GroundSurface!=null)
            {
                // 没有承重面时保留该时刻的作者高度，倒带不依赖上一帧的着地点。
                if(!GroundSurface.TryAt(world,out var hit)) return world;
                supported=true;
                height=hit.point.y;
            }
            else if(ground!=null) height=ground(world);
            else return world;

            world.y=height+stage.TransformVector(Vector3.up*local.y).y;
            return world;
        }

        static Vector3 Point(CastActorData actor, int i) => i < 0 ? actor.start : actor.route[i].position;
        static float TimeOf(CastActorData actor, int i) => i < 0 ? 0f : actor.route[i].seconds;

        static Vector3 Tangent(CastActorData actor, int i)
        {
            if (i < 0 || i+1 >= actor.route.Count) return Vector3.zero;
            Vector3 before = (Point(actor,i)-Point(actor,i-1))/Mathf.Max(.01f,TimeOf(actor,i)-TimeOf(actor,i-1));
            Vector3 after = (Point(actor,i+1)-Point(actor,i))/Mathf.Max(.01f,TimeOf(actor,i+1)-TimeOf(actor,i));
            return (before.normalized + after.normalized)*(.5f*Mathf.Min(before.magnitude,after.magnitude));
        }

        static Vector3 RestHeading(CastActorData actor, int segment, float seconds)
        {
            // 已走到的停顿沿来路。作品以一段等待开场时，跳过重合路点，采用随后第一步的方向。
            int last = segment >= 0 ? segment : actor.route.Count - 1;
            for (int i = last; i >= 0; i--)
            {
                bool departing = i == segment && seconds <= TimeOf(actor, i - 1);
                var heading = EndpointHeading(actor, i, departing);
                if (heading.sqrMagnitude > 0f) return heading;
            }
            for (int i = last + 1; i < actor.route.Count; i++)
            {
                var heading = EndpointHeading(actor, i, true);
                if (heading.sqrMagnitude > 0f) return heading;
            }
            return Vector3.zero;
        }

        static Vector3 EndpointHeading(CastActorData actor, int end, bool departing)
        {
            Vector3 chord = Point(actor, end) - Point(actor, end - 1);
            chord.y = 0f;
            if (chord.sqrMagnitude < 1e-10f) return Vector3.zero;
            float duration = Mathf.Max(.01f, TimeOf(actor, end) - TimeOf(actor, end - 1));
            // Hermite 在静止端点的一阶导数为零，沿进入曲线的第一项求方向（出发为 3Δ−末切向，到达为 3Δ−初切向）。
            Vector3 direction = 3f * chord - duration * Tangent(actor, departing ? end : end - 1);
            direction.y = 0f;
            return direction.sqrMagnitude > 1e-10f ? direction.normalized : chord.normalized;
        }

        static Vector3 RouteAt(CastActorData actor, float seconds, out Vector3 velocity, out float distance)
            => RouteAt(actor, seconds, out velocity, out distance, out _);

        static Vector3 RouteAt(CastActorData actor, float seconds, out Vector3 velocity, out float distance, out int segment)
        {
            velocity = Vector3.zero;
            distance = 0f;
            segment = -1;
            for (int i = 0; i < actor.route.Count; i++)
            {
                Vector3 a=Point(actor,i-1), b=Point(actor,i);
                if (seconds > TimeOf(actor,i)) { distance += Vector3.Distance(a,b); continue; }
                segment = i;
                float duration=Mathf.Max(.01f, TimeOf(actor,i)-TimeOf(actor,i-1));
                float t=Mathf.Clamp01((seconds-TimeOf(actor,i-1))/duration), t2=t*t;
                Vector3 m=Tangent(actor,i-1)*duration, n=Tangent(actor,i)*duration;
                Vector3 value=a+(b-a)*((3f-2f*t)*t2)+m*(t*(1f-t)*(1f-t))+n*(t2*(t-1f));
                velocity=((b-a)*(6f*t*(1f-t))+m*(3f*t2-4f*t+1f)+n*(3f*t2-2f*t))/duration;
                distance += Vector3.Distance(a,value);
                return value;
            }
            return actor.route.Count > 0 ? actor.route[actor.route.Count-1].position : actor.start;
        }

        public void Evaluate(float seconds, Func<Vector3,float> heightAt)
        {
            EvaluatePerformance(seconds,heightAt);
        }

        internal void EvaluateAnimation(float seconds, Func<Vector3,float> heightAt)
        {
            ground = heightAt;
            lastTime = seconds;
            foreach (var performer in performers)
            {
                var actor = performer.Actor;
                var pose = Position(actor, seconds, out float distance, out float speed, out var velocity, out bool supported, out int segment);
                float? slope = null;
                if (supported && actor.useTerrainGaits && performer.HasTerrainGaits && velocity.sqrMagnitude > .0001f)
                {
                    slope = SampleRouteSlope(actor, seconds, out float surfaceLengthPerPlanarMeter);
                    if (slope.HasValue) speed = velocity.magnitude * surfaceLengthPerPlanarMeter;
                }
                performer.Root.SetPositionAndRotation(pose.position, pose.rotation);
                performer.Sample(seconds, distance, speed, slope, segment);
            }
            foreach (var performer in performers)
                SampleContacts(performer, seconds);
        }

        float? SampleRouteSlope(CastActorData actor, float seconds, out float surfaceLengthPerPlanarMeter)
        {
            // 在作品时刻前后各看半个短步，采样同一条弯曲路线；用承重面高度，不把作者加的腾空高度算入坡度。
            const float halfStepSeconds = .18f;
            surfaceLengthPerPlanarMeter = 1f;
            Vector3 before = stage.TransformPoint(RouteAt(actor, Mathf.Max(0f, seconds - halfStepSeconds), out _, out _));
            Vector3 after = stage.TransformPoint(RouteAt(actor, seconds + halfStepSeconds, out _, out _));
            if (!GroundSurface.TryAt(before, out var start) || !GroundSurface.TryAt(after, out var end)) return null;
            Vector3 delta = end.point - start.point;
            float span = new Vector2(delta.x, delta.z).magnitude;
            if (span <= .001f) return null;
            surfaceLengthPerPlanarMeter = delta.magnitude / span;
            return Mathf.Atan2(delta.y, span) * Mathf.Rad2Deg;
        }

        void SampleContacts(CastPerformer source, float seconds)
        {
            var actor = source.Actor;
            if (string.IsNullOrEmpty(actor.targetId) || !byId.TryGetValue(actor.targetId, out var target)) return;
            foreach (var cue in actor.cues)
            {
                if (!cue.reactOnContact) continue;
                float impact = cue.seconds + cue.contactPhase * cue.duration;
                float elapsed = seconds - impact;
                if (elapsed < 0f || elapsed >= target.MaxHitDuration) continue;

                // 新接触段接管这对演员的拍点。只扶住不受击、没够到或被挡住时都不再叠加旧的范围反应。
                if (actor.contacts != null && actor.contacts.Exists(c => c.targetKind==CastContactTarget.Actor &&
                    c.targetId==target.Id && c.end>c.start && c.start<=impact && impact<=c.end)) continue;

                // 老作品的动作段保存的是站位范围；魔法或舞台提示仍按原有相位和朝向播放。
                var from = Position(actor, impact, out _, out _);
                var to = Position(target.Actor, impact, out _, out _);
                Vector3 gap = to.position - from.position;
                if (gap.sqrMagnitude > cue.reach * cue.reach || Vector3.Dot(from.rotation * Vector3.forward,gap) < 0f) continue;
                target.React(elapsed,gap.normalized);
            }
        }

        /// <param name="direction">受击反应的世界空间方向。</param>
        public void React(string actorId, float timeSinceImpact, Vector3 direction)
        {
            if (byId.TryGetValue(actorId, out var performer)) performer.React(timeSinceImpact, direction);
        }

        void ClearActors()
        {
            foreach (var actor in performers) actor.Dispose();
            performers.Clear();
            byId.Clear();
            contactSamples.Clear();
            activeContacts.Clear();
        }

        public void Dispose()
        {
            ClearActors();
            foreach (var mat in palettes) UnityEngine.Object.Destroy(mat);
            palettes.Clear();
        }
    }
}
