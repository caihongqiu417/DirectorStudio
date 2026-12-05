using System.Collections.Generic;
using UnityEngine;

/* 单手握物时，沿每根手指的闭合弧扫过真实蒙皮顶点。先碰到道具的手指停住，其余手指继续合拢。 */
internal sealed partial class ActorHandGrip
{
    readonly SkinnedMeshRenderer[] skins;
    List<Pad>[] pads;
    List<(Pad a,Pad b,Pad c)>[] faces;
    HashSet<SkinBone>[] skinBones;
    readonly List<(Pad a,Pad b,Pad c)> handFaces=new List<(Pad,Pad,Pad)>();
    Transform heldRoot;
    MeshFilter[] heldMeshes;
    readonly List<(PropMeshSurface mesh,Matrix4x4 local)> surfaces=new List<(PropMeshSurface,Matrix4x4)>();
    readonly List<(PropMeshSurface mesh,Matrix4x4 local)> nearby=new List<(PropMeshSurface,Matrix4x4)>();

    sealed class SkinBone
    {
        internal Transform joint;
        internal Matrix4x4 bind,matrix;
        internal void Update()=>matrix=joint!=null?joint.localToWorldMatrix*bind:Matrix4x4.zero;
    }
    sealed class Pad
    {
        internal SkinBone[] bones;
        internal Vector3 vertex,previous,current;
        internal BoneWeight weights;

        internal Vector3 Position()
        {
            Vector3 p=Vector3.zero;
            void Add(int i,float w){
                if(w>0)p+=w*bones[i].matrix.MultiplyPoint3x4(vertex);
            }
            Add(weights.boneIndex0,weights.weight0);Add(weights.boneIndex1,weights.weight1);
            Add(weights.boneIndex2,weights.weight2);Add(weights.boneIndex3,weights.weight3);
            return p;
        }
    }

    void ReadPads()
    {
        // 最后一组是掌部；单指闭合只扫描前五组。
        int palm=fingers.Length;
        pads=new List<Pad>[palm+1];
        faces=new List<(Pad,Pad,Pad)>[palm+1];
        skinBones=new HashSet<SkinBone>[palm+1];
        var digits=new Dictionary<Transform,int>();
        for(int digit=0;digit<=palm;digit++){
            pads[digit]=new List<Pad>();
            faces[digit]=new List<(Pad,Pad,Pad)>();
            skinBones[digit]=new HashSet<SkinBone>();
            if(digit<palm && fingers[digit]!=null)foreach(var joint in fingers[digit].joints)digits[joint]=digit;
        }
        digits[wrist]=palm;
        foreach(var skin in skins){
            var mesh=skin.sharedMesh;
            if(!skin.enabled || !skin.gameObject.activeInHierarchy || mesh==null || !mesh.isReadable)continue;
            var bones=skin.bones;
            bool hasFinger=false;
            foreach(var bone in bones)if(bone!=null && digits.ContainsKey(bone)){hasFinger=true;break;}
            if(!hasFinger)continue;

            var bind=mesh.bindposes;var vertices=mesh.vertices;var weights=mesh.boneWeights;
            if(weights.Length!=vertices.Length || bind.Length!=bones.Length)continue;
            // Unity 将最大影响权重排在首位。保留整套蒙皮权重来计算表皮，避免把关节附近的顶点当成刚体。
            var labels=new int[vertices.Length];
            for(int i=0;i<weights.Length;i++){
                var w=weights[i];var joint=bones[w.boneIndex0];
                labels[i]=joint!=null && digits.TryGetValue(joint,out int digit)?digit:-1;
            }
            var groups=new Dictionary<(int,int),Pad>();
            var bindings=new SkinBone[bones.Length];
            Pad Sample(int i,int d){
                if(groups.TryGetValue((i,d),out var existing))return existing;
                void Use(int j,float weight){
                    if(weight<=0)return;
                    if(bindings[j]==null)bindings[j]=new SkinBone{joint=bones[j],bind=bind[j]};
                    skinBones[d].Add(bindings[j]);
                }
                var w=weights[i];Use(w.boneIndex0,w.weight0);Use(w.boneIndex1,w.weight1);Use(w.boneIndex2,w.weight2);Use(w.boneIndex3,w.weight3);
                var s=new Pad{vertex=vertices[i],weights=w,bones=bindings};
                groups[(i,d)]=s;pads[d].Add(s);return s;
            }
            // 稀疏蒙皮的三角面可能横穿窄边而三个顶点都在外面。手腕与指根共享的面也归入对应手指。
            var indices=mesh.triangles;
            for(int i=0;i<indices.Length;i+=3){
                int a=indices[i],b=indices[i+1],c=indices[i+2];
                int FirstDigit(int v)=>labels[v]>=0 && labels[v]<palm?labels[v]:-1;
                int d=FirstDigit(a);if(d<0)d=FirstDigit(b);if(d<0)d=FirstDigit(c);
                if(d<0 && (labels[a]==palm || labels[b]==palm || labels[c]==palm))d=palm;
                if(d<0)continue;
                var face=(Sample(a,d),Sample(b,d),Sample(c,d));faces[d].Add(face);
                if(labels[a]>=0 && labels[b]>=0 && labels[c]>=0)handFaces.Add(face);
            }
        }
    }

    void ReadSurfaces(Transform prop)
    {
        if(prop!=heldRoot){heldRoot=prop;heldMeshes=prop.GetComponentsInChildren<MeshFilter>();}
        surfaces.Clear();
        foreach(var part in heldMeshes){
            if(!part || !part.gameObject.activeInHierarchy || !part.sharedMesh || !part.sharedMesh.isReadable)continue;
            var renderer=part.GetComponent<MeshRenderer>();
            if(renderer!=null && renderer.enabled)
                surfaces.Add((PropMeshSurface.Read(part.sharedMesh),part.transform.worldToLocalMatrix));
        }
    }
    internal int StopAtSurface(Transform prop)
    {
        if(!applied)return 0;
        if(pads==null)ReadPads();
        ReadSurfaces(prop);
        if(surfaces.Count==0)return 0;
        float Sweep(Vector3 start,Vector3 end,float fraction){
            var delta=end-start;float length=delta.magnitude;if(length<1e-6f)return fraction;
            foreach(var part in nearby){
                float hit=part.mesh.Hit(part.local.MultiplyPoint3x4(start),part.local.MultiplyVector(delta));
                if(hit<=1)fraction=Mathf.Min(fraction,Mathf.Max(0,hit-.0005f/length));
            }
            return fraction;
        }
        int stopped=0;
        for(int digit=0;digit<fingers.Length;digit++){
            var finger=fingers[digit];var surface=pads[digit];
            if(finger==null || surface.Count==0)continue;
            for(int i=0;i<finger.joints.Length;i++)finger.beforeFit[i]=finger.joints[i].localRotation;
            void Set(float fraction){
                for(int i=0;i<finger.joints.Length;i++)
                    finger.joints[i].localRotation=Quaternion.Slerp(finger.raw[i],finger.beforeFit[i],fraction);
                foreach(var bone in skinBones[digit])bone.Update();
            }
            Set(0);
            foreach(var p in surface)p.previous=p.Position();
            // 将关节转弯分成四段。交点前保留半毫米，避免贴面时曲线与弦的偏差使指腹进入物面。
            const int steps=4;
            for(int step=1;step<=steps;step++){
                Set(step/(float)steps);
                float fraction=1;
                var box=new Bounds(surface[0].previous,Vector3.zero);
                foreach(var p in surface){p.current=p.Position();box.Encapsulate(p.previous);box.Encapsulate(p.current);}
                nearby.Clear();
                foreach(var part in surfaces)
                    if(part.mesh.Overlaps(box,part.local))nearby.Add((part.mesh,part.local));
                if(nearby.Count==0){foreach(var p in surface)p.previous=p.current;continue;}
                foreach(var p in surface)fraction=Sweep(p.previous,p.current,fraction);
                foreach(var face in faces[digit]){
                    var a=face.a;var b=face.b;var c=face.c;
                    fraction=Sweep((a.previous+b.previous+c.previous)/3,(a.current+b.current+c.current)/3,fraction);
                }
                if(fraction<1){Set((step-1+fraction)/steps);stopped++;break;}
                foreach(var p in surface)p.previous=p.current;
            }
        }
        return stopped;
    }

    // 沿接面的外法线，从道具外侧靠拢已经摆好的手。三角形的投影边也参与接触，
    // 因而指节两端均在物外、指腹中段碰到窄边时也能停住。
    internal float OuterClearance(Transform prop,Vector3 outward)
    {
        if(pads==null)ReadPads();
        ReadSurfaces(prop);
        for(int d=0;d<pads.Length;d++){
            foreach(var b in skinBones[d])b.Update();
            foreach(var p in pads[d])p.current=p.Position();
        }
        float lift=0;
        foreach(var part in surfaces){
            var direction=part.local.MultiplyVector(outward);
            foreach(var f in handFaces){
                var a=part.local.MultiplyPoint3x4(f.a.current);var b=part.local.MultiplyPoint3x4(f.b.current);var c=part.local.MultiplyPoint3x4(f.c.current);
                lift=Mathf.Max(lift,part.mesh.Separation(a,b,c,direction));
            }
        }
        return lift;
    }
}
