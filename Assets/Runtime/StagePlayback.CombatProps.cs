using System;
using System.Collections.Generic;
using UnityEngine;

public sealed partial class StagePlayback
{
    // 一次求弹道保留各道具上一帧的姿态。穿戴与交接由完整接触步骤采样，离开后恢复当前编辑帧的摆置。
    sealed class CombatProps : IDisposable
    {
        sealed class Part
        {
            internal PropMeshSurface surface;
            internal Matrix4x4 relative;
        }
        sealed class Item
        {
            internal StageProp prop;
            internal Transform root;
            internal Vector3 savedPosition,savedScale;
            internal Quaternion savedRotation;
            internal readonly List<Part> parts=new List<Part>();
            internal Matrix4x4 previous,world;
            internal object owner;
            internal bool sampled;
        }

        readonly List<Item> items=new List<Item>();
        readonly StagePlayback stage;
        readonly DirectorProject project;
        readonly Func<string,Transform> roots;
        readonly ContactAnchorResolver anchor;
        bool changedRoots;

        internal CombatProps(StagePlayback stage,DirectorProject project,Func<string,Transform> roots,ContactAnchorResolver anchor)
        {
            this.stage=stage;this.project=project;this.roots=roots;this.anchor=anchor;
            foreach(var prop in project.props){
                var root=roots?.Invoke(prop.id);if(root==null)continue;
                var item=new Item{prop=prop,root=root,savedPosition=root.position,savedRotation=root.rotation,savedScale=root.localScale};
                foreach(var f in root.GetComponentsInChildren<MeshFilter>()){
                    var mesh=f.sharedMesh;var renderer=f.GetComponent<MeshRenderer>();
                    if(!mesh || !mesh.isReadable || !renderer || !renderer.enabled)continue;
                    item.parts.Add(new Part{surface=PropMeshSurface.Read(mesh),relative=root.worldToLocalMatrix*f.transform.localToWorldMatrix});
                }
                items.Add(item);
            }
        }
        internal bool Sweep(int frame,Vector3 start,Vector3 end,float radius,out string hit,out Vector3 normal,out float time)
        {
            hit="";normal=Vector3.zero;time=float.PositiveInfinity;
            if(items.Count==0)return false;
            var land=project.StageAt(frame);
            bool attached=items.Exists(i=>PropWear.At(i.prop,frame)!=null) || (project.handoffs!=null &&
                project.handoffs.Exists(h=>frame>=h.carryStart && (h.carryEnd<0 || frame<h.carryEnd)));
            foreach(var item in items){
                var p=item.prop;PropAnimation.Sample(p,frame,out var position,out var rotate,out var scale);
                if(PropPhysics.TryPose(p,frame,out var baked)){
                    position=baked.position;rotate=baked.rotation;
                    if(p.bake.fixedScale)scale=p.bake.startScale;
                }else StageTerrainGrid.Ground(land,p.terrainFollow,ref position);
                if(attached){
                    item.root.SetPositionAndRotation(position,rotate);item.root.localScale=scale;
                }else item.world=Matrix4x4.TRS(position,rotate,scale);
            }
            if(attached){
                changedRoots=true;stage.EvaluateContacts(project,frame,roots,anchor);
                foreach(var item in items)item.world=item.root.localToWorldMatrix;
            }

            foreach(var item in items){
                var root=item.world;
                object owner=PropWear.At(item.prop,frame);
                if(attached && stage.activeTransfers.TryGetValue(item.prop.id,out var exchange))owner=exchange;
                // 从摆置变为穿戴时位置可以瞬时跳变。此时只碰新位置，避免穿过中间一大片空气。
                // 同一物体连续移动时，把球的起点换到它这一帧的参照系，捕捉横穿弹道的道具。
                var from=start;
                if(item.sampled && item.owner==owner && !root.Equals(item.previous) && item.previous.determinant!=0)
                    from=root.MultiplyPoint3x4(item.previous.inverse.MultiplyPoint3x4(start));
                item.previous=root;item.owner=owner;item.sampled=true;
                foreach(var part in item.parts){
                    float t=part.surface.SweepSphere(root*part.relative,from,end,radius,out var n);
                    if(t>=time)continue;
                    time=t;normal=n;hit=item.prop.id;
                }
            }
            return time<=1;
        }
        public void Dispose()
        {
            if(!changedRoots)return;
            foreach(var item in items){
                item.root.SetPositionAndRotation(item.savedPosition,item.savedRotation);
                item.root.localScale=item.savedScale;
            }
        }
    }
}
