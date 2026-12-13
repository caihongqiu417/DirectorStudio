using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Text.RegularExpressions;
using UnityEditor;
using UnityEditor.SceneManagement;
using UnityEngine;
using UnityEngine.Rendering;
using UnityEngine.SceneManagement;

namespace Zaojing
{
    // Uses the ScriptedImporter supplied by Unity's com.unity.cloud.gltfast.
    // No dependency on the Director project or runtime rendering components.
    public static class ZaojingImport
    {
#pragma warning disable 0649
        [Serializable] class Sun { public float[] toward,color; public float intensity; }
        [Serializable] class Lamp { public string type,color; public float distance,power,cone; }
        [Serializable] class MeshRef { public string hash; public float[] min,max; }
        [Serializable] class Marker { public string id; public float[] translation; public string[] tags; }
        [Serializable] class Profile { public string worldId; public float step,radius,height; public Vector3[] points; }
        [Serializable] class Layout {
            public string format,coordinates,title,id;
            public MeshRef[] meshes;
            public Node[] nodes;
            public Marker[] markers;
            public Sun sun;
        }
        [Serializable] class Node {
            public string id,sourceId,mesh,collision,kind,group,name,note;
            public bool locked;
            public float[] translation,rotation,scale;
            public Lamp light;
        }
#pragma warning restore 0649
        static Vector3 Vec(float[] v) => new Vector3(v[0],v[1],v[2]);
        static Vector3 Point(float[] v) => new Vector3(-v[0],v[1],v[2]);
        static Quaternion Rotation(float[] q) => new Quaternion(q[0],-q[1],-q[2],q[3]);
        // Three's Lambert term contains 1/pi. Unity's built-in standard
        // shader omits it, as reflected in glTFast's light import path.
        // Preserve radiance channel ratios on projects where Unity
        // multiplies light values before converting the result to linear.
        static void ApplyLight(Light light,Color linear,float value)
        {
            bool builtin=GraphicsSettings.currentRenderPipeline==null;
            float level=builtin?value/Mathf.PI:value;
            var colour=linear.gamma;
            if(builtin&&!GraphicsSettings.lightsUseLinearIntensity&&level>0){
                var encoded=(linear*level).gamma;
                level=Mathf.LinearToGammaSpace(level);
                colour=new Color(encoded.r/level,encoded.g/level,encoded.b/level,1);
            }
            light.color=colour;
            light.intensity=level;
        }
        static string Digest(string path){
            using(var sha=SHA256.Create())
            using(var f=File.OpenRead(path))
                return BitConverter.ToString(sha.ComputeHash(f)).Replace("-","").ToLowerInvariant();
        }

        [MenuItem("Tools/造境/从交换清单新建场景")]
        public static void Choose()
        {
            string path=EditorUtility.OpenFilePanel("选择 manifest.json","","json");
            if(string.IsNullOrEmpty(path))return;
            var doc=Read(path);
            if(EditorUtility.DisplayDialog("导入预览",doc.title+" · "+doc.nodes.Length+" 个节点，"+
                doc.meshes.Length+" 个独立模型。在新目录生成一个新场景。","继续","取消"))Import(path,doc);
        }
        public static void Batch()
        {
            string path=Environment.GetEnvironmentVariable("ZAOJING_MANIFEST");
            Import(path,Read(path));
        }
        static Layout Read(string path){
            var doc=JsonUtility.FromJson<Layout>(File.ReadAllText(path));
            if(doc.format!="zaojing/exchange@1"||doc.coordinates!="RH_Y_UP_METRES_XYZW")
                throw new InvalidDataException("Unknown exchange format");
            if(doc.nodes.Select(n=>n.id).Distinct().Count()!=doc.nodes.Length)
                throw new InvalidDataException("Duplicate object identity");
            return doc;
        }
        static void Import(string path,Layout doc)
        {
            var old=SceneManager.GetActiveScene();
            // Batch startup gives us a single untitled scene. Unity disallows
            // additive loads beside that scene. Never discard interactive work.
            bool batch=Application.isBatchMode&&string.IsNullOrEmpty(old.path)&&!old.isDirty&&SceneManager.sceneCount==1;
            if(!batch&&string.IsNullOrEmpty(old.path)&&!EditorSceneManager.SaveScene(old))return;
            var models=new Dictionary<string,GameObject>();
            string folder="Assets/Zaojing_"+Guid.NewGuid().ToString("N").Substring(0,12);
            Directory.CreateDirectory(folder);
            foreach(var mesh in doc.meshes){
                if(!Regex.IsMatch(mesh.hash,@"\A[0-9a-f]{64}\z"))throw new InvalidDataException("Invalid mesh hash");
                string file=mesh.hash+".glb",src=Path.Combine(Path.GetDirectoryName(path),"Models",file);
                string dest=folder+"/"+file;
                if(Digest(src)!=mesh.hash)throw new InvalidDataException("Hash mismatch "+file);
                File.Copy(src,dest,false);
            }
            AssetDatabase.Refresh(ImportAssetOptions.ForceSynchronousImport);
            foreach(var mesh in doc.meshes){
                var prefab=AssetDatabase.LoadAssetAtPath<GameObject>(folder+"/"+mesh.hash+".glb");
                if(!prefab)throw new InvalidDataException("GLB not imported. Install Unity glTFast 6.12.1 and verify the importer.");
                var renderers=prefab.GetComponentsInChildren<MeshRenderer>();
                if(renderers.Length==0||renderers.Any(r=>r.sharedMaterials.Any(mat=>!mat)))throw new InvalidDataException("Missing mesh or material "+mesh.hash);
                var b=renderers[0].bounds;
                foreach(var r in renderers)b.Encapsulate(r.bounds);
                Vector3 min=Point(mesh.min),max=Point(mesh.max);
                if((Vector3.Min(min,max)-b.min).magnitude>.002f||(Vector3.Max(min,max)-b.max).magnitude>.002f)
                    throw new InvalidDataException("Pivot or size drift "+mesh.hash+" "+b);
                models.Add(mesh.hash,prefab);
            }
            // Keep the current scene and all unsaved objects untouched.
            var scene=EditorSceneManager.NewScene(NewSceneSetup.EmptyScene,batch?NewSceneMode.Single:NewSceneMode.Additive);
            SceneManager.SetActiveScene(scene);
            string saved=folder+"/Layout.unity";
            try{
                var groups=new Dictionary<string,Transform>();
                foreach(var n in doc.nodes){
                    if(!groups.TryGetValue(n.group??"",out var group)){
                        group=new GameObject(string.IsNullOrEmpty(n.group)?doc.title:n.group).transform;
                        groups.Add(n.group??"",group);
                    }
                    var go=new GameObject(n.name);
                    go.transform.SetParent(group,false);
                    go.transform.SetPositionAndRotation(Point(n.translation),Rotation(n.rotation));
                    go.transform.localScale=Vec(n.scale);
                    var id=go.AddComponent<ZaojingItem>();
                    id.id=n.id;id.sourceId=n.sourceId;id.kind=n.kind;id.sourceLocked=n.locked;
                    id.note=n.note;id.meshSha256=n.mesh;id.collision=n.collision;
                    if(!string.IsNullOrEmpty(n.mesh)){
                        var copy=(GameObject)PrefabUtility.InstantiatePrefab(models[n.mesh],go.transform);
                        if(n.collision!="none")foreach(var mf in copy.GetComponentsInChildren<MeshFilter>())
                            mf.gameObject.AddComponent<MeshCollider>().sharedMesh=mf.sharedMesh;
                    }
                    if(n.kind=="light"){
                        var holder=new GameObject("Emitter");
                        holder.transform.SetParent(go.transform,false);
                        holder.transform.localRotation=Quaternion.Euler(90,0,0);
                        var light=holder.AddComponent<Light>();
                        light.type=n.light.type=="spot"?LightType.Spot:LightType.Point;
                        ColorUtility.TryParseHtmlString(n.light.color,out var c);
                        ApplyLight(light,c.linear,n.light.power);
                        light.range=n.light.distance;
                        light.spotAngle=n.light.cone;
                    }
                }
                var sun=new GameObject("Sun").AddComponent<Light>();
                sun.type=LightType.Directional;
                ApplyLight(sun,new Color(doc.sun.color[0],doc.sun.color[1],doc.sun.color[2]),doc.sun.intensity);
                sun.transform.rotation=Quaternion.LookRotation(-Point(doc.sun.toward));
                sun.shadows=LightShadows.Soft;
                RenderSettings.sun=sun;
                Debug.Log($"ZAOJING_SUN source={doc.sun.intensity} intensity={sun.intensity} colour={sun.color} space={QualitySettings.activeColorSpace} linearIntensity={GraphicsSettings.lightsUseLinearIntensity} shadows={sun.shadows}");
                foreach(var m in doc.markers??Array.Empty<Marker>()){
                    var marker=new GameObject(m.id).AddComponent<ZaojingItem>();
                    marker.id="@marker:"+m.id;marker.sourceId=m.id;marker.kind="marker";marker.tags=m.tags;
                    marker.transform.position=Point(m.translation);
                }
                if(!EditorSceneManager.SaveScene(scene,saved))throw new IOException("Scene save failed");
            }finally{
                if(!batch){
                    SceneManager.SetActiveScene(old);
                    EditorSceneManager.CloseScene(scene,true);
                }
            }
            var reloaded=EditorSceneManager.OpenScene(saved,batch?OpenSceneMode.Single:OpenSceneMode.Additive);
            try{
                var items=reloaded.GetRootGameObjects().SelectMany(o=>o.GetComponentsInChildren<ZaojingItem>()).ToDictionary(i=>i.id);
                var daylight=reloaded.GetRootGameObjects().SelectMany(o=>o.GetComponentsInChildren<Light>())
                    .Single(l=>l.type==LightType.Directional);
                if(daylight.shadows!=LightShadows.Soft||Vector3.Angle(daylight.transform.forward,-Point(doc.sun.toward))>.1f)
                    throw new InvalidDataException("Directional light changed");
                if(GraphicsSettings.currentRenderPipeline==null){
                    var actual=GraphicsSettings.lightsUseLinearIntensity
                        ?daylight.color.linear*daylight.intensity:(daylight.color*daylight.intensity).linear;
                    var target=Vec(doc.sun.color)*(doc.sun.intensity/Mathf.PI);
                    if((new Vector3(actual.r,actual.g,actual.b)-target).magnitude>.001f*(1+target.magnitude))
                        throw new InvalidDataException("Directional light energy changed");
                }
                foreach(var n in doc.nodes){
                    var t=items[n.id].transform;
                    if((t.position-Point(n.translation)).magnitude>.0001f ||
                        (t.localScale-Vec(n.scale)).magnitude>.0001f ||
                        Quaternion.Angle(t.rotation,Rotation(n.rotation))>.1f)
                        throw new InvalidDataException("Transform drift "+n.id);
                }
                Physics.SyncTransforms();
                foreach(var m in doc.markers??Array.Empty<Marker>())
                    if((items["@marker:"+m.id].transform.position-Point(m.translation)).magnitude>.0001f)
                        throw new InvalidDataException("Marker drift "+m.id);
                var terrain=items["@terrain"].GetComponentsInChildren<MeshCollider>();
                var ray=new Ray(Vector3.up*10000f,Vector3.down);
                if(!terrain.Any(c=>c.Raycast(ray,out _,20000f)))throw new InvalidDataException("Floor missed");
                var walk=Environment.GetEnvironmentVariable("ZAOJING_WALK");
                var profile=Environment.GetEnvironmentVariable("ZAOJING_PROFILE");
                if(batch&&!string.IsNullOrEmpty(profile))CheckProfile(profile,doc.id);
                else if(batch&&!string.IsNullOrEmpty(walk)){
                    var ids=walk.Split(',');
                    CheckWalk(items["@marker:"+ids[0]].transform.position,items["@marker:"+ids[1]].transform.position);
                }
                var materials=items.Values.SelectMany(i=>i.GetComponentsInChildren<MeshRenderer>()).SelectMany(r=>r.sharedMaterials).ToList();
                Debug.Log($"ZAOJING_UNITY_OK items={items.Count} models={models.Count} materials={materials.Count} textured={materials.Count(m=>m.mainTexture)} saved={saved}");
            }finally{if(!batch)EditorSceneManager.CloseScene(reloaded,true);}
            Selection.activeObject=AssetDatabase.LoadAssetAtPath<SceneAsset>(saved);
        }

        static void CheckProfile(string path,string id)
        {
            var profile=JsonUtility.FromJson<Profile>(File.ReadAllText(path));
            if(id!=profile.worldId)throw new InvalidDataException("Route/world mismatch");
            var rows=new List<string>{"sample,x_m,z_m,design_y_m,result_y_m,collider,blocked,step_adjusted"};
            int failed=0,raised=0;
            float worst=0;
            for(int i=0;i<profile.points.Length;i++){
                var p=profile.points[i];p.x=-p.x;
                var step=profile.step;
                if(!Physics.Raycast(p+Vector3.up*step,Vector3.down,out var hit,step*2)){
                    rows.Add(FormattableString.Invariant($"{i},{p.x:R},{p.z:R},{p.y:R},NaN,,1,0"));
                    failed++;continue;
                }
                var item=hit.collider.GetComponentInParent<ZaojingItem>();
                worst=Mathf.Max(worst,Mathf.Abs(hit.point.y-p.y));
                var radius=profile.radius;
                bool Occupied(Vector3 sole) => Physics.CheckCapsule(
                    sole+Vector3.up*(radius+Physics.defaultContactOffset),sole+Vector3.up*(profile.height-radius),radius);
                bool blocked=Occupied(hit.point),adjusted=false;
                if(blocked){
                    // A vertical curb can touch the heel before the centre of
                    // the foot crosses it. Require real support under the disk.
                    var high=hit.point;
                    foreach(var direction in new[]{Vector3.forward,Vector3.back,Vector3.right,Vector3.left}){
                        var start=hit.point+direction*radius+Vector3.up*step;
                        if(Physics.Raycast(start,Vector3.down,out var edge,step)&&edge.point.y>high.y)
                            high.y=edge.point.y;
                    }
                    if(!Occupied(high)){adjusted=true;raised++;blocked=false;}
                }
                if(blocked)failed++;
                rows.Add(FormattableString.Invariant($"{i},{p.x:R},{p.z:R},{p.y:R},{hit.point.y:R},{item?.id},{(blocked?1:0)},{(adjusted?1:0)}"));
            }
            File.WriteAllLines(Path.ChangeExtension(path,"unity.csv"),rows);
            Debug.Log($"ZAOJING_PROFILE samples={profile.points.Length} failed={failed} raised={raised} maxFloorDeltaMetres={worst}");
            if(failed!=0)throw new InvalidDataException("Check profile.unity.csv");
        }

        // Optional straight-link smoke test in an isolated batch scene.
        // Sweep a 0.56 m wide upright body and require support every 0.25 m.
        static void CheckWalk(Vector3 a,Vector3 b)
        {
            int count=Mathf.CeilToInt(Vector3.Distance(a,b)/.25f);
            float worst=0;
            for(int i=0;i<=count;i++){
                var p=Vector3.Lerp(a,b,(float)i/count);
                if(!Physics.Raycast(p+Vector3.up*.48f,Vector3.down,out var hit,.96f))
                    throw new InvalidDataException("Missing support at "+p);
                worst=Mathf.Max(worst,Mathf.Abs(hit.point.y-p.y));
                if(Physics.CheckCapsule(hit.point+Vector3.up*.3f,hit.point+Vector3.up*1.47f,.28f))
                    throw new InvalidDataException("Body intersects mesh at "+p);
            }
            Debug.Log($"ZAOJING_WALK samples={count+1} lengthMetres={Vector3.Distance(a,b)} maxFloorDeltaMetres={worst}");
        }
    }
}
