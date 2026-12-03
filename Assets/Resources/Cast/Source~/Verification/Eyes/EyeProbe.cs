using System;using System.IO;using UnityEngine;using UnityEngine.Rendering;
public static class EyeProbe{
 [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.AfterSceneLoad)] static void Start(){string dst=Environment.GetEnvironmentVariable("EYE_PROBE_REPORT");if(String.IsNullOrEmpty(dst))return;try{Run(dst);Application.Quit(0);}catch(Exception e){Debug.LogException(e);Application.Quit(1);}}
 static void Run(string dst){
  Directory.CreateDirectory(dst);var stage=new GameObject("Stage").AddComponent<StagePlayback>();var p=new DirectorProject();var a=new CastActor{id="star",name="绘师",asset="HarborScholar",portrait=new ActorPortraitSettings()};p.actors.Add(a);a.actions.Add(new ActionCue{clip="Idle",start=0,length=64,speed=0,blend=0});
  RenderSettings.ambientMode=AmbientMode.Flat;RenderSettings.ambientLight=new Color(.31f,.34f,.37f);
  var sun=new GameObject("Key").AddComponent<Light>();sun.type=LightType.Directional;sun.intensity=.8f;sun.transform.rotation=Quaternion.Euler(25,156,0);
  var shot=new FilmShot{id="eyes"};var key=new CameraKey{focal=83,focus=.53f,aperture=16};shot.keys.Add(key);p.shots.Add(shot);
  stage.Prepare(p);stage.Evaluate(p,0);if(!stage.HasPortraitControls("star"))throw new Exception("No calibrated surface");
  stage.GetActorFacing("star",out var face,out var eyes);key.position=eyes+face*.56f+Vector3.up*.015f;key.aim=eyes+Vector3.down*.014f;
  var point=new GameObject("Eye light").AddComponent<Light>();point.type=LightType.Point;point.transform.position=eyes+new Vector3(-.11f,.14f,.48f);point.range=1;point.intensity=.65f;
  var camera=stage.FilmCamera;camera.clearFlags=CameraClearFlags.SolidColor;camera.backgroundColor=new Color(.11f,.14f,.17f);
  for(int f=0;f<13;f++){
     a.yaw=-9+f*1.5f;
     foreach(bool on in new[]{false,true}){
       a.portrait.eyeSurface=on;stage.Evaluate(p,f);Capture(camera,Path.Combine(dst,(on?"optics":"plain")+f.ToString("00")+".png"));}
  }
  a.yaw=0;foreach(float strength in new[]{0f,1.65f}){a.portrait.skinRelief=strength;stage.Evaluate(p,6);Capture(camera,Path.Combine(dst,strength==0?"skin-flat.png":"skin-detail.png"));}
  Debug.Log("EYE_PROBE_OK");
 }
 static void Capture(Camera c,string file){var rt=RenderTexture.GetTemporary(600,400,24);var old=RenderTexture.active;c.targetTexture=rt;c.Render();RenderTexture.active=rt;var t=new Texture2D(600,400,TextureFormat.RGB24,false);t.ReadPixels(new Rect(0,0,600,400),0,0);t.Apply();File.WriteAllBytes(file,t.EncodeToPNG());UnityEngine.Object.Destroy(t);c.targetTexture=null;RenderTexture.active=old;RenderTexture.ReleaseTemporary(rt);}
}

