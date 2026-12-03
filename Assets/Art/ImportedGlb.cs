using System;
using System.Collections.Generic;
using System.IO;
using System.Runtime.InteropServices;
using UnityEngine;
using UnityEngine.Rendering;

/* 原始 GLB 在解析期间固定在托管堆上。网格保持 CPU 可读，实时材质与电影路径追踪
   都引用同一份网格和贴图。一个模型可以实例化到几个道具节点。 */
internal sealed class ImportedGlb : IDisposable
{
    const string Dll="DirectorGlb";
    [StructLayout(LayoutKind.Sequential)] struct MaterialData
    {
        public Color color;public Vector3 emission;public float metal,rough,normalScale,occlusion,cutoff;
        public int twoSided,baseMap,normalMap,mrMap,aoMap,emissionMap,alphaBlend,unlit;
    }
    [Serializable] sealed class VrmMaterial {public string shader;public int renderQueue;}
    [Serializable] sealed class VrmData {public VrmMaterial[] materialProperties;}
    [DllImport(Dll)] static extern IntPtr GlbVrm(IntPtr model);
    [DllImport(Dll)] static extern int GlbColors(IntPtr model,int part,[Out] float[] color,int length);
    [DllImport(Dll)] static extern IntPtr GlbOpen(IntPtr bytes,int length,out IntPtr model);
    [DllImport(Dll)] static extern void GlbClose(IntPtr model);
    [DllImport(Dll)] static extern int GlbPartCount(IntPtr model);
    [DllImport(Dll)] static extern int GlbMaterialCount(IntPtr model);
    [DllImport(Dll)] static extern IntPtr GlbMaterialName(IntPtr model,int sourceIndex);
    [DllImport(Dll)] static extern int GlbSocketCount(IntPtr model);
    [DllImport(Dll)] static extern IntPtr GlbSocket(IntPtr model,int index,[Out] float[] matrix);
    [DllImport(Dll)] static extern int GlbPart(IntPtr model,int part,[Out] float[] matrix,out int vertices,out int indices,out int material,out IntPtr name);
    [DllImport(Dll)] static extern int GlbFloats(IntPtr model,int part,int field,[Out] float[] output,int length);
    [DllImport(Dll)] static extern int GlbIndices(IntPtr model,int part,[Out] int[] output,int count);
    [DllImport(Dll)] static extern void GlbMaterial(IntPtr model,int index,out MaterialData data);
    [DllImport(Dll)] static extern void GlbAnisotropy(IntPtr model,int index,out float strength,out float radians,out int map);
    [DllImport(Dll)] static extern IntPtr GlbTexture(IntPtr model,int index,out int length,out int wrapU,out int wrapV);

    struct Piece {public Mesh mesh;public Material material;}
    readonly List<Piece> pieces=new List<Piece>();
    readonly List<UnityEngine.Object> owned=new List<UnityEngine.Object>();
    readonly Dictionary<int,Texture2D> textures=new Dictionary<int,Texture2D>();
    public int users;
    public PropSocket[] sockets;

    public static ImportedGlb Read(byte[] bytes)
    {
        var model=new ImportedGlb();var pin=GCHandle.Alloc(bytes,GCHandleType.Pinned);IntPtr data=IntPtr.Zero;
        try
        {
            IntPtr err=GlbOpen(pin.AddrOfPinnedObject(),bytes.Length,out data);
            if(err!=IntPtr.Zero)throw new InvalidDataException(Marshal.PtrToStringUTF8(err));
            model.ReadSockets(data);
            model.Prepare(data,false);
            return model;
        }
        catch {model.Dispose();throw;}
        finally {if(data!=IntPtr.Zero)GlbClose(data);pin.Free();}
    }
    internal static ImportedGlb CastResources(IntPtr data)
    {
        var result=new ImportedGlb();
        try {result.Prepare(data,true);return result;}
        catch {result.Dispose();throw;}
    }
    internal int PartCount => pieces.Count;
    internal Mesh MeshAt(int index) => pieces[index].mesh;
    internal Material MaterialAt(int index) => pieces[index].material;

    void Prepare(IntPtr data,bool localGeometry)
    {
        var shader=Resources.Load<Shader>("Sets/ImportedPbr");if(shader==null)throw new IOException("找不到 GLB 材质着色器。");
        IntPtr vrmData=GlbVrm(data);
        var vrm=vrmData==IntPtr.Zero?null:JsonUtility.FromJson<VrmData>(Marshal.PtrToStringUTF8(vrmData));
        int count=GlbMaterialCount(data);var materials=new Material[count+1];
        for(int i=0;i<count;i++) {
            GlbMaterial(data,i,out var m);var special=vrm?.materialProperties!=null&&i<vrm.materialProperties.Length?vrm.materialProperties[i]:null;
            materials[i]=MaterialFor(data,shader,m,i,special);
        }
        var fallback=new Material(shader){name="-1 · 默认材质"};owned.Add(fallback);materials[count]=fallback;
        for(int i=0;i<GlbPartCount(data);i++)AddPiece(data,i,materials,localGeometry);
    }
    void ReadSockets(IntPtr data)
    {
        var ids=new HashSet<string>();sockets=new PropSocket[GlbSocketCount(data)];
        var matrix=new float[16];
        for(int i=0;i<sockets.Length;i++){
            string id=Marshal.PtrToStringUTF8(GlbSocket(data,i,matrix));
            if(!ids.Add(id))throw new InvalidDataException("GLB 中的接点重名："+id);
            var point=new Vector3(-matrix[12],matrix[13],matrix[14]);
            var forward=new Vector3(-matrix[8],matrix[9],matrix[10]).normalized;
            sockets[i]=new PropSocket(id,id,point,forward,id.StartsWith("Join_",StringComparison.Ordinal));
        }
    }
    Material MaterialFor(IntPtr data,Shader shader,MaterialData d,int sourceIndex,VrmMaterial vrm)
    {
        IntPtr name=GlbMaterialName(data,sourceIndex);string original=name==IntPtr.Zero?null:Marshal.PtrToStringUTF8(name);
        if(d.unlit!=0)shader=Resources.Load<Shader>("Sets/ImportedFlat");
        else if(d.alphaBlend!=0)shader=Resources.Load<Shader>("Sets/ImportedBlend");
        if(!shader)throw new IOException("缺少 GLB 材质着色器。");
        var m=new Material(shader){name=sourceIndex+" · "+(string.IsNullOrWhiteSpace(original)?"未命名材质":original)};owned.Add(m);
        m.SetColor("_Color",d.color.gamma);m.SetColor("_Glow",new Color(d.emission.x,d.emission.y,d.emission.z).gamma);
        m.SetFloat("_Roughness",d.rough);m.SetFloat("_Metal",d.metal);m.SetFloat("_NormalStrength",d.normalMap<0?0:d.normalScale);
        m.SetFloat("_OcclusionStrength",d.occlusion);m.SetFloat("_Cull",d.twoSided!=0?0:2);m.SetFloat("_Cutoff",d.cutoff);
        m.SetFloat("_GltfBlend",d.alphaBlend);m.SetFloat("_GltfUnlit",d.unlit);
        bool mtoon=vrm!=null&&vrm.shader=="VRM/MToon";m.SetFloat("_IgnoreMeshColor",mtoon?1:0);
        if(d.alphaBlend!=0){
            m.renderQueue=mtoon&&vrm.renderQueue>=2501?vrm.renderQueue:3000;
            if(d.unlit!=0){m.SetInt("_SrcBlend",5);m.SetInt("_DstBlend",10);m.SetInt("_DepthWrite",0);}
        }else if(d.cutoff>=0)m.renderQueue=2450;
        void Map(string property,int id,bool linear){if(id>=0)m.SetTexture(property,TextureFor(data,id,linear));}
        Map("_MainTex",d.baseMap,false);Map("_NormalMap",d.normalMap,true);Map("_GltfORM",d.mrMap,true);
        Map("_GltfAO",d.aoMap,true);Map("_GltfEmission",d.emissionMap,false);
        if(m.HasProperty("_AnisoStrength")){
            GlbAnisotropy(data,sourceIndex,out float strength,out float radians,out int map);
            m.SetFloat("_AnisoStrength",strength);m.SetFloat("_AnisoRotation",radians);
            m.SetFloat("_AnisoHasMap",map>=0?1:0);Map("_AnisoMap",map,true);
        }
        return m;
    }
    static TextureWrapMode Wrap(int gl) => gl==33071?TextureWrapMode.Clamp:gl==33648?TextureWrapMode.Mirror:TextureWrapMode.Repeat;
    Texture2D TextureFor(IntPtr data,int id,bool linear)
    {
        int key=id*2+(linear?1:0);if(textures.TryGetValue(key,out var tex))return tex;
        IntPtr src=GlbTexture(data,id,out int length,out int u,out int v);var image=new byte[length];Marshal.Copy(src,image,0,length);
        tex=new Texture2D(2,2,TextureFormat.RGBA32,true,linear){name="glTF 贴图 "+id};owned.Add(tex);
        if(!tex.LoadImage(image,false))throw new InvalidDataException("GLB 中的图像无法解码。");
        tex.wrapModeU=Wrap(u);tex.wrapModeV=Wrap(v);tex.filterMode=FilterMode.Trilinear; tex.anisoLevel=4;
        textures.Add(key,tex);return tex;
    }
    static float[] Attribute(IntPtr data,int part,int type,int length)
    {
        var values=new float[length];int result=GlbFloats(data,part,type,values,length);
        if(result<0)throw new InvalidDataException("GLB 顶点属性长度与网格不一致。");
        return result==0?null:values;
    }
    static Vector3 Triple(float[] a,int i) => new Vector3(a[i*3],a[i*3+1],a[i*3+2]);
    void AddPiece(IntPtr data,int index,Material[] materials,bool localGeometry)
    {
        var matrix=new float[16];GlbPart(data,index,matrix,out int n,out int ic,out int material,out IntPtr name);
        Matrix4x4 transform=Matrix4x4.identity;if(!localGeometry)for(int k=0;k<16;k++)transform[k]=matrix[k];
        transform=Matrix4x4.Scale(new Vector3(-1,1,1))*transform;var normalMatrix=transform.inverse.transpose;
        var mesh=new Mesh{name=name==IntPtr.Zero?"网格 "+(index+1):Marshal.PtrToStringUTF8(name),indexFormat=n>65535?IndexFormat.UInt32:IndexFormat.UInt16};owned.Add(mesh);
        var p=Attribute(data,index,0,n*3);var norms=Attribute(data,index,1,n*3);var tex=Attribute(data,index,2,n*2);var t=Attribute(data,index,3,n*4);
        var verts=new Vector3[n];var normals=norms==null?null:new Vector3[n];var uv=tex==null?null:new Vector2[n];
        var tangents=t==null?null:new Vector4[n];float sign=transform.determinant<0?-1:1;
        for(int i=0;i<n;i++)
        {
            verts[i]=transform.MultiplyPoint3x4(Triple(p,i));
            if(normals!=null)normals[i]=normalMatrix.MultiplyVector(Triple(norms,i)).normalized;
            if(uv!=null)uv[i]=new Vector2(tex[2*i],1-tex[2*i+1]);
            if(tangents!=null){var tangent=transform.MultiplyVector(new Vector3(t[4*i],t[4*i+1],t[4*i+2])).normalized;tangents[i]=new Vector4(tangent.x,tangent.y,tangent.z,-sign*t[4*i+3]);}
        }
        int[] indices=new int[ic];if(GlbIndices(data,index,indices,ic)==0)throw new InvalidDataException("GLB 三角形索引无法读取。");
        if(sign<0)for(int i=0;i<ic;i+=3){int next=indices[i+1];indices[i+1]=indices[i+2];indices[i+2]=next;}
        mesh.vertices=verts;
        var drawMaterial=materials[material<0?materials.Length-1:material];
        if(!drawMaterial.HasProperty("_IgnoreMeshColor")||drawMaterial.GetFloat("_IgnoreMeshColor")==0){
            var raw=new float[checked(n*4)];int size=GlbColors(data,index,raw,raw.Length);
            if(size<0)throw new InvalidDataException("glTF 顶点颜色的数量或类型无效。");
            if(size>0){var vertexColors=new Color[n];for(int i=0;i<n;i++){int c=i*size;vertexColors[i]=new Color(raw[c],raw[c+1],raw[c+2],size==4?raw[c+3]:1);}mesh.colors=vertexColors;}
        }
        if(uv!=null)mesh.uv=uv;mesh.triangles=indices;
        if(normals!=null)mesh.normals=normals;else mesh.RecalculateNormals();
        if(tangents!=null)mesh.tangents=tangents;else if(uv!=null)mesh.RecalculateTangents();mesh.RecalculateBounds();
        pieces.Add(new Piece{mesh=mesh,material=materials[material<0?materials.Length-1:material]});
    }
    public void Place(Transform root)
    {
        foreach(var piece in pieces){var child=new GameObject(piece.mesh.name);child.transform.SetParent(root,false);child.AddComponent<MeshFilter>().sharedMesh=piece.mesh;child.AddComponent<MeshRenderer>().sharedMaterial=piece.material;}
    }
    public void Dispose(){foreach(var asset in owned)if(asset){if(Application.isPlaying)UnityEngine.Object.Destroy(asset);else UnityEngine.Object.DestroyImmediate(asset);}owned.Clear();textures.Clear();pieces.Clear();}
}
