using UnityEngine;

// 一个道具实例持有一份模型引用，最后一个实例移除时归还共享网格、材质、贴图。
public sealed class GlbInstance : MonoBehaviour
{
    internal string key;
    void OnDestroy(){PropGlb.Release(key);}
}
