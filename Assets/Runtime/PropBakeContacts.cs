using UnityEngine;

// 私有物理场景中的碰撞回调记录真实的首次接触帧与位置。
public sealed class PropBakeContacts : MonoBehaviour
{
    internal PropPhysicsBake bake;
    internal int frame;
    void OnCollisionEnter(Collision c)
    {
        if(bake==null||c.contactCount==0)return;
        string id=c.collider.transform.root.name;
        for(int i=bake.hits.Count-1;i>=0&&bake.hits[i].frame==frame;i--)if(bake.hits[i].other==id)return;
        bake.hits.Add(new PropHit{frame=frame,other=id,point=c.GetContact(0).point});
    }
}
