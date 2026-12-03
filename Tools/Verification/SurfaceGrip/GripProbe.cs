using System;
using System.IO;
using System.Collections;
using System.Collections.Generic;
using System.Linq;
using System.Reflection;
using UnityEngine;

public sealed partial class StagePlayback {
    internal Transform GripQaActor(string id)=>actors[id].root.transform;
    internal Dictionary<Transform,int> GripQaRoles(string id,string side){
        var map=new Dictionary<Transform,int>();var v=actors[id];var wrist=v.poseRig.Bone(side+"Hand");if(wrist!=null)map[wrist]=0;
        if(!v.grips.TryGetValue(side,out var grip))return map;
        var fingers=(Array)typeof(ActorHandGrip).GetField("fingers",BindingFlags.Instance|BindingFlags.NonPublic).GetValue(grip);
        for(int d=0;d<5;d++){var finger=fingers.GetValue(d);if(finger==null)continue;var joints=(Transform[])finger.GetType().GetField("joints",BindingFlags.Instance|BindingFlags.Public|BindingFlags.NonPublic).GetValue(finger);
            for(int i=0;i<Math.Min(3,joints.Length);i++)map[joints[i]]=1+3*d+i;
        }return map;
    }
}

// 独立 Player 的读数使用最终蒙皮，而非驱动骨的胶囊或末端标记。
public sealed partial class SurfaceGripProbe:MonoBehaviour {
    [Serializable] public class Part {
        public string node,mesh,material;public List<Vector3> positions=new List<Vector3>(),normals=new List<Vector3>();
        public List<int> indices=new List<int>(),skinRole=new List<int>();
    }
    [Serializable] public class Hand {
        public string actor,side;public Vector3 palmNormal;public List<Part> parts=new List<Part>();public List<string> skipped=new List<string>();
    }
    [Serializable] public class Frame {
        public int frame;public string owner;public Vector3 scale=Vector3.one;public List<Part> prop=new List<Part>();public List<Hand> hands=new List<Hand>();
    }
    string dir;DirectorApp app;Transform prop;
    int Role(BoneWeight w,int[] labels){
        var scores=new float[16];float total=0;
        void Add(int bone,float weight){if(weight<=0)return;int role=labels[bone];if(role<0)return;scores[role]+=weight;total+=weight;}
        Add(w.boneIndex0,w.weight0);Add(w.boneIndex1,w.weight1);Add(w.boneIndex2,w.weight2);Add(w.boneIndex3,w.weight3);
        if(total<.5f)return -1;int best=0;for(int j=1;j<scores.Length;j++)if(scores[j]>scores[best])best=j;return best;
    }
    Vector3 Point(Transform t,Vector3 p)=>prop.InverseTransformPoint(t.TransformPoint(p));
    Hand Skin(string id,string side){
        var hand=new Hand{actor=id,side=side};app.Stage.TryGetPalmNormal(id,side,out var n);hand.palmNormal=prop.InverseTransformDirection(n);
        var boneRegions=app.Stage.GripQaRoles(id,side);
        foreach(var skin in app.Stage.GripQaActor(id).GetComponentsInChildren<SkinnedMeshRenderer>()){
            if(!skin.enabled||skin.sharedMesh==null||!skin.sharedMesh.isReadable)continue;
            var src=skin.sharedMesh;var labels=skin.bones.Select(b=>b!=null&&boneRegions.TryGetValue(b,out int k)?k:-1).ToArray();
            if(!labels.Any(x=>x>=0)){hand.skipped.Add(skin.name+" (no hand weights)");continue;}
            var weights=src.boneWeights;var roles=weights.Select(w=>Role(w,labels)).ToArray();
            var mesh=new Mesh();try{
                skin.BakeMesh(mesh,true);var vs=mesh.vertices;var ns=mesh.normals;var mats=skin.sharedMaterials;
                var world=skin.localToWorldMatrix;var norm=world.inverse.transpose;
                for(int sub=0;sub<mesh.subMeshCount;sub++){
                    string mat=mats[sub].name;var part=new Part{node=skin.name,mesh=src.name,material=mat};var remap=new Dictionary<int,int>();
                    int Id(int i){if(remap.TryGetValue(i,out int j))return j;j=part.positions.Count;remap.Add(i,j);part.positions.Add(prop.InverseTransformPoint(world.MultiplyPoint3x4(vs[i])));part.normals.Add(prop.InverseTransformDirection(norm.MultiplyVector(ns[i])).normalized);part.skinRole.Add(roles[i]);return j;}
                    var ix=mesh.GetTriangles(sub);for(int i=0;i<ix.Length;i+=3){
                        if(roles[ix[i]]<0||roles[ix[i+1]]<0||roles[ix[i+2]]<0)continue;
                        part.indices.Add(Id(ix[i]));part.indices.Add(Id(ix[i+1]));part.indices.Add(Id(ix[i+2]));
                    }
                    if(part.indices.Count>0)hand.parts.Add(part);else hand.skipped.Add(skin.name+" / "+mat+" (no hand faces)");
                }
            }finally{Destroy(mesh);}
        }return hand;
    }
    List<Part> GetProp(){
        var parts=new List<Part>();
        foreach(var mf in prop.GetComponentsInChildren<MeshFilter>()){
            var mesh=mf.sharedMesh;if(mesh==null||!mesh.isReadable)continue;var mr=mf.GetComponent<MeshRenderer>();if(mr==null||!mr.enabled)continue;
            for(int s=0;s<mesh.subMeshCount;s++){var p=new Part{node=mf.name,mesh=mesh.name,material=mr.sharedMaterials[s].name};
                p.positions.AddRange(mesh.vertices.Select(v=>Point(mf.transform,v)));p.indices.AddRange(mesh.GetTriangles(s));parts.Add(p);}
        }return parts;
    }
    IEnumerator Start(){
        yield return null;int code=0;try{
            dir=Environment.GetEnvironmentVariable("GRIP_EVIDENCE");app=FindFirstObjectByType<DirectorApp>();app.OpenPath(Environment.GetEnvironmentVariable("GRIP_PROJECT"));
            foreach(int f in new[]{63,76,82}){
                app.Seek(f);prop=app.GetComponent<SetDesigner>().PropTransform("compass");app.Stage.TryGetContact("pass",out var contact);
                var sample=new Frame{frame=f,owner=contact.owner,prop=GetProp()};sample.hands.Add(Skin("giver","Right"));sample.hands.Add(Skin("receiver","Left"));
                File.WriteAllText(Path.Combine(dir,"mesh-"+f+".json"),JsonUtility.ToJson(sample));
            }
            SurfaceChecks();
        }catch(Exception ex){Debug.LogException(ex);code=2;}Application.Quit(code);
    }
}
