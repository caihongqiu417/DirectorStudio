using System;
using System.Collections.Generic;
using System.IO;
using System.Runtime.InteropServices;
using Unity.Collections;
using UnityEngine;
using Object=UnityEngine.Object;

/* 运行时读取演员 GLB。源字节与道具共用 Models 目录；演员实例拥有绑定姿态和可变形网格。 */
public static class ImportedCastGlb
{
    const string Dll="DirectorGlb";
    [DllImport(Dll)] static extern IntPtr GlbCastOpen(IntPtr bytes,int length,out IntPtr model);
    [DllImport(Dll)] static extern void GlbClose(IntPtr model);
    [DllImport(Dll)] static extern int CastNodeCount(IntPtr model);
    [DllImport(Dll)] static extern IntPtr CastNode(IntPtr model,int i,out int parent,[Out] float[] matrix,[Out] float[] trs);
    [DllImport(Dll)] static extern int CastPartNode(IntPtr model,int i);
    [DllImport(Dll)] static extern int CastJointCount(IntPtr model,int i);
    [DllImport(Dll)] static extern int CastSkin(IntPtr model,int i,[Out] int[] joints,[Out] float[] inverseBind,out int skeleton);
    [DllImport(Dll)] static extern int CastWeights(IntPtr model,int i,int set,int which,[Out] float[] values,int length);
    [DllImport(Dll)] static extern int CastMorphCount(IntPtr model,int i);
    [DllImport(Dll)] static extern IntPtr CastMorph(IntPtr model,int i,int target,out float weight);
    [DllImport(Dll)] static extern int CastMorphDelta(IntPtr model,int i,int j,int field,[Out] float[] values,int length);
    [DllImport(Dll)] static extern int CastAnimationCount(IntPtr model);
    [DllImport(Dll)] static extern IntPtr CastAnimation(IntPtr model,int i,out int count);
    [DllImport(Dll)] static extern int CastChannel(IntPtr model,int a,int c,out int node,out int path,out int interpolation,out int keys,out int values);
    [DllImport(Dll)] static extern int CastChannelData(IntPtr model,int a,int c,[Out] float[] keys,int count,[Out] float[] values,int length);

    public static bool Has(string reference)
    {
        if(reference==null || reference.Length!=72 || !reference.StartsWith("castglb:",StringComparison.Ordinal))return false;
        for(int i=8;i<reference.Length;i++){char c=reference[i];if(!(c>='0'&&c<='9') && !(c>='a'&&c<='f'))return false;}
        return true;
    }
    public static string Import(string path) => PropGlb.Import(path,true);
    public static ImportedCastInstance Instantiate(string asset,Transform parent) => Read(PropGlb.ActorBytes(asset),parent);
    internal static void Validate(byte[] bytes){var instance=Read(bytes,null);instance.Root.SetActive(false);Free(instance.Root);}
    internal static void Free(Object asset){if(!asset)return;if(Application.isPlaying)Object.Destroy(asset);else Object.DestroyImmediate(asset);}
    static string Name(IntPtr raw,string fallback) {string value=raw==IntPtr.Zero?null:Marshal.PtrToStringUTF8(raw);return string.IsNullOrEmpty(value)?fallback:value;}
    internal static Matrix4x4 Matrix(float[] source,int offset)
    {
        // glTF 右手坐标换到 Unity；逆绑定和节点矩阵都要在两端转换基底。
        Matrix4x4 result=new Matrix4x4();
        for(int column=0;column<4;column++)for(int row=0;row<4;row++)
            result[row,column]=source[offset+column*4+row]*((column==0)^(row==0)?-1:1);
        return result;
    }

    static ImportedCastInstance Read(byte[] bytes,Transform parent)
    {
        var pin=GCHandle.Alloc(bytes,GCHandleType.Pinned);IntPtr data=IntPtr.Zero;GameObject root=null;
        try
        {
            IntPtr error=GlbCastOpen(pin.AddrOfPinnedObject(),bytes.Length,out data);
            if(error!=IntPtr.Zero)throw new InvalidDataException(Marshal.PtrToStringUTF8(error));
            root=new GameObject("GLB 演员");root.transform.SetParent(parent,false);
            var cast=root.AddComponent<ImportedCastInstance>();cast.resources=ImportedGlb.CastResources(data);
            ReadNodes(cast,data);
            var bones=new List<Transform>();var shapes=new List<string>();
            for(int i=0;i<cast.resources.PartCount;i++)AddPart(cast,data,i,bones,shapes);
            if(bones.Count==0 && shapes.Count==0 && CastAnimationCount(data)==0)throw new InvalidDataException("该模型没有蒙皮、形态键或源动画。请用道具入口导入静态网格。");
            cast.Finish(bones.ToArray(),shapes.ToArray(),ReadAnimations(cast,data));
            cast.lipPresets=VrmMouthPresets.Read(bytes,cast);return cast;
        }
        catch {if(root){root.SetActive(false);Free(root);}throw;}
        finally {if(data!=IntPtr.Zero)GlbClose(data);pin.Free();}
    }
    static void ReadNodes(ImportedCastInstance cast,IntPtr data)
    {
        int count=CastNodeCount(data);cast.nodes=new Transform[count];cast.partsByNode=new List<SkinnedMeshRenderer>[count];
        var parents=new int[count];var matrix=new float[16];var trs=new float[11];
        for(int i=0;i<count;i++)
        {
            string name=Name(CastNode(data,i,out parents[i],matrix,trs),"Node "+i);var t=new GameObject(name).transform;
            t.SetParent(cast.transform,false);cast.nodes[i]=t;
            if(trs[10]==0)
            {
                t.localPosition=new Vector3(-trs[0],trs[1],trs[2]);t.localRotation=new Quaternion(trs[3],-trs[4],-trs[5],trs[6]);t.localScale=new Vector3(trs[7],trs[8],trs[9]);
            }
            else
            {
                var m=Matrix(matrix,0);Vector3 x=m.GetColumn(0),y=m.GetColumn(1),z=m.GetColumn(2);
                t.localPosition=m.GetColumn(3);t.localScale=new Vector3(x.magnitude*(m.determinant<0?-1:1),y.magnitude,z.magnitude);
                t.localRotation=z.sqrMagnitude>0&&y.sqrMagnitude>0?Quaternion.LookRotation(z,y):Quaternion.identity;
            }
        }
        for(int i=0;i<count;i++)if(parents[i]>=0)cast.nodes[i].SetParent(cast.nodes[parents[i]],false);
    }
    static void AddPart(ImportedCastInstance cast,IntPtr data,int i,List<Transform> bones,List<string> shapes)
    {
        int node=CastPartNode(data,i),joints=CastJointCount(data,i),targets=CastMorphCount(data,i);
        var child=new GameObject("Mesh "+i);child.transform.SetParent(cast.nodes[node],false);
        var mesh=cast.resources.MeshAt(i);var material=cast.resources.MaterialAt(i);
        if(joints==0&&targets==0){child.AddComponent<MeshFilter>().sharedMesh=mesh;child.AddComponent<MeshRenderer>().sharedMaterial=material;return;}

        var renderer=child.AddComponent<SkinnedMeshRenderer>();renderer.sharedMaterial=material;renderer.updateWhenOffscreen=true;
        if(joints>0)
        {
            var ids=new int[joints];var inverse=new float[checked(joints*16)];
            if(CastSkin(data,i,ids,inverse,out int skeleton)==0)throw new InvalidDataException("逆绑定矩阵数量不等于关节数量。");
            var jointsForMesh=new Transform[joints];var bind=new Matrix4x4[joints];
            for(int k=0;k<joints;k++){var bone=cast.nodes[ids[k]];jointsForMesh[k]=bone;if(!bones.Contains(bone))bones.Add(bone);bind[k]=Matrix(inverse,k*16);}
            mesh.bindposes=bind;SetWeights(mesh,data,i,joints);renderer.bones=jointsForMesh;
            renderer.rootBone=skeleton>=0?cast.nodes[skeleton]:cast.transform;
        }
        var defaults=new float[targets];
        for(int j=0;j<targets;j++)
        {
            string name=Name(CastMorph(data,i,j,out defaults[j]),"Target "+j);
            if(mesh.GetBlendShapeIndex(name)>=0)throw new InvalidDataException("同一网格形态键重名："+name);
            var position=Delta(data,i,j,0,mesh.vertexCount)??new Vector3[mesh.vertexCount];
            mesh.AddBlendShapeFrame(name,100,position,Delta(data,i,j,1,mesh.vertexCount),Delta(data,i,j,2,mesh.vertexCount));
            if(!shapes.Contains(name))shapes.Add(name);
        }
        renderer.sharedMesh=mesh;renderer.localBounds=mesh.bounds;
        for(int j=0;j<targets;j++)renderer.SetBlendShapeWeight(j,defaults[j]*100);
        (cast.partsByNode[node]??(cast.partsByNode[node]=new List<SkinnedMeshRenderer>())).Add(renderer);
    }

    static void SetWeights(Mesh mesh,IntPtr data,int part,int jointCount)
    {
        var joints=new List<float[]>();var weights=new List<float[]>();int length=checked(mesh.vertexCount*4);
        for(int set=0;;set++)
        {
            var j=new float[length];var w=new float[length];int hasJ=CastWeights(data,part,set,0,j,length),hasW=CastWeights(data,part,set,1,w,length);
            if(hasJ==0 && hasW==0)break;
            if(hasJ!=1||hasW!=1)throw new InvalidDataException("骨骼索引与权重数组不匹配。");
            joints.Add(j);weights.Add(w);
        }
        if(joints.Count==0)throw new InvalidDataException("蒙皮网格缺少 JOINTS_0 或 WEIGHTS_0。");
        var counts=new byte[mesh.vertexCount];var influences=new List<BoneWeight1>(length);var vertex=new List<BoneWeight1>(joints.Count*4);
        for(int v=0;v<mesh.vertexCount;v++)
        {
            vertex.Clear();float sum=0;
            for(int s=0;s<joints.Count;s++)for(int k=0;k<4;k++)
            {
                int slot=v*4+k;float w=weights[s][slot];if(w<=0)continue;
                int bone=(int)joints[s][slot];if(bone<0||bone>=jointCount)throw new InvalidDataException("顶点引用了不存在的关节。");
                sum+=w;vertex.Add(new BoneWeight1{boneIndex=bone,weight=w});
            }
            if(vertex.Count==0||vertex.Count>255||float.IsNaN(sum))throw new InvalidDataException("顶点的有效权重数量超出 Unity 范围。");
            vertex.Sort((a,b)=>b.weight.CompareTo(a.weight));counts[v]=(byte)vertex.Count;
            foreach(var entry in vertex){var item=entry;item.weight/=sum;influences.Add(item);}
        }
        using(var sizes=new NativeArray<byte>(counts,Allocator.Temp))
        using(var list=new NativeArray<BoneWeight1>(influences.ToArray(),Allocator.Temp))mesh.SetBoneWeights(sizes,list);
    }
    static Vector3[] Delta(IntPtr data,int part,int target,int field,int count)
    {
        var values=new float[checked(count*3)];int res=CastMorphDelta(data,part,target,field,values,values.Length);
        if(res==0)return null;if(res!=1)throw new InvalidDataException("形态键的顶点数量不等于网格顶点数量。");
        var delta=new Vector3[count];for(int i=0;i<count;i++)delta[i]=new Vector3(-values[i*3],values[i*3+1],values[i*3+2]);return delta;
    }
    static ImportedCastInstance.Take[] ReadAnimations(ImportedCastInstance cast,IntPtr data)
    {
        var takes=new ImportedCastInstance.Take[CastAnimationCount(data)];var names=new HashSet<string>();
        for(int i=0;i<takes.Length;i++)
        {
            string name=Name(CastAnimation(data,i,out int count),"Animation "+i);if(!names.Add(name)){name+=" ["+i+"]";names.Add(name);}
            var take=new ImportedCastInstance.Take{name=name,tracks=new ImportedCastInstance.Track[count]};takes[i]=take;
            for(int c=0;c<count;c++)
            {
                if(CastChannel(data,i,c,out int node,out int path,out int interpolation,out int nk,out int nv)==0)throw new InvalidDataException("不支持该源动画通道。");
                int stride=interpolation==2?3:1;int width=nv/nk/stride;
                if(width<1 || (long)nk*stride*width!=nv || (path!=4 && width!=(path==2?4:3)))throw new InvalidDataException("动画关键帧输出维度与通道不匹配。");
                if(path==4 && (cast.partsByNode[node]==null||cast.partsByNode[node][0].sharedMesh.blendShapeCount!=width))throw new InvalidDataException("形态键动画的维度与网格不匹配。");
                var t=new ImportedCastInstance.Track{node=node,path=path,mode=interpolation,width=width,times=new float[nk],values=new float[nv]};
                if(CastChannelData(data,i,c,t.times,nk,t.values,nv)==0)throw new InvalidDataException("无法读取动作关键帧。");
                for(int k=0;k<nk;k++)if(float.IsNaN(t.times[k])||float.IsInfinity(t.times[k])||t.times[k]<0||(k>0&&t.times[k]<=t.times[k-1]))throw new InvalidDataException("动作时间须按秒递增。");
                take.duration=Mathf.Max(take.duration,t.times[nk-1]);take.tracks[c]=t;
            }
        }
        return takes;
    }
}
