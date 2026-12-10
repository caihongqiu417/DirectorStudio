using System;
using System.Collections.Generic;
using System.Linq;
using UnityEngine;

namespace CinematicDirector
{
    public sealed partial class DirectorWorkbench
    {
        bool pickShotSubjects;

        public bool FollowShotTrack
        {
            get=>lens.useKeys;
            set=>lens.useKeys=value;
        }

        /// <summary>读取光标处的镜头设置副本，可改焦距、朝向或构图偏移，再用 SetShot 写回。</summary>
        public ShotPose ReadShot() => lens.Sample(cursor,project.cameraKeys,false).Copy();

        /// <summary>切到手动调镜。调用 RecordShotKey 后，本次修改才会写入时间线。</summary>
        public void SetShot(ShotPose shot)
        {
            lens.pose=shot.Copy();
            lens.useKeys=false;
        }

        /// <summary>按秒定位并停在该帧。演员、技能和镜头在同一个 LateUpdate 求值。</summary>
        public void Seek(float seconds)
        {
            if(recording)return;
            cursor=Mathf.Clamp(seconds,0,project.duration);
            playing=false;
        }

        void EditCurrentShot()
        {
            if(!lens.useKeys)return;
            lens.pose=lens.Sample(cursor,project.cameraKeys,false).Copy();
            lens.useKeys=false;
        }

        internal ShotPose StorePose(ShotPose pose)
        {
            var copy=pose.Copy();
            if(copy.subjects!=null && copy.subjects.Length>0)
            {
                var world=lens.Resolve(copy);
                copy.target=world.target;
                copy.distance=world.distance;
            }
            return copy;
        }

        /// <summary>将当前镜头绑定到这些演员的稳定编号。空集合固定当前机位，画幅占比为零时沿用拍摄距离。</summary>
        public bool SetShotSubjects(IReadOnlyList<string> actorIds,float frameFill=.78f)
        {
            if(actorIds==null || frameFill<0 || frameFill>1)return false;
            var ids=actorIds.Distinct().OrderBy(id=>id,StringComparer.Ordinal).ToArray();
            if(ids.Any(id=>!cast.Performers.Any(actor=>actor.Id==id)))return false;
            var world=lens.Sample(cursor,project.cameraKeys).Copy();
            EditCurrentShot();
            if(ids.Length==0)lens.pose=world;
            else
            {
                lens.pose.subjects=ids;
                lens.pose.subjectOffset=Vector3.zero;
                lens.pose.subjectFill=frameFill;
                lens.pose.distance=world.distance;
                lens.pose.target=lens.Resolve(lens.pose).target;
            }
            return true;
        }

        public void RecordShotKey()
        {
            var key=StorePose(lens.Sample(cursor,project.cameraKeys,false));
            key.time=Mathf.Round(cursor*Fps)/Fps;
            project.cameraKeys.RemoveAll(k=>Mathf.Abs(k.time-key.time)<.5f/Fps);
            project.cameraKeys.Add(key);
            project.cameraKeys.Sort((a,b)=>a.time.CompareTo(b.time));
            status="已记录机位　"+key.time.ToString("0.00")+" s";
        }

        void DrawShotSubjects()
        {
            var pose=lens.Sample(cursor,project.cameraKeys,false);
            int count=pose.subjects?.Length??0;
            pickShotSubjects=GUILayout.Toggle(pickShotSubjects,count==0?"跟拍演员":$"跟拍演员　{count} 人",GUI.skin.button);
            if(!pickShotSubjects)return;
            if(cast.Performers.Count==0){GUILayout.Label("先在演员页加入本镜头要拍的人。");return;}
            var selection=new List<string>(pose.subjects??Array.Empty<string>());
            foreach(var actor in cast.Performers)
            {
                bool before=selection.Contains(actor.Id);
                bool after=GUILayout.Toggle(before,actor.Label);
                if(before==after)continue;
                if(after)selection.Add(actor.Id);else selection.Remove(actor.Id);
                SetShotSubjects(selection,count==0?.78f:pose.subjectFill);
            }
            if(count>0 && GUILayout.Button("固定在当前机位"))SetShotSubjects(Array.Empty<string>());
        }
    }
}
