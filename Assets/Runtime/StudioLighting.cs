using System;
using System.Collections.Generic;
using UnityEngine;

[Serializable]
public sealed class StudioLamp
{
    public string id="",name="柔光灯";
    public Vector3 position=new Vector3(1.5f,2.4f,-1.6f);
    public Color color=Color.white;
    public float intensity=3,radius=.35f,range=12;
    public float previewPowerScale;
    public bool enabled=true;
    public int start,end;
}

/* 玩家在片场摆放的球形光源。实时摄影机使用点光源预览，路径追踪在发光球范围内采样软阴影。 */
public sealed class StudioLighting : MonoBehaviour
{
    readonly Dictionary<string,Light> live=new Dictionary<string,Light>();
    readonly HashSet<string> found=new HashSet<string>();
    readonly List<string> removed=new List<string>();
    public void Evaluate(DirectorProject project,int frame)
    {
        found.Clear();
        foreach(var source in project.lamps)
        {
            found.Add(source.id);
            if(!live.TryGetValue(source.id,out var light))
            {
                var actor=new GameObject(source.name);
                actor.transform.SetParent(transform,false);
                light=actor.AddComponent<Light>();
                light.type=LightType.Point;light.renderMode=LightRenderMode.ForcePixel;
                light.shadows=LightShadows.Soft;light.shadowBias=.025f;light.shadowNormalBias=.08f;
                actor.AddComponent<StudioLightSize>();
                live.Add(source.id,light);
            }
            light.name=source.name;light.transform.position=source.position;light.color=source.color;
            // Built-in 的衰减按 range 归一化。等比摄影棚用独立标定保持实时预览的照度。
            light.intensity=source.intensity*(source.previewPowerScale>0?source.previewPowerScale:1);
            light.range=source.range;
            var physical=light.GetComponent<StudioLightSize>();
            physical.radius=source.radius;physical.intensity=source.intensity;
            light.enabled=source.enabled && frame>=source.start && (source.end<=0 || frame<source.end);
        }
        removed.Clear();
        foreach(var entry in live)if(!found.Contains(entry.Key))removed.Add(entry.Key);
        foreach(string key in removed)
        {
            var light=live[key];live.Remove(key);light.enabled=false;Destroy(light.gameObject);
        }
    }
}