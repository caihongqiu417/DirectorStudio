using System;
using System.IO;
using System.Linq;
using UnityEngine;
using UnityEngine.Rendering;
[Serializable] public class HighReport {
 public string name,device;public bool editor,development; public int bones,vertices,shapes,materials,renderers,changedVertices;
 public string[] clips,actualSurfaces;public float height,faceVertexRms,sourceYaw,closedMouthWeight;public Vector3 head;
}
public static class HighProbe {
 [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.AfterSceneLoad)]
 static void Start(){
  string dir=Environment.GetEnvironmentVariable("HIGH_PROBE_REPORT");if(string.IsNullOrEmpty(dir))return;
  try{Run(dir);Application.Quit(0);}catch(Exception e){Debug.LogException(e);Application.Quit(1);}
 }
 static void Run(string dir){
  Directory.CreateDirectory(dir);
  RenderSettings.ambientMode=AmbientMode.Flat; RenderSettings.ambientLight=new Color(.39f,.4f,.48f);
  var key=new GameObject("Key").AddComponent<Light>();key.type=LightType.Directional;key.transform.rotation=Quaternion.Euler(29,145,0); key.intensity=.65f;
  var stage=new GameObject("Stage").AddComponent<StagePlayback>();
  foreach(var name in new[]{"Sakurada","Shino"}){
   var project=new DirectorProject();var actor=new CastActor{id="star",name=name,asset=name};
   var face=new FaceKey{frame=0}; actor.face.Add(face);project.actors.Add(actor);
   var shot=new FilmShot{id="wide",target=actor.id}; var lens=new CameraKey();
   shot.keys.Add(lens);project.shots.Add(shot);
   stage.Prepare(project);stage.Evaluate(project,12);
   var camera=stage.FilmCamera;camera.clearFlags=CameraClearFlags.SolidColor;camera.backgroundColor=new Color(.16f,.19f,.23f);
   stage.GetActorFacing("star",out var front,out var eyes);
   var skins=stage.GetComponentsInChildren<SkinnedMeshRenderer>().Where(s=>s.enabled).ToArray();
   var skin=skins.OrderByDescending(s=>s.sharedMesh.blendShapeCount).First();
   Vector3[] Verts(){var mesh=new Mesh();skin.BakeMesh(mesh);var v=mesh.vertices;UnityEngine.Object.Destroy(mesh);return v;}
   lens.position=eyes+front*.91f+Vector3.right*.055f+Vector3.up*.015f;
   lens.focal=47;lens.focus=.91f;lens.aperture=5.6f;stage.Evaluate(project,12);
   var first=Verts();Capture(camera,Path.Combine(dir,name+"-face.png"));
   face.smile=.65f;face.brow=.65f;face.blink=.56f;face.mouth=.85f;stage.Evaluate(project,12);
   var posed=Verts();Capture(camera,Path.Combine(dir,name+"-expression.png"));
   float total=0;int count=0;for(int i=0;i<first.Length;i++){
    float sq=(first[i]-posed[i]).sqrMagnitude;total+=sq;if(sq>0.0000000001f)count++;
   }
   face.smile=0;face.brow=0;face.blink=0;face.mouth=0;
   actor.actions.Add(new ActionCue{start=0,length=64,blend=0,clip="Walking_A"});
   shot.target="";lens.position=new Vector3(.34f,1.08f,3.6f);lens.aim=new Vector3(0,.88f,0);lens.focal=45;lens.focus=3.6f;
   stage.Evaluate(project,13);Capture(camera,Path.Combine(dir,name+"-full.png"));
   var surfaces=skins.SelectMany(s=>s.sharedMaterials).Distinct().ToArray();
   var entry=Resources.Load<CastActorAsset>("Cast/"+name+"/"+name);
   var bounds=new Bounds(Vector3.zero,Vector3.zero);
   foreach(var s in skins){var mesh=new Mesh();s.BakeMesh(mesh,false);var m=s.localToWorldMatrix;
     Debug.Log("SKIN_PROBE "+s.name+" scale="+s.transform.lossyScale+" local mesh="+mesh.bounds+" world bounds="+s.bounds+" matrix="+m);
     bounds.Encapsulate(s.bounds);UnityEngine.Object.Destroy(mesh);}
   var item=new HighReport{name=name,editor=Application.isEditor,development=Debug.isDebugBuild,device=SystemInfo.graphicsDeviceName,
    bones=skins.SelectMany(s=>s.bones).Distinct().Count(),shapes=skin.sharedMesh.blendShapeCount,
    vertices=skins.Sum(s=>s.sharedMesh.vertexCount),materials=surfaces.Length,renderers=skins.Length,changedVertices=count,
    head=eyes,height=bounds.size.y,faceVertexRms=Mathf.Sqrt(total/first.Length),clips=stage.ClipsFor(name),sourceYaw=entry.modelYaw,
    actualSurfaces=surfaces.Select(m=>m.name+" : "+m.shader.name+" : "+(m.mainTexture==null?"MISSING":m.mainTexture.name)).ToArray()};
   File.WriteAllText(Path.Combine(dir,name+".json"),JsonUtility.ToJson(item,true));
   if(count<100||item.clips.Length<4||surfaces.Any(m=>m.mainTexture==null))throw new Exception("Character did not pass "+name);
  }
 }
 static void Capture(Camera camera,string dest){
  var rt=RenderTexture.GetTemporary(800,550,24);var prior=RenderTexture.active;camera.targetTexture=rt;camera.Render();RenderTexture.active=rt;
  var image=new Texture2D(800,550,TextureFormat.RGB24,false);image.ReadPixels(new Rect(0,0,800,550),0,0);image.Apply();
  File.WriteAllBytes(dest,image.EncodeToPNG());UnityEngine.Object.Destroy(image);
  camera.targetTexture=null;RenderTexture.active=prior;RenderTexture.ReleaseTemporary(rt);
 }
}
