using System;
using System.Collections;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using UnityEngine;

public sealed partial class StagePlayback
{
    internal Renderer[] GuardStudyParts(string id)=>actors[id].visible;
}

// 从已经打包复开的同一工程读取最终蒙皮。靴、手套、指端是否可见，以演员当前启用的网格为准。
public sealed class GuardSkinProbe : MonoBehaviour
{
    sealed class Patch
    {
        public SkinnedMeshRenderer skin;
        public int region;
        public int[] vertices,faces;
        public Mesh baked=new Mesh();
    }
    static readonly string[] Joints={"LeftFoot","RightFoot","LeftHand","RightHand"};
    static List<Patch> Patches(DirectorApp app,string actor)
    {
        var patches=new List<Patch>();
        var rig=app.Stage.PoseRigForActor(actor);
        foreach(var skin in app.Stage.GuardStudyParts(actor).OfType<SkinnedMeshRenderer>()){
            if(!skin.enabled || !skin.gameObject.activeInHierarchy)continue;
            var mesh=skin.sharedMesh;var weights=mesh.boneWeights;var all=mesh.triangles;
            for(int region=0;region<Joints.Length;region++){
                var bone=rig.Bone(Joints[region]);
                var joints=Array.ConvertAll(skin.bones,b=>b && (b==bone || b.IsChildOf(bone)));
                if(!Array.Exists(joints,v=>v))continue;
                var lookup=new int[weights.Length];var picked=new List<int>();
                for(int i=0;i<weights.Length;i++){
                    var w=weights[i];float total=(joints[w.boneIndex0]?w.weight0:0)+(joints[w.boneIndex1]?w.weight1:0)+
                        (joints[w.boneIndex2]?w.weight2:0)+(joints[w.boneIndex3]?w.weight3:0);
                    lookup[i]=-1;
                    if(total<.5f)continue;
                    lookup[i]=picked.Count;picked.Add(i);
                }
                if(picked.Count==0)continue;
                var faces=new List<int>();
                for(int i=0;i<all.Length;i+=3){
                    int x=lookup[all[i]],y=lookup[all[i+1]],z=lookup[all[i+2]];
                    if(x<0||y<0||z<0)continue;
                    faces.Add(x);faces.Add(y);faces.Add(z);
                }
                patches.Add(new Patch{skin=skin,region=region,vertices=picked.ToArray(),faces=faces.ToArray()});
            }
        }
        return patches;
    }
    static void Write(BinaryWriter output,Vector3 p){output.Write(p.x);output.Write(p.y);output.Write(p.z);}
    IEnumerator Start()
    {
        yield return null;
        try{
            var app=GetComponent<DirectorApp>();var doc=app.Project;var parts=doc.actors.Select(a=>Patches(app,a.id)).ToArray();
            string folder=Environment.GetEnvironmentVariable("GUARD_SKIN_DIR");
            using(var data=new BinaryWriter(File.Create(Path.Combine(folder,"skin.dat")))){
                data.Write(doc.duration);
                foreach(var actor in parts){
                    data.Write(actor.Count);
                    foreach(var patch in actor){
                        data.Write(patch.region);data.Write(patch.vertices.Length);data.Write(patch.faces.Length);
                        foreach(int index in patch.faces)data.Write(index);
                    }
                }
                for(int frame=0;frame<doc.duration;frame++){
                    app.Seek(frame);
                    for(int actor=0;actor<parts.Length;actor++){
                        var rig=app.Stage.PoseRigForActor(doc.actors[actor].id);
                        foreach(var joint in Joints)Write(data,rig.Bone(joint).position);
                        foreach(var p in parts[actor]){
                            p.skin.BakeMesh(p.baked,false);var v=p.baked.vertices;
                            foreach(int i in p.vertices)Write(data,p.skin.transform.TransformPoint(v[i]));
                        }
                    }
                }
            }
            foreach(var actor in parts)foreach(var p in actor)Destroy(p.baked);
            Application.Quit();
        }catch(Exception ex){Debug.LogException(ex);Application.Quit(1);}
    }
}
