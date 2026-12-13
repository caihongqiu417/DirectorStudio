using System;
using System.IO;
using UnityEngine;
using UnityEngine.Rendering;
using Object=UnityEngine.Object;

namespace SkillStudio
{
    public static class Capture
    {
        public static void Run()
        {
            foreach(string dir in Directory.GetDirectories(Environment.GetEnvironmentVariable("SKILL_GEOMETRY"))){
                var path=Path.Combine(dir,"geometry.bin");
                if(!File.Exists(path))continue;
                using(var clip=new SkillMeshClip(path))
                using(var output=File.Create(Path.Combine(dir,"unity.rgb")))Render(clip,output);
            }
        }
        static void Render(SkillMeshClip clip,FileStream output)
        {
            var root=new GameObject("Skill review");
            var camera=new GameObject("Review camera").AddComponent<Camera>();
            camera.transform.SetParent(root.transform);
            camera.transform.rotation=Quaternion.Euler(clip.Tilt,180,0);
            camera.transform.position=clip.Pivot-camera.transform.forward*clip.Span*2;
            camera.enabled=false;camera.orthographic=true;camera.farClipPlane=clip.Span*5;
            camera.aspect=(float)clip.Width/clip.Height;
            camera.orthographicSize=clip.Span*.5f/camera.aspect;
            camera.cullingMask=1<<29;
            camera.clearFlags=CameraClearFlags.SolidColor;
            camera.backgroundColor=Color.black;
            var target=new RenderTexture(clip.Width,clip.Height,24,RenderTextureFormat.ARGB32,RenderTextureReadWrite.Linear);
            camera.targetTexture=target;
            var read=new Texture2D(clip.Width,clip.Height,TextureFormat.RGB24,false,true);
            var meshes=new Mesh[3];var materials=new Material[3];
            var shader=Shader.Find("Hidden/SkillStudio/VertexCache");
            for(int i=0;i<3;i++){
                var obj=new GameObject("Pass "+i){layer=29};
                obj.transform.SetParent(root.transform);
                var mesh=meshes[i]=new Mesh();
                mesh.MarkDynamic();
                obj.AddComponent<MeshFilter>().sharedMesh=mesh;
                var mat=materials[i]=new Material(shader);
                mat.SetInt("_Src",(int)(i==0?BlendMode.One:BlendMode.SrcAlpha));
                mat.SetInt("_Dst",(int)(i==0?BlendMode.Zero:i==1?BlendMode.OneMinusSrcAlpha:BlendMode.One));
                mat.SetInt("_Write",i==0?1:0);
                mat.renderQueue=i==0?2000:3000+i;
                obj.AddComponent<MeshRenderer>().sharedMaterial=mat;
            }
            while(clip.Advance(meshes)){
                camera.Render();
                RenderTexture.active=target;
                read.ReadPixels(new Rect(0,0,clip.Width,clip.Height),0,0,false);
                RenderTexture.active=null;
                var bytes=read.GetRawTextureData();
                for(int y=clip.Height-1;y>=0;--y)output.Write(bytes,y*clip.Width*3,clip.Width*3);
            }
            camera.targetTexture=null;
            target.Release();
            Object.DestroyImmediate(root);
            Object.DestroyImmediate(read);
            Object.DestroyImmediate(target);
            foreach(var mesh in meshes)Object.DestroyImmediate(mesh);
            foreach(var mat in materials)Object.DestroyImmediate(mat);
            Debug.Log("SKILL_RENDER_UNITY_OK frames="+clip.Frames);
        }
    }
}
