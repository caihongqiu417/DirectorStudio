using System;
using System.Collections.Generic;
using UnityEngine;

namespace CinematicDirector
{
    public sealed partial class CastWorkbench
    {
        // 误差不超过 1 厘米时面板显示「已够到」，仍保留实际测得的米数。
        public const float ContactToleranceMeters = .01f;
        public MapWorkbench ContactMap { get; set; }

        struct ActiveContact
        {
            public CastPerformer actor;
            public CastContactClip clip;
            public Vector3 targetBefore;
            public int dependency;
            public bool visiting, solved;
        }

        readonly List<ActiveContact> activeContacts = new List<ActiveContact>();
        readonly Dictionary<CastContactClip,CastContactSample> contactSamples = new Dictionary<CastContactClip,CastContactSample>();
        readonly RehearsalScenery contactScenery;

        public CastContactClip AddContact(string actorId, CastLimb limb, float start, float end)
        {
            if (!(end > start) || start < 0 || !byId.TryGetValue(actorId,out var actor)) return null;
            var clip = new CastContactClip {id=Guid.NewGuid().ToString("N"),limb=limb,start=start,end=end};
            (actor.Actor.contacts ??= new List<CastContactClip>()).Add(clip);

            if (!string.IsNullOrEmpty(actor.Actor.targetId) && byId.ContainsKey(actor.Actor.targetId))
            {
                clip.targetKind=CastContactTarget.Actor;
                clip.targetId=actor.Actor.targetId;
                BindContactToBoneSurface(actorId,clip);
            }
            else
            {
                clip.targetKind=CastContactTarget.Stage;
                if (actor.TryContactPoint(limb,out var point)) clip.localPoint=stage.InverseTransformPoint(point);
            }
            return clip;
        }

        public bool RemoveContact(string actorId, string contactId)
        {
            if (!byId.TryGetValue(actorId,out var actor) || actor.Actor.contacts==null) return false;
            var clip=actor.Actor.contacts.Find(c=>c.id==contactId);
            if (clip==null) return false;
            contactSamples.Remove(clip);
            return actor.Actor.contacts.Remove(clip);
        }

        /// <summary>用当前手脚朝向所选骨骼取对方的表面。仅在作者选点时保存三角形。</summary>
        public bool BindContactToBoneSurface(string actorId, CastContactClip clip)
        {
            if (clip.targetKind!=CastContactTarget.Actor || string.IsNullOrEmpty(clip.targetId) ||
                !byId.TryGetValue(actorId,out var actor) || !byId.TryGetValue(clip.targetId,out var other) ||
                !actor.TryContactPoint(clip.limb,out var from) || !other.TryBone(clip.targetBone,out var bone)) return false;
            var toward=bone.position-from;
            if (toward.sqrMagnitude<=0) return false;
            return TryPlaceContact(actorId,clip,new Ray(from,toward.normalized));
        }

        public bool TryPlaceContact(string actorId, CastContactClip clip, Ray ray)
        {
            if (!byId.ContainsKey(actorId)) return false;
            if (clip.targetKind==CastContactTarget.Stage)
            {
                if (GroundSurface==null || !GroundSurface.TryPick(ray,out var groundHit)) return false;
                clip.localPoint=stage.InverseTransformPoint(groundHit.point);
            }
            else if (clip.targetKind==CastContactTarget.Placement)
            {
                if (ContactMap==null || !ContactMap.PickContactPlacement(clip.targetId,ray,out var hit) ||
                    !ContactMap.LocatePlacement(clip.targetId,out var pose)) return false;
                clip.localPoint=Quaternion.Inverse(pose.rotation)*(hit.point-pose.position);
            }
            else
            {
                if (string.IsNullOrEmpty(clip.targetId) || !byId.TryGetValue(clip.targetId,out var other) ||
                    !other.PickContactSurface(ray,out var surface)) return false;
                clip.surface=surface;
                clip.localPoint=Vector3.zero;
                return true;
            }
            clip.surface=null;
            return true;
        }

        static bool LimbAtBone(HumanBodyBones bone,out CastLimb limb)
        {
            switch (bone)
            {
                case HumanBodyBones.LeftHand: limb=CastLimb.LeftHand;return true;
                case HumanBodyBones.RightHand: limb=CastLimb.RightHand;return true;
                case HumanBodyBones.LeftFoot: limb=CastLimb.LeftFoot;return true;
                case HumanBodyBones.RightFoot: limb=CastLimb.RightFoot;return true;
                default: limb=default;return false;
            }
        }

        bool TryTarget(CastContactClip clip,out Vector3 point)
        {
            point=default;
            if (clip.targetKind==CastContactTarget.Stage)
            {
                point=stage.TransformPoint(clip.localPoint);
                return true;
            }
            if (clip.targetKind==CastContactTarget.Placement)
            {
                if (ContactMap==null || !ContactMap.LocatePlacement(clip.targetId,out var pose)) return false;
                point=pose.position + pose.rotation*clip.localPoint;
                return true;
            }
            if (string.IsNullOrEmpty(clip.targetId) || !byId.TryGetValue(clip.targetId,out var actor)) return false;

            if (clip.HasSurface)
            {
                if (!actor.ReadContactSurface(clip.surface,out point)) return false;
                if (clip.localPoint==Vector3.zero) return true;
            }
            if (!actor.TryBone(clip.targetBone,out var bone)) return false;
            if (!clip.HasSurface)
            {
                point=bone.position;
                if (LimbAtBone(clip.targetBone,out var limb) && !actor.TryContactPoint(limb,out point)) return false;
            }
            point+=bone.rotation*clip.localPoint;
            return true;
        }

        /// <summary>同一时刻先采完全部演员与技能，再调用一次。每只手脚采最近开始的活动段。</summary>
        public void ApplyContacts(float seconds)
        {
            activeContacts.Clear();
            contactSamples.Clear();
            contactScenery.Begin(performers);
            foreach (var actor in performers)
            {
                actor.AdaptFeet(GroundSurface);
                actor.InvalidateContactSurface();
            }
            foreach (var actor in performers)
            {
                var clips=actor.Actor.contacts;
                if (clips==null) continue;
                foreach (var clip in clips)
                {
                    if (seconds<clip.start || seconds>clip.end || clip.end<=clip.start) continue;
                    int index=FindActive(actor.Id,clip.limb);
                    var pending=new ActiveContact {actor=actor,clip=clip,dependency=-1};
                    if (index<0) activeContacts.Add(pending);
                    else if (clip.start>=activeContacts[index].clip.start) activeContacts[index]=pending;
                }
            }

            // 双人同时伸手时先读双方未修正的姿态。单向跟随先算目标手，再算放在它上面的手。
            for (int i=0; i<activeContacts.Count;i++)
            {
                var item=activeContacts[i];
                var sample=new CastContactSample {weight=item.clip.WeightAt(seconds),gapMeters=float.PositiveInfinity};
                if (!item.actor.TryContactPoint(item.clip.limb,out sample.source)) sample.status=CastContactStatus.MissingRig;
                else if (!TryTarget(item.clip,out sample.target)) sample.status=CastContactStatus.MissingTarget;
                else
                {
                    sample.hasPoints=true;
                    item.targetBefore=sample.target;
                    if (item.clip.targetKind==CastContactTarget.Actor && LimbAtBone(item.clip.targetBone,out var limb))
                        item.dependency=FindActive(item.clip.targetId,limb);
                }
                activeContacts[i]=item;
                contactSamples[item.clip]=sample;
            }
            for (int i=0;i<activeContacts.Count;i++) SolveActive(i);

            // 显示改完双方姿态后的真实间隙，即使一个新的接触段又挪动了目标。
            foreach (var item in activeContacts)
            {
                var s=contactSamples[item.clip];
                if (!s.hasPoints) continue;
                if (!item.actor.TryContactPoint(item.clip.limb,out s.source) || !TryTarget(item.clip,out s.target)) continue;
                s.gapMeters=Vector3.Distance(s.source,s.target);
                s.status=s.obstacle ? CastContactStatus.Obstructed :
                    s.gapMeters<=ContactToleranceMeters ? CastContactStatus.Reached :
                    s.weight<1f ? CastContactStatus.Approaching : CastContactStatus.OutOfReach;
                contactSamples[item.clip]=s;
            }
        }

        int FindActive(string actorId,CastLimb limb)
        {
            for (int i=0;i<activeContacts.Count;i++)
                if (activeContacts[i].actor.Id==actorId && activeContacts[i].clip.limb==limb) return i;
            return -1;
        }

        void SolveActive(int index)
        {
            var item=activeContacts[index];
            if (item.solved || item.visiting || !contactSamples[item.clip].hasPoints) return;
            item.visiting=true;activeContacts[index]=item;
            Vector3 goal=item.targetBefore;
            if (item.dependency>=0)
            {
                var partner=activeContacts[item.dependency];
                bool paired=partner.dependency==index && item.dependency!=index &&
                    !item.clip.HasSurface && !partner.clip.HasSurface &&
                    item.clip.localPoint==Vector3.zero && partner.clip.localPoint==Vector3.zero &&
                    contactSamples[partner.clip].hasPoints;
                if (paired) goal=(goal+partner.targetBefore)*.5f;
                else if (!partner.visiting)
                {
                    SolveActive(item.dependency);
                    if (!TryTarget(item.clip,out goal)) goal=item.targetBefore;
                }
            }
            var sample=contactSamples[item.clip];
            if (!item.actor.SolveContact(item.clip.limb,goal,sample.weight,out _))
            {
                sample.hasPoints=false;
                sample.status=CastContactStatus.MissingRig;
                contactSamples[item.clip]=sample;
            }
            else if (item.clip.stopAtScenery && sample.weight>0)
            {
                sample.obstacle=StopAtScenery(item,goal);
                contactSamples[item.clip]=sample;
            }
            item.actor.InvalidateContactSurface();
            item.solved=true;item.visiting=false;activeContacts[index]=item;
        }

        Collider StopAtScenery(ActiveContact item,Vector3 goal)
        {
            // 检查求解后的两段实际骨链。肘膝已经绕过物体时，肩到手的直线可以穿过它。
            var limb=item.clip.limb;
            if (!item.actor.TryContactSegments(limb,out var root,out var joint,out var tip)) return null;
            if (HitsBeforeEndpoint(root,joint,out var obstacle,out _))
            {
                // 障碍在上臂或大腿上，单动末端无法找到安全姿态，退回这一帧的原表演。
                item.actor.SolveContact(limb,goal,0,out _);
                return obstacle;
            }
            if (!HitsBeforeEndpoint(joint,tip,out obstacle,out var stop)) return null;
            item.actor.SolveContact(limb,stop,1,out _);
            return obstacle;
        }

        bool HitsBeforeEndpoint(Vector3 from,Vector3 to,out Collider obstacle,out Vector3 stop)
        {
            stop=to;
            if (!contactScenery.Trace(from,to,out obstacle,out var hit,out var normal)) return false;
            // 末端恰好扶住道具表面也是有效接触。1 毫米留给射线与几何的数值误差。
            if (Vector3.Distance(hit,to)<=.001f) return false;
            stop=hit+normal*.001f;
            return true;
        }

        public bool TryContactSample(string actorId,string contactId,out CastContactSample sample)
        {
            sample=default;
            if (!byId.TryGetValue(actorId,out var actor)) return false;
            var clip=actor.Actor.contacts?.Find(c=>c.id==contactId);
            if (clip==null) return false;
            if (contactSamples.TryGetValue(clip,out sample)) return true;
            sample.status = lastTime>=clip.start && lastTime<=clip.end && clip.end>clip.start
                ? CastContactStatus.Superseded : CastContactStatus.Inactive;
            sample.hasPoints=actor.TryContactPoint(clip.limb,out sample.source) && TryTarget(clip,out sample.target);
            sample.gapMeters=sample.hasPoints ? Vector3.Distance(sample.source,sample.target) : float.PositiveInfinity;
            return true;
        }
    }
}
