using UnityEngine;
using UnityEngine.SceneManagement;
using Newtonsoft.Json.Linq;
using NpcSandbox.Unity;
using SkillStudio;
using Zaojing;
using System;
using System.Collections.Generic;
using System.Linq;

public sealed class StationDemo : MonoBehaviour
{
    public TextAsset world, samples, report, rehearsal, dialogue, skill;
    public Material lineMaterial;
    JArray frames;
    Take take;
    NpcPlayer player;
    SkillRuntime runtime;
    LineRenderer rope;
    readonly Transform[] actors = new Transform[2], grips = new Transform[2];
    readonly List<Transform> targets = new List<Transform>();
    int frame, fps, mode;
    string current = "", info;
    float clock;
    bool playing;
    GameObject pair, stage;
    public int cueCount {get; private set;}
    public bool completed {get; private set;}
    public int currentFrame => frame;
    public int contacts {get; private set;}
    static Vector3 Point(JToken v) => new Vector3(-(float)v[0],(float)v[1],(float)v[2]);
    static Color Tint(string hex) { ColorUtility.TryParseHtmlString("#"+hex, out var c); return c; }
    Transform Shape(Transform parent, string label, PrimitiveType type, Vector3 pos, Vector3 size, string color)
    {
        var go = GameObject.CreatePrimitive(type);
        go.name = label;
        go.transform.SetParent(parent,false);
        go.transform.localPosition = pos;
        go.transform.localScale = size;
        var props = new MaterialPropertyBlock();
        props.SetColor("_Color", Tint(color));
        go.GetComponent<Renderer>().SetPropertyBlock(props);
        return go.transform;
    }
    Transform Box(Transform parent,string label,Vector3 pos,Vector3 size,string color)
        => Shape(parent,label,PrimitiveType.Cube,pos,size,color);
    void Layout()
    {
        var doc=JObject.Parse(world.text);
        if ((string)doc["format"]!="zaojing/world@1") throw new FormatException("Map format");
        Box(transform,"Ground",new Vector3(0,-.10f,0),new Vector3(32,.2f,32),"537367");
        foreach(var n in doc["nodes"])
        {
            var body=n["body"];
            var obj=new GameObject((string)n["name"]);
            var id=obj.AddComponent<ZaojingItem>();
            id.id=(string)n["id"]; id.kind=(string)body["kind"]; id.sourceLocked=(bool)n["locked"];
            var t=obj.transform;
            t.SetParent(transform,false);
            t.localPosition=Point(n["position"]);
            float w=(float)body["width"];
            if(id.kind=="path")
            {
                float length=Mathf.Abs((float)body["points"][0][0]-(float)body["points"][1][0]);
                Box(t,"Stone road",Vector3.zero,new Vector3(length,.11f,w),"9E998B");
                for(int i=-6;i<=6;i++) Box(t,"Joint",new Vector3(i,.055f,0),new Vector3(.014f,.004f,w),"696E69");
            }
            if(id.kind=="building")
            {
                float h=(float)body["floorHeight"]*(int)body["floors"], d=(float)body["depth"];
                Box(t,"Walls",new Vector3(0,h/2,0),new Vector3(w,h,d),"F2D6AA");
                Box(t,"Roof",new Vector3(0,h,0),new Vector3(w+.8f,.28f,d+.8f),"293749");
                Box(t,"Door",new Vector3(0,1,d/2),new Vector3(1.35f,2,.12f),"55382E");
                foreach(int sign in new[]{-1,1}){
                    Box(t,"Post",new Vector3(sign*(w/2-.1f),h/2,d/2),new Vector3(.22f,h,.22f),"704336");
                    Box(t,"Window",new Vector3(sign*w*.305f,1.6f,d/2),new Vector3(1.05f,1.15f,.1f),"365260");
                    for(int i=-1;i<=1;i++)Box(t,"Lattice",new Vector3(sign*w*.305f+i*.29f,1.6f,d/2+.07f),new Vector3(.04f,1.15f,.05f),"A56B42");
                }
            }
        }
        info=(string)doc["title"];
    }
    void Start()
    {
        Layout();
        frames=JArray.Parse(samples.text);
        fps=(int)JObject.Parse(report.text)["fps"];
        take=JsonUtility.FromJson<Take>(rehearsal.text);
        if (fps!=take.fps || frames.Count!=take.frames) throw new FormatException("Clock mismatch");
        var byId=take.cast.ToDictionary(c=>c.id,c=>c.name);
        pair=new GameObject("NPC + Physics");
        stage=new GameObject("SkillStudio");
        for(int i=0;i<2;i++){
            string col=i==0?"52D0B7":"7099F1";
            string id=(string)frames[0]["actors"][i]["id"];
            var root=new GameObject(byId[id]).transform;
            root.SetParent(pair.transform,false);
            actors[i]=root;
            Shape(root,"Body",PrimitiveType.Capsule,new Vector3(0,.67f,0),new Vector3(.46f,.67f,.46f),col);
            Shape(root,"Head",PrimitiveType.Sphere,new Vector3(0,1.51f,0),Vector3.one*.38f,"FFD8A7");
            grips[i]=Shape(pair.transform,"Grip",PrimitiveType.Sphere,Vector3.zero,Vector3.one*.145f,"FFB845");
        }
        rope=pair.AddComponent<LineRenderer>();
        rope.sharedMaterial=lineMaterial;
        rope.startColor=rope.endColor=Tint("FFB636");
        rope.widthMultiplier=.052f;
        rope.useWorldSpace=true;
        player=gameObject.AddComponent<NpcPlayer>();
        player.CueStarted+=cue=>{cueCount++;current=cue.actor+"  /  "+cue.action+"    "+cue.text;};
        player.Finished+=()=>{completed=true;playing=false;if(mode==0) Draw(frames.Count-1);};
        player.Failed+=error=>{current=error; Debug.LogError(error);};
        if(Application.platform==RuntimePlatform.WindowsEditor || Application.platform==RuntimePlatform.WindowsPlayer)
        {
            runtime=new SkillRuntime(skill.text);
            foreach(var a in runtime.Actors)
                targets.Add(Shape(stage.transform,"Actor "+a.id,PrimitiveType.Capsule,a.pos.World,new Vector3(.52f,.83f,.52f),a.team==0?"58D5B2":"DE9260"));
        }
        Play(0);
    }
    void Play(int next)
    {
        player.Interrupt();
        mode=next; clock=0; playing=true; completed=false; cueCount=0; current="";
        pair.SetActive(mode!=2); stage.SetActive(mode==2);
        Draw(0);
        if(mode!=2) player.PlayJson(mode==0?rehearsal.text:dialogue.text);
    }
    void Draw(int index)
    {
        frame=index;
        if(mode==2){
            var socket=runtime.Actors[0].pos.World+Vector3.up*1.1f;
            runtime.Sample((double)frame/runtime.Fps,socket);
            contacts=runtime.ContactCount;
            for(int i=0;i<targets.Count;i++)
                targets[i].position=runtime.Motion[i].pos.World+Vector3.up*.83f;
            current="SkillRuntime    /    "+contacts+" contacts";
            return;
        }
        var sample=frames[Mathf.Min(index,frames.Count-1)];
        for(int i=0;i<2;i++){
            var j=sample["actors"][i]["joints"];
            actors[i].position=Point(j["Root"]);
            grips[i].position=Point(j["Grip"]);
        }
        rope.enabled=mode==0;
        if(rope.enabled){
            var verts=(JArray)sample["vertices"];
            rope.positionCount=verts.Count;
            for(int i=0;i<verts.Count;i++)rope.SetPosition(i,Point(verts[i]));
        }
    }
    void Update()
    {
        if(!playing)return;
        if(mode==2){
            clock+=Time.deltaTime; Draw(Mathf.Min(60,(int)(clock*runtime.Fps)));
            if(frame==60)playing=false;
        }else if(player.Scheduled && player.Frame>=0)Draw(player.Frame);
    }
    void OnDestroy(){runtime?.Dispose();}
    void OnGUI()
    {
        var label=new GUIStyle(GUI.skin.label){fontSize=18};
        GUI.Box(new Rect(12,12,Mathf.Min(640,Screen.width-24),118),"");
        GUI.Label(new Rect(28,18,620,34),info+"     /     F "+frame+"     "+current,label);
        if(GUI.Button(new Rect(28,54,155,32),"绳索与 NPC 回放"))Play(0);
        if(GUI.Button(new Rect(193,54,155,32),"播放原声对白"))Play(1);
        GUI.enabled=runtime!=null;
        if(GUI.Button(new Rect(358,54,155,32),"技能原生采样"))Play(2);
        GUI.enabled=true;
        if(mode==0){
            int target=Mathf.RoundToInt(GUI.HorizontalSlider(new Rect(28,100,485,25),frame,0,frames.Count-1));
            if(target!=frame){player.Interrupt();playing=false;Draw(target);current="F "+frame+"   /   "+take.cues.Last(c=>c.frame<=frame).action;}
        }
    }
}
