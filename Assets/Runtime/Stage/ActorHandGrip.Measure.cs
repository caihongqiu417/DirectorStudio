using UnityEngine;

internal sealed partial class ActorHandGrip
{
    internal float WristBend(ContactArm arm)
    {
        var middle=fingers[2];
        if(middle==null)return float.NaN;
        return Vector3.Angle(wrist.position-arm.elbow.position,middle.joints[0].position-wrist.position);
    }
    internal void MeasureTipsAgainst(ActorHandGrip other,float[] mine,float[] theirs)
    {
        PartnerBounds();other.PartnerBounds();
        var local=Matrix4x4.Translate(-wrist.position);
        ReadFinalHand(local);other.ReadFinalHand(local);
        UpdateSurface();other.UpdateSurface();
        SampleDistalVertices(other.contactSurface,mine);
        other.SampleDistalVertices(contactSurface,theirs);
    }
    void ReadFinalHand(Matrix4x4 local)
    {
        // 导演点测量时才烘焙当前蒙皮，保留手套、姿势修形和表情形态带来的顶点位移。
        int lastSkin=-1;Vector3[] vertices=null;
        var transform=Matrix4x4.identity;var baked=new Mesh();
        try{
            for(int i=0;i<partnerVertices.Length;i++){
                var v=partnerVertices[i];
                if(lastSkin!=v.skinIndex){
                    lastSkin=v.skinIndex;
                    var skin=skins[lastSkin];skin.BakeMesh(baked,false);
                    vertices=baked.vertices;transform=local*skin.localToWorldMatrix;
                }
                contactPoints[i]=transform.MultiplyPoint3x4(vertices[v.vertexIndex]);
            }
        }finally{Object.Destroy(baked);}
    }
    void SampleDistalVertices(PropMeshSurface opposite,float[] metres)
    {
        for(int i=0;i<metres.Length;i++)metres[i]=float.PositiveInfinity;
        for(int i=0;i<partnerVertices.Length;i++){
            var v=partnerVertices[i];
            var primary=v.bones[v.weights.boneIndex0].joint;
            for(int digit=0;digit<fingers.Length;digit++){
                var f=fingers[digit];
                if(f==null || !primary.IsChildOf(f.joints[f.joints.Length-1]))continue;
                if(opposite.NearestPoint(contactPoints[i],metres[digit],out var point))
                    metres[digit]=(point-contactPoints[i]).sqrMagnitude;
                break;
            }
        }
        for(int i=0;i<metres.Length;i++)metres[i]=Mathf.Sqrt(metres[i]);
    }
}

public sealed partial class StagePlayback
{
    internal bool MeasurePartnerTips(HandContactKey cue,float[] active,float[] target,out Vector2 wristBends)
    {
        wristBends=new Vector2(float.NaN,float.NaN);
        if(!actors.TryGetValue(cue.actor,out var a)||!actors.TryGetValue(cue.target,out var b)||
           !a.grips.TryGetValue(cue.hand,out var hand)||!b.grips.TryGetValue(cue.targetHand,out var partner))return false;
        wristBends=new Vector2(hand.WristBend(a.poseRig.arms[cue.hand]),partner.WristBend(b.poseRig.arms[cue.targetHand]));
        hand.MeasureTipsAgainst(partner,active,target);
        return true;
    }
}
