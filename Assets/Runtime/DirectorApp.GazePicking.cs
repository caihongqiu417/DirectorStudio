using System.Collections.Generic;
using UnityEngine;

public sealed partial class DirectorApp
{
    internal bool TryDefaultGazePoint(string propId,out Vector3 local)
    {
        local=Vector3.zero;
        var root=scenery.PropTransform(propId);
        if(!root||!PropBounds(propId,out var bounds))return false;
        local=root.InverseTransformPoint(bounds.center);
        return true;
    }

    // 从成片相机点中演员或道具。GPU 用当前蒙皮、三角形和裁切贴图写回所点表面的世界位置。
    // 每个颜色编号只在此次取点中有效；作品持久保存的是实例 ID 和道具的局部米制坐标。
    internal bool TryPickGazeTarget(string observerId,Vector2 viewportUv,out string targetId,out Vector3 localPoint)
    {
        targetId="";localPoint=Vector3.zero;
        if(viewportUv.x<0||viewportUv.y<0||viewportUv.x>1||viewportUv.y>1)return false;
        var names=new List<string>{""};
        var restore=new List<(Renderer renderer,int slot,MaterialPropertyBlock previous)>();
        var code=Shader.PropertyToID("_DirectorPickId");
        void Tag(string id,Renderer[] renderers)
        {
            int index=names.Count;names.Add(id);
            foreach(var renderer in renderers){
                if(!renderer.enabled||renderer.forceRenderingOff)continue;
                int count=renderer.sharedMaterials.Length;
                for(int slot=0;slot<count;slot++){
                    var previous=new MaterialPropertyBlock();
                    renderer.GetPropertyBlock(previous,slot);
                    var selection=new MaterialPropertyBlock();
                    if(previous.isEmpty)renderer.GetPropertyBlock(selection);
                    else renderer.GetPropertyBlock(selection,slot);
                    selection.SetFloat(code,index);
                    restore.Add((renderer,slot,previous));
                    renderer.SetPropertyBlock(selection,slot);
                }
            }
        }

        var lens=Stage.FilmCamera;
        var node=new GameObject("视线落点取样相机");
        var camera=node.AddComponent<Camera>();camera.enabled=false;
        var oldActive=RenderTexture.active;
        var target=RenderTexture.GetTemporary(1,1,24,RenderTextureFormat.ARGBFloat,RenderTextureReadWrite.Linear,1);
        var pixel=new Texture2D(1,1,TextureFormat.RGBAFloat,false,true);
        try{
            foreach(var actor in Project.actors)if(actor.id!=observerId)Tag(actor.id,Stage.ActorRenderers(actor.id));
            foreach(var prop in Project.props){
                var root=scenery.PropTransform(prop.id);
                if(root)Tag(prop.id,root.GetComponentsInChildren<Renderer>());
            }
            camera.CopyFrom(lens);camera.enabled=false;
            camera.transform.SetPositionAndRotation(lens.transform.position,lens.transform.rotation);
            camera.targetTexture=target;camera.rect=new Rect(0,0,1,1);
            camera.clearFlags=CameraClearFlags.SolidColor;camera.backgroundColor=Color.clear;
            camera.allowMSAA=false;camera.allowHDR=false;camera.useOcclusionCulling=false;
            camera.depthTextureMode=DepthTextureMode.None;
            // 保留片门、镜头偏移和编辑器当前画幅。只放大导演所点的一像素附近，中心射线不变。
            var crop=Matrix4x4.identity;
            crop.m00=Mathf.Max(1,lens.pixelWidth);crop.m11=Mathf.Max(1,lens.pixelHeight);
            crop.m03=(1-2*viewportUv.x)*crop.m00;crop.m13=(1-2*viewportUv.y)*crop.m11;
            camera.projectionMatrix=crop*lens.projectionMatrix;
            camera.RenderWithShader(Resources.Load<Shader>("Cast/GazePick"),"RenderType");
            RenderTexture.active=target;pixel.ReadPixels(new Rect(0,0,1,1),0,0);pixel.Apply();
            Color hit=pixel.GetPixel(0,0);
            int index=Mathf.RoundToInt(hit.a);
            if(index<1||index>=names.Count)return false;
            targetId=names[index];
            var propRoot=scenery.PropTransform(targetId);
            if(propRoot)localPoint=propRoot.InverseTransformPoint(new Vector3(hit.r,hit.g,hit.b));
            return true;
        }finally{
            foreach(var saved in restore)saved.renderer.SetPropertyBlock(saved.previous.isEmpty?null:saved.previous,saved.slot);
            camera.targetTexture=null;RenderTexture.active=oldActive;
            RenderTexture.ReleaseTemporary(target);Destroy(pixel);Destroy(node);
        }
    }
}
