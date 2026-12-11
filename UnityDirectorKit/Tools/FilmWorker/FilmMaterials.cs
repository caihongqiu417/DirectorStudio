using System;
using System.Collections.Generic;
using CinematicDirector;
using UnityEngine;
using RayTracingMode = UnityEngine.Experimental.Rendering.RayTracingMode;
using UnityEngine.Rendering;
using UnityEngine.Rendering.HighDefinition;

// 本进程持有一份作品快照。所有贴图适配和蒙皮光追选项都设在这份运行时实例上。
sealed class FilmMaterials
{
    readonly DirectorWorkbench work;
    readonly Camera camera;
    readonly Shader lit, terrainShader;
    readonly List<string> notes;
    readonly Dictionary<Material,Material> converted = new Dictionary<Material,Material>();
    readonly Dictionary<Light,float> convertedPowers = new Dictionary<Light,float>();
    readonly List<Terrain> terrains = new List<Terrain>();
    readonly List<Energy> effects = new List<Energy>();
    readonly List<Light> lights = new List<Light>();
    bool initialized;

    public int TerrainCount => terrains.Count;
    public int SkinnedParts { get; private set; }
    public int Lights => lights.Count;
    public int EnabledLights { get; private set; }
    public int SkillTriangles { get; private set; }
    public bool HasSky { get; private set; }

    public FilmMaterials(DirectorWorkbench work,Camera camera,Volume volume,Shader lit,Shader bake,List<string> notes)
    {
        this.work=work; this.camera=camera; this.lit=lit; terrainShader=bake; this.notes=notes;
        var shot=work.ShotCamera;
        var hd=camera.GetComponent<HDAdditionalCameraData>();
        hd.backgroundColorHDR=shot.backgroundColor;
        var skybox=shot.GetComponent<Skybox>();
        if (!skybox || !skybox.enabled || !skybox.material || !(skybox.material.mainTexture is Texture2D image)) return;
        var sky=skybox.material;
        bool linear=sky.GetFloat("_LinearImage")>.5f;
        float yaw=sky.GetFloat("_Yaw");
        // 把导演相机用的等距柱状图变成 HDRP 的采样立方体。向北 +Z 对应原图中央。
        const int size=256;
        var cube=new Cubemap(size,TextureFormat.RGBAHalf,true);
        var pixels=new Color[size*size];
        for(int side=0;side<6;++side)
        {
            for(int y=0;y<size;++y) for(int x=0;x<size;++x)
            {
                float u=2f*(x+.5f)/size-1, v=2f*(y+.5f)/size-1;
                Vector3 d=FaceDirection((CubemapFace)side,u,v).normalized;
                var c=image.GetPixelBilinear(.5f+Mathf.Atan2(d.x,d.z)/(2*Mathf.PI)-yaw,.5f+Mathf.Asin(d.y)/Mathf.PI);
                pixels[y*size+x]=linear?c:c.linear;
            }
            cube.SetPixels(pixels,(CubemapFace)side);
        }
        cube.Apply(true,true);
        var env=volume.profile.Add<VisualEnvironment>(true);
        env.skyType.Override((int)SkyType.HDRI);
        var hdr=volume.profile.Add<HDRISky>(true);
        hdr.hdriSky.Override(cube);
        // 原工作台的全景存显示亮度，EV10 摄影曝光下抬回相同数量级。该天空也参与 HDRP 的间接光。
        hdr.exposure.Override(10f+Mathf.Log(sky.GetFloat("_Gain"),2));
        hd.clearColorMode=HDAdditionalCameraData.ClearColorMode.Sky;
        HasSky=true;
    }

    static Vector3 FaceDirection(CubemapFace side,float u,float v)
    {
        switch(side)
        {
            case CubemapFace.PositiveX:return new Vector3(1,-v,-u);
            case CubemapFace.NegativeX:return new Vector3(-1,-v,u);
            case CubemapFace.PositiveY:return new Vector3(u,1,v);
            case CubemapFace.NegativeY:return new Vector3(u,-1,-v);
            case CubemapFace.PositiveZ:return new Vector3(u,-v,1);
            default:return new Vector3(-u,-v,-1);
        }
    }

    public void Prepare()
    {
        if(!initialized)
        {
            foreach(var item in work.StageRoot.GetComponentsInChildren<Renderer>(true))
            {
                if (!item.gameObject.activeInHierarchy) continue;
                if(item is ParticleSystemRenderer || item is TrailRenderer || item is LineRenderer)
                {
                    Note("未接入光追加速结构的渲染器："+item.GetType().Name);
                    item.enabled=false;
                    continue;
                }
                if(item is SkinnedMeshRenderer skin)
                {
                    skin.updateWhenOffscreen=true;
                    item.rayTracingMode=RayTracingMode.DynamicGeometry;
                    ++SkinnedParts;
                }
                else item.rayTracingMode=RayTracingMode.DynamicTransform;
                var slots=item.sharedMaterials;
                for(int i=0;i<slots.Length;++i) if(slots[i]) slots[i]=Adapt(slots[i],item);
                item.sharedMaterials=slots;
            }
            lights.AddRange(work.StageRoot.GetComponentsInChildren<Light>(true));
            initialized=true;
        }
        foreach(var surface in terrains) surface.Bake();
        SkillTriangles=0;
        foreach(var effect in effects) SkillTriangles+=effect.Update(camera);
        EnabledLights=0;
        foreach(var light in lights)
        {
            if(!light || !light.isActiveAndEnabled) continue;
            ++EnabledLights;
            float input=light.intensity;
            if(convertedPowers.TryGetValue(light,out float last) && Mathf.Approximately(input,last)) continue;
            var type=light.type;
            var color=light.color;
            float range=light.range,angle=light.spotAngle;
            var shadows=light.shadows;
            if(!light.TryGetComponent<HDAdditionalLightData>(out _)) light.gameObject.AddComponent<HDAdditionalLightData>();
            light.type=type;
            light.lightUnit=type==LightType.Directional?LightUnit.Lux:LightUnit.Lumen;
            light.intensity=input*(type==LightType.Directional?10000f:1600f);
            light.color=color;
            light.range=range;
            light.spotAngle=angle;
            light.shadows=shadows;
            convertedPowers[light]=light.intensity;
        }
    }

    Material Adapt(Material source,Renderer renderer)
    {
        if(source.shader==lit) return source;
        string shader=source.shader.name;
        var filter=renderer.GetComponent<MeshFilter>();
        if(shader=="CinematicDirector/Map Surface" && filter && filter.sharedMesh && source.GetFloat("_Terrain")>.5f)
        {
            var target=new Material(lit);
            var terrain=new Terrain(source,target,filter,terrainShader);
            terrains.Add(terrain);
            Note("地表沿用导演地表着色函数，每张电影帧把含水纹的底色烘至 1024²，统一光滑度。");
            return target;
        }
        if(shader=="CinematicDirector/SkillEnergy" && filter)
        {
            var material=new Material(lit);
            material.SetFloat("_DoubleSidedEnable",1);
            material.SetColor("_BaseColor",Color.black);
            HDMaterial.ValidateMaterial(material);
            effects.Add(new Energy(filter,material));
            renderer.rayTracingMode=RayTracingMode.DynamicGeometry;
            Note("技能能量带按原相机切线展开为双面发光几何，使用平均色与实体宽度，叠加透明边缘近似。");
            return material;
        }
        if(converted.TryGetValue(source,out var shared)) return shared;
        var result=new Material(lit){name=source.name+" (Film)"};
        Color tint=source.HasProperty("_Color")?source.GetColor("_Color"):Color.white;
        if(shader=="CinematicDirector/Map Surface" && filter && filter.sharedMesh && filter.sharedMesh.isReadable)
        {
            var colors=filter.sharedMesh.colors32;
            if(colors.Length>0)
            {
                Vector3 sum=Vector3.zero;
                foreach(var c in colors)sum+=new Vector3(c.r,c.g,c.b);
                sum/=255f*colors.Length;
                tint*=new Color(sum.x,sum.y,sum.z);
            }
            Note("未贴图的合并构件采用网格平均顶点色。");
        }
        result.SetColor("_BaseColor",tint);
        if(source.HasProperty("_MainTex"))
        {
            result.SetTexture("_BaseColorMap",source.GetTexture("_MainTex"));
            result.SetTextureScale("_BaseColorMap",source.GetTextureScale("_MainTex"));
            result.SetTextureOffset("_BaseColorMap",source.GetTextureOffset("_MainTex"));
        }
        if(source.HasProperty("_BumpMap") && source.GetTexture("_BumpMap"))
        {
            result.SetTexture("_NormalMap",source.GetTexture("_BumpMap"));
            if(source.HasProperty("_BumpScale"))result.SetFloat("_NormalScale",source.GetFloat("_BumpScale"));
        }
        result.SetFloat("_Metallic",source.HasProperty("_Metallic")?source.GetFloat("_Metallic"):0f);
        result.SetFloat("_Smoothness",source.HasProperty("_Glossiness")?source.GetFloat("_Glossiness"):.25f);
        if(source.HasProperty("_EmissionColor") && source.IsKeywordEnabled("_EMISSION"))
            result.SetColor("_EmissiveColor",source.GetColor("_EmissionColor")*1024f);
        if(shader=="CinematicDirector/Map Foliage" || source.IsKeywordEnabled("_ALPHATEST_ON"))
        {
            result.SetFloat("_DoubleSidedEnable",1);
            result.SetFloat("_AlphaCutoffEnable",1);
            result.SetFloat("_AlphaCutoff",source.HasProperty("_Cutoff")?source.GetFloat("_Cutoff"):.5f);
        }
        HDMaterial.ValidateMaterial(result);
        Note("材质："+shader+" → HDRP/Lit");
        converted.Add(source,result);
        return result;
    }

    void Note(string text) { if(!notes.Contains(text)) notes.Add(text); }

    sealed class Terrain
    {
        readonly Material source,bake;
        readonly RenderTexture map;
        readonly Mesh original;
        readonly Transform transform;
        public Terrain(Material source,Material material,MeshFilter filter,Shader shader)
        {
            this.source=source; transform=filter.transform;
            original=filter.sharedMesh;
            var display=UnityEngine.Object.Instantiate(original);
            var vertices=display.vertices;
            var coords=new Vector2[vertices.Length];
            float meters=source.GetFloat("_MapMeters");
            for(int i=0;i<coords.Length;++i) coords[i]=new Vector2(vertices[i].x/meters+.5f,vertices[i].z/meters+.5f);
            display.uv=coords;
            filter.sharedMesh=display;
            bake=new Material(shader);
            bake.CopyPropertiesFromMaterial(source);
            map=new RenderTexture(1024,1024,0,RenderTextureFormat.ARGB32,RenderTextureReadWrite.sRGB);
            map.wrapMode=TextureWrapMode.Clamp;
            map.Create();
            material.SetTexture("_BaseColorMap",map);
            material.SetFloat("_Smoothness",.17f);
            HDMaterial.ValidateMaterial(material);
        }
        public void Bake()
        {
            bake.SetFloat("_SurfaceTime",source.GetFloat("_SurfaceTime"));
            var previous=RenderTexture.active;
            bool srgb=GL.sRGBWrite;
            try
            {
                RenderTexture.active=map; GL.sRGBWrite=true;
                GL.Clear(false,true,Color.black);
                if(!bake.SetPass(0))throw new InvalidOperationException("无法从工程材质采样地貌底色。");
                Graphics.DrawMeshNow(original,transform.localToWorldMatrix);
            }
            finally { RenderTexture.active=previous; GL.sRGBWrite=srgb; }
        }
    }

    sealed class Energy
    {
        readonly Mesh source,display;
        readonly Transform transform;
        readonly Renderer renderer;
        readonly Material material;
        public Energy(MeshFilter filter,Material material)
        {
            this.material=material; transform=filter.transform;
            renderer=filter.GetComponent<Renderer>();
            source=filter.sharedMesh;
            display=new Mesh{name="电影能量带",indexFormat=IndexFormat.UInt32};
            filter.sharedMesh=display;
        }
        public int Update(Camera camera)
        {
            display.Clear();
            if(!renderer.enabled || source.vertexCount==0) return 0;
            var points=source.vertices;
            var axes=source.tangents;
            var colors=source.colors;
            Color sum=Color.clear;
            for(int i=0;i<points.Length;++i)
            {
                var axis=transform.TransformDirection((Vector3)axes[i]);
                var eye=camera.transform.position-transform.TransformPoint(points[i]);
                var side=Vector3.Cross(axis,eye).normalized;
                points[i]+=transform.InverseTransformVector(side*axes[i].w);
                sum+=colors[i]*colors[i].a;
            }
            int[] triangles=source.triangles;
            display.vertices=points; display.triangles=triangles;
            display.RecalculateNormals(); display.RecalculateBounds();
            material.SetColor("_EmissiveColor",sum*(1500f/points.Length));
            return triangles.Length/3;
        }
    }
}
