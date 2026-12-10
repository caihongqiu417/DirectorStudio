using System;
using System.Collections.Generic;
using UnityEngine;

namespace CinematicDirector
{
    internal sealed partial class DirectorCamera
    {
        public IList<CastPerformer> Cast { private get; set; }

        static bool SameSubjects(string[] a,string[] b)
        {
            if(a==null || b==null || a.Length!=b.Length || a.Length==0)return false;
            for(int i=0;i<a.Length;i++) if(a[i]!=b[i])return false;
            return true;
        }

        public ShotPose Resolve(ShotPose authored)
        {
            if(authored.subjects==null || authored.subjects.Length==0 || Cast==null)return authored;
            var result=authored.Copy();
            result.subjects=null;
            result.subjectFill=0;
            result.subjectOffset=Vector3.zero;
            Bounds group=default;
            bool found=false;
            foreach(var actor in Cast)
            {
                if(Array.IndexOf(authored.subjects,actor.Id)<0)continue;
                if(found)group.Encapsulate(actor.FramingBounds);
                else {group=actor.FramingBounds;found=true;}
            }
            // 某份工程可以暂缺演员资源。保留关键帧所记的拍摄中心与距离，重绑后再跟随。
            if(!found)return result;
            result.target=group.center+authored.subjectOffset;
            if(authored.subjectFill<=0)return result;

            float vertical=(SensorHeightMm*.5f)/authored.focalLength*Mathf.Clamp(authored.subjectFill,.01f,1f);
            float horizontal=vertical*camera.aspect;
            var rotation=Quaternion.Inverse(Quaternion.Euler(authored.pitch,authored.yaw,authored.roll));
            float distance=camera.nearClipPlane;
            foreach(var actor in Cast)
            {
                if(Array.IndexOf(authored.subjects,actor.Id)<0)continue;
                var bounds=actor.FramingBounds;
                Vector3 lo=bounds.min,hi=bounds.max;
                for(int i=0;i<8;i++)
                {
                    Vector3 corner=new Vector3((i&1)==0?lo.x:hi.x,(i&2)==0?lo.y:hi.y,(i&4)==0?lo.z:hi.z);
                    Vector3 p=rotation*(corner-result.target);
                    // 给定机位朝向与焦距，解出这个顶点能留在目标画幅内所需的最近拍摄距离。
                    float needed=Mathf.Max(Mathf.Abs(p.x)/horizontal,Mathf.Abs(p.y)/vertical);
                    distance=Mathf.Max(distance,Mathf.Max(camera.nearClipPlane,needed)-p.z);
                }
            }
            result.distance=distance;
            return result;
        }
    }
}
