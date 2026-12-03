using System;
using System.Collections.Generic;
using UnityEngine;

/* VRM 人形元数据按 glTF 节点编号引用关节，源文件可以完全使用自定义骨名。 */
internal static class VrmFingerBones
{
    [Serializable] internal sealed class Node {public int node;public string bone;}
    [Serializable] internal sealed class Old {public Node[] humanBones;}
    [Serializable] internal sealed class Modern {public HumanBones humanBones;}
    [Serializable] internal sealed class HumanBones
    {
        public Node hips,spine,chest,upperChest,neck,head,leftEye,rightEye;
        public Node leftShoulder,leftUpperArm,leftLowerArm,leftHand,rightShoulder,rightUpperArm,rightLowerArm,rightHand;
        public Node leftUpperLeg,leftLowerLeg,leftFoot,rightUpperLeg,rightLowerLeg,rightFoot;
        public Node leftThumbMetacarpal,leftThumbProximal,leftThumbDistal,rightThumbMetacarpal,rightThumbProximal,rightThumbDistal;
        public Node leftIndexProximal,leftIndexIntermediate,leftIndexDistal,rightIndexProximal,rightIndexIntermediate,rightIndexDistal;
        public Node leftMiddleProximal,leftMiddleIntermediate,leftMiddleDistal,rightMiddleProximal,rightMiddleIntermediate,rightMiddleDistal;
        public Node leftRingProximal,leftRingIntermediate,leftRingDistal,rightRingProximal,rightRingIntermediate,rightRingDistal;
        public Node leftLittleProximal,leftLittleIntermediate,leftLittleDistal,rightLittleProximal,rightLittleIntermediate,rightLittleDistal;
    }
    internal static Dictionary<string,Transform> Read(Old old,Modern modern,Transform[] nodes)
    {
        var found=new Dictionary<string,Transform>(StringComparer.OrdinalIgnoreCase);
        void Map(string role,Node value){if(!string.IsNullOrEmpty(role)&&value!=null&&value.node>=0&&value.node<nodes.Length)found[role]=nodes[value.node];}
        if(old?.humanBones!=null)foreach(var bone in old.humanBones)if(bone!=null)Map(bone.bone,bone);
        if(modern?.humanBones!=null)foreach(var field in typeof(HumanBones).GetFields()){
            string role=field.Name.Replace("ThumbProximal","ThumbIntermediate").Replace("ThumbMetacarpal","ThumbProximal");
            Map(role,(Node)field.GetValue(modern.humanBones));
        }
        return found;
    }
}
