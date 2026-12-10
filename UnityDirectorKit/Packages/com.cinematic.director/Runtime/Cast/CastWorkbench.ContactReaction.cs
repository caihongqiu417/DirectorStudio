using System;
using System.Collections.Generic;
using UnityEngine;

namespace CinematicDirector
{
    public struct CastTouchReaction
    {
        public string sourceId, targetId, contactId;
        public float beat, age, duration;
        public Vector3 point, direction;
        public CastMotion motion;
    }

    public sealed partial class CastWorkbench
    {
        struct TouchBeat
        {
            public CastPerformer source, target;
            public CastContactClip clip;
            public float seconds;
            public bool needed;
        }

        readonly List<TouchBeat> touchBeats = new List<TouchBeat>();
        readonly Dictionary<string, CastTouchReaction> confirmedTouches = new Dictionary<string, CastTouchReaction>();

        /// <summary>按作品时间重建会影响这一帧的接触拍点。布景取样传入同一个时钟，技能特效只提交当前帧。</summary>
        /// <param name="setStageTime">把布景设置到指定作品秒数。同次求值中可回到过去，最后一次设置为当前游标。</param>
        public void EvaluatePerformance(float seconds, Func<Vector3,float> heightAt, SkillWorkbench skills=null, Action<float> setStageTime=null)
        {
            CollectTouchBeats(seconds);
            if (setStageTime==null && ContactMap!=null) setStageTime=ContactMap.SetTime;
            confirmedTouches.Clear();
            for (int i=0; i<touchBeats.Count;)
            {
                var beat=touchBeats[i];
                if (!beat.needed) { i++; continue; }
                setStageTime?.Invoke(beat.seconds);
                EvaluateAnimation(beat.seconds,heightAt);
                skills?.EvaluateActorPoses(beat.seconds,performers);
                ApplyConfirmedTouches(beat.seconds);
                ApplyContacts(beat.seconds);

                // 同时刻的两个碰触共用一份姿态；前一人的反应不会改变这一拍另一人的判定。
                do
                {
                    ConfirmTouch(touchBeats[i]);
                    i++;
                } while (i<touchBeats.Count && touchBeats[i].seconds==beat.seconds);
            }

            setStageTime?.Invoke(seconds);
            EvaluateAnimation(seconds,heightAt);
            skills?.Evaluate(seconds,performers);
            ApplyConfirmedTouches(seconds);
            ApplyContacts(seconds);
        }

        void CollectTouchBeats(float cursor)
        {
            touchBeats.Clear();
            foreach (var source in performers)
            {
                if (source.Actor.contacts==null) continue;
                foreach (var clip in source.Actor.contacts)
                {
                    if (!clip.reactOnTouch || clip.targetKind!=CastContactTarget.Actor || clip.end<=clip.start ||
                        string.IsNullOrEmpty(clip.targetId) || !byId.TryGetValue(clip.targetId,out var target) || target==source) continue;
                    float beat=clip.ReactionBeat;
                    if (beat<=cursor && target.MaxHitDuration>0)
                        touchBeats.Add(new TouchBeat {source=source,target=target,clip=clip,seconds=beat});
                }
            }
            touchBeats.Sort((a,b)=>
            {
                int t=a.seconds.CompareTo(b.seconds);
                if (t!=0) return t;
                int actor=string.CompareOrdinal(a.source.Id,b.source.Id);
                return actor!=0 ? actor : string.CompareOrdinal(a.clip.id,b.clip.id);
            });

            // 从游标反推：能影响后一拍姿态的前一拍也要重算。间隔超过收势时长的旧段可以跳过。
            float next=cursor;
            for (int i=touchBeats.Count-1; i>=0; i--)
            {
                var beat=touchBeats[i];
                if (beat.seconds+beat.target.MaxHitDuration < next) continue;
                beat.needed=true;
                next=beat.seconds;
                touchBeats[i]=beat;
            }
        }

        void ConfirmTouch(TouchBeat beat)
        {
            if (!contactSamples.TryGetValue(beat.clip,out var sample) || !sample.hasPoints ||
                sample.status!=CastContactStatus.Reached || sample.gapMeters>ContactToleranceMeters) return;

            // 作者可以允许手脚穿过布景来定位，但穿墙时不能触发对方的表演。
            if (!beat.source.TryContactSegments(beat.clip.limb,out var upper,out var joint,out var tip) ||
                HitsBeforeEndpoint(upper,joint,out _,out _) || HitsBeforeEndpoint(joint,tip,out _,out _) ||
                HitsBeforeEndpoint(tip,sample.target,out _,out _)) return;
            var surfacePoint=sample.target;
            if ((!beat.clip.HasSurface || beat.clip.localPoint!=Vector3.zero) &&
                !beat.target.TryVisibleContact(tip,ContactToleranceMeters,out surfacePoint)) return;
            var direction=beat.target.Root.position-beat.source.Root.position;
            direction=direction.sqrMagnitude>1e-8f ? direction.normalized : beat.source.Root.forward;
            var motion=Vector3.Dot(beat.target.Root.right,direction)>.3f && beat.target.ClipLength(CastMotion.HitSide)>0f
                ? CastMotion.HitSide : CastMotion.Hit;
            float duration=beat.target.ClipLength(motion);
            if (duration<=0f) return;
            confirmedTouches[beat.target.Id]=new CastTouchReaction {
                sourceId=beat.source.Id,targetId=beat.target.Id,contactId=beat.clip.id,beat=beat.seconds,
                point=surfacePoint,direction=direction,motion=motion,duration=duration
            };
        }

        void ApplyConfirmedTouches(float seconds)
        {
            foreach (var target in performers)
            {
                if (!confirmedTouches.TryGetValue(target.Id,out var hit)) continue;
                float age=seconds-hit.beat;
                if (age>0f && age<hit.duration) target.React(age,hit.motion);
            }
        }

        /// <summary>查询当前游标仍在播放的接触反应。接触已松开时，对方仍可以完成收势。</summary>
        public bool TryTouchReaction(string targetId,out CastTouchReaction reaction)
        {
            reaction=default;
            if (string.IsNullOrEmpty(targetId) || !byId.ContainsKey(targetId) ||
                !confirmedTouches.TryGetValue(targetId,out var hit)) return false;
            hit.age=lastTime-hit.beat;
            if (hit.age<0f || hit.age>=hit.duration) return false;
            reaction=hit;
            return true;
        }
    }
}
