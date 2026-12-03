using System;
using System.IO;
using System.Linq;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Rendering;
public static class HandProbe
{
 [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.AfterSceneLoad)]
 static void Main(){string dir=Environment.GetEnvironmentVariable("HAND_PROBE_REPORT");if(String.IsNullOrEmpty(dir))return;
  try{Run(dir);Application.Quit(0);}catch(Exception e){Debug.LogException(e);Application.Quit(1);}}
 static void Run(string dir){
  Directory.CreateDirectory(dir);var rows=new List<string>{"case\tactor\tframe\tstatus\terrorMetres\towner\tupperArmLengthChange\tforeArmLengthChange\tgripDistance"};
  RenderSettings.ambientMode=AmbientMode.Flat;RenderSettings.ambientLight=new Color(.43f,.43f,.48f);
  var lamp=new GameObject("key").AddComponent<Light>();lamp.type=LightType.Directional;lamp.transform.rotation=Quaternion.Euler(32,149,0);
  foreach(string shape in new[]{"HarborScholar","Sakurada"}){
   var stage=new GameObject("演出").AddComponent<StagePlayback>();var p=new DirectorProject{fps=24,duration=64,title="手部接触 "+shape};
   var a=new CastActor{id="giver",name="领航人",asset="HarborPilot",position=new Vector3(-.23f,0,0),yaw=56};
   var b=new CastActor{id="receiver",name="接收人",asset=shape,position=new Vector3(.26f,0,.015f),yaw=-57};
   p.actors.Add(a);p.actors.Add(b);foreach(var actor in p.actors)actor.actions.Add(new ActionCue{clip="Idle",start=0,length=64,blend=0,speed=0,sourceSeconds=.28f});
   var shot=new FilmShot{id="coverage"};shot.keys.Add(new CameraKey{position=new Vector3(.12f,1.18f,2.85f),aim=new Vector3(0,1.05f,0),focal=49,focus=2.85f,aperture=11});p.shots.Add(shot);
   var table=new StageProp{id="table",asset="Table",name="桌"};var prop=new StageProp{id="parcel",asset="Crate",name="交接的小盒",position=new Vector3(-.8f,.8f,.1f),scale=Vector3.one*.12f};
   p.props.Add(table);p.props.Add(prop);
   var parcel=GameObject.CreatePrimitive(PrimitiveType.Cube);parcel.GetComponent<Renderer>().material.color=new Color(.75f,.37f,.08f);
   var board=GameObject.CreatePrimitive(PrimitiveType.Cube);board.GetComponent<Renderer>().material.color=new Color(.32f,.23f,.17f);
   Transform Root(string id)=>id=="parcel"?parcel.transform:id=="table"?board.transform:null;
   bool Anchor(string id,string socket,out Vector3 v)=>PropSockets.TryGetWorld(p,id,socket,out v,out _);
   void Evaluate(int f){parcel.transform.SetPositionAndRotation(prop.position,Quaternion.Euler(prop.rotation));parcel.transform.localScale=prop.scale;
    board.transform.position=table.position+Vector3.up*.755f;board.transform.localScale=new Vector3(.50f,.05f,.60f);
    stage.Evaluate(p,f,Root,Anchor);var cam=stage.FilmCamera;cam.clearFlags=CameraClearFlags.SolidColor;cam.backgroundColor=new Color(.13f,.16f,.20f);}
   Vector3 Joint(string which){stage.TryGetPoseJoint("giver",which,out var v,out _);return v;}
   stage.Prepare(p);Evaluate(0);stage.TryGetHandPoint("giver","Right",out var neutral);
   var arm=Vector3.Distance(Joint("RightUpperArm"),Joint("RightForearm"));var fore=Vector3.Distance(Joint("RightForearm"),Joint("RightHand"));
   var desired=neutral+Vector3.up*.16f+Vector3.forward*.10f;
   table.position=desired-new Vector3(0,.78f,-.30f);
   var touch=new HandContactKey{id="touch",actor="giver",hand="Right",target="table",socket="Tabletop",start=0,fadeIn=6,hold=12,fadeOut=4};
   p.contacts.Add(touch);Evaluate(8);stage.TryGetContact("touch",out var c);
   var dA=Mathf.Abs(arm-Vector3.Distance(Joint("RightUpperArm"),Joint("RightForearm")));var dB=Mathf.Abs(fore-Vector3.Distance(Joint("RightForearm"),Joint("RightHand")));
   rows.Add("table\t"+shape+"\t8\t"+c.description+"\t"+c.error.ToString("F7")+"\t-\t"+dA.ToString("F7")+"\t"+dB.ToString("F7")+"\t-");
   if(!c.reachable || c.error>.004f || dA>.00003f || dB>.00003f)throw new Exception("Table contact failed "+c.error);
   stage.TryGetPalmNormal("giver","Right",out var surfaceNormal);
   rows.Add("palm-surface\t"+shape+"\t8\t掌心朝下角差 "+Vector3.Angle(surfaceNormal,Vector3.down).ToString("F5")+" 度\t-\t-\t-\t-\t-");
   if(Vector3.Angle(surfaceNormal,Vector3.down)>.06f) throw new Exception("Palm orientation failed");
   Capture(stage.FilmCamera,Path.Combine(dir,shape+"-touch.png"));
   Close(stage.FilmCamera,c.palm,new Vector3(-.27f,.39f,-.58f),Path.Combine(dir,shape+"-palm.png"));
   // 同一个独立道具 ID 换为两种窗墙，接点来自正式模块表，掌心随不同窗台高度改变。
   var originalTable=table.position;table.asset="WindowWall";touch.socket="Sill";table.position=desired-new Vector3(0,.96f,-.145f);
   Evaluate(8);stage.TryGetContact("touch",out var sill1);table.asset="WindowShutters";Evaluate(8);stage.TryGetContact("touch",out var sill2);
   rows.Add("window-replacement\t"+shape+"\t8\t窗台高度差 "+(sill2.palm.y-sill1.palm.y).ToString("F5")+"\t"+sill2.error.ToString("F7")+"\t-\t-\t-\t-");
   if(sill1.error>.004f || sill2.error>.004f || Mathf.Abs(sill2.palm.y-sill1.palm.y-.12f)>.002f)throw new Exception("Changed sill was not followed");
   table.asset="Table";touch.socket="Tabletop";table.position=originalTable;
   touch.actorTarget=true;touch.target="receiver";touch.targetHand="Left";Evaluate(8);stage.TryGetContact("touch",out var toHand);
   rows.Add("other-hand\t"+shape+"\t8\t"+toHand.description+"\t"+toHand.error.ToString("F7")+"\t-\t-\t-\t-");
   if(!toHand.reachable || toHand.error>.004f)throw new Exception("Other actor hand out of range "+toHand.error);
   touch.actorTarget=false;touch.target="table";
   table.position+=Vector3.forward*3;Evaluate(8);stage.TryGetContact("touch",out var far);
   rows.Add("far-table\t"+shape+"\t8\t"+far.description+"\t"+far.error.ToString("F7")+"\t-\t-\t-\t-");
   if(far.reachable || far.error<1f)throw new Exception("Unreachable target accepted");table.position-=Vector3.forward*3;
   touch.hold=5;touch.fadeOut=4;
   // 交接之后手持小盒，区间以外应完全恢复布景输入。
   var handoff=new PropHandoff{id="pass",prop="parcel",giver="giver",giverHand="Right",receiver="receiver",receiverHand="Left",
    carryStart=15,frame=27,carryEnd=49,approach=7,release=8,separateGrips=true,gripLocal=new Vector3(-.33f,.1f,0),receiverGripLocal=new Vector3(.33f,.1f,0)};
   p.handoffs.Add(handoff);board.SetActive(false);Vector3 saved=Vector3.zero;string[] owners={"giver","receiver","receiver","receiver"};
   int i=0;foreach(int f in new[]{20,27,45,27}){
    Evaluate(f);stage.TryGetContact("pass",out var state);string expected=owners[i++];stage.TryGetHandPoint(state.owner,state.owner=="giver"?"Right":"Left",out var hand);
    var grip=Vector3.Distance(hand,parcel.transform.TransformPoint(state.owner=="giver"?handoff.gripLocal:handoff.receiverGripLocal));
    rows.Add("pass\t"+shape+"\t"+f+"\t"+state.description+"\t"+state.error.ToString("F7")+"\t"+state.owner+"\t-\t-\t"+grip.ToString("F7"));
    if(state.owner!=expected || grip>.00002f)throw new Exception("Handoff failed "+shape+" "+f+" "+state.owner+" gap="+state.error);
    if(i==2){saved=parcel.transform.position;Capture(stage.FilmCamera,Path.Combine(dir,shape+"-exchange.png"));
        Close(stage.FilmCamera,saved,new Vector3(.26f,.25f,.72f),Path.Combine(dir,shape+"-grip.png"));}
    if(i==4 && Vector3.Distance(saved,parcel.transform.position)>.00003f)throw new Exception("Reverse ownership drift");
   }
   string json=JsonUtility.ToJson(p,true);File.WriteAllText(Path.Combine(dir,shape+".director"),json);stage.gameObject.SetActive(false);UnityEngine.Object.Destroy(stage.gameObject);
   stage=new GameObject("新开工程").AddComponent<StagePlayback>();p=JsonUtility.FromJson<DirectorProject>(json);stage.Prepare(p);
   Evaluate(27);if(Vector3.Distance(saved,parcel.transform.position)>.00003f)throw new Exception("Fresh direct seek failed");
   Capture(stage.FilmCamera,Path.Combine(dir,shape+"-reopen.png"));
   p.actors[1].position+=Vector3.right*4;Evaluate(39);stage.TryGetContact("pass",out var rejected);
   rows.Add("rejected-pass\t"+shape+"\t39\t"+rejected.description+"\t"+rejected.error.ToString("F7")+"\t"+rejected.owner+"\t-\t-\t-");
   if(rejected.owner!="giver"||rejected.reachable)throw new Exception("Impossible exchange accepted");
   p.actors[1].position-=Vector3.right*4;
   p.handoffs.Add(new PropHandoff{id="wrong-owner",prop="parcel",giver="giver",receiver="receiver",frame=33,carryStart=15,carryEnd=49});
   p.handoffs.Add(new PropHandoff{id="return",prop="parcel",giver="receiver",receiver="giver",giverHand="Left",receiverHand="Right",frame=40,carryStart=15,carryEnd=49});
   Evaluate(45);stage.TryGetContact("wrong-owner",out var conflict);stage.TryGetContact("return",out var returned);
   rows.Add("second-transfer\t"+shape+"\t45\t"+returned.description+"; "+conflict.description+"\t"+returned.error.ToString("F7")+"\t"+returned.owner+"\t-\t-\t-");
   if(returned.owner!="giver" || conflict.owner!="receiver")throw new Exception("Incorrect chain of ownership");
   Evaluate(50);if(Vector3.Distance(parcel.transform.position,prop.position)>.00002f)throw new Exception("Scene pose not restored");
   stage.gameObject.SetActive(false);parcel.SetActive(false);board.SetActive(false);UnityEngine.Object.Destroy(stage.gameObject);UnityEngine.Object.Destroy(parcel);UnityEngine.Object.Destroy(board);
  }
  File.WriteAllLines(Path.Combine(dir,"checks.tsv"),rows);Debug.Log("HAND_PROBE_OK");
 }
 static void Close(Camera c,Vector3 at,Vector3 offset,string path){
    c.transform.position=at+offset;c.transform.LookAt(at);c.focalLength=39;c.focusDistance=offset.magnitude;Capture(c,path);
 }
 static void Capture(Camera c,string dst){var rt=RenderTexture.GetTemporary(700,550,24);var old=RenderTexture.active;c.targetTexture=rt;c.Render();RenderTexture.active=rt;
  var t=new Texture2D(700,550,TextureFormat.RGB24,false);t.ReadPixels(new Rect(0,0,700,550),0,0);t.Apply();File.WriteAllBytes(dst,t.EncodeToPNG());
  UnityEngine.Object.Destroy(t);c.targetTexture=null;RenderTexture.active=old;RenderTexture.ReleaseTemporary(rt);}
}

