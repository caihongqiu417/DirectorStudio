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
    void ExchangeStudy(string list)
    {
        foreach(string file in File.ReadAllLines(list)){
            app.OpenPath(file);
            var cue=app.Project.handoffs[0];
            string destination=Path.Combine(dir,Path.GetFileNameWithoutExtension(file));
            Directory.CreateDirectory(destination);
            var timings=new double[48];var watch=new System.Diagnostics.Stopwatch();
            for(int i=-12;i<timings.Length;i++){
                watch.Restart();app.Seek(59+(i+12)%9);watch.Stop();
                if(i>=0)timings[i]=watch.Elapsed.TotalMilliseconds;
            }
            Array.Sort(timings);
            File.WriteAllText(Path.Combine(destination,"SeekMs.txt"),string.Format(System.Globalization.CultureInfo.InvariantCulture,
                "48 warm samples, 59..67: P50 {0:F2} ms, P95 {1:F2} ms",timings[24],timings[45]));
            bool seen=false;
            foreach(int frame in new[]{49,58,61,62,63,64,65,68,72,76,82,63}){
                app.Seek(frame);
                prop=app.GetComponent<SetDesigner>().PropTransform(cue.prop);
                app.Stage.TryGetContact(cue.id,out var contact);
                var mesh=new Frame{frame=frame,owner=contact.owner,prop=GetProp(),scale=prop.lossyScale};
                mesh.hands.Add(Skin(cue.giver,cue.giverHand));mesh.hands.Add(Skin(cue.receiver,cue.receiverHand));
                string path=Path.Combine(destination,"mesh-"+frame+".json");
                var json=JsonUtility.ToJson(mesh);
                if(frame==63){if(seen)path=Path.Combine(destination,"rewind.json");seen=true;}
                File.WriteAllText(path,json);
                if(frame==63)ExchangeViews(destination);
            }
        }
    }
    void ExchangeViews(string destination)
    {
        var cam=app.Stage.FilmCamera;var pos=cam.transform.position;var rot=cam.transform.rotation;
        var focus=cam.focusDistance;var focal=cam.focalLength;var near=cam.nearClipPlane;
        var old=cam.targetTexture;var active=RenderTexture.active;var rect=cam.rect;
        var rt=RenderTexture.GetTemporary(800,500,24);var tex=new Texture2D(800,500,TextureFormat.RGB24,false);
        try{
            cam.targetTexture=rt;cam.rect=new Rect(0,0,1,1);cam.nearClipPlane=.01f;
            foreach(string angle in new[]{"主镜头","斜侧","背面"}){
                if(angle!="主镜头"){
                    var dir=(angle=="斜侧"?new Vector3(.72f,.48f,-.85f):new Vector3(0,.3f,1)).normalized;
                    cam.transform.SetPositionAndRotation(prop.position+dir*.38f,Quaternion.LookRotation(-dir));cam.focalLength=35;cam.focusDistance=.38f;
                }
                cam.Render();RenderTexture.active=rt;tex.ReadPixels(new Rect(0,0,800,500),0,0);tex.Apply();
                File.WriteAllBytes(Path.Combine(destination,angle+".png"),tex.EncodeToPNG());
            }
        }finally{
            cam.targetTexture=old;cam.rect=rect;cam.nearClipPlane=near;RenderTexture.active=active;RenderTexture.ReleaseTemporary(rt);
            Destroy(tex);cam.transform.SetPositionAndRotation(pos,rot);cam.focalLength=focal;cam.focusDistance=focus;
        }
    }
    IEnumerator Start(){
        yield return null;int code=0;try{
            dir=Environment.GetEnvironmentVariable("GRIP_EVIDENCE");app=FindFirstObjectByType<DirectorApp>();
            string cases=Environment.GetEnvironmentVariable("GRIP_EXCHANGE_CASES");
            if(!string.IsNullOrEmpty(cases)){ExchangeStudy(cases);Application.Quit(0);yield break;}
            app.OpenPath(Environment.GetEnvironmentVariable("GRIP_PROJECT"));
            foreach(int f in new[]{63,76,82}){
                app.Seek(f);prop=app.GetComponent<SetDesigner>().PropTransform("compass");app.Stage.TryGetContact("pass",out var contact);
                var sample=new Frame{frame=f,owner=contact.owner,prop=GetProp()};sample.hands.Add(Skin("giver","Right"));sample.hands.Add(Skin("receiver","Left"));
                File.WriteAllText(Path.Combine(dir,"mesh-"+f+".json"),JsonUtility.ToJson(sample));
            }
            SurfaceChecks();
        }catch(Exception ex){Debug.LogException(ex);code=2;}Application.Quit(code);
    }
}
