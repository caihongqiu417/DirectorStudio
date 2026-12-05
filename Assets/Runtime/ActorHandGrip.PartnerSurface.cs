using System.Collections.Generic;
using UnityEngine;

/* 双人接触从手腕子树取可见三角形，按当前渲染使用的关节权重计算。道具握持独立保留各指闭合的采样。 */
internal sealed partial class ActorHandGrip
{
    sealed class ContactBone
    {
        internal Transform joint;
        internal Matrix4x4 bind,matrix;
        internal int digitMask;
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
        internal int skinIndex,vertexIndex;
        internal ContactBone[] bones;
        internal Vector3 pos;
        internal BoneWeight weights;
        internal int DigitMask(){
            var w=weights;int mask=bones[w.boneIndex0].digitMask;
            if(w.weight1>0)mask|=bones[w.boneIndex1].digitMask;
            if(w.weight2>0)mask|=bones[w.boneIndex2].digitMask;
            if(w.weight3>0)mask|=bones[w.boneIndex3].digitMask;
            return mask;
        }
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
        contactQuality=new int[skins.Length];partnerBones.Clear();contactSurface=null;digitRegions=null;recentClosures=null;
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
                mapping[i]=positions.Count;positions.Add(new ContactVertex{bones=bindings,pos=p,weights=w,skinIndex=part,vertexIndex=i});return mapping[i];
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

    // 握紧后的指尖可以绕到另一只手的侧面。两掌贴好后，每根手指沿自身屈曲轴闭合到第一次碰到对方表皮。
    sealed class DigitRegion
    {
        internal readonly List<int> vertices=new List<int>(),faces=new List<int>();
        internal readonly List<ContactBone> bones=new List<ContactBone>();
        internal PropMeshSurface.MovingPatch patch;
        internal readonly Quaternion[] start=new Quaternion[3],goal=new Quaternion[3];
    }
    DigitRegion[] digitRegions;
    Vector3[] sweepStart;

    // 导演通常会来回拖动同一小段。每只手保留最近使用的 128 个帧槽，每次复用前核对双方的实际蒙皮输入。
    sealed class Closure
    {
        internal ContactVertex[] partner;
        internal float weight;
        internal Matrix4x4[] bones,partnerBones;
        internal Quaternion[] original,fingerPose;
    }
    Closure[] recentClosures;

    bool MatchBones(Matrix4x4[] recorded)
    {
        if(recorded==null || recorded.Length!=partnerBones.Count)return false;
        for(int i=0;i<recorded.Length;i++)
            if(!recorded[i].Equals(partnerBones[i].joint.localToWorldMatrix))return false;
        return true;
    }
    void RecordBones(ref Matrix4x4[] recorded)
    {
        if(recorded==null || recorded.Length!=partnerBones.Count)recorded=new Matrix4x4[partnerBones.Count];
        for(int i=0;i<recorded.Length;i++)recorded[i]=partnerBones[i].joint.localToWorldMatrix;
    }
    bool MatchFingers(Quaternion[] rotations)
    {
        for(int digit=0;digit<fingers.Length;digit++)if(fingers[digit]!=null)
            for(int k=0;k<fingers[digit].joints.Length;k++)
                if(!fingers[digit].joints[k].localRotation.Equals(rotations[digit*3+k]))return false;
        return true;
    }
    void FingerRotations(Quaternion[] rotations,bool apply)
    {
        for(int digit=0;digit<fingers.Length;digit++)if(fingers[digit]!=null)
            for(int k=0;k<fingers[digit].joints.Length;k++){
                var joint=fingers[digit].joints[k];int i=digit*3+k;
                if(apply)joint.localRotation=rotations[i];else rotations[i]=joint.localRotation;
            }
    }

    void GroupFingerSurfaces()
    {
        digitRegions=new DigitRegion[fingers.Length];
        sweepStart=new Vector3[contactPoints.Length];
        for(int digit=0;digit<fingers.Length;digit++){
            var region=digitRegions[digit]=new DigitRegion();var f=fingers[digit];
            if(f==null)continue;
            int mask=1<<digit;
            foreach(var bone in partnerBones){
                if(!bone.joint.IsChildOf(f.joints[0]))continue;
                bone.digitMask=mask;region.bones.Add(bone);
            }
            for(int i=0;i<partnerVertices.Length;i++)
                if((partnerVertices[i].DigitMask()&mask)!=0)region.vertices.Add(i);
            for(int i=0;i<contactIndices.Length;i+=3){
                int affected=partnerVertices[contactIndices[i]].DigitMask()|partnerVertices[contactIndices[i+1]].DigitMask()|partnerVertices[contactIndices[i+2]].DigitMask();
                if((affected&mask)!=0)region.faces.Add(i);
            }
        }
    }

    internal void CloseOnPartner(ActorHandGrip other,float weight,int frame)
    {
        if(weight<=0 || count==0 || contactIndices.Length==0 || other.contactIndices.Length==0)return;
        if(recentClosures==null)recentClosures=new Closure[128];
        int slot=frame%recentClosures.Length;
        var cached=recentClosures[slot];
        Remember();
        if(cached!=null && cached.partner==other.partnerVertices && weight==cached.weight &&
            MatchBones(cached.bones) && other.MatchBones(cached.partnerBones) && MatchFingers(cached.original)){
            FingerRotations(cached.fingerPose,true);
            return;
        }
        if(cached==null)cached=recentClosures[slot]=new Closure{original=new Quaternion[fingers.Length*3],fingerPose=new Quaternion[fingers.Length*3]};
        cached.partner=other.partnerVertices;cached.weight=weight;
        FingerRotations(cached.original,false);
        RecordBones(ref cached.bones);other.RecordBones(ref cached.partnerBones);
        if(digitRegions==null)GroupFingerSurfaces();
        // 固定本次求解的参考系。接方稍后再闭合时，会读到给方已经停稳的手指。
        var local=Matrix4x4.Translate(-wrist.position);
        other.ReadContactHand(local);other.UpdateSurface();ReadContactHand(local);
        System.Array.Copy(contactPoints,sweepStart,contactPoints.Length);
        for(int digit=0;digit<fingers.Length;digit++){
            var f=fingers[digit];var region=digitRegions[digit];
            if(f==null || region.faces.Count==0)continue;
            for(int k=0;k<f.joints.Length;k++){
                var joint=f.joints[k];region.start[k]=joint.localRotation;
                region.goal[k]=f.rest[k]*Quaternion.AngleAxis(HoldAngle(digit,k),f.axes[k]);
                joint.localRotation=region.goal[k];
            }
            // 从自然弯曲的姿势找对手最近的皮肤。用当前手指长度限制搜索，拇指可沿自己的外展轴对掌。
            var tip=f.Tip;float radius=f.length*.9f;
            if(other.contactSurface.NearestPoint(local.MultiplyPoint3x4(tip),radius*radius,out var nearest)){
                var target=nearest+wrist.position;
                var towards=target-tip;
                if(towards.magnitude>f.length*.035f){
                    Fit(digit,target+towards.normalized*(f.length*.035f),1,out var fitted);
                    if((target-fitted).sqrMagnitude<towards.sqrMagnitude)
                        for(int k=0;k<f.joints.Length;k++)region.goal[k]=Quaternion.RotateTowards(region.goal[k],f.joints[k].localRotation,digit==0?65f:48f);
                }
            }
            float angle=0;
            for(int k=0;k<f.joints.Length;k++)
                angle=Mathf.Max(angle,Quaternion.Angle(region.start[k],region.goal[k])*weight);
            // 单步最多屈曲 16 度，用旧、新三角形和三条边扫过的侧面查对手网格。
            int steps=Mathf.Max(1,Mathf.CeilToInt(angle/16f));float safe=0;
            void Move(float fraction){
                for(int k=0;k<f.joints.Length;k++)
                    f.joints[k].localRotation=Quaternion.Slerp(region.start[k],region.goal[k],weight*fraction);
                foreach(var b in region.bones)b.matrix=local*b.joint.localToWorldMatrix*b.bind;
                foreach(int i in region.vertices)contactPoints[i]=partnerVertices[i].Read();
            }
            if(region.patch==null)region.patch=new PropMeshSurface.MovingPatch(region.faces,contactIndices,contactPoints);
            bool Collides(float fraction){Move(fraction);return region.patch.Hits(other.contactSurface,sweepStart,contactPoints);}
            void Accept(){foreach(int i in region.vertices)sweepStart[i]=contactPoints[i];}
            for(int step=1;step<=steps;step++){
                float end=step/(float)steps;
                if(!Collides(end)){safe=end;Accept();continue;}
                // 每步最多 16°，九次二分把接触边界收窄到 0.032°，避免逆向拖动时落在相邻的粗区间。
                for(int i=0;i<9;i++){
                    float mid=(safe+end)*.5f;
                    if(Collides(mid))end=mid;
                    else{safe=mid;Accept();}
                }
                Move(Mathf.Max(0,safe-.12f/Mathf.Max(.12f,angle)));Accept();break;
            }
        }
        FingerRotations(cached.fingerPose,false);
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
