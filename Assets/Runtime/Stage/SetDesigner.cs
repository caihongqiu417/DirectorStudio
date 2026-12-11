using System;
using System.Collections.Generic;
using UnityEngine;
using UnityEngine.Rendering;

/* 导演项目保存场地设定、布景道具和各自的变换。此组件在播放、拖动和载入时
   读取同一帧，只有切场或改种子才重新生成静态场地。 */
public sealed partial class SetDesigner : MonoBehaviour
{
    sealed class PropInstance
    {
        public string asset;
        public StageProp descriptor;
        public WalkSurface walk;
        public Transform root;
        public List<Mesh> meshes = new List<Mesh>();
    }
    readonly Dictionary<string,PropInstance> props = new Dictionary<string,PropInstance>();
    readonly HashSet<string> alive = new HashSet<string>();
    readonly List<string> retired = new List<string>();
    readonly List<Mesh> stageMeshes = new List<Mesh>();
    readonly List<Material> materials = new List<Material>();
    Transform stageRoot;
    StageRain rainField;
    Light sun;
    readonly StudioDDGI ddgi = new StudioDDGI();
    Material sky,ocean,rainMat,ground,timber,cutTimber,paint,brass,iron;
    Material sail,canvas,rope,glass,studio;
    string currentSet;
    int currentSeed;
    Shader surface;

    public Transform PropTransform(string id)
    {
        return !string.IsNullOrEmpty(id) && props.TryGetValue(id,out var item) ? item.root : null;
    }

    public void Evaluate(DirectorProject project,int frame)
    {
        if(project==null || project.stage==null) return;
        if(!surface) PrepareMaterials();
        StageSettings s=project.StageAt(frame);
        if(s.set!="Studio" || (project.props!=null && project.props.Count>0))
        {
            if(!baseSurfaceMapsReady) PrepareSurfaceMaps();
            if(s.set!="Studio" && s.set!="Terrain" && s.set!="Arena" && !cliffModel) PrepareScans();
        }
        if(currentSet!=s.set || currentSeed!=s.seed || !stageRoot)
        {
            ClearStage();
            currentSet=s.set; currentSeed=s.seed;
            stageRoot=Child(transform,"场地 / "+s.set); BuildStage(s.set,s.seed);
            rainField=BuildRain(stageRoot,s.set=="Cabin",s.seed);
            sun=Child(stageRoot,"日照").gameObject.AddComponent<Light>();
            sun.type=LightType.Directional; sun.shadows=LightShadows.Soft;
            sun.shadowStrength=.72f; sun.shadowBias=.035f; sun.shadowNormalBias=.12f;
        }
        var weather=s;
        if(s.weatherKeys!=null&&s.weatherKeys.Count>0){
            weather=sampledWeather;weather.set=s.set;weather.seed=s.seed;weather.weather=s.weather;
            weather.environment=s.environment;weather.environmentYaw=s.environmentYaw;weather.environmentEV=s.environmentEV;
            WeatherPerformance.Sample(s,frame-WeatherPerformance.Start(project,frame),out weather.hour,out weather.intensity,out weather.rain,out weather.wind);
        }
        EvaluateWeather(weather,frame/(float)Mathf.Max(1,project.fps),project.LookAt(frame));
        ddgi.Evaluate(transform, project, frame, sun, sky != null ? sky.GetColor("_Top") : Color.gray,
            sky != null ? sky.GetColor("_Horizon") : Color.gray, new Color(.48f, .44f, .38f));
        Shader.SetGlobalFloat("_DirectorSeaPhase",WeatherPerformance.SeaPhase(project,frame));
        Shader.SetGlobalFloat("_DirectorCoastHalfWidth",CoastHalfWidth);
        UpdateTerrain(s);
        SyncProps(project.props,frame,s);
    }

    void PrepareMaterials()
    {
        surface=Resources.Load<Shader>("Sets/SetSurface");
        Color C(string value) => ColorUtility.TryParseHtmlString("#"+value,out var c) ? c : Color.white;
        Material Basic(string name,string rgb,float rough=.8f,float metal=0)
        {
            Material m=Own(surface,name);m.SetColor("_Color",C(rgb));m.SetFloat("_Roughness",rough);m.SetFloat("_Metal",metal);return m;
        }
        ground=Basic("岸边砾土","CECDBB");
        timber=Basic("旧杉木","DCC8A6");
        cutTimber=Basic("木构边材","88664A",.74f);paint=Basic("褪色靛青","49716E",.7f);
        brass=Basic("旧黄铜","A7804C",.46f,.58f); iron=Basic("锻铁","384746",.46f,.4f);
        sail=Basic("旧棉布船帆","B3A087",.93f);sail.SetFloat("_Cull",0);sail.SetTexture("_MainTex",Resources.Load<Texture2D>("Sets/Sailcloth"));
        canvas=Basic("米白粗布","C1B79D",.91f);canvas.SetFloat("_Cull",0);canvas.SetTexture("_MainTex",Resources.Load<Texture2D>("Sets/Sailcloth"));rope=Basic("棕绳","9D8560",.97f);
        glass=Basic("灯罩","F2C586",.42f);glass.SetColor("_Glow",new Color(.9f,.47f,.14f));glass.SetFloat("_WeatherResponse",0);
        studio=Basic("摄影棚地面","66797D",.87f);
        sky=Own(Resources.Load<Shader>("Sets/Sky"),"海岸天空");
        ocean=Own(Resources.Load<Shader>("Sets/Sea"),"海面");
        rainMat=Own(Resources.Load<Shader>("Sets/Rain"),"雨丝");
        rainMat.SetFloat("_DirectorRainHalfWidth",StageRain.HalfWidth);
    }
    Material Own(Shader shader,string name)
    {
        var m=new Material(shader){ name=name }; materials.Add(m);return m;
    }

    readonly StageSettings sampledWeather=new StageSettings();
    void EvaluateWeather(StageSettings s,float seconds,FilmLook look)
    {
        bool neutral=s.set=="Studio";
        float rain=Mathf.Clamp01(s.rain);
        float overcast=Mathf.Max(rain,s.weather=="Rain"?.76f:0f);
        float hour=Mathf.Repeat(s.hour,24);
        float daylight=Mathf.Clamp01(Mathf.Sin((hour-6)*Mathf.PI/12));
        float dusk=Mathf.Max(s.weather=="Dusk"?.84f:0f,1-Mathf.SmoothStep(0,1,Mathf.InverseLerp(.02f,.48f,daylight)));
        float night=hour>=19 || hour<=6 ? Mathf.Clamp01(Mathf.Min(Mathf.Repeat(hour-18,24),Mathf.Repeat(7-hour,24))*.65f) : 0;
        Color tint=Color.Lerp(new Color(1,.92f,.79f),new Color(1,.65f,.42f),dusk);
        tint=Color.Lerp(tint,new Color(.76f,.83f,.92f),overcast);
        Color horizon=Color.Lerp(new Color(.72f,.81f,.82f),new Color(.88f,.65f,.48f),dusk);
        Color zenith=Color.Lerp(new Color(.34f,.58f,.73f),new Color(.33f,.40f,.55f),dusk);
        horizon=Color.Lerp(horizon,new Color(.54f,.64f,.68f),overcast);zenith=Color.Lerp(zenith,new Color(.36f,.44f,.51f),overcast);
        horizon=Color.Lerp(horizon,new Color(.17f,.24f,.32f),night);zenith=Color.Lerp(zenith,new Color(.045f,.085f,.15f),night);
        if(neutral){ horizon=Color.Lerp(new Color(.60f,.66f,.68f),horizon,.16f);zenith=Color.Lerp(new Color(.46f,.54f,.58f),zenith,.20f); }
        float elevation=Mathf.Lerp(18,70,daylight)*(1-.38f*dusk);
        sun.transform.rotation=Quaternion.Euler(elevation,-62+(hour-12)*7,0);
        sun.color=tint; sun.intensity=Mathf.Max(0,s.intensity)*Mathf.Lerp(1.14f,.62f,overcast)*(1-.80f*night);
        SetPhotographicSky(s,night);
        float influence=look==null?0:Mathf.Clamp01(look.atmosphere);
        if(influence>0)
        {
            EnvironmentExposure*=Mathf.Pow(2,Mathf.Clamp(look.environmentEV,-8,8)*influence);
            sky.SetFloat("_SkyExposure",EnvironmentExposure);
            horizon=Color.Lerp(horizon,look.airTint,influence);
            sun.color=Color.Lerp(tint,look.airTint,influence*.27f);
        }
        RenderSettings.sun=sun;RenderSettings.skybox=sky;
        RenderSettings.ambientMode=AmbientMode.Trilight;
        float fill=Mathf.Clamp(s.intensity,0,4)*(1-.48f*night);
        RenderSettings.ambientSkyColor=Color.Lerp(horizon,Color.white,.19f)*(.96f*fill);
        RenderSettings.ambientEquatorColor=Color.Lerp(horizon,new Color(.55f,.61f,.62f),.65f)*(.82f*fill);
        RenderSettings.ambientGroundColor=new Color(.41f,.38f,.34f)*fill;
        RenderSettings.fog=true;RenderSettings.fogMode=FogMode.Linear;RenderSettings.fogColor=horizon;
        RenderSettings.fogStartDistance=Mathf.Lerp(neutral?15:8,4,overcast);
        RenderSettings.fogEndDistance=Mathf.Lerp(neutral?48:120,52,overcast);
        if(influence>0)
        {
            // 与空气的半透距离对齐。保持摄影棚预览的线性雾连续变化，电影光追按每米消光计算。
            float halfDistance=.693147f/Mathf.Max(.0001f,look.airDensity);
            float newStart=Mathf.Lerp(RenderSettings.fogStartDistance,0,influence);
            float newEnd=Mathf.Lerp(RenderSettings.fogEndDistance,2*halfDistance,influence);
            RenderSettings.fogStartDistance=newStart;RenderSettings.fogEndDistance=Mathf.Max(newStart+.05f,newEnd);
        }
        sky.SetColor("_Top",zenith);sky.SetColor("_Horizon",horizon);sky.SetColor("_SunTint",tint);
        Shader.SetGlobalVector("_DirectorSun",-sun.transform.forward);
        Shader.SetGlobalColor("_DirectorHorizon",horizon);
        Shader.SetGlobalColor("_DirectorKey",sun.color*Mathf.Clamp(s.intensity,.12f,3f));
        ocean.SetTexture("_Panorama",EnvironmentMap);ocean.SetFloat("_SkyYaw",EnvironmentYawDegrees);ocean.SetFloat("_SkyExposure",EnvironmentExposure);
        ocean.SetFloat("_AirMix",influence);ocean.SetColor("_AirColor",horizon);
        Shader.SetGlobalFloat("_DirectorClock",seconds);
        Shader.SetGlobalFloat("_DirectorWind",Mathf.Clamp01(s.wind));
        Shader.SetGlobalFloat("_DirectorWet",rain);
        rainField.gameObject.SetActive(rain>.015f);
        if(rain>.015f)
        {
            rainField.Evaluate(seconds,Mathf.Clamp01(s.wind),rain);
            Color rainLight=Color.Lerp(new Color(.72f,.81f,.83f),new Color(.32f,.40f,.48f),night).linear;
            Shader.SetGlobalVector("_DirectorRainLight",new Vector4(rainLight.r,rainLight.g,rainLight.b,1));
        }
    }

    void SyncProps(List<StageProp> descriptors,int frame,StageSettings stage)
    {
        alive.Clear();walkingProps.Clear();
        if(descriptors!=null) foreach(StageProp prop in descriptors)
        {
            if(prop==null || string.IsNullOrEmpty(prop.id)) continue;
            alive.Add(prop.id);
            if(!props.TryGetValue(prop.id,out var item) || item.asset!=prop.asset)
            {
                if(item!=null) Release(item.root,item.meshes);
                item=new PropInstance {asset=prop.asset,root=Child(transform,prop.id)};props[prop.id]=item;
                if(PropGlb.IsReference(prop.asset))PropGlb.Place(prop.asset,item.root);
                else if(prop.asset=="ClothFlag")BuildClothFlag(item.root,item.meshes);
                else if(prop.asset=="Lantern"){PrepareLantern();LanternAssembly(item.root,Vector3.zero,.78f,0);}
                else if(prop.asset=="Grass"){PrepareGrass();ScanInstance(item.root,grassModel,grassScan,0,Vector3.zero,.8f,1,0);}
                else if(prop.asset=="Rock"){PrepareStones();ScanInstance(item.root,stoneModel,rockSkin,1,Vector3.zero,1.20f,1,0);}
                else { var g=new SetGeometry();AddProp(g,prop.asset);g.Build(item.root,item.meshes); }
                if(prop.asset=="Lantern") Lamp(item.root,new Vector3(0,.46f,0),2.8f,1.6f);
                if(item.root.childCount>0)
                {
                    Bounds bounds=new Bounds();bool first=true;
                    foreach(var f in item.root.GetComponentsInChildren<MeshFilter>())
                    {
                        Bounds b=f.sharedMesh.bounds;Matrix4x4 m=item.root.worldToLocalMatrix*f.transform.localToWorldMatrix;
                        for(int corner=0;corner<8;corner++)
                        {
                            Vector3 signs=V((corner&1)==0?-1:1,(corner&2)==0?-1:1,(corner&4)==0?-1:1);
                            Vector3 point=m.MultiplyPoint3x4(b.center+Vector3.Scale(b.extents,signs));
                            if(first){bounds=new Bounds(point,Vector3.zero);first=false;}else bounds.Encapsulate(point);
                        }
                    }
                    if(!first){var col=item.root.gameObject.AddComponent<BoxCollider>();col.center=bounds.center;col.size=bounds.size;}
                }
            }
            item.descriptor=prop;
            if(prop.walkSurface){
                if(item.walk==null)item.walk=new WalkSurface(item.root);
                item.walk.Prepare(prop);walkingProps.Add(item);
            }
            PropAnimation.Sample(prop,frame,out var pos,out var rot,out var scale);
            StageTerrainGrid.Ground(stage,prop.terrainFollow,ref pos);
            item.root.SetLocalPositionAndRotation(pos,rot);item.root.localScale=scale;
        }
        retired.Clear();foreach(string id in props.Keys) if(!alive.Contains(id)) retired.Add(id);
        foreach(string id in retired){Release(props[id].root,props[id].meshes);props.Remove(id);}
    }

    static Transform Child(Transform parent,string name)
    {
        var child=new GameObject(name).transform;child.SetParent(parent,false);return child;
    }

    // 场地里的灯和它们原本的亮度，供演出（比如对战的重击）让灯火跟着晃
    internal static readonly List<Light> StageLamps=new List<Light>();
    internal static readonly List<float> StageLampPower=new List<float>();
    static Light Lamp(Transform parent,Vector3 where,float range,float power)
    {
        var t=Child(parent,"灯芯");t.localPosition=where;var l=t.gameObject.AddComponent<Light>();
        l.type=LightType.Point;l.color=new Color(1,.64f,.34f);l.intensity=power;l.range=range;
        StageLamps.Add(l);StageLampPower.Add(power);
        return l;
    }

    static void Free(UnityEngine.Object resource)
    {
        if(Application.isPlaying) Destroy(resource);else DestroyImmediate(resource);
    }

    static void Release(Transform root,List<Mesh> meshes)
    {
        if(root){root.gameObject.SetActive(false);Free(root.gameObject);}
        foreach(var mesh in meshes) if(mesh) Free(mesh);meshes.Clear();
    }
    void ClearStage(){ReleaseTerrain();Release(stageRoot,stageMeshes);stageRoot=null;}
    void OnDestroy()
    {
        if(RenderSettings.skybox==sky) RenderSettings.skybox=null;
        if(customEnvironment!=null)Free(customEnvironment);
        ClearStage();foreach(var p in props.Values)Release(p.root,p.meshes);
        foreach(var m in materials)if(m)Free(m);
    }
}
