using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using UnityEngine;
using UnityEngine.SceneManagement;

/* 一次只模拟选中道具。私有 PhysicsScene 内的道具与演员都是代理，
   主片场继续播放已成功保存的那次采样。 */
internal sealed class PropBakeSession : IDisposable
{
    readonly List<(CastActor path,Rigidbody body)> actors=new List<(CastActor,Rigidbody)>();
    Scene scene;
    PhysicsScene world;
    Rigidbody dynamicBody;
    PropBakeContacts contacts;
    float dt;
    int cursor=1;
    internal PropPhysicsBake Result {get;private set;}
    internal int Progress=>cursor;
    internal bool Done=>cursor>=Result.poses.Length;
    internal static PropBakeSession Create(DirectorProject doc,StageProp p,SetDesigner scenery)
    {
        var job=new PropBakeSession();
        try{job.Setup(doc,p,scenery);return job;}catch{job.Dispose();throw;}
    }
    void Setup(DirectorProject doc,StageProp p,SetDesigner scenery)
    {
        var s=p.physics;
        if(s==null||!s.enabled||s.start<0||s.end<s.start||s.end>=doc.duration||doc.fps<1)
            throw new InvalidDataException("请启用物理并设置有效的场次起止帧。");
        if(!(s.mass>0&&s.actorRadius>0&&s.actorHeight>=s.actorRadius*2))
            throw new InvalidDataException("质量、胶囊半径须大于零，高度至少为直径。");
        var box=PropPhysics.Shape(p,scenery);
        Result=new PropPhysicsBake{start=s.start,substeps=Mathf.CeilToInt(120f/doc.fps),
            input=PropPhysics.Input(doc,p),poses=new PropBodyPose[s.end-s.start+1]};
        dt=1f/(doc.fps*Result.substeps);
        scene=SceneManager.CreateScene("道具物理 "+Guid.NewGuid().ToString("N"),new CreateSceneParameters(LocalPhysicsMode.Physics3D));
        world=scene.GetPhysicsScene();

        // 先创建地面和静态道具，骨架动作与渲染对象都留在主片场。
        var ground=Root("ground",new Vector3(p.position.x,s.groundY-.5f,p.position.z),Quaternion.identity);
        ground.AddComponent<BoxCollider>().size=new Vector3(2000,1,2000);
        foreach(var other in doc.props.Where(o=>o.id!=p.id).OrderBy(o=>o.id,StringComparer.Ordinal)){
            var source=scenery.PropTransform(other.id);
            if(!source)throw new InvalidDataException("缺少静态道具「"+other.name+"」的几何。");
            var target=Root("prop:"+other.id,other.position,Quaternion.Euler(other.rotation)).transform;
            target.localScale=other.scale;
            if(CopyStatic(source,target)==0)throw new InvalidDataException("道具「"+other.name+"」没有可用于碰撞的网格。");
        }
        foreach(var a in doc.actors.OrderBy(o=>o.id,StringComparer.Ordinal)){
            var path=new CastActor{position=a.position,path=a.path.Select(k=>new MoveKey{frame=k.frame,position=k.position,ease=k.ease}).ToList()};
            StagePlayback.Route(path,s.start,out var pos,out _);
            var actor=Root("actor:"+a.id,pos,Quaternion.identity);
            var capsule=actor.AddComponent<CapsuleCollider>();
            capsule.radius=s.actorRadius;capsule.height=s.actorHeight;capsule.center=Vector3.up*(s.actorHeight*.5f);
            var body=actor.AddComponent<Rigidbody>();body.isKinematic=true;
            body.collisionDetectionMode=CollisionDetectionMode.ContinuousSpeculative;actors.Add((path,body));
        }
        var obj=Root("body:"+p.id,p.position,Quaternion.Euler(p.rotation));
        if(s.sphere){var sphere=obj.AddComponent<SphereCollider>();sphere.center=box.center;sphere.radius=PropPhysics.Radius(box);}
        else{var hull=obj.AddComponent<BoxCollider>();hull.center=box.center;hull.size=box.size;}
        contacts=obj.AddComponent<PropBakeContacts>();contacts.bake=Result;
        dynamicBody=obj.AddComponent<Rigidbody>();dynamicBody.mass=s.mass;dynamicBody.linearVelocity=s.velocity;
        dynamicBody.collisionDetectionMode=CollisionDetectionMode.ContinuousDynamic;
        Result.poses[0]=Pose();
    }
    GameObject Root(string name,Vector3 position,Quaternion rotation)
    {
        var go=new GameObject(name);SceneManager.MoveGameObjectToScene(go,scene);
        go.transform.SetPositionAndRotation(position,rotation);return go;
    }
    int CopyStatic(Transform source,Transform target)
    {
        int count=0;
        if(source.TryGetComponent<MeshFilter>(out var filter)&&filter.sharedMesh){
            Mesh mesh=filter.sharedMesh;
            if(mesh.isReadable){var col=target.gameObject.AddComponent<MeshCollider>();col.sharedMesh=mesh;}
            else{var col=target.gameObject.AddComponent<BoxCollider>();col.center=mesh.bounds.center;col.size=mesh.bounds.size;}
            count++;
        }
        foreach(Transform child in source){
            var copy=new GameObject(child.name);
            SceneManager.MoveGameObjectToScene(copy,scene);
            var t=copy.transform;t.SetParent(target,false);
            t.localPosition=child.localPosition;t.localRotation=child.localRotation;t.localScale=child.localScale;
            count+=CopyStatic(child,t);
        }
        return count;
    }
    PropBodyPose Pose()=>new PropBodyPose{position=dynamicBody.position,rotation=dynamicBody.rotation};
    internal void Step(int frames)
    {
        int stop=Math.Min(cursor+frames,Result.poses.Length);
        for(;cursor<stop;cursor++){
            int f=Result.start+cursor;
            contacts.frame=f;
            for(int sub=1;sub<=Result.substeps;sub++){
                float t=(float)sub/Result.substeps;
                foreach(var a in actors){
                    StagePlayback.Route(a.path,f-1,out var from,out _);StagePlayback.Route(a.path,f,out var to,out _);
                    a.body.MovePosition(Vector3.LerpUnclamped(from,to,t));
                }
                world.Simulate(dt);
            }
            var pose=Pose();
            if(!float.IsFinite(pose.position.sqrMagnitude)||!float.IsFinite(pose.rotation.x+pose.rotation.y+pose.rotation.z+pose.rotation.w))
                throw new InvalidDataException("物理求值超出数值范围，请检查尺寸与速度。");
            Result.poses[cursor]=pose;
        }
    }
    public void Dispose(){if(scene.IsValid()&&scene.isLoaded)SceneManager.UnloadSceneAsync(scene);scene=default;}
}
