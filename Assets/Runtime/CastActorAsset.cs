using System;
using UnityEngine;

/* 演员库的一条可分发记录。模型、动作与表情网格由编辑侧准备，Player 只读这些资源。 */
public sealed class CastActorAsset : ScriptableObject
{
    public string actorKey;
    public GameObject model;
    public Material palette;
    public AnimationClip[] clips;
    public AvatarMask upperBody;
    public MotionCandidate[] locomotion;
    public bool puppetFace;
    public string headBone="head", leftEyeBone="", rightEyeBone="";
    public float modelYaw;
    public TextAsset eyeLookProfile;
    public string[] facialSuffixes;
    public Mesh faceMesh;
    public Material[] faceMaterials;
    [NonSerialized] public string[] clipNames;

    public AnimationClip FindClip(string name)
    {
        foreach (AnimationClip clip in clips) if (clip.name == name) return clip;
        return null;
    }
}
