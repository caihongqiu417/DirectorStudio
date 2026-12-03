using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Security.Cryptography;
using UnityEngine;
using UnityEngine.Rendering;

/* 场上每块布只持有自己的可写 Mesh。源 GLB 和其他实例继续读取原网格。 */
public sealed class ClothMeshView : MonoBehaviour
{
    public int Revision {get;private set;}
    internal Mesh Original {get;private set;}
    MeshFilter filter;Mesh output;ClothBake current;byte[] bytes;int[] renderMap;Vector3[] draw,local;
    int applied=int.MinValue;
    internal void Attach(MeshFilter meshFilter){filter=meshFilter;Original=filter.sharedMesh;}
    internal void Restore(){
        if(filter!=null && filter.sharedMesh!=Original){filter.sharedMesh=Original;Revision++;}
        applied=int.MinValue;
    }
    internal void Show(ClothBake b,ClothTopology topology,int frame){
        if(frame<b.start){Restore();return;}
        if(current!=b){
            int wanted=checked(b.frames*b.particles*6);
            if(wanted<=0 || wanted>ClothTopology.MaxSamples*6 || b.particles!=topology.rest.Length)throw new InvalidDataException("布缓存尺寸与网格不符。");
            byte[] decoded=new byte[wanted];int at=0;
            using(var data=new MemoryStream(Convert.FromBase64String(b.packed)))
            using(var input=new DeflateStream(data,CompressionMode.Decompress)){
                while(at<wanted){int n=input.Read(decoded,at,wanted-at);if(n==0)throw new InvalidDataException("布面逐帧缓存不完整。");at+=n;}
                if(input.ReadByte()!=-1)throw new InvalidDataException("布面逐帧缓存长度不符。");
            }
            bytes=decoded;current=b;renderMap=topology.sourceMap;local=new Vector3[b.particles];draw=Original.vertices;applied=int.MinValue;
        }
        int f=Mathf.Clamp(frame-b.start,0,b.frames-1);if(applied==f && filter.sharedMesh==output)return;
        if(output==null){output=Instantiate(Original);output.name=Original.name+" · 布模拟";output.MarkDynamic();}
        int offset=f*b.particles*6;
        for(int i=0;i<local.Length;i++){Vector3 pos=b.minimum;for(int a=0;a<3;a++){int value=bytes[offset]|(bytes[offset+1]<<8);offset+=2;pos[a]+=b.range[a]*(value/65535f);}local[i]=pos;}
        for(int i=0;i<draw.Length;i++)if(renderMap[i]>=0)draw[i]=local[renderMap[i]];
        output.vertices=draw;output.RecalculateNormals();output.RecalculateBounds();
        if(Original.HasVertexAttribute(VertexAttribute.Tangent) && Original.HasVertexAttribute(VertexAttribute.TexCoord0))output.RecalculateTangents();
        filter.sharedMesh=output;applied=f;Revision++;
    }
    void OnDestroy(){if(output!=null)Destroy(output);}
}

public sealed partial class SetDesigner
{
    sealed class ClothViewState{public StageProp prop;public string key,issue;public ClothMeshView view;public ClothTopology topology;public bool dirty=true;}
    readonly Dictionary<string,ClothViewState> fabric=new Dictionary<string,ClothViewState>();
    DirectorProject clothProject;
    bool pruneCloth;
    internal void InvalidateCloth(){foreach(var v in fabric.Values)v.dirty=true;pruneCloth=true;}
    internal string ClothIssue(string id)=>fabric.TryGetValue(id,out var state)?state.issue:"";
    internal string[] ClothMeshes(StageProp p){
        var root=PropTransform(p.id);if(root==null)return Array.Empty<string>();
        return root.GetComponentsInChildren<MeshFilter>(true).Where(f=>f.sharedMesh!=null).Select(f=>ImportedActorRig.PathOf(root,f.transform)).OrderBy(x=>x,StringComparer.Ordinal).ToArray();
    }
    MeshFilter ClothFilter(StageProp p){
        var root=PropTransform(p.id);return root==null?null:root.GetComponentsInChildren<MeshFilter>(true).FirstOrDefault(f=>ImportedActorRig.PathOf(root,f.transform)==p.cloth.mesh);
    }
    static Matrix4x4 MeshOffset(Transform root,Transform mesh){
        var m=Matrix4x4.identity;
        for(var current=mesh;current!=root;current=current.parent)m=Matrix4x4.TRS(current.localPosition,current.localRotation,current.localScale)*m;
        return m;
    }
    static Matrix4x4 PropAt(DirectorProject p,StageProp prop,int frame){
        PropAnimation.Sample(prop,frame,out var pos,out var rot,out var scale);
        StageTerrainGrid.Ground(p.StageAt(frame),prop.terrainFollow,ref pos);
        if(PropPhysics.TryPose(prop,frame,out var pose)){pos=pose.position;rot=pose.rotation;if(prop.bake.fixedScale)scale=prop.bake.startScale;}
        return Matrix4x4.TRS(pos,rot,scale);
    }
    internal ClothInputs ClothInputsFor(DirectorProject project,StageProp prop){
        var s=prop.cloth;var filter=ClothFilter(prop);
        if(filter==null)throw new InvalidDataException("请选择当前道具的一块布面网格。");
        int length=s.end-s.start+1;
        if(s.start<0 || s.end>=project.duration || length<2 || length>ClothTopology.MaxFrames)throw new InvalidDataException("烘焙区间须在工程内，包含 2 至 360 帧。");
        if(!(s.density>=.01f && s.density<=8 && s.stretch>=1 && s.stretch<=100000 && s.bend>=0 && s.bend<=10000 && s.damping>=0 && s.damping<=20 && s.thickness>=0 && s.thickness<=.15f))throw new InvalidDataException("布料参数超出面板支持范围。");
        var bound=filter.GetComponent<ClothMeshView>();var source=bound!=null?bound.Original:filter.sharedMesh;
        if(source.vertexCount>24000)throw new InvalidDataException("源渲染网格顶点超过 24000，请分出布面后导入。");
        var topology=ClothTopology.Read(source,s.edge);
        if((long)topology.rest.Length*length>ClothTopology.MaxSamples)throw new InvalidDataException("粒子数乘帧数超过 300000，请缩短区间或降低布面密度。");
        var root=PropTransform(prop.id);var offset=MeshOffset(root,filter.transform);
        var data=new ClothInputs{mesh=topology,settings=JsonUtility.FromJson<ClothSettings>(JsonUtility.ToJson(s)),holders=new Matrix4x4[length],fps=project.fps};
        StageProp other=null;CastActor actor=null;
        if(!string.IsNullOrEmpty(s.obstacle)){
            other=project.props.Find(x=>x.id==s.obstacle);var tr=other==null?null:PropTransform(other.id);var box=tr==null?null:tr.GetComponent<BoxCollider>();
            if(other==prop || box==null)throw new InvalidDataException("所选道具没有可用的独立碰撞箱。");
            data.obstacles=new Matrix4x4[length];data.obstacleBox=new Bounds(box.center,box.size);
        }
        if(!string.IsNullOrEmpty(s.actor)){
            actor=project.actors.Find(x=>x.id==s.actor);
            if(actor==null)throw new InvalidDataException("布面碰撞引用的演员已移除。");
            if(s.actorRadius<=0 || s.actorHeight<2*s.actorRadius)throw new InvalidDataException("演员胶囊高度应至少为直径。");
            data.actors=new Vector3[length];
        }
        if(project.handoffs!=null && project.handoffs.Any(h=>h.prop==prop.id || (other!=null&&h.prop==other.id)))throw new InvalidDataException("此版本布面烘焙读取道具的变换或刚体轨，尚不读取手部交接覆盖。");
        if(PropWear.Overlaps(prop,s.start,s.end) || (other!=null && PropWear.Overlaps(other,s.start,s.end)))
            throw new InvalidDataException("布面烘焙区间与骨点穿戴重叠，请选用未穿戴的布面和碰撞箱。");
        for(int i=0;i<length;i++){
            int frame=s.start+i;data.holders[i]=PropAt(project,prop,frame)*offset;
            if(Mathf.Abs(data.holders[i].determinant)<1e-10f)throw new InvalidDataException("布面道具缩放为零，无法记录局部顶点。");
            if(other!=null)data.obstacles[i]=PropAt(project,other,frame);
            if(actor!=null){StagePlayback.Route(actor,frame,out var pos,out _);StageTerrainGrid.Ground(project.StageAt(frame),actor.terrainFollow,ref pos);data.actors[i]=pos;}
        }
        using(var stream=new MemoryStream())using(var writer=new BinaryWriter(stream)){
            void V(Vector3 v){writer.Write(v.x);writer.Write(v.y);writer.Write(v.z);}
            void M(Matrix4x4 m){for(int i=0;i<16;i++)writer.Write(m[i]);}
            writer.Write("cloth-xpbd-1");writer.Write(prop.asset);writer.Write(s.mesh);writer.Write(JsonUtility.ToJson(s));writer.Write(data.fps);
            foreach(var v in topology.rest)V(v);foreach(int i in topology.triangles)writer.Write(i);
            foreach(var matrix in data.holders)M(matrix);if(data.obstacles!=null){V(data.obstacleBox.center);V(data.obstacleBox.size);foreach(var m in data.obstacles)M(m);}
            if(data.actors!=null)foreach(var v in data.actors)V(v);writer.Flush();
            using(var sha=SHA256.Create())data.signature=Convert.ToBase64String(sha.ComputeHash(stream.ToArray()));
        }
        return data;
    }
    internal void ApplyCloth(DirectorProject doc,int frame)
    {
        if(clothProject!=doc){foreach(var s in fabric.Values)if(s.view!=null)s.view.Restore();fabric.Clear();clothProject=doc;}
        for(int index=0;index<doc.props.Count;index++){
            var p=doc.props[index];fabric.TryGetValue(p.id,out var state);
            if(p.cloth==null || !p.cloth.enabled || p.clothBake==null){if(state!=null){if(state.view!=null)state.view.Restore();fabric.Remove(p.id);}continue;}
            if(state==null || state.prop!=p || state.view==null || state.key!=p.asset+"|"+p.cloth.mesh){
                if(state!=null && state.view!=null)state.view.Restore();
                state=new ClothViewState{prop=p,key=p.asset+"|"+p.cloth.mesh};fabric[p.id]=state;
                var filter=ClothFilter(p);if(filter!=null){state.view=filter.GetComponent<ClothMeshView>();
                    if(state.view==null){state.view=filter.gameObject.AddComponent<ClothMeshView>();state.view.Attach(filter);}}
            }
            if(state.dirty){
                state.dirty=false;state.issue="";
                try{var data=ClothInputsFor(doc,p);state.topology=data.mesh;if(data.signature!=p.clothBake.input)state.issue="布面、风、运动或碰撞输入已改变，请重新烘焙。";}
                catch(Exception e){state.issue=e.Message;}
            }
            if(state.view==null)continue;
            if(!string.IsNullOrEmpty(state.issue)){state.view.Restore();continue;}
            try{state.view.Show(p.clothBake,state.topology,frame);}catch(Exception e){state.issue="无法读取布缓存："+e.Message;state.view.Restore();}
        }
        if(pruneCloth){
            foreach(var id in fabric.Keys.Where(id=>!doc.props.Exists(x=>x.id==id)).ToArray())fabric.Remove(id);
            pruneCloth=false;
        }
    }
    void BuildClothFlag(Transform root,List<Mesh> owners)
    {
        const int cols=18,rows=12;var v=new Vector3[(cols+1)*(rows+1)];var uv=new Vector2[v.Length];var tr=new int[cols*rows*6];
        int at=0;for(int y=0;y<=rows;y++)for(int x=0;x<=cols;x++){
            int i=y*(cols+1)+x;float u=x/(float)cols,w=y/(float)rows;uv[i]=new Vector2(u,w);v[i]=new Vector3(u*1.5f-.75f,.5f+w,0);
            if(x<cols&&y<rows){tr[at++]=i;tr[at++]=i+1;tr[at++]=i+cols+1;tr[at++]=i+1;tr[at++]=i+cols+2;tr[at++]=i+cols+1;}
        }
        var mesh=new Mesh{name="旗布"};mesh.vertices=v;mesh.uv=uv;mesh.triangles=tr;mesh.RecalculateNormals();mesh.RecalculateBounds();owners.Add(mesh);
        var panel=Child(root,"旗面");panel.gameObject.AddComponent<MeshFilter>().sharedMesh=mesh;
        if(clothFlagMaterial==null){clothFlagMaterial=new Material(canvas){name="条纹帆布"};clothFlagMaterial.SetColor("_Color",Color.white);
            clothFlagMaterial.SetTexture("_MainTex",Resources.Load<Texture2D>("Sets/ClothFlag"));clothFlagMaterial.SetFloat("_Cull",0);materials.Add(clothFlagMaterial);}
        panel.gameObject.AddComponent<MeshRenderer>().sharedMaterial=clothFlagMaterial;
        var support=new SetGeometry();support.Beam(timber,new Vector3(-.77f,.025f,0),new Vector3(-.77f,1.57f,0),.038f,.038f);
        support.Build(Child(root,"旗杆"),owners);
    }
    Material clothFlagMaterial;
}

