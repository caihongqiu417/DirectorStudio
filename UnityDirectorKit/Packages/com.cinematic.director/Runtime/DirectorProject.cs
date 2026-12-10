using System;
using System.Collections.Generic;
using UnityEngine;

namespace CinematicDirector
{
    public enum DirectorFrameSize { Preview540, FullHD1080, UHD2160 }

    [Serializable]
    public sealed class DirectorProject
    {
        public int version = 1;
        public string title = "新排演";
        public float duration = 12f;
        public DirectorFrameSize outputSize;
        public bool losslessFrames;
        public bool framesOnly;
        public MapData map = new MapData();
        public LightingData lighting;
        public CastData cast = new CastData();
        public SkillData skills;
        public List<ShotPose> cameraKeys = new List<ShotPose>();
        public ShotPose viewPose;
        public bool followCameraTrack;
    }

    [Serializable]
    public sealed class ShotPose
    {
        public float time, yaw = 30, pitch = 42, distance = 24, focalLength = 34;
        public float roll;
        public Vector3 target;
        public string[] subjects;
        public Vector3 subjectOffset;
        // 0 表示沿用手调的拍摄距离。正值为演员包围盒占可见画幅宽或高的最大比例。
        public float subjectFill;

        public ShotPose Copy()
        {
            var copy=(ShotPose)MemberwiseClone();
            if(subjects!=null) copy.subjects=(string[])subjects.Clone();
            return copy;
        }
    }

    // 采样作品中的机位。运镜、编辑时轨道视图与最终输出共用同一相机姿态。
    internal sealed partial class DirectorCamera
    {
        public ShotPose pose = new ShotPose();
        public bool useKeys;
        public readonly Camera camera;
        public DirectorCamera(Camera output) { camera = output; }

        public const float SensorHeightMm=24f;
        public ShotPose Sample(float seconds, List<ShotPose> keys,bool resolve=true)
        {
            if(!useKeys || keys.Count==0) return resolve?Resolve(pose):pose;
            int right=keys.FindIndex(k=>k.time>seconds);
            if(right<=0) {
                var only=right<0?keys[keys.Count-1]:keys[0];
                return resolve?Resolve(only):only;
            }
            var a=keys[right-1];
            var b=keys[right];
            float t=Mathf.SmoothStep(0,1,Mathf.InverseLerp(a.time,b.time,seconds));
            if(t==0) return resolve?Resolve(a):a;

            bool shared=SameSubjects(a.subjects,b.subjects) && (a.subjectFill>0)==(b.subjectFill>0);
            if(!shared){a=Resolve(a);b=Resolve(b);}
            var blend=new ShotPose {target=Vector3.Lerp(a.target,b.target,t),yaw=Mathf.LerpAngle(a.yaw,b.yaw,t),
                pitch=Mathf.Lerp(a.pitch,b.pitch,t),roll=Mathf.LerpAngle(a.roll,b.roll,t),distance=Mathf.Lerp(a.distance,b.distance,t),
                focalLength=Mathf.Lerp(a.focalLength,b.focalLength,t)};
            if(!shared)return blend;
            blend.subjects=a.subjects;
            blend.subjectOffset=Vector3.Lerp(a.subjectOffset,b.subjectOffset,t);
            blend.subjectFill=Mathf.Lerp(a.subjectFill,b.subjectFill,t);
            return resolve?Resolve(blend):blend;
        }

        public void Apply(float seconds, List<ShotPose> keys)
        {
            var p=Sample(seconds,keys);
            var rotation = Quaternion.Euler(p.pitch,p.yaw,p.roll);
            camera.transform.SetPositionAndRotation(p.target - rotation * Vector3.forward * p.distance, rotation);
            camera.fieldOfView = Camera.FocalLengthToFieldOfView(p.focalLength,SensorHeightMm);
        }
    }
}
