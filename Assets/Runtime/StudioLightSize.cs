using UnityEngine;

// 光追从工作台创建的灯读取原始强度和发光面的世界尺寸，长度单位为米。
public sealed class StudioLightSize : MonoBehaviour
{
    public float radius,intensity;
    public bool rectangular;
    public float width,height;
}
