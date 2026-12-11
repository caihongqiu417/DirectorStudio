using System;
using UnityEngine;

/* 在原始蒙皮的手腕绑定空间选取掌垫三角形。任意跳帧只重新求这三个顶点的位置。 */
internal sealed class PalmSurface
{
    struct Vertex
    {
        public Vector3 point;
        public BoneWeight weights;
    }
    readonly Transform wrist;
    readonly ContactArm arm;
    readonly bool left;
    Vector3 localTangent,localNormal;
    SkinnedMeshRenderer skin;
    Transform[] bones;
    Matrix4x4[] bind;
    Vertex a,b,c;
    Vector3 bary;
    float sign;
    public string Material{get; private set;}
    public bool Calibrated=>skin!=null && skin.enabled && skin.gameObject.activeInHierarchy;

    internal PalmSurface(Transform wrist,ContactArm arm,Transform actor,bool left)
    {
        this.wrist=wrist;this.arm=arm;this.left=left;
        Vector3 towards=arm!=null?arm.Palm-wrist.position:actor.forward;
        Vector3 normal=arm!=null?arm.PalmNormal:(left?actor.right:-actor.right);
        towards=Vector3.ProjectOnPlane(towards,normal);
        if(towards.sqrMagnitude<1e-8f)towards=Vector3.ProjectOnPlane(actor.up,normal);
        localTangent=wrist.InverseTransformDirection(towards.normalized);
        localNormal=wrist.InverseTransformDirection(normal.normalized);
        if(arm!=null)Calibrate(actor);
    }
    static bool Clothing(string material)
    {
        return material.Contains("sleeve")||material.Contains("shirt")||material.Contains("jacket")||
               material.Contains("coat")||material.Contains("hair")||material.Contains("eye");
    }
    static float WristWeight(BoneWeight w,int bone)
    {
        return (w.boneIndex0==bone?w.weight0:0)+(w.boneIndex1==bone?w.weight1:0)+
               (w.boneIndex2==bone?w.weight2:0)+(w.boneIndex3==bone?w.weight3:0);
    }
    static bool RayTriangle(Vector3 p,Vector3 direction,Vector3 a,Vector3 b,Vector3 c,out float depth,out Vector3 bary)
    {
        var u=b-a;var v=c-a;var h=Vector3.Cross(direction,v);float det=Vector3.Dot(u,h);
        depth=0;bary=Vector3.zero;if(Mathf.Abs(det)<1e-11f)return false;
        var s=p-a;float y=Vector3.Dot(s,h)/det;var q=Vector3.Cross(s,u);float z=Vector3.Dot(direction,q)/det;
        if(y<0||z<0||y+z>1)return false;
        depth=Vector3.Dot(v,q)/det;bary=new Vector3(1-y-z,y,z);return depth>=0;
    }
    void Calibrate(Transform actor)
    {
        float best=float.PositiveInfinity;
        var palm=arm.Palm;var outward=arm.PalmNormal;
        // 搜索半径按手腕至掌心尺度决定，免得选到后方的衣服或另一根手指。
        float reach=Mathf.Clamp(Vector3.Distance(palm,wrist.position)*1.1f,.018f,.065f);
        foreach(var renderer in actor.GetComponentsInChildren<SkinnedMeshRenderer>()){
            var mesh=renderer.sharedMesh;if(!renderer.enabled||mesh==null||!mesh.isReadable)continue;
            var rBones=renderer.bones;int wristIndex=Array.IndexOf(rBones,wrist);if(wristIndex<0)continue;
            var weights=mesh.boneWeights;if(weights.Length!=mesh.vertexCount)continue;
            var bindPoses=mesh.bindposes;var raw=mesh.vertices;var verts=new Vector3[raw.Length];var mats=renderer.sharedMaterials;
            for(int i=0;i<verts.Length;i++)verts[i]=wrist.TransformPoint(bindPoses[wristIndex].MultiplyPoint3x4(raw[i]));
            for(int s=0;s<mesh.subMeshCount;s++){
                string name=s<mats.Length&&mats[s]!=null?mats[s].name:"";string label=name.ToLowerInvariant();
                if(Clothing(label))continue;
                var indices=mesh.GetTriangles(s);
                for(int j=0;j<indices.Length;j+=3){
                    int x=indices[j],y=indices[j+1],z=indices[j+2];
                    if(WristWeight(weights[x],wristIndex)+WristWeight(weights[y],wristIndex)+WristWeight(weights[z],wristIndex)<1.65f)continue;
                    var face=Vector3.Cross(verts[y]-verts[x],verts[z]-verts[x]);
                    float area2=face.magnitude;if(area2<1e-11f)continue;
                    face/=area2;
                    float facing=Vector3.Dot(face,outward);if(Mathf.Abs(facing)<.42f)continue;
                    bool hit=RayTriangle(palm+outward*reach,-outward,verts[x],verts[y],verts[z],out float depth,out var uvw);
                    if(!hit||depth>reach*1.10f){
                        // 有些作者的掌骨稍偏向指缝。射线没有穿过掌垫时，用相邻的真实腕骨蒙皮面。
                        var d=(verts[x]+verts[y]+verts[z])/3-palm;
                        if(d.sqrMagnitude>reach*reach*.80f||Vector3.Dot(d,outward)<-.20f*reach)continue;
                        uvw=new Vector3(1f/3,1f/3,1f/3);depth=2*reach+d.magnitude-.30f*Vector3.Dot(d,outward);
                    }
                    float score=depth+(label.Contains("skin")?0:.001f);if(score>=best)continue;
                    best=score;skin=renderer;bones=rBones;bind=bindPoses;Material=name;bary=uvw;sign=Mathf.Sign(facing);
                    Vertex Make(int i)=>new Vertex{point=raw[i],weights=weights[i]};
                    a=Make(x);b=Make(y);c=Make(z);
                }
            }
        }
    }
    internal static int RenderInfluences(SkinnedMeshRenderer skin)
        =>skin.quality==SkinQuality.Auto?(int)QualitySettings.skinWeights:(int)skin.quality;

    // 运行画质可能只启用前一或两个关节。与可见蒙皮使用相同的保留权重及归一化。
    internal static BoneWeight RenderWeights(BoneWeight w,int count)
    {
        if(count==1){w.weight0=1;w.weight1=w.weight2=w.weight3=0;}
        else if(count==2){
            float sum=w.weight0+w.weight1;
            if(sum>0){w.weight0/=sum;w.weight1/=sum;}
            w.weight2=w.weight3=0;
        }
        return w;
    }
    Vector3 Skin(Vertex vertex,int influences)
    {
        Vector3 p=Vector3.zero;
        void Add(int i,float w){if(w>0 && bones[i]!=null)p+=bones[i].TransformPoint(bind[i].MultiplyPoint3x4(vertex.point))*w;}
        var weights=RenderWeights(vertex.weights,influences);
        Add(weights.boneIndex0,weights.weight0);Add(weights.boneIndex1,weights.weight1);
        Add(weights.boneIndex2,weights.weight2);Add(weights.boneIndex3,weights.weight3);return p;
    }
    internal void Read(out Vector3 point,out Vector3 normal,out Vector3 tangent,bool rendered=false)
    {
        normal=wrist.TransformDirection(localNormal);point=arm!=null?arm.Palm:wrist.position;
        if(Calibrated){
            int influences=rendered?RenderInfluences(skin):4;
            var x=Skin(a,influences);var y=Skin(b,influences);var z=Skin(c,influences);point=x*bary.x+y*bary.y+z*bary.z;
            var n=Vector3.Cross(y-x,z-x);float length=n.magnitude;
            if(length>1e-11f)normal=n*(sign/length);
        }
        tangent=Vector3.ProjectOnPlane(wrist.TransformDirection(localTangent),normal).normalized;
        if(tangent.sqrMagnitude<.1f)tangent=Vector3.Cross(normal,wrist.TransformDirection(left?Vector3.right:Vector3.left)).normalized;
    }
}
