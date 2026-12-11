using System.Collections.Generic;
using UnityEngine;

/* 同一帧的路点、步态预测和双脚都在这里查询演员脚下的面。路点 Y 始终是导演给的离地高度。 */
internal readonly struct StageWalkGround
{
    readonly StageSettings stage;
    readonly StageTerrainGrid terrain;
    readonly SetDesigner scenery;
    readonly int frame;
    internal StageWalkGround(StageSettings stage,SetDesigner scenery,int frame)
    {
        this.stage=stage;terrain=StageTerrainGrid.Read(stage);this.scenery=scenery;this.frame=frame;
    }
    internal bool HasModules=>scenery!=null && scenery.HasWalkSurfaces;
    internal bool Active=>terrain!=null || HasModules;
    internal StageTerrainGrid HeightField=>terrain;
    internal float ContinuousWeight(Vector3 left,Vector3 right,Vector3 stride,float shoeRadius,float legLength)
    {
        if(!HasModules)return 1;
        // 双踝间的走廊沿实际走位向前后延伸；再给鞋尖和鞋跟留出模型量得的半径。
        var sweep=new Bounds(left,Vector3.zero);sweep.Encapsulate(right);
        sweep.Expand(new Vector3(2*(shoeRadius+Mathf.Abs(stride.x)),0,2*(shoeRadius+Mathf.Abs(stride.z))));
        float distance=scenery.WalkSurfaceDistance(stage,frame,sweep);
        return Mathf.SmoothStep(0,1,Mathf.Clamp01(distance/legLength));
    }
    internal bool TerrainSample(float x,float z,out float y)
    {
        y=0;return terrain!=null && terrain.Sample(x,z,out y);
    }
    internal bool Sample(float x,float z,out float y,out Vector3 moduleNormal)
    {
        y=0;moduleNormal=Vector3.zero;
        bool found=terrain!=null?terrain.Sample(x,z,out y):stage!=null && !StageTerrainGrid.IsLand(stage);
        if(scenery!=null && scenery.HasWalkSurfaces &&
                scenery.ModuleHeight(stage,frame,x,z,out float height,out var normal) && (!found || height>=y)){
            y=height;moduleNormal=normal;return true;
        }
        return found;
    }
    // 鞋底覆盖板缝时，旁边的真实踏面仍能支撑整只脚。宽洞内没有命中时继续取下层。
    internal bool Support(float x,float z,float radius,out float y,out Vector3 normal)
    {
        bool found=Sample(x,z,out y,out normal);
        if(scenery==null || !scenery.HasWalkSurfaces)return found;
        float highest=y;var hitNormal=normal;var provider=scenery;var land=stage;int f=frame;
        void Edge(float dx,float dz){
            if(!provider.ModuleHeight(land,f,x+dx,z+dz,out float h,out var n))return;
            // 把边缘踏面的斜率换回脚掌中央，避免在整块斜面上因为采样宽度而悬空。
            if(n.y>.01f)h+=(n.x*dx+n.z*dz)/n.y;
            if(!found || h>highest){highest=h;hitNormal=n;found=true;}
        }
        Edge(radius,0);Edge(-radius,0);Edge(0,radius);Edge(0,-radius);
        y=highest;normal=hitNormal;return found;
    }
    internal float RootHeight(CastActor actor,int fps,Vector3 position,float radius,out bool onModule)
    {
        onModule=false;
        if(!actor.terrainFollow || !Active || !Support(position.x,position.z,radius,out float center,out var normal))return 0;
        onModule=normal!=Vector3.zero;
        if(scenery==null || !scenery.HasWalkSurfaces || actor.path.Count==0)return center;

        // 穿过台阶边缘时，演员的走位根约用六分之一秒上升；鞋底继续读取它此刻实际踩到的面。
        // 都在当前时刻的模型上量，演员站在升降台时仍会随平台立即升降。
        int span=Mathf.Max(1,Mathf.RoundToInt(fps/12f));
        float sum=center,forwardSum=center;int samples=1,forwardCount=1;
        for(int offset=-span;offset<=span*2;offset++){
            if(offset==0)continue;
            StagePlayback.RecordedRoute(actor,Mathf.Max(0,frame+offset),fps,out var neighbor,out _);
            float y=center;
            if(neighbor.x!=position.x || neighbor.z!=position.z){
                if(!Support(neighbor.x,neighbor.z,radius,out y,out var neighborNormal))continue;
                onModule|=neighborNormal!=Vector3.zero;
            }
            if(offset<=span){sum+=y;samples++;}
            if(offset>0){forwardSum+=y;forwardCount++;}
        }
        // 下阶先屈膝，把重心送低，再让支撑脚离开上一级踏面。
        return onModule?Mathf.Min(sum/samples,forwardSum/forwardCount):center;
    }
}

public sealed partial class DirectorApp
{
    internal bool WalkSurfaceHit(Ray ray,out Vector3 point)=>scenery.WalkSurfaceHit(Project.StageAt(Frame),Frame,ray,out point);
}

public sealed partial class SetDesigner
{
    readonly List<PropInstance> walkingProps=new List<PropInstance>();
    internal bool HasWalkSurfaces=>walkingProps.Count>0;

    internal readonly struct WalkPart
    {
        internal readonly PropMeshSurface mesh;
        internal readonly Bounds bounds;
        internal readonly Matrix4x4 local;
        readonly Matrix4x4 world;

        internal WalkPart(PropMeshSurface mesh, Bounds localBounds, Matrix4x4 world)
        {
            this.mesh=mesh;this.world=world;local=world.inverse;
            Vector3 e=localBounds.extents;
            var extents=new Vector3(
                Mathf.Abs(world.m00)*e.x+Mathf.Abs(world.m01)*e.y+Mathf.Abs(world.m02)*e.z,
                Mathf.Abs(world.m10)*e.x+Mathf.Abs(world.m11)*e.y+Mathf.Abs(world.m12)*e.z,
                Mathf.Abs(world.m20)*e.x+Mathf.Abs(world.m21)*e.y+Mathf.Abs(world.m22)*e.z);
            bounds=new Bounds(world.MultiplyPoint3x4(localBounds.center),extents*2);
        }

        internal bool BlocksFootprint(Vector2 center,float radius,float bottom,float top)
        {
            var lo=bounds.min;var hi=bounds.max;
            if(hi.y<bottom || lo.y>top || center.x+radius<lo.x || center.x-radius>hi.x ||
                center.y+radius<lo.z || center.y-radius>hi.z)return false;
            return mesh.IntersectsFootprint(world,local,center,radius,bottom,top);
        }

        internal void Sample(float x,float z,ref float top,ref Vector3 normal)
        {
            var lo=bounds.min;var hi=bounds.max;
            if(x<lo.x || x>hi.x || z<lo.z || z>hi.z || hi.y<top)return;
            var start=new Vector3(x,hi.y+.001f,z);var down=Vector3.down*(hi.y-lo.y+.002f);
            float t=mesh.Hit(local.MultiplyPoint3x4(start),local.MultiplyVector(down),out var localNormal);
            if(t>1)return;
            float height=start.y+down.y*t;if(height<=top)return;
            top=height;normal=local.transpose.MultiplyVector(localNormal).normalized;
            if(normal.y<0)normal=-normal;
        }
    }

    sealed class WalkSurface
    {
        sealed class Part
        {
            internal PropMeshSurface mesh;
            internal Bounds localBounds;
            internal Matrix4x4 relative;
            internal WalkPart world;
        }
        readonly List<Part> parts=new List<Part>();
        Matrix4x4 previous;
        bool initialized,fixedInWorld;
        StageSettings sampledStage;int sampledFrame;
        internal void Prepare(StageProp prop)
        {
            sampledStage=null;
            fixedInWorld=!prop.terrainFollow && (prop.motion==null || prop.motion.Count==0) && (prop.physics==null || !prop.physics.enabled);
            if(fixedInWorld)SetPose(Matrix4x4.TRS(prop.position,Quaternion.Euler(prop.rotation),prop.scale));
        }
        internal WalkSurface(Transform root)
        {
            foreach(var f in root.GetComponentsInChildren<MeshFilter>()){
                var mesh=f.sharedMesh;var r=f.GetComponent<MeshRenderer>();
                if(mesh==null || !mesh.isReadable || r==null || !r.enabled)continue;
                parts.Add(new Part{mesh=PropMeshSurface.Read(mesh),localBounds=mesh.bounds,
                    relative=root.worldToLocalMatrix*f.transform.localToWorldMatrix});
            }
        }
        void SetPose(Matrix4x4 world)
        {
            if(initialized && previous.Equals(world))return;
            previous=world;initialized=true;
            foreach(var part in parts)part.world=new WalkPart(part.mesh,part.localBounds,world*part.relative);
        }
        void UpdatePose(StageProp prop,StageSettings stage,int frame)
        {
            if(fixedInWorld || (sampledStage==stage && sampledFrame==frame))return;
            sampledFrame=frame;sampledStage=stage;
            PropAnimation.Sample(prop,frame,out var p,out var r,out var scale);
            if(PropPhysics.TryPose(prop,frame,out var baked)){
                p=baked.position;r=baked.rotation;
                if(prop.bake.fixedScale)scale=prop.bake.startScale;
            }else StageTerrainGrid.Ground(stage,prop.terrainFollow,ref p);
            SetPose(Matrix4x4.TRS(p,r,scale));
        }
        internal void RayHit(StageProp prop,StageSettings stage,int frame,Ray ray,ref float distance)
        {
            UpdatePose(prop,stage,frame);
            foreach(var part in parts){
                var world=part.world;
                if(!world.bounds.IntersectRay(ray,out float near) || near>distance)continue;
                float t=world.mesh.Hit(world.local.MultiplyPoint3x4(ray.origin),world.local.MultiplyVector(ray.direction*distance));
                if(t<=1)distance*=t;
            }
        }
        internal void DistanceXZ(StageProp prop,StageSettings stage,int frame,Bounds sweep,ref float squared)
        {
            UpdatePose(prop,stage,frame);
            var low=sweep.min;var high=sweep.max;
            foreach(var part in parts){
                var a=part.world.bounds.min;var b=part.world.bounds.max;
                float x=Mathf.Max(0,Mathf.Max(a.x-high.x,low.x-b.x));
                float z=Mathf.Max(0,Mathf.Max(a.z-high.z,low.z-b.z));
                squared=Mathf.Min(squared,x*x+z*z);
                if(squared<=0)return;
            }
        }
        internal void Sample(StageProp prop,StageSettings stage,int frame,float x,float z,ref float top,ref Vector3 normal)
        {
            UpdatePose(prop,stage,frame);
            foreach(var part in parts)part.world.Sample(x,z,ref top,ref normal);
        }

        internal void Capture(StageProp prop,StageSettings stage,int frame,List<WalkPart> result)
        {
            UpdatePose(prop,stage,frame);
            foreach(var part in parts)result.Add(part.world);
        }
    }

    internal WalkPart[] CaptureWalkSurfaces(StageSettings stage,int frame)
    {
        var result=new List<WalkPart>();
        foreach(var item in walkingProps)item.walk.Capture(item.descriptor,stage,frame,result);
        return result.ToArray();
    }

    internal bool WalkSurfaceHit(StageSettings stage,int frame,Ray ray,out Vector3 point)
    {
        float nearest=500;
        foreach(var item in walkingProps)item.walk.RayHit(item.descriptor,stage,frame,ray,ref nearest);
        point=ray.GetPoint(nearest);return nearest<500;
    }

    internal bool ModuleHeight(StageSettings stage,int frame,float x,float z,out float height,out Vector3 normal)
    {
        height=float.NegativeInfinity;normal=Vector3.zero;
        foreach(var item in walkingProps)item.walk.Sample(item.descriptor,stage,frame,x,z,ref height,ref normal);
        return !float.IsNegativeInfinity(height);
    }
    internal float WalkSurfaceDistance(StageSettings stage,int frame,Bounds sweep)
    {
        float squared=float.PositiveInfinity;
        foreach(var item in walkingProps){
            item.walk.DistanceXZ(item.descriptor,stage,frame,sweep,ref squared);
            if(squared<=0)break;
        }
        return Mathf.Sqrt(squared);
    }
}
