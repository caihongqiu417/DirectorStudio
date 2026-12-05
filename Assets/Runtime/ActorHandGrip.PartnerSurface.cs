using System.Collections.Generic;
using UnityEngine;

/* 双人接触从手腕子树取可见三角形，按当前渲染使用的关节权重计算。道具握持独立保留各指闭合的采样。 */
internal sealed partial class ActorHandGrip
{
    sealed class ContactBone
    {
        internal Transform joint;
        internal Matrix4x4 bind,matrix;
        internal Bounds local;
        internal bool hasBounds;

        internal void Include(Vector3 position){
            var p=bind.MultiplyPoint3x4(position);
            if(!hasBounds){local=new Bounds(p,Vector3.zero);hasBounds=true;}
            else local.Encapsulate(p);
        }
    }
    struct ContactVertex
    {
        internal ContactBone[] bones;
        internal Vector3 pos;
        internal BoneWeight weights;
        internal Vector3 Read(){
            var w=weights;
            var p=bones[w.boneIndex0].matrix.MultiplyPoint3x4(pos)*w.weight0;
            if(w.weight1>0)p+=bones[w.boneIndex1].matrix.MultiplyPoint3x4(pos)*w.weight1;
            if(w.weight2>0)p+=bones[w.boneIndex2].matrix.MultiplyPoint3x4(pos)*w.weight2;
            if(w.weight3>0)p+=bones[w.boneIndex3].matrix.MultiplyPoint3x4(pos)*w.weight3;
            return p;
        }
    }
    readonly List<ContactBone> partnerBones=new List<ContactBone>();
    ContactVertex[] partnerVertices;
    Vector3[] contactPoints;
    int[] contactIndices,contactQuality;
    PropMeshSurface contactSurface;
    Bounds contactBounds;
    Matrix4x4 worldToContact;

    int VisibleInfluences(SkinnedMeshRenderer skin)
        =>skin.enabled && skin.gameObject.activeInHierarchy?PalmSurface.RenderInfluences(skin):0;

    void MakePartnerHand()
    {
        var positions=new List<ContactVertex>();var indices=new List<int>();
        contactQuality=new int[skins.Length];partnerBones.Clear();contactSurface=null;
        for(int part=0;part<skins.Length;part++){
            var skin=skins[part];var mesh=skin.sharedMesh;
            int influences=contactQuality[part]=VisibleInfluences(skin);
            if(influences==0 || mesh==null || !mesh.isReadable)continue;
            var bones=skin.bones;var handBone=new bool[bones.Length];bool containsHand=false;
            for(int i=0;i<bones.Length;i++){
                handBone[i]=bones[i]!=null && (bones[i]==wrist || bones[i].IsChildOf(wrist));
                containsHand|=handBone[i];
            }
            if(!containsHand)continue;
            var weights=mesh.boneWeights;var bind=mesh.bindposes;
            if(weights.Length!=mesh.vertexCount || bind.Length!=bones.Length)continue;
            var raw=mesh.vertices;var bindings=new ContactBone[bones.Length];
            var inHand=new bool[raw.Length];var mapping=new int[raw.Length];
            for(int i=0;i<raw.Length;i++){
                var w=weights[i];mapping[i]=-1;
                inHand[i]=(handBone[w.boneIndex0]?w.weight0:0)+(handBone[w.boneIndex1]?w.weight1:0)+
                          (handBone[w.boneIndex2]?w.weight2:0)+(handBone[w.boneIndex3]?w.weight3:0)>=.5f;
            }
            int Vertex(int i){
                if(mapping[i]>=0)return mapping[i];
                var p=raw[i];var w=PalmSurface.RenderWeights(weights[i],influences);
                void Use(int j,float weight){
                    if(weight==0)return;
                    if(bindings[j]==null){bindings[j]=new ContactBone{bind=bind[j],joint=bones[j]};partnerBones.Add(bindings[j]);}
                    bindings[j].Include(p);
                }
                Use(w.boneIndex0,w.weight0);Use(w.boneIndex1,w.weight1);Use(w.boneIndex2,w.weight2);Use(w.boneIndex3,w.weight3);
                mapping[i]=positions.Count;positions.Add(new ContactVertex{bones=bindings,pos=p,weights=w});return mapping[i];
            }
            var triangles=mesh.triangles;
            for(int i=0;i<triangles.Length;i+=3){
                int a=triangles[i],b=triangles[i+1],c=triangles[i+2];
                if(!inHand[a] || !inHand[b] || !inHand[c])continue;
                indices.Add(Vertex(a));indices.Add(Vertex(b));indices.Add(Vertex(c));
            }
        }
        partnerVertices=positions.ToArray();contactPoints=new Vector3[positions.Count];contactIndices=indices.ToArray();
    }

    internal Bounds PartnerBounds()
    {
        if(contactQuality==null)MakePartnerHand();
        else for(int i=0;i<skins.Length;i++)
            if(contactQuality[i]!=VisibleInfluences(skins[i])){MakePartnerHand();break;}

        // 各点是其关节变换后的凸组合，所有关节局部包围盒的世界并集一定覆盖整只手。
        // 相距很远时只需变换少数关节的范围，不必蒙皮或遍历数万三角形。
        if(partnerBones.Count==0)return new Bounds(wrist.position,Vector3.zero);
        var low=new Vector3(float.PositiveInfinity,float.PositiveInfinity,float.PositiveInfinity);var high=-low;
        foreach(var b in partnerBones){
            var m=b.joint.localToWorldMatrix;var e=b.local.extents;var center=m.MultiplyPoint3x4(b.local.center);
            var size=new Vector3(Mathf.Abs(m.m00)*e.x+Mathf.Abs(m.m01)*e.y+Mathf.Abs(m.m02)*e.z,
                Mathf.Abs(m.m10)*e.x+Mathf.Abs(m.m11)*e.y+Mathf.Abs(m.m12)*e.z,
                Mathf.Abs(m.m20)*e.x+Mathf.Abs(m.m21)*e.y+Mathf.Abs(m.m22)*e.z);
            low=Vector3.Min(low,center-size);high=Vector3.Max(high,center+size);
        }
        var bounds=new Bounds();bounds.SetMinMax(low,high);return bounds;
    }

    void ReadContactHand(Matrix4x4 toContact)
    {
        foreach(var b in partnerBones)b.matrix=toContact*b.joint.localToWorldMatrix*b.bind;
        for(int i=0;i<partnerVertices.Length;i++){
            var p=partnerVertices[i].Read();contactPoints[i]=p;
            if(i==0)contactBounds=new Bounds(p,Vector3.zero);else contactBounds.Encapsulate(p);
        }
    }
    bool invertContact;

    internal void PreparePartnerSurface(ActorHandGrip moving,Vector3 pad,Vector3 normal,Vector3 tangent)
    {
        // 高面数的一方建树，另一方遍历。若主动手更精细，则反转 Z 轴交换两副网格的查询位置。
        invertContact=moving.contactIndices.Length>contactIndices.Length;
        var rotation=Quaternion.LookRotation(invertContact?-normal:normal,tangent);
        worldToContact=Matrix4x4.TRS(pad,rotation,Vector3.one).inverse;
        ReadContactHand(worldToContact);
        if(!invertContact)UpdateSurface();
    }

    void UpdateSurface()
    {
        if(contactSurface==null)contactSurface=new PropMeshSurface(contactPoints,contactIndices);
        else contactSurface.Refit(contactPoints,contactIndices);
    }

    internal float PartnerClearance(ActorHandGrip other,out Vector3 support)
    {
        support=Vector3.zero;ReadContactHand(other.worldToContact);
        if(contactPoints.Length==0 || other.contactPoints.Length==0 || !contactBounds.Intersects(other.contactBounds))return 0;
        float lift;
        if(other.invertContact){UpdateSurface();lift=other.SeparationFrom(contactSurface,ref support);}
        else lift=SeparationFrom(other.contactSurface,ref support);
        support=other.worldToContact.inverse.MultiplyPoint3x4(support);return lift;
    }

    float SeparationFrom(PropMeshSurface other,ref Vector3 support)
    {
        float lift=0;
        for(int i=0;i<contactIndices.Length;i+=3)
            lift=other.PalmSeparation(contactPoints[contactIndices[i]],
                contactPoints[contactIndices[i+1]],contactPoints[contactIndices[i+2]],lift,ref support);
        return lift;
    }
}
