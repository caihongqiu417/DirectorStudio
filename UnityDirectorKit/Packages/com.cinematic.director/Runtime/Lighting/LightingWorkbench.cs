using System;
using System.Collections.Generic;
using UnityEngine;

namespace CinematicDirector
{
    /// <summary>持有排演场中的 Light 组件。导演面板和宿主对同一组作品灯按编号修改。</summary>
    public sealed partial class LightingWorkbench : IDisposable
    {
        readonly Transform root;
        readonly int layer;
        readonly Dictionary<string, Light> live = new Dictionary<string, Light>();
        readonly List<SceneLightData> preview = new List<SceneLightData>();
        string selected;

        public LightingData Data { get; private set; } = LightingData.Empty();
        public string SelectedId => selected;
        public bool HasPreview => preview.Count > 0;

        public LightingWorkbench(Transform stageRoot, int layer)
        {
            this.layer = layer;
            root = new GameObject("作品灯光").transform;
            root.SetParent(stageRoot, false);
            root.gameObject.layer = layer;
        }

        public void Rebuild(LightingData data)
        {
            var next=data==null || data.version==0 ? LightingData.ThreePoint() : data;
            // 确认作品内的图像能读，再撤下当前舞台的灯和背景。
            var image=ReadSavedPanorama(next.sky,out bool linear);
            foreach (Light light in live.Values) Release(light);
            live.Clear();
            preview.Clear();
            aimLamp = null;
            Data=next;
            skyMessage=null;
            ReplacePanorama(image,linear);
            foreach (var lamp in Data.lights) WriteLight(lamp);
            selected = Data.lights.Count == 0 ? null : Data.lights[0].id;
        }

        public SceneLightData Add(DirectorLightKind kind, Vector3 localPosition)
        {
            var lamp = new SceneLightData {
                id = Guid.NewGuid().ToString("N"), name = TypeNames[(int)kind], kind = kind,
                position = localPosition, rotation = new Vector3(55,-25,0),
                intensity = kind == DirectorLightKind.Directional ? 1f : 3f
            };
            Apply(lamp);
            selected = lamp.id;
            return lamp;
        }

        /// <summary>以 id 更新一盏灯；新编号会在排演场里创建对应组件。</summary>
        public void Apply(SceneLightData lamp)
        {
            if (string.IsNullOrWhiteSpace(lamp.id)) throw new ArgumentException("作品灯缺少编号。");
            ClearPreview();
            int index = Data.lights.FindIndex(item => item.id == lamp.id);
            if (index < 0) Data.lights.Add(lamp);
            else Data.lights[index] = lamp;
            WriteLight(lamp);
        }

        public bool Remove(string id)
        {
            ClearPreview();
            if (!live.TryGetValue(id, out var light)) return false;
            live.Remove(id);
            Data.lights.RemoveAll(item => item.id == id);
            Release(light);
            if (selected == id) selected = Data.lights.Count == 0 ? null : Data.lights[0].id;
            return true;
        }

        /// <summary>候选只改变视口中的组件。保存仍从 Data 读取导演已确认的灯。</summary>
        public void Preview(IReadOnlyList<SceneLightData> proposed)
        {
            ClearPreview();
            foreach (var lamp in proposed)
            {
                var draft = lamp.Copy();
                preview.Add(draft);
                WriteLight(draft);
            }
        }

        public void ClearPreview()
        {
            foreach (var draft in preview)
            {
                var original = Data.lights.Find(lamp => lamp.id == draft.id);
                if (original != null) WriteLight(original);
                else if (live.TryGetValue(draft.id,out var light))
                {
                    Release(light);
                    live.Remove(draft.id);
                }
            }
            preview.Clear();
        }

        public void CommitPreview()
        {
            var accepted = preview.ToArray();
            preview.Clear();
            foreach (var lamp in accepted) Apply(lamp);
            if (accepted.Length > 0) selected = accepted[0].id;
        }

        void WriteLight(SceneLightData lamp)
        {
            if (!live.TryGetValue(lamp.id, out Light light))
            {
                var obj = new GameObject(lamp.name);
                obj.transform.SetParent(root, false);
                obj.layer = layer;
                light = obj.AddComponent<Light>();
                light.cullingMask = 1 << layer;
                live.Add(lamp.id, light);
            }

            light.name = lamp.name;
            light.type = lamp.kind == DirectorLightKind.Directional ? LightType.Directional :
                         lamp.kind == DirectorLightKind.Point ? LightType.Point : LightType.Spot;
            light.transform.SetLocalPositionAndRotation(lamp.position, Quaternion.Euler(lamp.rotation));
            light.color = lamp.color;
            light.intensity = lamp.intensity;
            light.range = lamp.range;
            if (lamp.kind == DirectorLightKind.Spot) light.spotAngle = lamp.spotAngle;
            light.shadows = lamp.shadows ? LightShadows.Soft : LightShadows.None;
            light.shadowStrength = .65f;
            light.enabled = lamp.enabled;
        }

        static void Release(Light light)
        {
            light.gameObject.SetActive(false);
            UnityEngine.Object.Destroy(light.gameObject);
        }

        public void Dispose()
        {
            ReleasePanorama();
            // 退出 Player 时排演场可能先被 Unity 卸载；宿主主动关闭面板时由这里归还仍存活的灯组。
            if (root)
            {
                root.gameObject.SetActive(false);
                UnityEngine.Object.Destroy(root.gameObject);
            }
            live.Clear();
        }
    }
}
