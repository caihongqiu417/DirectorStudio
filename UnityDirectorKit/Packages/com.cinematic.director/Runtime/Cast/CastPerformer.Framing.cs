using System.Collections.Generic;
using UnityEngine;

namespace CinematicDirector
{
    public sealed partial class CastPerformer
    {
        Bounds framingShape;

        // 导入 FBX 的单位可为厘米。与渲染器物体的 Transform 配合，给构图与拾取同一份局部蒙皮。
        static void BakeVisibleSkin(SkinnedMeshRenderer skin,Mesh buffer) => skin.BakeMesh(buffer,true);

        // 导入演员时取一次可见模型的包围盒。相机随根节点走，手臂摆动不会让镜头逐帧伸缩。
        void CaptureFramingBounds()
        {
            bool first=true;
            Mesh snapshot=null;
            var vertices=new List<Vector3>();
            void Include(Vector3 point)
            {
                if(first){framingShape=new Bounds(point,Vector3.zero);first=false;}
                else framingShape.Encapsulate(point);
            }
            foreach(var part in Root.GetComponentsInChildren<Renderer>())
            {
                if(!part.enabled || (!(part is MeshRenderer) && !(part is SkinnedMeshRenderer))) continue;
                var toActor=Root.worldToLocalMatrix*part.transform.localToWorldMatrix;
                if(part is SkinnedMeshRenderer skin)
                {
                    // 导入的剔除盒可能跟随根骨骼。BakeMesh 的顶点相对于渲染器自身，按这套坐标量身体。
                    if(!snapshot)snapshot=new Mesh();
                    BakeVisibleSkin(skin,snapshot);
                    snapshot.GetVertices(vertices);
                    foreach(var vertex in vertices)Include(toActor.MultiplyPoint3x4(vertex));
                    continue;
                }
                var local=part.localBounds;
                for(int i=0;i<8;i++)
                {
                    var corner=new Vector3((i&1)==0?local.min.x:local.max.x,(i&2)==0?local.min.y:local.max.y,
                        (i&4)==0?local.min.z:local.max.z);
                    Include(toActor.MultiplyPoint3x4(corner));
                }
            }
            if(snapshot)Object.Destroy(snapshot);
        }

        /// <summary>相机用于构图的世界空间包围盒。水平方向使用相同半径，使转身时景别保持稳定。</summary>
        public Bounds FramingBounds
        {
            get
            {
                var size=framingShape.size;
                float diameter=Mathf.Sqrt(size.x*size.x+size.z*size.z);
                var scale=Root.lossyScale;
                float width=diameter*Mathf.Max(Mathf.Abs(scale.x),Mathf.Abs(scale.z));
                return new Bounds(Root.TransformPoint(framingShape.center),new Vector3(width,size.y*Mathf.Abs(scale.y),width));
            }
        }
    }
}
