using System;
using System.IO;
using System.Linq;
using UnityEngine;
using UnityEngine.Rendering;
public static class PilotGazeProbe {
 [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.AfterSceneLoad)]
 static void Start(){string dir=Environment.GetEnvironmentVariable("GAZE_PROBE_REPORT");if(string.IsNullOrEmpty(dir))return;
  try{Run(dir);Application.Quit(0);}catch(Exception e){Debug.LogException(e);Application.Quit(1);}}
 static void Run(string dir){
  Directory.CreateDirectory(dir);RenderSettings.ambientMode=AmbientMode.Flat;RenderSettings.ambientLight=new Color(.51f,.47f,.43f);
  var sun=new GameObject("light").AddComponent<Light>();sun.type=LightType.Directional;sun.intensity=.72f;sun.transform.rotation=Quaternion.Euler(30,152,0);
  var s=new GameObject("Stage").AddComponent<StagePlayback>();var p=new DirectorProject();
  var hero=new CastActor{id="pilot",name="Pilot",asset="HarborPilot"};p.actors.Add(hero);
  foreach(int side in new[]{-1,1}){p.actors.Add(new CastActor{id=side<0?"port":"starboard",name=side<0?"Port":"Starboard",asset="Shino",position=new Vector3(side*.85f,-.04f,1.65f)});}
  foreach(var a in p.actors)a.actions.Add(new ActionCue{start=0,length=150,blend=0,speed=0,clip="Idle"});
  hero.face.Add(new FaceKey{frame=0,eyesOnly=true});hero.face.Add(new FaceKey{frame=12,lookAt="port",eyesOnly=true});
  hero.face.Add(new FaceKey{frame=24,lookAt="starboard",eyesOnly=true});hero.face.Add(new FaceKey{frame=36,lookAt=StagePlayback.CameraGazeTarget,eyesOnly=true});
  hero.face.Add(new FaceKey{frame=48,lookAt="port"});hero.face.Add(new FaceKey{frame=60,eyeYaw=18,eyePitch=9,eyesOnly=true});
  var shot=new FilmShot{id="close"};var k=new CameraKey{frame=0,focal=70,aperture=11,focus=.86f};shot.keys.Add(k);p.shots.Add(shot);
  s.Prepare(p);s.Evaluate(p,0);s.GetActorFacing("pilot",out var front,out var aim);k.position=aim+front*.83f+Vector3.right*.04f;k.aim=aim+Vector3.down*.028f;
  var cam=s.FilmCamera;cam.clearFlags=CameraClearFlags.SolidColor;cam.backgroundColor=new Color(.13f,.16f,.19f);
  var transforms=s.transform.Find("Pilot").GetComponentsInChildren<Transform>(true);var eye=transforms.Single(t=>t.name=="eye.L");var head=transforms.Single(t=>t.name=="head");
  var eyeMesh=s.transform.Find("Pilot").GetComponentsInChildren<SkinnedMeshRenderer>(true).Single(r=>r.name=="Eyes");
  Quaternion baseline=Quaternion.identity,baselineHead=Quaternion.identity;Vector3[] first=null,port=null;string result="frame\tleftEyeLocalDeg\theadDeg\teyeMeshRmsMetres\n";
  var captureNames=new[]{"neutral","port","starboard","camera","head-and-eye","manual","port-repeat"};
  int index=0;
  foreach(int frame in new[]{0,12,24,36,48,60,12}){
   s.Evaluate(p,frame);var m=new Mesh();eyeMesh.BakeMesh(m,false);var v=m.vertices;UnityEngine.Object.Destroy(m);
   if(frame==0){baseline=eye.localRotation;baselineHead=head.localRotation;first=v;}
   float rms=0;for(int i=0;i<v.Length;i++)rms+=(v[i]-first[i]).sqrMagnitude;rms=Mathf.Sqrt(rms/v.Length);
   result+=frame+"\t"+Quaternion.Angle(baseline,eye.localRotation).ToString("F3")+"\t"+Quaternion.Angle(baselineHead,head.localRotation).ToString("F3")+"\t"+rms.ToString("F8")+"\n";
   if(index==1)port=v;
   if(index==6 && Enumerable.Range(0,v.Length).Any(j=>(v[j]-port[j]).sqrMagnitude>1e-10f))throw new Exception("Reverse seek drift");
   Capture(cam,Path.Combine(dir,captureNames[index++]+".png"));
  }
  File.WriteAllText(Path.Combine(dir,"gaze.tsv"),result);Debug.Log("GAZE_PROBE_OK "+result);
 }
 static void Capture(Camera c,string file){
   var rt=RenderTexture.GetTemporary(900,600,24);var prior=RenderTexture.active;c.targetTexture=rt;c.Render();RenderTexture.active=rt;
   var tex=new Texture2D(900,600,TextureFormat.RGB24,false);tex.ReadPixels(new Rect(0,0,900,600),0,0);tex.Apply();File.WriteAllBytes(file,tex.EncodeToPNG());UnityEngine.Object.Destroy(tex);
   c.targetTexture=null;RenderTexture.active=prior;RenderTexture.ReleaseTemporary(rt);
 }
}

