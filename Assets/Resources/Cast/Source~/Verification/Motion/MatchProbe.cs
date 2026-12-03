using UnityEngine;
using System;
using System.IO;
using System.Linq;
using System.Text;
public static class MatchProbe {
 [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.AfterSceneLoad)] static void Start(){
  string dir=Environment.GetEnvironmentVariable("MATCH_PROBE_REPORT");if(string.IsNullOrEmpty(dir))return;
  try{Run(dir);Application.Quit(0);}catch(Exception e){Debug.LogException(e);Application.Quit(1);}
 }
 static void Run(string dir){
  Directory.CreateDirectory(dir);
  var stage=new GameObject("Stage").AddComponent<StagePlayback>();var entry=Resources.Load<CastActorAsset>("Cast/HarborPilot/HarborPilot");
  var report=new StringBuilder("route\tframe\tclip\tsourceFrame24\tcost\tleftContact\trightContact\tcandidates\tmanual\n");
  var light=new GameObject("Key").AddComponent<Light>();light.type=LightType.Directional;light.transform.rotation=Quaternion.Euler(30,145,0);
  RenderSettings.ambientLight=new Color(.45f,.44f,.48f);var sets=new[]{"straight","left","right","stop"};
  foreach(string route in sets){
   var p=new DirectorProject();var a=new CastActor{id="a",name="Pilot",asset="HarborPilot",motionMatching=true};p.actors.Add(a);
   a.path.Add(new MoveKey{frame=0});a.path.Add(new MoveKey{frame=30,position=new Vector3(0,0,1.6875f)});
   var end=route=="left"?new Vector3(-1.6875f,0,1.6875f):route=="right"?new Vector3(1.6875f,0,1.6875f):route=="stop"?new Vector3(0,0,1.6875f):new Vector3(0,0,3.375f);
   a.path.Add(new MoveKey{frame=60,position=end,yaw=route=="left"?-90:route=="right"?90:0});stage.Prepare(p);
   for(int frame=0;frame<=70;frame++){
    stage.Evaluate(p,frame);if(!stage.TryGetMotionMatch("a",out var q))throw new Exception("No sampled database");
    report.AppendLine(route+"\t"+frame+"\t"+q.clip+"\t"+q.sourceFrame+"\t"+q.cost.ToString("F5")+"\t"+q.leftContact+"\t"+q.rightContact+"\t"+q.candidateCount+"\t"+q.manualOverride);
    if(frame==23)Capture(stage,Path.Combine(dir,route+"-23.png"));
   }
   stage.Evaluate(p,23);stage.TryGetMotionMatch("a",out var reverse);
   Capture(stage,Path.Combine(dir,route+"-reverse.png"));
   var loaded=JsonUtility.FromJson<DirectorProject>(JsonUtility.ToJson(p));var fresh=new GameObject("Fresh").AddComponent<StagePlayback>();
   stage.gameObject.SetActive(false);fresh.Prepare(loaded);fresh.Evaluate(loaded,23);fresh.TryGetMotionMatch("a",out var reopen);
   Capture(fresh,Path.Combine(dir,route+"-reopen.png"));fresh.gameObject.SetActive(false);UnityEngine.Object.Destroy(fresh.gameObject);stage.gameObject.SetActive(true);
   if(reverse.clip!=reopen.clip || reverse.sourceFrame!=reopen.sourceFrame)throw new Exception("reopen changed selection");
   if(route=="right"){
      a.actions.Add(new ActionCue{clip="Interact",start=20,length=30,blend=0});stage.Evaluate(p,23);stage.TryGetMotionMatch("a",out var manual);
      if(!manual.manualOverride)throw new Exception("Full-body manual action not retained");
      Capture(stage,Path.Combine(dir,"manual.png"));
      a.motionMatching=false;stage.Evaluate(p,23);Capture(stage,Path.Combine(dir,"manual-matching-off.png"));
   }
  }
  File.WriteAllText(Path.Combine(dir,"candidates.tsv"),report.ToString());
  var groups=entry.locomotion.GroupBy(i=>i.clipIndex);
  File.WriteAllLines(Path.Combine(dir,"bank.tsv"),new[]{"clip\tframes\tleftFootMetersZRange\tleftContactFrames"}.Concat(groups.Select(g=>entry.clips[g.Key].name+"\t"+g.Count()+"\t"+(g.Max(i=>i.left.z)-g.Min(i=>i.left.z)).ToString("F4")+"\t"+g.Count(i=>i.leftContact))));
  Debug.Log("MATCH_PROBE_OK");
 }
 static void Capture(StagePlayback stage,string path){
  var c=stage.FilmCamera;stage.GetActorPosition("a",out var pos);c.clearFlags=CameraClearFlags.SolidColor;c.backgroundColor=new Color(.12f,.16f,.22f);
  c.transform.position=pos+new Vector3(1.3f,.85f,2.65f);c.transform.LookAt(pos+Vector3.up*.79f);c.focalLength=37;
  var rt=RenderTexture.GetTemporary(440,360,24);var old=RenderTexture.active;c.targetTexture=rt;c.Render();RenderTexture.active=rt;var tex=new Texture2D(440,360,TextureFormat.RGB24,false);
  tex.ReadPixels(new Rect(0,0,440,360),0,0);tex.Apply();File.WriteAllBytes(path,tex.EncodeToPNG());UnityEngine.Object.Destroy(tex);c.targetTexture=null;RenderTexture.active=old;RenderTexture.ReleaseTemporary(rt);
 }
}

