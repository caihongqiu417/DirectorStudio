using System;
using System.Collections.Generic;
using System.Linq;
using System.Runtime.InteropServices;
using UnityEngine;
using UnityEngine.Rendering;

/* 场次当前可见的真实三角形与材质。拓扑稳定时只更新活动演员和移动道具；
   节点与三角形共用世界米坐标。 */
internal sealed partial class TraceScene : IDisposable
{
    [StructLayout(LayoutKind.Sequential)]
    struct Triangle { public Vector4 a,b,c,na,nb,nc,meta; public Vector3 tangentAngles; }
    [StructLayout(LayoutKind.Sequential)]
    struct Node { public Vector3 lo; public int left; public Vector3 hi; public int count; }
    [StructLayout(LayoutKind.Sequential)]
    struct Surface { public Vector4 color,emission,surface,maps,uv,extra,wrap,skin,fiber; }
    [StructLayout(LayoutKind.Sequential)]
    struct VertexColors {public Color a,b,c;}
    [StructLayout(LayoutKind.Sequential)]
    struct Lamp { public Vector4 pos,color,dir,halfRight,halfUp; }
    sealed class Part
    {
        public Renderer renderer;
        public Mesh mesh, baked;
        public StageRain rain;
        public ImpactSparks sparks;
        public int sparkRevision;
        public CombatEffects combat;
        public int combatRevision;
        public ClothMeshView cloth;
        public bool hasFiber;
        public int clothRevision;
        public int rainRevision;
        public Matrix4x4 transform;
        public int start,colorStart=-1;
        public int[] corners, material;
        public Vector2[] uv;
        public readonly List<Vector3> verts=new List<Vector3>(), normals=new List<Vector3>();
    }

    readonly List<Vector4> sourceTangents=new List<Vector4>();
    readonly List<Part> parts=new List<Part>();
    readonly Dictionary<Material,int> surfaces=new Dictionary<Material,int>();
    readonly List<VertexColors> meshColors=new List<VertexColors>();
    readonly List<Surface> values=new List<Surface>();
    readonly List<Texture> colors=new List<Texture>(), normals=new List<Texture>(), roughness=new List<Texture>();
    readonly HashSet<Texture> packedNormals=new HashSet<Texture>();
    Material decodeNormal;
    ComputeBuffer geometry,tree,orderBuffer,materialBuffer,lampBuffer,colorBuffer;
    Triangle[] triangles;
    int[] order;
    Node[] nodes;
    int used;
    StageRain capturedRain;
    int capturedSparks;
    int capturedCombatTopology;
    internal int TriangleCount => triangles.Length;
    internal int NodeCount => used;
    internal int TextureCount => colors.Count+normals.Count+roughness.Count;

    readonly bool stableSceneOrder;
    internal TraceScene(bool stableOrder=false,int maxTextureSize=1024)
    {
        stableSceneOrder=stableOrder;
        textureLimit=Mathf.Clamp(maxTextureSize,256,4096);
        try { Capture(); } catch { Dispose(); throw; }
    }
    IEnumerable<T> ObjectsForFrame<T>() where T:Component
    {
        var all=UnityEngine.Object.FindObjectsByType<T>(FindObjectsSortMode.InstanceID);
        if(!stableSceneOrder)return all;
        // 续算会创建新的 Unity 实例。先按片场层级，再按几何所在地点与网格名排定光源和三角形顺序。
        string PathOf(Transform t)=>t.parent==null?t.name:PathOf(t.parent)+"/"+t.name;
        string MeshOf(T c)=>c is SkinnedMeshRenderer sk?sk.sharedMesh?.name:c.GetComponent<MeshFilter>()?.sharedMesh?.name;
        return all.OrderBy(c=>PathOf(c.transform),StringComparer.Ordinal)
            .ThenBy(c=>c.transform.position.x).ThenBy(c=>c.transform.position.y).ThenBy(c=>c.transform.position.z)
            .ThenBy(c=>MeshOf(c),StringComparer.Ordinal);
    }
    static Vector4 Pack(Vector3 v,float w) { return new Vector4(v.x,v.y,v.z,w); }
    static float F(Material m,string key,float f) { return m.HasProperty(key)?m.GetFloat(key):f; }
    static Color C(Material m,string key,Color c) { return m.HasProperty(key)?m.GetColor(key):c; }
    static Texture T(Material m,params string[] keys)
    {
        foreach(string k in keys) if(m.HasProperty(k) && m.GetTexture(k) is Texture2D t) return t;
        return null;
    }
    static int Index(List<Texture> images,Texture texture)
    {
        if(texture==null)return -1;
        int i=images.IndexOf(texture);
        if(i>=0)return i;
        images.Add(texture);return images.Count-1;
    }
    int MaterialId(Material m)
    {
        if(m==null)return 0;
        if(surfaces.TryGetValue(m,out int id))return id;
        bool water=m.shader.name.Contains("Sea") || m.shader.name.Contains("Ocean");
        Color tint=C(m,"_BaseColor",C(m,"_Color",Color.white));
        if(water)tint=C(m,"_Deep",new Color(.08f,.31f,.33f,1));
        Color glow=C(m,"_Glow",C(m,"_EmissionColor",Color.black));
        var primary=T(m,"_BaseMap","_MainTex");
        var normal=T(m,"_NormalMap","_BumpMap");
        bool glb=m.HasProperty("_GltfORM");
        var rough=glb?T(m,"_GltfORM"):T(m,"_RoughMap");
        var emissionMap=glb?T(m,"_GltfEmission"):null;
        if(normal!=null && !m.HasProperty("_NormalMap") && m.HasProperty("_BumpMap"))packedNormals.Add(normal);
        int flags=water?1:0;
        if(glb)flags|=8;
        bool eye=F(m,"_SurfaceRole",0)==2 && F(m,"_EyeLayer",0)>.5f;
        if(eye)flags|=16;
        bool alphaBlend=glb&&F(m,"_GltfBlend",0)>.5f;if(alphaBlend)flags|=32;
        Vector4 profile=ActorPortrait.Profile(m);
        if(glb&&F(m,"_GltfUnlit",0)>.5f && profile.w<=0)flags|=64;
        float cutoff=F(m,"_Cutoff",0);
        if((m.renderQueue>=2450 || m.IsKeywordEnabled("_ALPHATEST_ON") || (cutoff>0 && (m.shader.name.Contains("Grass") || m.shader.name.Contains("Cast")))) && !water && !alphaBlend) flags|=2;
        if(F(m,"_Cull",2)==0)flags|=4;
        var scale=Vector2.one; var offset=Vector2.zero;
        string map=m.HasProperty("_BaseMap")?"_BaseMap":"_MainTex";
        if(m.HasProperty(map)){scale=m.GetTextureScale(map);offset=m.GetTextureOffset(map);}
        float strength=F(m,"_MapStrength",1);
        var direction=F(m,"_AnisoHasMap",0)>.5f?T(m,"_AnisoMap"):null;
        var s=new Surface {fiber=new Vector4(F(m,"_AnisoStrength",0),F(m,"_AnisoRotation",0),Index(roughness,direction),WrapCode(direction)),color=tint.linear,emission=glow.linear,skin=profile,
            surface=new Vector4(water?.1f:F(m,"_Roughness",1-F(m,"_Glossiness",.45f)),F(m,"_Metal",F(m,"_Metallic",0)),(flags&2)!=0?Mathf.Clamp01(cutoff):0,flags),
            maps=new Vector4(Index(colors,primary),Index(normals,strength>0?normal:null),Index(roughness,strength>0?rough:null),F(m,"_NormalStrength",F(m,"_BumpScale",1))),
            uv=new Vector4(scale.x,scale.y,offset.x,offset.y),
            extra=new Vector4(Index(colors,emissionMap),F(m,"_IrisDepthMM",0),F(m,"_CorneaIOR",1.376f),F(m,"_CorneaRoughness",.16f)),
            wrap=glb?new Vector4(WrapCode(primary),WrapCode(normal),WrapCode(rough),WrapCode(emissionMap)):Vector4.zero};
        id=values.Count;values.Add(s);surfaces.Add(m,id);return id;
    }
    static int WrapCode(Texture t)
    {
        if(t==null)return 0;
        int Code(TextureWrapMode value) => value==TextureWrapMode.Clamp?1:value==TextureWrapMode.Mirror?2:0;
        return Code(t.wrapModeU)+4*Code(t.wrapModeV);
    }

    void Capture()
    {
        values.Add(new Surface{fiber=new Vector4(0,0,-1,0),color=Color.gray.linear,surface=new Vector4(.7f,0,0,0),maps=new Vector4(-1,-1,-1,0),extra=new Vector4(-1,0,0,0),uv=new Vector4(1,1,0,0)});
        int total=0;
        foreach(var renderer in ObjectsForFrame<Renderer>())
        {
            if(!renderer.enabled||!renderer.gameObject.activeInHierarchy)continue;
            var skin=renderer as SkinnedMeshRenderer;
            var filter=renderer.GetComponent<MeshFilter>();
            Mesh m=skin!=null?skin.sharedMesh:filter!=null?filter.sharedMesh:null;
            if(m==null)continue;
            var mats=renderer.sharedMaterials;
            if(mats.Length==0)continue;
            if(!m.isReadable)throw new InvalidOperationException("模型未保留光追所需的顶点："+m.name);
            var corners=new List<int>();var ids=new List<int>();
            for(int sub=0;sub<m.subMeshCount;sub++)
            {
                if(m.GetTopology(sub)!=MeshTopology.Triangles)continue;
                var indices=m.GetTriangles(sub);
                int id=MaterialId(mats[Math.Min(sub,mats.Length-1)]);
                corners.AddRange(indices);
                for(int i=0;i<indices.Length/3;i++)ids.Add(id);
            }
            if(ids.Count==0)continue;
            var p=new Part{renderer=renderer,mesh=m,start=total,corners=corners.ToArray(),material=ids.ToArray(),uv=m.uv};
            p.hasFiber=m.HasVertexAttribute(VertexAttribute.Tangent) && ids.Exists(id=>values[id].fiber.x>0);
            if(m.HasVertexAttribute(VertexAttribute.Color)&&mats.Any(mat=>mat!=null&&mat.HasProperty("_GltfBlend"))){
                var rgba=m.colors;p.colorStart=meshColors.Count;
                for(int j=0;j<corners.Count;j+=3)meshColors.Add(new VertexColors{a=rgba[corners[j]],b=rgba[corners[j+1]],c=rgba[corners[j+2]]});
            }
            p.rain=renderer.GetComponent<StageRain>();
            p.sparks=renderer.GetComponent<ImpactSparks>();
            p.combat=renderer.GetComponent<CombatEffects>();
            if(p.combat!=null)capturedCombatTopology=p.combat.Topology;
            if(p.sparks!=null)capturedSparks=p.sparks.Count;
            p.cloth=renderer.GetComponent<ClothMeshView>();
            if(p.rain!=null)capturedRain=p.rain;
            if(skin!=null)p.baked=new Mesh();
            parts.Add(p);total+=ids.Count;
        }
        triangles=new Triangle[total];
        order=new int[total];for(int i=0;i<total;i++) order[i]=i;
        nodes=new Node[Math.Max(1,2*total)];used=total>0?1:0;
        foreach(var p in parts)
        {
            RefreshPart(p);
            if(p.baked!=null && p.verts.Count>0){
                var b=new Bounds(p.verts[0],Vector3.zero);
                foreach(var v in p.verts)b.Encapsulate(v);
                Debug.Log("PT_SKIN "+p.renderer.name+" bounds="+b);
            }
        }
        if(total>0)BuildNode(0,0,total);
        colorBuffer=Buffer(meshColors.ToArray());
        motionBuffer=Buffer(Array.Empty<VertexMotion>());
        geometry=Buffer(triangles);tree=Buffer(nodes,used);orderBuffer=Buffer(order);
        decodeNormal=new Material(Resources.Load<Shader>("PathTracing/UnpackNormals"));
        PrepareTexturePages();materialBuffer=Buffer(values.ToArray());
    }
    // 三个顶点各留一个切线角。角度相对于三角形边随骨骼转动；符号保留镜像 UV 的手性。
    static float TangentAngle(Vector3 edge,Vector3 normal,Vector4 tangent,float hand)
    {
        Vector3 axis=Vector3.ProjectOnPlane(edge,normal).normalized;
        if(axis.sqrMagnitude<.5f || ((Vector3)tangent).sqrMagnitude<1e-8f)return 0;
        float angle=Mathf.Atan2(Vector3.Dot(tangent,Vector3.Cross(normal,axis)),Vector3.Dot(tangent,axis));
        return Mathf.Sign(tangent.w*hand)*(1+Mathf.PI+angle);
    }
    void RefreshPart(Part p)
    {
        Mesh m=p.mesh;
        if(p.baked!=null){((SkinnedMeshRenderer)p.renderer).BakeMesh(p.baked,true);m=p.baked;}
        var transform=p.renderer.localToWorldMatrix;
        var normalMatrix=transform.inverse.transpose;
        p.transform=transform;m.GetVertices(p.verts);m.GetNormals(p.normals);
        if(p.rain!=null)p.rainRevision=p.rain.Revision;
        if(p.sparks!=null)p.sparkRevision=p.sparks.Revision;
        if(p.combat!=null)p.combatRevision=p.combat.Revision;
        if(p.cloth!=null)p.clothRevision=p.cloth.Revision;
        for(int i=0;i<p.verts.Count;i++)p.verts[i]=transform.MultiplyPoint3x4(p.verts[i]);
        for(int i=0;i<p.normals.Count;i++)p.normals[i]=normalMatrix.MultiplyVector(p.normals[i]).normalized;
        if(p.hasFiber){
            m.GetTangents(sourceTangents);
            for(int i=0;i<sourceTangents.Count;i++){
                Vector4 t=sourceTangents[i];sourceTangents[i]=Pack(transform.MultiplyVector(t).normalized,t.w);
            }
        }
        float hand=transform.determinant<0?-1:1;
        bool hasNormals=p.normals.Count==p.verts.Count, hasUv=p.uv.Length==p.verts.Count;
        for(int i=0;i<p.material.Length;i++)
        {
            int j=i*3,a=p.corners[j],b=p.corners[j+1],c=p.corners[j+2];
            Vector3 va=p.verts[a],vb=p.verts[b],vc=p.verts[c];
            Vector3 flat=hasNormals?Vector3.up:Vector3.Cross(vb-va,vc-va).normalized;
            Vector2 ua=hasUv?p.uv[a]:Vector2.zero,ub=hasUv?p.uv[b]:Vector2.zero,uc=hasUv?p.uv[c]:Vector2.zero;
            Vector4 info=new Vector4(p.material[i],p.colorStart<0?0:p.colorStart+i+1,0,0);
            if(p.rain!=null){info.y=p.rain.Alpha(a);info.z=StageRain.HalfWidth;}
            Vector3 angles=Vector3.zero;
            if(p.hasFiber && hasNormals && sourceTangents.Count==p.verts.Count && values[p.material[i]].fiber.x>0){
                Vector3 edge=vb-va;
                angles=new Vector3(TangentAngle(edge,p.normals[a],sourceTangents[a],hand),
                    TangentAngle(edge,p.normals[b],sourceTangents[b],hand),TangentAngle(edge,p.normals[c],sourceTangents[c],hand));
            }
            triangles[p.start+i]=new Triangle{tangentAngles=angles,a=Pack(va,ua.x),b=Pack(vb,ub.x),c=Pack(vc,uc.x),
                na=Pack(hasNormals?p.normals[a]:flat,ua.y),nb=Pack(hasNormals?p.normals[b]:flat,ub.y),nc=Pack(hasNormals?p.normals[c]:flat,uc.y),meta=info};
        }
    }

    void Bounds(int start,int count,out Vector3 lo,out Vector3 hi)
    {
        lo=Vector3.one*float.MaxValue;hi=-lo;
        for(int k=start;k<start+count;k++)
        {
            var t=triangles[order[k]];
            // 雨丝的宽边朝当前摄影机展开。节点在所有相机方向都包住这条宽边。
            Vector3 triLo=Vector3.Min(t.a,Vector3.Min(t.b,t.c)),triHi=Vector3.Max(t.a,Vector3.Max(t.b,t.c));
            EndBounds(t,ref triLo,ref triHi);
            if(t.meta.z>0){var margin=Vector3.one*t.meta.z;triLo-=margin;triHi+=margin;}
            lo=Vector3.Min(lo,triLo);hi=Vector3.Max(hi,triHi);
        }
        lo-=Vector3.one*.00005f;hi+=Vector3.one*.00005f;
    }
    float Center(int index,int axis)
    {
        var t=triangles[index];return t.a[axis]+t.b[axis]+t.c[axis];
    }
    void BuildNode(int id,int start,int count)
    {
        Bounds(start,count,out var lo,out var hi);
        if(count<=6){nodes[id]=new Node{lo=lo,hi=hi,left=start,count=count};return;}
        Vector3 size=hi-lo;
        int axis=size.x>size.y?(size.x>size.z?0:2):(size.y>size.z?1:2);
        int middle=start+count/2,l=start,r=start+count-1;
        while(l<r)
        {
            int i=l,j=r;float pivot=Center(order[l+(r-l)/2],axis);
            while(i<=j)
            {
                while(Center(order[i],axis)<pivot)i++;
                while(Center(order[j],axis)>pivot)j--;
                if(i>j)break;
                int temp=order[i];order[i++]=order[j];order[j--]=temp;
            }
            if(middle<=j)r=j;else if(middle>=i)l=i;else break;
        }
        int child=used;used+=2;
        nodes[id]=new Node{lo=lo,hi=hi,left=child,count=0};
        BuildNode(child,start,middle-start);BuildNode(child+1,middle,start+count-middle);
    }
    internal bool Refit()
    {
        if(capturedRain!=UnityEngine.Object.FindFirstObjectByType<StageRain>())return false;
        var sparks=UnityEngine.Object.FindFirstObjectByType<ImpactSparks>();
        if(capturedSparks!=(sparks!=null?sparks.Count:0))return false;
        var combat=UnityEngine.Object.FindFirstObjectByType<CombatEffects>();
        if(capturedCombatTopology!=(combat!=null && combat.Count>0?combat.Topology:0))return false;
        bool changed=false;
        foreach(var p in parts)
        {
            if(p.renderer==null||!p.renderer.enabled||!p.renderer.gameObject.activeInHierarchy)return false;
            if(p.baked==null && p.renderer.GetComponent<MeshFilter>().sharedMesh!=p.mesh)return false;
            if(p.baked==null && p.transform==p.renderer.localToWorldMatrix &&
                (p.rain==null || p.rain.Revision==p.rainRevision) && (p.cloth==null || p.cloth.Revision==p.clothRevision) &&
                (p.sparks==null || p.sparks.Revision==p.sparkRevision) &&
                (p.combat==null || p.combat.Revision==p.combatRevision))continue;
            RefreshPart(p);geometry.SetData(triangles,p.start,p.start,p.material.Length);changed=true;
        }
        if(changed)UpdateBounds();
        return true;
    }
    void UpdateBounds()
    {
        for(int i=used-1;i>=0;i--)
        {
            var n=nodes[i];
            if(n.count>0)Bounds(n.left,n.count,out n.lo,out n.hi);
            else {n.lo=Vector3.Min(nodes[n.left].lo,nodes[n.left+1].lo);n.hi=Vector3.Max(nodes[n.left].hi,nodes[n.left+1].hi);}
            nodes[i]=n;
        }
        if(used>0)tree.SetData(nodes,0,0,used);
    }
    static ComputeBuffer Buffer<T>(T[] data,int n=-1) where T:struct
    {
        if(n<0)n=data.Length;
        var b=new ComputeBuffer(Math.Max(1,n),Marshal.SizeOf(typeof(T)));
        if(n>0)b.SetData(data,0,0,n);return b;
    }
    internal void Bind(ComputeShader s,int k)
    {
        s.SetBuffer(k,"_VertexColors",colorBuffer);s.SetBuffer(k,"_VertexMotion",motionBuffer);
        s.SetBuffer(k,"_Triangles",geometry);s.SetBuffer(k,"_Nodes",tree);s.SetBuffer(k,"_Order",orderBuffer);
        s.SetBuffer(k,"_Materials",materialBuffer);s.SetInt("_NodeCount",used);
        s.SetVector("_DirectorRainLight",Shader.GetGlobalVector("_DirectorRainLight"));
        BindTexturePages(s,k);
        var lamps=new List<Lamp>();
        foreach(var l in ObjectsForFrame<Light>())
        {
            if(!l.enabled || !l.gameObject.activeInHierarchy || l.intensity<=0)continue;
            bool sun=l.type==LightType.Directional;
            if(!sun&&l.type!=LightType.Point&&l.type!=LightType.Spot)continue;
            Color tint=l.color.linear;
            var studio=l.GetComponent<StudioLightSize>();
            bool rectangular=studio!=null && studio.rectangular;
            var lamp=new Lamp{
                pos=Pack(l.transform.position,rectangular?2:sun?0:1),
                color=new Vector4(tint.r,tint.g,tint.b,(studio!=null?studio.intensity:l.intensity)*(sun?3f:4f)),
                dir=Pack(-l.transform.forward,sun?.012f:(studio!=null?studio.radius:.09f))
            };
            if(rectangular){
                lamp.halfRight=Pack(l.transform.right*(studio.width*.5f),0);
                lamp.halfUp=Pack(l.transform.up*(studio.height*.5f),0);
            }
            lamps.Add(lamp);
        }
        lampBuffer?.Release();lampBuffer=Buffer(lamps.ToArray());s.SetBuffer(k,"_Lights",lampBuffer);s.SetInt("_LightCount",lamps.Count);
    }
    public void Dispose()
    {
        if(decodeNormal!=null)UnityEngine.Object.Destroy(decodeNormal);
        colorBuffer?.Release();motionBuffer?.Release();
        geometry?.Release();tree?.Release();orderBuffer?.Release();materialBuffer?.Release();lampBuffer?.Release();
        foreach(var p in parts)if(p.baked!=null)UnityEngine.Object.Destroy(p.baked);
        ReleaseTexturePages();
    }
}
