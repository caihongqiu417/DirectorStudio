using System;
using System.Collections;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using System.Reflection;
using UnityEngine;

public sealed class InstanceSocketProbe : MonoBehaviour
{
    [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.AfterSceneLoad)]
    static void Install()
    {
        var args=Environment.GetCommandLineArgs();
        if(Array.IndexOf(args,"--instance-socket-qa")>=0||Array.IndexOf(args,"--instance-socket-overlay")>=0)new GameObject("实例接点验证").AddComponent<InstanceSocketProbe>();
    }
    IEnumerator Start()
    {
        yield return null;
        if(Array.IndexOf(Environment.GetCommandLineArgs(),"--instance-socket-overlay")>=0)
        {
            var desktop=UnityEngine.Object.FindFirstObjectByType<DirectorWorkbench>();
            var type=typeof(DirectorWorkbench);var flags=BindingFlags.Instance|BindingFlags.NonPublic;
            var select=type.GetMethod("Select",flags);var view=Enum.Parse(select.GetParameters()[0].ParameterType,"Prop");
            select.Invoke(desktop,new object[]{view,"desk",true});
            type.GetField("m_PropSocketPanel",flags).SetValue(desktop,true);
            yield break;
        }
        try { Run(Environment.GetEnvironmentVariable("DIRECTOR_SOCKET_PROOF"));Application.Quit(0); }
        catch(Exception e){Debug.LogException(e);Application.Quit(1);}
    }
    static void Check(bool value,string detail){if(!value)throw new InvalidOperationException(detail);}
    static void Run(string folder)
    {
        var app=UnityEngine.Object.FindFirstObjectByType<DirectorApp>();
        var stage=app.Stage;var scenery=app.GetComponent<SetDesigner>();
        var numbers=new Dictionary<string,float>();
        var p=app.Project;
        var actor=new CastActor{id="actor",asset="HarborPilot",name="领航人",yaw=38};
        actor.actions.Add(new ActionCue{clip="Idle",length=64,speed=0,sourceSeconds=.28f});
        var prop=new StageProp{id="desk",asset="WindowWall",name="可替换的扶靠点",rotation=new Vector3(9,31,-7),scale=new Vector3(1.35f,.76f,.87f)};
        app.Edit("设置初始演员和窗台",()=>{p.actors.Add(actor);p.props.Add(prop);p.duration=64;});app.Seek(8);
        Check(stage.TryGetHandPoint(actor.id,"Right",out var rest),"Missing actor hand");
        var desired=rest+Vector3.up*.17f+Vector3.forward*.08f;
        var windowPoint=new Vector3(.12f,.96f,-.105f);
        var rotation=Quaternion.Euler(prop.rotation);
        var shot=new FilmShot{id="close",name="窗台与手掌"};
        shot.keys.Add(new CameraKey{position=desired+new Vector3(-.44f,.57f,-1.25f),aim=desired+Vector3.up*.11f,focal=45,aperture=11,focus=1.42f});
        app.Edit("让窗台进入可触范围",()=>{prop.position=desired-rotation*Vector3.Scale(windowPoint,prop.scale);p.shots.Add(shot);});
        StageProp Item()=>app.Project.props.Find(x=>x.id=="desk");
        Matrix4x4 World()=>scenery.PropTransform("desk").localToWorldMatrix;
        void Mark(Ray ray)
        {
            Check(app.TryPickSocketSurface("desk",ray,out var local,out var normal),"Mesh surface missed");
            app.Edit("点选并校准 Sill",()=>PropSockets.Set(Item(),new PropSocket("Sill","右手扶点",local,normal)));
        }
        void Measure(string name,Vector3 expected,Vector3 normal)
        {
            Check(app.TrySocketPose("desk","Sill",out var point,out var direction),"Socket unavailable "+name);
            Check(stage.TryGetContact("touch",out var report)&&report.hasPoint&&report.reachable,"Missing target "+name);
            Check(stage.TryGetHandPoint("actor","Right",out var palm),"Missing palm");
            Check(stage.TryGetPalmNormal("actor","Right",out var palmNormal),"Missing palm normal");
            float meshGap=Vector3.Distance(expected,point),handGap=Vector3.Distance(expected,palm);
            float dirError=Vector3.Angle(direction,normal),palmError=Vector3.Angle(palmNormal,-normal);
            numbers[name+"_socketToMeshMetres"]=meshGap;numbers[name+"_palmToMeshMetres"]=handGap;
            numbers[name+"_socketNormalDegrees"]=dirError;numbers[name+"_palmNormalDegrees"]=palmError;
            Check(meshGap<.0001f&&handGap<.004f&&dirError<.08f&&palmError<.12f,"Contact error "+name+" "+meshGap+" "+handGap+" "+dirError+" "+palmError);
        }
        Vector3 surface=World().MultiplyPoint3x4(windowPoint);
        Vector3 up=rotation*Vector3.up;
        Mark(new Ray(surface+.22f*up,-up));
        var touch=new HandContactKey{id="touch",actor="actor",hand="Right",target="desk",socket="Sill",hold=40,fadeIn=0,orientToSurface=true};
        app.Edit("右掌扶住 Sill",()=>app.Project.contacts.Add(touch));app.Seek(8);
        Measure("window",surface,up);
        Check(!app.TryPickSocketSurface("desk",new Ray(World().MultiplyPoint3x4(new Vector3(.35f,1.6f,-1)),World().MultiplyVector(Vector3.forward).normalized),out _,out _),"Window opening incorrectly hit collider");
        Capture(stage.FilmCamera,Path.Combine(folder,"window.png"));
        string external=PropGlb.Import(Path.Combine(folder,"InclinedTable.glb"));
        Check(PropSockets.For(external).Count==0,"Fixture already has sockets");
        app.Edit("替换为无接点 GLB",()=>Item().asset=external);
        Check(app.TrySocketPose("desk","Sill",out var retained,out _)&&Vector3.Distance(retained,surface)<.00001f,"Lost stable key on model replacement");
        // 取 glTF 作者的桌面倾角，用两个分别变换的切向量独立求目标法线。
        float angle=12*Mathf.Deg2Rad;Vector3 crossSection=new Vector3(Mathf.Cos(angle),-Mathf.Sin(angle),0);
        var inclined=new Vector3(.04f*Mathf.Sin(angle),.74f+.04f*Mathf.Cos(angle),-.19f);
        app.Edit("调整替换模型的落点",()=>Item().position=desired-rotation*Vector3.Scale(inclined,Item().scale));
        Vector3 expected=World().MultiplyPoint3x4(inclined);
        Vector3 normal=Vector3.Cross(World().MultiplyVector(Vector3.forward),World().MultiplyVector(crossSection)).normalized;
        var rayToTable=new Ray(expected+.4f*normal,-normal);Mark(rayToTable);app.Seek(8);
        Measure("external",expected,normal);
        app.Undo();
        Check(app.TrySocketPose("desk","Sill",out var previous,out _)&&Vector3.Distance(previous,expected)>.1f,"Undo failed to restore previous point");
        app.Redo();Measure("redo",expected,normal);
        // 无默认定义的模型也能显式补回演员仍在引用的键。
        app.Edit("移除实例定义",()=>Item().sockets.Clear());
        Check(!app.TrySocketPose("desk","Sill",out _,out _)&&stage.TryGetContact("touch",out var missing)&&!missing.hasPoint,"Lost target not reported");
        Mark(rayToTable);Measure("restoredKey",expected,normal);
        // 用同一模型的窄侧面建立拼口，将另一构件的 West 对到该面。
        Vector3 side=World().MultiplyPoint3x4(new Vector3(.66f*Mathf.Cos(angle),.74f-.66f*Mathf.Sin(angle),0));
        var sideNormal=PropSockets.WorldNormal(World(),crossSection);
        Check(app.TryPickSocketSurface("desk",new Ray(side+sideNormal*.32f,-sideNormal),out var edge,out var edgeNormal),"Missing plate side");
        var other=new StageProp{id="joiner",asset="Wall",name="拼口检具"};
        app.Edit("对齐模块",()=>{PropSockets.Set(Item(),new PropSocket("JoinEdge","桌边拼口",edge,edgeNormal,true));app.Project.props.Add(other);PropSockets.Snap(other,"West",Item(),"JoinEdge",1,true);});
        app.TrySocketPose("desk","JoinEdge",out var seam,out var across);app.TrySocketPose("joiner","West",out var mate,out var opposite);
        numbers["joinNormalDegrees"]=Vector3.Angle(across,-opposite);Check(numbers["joinNormalDegrees"]<.08f,"Join normals do not oppose");
        numbers["joinSeparationMetres"]=Vector3.Distance(seam,mate);Check(numbers["joinSeparationMetres"]<.0001f,"Join does not line up");
        app.Edit("移走拼口检具",()=>app.Project.props.Remove(other));
        string file=Path.Combine(folder,"InstanceSocketStudy.director");app.SavePath(file);app.OpenPath(file);app.Seek(8);
        Measure("reopen",expected,normal);Capture(stage.FilmCamera,Path.Combine(folder,"reopen.png"));
        Check(Item().sockets.Count==2&&app.Project.contacts[0].socket=="Sill","Keys lost in save");
        var lines=new List<string>();foreach(var kv in numbers)lines.Add("  \""+kv.Key+"\": "+kv.Value.ToString("R",CultureInfo.InvariantCulture));
        File.WriteAllText(Path.Combine(folder,"measurements.json"),"{\n"+string.Join(",\n",lines)+"\n}");
        Debug.Log("INSTANCE_SOCKET_PASS "+file);
    }
    static void Capture(Camera camera,string file)
    {
        var rt=RenderTexture.GetTemporary(800,450,24);var old=camera.targetTexture;var active=RenderTexture.active;
        var img=new Texture2D(rt.width,rt.height,TextureFormat.RGB24,false);
        try {camera.targetTexture=rt;camera.Render();RenderTexture.active=rt;img.ReadPixels(new Rect(0,0,rt.width,rt.height),0,0);img.Apply();File.WriteAllBytes(file,img.EncodeToPNG());}
        finally {camera.targetTexture=old;RenderTexture.active=active;RenderTexture.ReleaseTemporary(rt);UnityEngine.Object.Destroy(img);}
    }
}
