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
    readonly List<(StageProp motion,Rigidbody body)> obstacles=new List<(StageProp,Rigidbody)>();
    readonly DirectorProject terrainCuts=new DirectorProject();
    readonly List<GameObject> groundParts=new List<GameObject>();
    Mesh groundMesh;
    StageTerrain activeTerrain;
    Vector3 groundCenter;
    bool madeGround;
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
        StageSettings CopyLand(StageSettings stage)=>new StageSettings{set=stage.set,
            terrain=StageTerrainGrid.IsLand(stage)&&stage.terrain!=null?JsonUtility.FromJson<StageTerrain>(JsonUtility.ToJson(stage.terrain)):null};
        terrainCuts.stage=CopyLand(doc.StageAt(s.start));
        if(doc.stageCues!=null)foreach(var cue in doc.stageCues.Where(c=>c.frame>s.start&&c.frame<=s.end))
            terrainCuts.stageCues.Add(new StageCue{frame=cue.frame,settings=CopyLand(cue.settings)});
        var opening=terrainCuts.stage;
        PropAnimation.Sample(p,s.start,out var startPos,out var startRot,out var startScale);
        StageTerrainGrid.Ground(opening,p.terrainFollow,ref startPos);
        var box=PropPhysics.Shape(p,scenery,startScale);
        Result=new PropPhysicsBake{start=s.start,substeps=Mathf.CeilToInt(120f/doc.fps),
            fixedScale=true,startScale=startScale,input=PropPhysics.Input(doc,p),poses=new PropBodyPose[s.end-s.start+1]};
        dt=1f/(doc.fps*Result.substeps);
        scene=SceneManager.CreateScene("道具物理 "+Guid.NewGuid().ToString("N"),new CreateSceneParameters(LocalPhysicsMode.Physics3D));
        world=scene.GetPhysicsScene();

        // 先创建地面和静态道具，骨架动作与渲染对象都留在主片场。
        groundCenter=new Vector3(startPos.x,s.groundY,startPos.z);SetGround(opening);
        foreach(var other in doc.props.Where(o=>o.id!=p.id).OrderBy(o=>o.id,StringComparer.Ordinal)){
            var source=scenery.PropTransform(other.id);
            if(!source)throw new InvalidDataException("缺少静态道具「"+other.name+"」的几何。");
            PropAnimation.Sample(other,s.start,out var pos,out var rot,out var scale);
            StageTerrainGrid.Ground(opening,other.terrainFollow,ref pos);
            var target=Root("prop:"+other.id,pos,rot).transform;
            target.localScale=scale;
            if(CopyStatic(source,target)==0)throw new InvalidDataException("道具「"+other.name+"」没有可用于碰撞的网格。");
            if((other.motion!=null&&other.motion.Count>0)||other.terrainFollow){
                var descriptor=new StageProp{position=other.position,rotation=other.rotation,scale=other.scale,terrainFollow=other.terrainFollow,
                    motion=other.motion?.Select(k=>new PropTransformKey{frame=k.frame,position=k.position,rotation=k.rotation,scale=k.scale,
                        curve=k.curve,inHandle=k.inHandle,outHandle=k.outHandle}).ToList()};
                var body=target.gameObject.AddComponent<Rigidbody>();body.isKinematic=true;
                body.collisionDetectionMode=CollisionDetectionMode.ContinuousSpeculative;obstacles.Add((descriptor,body));
            }
        }
        foreach(var a in doc.actors.OrderBy(o=>o.id,StringComparer.Ordinal)){
            var path=new CastActor{position=a.position,terrainFollow=a.terrainFollow,path=a.path.Select(k=>new MoveKey{frame=k.frame,position=k.position,ease=k.ease}).ToList()};
            StagePlayback.Route(path,s.start,out var pos,out _);
            StageTerrainGrid.Ground(opening,path.terrainFollow,ref pos);
            var actor=Root("actor:"+a.id,pos,Quaternion.identity);
            var capsule=actor.AddComponent<CapsuleCollider>();
            capsule.radius=s.actorRadius;capsule.height=s.actorHeight;capsule.center=Vector3.up*(s.actorHeight*.5f);
            var body=actor.AddComponent<Rigidbody>();body.isKinematic=true;
            body.collisionDetectionMode=CollisionDetectionMode.ContinuousSpeculative;actors.Add((path,body));
        }
        var obj=Root("body:"+p.id,startPos,startRot);
        if(s.sphere){var sphere=obj.AddComponent<SphereCollider>();sphere.center=box.center;sphere.radius=PropPhysics.Radius(box);}
        else{var hull=obj.AddComponent<BoxCollider>();hull.center=box.center;hull.size=box.size;}
        contacts=obj.AddComponent<PropBakeContacts>();contacts.bake=Result;
        dynamicBody=obj.AddComponent<Rigidbody>();dynamicBody.mass=s.mass;
#if UNITY_6000_0_OR_NEWER
        dynamicBody.linearVelocity=s.velocity;
#else
        dynamicBody.velocity=s.velocity;      // 2022 仍用 velocity
#endif
        dynamicBody.angularVelocity=s.angularVelocity;
        dynamicBody.collisionDetectionMode=CollisionDetectionMode.ContinuousDynamic;
        Result.poses[0]=Pose();
    }
    GameObject Root(string name,Vector3 position,Quaternion rotation)
    {
        var go=new GameObject(name);SceneManager.MoveGameObjectToScene(go,scene);
        go.transform.SetPositionAndRotation(position,rotation);return go;
    }
    void SetGround(StageSettings stage)
    {
        var terrain=StageTerrainGrid.IsLand(stage)?stage.terrain:null;
        if(madeGround&&terrain==activeTerrain)return;
        madeGround=true;activeTerrain=terrain;
        foreach(var part in groundParts){part.SetActive(false);UnityEngine.Object.Destroy(part);}groundParts.Clear();
        if(groundMesh){UnityEngine.Object.Destroy(groundMesh);groundMesh=null;}
        float x0=groundCenter.x-1000,x1=groundCenter.x+1000,z0=groundCenter.z-1000,z1=groundCenter.z+1000;
        void Flat(float left,float right,float low,float high){
            if(left>=right||low>=high)return;
            var g=Root("ground",new Vector3((left+right)*.5f,groundCenter.y-.5f,(low+high)*.5f),Quaternion.identity);
            g.AddComponent<BoxCollider>().size=new Vector3(right-left,1,high-low);groundParts.Add(g);
        }
        var grid=StageTerrainGrid.Read(stage);
        if(grid==null){Flat(x0,x1,z0,z1);return;}
        // 正中央完全交给可见地形。同一地面高度只覆盖格网之外，谷地不会撞在空气上。
        float l=Mathf.Clamp(grid.minX,x0,x1),r=Mathf.Clamp(grid.minX+grid.width,x0,x1);
        float z=Mathf.Clamp(grid.minZ,z0,z1),t=Mathf.Clamp(grid.minZ+grid.depth,z0,z1);
        Flat(x0,l,z0,z1);Flat(r,x1,z0,z1);Flat(l,r,z0,z);Flat(l,r,t,z1);
        const int side=StageTerrainGrid.Side,cells=StageTerrainGrid.Cells;
        var ids=new int[cells*cells*6];int n=0;
        for(int j=0;j<cells;j++)for(int i=0;i<cells;i++){
            int a=j*side+i;ids[n++]=a;ids[n++]=a+side;ids[n++]=a+side+1;
            ids[n++]=a;ids[n++]=a+side+1;ids[n++]=a+1;
        }
        groundMesh=new Mesh{name="私有地形碰撞",vertices=grid.vertices,triangles=ids};
        var target=Root("ground",Vector3.zero,Quaternion.identity);
        target.AddComponent<MeshCollider>().sharedMesh=groundMesh;groundParts.Add(target);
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
                contacts.remainingFrame=1-t;
                var stage=terrainCuts.StageAt(sub==Result.substeps?f:f-1);SetGround(stage);
                bool scaleChanged=false;
                foreach(var obstacle in obstacles){
                    PropAnimation.Sample(obstacle.motion,f-1+t,out var pos,out var rot,out var scale);
                    StageTerrainGrid.Ground(stage,obstacle.motion.terrainFollow,ref pos);
                    if(Mathf.Min(Mathf.Abs(scale.x),Mathf.Abs(scale.y),Mathf.Abs(scale.z))<.0001f)
                        throw new InvalidDataException("运动障碍的缩放经过零，无法建立碰撞体。");
                    if(obstacle.body.transform.localScale!=scale){obstacle.body.transform.localScale=scale;scaleChanged=true;}
                    obstacle.body.MovePosition(pos);obstacle.body.MoveRotation(rot);
                }
                if(scaleChanged)Physics.SyncTransforms();
                foreach(var a in actors){
                    StagePlayback.Route(a.path,f-1,out var from,out _);StagePlayback.Route(a.path,f,out var to,out _);
                    var pos=Vector3.LerpUnclamped(from,to,t);StageTerrainGrid.Ground(stage,a.path.terrainFollow,ref pos);
                    a.body.MovePosition(pos);
                }
                world.Simulate(dt);
            }
            var pose=Pose();
            if(!float.IsFinite(pose.position.sqrMagnitude)||!float.IsFinite(pose.rotation.x+pose.rotation.y+pose.rotation.z+pose.rotation.w))
                throw new InvalidDataException("物理求值超出数值范围，请检查尺寸与速度。");
            Result.poses[cursor]=pose;
        }
    }
    public void Dispose(){
        if(scene.IsValid()&&scene.isLoaded)SceneManager.UnloadSceneAsync(scene);scene=default;
        if(groundMesh)UnityEngine.Object.Destroy(groundMesh);groundMesh=null;
    }
}
