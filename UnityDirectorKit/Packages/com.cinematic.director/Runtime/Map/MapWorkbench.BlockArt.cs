using System.Collections.Generic;
using UnityEngine;

namespace CinematicDirector
{
    public sealed partial class MapWorkbench
    {
        // 现有尺寸、相机校准与碰撞体都由体块持有。替换模型只重建它的可见子物体。
        readonly Dictionary<string,GameObject> blockModels=new Dictionary<string,GameObject>();

        /// <summary>查询该宿主能否把这个素材编号用于摆件。包括内置形状和已登记模型。</summary>
        public bool HasPlacementAsset(string assetId) => !string.IsNullOrEmpty(assetId) && objects.Known(assetId);

        /// <summary>查询该宿主是否具有可沿三轴适配白模的静态网格。</summary>
        public bool HasReferenceBlockModel(string assetId) => !string.IsNullOrEmpty(assetId) &&
            objects.TryPrefab(assetId,out var prefab) && StaticBlockMeshes(prefab,out _,out _);

        /// <summary>将已登记的静态模型映入体块的局部包围盒。空 ID 恢复白模。</summary>
        public bool SetReferenceBlockArt(string blockId,string assetId,out string reason)
        {
            var block=Data.referenceBlocks.Find(item=>item.id==blockId);
            if(block==null){reason="未找到选中的体块。";return false;}
            if(!string.IsNullOrEmpty(assetId) && !HasReferenceBlockModel(assetId))
            {reason="素材需要包含有宽、高、深的静态网格。";return false;}

            reason="";
            if((block.assetId??"")== (assetId??""))return true;
            Remember();
            block.assetId=assetId??"";
            SyncReferenceBlocks();
            return true;
        }

        void DrawBlockArt(MapReferenceBlock block)
        {
            bool selected=!string.IsNullOrEmpty(block.assetId);
            GUILayout.Label("场景模型 · "+(selected?objects.Title(block.assetId):"白模"));
            foreach(var key in objects.PrefabKeys)
                if(GUILayout.Button(objects.Title(key)) && !SetReferenceBlockArt(block.id,key,out status))return;
            if(selected)
            {
                if(!blockModels.ContainsKey(block.id))GUILayout.Label("此宿主缺少该静态模型，当前显示白模。",WrapStyle());
                if(GUILayout.Button("恢复白模"))SetReferenceBlockArt(block.id,"",out status);
            }
            GUILayout.Label("模型沿三轴适配已定尺寸。通行与接触沿用体块外框。",WrapStyle());
        }

        void SyncBlockArt(MapReferenceBlock block,GameObject box)
        {
            GameObject source=null;
            if(!string.IsNullOrEmpty(block.assetId))objects.TryPrefab(block.assetId,out source);
            if(blockModels.TryGetValue(block.id,out var old))
            {
                if(source && source==old)return;
                var previous=box.transform.Find("场景模型");
                previous.gameObject.SetActive(false);
                previous.SetParent(null,false);
                Object.Destroy(previous.gameObject);
                blockModels.Remove(block.id);
            }
            var white=box.GetComponent<MeshRenderer>();
            white.enabled=true;
            if(!source || !StaticBlockMeshes(source,out var meshes,out var bounds))return;

            var fitted=new GameObject("场景模型").transform;
            fitted.SetParent(box.transform,false);
            fitted.localScale=new Vector3(1f/bounds.size.x,1f/bounds.size.y,1f/bounds.size.z);
            var model=new GameObject(source.name).transform;
            model.SetParent(fitted,false);
            model.localPosition=-bounds.center;
            var copied=new Dictionary<Transform,Transform>{{source.transform,model}};
            Transform CopyFrame(Transform original)
            {
                if(copied.TryGetValue(original,out var frame))return frame;
                var parent=CopyFrame(original.parent);
                frame=new GameObject(original.name).transform;
                frame.SetParent(parent,false);
                frame.SetLocalPositionAndRotation(original.localPosition,original.localRotation);
                frame.localScale=original.localScale;
                copied.Add(original,frame);
                return frame;
            }
            foreach(var renderer in meshes)
            {
                var target=CopyFrame(renderer.transform).gameObject;
                target.layer=box.layer;
                target.AddComponent<MeshFilter>().sharedMesh=renderer.GetComponent<MeshFilter>().sharedMesh;
                var result=target.AddComponent<MeshRenderer>();
                result.sharedMaterials=renderer.sharedMaterials;
                result.shadowCastingMode=renderer.shadowCastingMode;
                result.receiveShadows=renderer.receiveShadows;
            }
            white.enabled=false;
            blockModels[block.id]=source;
        }

        static bool StaticBlockMeshes(GameObject source,out List<MeshRenderer> meshes,out Bounds bounds)
        {
            meshes=new List<MeshRenderer>();
            bounds=default;
            var lower=new HashSet<Renderer>();
            var highest=new HashSet<Renderer>();
            foreach(var group in source.GetComponentsInChildren<LODGroup>(true))
            {
                var levels=group.GetLODs();
                for(int i=0;i<levels.Length;i++)
                    foreach(var renderer in levels[i].renderers)
                        (i==0?highest:lower).Add(renderer);
            }
            lower.ExceptWith(highest);
            foreach(var renderer in source.GetComponentsInChildren<MeshRenderer>(true))
            {
                if(!renderer.enabled || lower.Contains(renderer) || !renderer.TryGetComponent<MeshFilter>(out var filter) || !filter.sharedMesh)continue;
                var node=renderer.transform;
                while(node!=source.transform && node.gameObject.activeSelf)node=node.parent;
                if(node!=source.transform)continue;

                var b=filter.sharedMesh.bounds;
                var toSource=source.transform.worldToLocalMatrix*renderer.localToWorldMatrix;
                for(int i=0;i<8;i++)
                {
                    var corner=new Vector3((i&1)==0?b.min.x:b.max.x,(i&2)==0?b.min.y:b.max.y,(i&4)==0?b.min.z:b.max.z);
                    var p=toSource.MultiplyPoint3x4(corner);
                    if(i==0 && meshes.Count==0)bounds=new Bounds(p,Vector3.zero);
                    else bounds.Encapsulate(p);
                }
                meshes.Add(renderer);
            }
            return meshes.Count>0 && bounds.size.x>0 && bounds.size.y>0 && bounds.size.z>0;
        }
    }
}
