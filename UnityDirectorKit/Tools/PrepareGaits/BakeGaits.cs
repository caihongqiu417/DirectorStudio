using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using CinematicDirector;
using UnityEditor;
using UnityEngine;

/* 离线将 CMU 骨段的朝向传到工作台的 Einar Generic 变形骨。输出 .anim 使用既有角色层级中的路径。 */
public static class BakeGaits
{
    [Serializable] class Job { public Take[] takes; }
    [Serializable] class Take { public string id,stem,label; public float duration,legLength; public float[] time; public Vector3[] root; public Joint[] joints; }
    [Serializable] class Joint { public string name,child; public Vector3 restUp; public Vector3[] aim,roll; }
    class Binding { public Joint joint; public Transform bone; public string path; public Quaternion basis; public Quaternion[] rotations; }

    public static void Run()
    {
        var data=JsonUtility.FromJson<Job>(File.ReadAllText(Environment.GetEnvironmentVariable("DIRECTOR_GAIT_INPUT")));
        var appearance=Resources.Load<CastAppearance>("DirectorCastProfiles/Einar");
        if(!AssetDatabase.IsValidFolder("Assets/BakedGaits"))AssetDatabase.CreateFolder("Assets","BakedGaits");
        foreach(var take in data.takes)Bake(appearance,take);
        AssetDatabase.SaveAssets();
    }

    static void Bake(CastAppearance appearance,Take take)
    {
        var actor=UnityEngine.Object.Instantiate(appearance.prefab);
        var animator=actor.GetComponentInChildren<Animator>();
        var bones=actor.GetComponentsInChildren<Transform>(true).Where(b=>b.name.StartsWith("DEF-"))
            .ToDictionary(b=>b.name);
        var pelvis=bones["DEF-Thighs_Center"];
        var left=bones["DEF-Thigh.L"];var right=bones["DEF-Thigh.R"];
        var forward=Vector3.Cross(right.position-left.position,Vector3.up).normalized;
        var facing=Quaternion.LookRotation(forward,Vector3.up);
        var leftToe=bones["DEF-Toes.L"];var rightToe=bones["DEF-Toes.R"];
        float neutralToe=Mathf.Min(leftToe.position.y,rightToe.position.y);
        var knee=bones["DEF-Knee.L"];var foot=bones["DEF-Foot.L"];
        float scale=(Vector3.Distance(left.position,knee.position)+Vector3.Distance(knee.position,foot.position))/take.legLength;
        var bindings=new List<Binding>();
        foreach(var joint in take.joints)
        {
            var bone=bones[joint.name];var aim=joint.child.Length==0?forward:(bones[joint.child].position-bone.position).normalized;
            if(aim.sqrMagnitude<.99f)throw new InvalidDataException("Coincident bind points: "+joint.name);
            var bindAxes=Quaternion.LookRotation(aim,facing*joint.restUp);
            bindings.Add(new Binding{joint=joint,bone=bone,path=AnimationUtility.CalculateTransformPath(bone,animator.transform),
                basis=Quaternion.Inverse(bindAxes)*bone.rotation,rotations=new Quaternion[take.time.Length]});
        }
        // 世界空间按父子顺序更新，再采集骨头相对于原父节点的旋转。现有的骨骼长度和缩放均保留。
        bindings.Sort((a,b)=>a.path.Count(c=>c=='/').CompareTo(b.path.Count(c=>c=='/')));
        var pelvisOrigin=pelvis.localPosition;var positions=new Vector3[take.time.Length];
        for(int f=0;f<take.time.Length;f++)
        {
            pelvis.localPosition=pelvisOrigin;
            foreach(var binding in bindings)
            {
                var j=binding.joint;
                binding.bone.rotation=facing*Quaternion.LookRotation(j.aim[f],j.roll[f])*binding.basis;
                binding.rotations[f]=binding.bone.localRotation;
            }
            Vector3 shift=facing*new Vector3(take.root[f].x,0,take.root[f].z)*scale;
            shift.y=neutralToe+take.root[f].y*scale-Mathf.Min(leftToe.position.y,rightToe.position.y);
            pelvis.position+=shift;positions[f]=pelvis.localPosition;
        }
        // 只在末段逐步接回首帧；跨循环的两端用相同导数，避免停一下再迈步。
        int last=take.time.Length-1;var endOffset=positions[0]-positions[last];
        for(int f=0;f<=last;f++)positions[f]+=endOffset*Seam(take.time[f]/take.duration);
        var clip=new AnimationClip{name=take.label,frameRate=30f,wrapMode=WrapMode.Loop};
        foreach(var b in bindings)
        {
            var q=b.rotations;Quaternion difference=q[0]*Quaternion.Inverse(q[last]);
            for(int f=0;f<=last;f++)
            {
                q[f]=Quaternion.Slerp(Quaternion.identity,difference,Seam(take.time[f]/take.duration))*q[f];
                if(f>0 && Quaternion.Dot(q[f-1],q[f])<0) q[f]=new Quaternion(-q[f].x,-q[f].y,-q[f].z,-q[f].w);
            }
            for(int axis=0;axis<4;axis++){int a=axis;Put(clip,b.path,"m_LocalRotation."+"xyzw"[axis],take.time,i=>q[i][a]);}
        }
        string pelvisPath=AnimationUtility.CalculateTransformPath(pelvis,animator.transform);
        for(int axis=0;axis<3;axis++){int a=axis;Put(clip,pelvisPath,"m_LocalPosition."+"xyz"[axis],take.time,i=>positions[i][a]);}
        clip.EnsureQuaternionContinuity();var settings=AnimationUtility.GetAnimationClipSettings(clip);settings.loopTime=true;
        AnimationUtility.SetAnimationClipSettings(clip,settings);
        AssetDatabase.CreateAsset(clip,"Assets/BakedGaits/"+take.label+".anim");
        // SampleAnimation independently confirms the newly written binding paths reach the actor's feet.
        clip.SampleAnimation(animator.gameObject,0);var start=foot.position;clip.SampleAnimation(animator.gameObject,take.duration*.5f);
        float swing=Vector3.Distance(foot.position,start);clip.SampleAnimation(animator.gameObject,take.duration);
        if(swing<.025f || Vector3.Distance(foot.position,start)>.001f)throw new InvalidDataException(take.id+" ankle did not move/loop: "+swing);
        Debug.Log("BAKED_GAIT "+take.id+" ankle at half-cycle "+swing+" m, samples "+(last+1));
        UnityEngine.Object.DestroyImmediate(actor);
    }

    static float Seam(float phase)=>Mathf.SmoothStep(0,1,Mathf.InverseLerp(.78f,1,phase));
    static void Put(AnimationClip clip,string path,string property,float[] time,Func<int,float> sample)
    {
        var keys=new Keyframe[time.Length];int last=time.Length-1;
        for(int i=0;i<=last;i++)
        {
            float velocity=i==0 || i==last ? (sample(1)-sample(last-1))/(time[1]+time[last]-time[last-1])
                : (sample(i+1)-sample(i-1))/(time[i+1]-time[i-1]);
            keys[i]=new Keyframe(time[i],sample(i),velocity,velocity);
        }
        AnimationUtility.SetEditorCurve(clip,EditorCurveBinding.FloatCurve(path,typeof(Transform),property),new AnimationCurve(keys));
    }
}
