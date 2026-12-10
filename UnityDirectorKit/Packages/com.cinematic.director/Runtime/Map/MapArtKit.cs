using System;
using System.Collections.Generic;
using UnityEngine;
using Object = UnityEngine.Object;

namespace CinematicDirector
{
    /// <summary>宿主可以替换相同地图上的树木、灌草、崖石与三份铺地贴图。模型保留自己的材质。</summary>
    [CreateAssetMenu(menuName="Cinematic Director/Map Art Kit")]
    public sealed class MapArtKit : ScriptableObject
    {
        public GameObject[] trees = Array.Empty<GameObject>();
        public GameObject[] shrubs = Array.Empty<GameObject>();
        public GameObject[] rocks = Array.Empty<GameObject>();
        public Texture2D ground, road, cliff;
    }

    internal sealed class MapScenery : IDisposable
    {
        const string Folder="DirectorMapArt/";
        readonly Transform root;
        readonly Material surface;
        readonly List<Material> ownedMaterials=new List<Material>();
        readonly Dictionary<string,Material> shared=new Dictionary<string,Material>();
        readonly Dictionary<GameObject,float> heights=new Dictionary<GameObject,float>();
        readonly GameObject[] defaultsTrees, defaultsShrubs, defaultsRocks;
        GameObject batch;
        MapArtKit kit;
        public bool Blockout {get;private set;}

        public MapScenery(Transform root,Material surface)
        {
            this.root=root; this.surface=surface;
            defaultsTrees=Load("CommonTree_2","CommonTree_4","Pine_3");
            defaultsShrubs=Load("Fern_1","Bush_Common");
            defaultsRocks=Load("Rock_Medium_1","Rock_Medium_3");
            SetKit(null,false);
        }

        static GameObject[] Load(params string[] names)
        {
            var items=new List<GameObject>();
            foreach (string n in names) {var p=Resources.Load<GameObject>(Folder+n); if(p) items.Add(p);}
            return items.ToArray();
        }

        public void SetKit(MapArtKit value,bool blockout)
        {
            kit=value; Blockout=blockout;
            surface.SetFloat("_Blockout",blockout ? 1f : 0f);
            surface.SetTexture("_Litter",kit && kit.ground ? kit.ground : Resources.Load<Texture2D>(Folder+"ForestLitter"));
            surface.SetTexture("_Gravel",kit && kit.road ? kit.road : Resources.Load<Texture2D>(Folder+"Gravel"));
            surface.SetTexture("_Stone",kit && kit.cliff ? kit.cliff : Resources.Load<Texture2D>(Folder+"Stone"));
        }

        public void Begin()
        {
            if(batch) {batch.SetActive(false); Object.Destroy(batch);}
            batch=new GameObject("地貌模型");
            batch.transform.SetParent(root,false);
        }

        public void Plant(Vector3 p,float desiredHeight,float turn,int variant,bool shrub)
        {
            var choices=kit ? (shrub ? kit.shrubs : kit.trees) : (shrub ? defaultsShrubs : defaultsTrees);
            Put(choices,p,desiredHeight,turn,variant,false);
        }

        public void Rock(Vector3 p,float desiredHeight,float turn,int variant)
        {
            Put(kit ? kit.rocks : defaultsRocks,p,desiredHeight,turn,variant,true);
        }

        void Put(GameObject[] choices,Vector3 p,float height,float turn,int variant,bool rock)
        {
            if(choices==null || choices.Length==0) return;
            var prefab=choices[variant%choices.Length];
            if(!prefab) return;
            var instance=Object.Instantiate(prefab,batch.transform,false);
            instance.transform.localRotation=Quaternion.identity;
            var parts=instance.GetComponentsInChildren<Renderer>();
            if(parts.Length==0) return;
            if(!heights.TryGetValue(prefab,out float original))
            {
                var bounds=parts[0].bounds;
                foreach(var part in parts) bounds.Encapsulate(part.bounds);
                original=Mathf.Max(.01f,bounds.size.y/root.lossyScale.y);
                heights[prefab]=original;
            }
            instance.transform.localScale*=height/original;
            instance.transform.localRotation=Quaternion.Euler(rock ? Mathf.Sin(turn)*9f : 0f,turn,rock ? Mathf.Cos(turn)*11f : 0f);
            instance.transform.localPosition=p;
            if(!kit && (rock || IsTree(prefab.name)))
                AddObstacle(p,height*(rock ? .51f:.075f),height*(rock ? .88f:.72f),rock ? "崖石":"树干");
            if(kit) return;
            foreach(var part in parts)
            {
                var mats=part.sharedMaterials;
                for(int i=0;i<mats.Length;i++) mats[i]=MaterialFor(prefab.name,i);
                part.sharedMaterials=mats;
            }
        }

        static bool IsTree(string name)=>name.StartsWith("CommonTree") || name.StartsWith("Pine");

        public void AddObstacle(Vector3 p,float radius,float height,string label)
        {
            var holder=new GameObject(label);
            holder.transform.SetParent(batch.transform,false);holder.transform.localPosition=p;
            var body=holder.AddComponent<CapsuleCollider>();
            body.radius=radius;body.height=Mathf.Max(2f*radius,height);
            body.center=Vector3.up*(body.height*.5f);
        }

        Material MaterialFor(string model,int slot)
        {
            string key;
            Color tint;
            if(model.StartsWith("Rock")) {key="Stone"; tint=new Color(.83f,.87f,.82f);}
            else if(model.StartsWith("Fern")) {key="Leaves"; tint=new Color(.65f,.87f,.50f);}
            else if(model.StartsWith("Bush")) {key=slot==0 ? "Bark_NormalTree" : "Leaves_TwistedTree_C";tint=Color.white;}
            else if(slot==0) {key="Bark_NormalTree";tint=new Color(.83f,.80f,.69f);}
            else if(model.StartsWith("Pine")) {key="Leaf_Pine_C";tint=new Color(.69f,.84f,.68f);}
            else {key="Leaves_NormalTree_C";tint=new Color(.78f,.91f,.64f);}

            if(shared.TryGetValue(key,out var mat)) return mat;
            mat=new Material(Resources.Load<Shader>("DirectorMapFoliage")){name=key,enableInstancing=true};
            var texture=Resources.Load<Texture2D>(Folder+key);
            mat.mainTexture=texture;
            mat.color=tint;
            mat.SetFloat("_Cliff",key=="Stone" ? 1f:0f);
            mat.SetFloat("_Cutoff",key.Contains("Leaf")||key.Contains("Leaves") ? .25f : .01f);
            shared.Add(key,mat); ownedMaterials.Add(mat);
            return mat;
        }

        public void Dispose()
        {
            foreach(var m in ownedMaterials) Object.Destroy(m);
        }
    }
}
