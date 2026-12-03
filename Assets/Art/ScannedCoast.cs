using System.Collections.Generic;
using UnityEngine;

public sealed partial class SetDesigner
{
    public Texture2D EnvironmentMap {get; private set;}
    public float EnvironmentYawDegrees {get; private set;}
    public float EnvironmentExposure {get; private set;}
    internal Texture WaveSlopes => ocean.GetTexture("_WaveSlopes");
    Texture2D sandHeight;
    bool baseSurfaceMapsReady;
    Material cliffSkin,reefSkin,rockSkin;
    GameObject cliffModel,reefModel,stoneModel,grassModel;
    Material grassScan,tableSkin,stoolSkin,lampSkin;
    GameObject tableModel,stoolModel,lampModel;

    Material ScannedSurface(string alias,string label)
    {
        var mat=Own(surface,label);
        Texture2D T(string suffix)=>Resources.Load<Texture2D>("Sets/Scans/"+alias+suffix);
        mat.SetTexture("_MainTex",T("Color"));mat.SetTexture("_NormalMap",T("Normal"));
        mat.SetTexture("_RoughMap",T("Rough"));mat.SetTexture("_OcclusionMap",T("AO"));
        mat.SetFloat("_Cull",0);mat.SetFloat("_MapStrength",1);mat.SetFloat("_NormalStrength",.79f);
        return mat;
    }

    void PrepareSurfaceMaps()
    {
        void Bind(Material m,string name)
        {
            m.SetTexture("_MainTex",Resources.Load<Texture2D>("Sets/Surfaces/"+name+"Color"));
            m.SetTexture("_NormalMap",Resources.Load<Texture2D>("Sets/Surfaces/"+name+"Normal"));
            m.SetTexture("_RoughMap",Resources.Load<Texture2D>("Sets/Surfaces/"+name+"Rough"));
            m.SetFloat("_MapStrength",1);m.SetFloat("_NormalStrength",.56f);
        }
        Bind(timber,"Timber");Bind(ground,"ShoreGravel");baseSurfaceMapsReady=true;
    }

    void PrepareStones()
    {
        if(stoneModel)return;
        rockSkin=ScannedSurface("Stones","海岸卵石扫描");stoneModel=Resources.Load<GameObject>("Sets/Scans/Stones");
    }

    void PrepareLantern()
    {
        if(lampModel)return;
        lampSkin=ScannedSurface("HarborLamp","木灯与铜铰链");lampModel=Resources.Load<GameObject>("Sets/Scans/HarborLamp");
    }

    void PrepareGrass()
    {
        if(grassModel)return;
        grassModel=Resources.Load<GameObject>("Sets/Scans/Grass");
        grassScan=Own(Resources.Load<Shader>("Sets/Foliage"),"扫描岸草");
        grassScan.SetTexture("_MainTex",Resources.Load<Texture2D>("Sets/Scans/GrassColor"));
    }

    void PrepareScans()
    {
        PrepareStones();PrepareLantern();
        cliffSkin=ScannedSurface("Cliff","潮蚀岩壁扫描");reefSkin=ScannedSurface("Reef","礁坪扫描");
        cliffModel=Resources.Load<GameObject>("Sets/Scans/Cliff");reefModel=Resources.Load<GameObject>("Sets/Scans/Reef");
        tableModel=Resources.Load<GameObject>("Sets/Scans/TeaTable");stoolModel=Resources.Load<GameObject>("Sets/Scans/Stool");
        tableSkin=ScannedSurface("TeaTable","旧木茶几");stoolSkin=ScannedSurface("Stool","木凳");
        PrepareGrass();
        ocean.SetTexture("_WaveSlopes",Resources.Load<Texture2D>("Sets/WaveSlopes"));
        sandHeight=Resources.Load<Texture2D>("Sets/Scans/TideSandHeight");
        ground.SetTexture("_MainTex",Resources.Load<Texture2D>("Sets/Scans/TideSandColor"));
        ground.SetTexture("_ShoreColor",Resources.Load<Texture2D>("Sets/Surfaces/ShoreGravelColor"));
        ground.SetTexture("_NormalMap",Resources.Load<Texture2D>("Sets/Scans/TideSandNormal"));
        ground.SetTexture("_RoughMap",Resources.Load<Texture2D>("Sets/Scans/TideSandRough"));
        ground.SetTexture("_HeightMap",sandHeight);
        ground.SetTexture("_ShoreNormal",Resources.Load<Texture2D>("Sets/Surfaces/ShoreGravelNormal"));ground.SetTexture("_ShoreRough",Resources.Load<Texture2D>("Sets/Surfaces/ShoreGravelRough"));
        ground.SetFloat("_TideBlend",1);
    }

    void SetPhotographicSky(StageSettings s,float night)
    {
        bool isStudio=s.set=="Studio";
        string map=s.weather=="Rain"?"RainCloud":s.weather=="Dusk"?"DuskCloud":"CoastalClouds";
        bool custom=!string.IsNullOrEmpty(s.environment);
        if(custom)EnvironmentMap=LoadEnvironment(s.environment);
        else if(isStudio)EnvironmentMap=null;
        else if(!EnvironmentMap || EnvironmentMap.name!=map) EnvironmentMap=Resources.Load<Texture2D>("Sets/Scans/"+map);
        EnvironmentYawDegrees=custom?s.environmentYaw:s.weather=="Dusk"?-17:s.weather=="Rain"?0:7;
        float sourceGain=s.weather=="Dusk"?.52f:s.weather=="Rain"?.63f:.53f;
        EnvironmentExposure=custom?Mathf.Pow(2,s.environmentEV):sourceGain*Mathf.Max(0,s.intensity)*Mathf.Lerp(1,.055f,night);
        sky.SetFloat("_Photo",EnvironmentMap?1:0);sky.SetFloat("_SkyYaw",EnvironmentYawDegrees);
        sky.SetFloat("_SkyExposure",EnvironmentExposure);sky.SetTexture("_Panorama",EnvironmentMap);
    }

    void ScanInstance(Transform parent,GameObject asset,Material mat,int variant,Vector3 basePoint,float width,float upScale,float yaw)
    {
        if(!asset)return;
        MeshFilter[] shapes=asset.GetComponentsInChildren<MeshFilter>(true);if(shapes.Length==0)return;
        MeshFilter src=shapes[Mathf.Abs(variant)%shapes.Length];
        var mount=Child(parent,src.sharedMesh.name);var part=Child(mount,mat.name);
        part.localRotation=src.transform.rotation;part.localScale=src.transform.lossyScale;
        part.gameObject.AddComponent<MeshFilter>().sharedMesh=src.sharedMesh;
        var r=part.gameObject.AddComponent<MeshRenderer>();r.sharedMaterial=mat;
        // 保留 FBX 轴系和采样 UV。把底面中心归零，再按现场宽度放置。
        Bounds b=src.sharedMesh.bounds;
        Matrix4x4 model=Matrix4x4.TRS(Vector3.zero,part.localRotation,part.localScale);
        Bounds oriented=new Bounds(model.MultiplyPoint3x4(b.center),Vector3.zero);
        for(int i=0;i<8;i++)oriented.Encapsulate(model.MultiplyPoint3x4(b.center+Vector3.Scale(b.extents,V((i&1)==0?-1:1,(i&2)==0?-1:1,(i&4)==0?-1:1))));
        part.localPosition=-oriented.center+Vector3.up*oriented.extents.y;
        float scale=width/Mathf.Max(.001f,Mathf.Max(oriented.size.x,oriented.size.z));
        mount.localScale=V(scale,scale*upScale,scale);mount.localRotation=Quaternion.Euler(0,yaw,0);mount.localPosition=basePoint;
    }

    void LanternAssembly(Transform parent,Vector3 at,float desiredHeight,float yaw)
    {
        Transform mount=Child(parent,"木提灯");
        var model=Instantiate(lampModel,mount,false);
        Bounds bounds=new Bounds();bool first=true;
        foreach(var renderer in model.GetComponentsInChildren<MeshRenderer>())
        {
            Material[] slots=renderer.sharedMaterials;
            for(int i=0;i<slots.Length;i++)slots[i]=slots[i] && slots[i].name.ToLowerInvariant().Contains("glass")?glass:lampSkin;
            renderer.sharedMaterials=slots;
            if(first){bounds=renderer.bounds;first=false;}else bounds.Encapsulate(renderer.bounds);
        }
        Vector3 mid=mount.InverseTransformPoint(bounds.center);
        model.transform.localPosition-=mid-Vector3.up*(bounds.extents.y/Mathf.Max(.0001f,mount.lossyScale.y));
        mount.localScale=Vector3.one*(desiredHeight/Mathf.Max(.01f,bounds.size.y));
        mount.localRotation=Quaternion.Euler(0,yaw,0);mount.localPosition=at;
    }

    void PlaceCoastalScans(System.Random r,float shorelinePhase)
    {
        var headlands=Child(stageRoot,"潮蚀海岬 · 实景扫描");
        ScanInstance(headlands,cliffModel,cliffSkin,0,V(-18.8f,-1.17f,23),30,1.04f,230);
        ScanInstance(headlands,cliffModel,cliffSkin,0,V(20.6f,-1.18f,29),29,1.11f,133);
        ScanInstance(headlands,cliffModel,cliffSkin,0,V(-36f,-1.50f,70),47,.87f,205);
        ScanInstance(headlands,cliffModel,cliffSkin,0,V(15.4f,-1.05f,62),21,.92f,158);
        ScanInstance(headlands,reefModel,reefSkin,0,V(-9.9f,-.80f,7.1f),13,1.9f,19);
        ScanInstance(headlands,reefModel,reefSkin,0,V(11.4f,-.91f,10.2f),15,1.8f,-22);
        ScanInstance(headlands,reefModel,reefSkin,0,V(-13.7f,-.91f,19.7f),20,1.5f,-25);
        Shader.SetGlobalFloat("_DirectorCoastPhase",shorelinePhase);
        var grasses=Child(stageRoot,"沿干岸生长的草丛");
        for(int i=0;i<37;i++)
        {
            float x=(i%2==0?-1:1)*Range(r,3.0f,13),z=Range(r,-3.6f,2.8f);
            if(currentSet=="Cabin" && Mathf.Abs(x)<4.6f && z<4.15f)continue;
            ScanInstance(grasses,grassModel,grassScan,i,V(x,-.025f,z),Range(r,.27f,.72f),.96f,Range(r,0,360));
        }
        var stones=Child(stageRoot,"逐块布置的潮间带石群");
        for(int i=0;i<37;i++)
        {
            float x=Range(r,-17,17);float edge=ShoreEdge(x,shorelinePhase);
            float z=edge+Range(r,-.87f,2.7f);float width=Range(r,.31f,1.8f);
            ScanInstance(stones,stoneModel,rockSkin,i,V(x,-.66f,z),width,Range(r,.85f,1.17f),Range(r,0,360));
        }
        for(int i=0;i<16;i++)
        {
            float x=(i%2==0?-1:1)*Range(r,3.45f,8);
            float z=Range(r,-4.6f,2.4f);if(currentSet=="Cabin" && Mathf.Abs(x)<4.6f)continue;
            ScanInstance(stones,stoneModel,rockSkin,i+3,V(x,-.035f,z),Range(r,.13f,.66f),1,Range(r,0,360));
        }
    }
}
