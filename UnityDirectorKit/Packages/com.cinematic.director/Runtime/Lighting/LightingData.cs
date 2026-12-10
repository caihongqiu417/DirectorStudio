using System;
using System.Collections.Generic;
using UnityEngine;

namespace CinematicDirector
{
    public enum DirectorLightKind { Directional, Point, Spot }

    [Serializable]
    public sealed class PanoramaData
    {
        public string name, imageBase64;
        public bool visible;
        public float rotationDegrees, exposureEV;
    }

    /// <summary>一盏随作品保存的实时灯。位置以排演场本地米计，欧拉角和聚光锥角以度计。</summary>
    [Serializable]
    public sealed class SceneLightData
    {
        public string id, name;
        public DirectorLightKind kind;
        public Vector3 position, rotation;
        public Color color = Color.white;
        public float intensity = 1f, range = 10f, spotAngle = 45f;
        public bool enabled = true, shadows;

        public SceneLightData Copy() => (SceneLightData)MemberwiseClone();
    }

    [Serializable]
    public sealed class LightingData
    {
        // Unity 读取旧 JSON 时会为缺少的内联对象创建默认值。显式版本区分旧作品与已删光全部灯的作品。
        public int version;
        public List<SceneLightData> lights = new List<SceneLightData>();
        public PanoramaData sky;

        public static LightingData Empty() => new LightingData { version = 1 };

        public static LightingData ThreePoint()
        {
            var rig = Empty();
            rig.lights.Add(new SceneLightData {
                id = "legacy-sun", name = "天光", rotation = new Vector3(49,-35,0),
                color = new Color(1,.93f,.78f), intensity = 1.14f, shadows = true
            });
            rig.lights.Add(new SceneLightData {
                id = "legacy-fill", name = "补光", rotation = new Vector3(18,135,0),
                color = new Color(.64f,.78f,1), intensity = .57f
            });
            rig.lights.Add(new SceneLightData {
                id = "legacy-rim", name = "轮廓光", rotation = new Vector3(15,-168,0),
                color = new Color(1,.86f,.67f), intensity = .36f
            });
            return rig;
        }
    }
}
