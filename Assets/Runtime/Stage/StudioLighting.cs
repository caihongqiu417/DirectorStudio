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
    public bool rectangular;
    public float width=.70f,height=.24f;
    public Vector3 rotation;
    public string shot="";

    public bool ActiveAt(int frame,string shotId)
        =>enabled && frame>=start && (end<=0 || frame<end) && (string.IsNullOrEmpty(shot) || shot==shotId);
}

/* 片场保留灯的尺寸、朝向与镜头编号。实时预览采用中心光源，光追按发光面取样。 */
public sealed class StudioLighting : MonoBehaviour
{
    readonly Dictionary<string,Light> live=new Dictionary<string,Light>();
    readonly HashSet<string> found=new HashSet<string>();
    readonly List<string> removed=new List<string>();
    public void Evaluate(DirectorProject project,int frame)
    {
        found.Clear();
        string shotId=project.ShotAt(frame)?.id;
        foreach(var source in project.lamps)
        {
            found.Add(source.id);
            if(!live.TryGetValue(source.id,out var light))
            {
                var actor=new GameObject(source.name);
                actor.transform.SetParent(transform,false);
                light=actor.AddComponent<Light>();
                light.renderMode=LightRenderMode.ForcePixel;
                light.shadows=LightShadows.Soft;light.shadowBias=.025f;light.shadowNormalBias=.08f;
                actor.AddComponent<StudioLightSize>();
                live.Add(source.id,light);
            }
            light.name=source.name;light.transform.position=source.position;light.color=source.color;
            light.type=source.rectangular?LightType.Spot:LightType.Point;
            if(source.rectangular){
                light.transform.rotation=Quaternion.Euler(source.rotation);
                light.spotAngle=170;
            }
            // Built-in 的衰减按 range 归一化。等比摄影棚用独立标定保持实时预览的照度。
            light.intensity=source.intensity*(source.previewPowerScale>0?source.previewPowerScale:1);
            light.range=source.range;
            var physical=light.GetComponent<StudioLightSize>();
            physical.radius=source.radius;physical.intensity=source.intensity;
            physical.rectangular=source.rectangular;
            physical.width=Mathf.Max(.001f,source.width);physical.height=Mathf.Max(.001f,source.height);
            light.enabled=source.ActiveAt(frame,shotId);
        }
        removed.Clear();
        foreach(var entry in live)if(!found.Contains(entry.Key))removed.Add(entry.Key);
        foreach(string key in removed)
        {
            var light=live[key];live.Remove(key);light.enabled=false;Destroy(light.gameObject);
        }
    }
}
