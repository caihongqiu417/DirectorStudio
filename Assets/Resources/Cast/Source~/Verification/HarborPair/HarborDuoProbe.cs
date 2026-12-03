using System;
using System.IO;
using UnityEngine;
using UnityEngine.Rendering;
public static class HarborDuoProbe
{
    [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.AfterSceneLoad)]
    static void Main(){
        string dst=Environment.GetEnvironmentVariable("HARBOR_DUO_PROBE");
        if(String.IsNullOrEmpty(dst))return;
        try{Run(dst);Application.Quit(0);}catch(Exception e){Debug.LogException(e);Application.Quit(1);}
    }
    static void Run(string dst)
    {
        Directory.CreateDirectory(dst);RenderSettings.ambientMode=AmbientMode.Flat;RenderSettings.ambientLight=new Color(.34f,.38f,.43f);
        Light Key(string name,Vector3 aim,Color color,float intensity){
            var l=new GameObject(name).AddComponent<Light>();l.type=LightType.Directional;l.transform.rotation=Quaternion.LookRotation(aim);
            l.color=color;l.intensity=intensity;return l;
        }
        Key("暖主光",new Vector3(.5f,-.8f,-1),new Color(1,.85f,.72f),.85f);
        Key("冷轮廓光",new Vector3(-1,-.25f,.6f),new Color(.68f,.80f,1),.55f);
        var stage=new GameObject("片场").AddComponent<StagePlayback>();
        DirectorProject Make(bool duo,string solo){
            var p=new DirectorProject();
            foreach(var key in new[]{"HarborPilot","HarborScholar"}){
                if(!duo && key!=solo)continue;
                bool pilot=key=="HarborPilot";
                var a=new CastActor{id=key,name=key,asset=key,yaw=duo?(pilot?24:-18):8,position=duo?new Vector3(pilot?-.37f:.37f,0,pilot?.03f:-.01f):Vector3.zero};
                a.actions.Add(new ActionCue{clip="Idle",start=0,length=100,speed=0,blend=0,sourceSeconds=.12f});
                a.face.Add(new FaceKey{frame=0,smile=pilot?.06f:.12f,brow=.08f,mouth=.015f,eyesOnly=true,lookAt=duo?(pilot?"HarborScholar":"HarborPilot"):"@camera"});p.actors.Add(a);
            }
            var shot=new FilmShot{id="still"};shot.keys.Add(new CameraKey{
                position=duo?new Vector3(.06f,1.44f,2.65f):new Vector3(.04f,1.485f,1.10f),
                aim=duo?new Vector3(0,1.33f,0):new Vector3(0,1.47f,.035f),
                focal=duo?54:61,focus=duo?2.65f:1.1f,aperture=11});
            p.shots.Add(shot);return p;
        }
        foreach(string n in new[]{"HarborPilot","HarborScholar","duo"}){
            var p=Make(n=="duo",n);stage.Prepare(p);stage.Evaluate(p,12);var c=stage.FilmCamera;
            c.clearFlags=CameraClearFlags.SolidColor;c.backgroundColor=new Color(.12f,.145f,.17f);
            Capture(c,Path.Combine(dst,n+".png"));
            if(n=="duo"){File.WriteAllText(Path.Combine(dst,"same-light.director"),JsonUtility.ToJson(p,true));}
        }
    }
    static void Capture(Camera c,string dst){
        var rt=RenderTexture.GetTemporary(1000,660,24);var old=RenderTexture.active;c.targetTexture=rt;c.Render();RenderTexture.active=rt;
        var t=new Texture2D(1000,660,TextureFormat.RGB24,false);t.ReadPixels(new Rect(0,0,1000,660),0,0);t.Apply();
        File.WriteAllBytes(dst,t.EncodeToPNG());UnityEngine.Object.Destroy(t);c.targetTexture=null;RenderTexture.active=old;RenderTexture.ReleaseTemporary(rt);
    }
}

